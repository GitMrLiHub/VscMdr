import { Worker } from 'node:worker_threads';
import { stat } from 'node:fs/promises';
import type { RenderOutput } from './protocol';
import { validRenderOutput } from './protocol';
import type { TextEncoding } from './models';
import { MAX_DOCUMENT_BYTES, MAX_TEXT_CHARACTERS, SOFT_DOCUMENT_BYTES } from './limits';

export interface PreparedMarkdown extends RenderOutput {
  encoding: TextEncoding; fingerprint: string; bytes: number; large: boolean;
}
interface RenderOptions {
  signal?: AbortSignal; timeoutMs?: number; large?: boolean;
  priority?: () => number;
  onStage?: (stage: { bytes: number; large: boolean }) => void;
}
interface Task {
  id: number; input: Record<string, unknown>; options: RenderOptions;
  resolve(value: PreparedMarkdown): void; reject(error: Error): void; cancel(): void;
  timer?: ReturnType<typeof setTimeout>; startedAt?: number; automaticTimeout: boolean;
}

/** A single reusable worker per reader window. Hidden work stays queued. */
export class MarkdownRenderer {
  private worker?: Worker;
  private workerLarge = false;
  private retiring: Promise<unknown> = Promise.resolve();
  private tasks: Task[] = [];
  private active?: Task;
  private pumping = false;
  private disposed = false;
  private sequence = 0;
  private idle?: ReturnType<typeof setTimeout>;
  private starts = 0;
  constructor(private readonly workerPath: string, private readonly idleMs = 60_000) {}

  render(markdown: string, options: RenderOptions = {}): Promise<RenderOutput> {
    if (typeof markdown !== 'string' || markdown.length > MAX_TEXT_CHARACTERS)
      return Promise.reject(new Error('渲染输入超过原型上限或类型无效。'));
    return this.enqueue({ markdown, large: options.large ?? false }, options);
  }
  async renderFile(filePath: string, encoding: TextEncoding = 'utf-8', options: RenderOptions = {}): Promise<PreparedMarkdown> {
    if (options.signal?.aborted) throw new Error('已取消渲染。');
    const info = await stat(filePath);
    if (info.size > MAX_DOCUMENT_BYTES) throw new Error('文件超过当前支持的 64 MiB 上限。');
    const large = info.size > SOFT_DOCUMENT_BYTES;
    return this.enqueue({ filePath, encoding }, { ...options, large, timeoutMs: options.timeoutMs ?? (large ? 30_000 : 3000) }, options.timeoutMs === undefined);
  }
  diagnostics(): { workersStarted: number; queued: number; running: boolean } {
    return { workersStarted: this.starts, queued: this.tasks.length, running: Boolean(this.active) };
  }
  private enqueue(input: Record<string, unknown>, options: RenderOptions, automaticTimeout = false): Promise<PreparedMarkdown> {
    if (this.disposed) return Promise.reject(new Error('阅读窗口已关闭。'));
    if (options.signal?.aborted) return Promise.reject(new Error('已取消渲染。'));
    if (!Number.isFinite(options.timeoutMs ?? 3000) || (options.timeoutMs ?? 3000) <= 0)
      return Promise.reject(new Error('无效的渲染超时。'));
    return new Promise((resolve, reject) => {
      const task: Task = { id: ++this.sequence, input, options, automaticTimeout, resolve, reject, cancel: () => {
        const index = this.tasks.indexOf(task);
        if (index >= 0) {
          this.tasks.splice(index, 1); options.signal?.removeEventListener('abort', task.cancel);
          reject(new Error('已取消渲染。'));
        } else if (this.active === task) this.finish(new Error('已取消渲染。'), undefined, true);
      } };
      this.tasks.push(task);
      options.signal?.addEventListener('abort', task.cancel, { once: true });
      this.resume();
    });
  }
  resume(): void { if (!this.pumping && !this.active && !this.disposed) void this.pump(); }
  private retire(): void {
    clearTimeout(this.idle); this.idle = undefined;
    const worker = this.worker; this.worker = undefined;
    if (worker) this.retiring = this.retiring.then(() => worker.terminate()).catch(() => undefined);
  }
  private finish(error?: Error, value?: PreparedMarkdown, retire = false): void {
    const task = this.active; if (!task) return;
    this.active = undefined; clearTimeout(task.timer);
    task.options.signal?.removeEventListener('abort', task.cancel);
    if (retire || this.workerLarge || value?.large) this.retire();
    else if (this.worker) {
      this.worker.unref();
      this.idle = setTimeout(() => this.retire(), this.idleMs); this.idle.unref();
    }
    if (error) task.reject(error); else task.resolve(value!);
    this.resume();
  }
  private async pump(): Promise<void> {
    this.pumping = true;
    try {
      await this.retiring;
      if (this.disposed || this.active) return;
      let index = -1, priority = 0;
      for (let i = 0; i < this.tasks.length; i++) {
        const score = this.tasks[i].options.priority?.() ?? 1;
        if (score > priority) { index = i; priority = score; }
      }
      if (index < 0) return;
      const task = this.tasks.splice(index, 1)[0]; this.active = task;
      clearTimeout(this.idle); this.idle = undefined;
      if (this.worker && Boolean(task.options.large) !== this.workerLarge) {
        this.retire(); await this.retiring;
      }
      if (this.disposed || this.active !== task) return;
      if (!this.worker) {
        const worker = new Worker(this.workerPath, {
          resourceLimits: { maxOldGenerationSizeMb: task.options.large ? 768 : 256, maxYoungGenerationSizeMb: 32 }
        });
        this.worker = worker; this.workerLarge = Boolean(task.options.large); this.starts++;
        worker.on('message', (message: { id?: number; stage?: { bytes: number; large: boolean }; ok?: boolean; value?: PreparedMarkdown; error?: string } | null) => {
          if (this.worker !== worker || !this.active) return;
          if (message?.id !== this.active.id) { this.finish(new Error('无法渲染文档：线程返回数据无效。'), undefined, true); return; }
          if (message.stage) {
            if (message.stage.large && this.active.automaticTimeout) {
              clearTimeout(this.active.timer);
              const remaining = 30_000 - (Date.now() - this.active.startedAt!);
              this.active.timer = setTimeout(() => this.finish(new Error('渲染超时，工作线程已停止。'), undefined, true), Math.max(1, remaining));
            }
            this.active.options.onStage?.(message.stage); return;
          }
          if (message.ok && validRenderOutput(message.value))
            this.finish(undefined, message.value);
          else this.finish(new Error(typeof message.error === 'string' ? message.error : '无法渲染文档：线程返回数据无效。'), undefined, true);
        });
        worker.on('error', error => { if (this.worker === worker) this.finish(error, undefined, true); });
        worker.on('exit', code => {
          if (this.worker !== worker) return;
          if (this.active) this.finish(new Error('渲染线程提前退出：' + code), undefined, true);
          else this.worker = undefined;
        });
      }
      this.worker!.ref();
      task.startedAt = Date.now();
      task.timer = setTimeout(() => this.finish(new Error('渲染超时，工作线程已停止。'), undefined, true), task.options.timeoutMs ?? 3000);
      this.worker!.postMessage({ id: task.id, ...task.input });
    } catch (error) {
      this.finish(error instanceof Error ? error : new Error(String(error)), undefined, true);
    } finally {
      this.pumping = false;
      if (!this.active && this.tasks.some(task => (task.options.priority?.() ?? 1) > 0)) this.resume();
    }
  }
  async dispose(): Promise<void> {
    this.disposed = true;
    for (const task of this.tasks.splice(0)) {
      task.options.signal?.removeEventListener('abort', task.cancel); task.reject(new Error('阅读窗口已关闭。'));
    }
    if (this.active) this.finish(new Error('阅读窗口已关闭。'), undefined, true);
    this.retire(); await this.retiring;
  }
}

/** Standalone callers own a short-lived renderer; the reader provider reuses one. */
export async function renderMarkdown(workerPath: string, markdown: string, signal?: AbortSignal, timeoutMs = 3000, large = false): Promise<RenderOutput> {
  const renderer = new MarkdownRenderer(workerPath);
  try { return await renderer.render(markdown, { signal, timeoutMs, large }); }
  finally { await renderer.dispose(); }
}

import { Worker } from 'node:worker_threads';
import type { RenderOutput } from './protocol';
import { MAX_TEXT_CHARACTERS } from './limits';

export function renderMarkdown(
  workerPath: string,
  markdown: string,
  signal?: AbortSignal,
  timeoutMs = 3000,
  large = false
): Promise<RenderOutput> {
  return new Promise((resolve, reject) => {
    if (typeof markdown !== 'string' || markdown.length > MAX_TEXT_CHARACTERS) {
      reject(new Error('渲染输入超过原型上限或类型无效。'));
      return;
    }
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      reject(new Error('无效的渲染超时。'));
      return;
    }
    if (signal?.aborted) {
      reject(new Error('已取消渲染。'));
      return;
    }
    const worker = new Worker(workerPath, {
      workerData: { markdown, large },
      resourceLimits: { maxOldGenerationSizeMb: large ? 768 : 256, maxYoungGenerationSizeMb: 32 }
    });
    let settled = false;
    const finish = (error?: Error, value?: RenderOutput) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      void worker.terminate().then(() => {
        if (error) reject(error);
        else resolve(value!);
      }, terminationError => reject(terminationError));
    };
    const cancel = () => finish(new Error('已取消渲染。'));
    const timer = setTimeout(() => finish(new Error('渲染超时，工作线程已停止。')), timeoutMs);
    signal?.addEventListener('abort', cancel, { once: true });
    worker.once('message', (message: { ok?: boolean; value?: RenderOutput; error?: string } | null) => {
      if (message?.ok && message.value && typeof message.value.html === 'string'
        && ['headings', 'links', 'images', 'codeBlocks'].every(key => Array.isArray(message.value![key as keyof RenderOutput]))) {
        finish(undefined, message.value);
      } else finish(new Error(typeof message?.error === 'string' ? message.error : '无法渲染文档：线程返回数据无效。'));
    });
    worker.once('error', error => finish(error));
    worker.once('exit', code => {
      if (!settled) finish(new Error('渲染线程提前退出：' + code));
    });
  });
}

interface Task<T> {
  signal: AbortSignal;
  priority(): number;
  run(): Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
  cancel(): void;
}

/** One bounded image read at a time, with visible documents taking priority. */
export class ResourceQueue {
  private tasks: Task<unknown>[] = [];
  private running = false;

  enqueue<T>(signal: AbortSignal, priority: () => number, run: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (signal.aborted) { reject(new Error('已取消资源读取。')); return; }
      const task: Task<T> = {
        signal, priority, run, resolve, reject,
        cancel: () => {
          const index = this.tasks.indexOf(task as Task<unknown>);
          if (index < 0) return;
          this.tasks.splice(index, 1);
          signal.removeEventListener('abort', task.cancel);
          reject(new Error('已取消资源读取。'));
        }
      };
      this.tasks.push(task as Task<unknown>);
      signal.addEventListener('abort', task.cancel, { once: true });
      this.resume();
    });
  }

  resume(): void { if (!this.running) void this.pump(); }

  private async pump(): Promise<void> {
    this.running = true;
    try {
      while (this.tasks.length) {
        let next = -1, priority = 0;
        for (let i = 0; i < this.tasks.length; i++) {
          const score = this.tasks[i].priority();
          if (score > priority) { next = i; priority = score; }
        }
        if (next < 0) return;
        const [task] = this.tasks.splice(next, 1);
        task.signal.removeEventListener('abort', task.cancel);
        if (task.signal.aborted) { task.reject(new Error('已取消资源读取。')); continue; }
        try { task.resolve(await task.run()); }
        catch (error) { task.reject(error); }
      }
    } finally { this.running = false; }
  }
}

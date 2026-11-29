import type { CopyStatus } from './protocol';
export interface CopyRequest { file: string; token: string; pageId: string; version: number; kind: 'code' | 'table'; index: number; requestId: number }
type Result = CopyRequest & { status: CopyStatus };
/** Pending requests store identity and indices, never document snapshots. */
export class ClipboardQueue {
  private waiting: CopyRequest[] = [];
  private running = false;
  private disposed = false;
  private pages = new Map<string, { latest: number; results: Map<number, Result> }>();
  constructor(private read: (request: CopyRequest) => string | undefined, private write: (text: string) => Thenable<void>, private reply: (result: Result) => void) {}
  private key(r: CopyRequest): string { return r.token + ':' + r.pageId; }
  forget(token: string): void { for (const key of this.pages.keys()) if (key.startsWith(token + ':')) this.pages.delete(key); this.waiting = this.waiting.filter(r => r.token !== token); }
  enqueue(request: CopyRequest): void {
    if (this.disposed) return;
    const key = this.key(request), page = this.pages.get(key) ?? { latest: 0, results: new Map<number, Result>() };
    this.pages.set(key, page);
    const old = page.results.get(request.requestId);
    if (old) { if (old.version === request.version && old.kind === request.kind && old.index === request.index) this.reply(old); return; }
    if (request.requestId <= page.latest) return;
    page.latest = request.requestId;
    const result: Result = { ...request, status: this.waiting.length >= 8 ? 'busy' : 'pending' };
    page.results.set(request.requestId, result);
    while (page.results.size > 32) page.results.delete(page.results.keys().next().value!);
    this.reply(result);
    if (result.status === 'pending') { this.waiting.push(request); void this.pump(); }
  }
  private async pump(): Promise<void> {
    if (this.running || this.disposed) return; this.running = true;
    try {
      while (this.waiting.length && !this.disposed) {
        const request = this.waiting.shift()!; let status: CopyStatus = 'canceled';
        try {
          const text = this.read(request);
          if (text !== undefined) { await this.write(text); status = 'copied'; }
        } catch { status = 'failed'; }
        const page = this.pages.get(this.key(request)), result = page?.results.get(request.requestId);
        if (result && !this.disposed) { result.status = status; this.reply(result); }
      }
    } finally { this.running = false; }
  }
  dispose(): void { this.disposed = true; this.waiting = []; this.pages.clear(); }
}

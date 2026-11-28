export const LANGUAGE_PACK_ID = 'ms-ceintl.vscode-language-pack-zh-hans';
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
interface UpdateHost {
  now(): number;
  nextCheck(): number | undefined;
  saveNextCheck(value: number): PromiseLike<void>;
  install(extensionId: string): PromiseLike<unknown>;
  report(error: unknown): void;
}

/** Uses VS Code's extension installer for this one language pack only. */
export class LanguagePackUpdater {
  private disposed = false;
  private checking = false;
  private timer?: ReturnType<typeof setTimeout>;
  constructor(private readonly host: UpdateHost) {}
  start(): void { if (!this.timer && !this.disposed) this.schedule(30_000); }
  private schedule(delay: number): void {
    this.timer = setTimeout(async () => {
      this.timer = undefined;
      await this.check();
      if (!this.disposed) {
        const due = this.host.nextCheck(), remaining = typeof due === 'number' ? due - this.host.now() : HOUR;
        this.schedule(Number.isFinite(remaining) ? Math.max(60_000, Math.min(DAY, remaining)) : HOUR);
      }
    }, delay);
    this.timer.unref?.();
  }
  async check(): Promise<'checked' | 'skipped' | 'failed'> {
    if (this.disposed || this.checking) return 'skipped';
    const now = this.host.now(), next = this.host.nextCheck();
    if (typeof next === 'number' && Number.isFinite(next) && next > now && next <= now + DAY) return 'skipped';
    this.checking = true;
    try {
      // Persist the retry time first, so offline starts cannot cause a request loop.
      await this.host.saveNextCheck(now + HOUR);
      await this.host.install(LANGUAGE_PACK_ID);
      if (!this.disposed) await this.host.saveNextCheck(this.host.now() + DAY);
      return 'checked';
    } catch (error) { this.host.report(error); return 'failed'; }
    finally { this.checking = false; }
  }
  dispose(): void { this.disposed = true; clearTimeout(this.timer); this.timer = undefined; }
}

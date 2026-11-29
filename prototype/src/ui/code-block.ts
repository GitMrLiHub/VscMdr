import type { Preferences } from '../models';
interface WrapState { fingerprint: string; baselineRevision: number; overrides: Array<{ key: string; wrap: boolean }> }
export class CodeBlockController {
  private overrides = new Map<string, boolean>();
  private fingerprint = ''; private revision = 0; private globalWrap = false;
  constructor(private content: HTMLElement, private saved: unknown, private save: () => void) {}
  state(): WrapState { return { fingerprint: this.fingerprint, baselineRevision: this.revision, overrides: [...this.overrides].map(([key, wrap]) => ({ key, wrap })) }; }
  update(preferences: Preferences, revision: number, fingerprint: string): void {
    const changed = this.revision !== revision || this.fingerprint !== fingerprint;
    if (changed) this.overrides.clear();
    const raw = this.saved as Partial<WrapState> | undefined;
    if (raw && raw.fingerprint === fingerprint && raw.baselineRevision === revision && Array.isArray(raw.overrides) && raw.overrides.length <= 200 && JSON.stringify(raw).length <= 8192) {
      for (const item of raw.overrides) if (typeof item?.key === 'string' && /^[a-f0-9]{16}-\d+$/.test(item.key) && typeof item.wrap === 'boolean') this.overrides.set(item.key, item.wrap);
    }
    this.saved = undefined; this.revision = revision; this.fingerprint = fingerprint; this.globalWrap = preferences.codeWrap;
    const keys = new Set<string>();
    for (const block of this.content.querySelectorAll<HTMLElement>('[data-reader-code-key]')) { keys.add(block.dataset.readerCodeKey!); this.paint(block); }
    for (const key of this.overrides.keys()) if (!keys.has(key)) this.overrides.delete(key);
    this.save();
  }
  toggle(button: HTMLElement): void {
    const block = button.closest<HTMLElement>('[data-reader-code-key]'), key = block?.dataset.readerCodeKey;
    if (!block || !key) return;
    const next = !(this.overrides.get(key) ?? this.globalWrap);
    if (next === this.globalWrap) this.overrides.delete(key);
    else { if (this.overrides.size >= 200) this.overrides.delete(this.overrides.keys().next().value!); this.overrides.set(key, next); }
    this.paint(block); this.save();
  }
  private paint(block: HTMLElement): void {
    const wrap = this.overrides.get(block.dataset.readerCodeKey!) ?? this.globalWrap;
    block.classList.toggle('code-wrap', wrap);
    block.querySelector('[data-code-wrap]')?.setAttribute('aria-pressed', String(wrap));
  }
}

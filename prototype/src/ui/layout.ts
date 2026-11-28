import type { ReadingPosition } from '../models';
import type { ReaderPayload } from '../protocol';

export class LayoutController {
  private payload?: ReaderPayload;
  private sequence = 0;
  private generation = 0;
  private target?: ReadingPosition;
  private anchorId?: string;
  private deadline = 0;
  private adjustments = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private restoring = false;
  private blocks: Array<{ element: HTMLElement; top: number; height: number; meta: NonNullable<ReaderPayload['blocks']>[number] }> = [];
  constructor(private scroll: HTMLElement, private onPosition: (position: ReadingPosition) => void) {}
  setSequence(value: number): void { this.sequence = Math.max(this.sequence, value); }
  setPayload(payload: ReaderPayload): void { this.payload = payload; this.recalculate(); }
  recalculate(): void {
    const rootTop = this.scroll.getBoundingClientRect().top;
    this.blocks = (this.payload?.blocks ?? []).flatMap(meta => {
      const element = document.getElementById('vscmdr-block-' + meta.id);
      if (!element) return [];
      const rect = element.getBoundingClientRect();
      return [{ element, top: rect.top - rootTop + this.scroll.scrollTop, height: Math.max(1, rect.height), meta }];
    });
    if (this.restoring && Date.now() < this.deadline && this.adjustments < 3) {
      if (this.anchorId) this.applyHeading(this.anchorId);
      else if (this.target) this.apply(this.target);
      this.adjustments++;
    }
  }
  capture(): ReadingPosition | undefined {
    if (!this.payload || this.scroll.clientHeight === 0) return;
    const total = this.scroll.scrollHeight - this.scroll.clientHeight;
    const progressRatio = Math.max(0, Math.min(1, total > 0 ? this.scroll.scrollTop / total : 1));
    const rootTop = this.scroll.getBoundingClientRect().top;
    let low = 0, high = this.blocks.length;
    while (low < high) { const middle = (low + high) >> 1; if (this.blocks[middle].element.getBoundingClientRect().top <= rootTop + 24) low = middle + 1; else high = middle; }
    const index = Math.max(0, low - 1), block = this.blocks[index];
    const rect = block?.element.getBoundingClientRect();
    let heading = block ? this.payload.headings[0] : undefined;
    if (block) for (const candidate of this.payload.headings) { if (candidate.line <= block.meta.line) heading = candidate; else break; }
    return {
      sequence: ++this.sequence, progressRatio, blockOffsetRatio: rect ? Math.max(0, Math.min(1, (rootTop - rect.top) / Math.max(1, rect.height))) : 0,
      blockId: block?.meta.id, blockOrdinal: block?.meta.ordinal, sourceLine: block?.meta.line,
      headingId: heading?.id, headingText: heading?.text, textAfter: block?.meta.text.slice(0, 64),
      textBefore: index > 0 ? this.blocks[index - 1].meta.text.slice(-64) : undefined
    };
  }
  publish(): void { if (this.restoring) return; const position = this.capture(); if (position) this.onPosition(position); }
  restore(position?: ReadingPosition): void {
    this.cancel(); if (!position) { this.scroll.scrollTop = 0; this.publish(); return; }
    this.target = position; this.restoring = true; this.deadline = Date.now() + 2000; this.adjustments = 0;
    this.apply(position); const generation = this.generation;
    this.timer = setTimeout(() => { if (this.generation === generation) { this.restoring = false; this.publish(); } }, 2000);
  }
  restoreHeading(id: string): void {
    this.cancel();
    this.anchorId = id; this.restoring = true; this.deadline = Date.now() + 2000; this.adjustments = 0;
    this.applyHeading(id);
    const generation = this.generation;
    this.timer = setTimeout(() => { if (this.generation === generation) { this.restoring = false; this.publish(); } }, 2000);
  }
  private applyHeading(id: string): void { document.getElementById('vscmdr-heading-' + id)?.scrollIntoView({ block: 'start' }); }
  private apply(position: ReadingPosition): void {
    const candidates = this.blocks.filter(block => position.textAfter && block.meta.text.startsWith(position.textAfter));
    const matching = candidates.sort((a, b) => Math.abs(a.meta.ordinal - (position.blockOrdinal ?? 0)) - Math.abs(b.meta.ordinal - (position.blockOrdinal ?? 0)))[0]
      ?? this.blocks.find(block => block.meta.id === position.blockId);
    if (matching) { const rect = matching.element.getBoundingClientRect(); this.scroll.scrollTop += rect.top - this.scroll.getBoundingClientRect().top + Math.max(1, rect.height) * position.blockOffsetRatio; return; }
    const heading = this.payload?.headings.find(h => h.id === position.headingId && (!position.headingText || h.text === position.headingText))
      ?? this.payload?.headings.find(h => h.text === position.headingText);
    if (heading) {
      const element = document.getElementById('vscmdr-heading-' + heading.id);
      if (element) { element.scrollIntoView({ block: 'start' }); return; }
    }
    if (this.blocks.length && position.sourceLine !== undefined) {
      const nearest = this.blocks.reduce((a, b) => Math.abs(a.meta.line - position.sourceLine!) <= Math.abs(b.meta.line - position.sourceLine!) ? a : b);
      this.scroll.scrollTop = nearest.top; return;
    }
    this.scroll.scrollTop = position.progressRatio * Math.max(0, this.scroll.scrollHeight - this.scroll.clientHeight);
  }
  userNavigation(): void { this.cancel(); }
  cancel(): void { this.generation++; this.restoring = false; this.anchorId = undefined; clearTimeout(this.timer); }
}

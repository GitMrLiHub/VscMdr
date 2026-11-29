import { literalMatches } from '../models';
interface Match { range?: Range; element: HTMLElement }
export class FindController {
  private matches: Match[] = [];
  private index = -1;
  private revision = 0;
  private capped = false;
  private timer?: ReturnType<typeof setTimeout>;
  private composing = false;
  private dirty = true;
  private suspended = false;
  private calculating = false;
  private pendingDirection = 0;
  private query = document.getElementById('query') as HTMLInputElement;
  private count = document.getElementById('find-count')!;
  private bar = document.getElementById('findbar')!;
  private layer = document.getElementById('find-layer')!;
  constructor(private content: HTMLElement, private scroll: HTMLElement, private userNavigation: () => void) {
    const schedule = () => {
      clearTimeout(this.timer); this.revision++;
      if (this.composing) return;
      this.timer = setTimeout(() => { void this.calculate(true); }, 120);
    };
    this.query.addEventListener('compositionstart', () => { this.composing = true; clearTimeout(this.timer); this.revision++; });
    this.query.addEventListener('compositionend', () => { this.composing = false; schedule(); });
    this.query.addEventListener('input', schedule);
    document.getElementById('case-sensitive')!.addEventListener('change', () => { void this.calculate(true); });
    document.getElementById('find-next')!.addEventListener('click', () => this.move(1));
    document.getElementById('find-previous')!.addEventListener('click', () => this.move(-1));
    document.getElementById('find-close')!.addEventListener('click', () => this.close());
    this.query.addEventListener('keydown', event => { if (event.isComposing || this.composing) return; if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); this.move(event.shiftKey ? -1 : 1); } if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); this.close(); } });
  }
  open(): void {
    const newlyOpened = this.bar.hidden;
    this.bar.hidden = false;
    if (newlyOpened) {
      const selection = window.getSelection?.();
      const text = selection?.toString() ?? '';
      if (text && text.length <= 256 && this.content.contains(selection?.anchorNode ?? null) && this.content.contains(selection?.focusNode ?? null)) {
        this.query.value = text; void this.calculate(true);
      }
    }
    this.query.focus(); this.query.select?.();
  }
  close(): void { this.bar.hidden = true; this.clear(); this.scroll.focus(); }
  clear(): void { clearTimeout(this.timer); this.composing = false; this.query.value = ''; this.revision++; this.matches = []; this.index = -1; this.pendingDirection = 0; this.calculating = false; this.count.textContent = ''; this.dirty = true; this.draw(); }
  refresh(): void { void this.calculate(); }
  suspend(): void { this.suspended = true; this.revision++; clearTimeout(this.timer); this.matches = []; this.pendingDirection = 0; this.calculating = false; this.dirty = true; this.draw(); }
  resume(): void { this.suspended = false; void this.calculate(); }
  private async calculate(navigate = false): Promise<void> {
    if (this.suspended) return;
    this.calculating = true;
    const revision = ++this.revision; const query = this.query.value;
    const previousIndex = this.index;
    if (this.composing) return;
    this.matches = []; this.index = -1; this.dirty = true; this.draw();
    if (!query) { this.calculating = false; this.pendingDirection = 0; this.count.textContent = ''; return; }
    this.count.textContent = '正在查找…';
    const blocks = new Map<HTMLElement, Array<{ node: Text; start: number; end: number }>>();
    const walker = document.createTreeWalker(this.content, 4);
    let count = 0, node: Node | null;
    while ((node = walker.nextNode())) {
      if (revision !== this.revision) return;
      const parent = node.parentElement;
      if (!parent || parent.closest('button,[data-reader-control],[hidden],script,style,select,input,[aria-hidden="true"]')) continue;
      const collapsed = parent.closest('details:not([open])');
      if (collapsed && !parent.closest('summary')) continue;
      const block = parent.closest<HTMLElement>('p,li,td,th,pre,summary,h1,h2,h3,h4,h5,h6') ?? parent.closest<HTMLElement>('[data-reader-block]') ?? parent;
      const segments = blocks.get(block) ?? [], start = segments.at(-1)?.end ?? 0;
      segments.push({ node: node as Text, start, end: start + (node.textContent?.length ?? 0) }); blocks.set(block, segments);
      if (++count % 500 === 0) await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    }
    if (revision !== this.revision) return;
    const sensitive = (document.getElementById('case-sensitive') as HTMLInputElement).checked;
    let capped = false;
    let scanned = 0;
    for (const [element, segments] of blocks) {
      if (revision !== this.revision) return;
      const text = segments.map(s => s.node.textContent).join('');
      for (const hit of literalMatches(text, query, sensitive, 5001)) {
        if (this.matches.length >= 5000) { capped = true; break; }
        const segment = (offset: number, inclusive: boolean) => {
          let low = 0, high = segments.length;
          while (low < high) { const middle = (low + high) >> 1; if (inclusive ? segments[middle].end >= offset : segments[middle].end > offset) high = middle; else low = middle + 1; }
          return segments[low];
        };
        const start = segment(hit.start, false), end = segment(hit.end, true);
        let range: Range | undefined;
        if (start && end) {
          const candidate = document.createRange();
          if (typeof candidate.setStart === 'function') { candidate.setStart(start.node, hit.start - start.start); candidate.setEnd(end.node, hit.end - end.start); range = candidate; }
        }
        this.matches.push({ range, element });
      }
      if (capped) break;
      if (++scanned % 128 === 0) await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    }
    if (revision !== this.revision) return;
    this.capped = capped;
    this.index = this.matches.length ? navigate ? 0 : Math.max(0, Math.min(previousIndex, this.matches.length - 1)) : -1;
    this.count.textContent = capped ? '超过 5,000 处，请缩小关键词' : this.matches.length ? (this.index + 1) + ' / ' + this.matches.length : '未找到';
    if (navigate && this.matches.length) { this.userNavigation(); this.reveal(this.matches[0]); }
    this.dirty = true; this.draw();
    this.calculating = false;
    if (this.pendingDirection) { const direction = this.pendingDirection; this.pendingDirection = 0; this.move(direction); }
  }
  move(direction: number): void {
    if (this.composing || this.suspended) return;
    if (this.calculating) { this.pendingDirection = Math.max(-100, Math.min(100, this.pendingDirection + direction)); return; }
    if (!this.matches.length) return;
    const wrapped = this.index + direction < 0 || this.index + direction >= this.matches.length;
    this.userNavigation(); this.index = ((this.index + direction) % this.matches.length + this.matches.length) % this.matches.length;
    const match = this.matches[this.index];
    this.reveal(match);
    this.count.textContent = (this.index + 1) + (this.capped ? ' / 超过 5,000' : ' / ' + this.matches.length) + (wrapped ? ' · 已回绕' : '');
    this.dirty = true; this.draw();
  }
  private reveal(match: Match): void {
    const rect = match.range?.getClientRects?.()[0];
    if (!rect || !rect.height) { match.element.scrollIntoView({ block: 'center' }); return; }
    const viewport = this.scroll.getBoundingClientRect();
    this.scroll.scrollTop += rect.top - viewport.top - Math.max(0, this.scroll.clientHeight - rect.height) / 2;
    const code = match.element.closest('pre,.table-scroll');
    if (code && code.scrollWidth > code.clientWidth) {
      const bounds = code.getBoundingClientRect();
      if (rect.left < bounds.left || rect.right > bounds.right) code.scrollLeft += rect.left - bounds.left - 16;
    }
  }
  draw(): void {
    const css = (globalThis as any).CSS, Highlight = (globalThis as any).Highlight;
    if (css?.highlights && Highlight) {
      if (!this.dirty) return;
      css.highlights.set('vscmdr-find', new Highlight(...this.matches.flatMap(m => m.range ? [m.range] : [])));
      css.highlights.set('vscmdr-current', new Highlight(...(this.matches[this.index]?.range ? [this.matches[this.index].range] : [])));
      this.dirty = false;
      return;
    }
    this.layer.replaceChildren();
    const viewport = this.scroll.getBoundingClientRect(); let painted = 0;
    for (const [i, match] of this.matches.entries()) {
      const bounds = match.element.getBoundingClientRect();
      if (bounds.bottom < viewport.top || bounds.top > viewport.bottom || !match.range?.getClientRects) continue;
      for (const rect of match.range.getClientRects()) {
        if (++painted > 200) return;
        const mark = document.createElement('span'); mark.className = i === this.index ? 'find-rect current' : 'find-rect';
        mark.style.left = rect.left + 'px'; mark.style.top = Math.max(viewport.top, rect.top) + 'px';
        mark.style.width = rect.width + 'px'; mark.style.height = Math.max(0, Math.min(viewport.bottom, rect.bottom) - Math.max(viewport.top, rect.top)) + 'px'; this.layer.append(mark);
      }
    }
  }
}

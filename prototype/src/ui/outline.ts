import { outlineTree, type Preferences, type OutlineNode } from '../models';
import type { Heading } from '../protocol';

export interface OutlineUiState { expanded: string[]; query: string; scrollTop: number }
export function readOutlineState(value: unknown): OutlineUiState | undefined {
  if (!value || typeof value !== 'object') return;
  const item = value as Partial<OutlineUiState>;
  if (!Array.isArray(item.expanded) || item.expanded.length > 10000 || typeof item.query !== 'string' || item.query.length > 256
    || typeof item.scrollTop !== 'number' || !Number.isFinite(item.scrollTop) || item.scrollTop < 0) return;
  let size = 0;
  const expanded: string[] = [];
  for (const id of item.expanded) {
    if (typeof id !== 'string' || id.length > 4096 || (size += id.length) > 256 * 1024) return;
    expanded.push(id);
  }
  return { expanded, query: item.query, scrollTop: item.scrollTop };
}

export class OutlineController {
  private headings: Heading[] = [];
  private expanded = new Set<string>();
  private current?: string;
  private focused?: string;
  private query = '';
  private composing = false;
  private preferences?: Preferences;
  private parents = new Map<string, string>();
  private children = new Map<string, string[]>();
  private initial?: OutlineUiState;
  private saveTimer?: ReturnType<typeof setTimeout>;
  private visible = false;
  private dirty = true;
  private filter = document.getElementById('outline-filter') as HTMLInputElement;
  private pane = document.getElementById('outline-pane')!;

  constructor(private root: HTMLElement, private onJump: (id: string) => void,
    private onChange: (state: OutlineUiState) => void = () => {}, initial?: OutlineUiState) {
    this.initial = initial;
    this.query = initial?.query ?? '';
    this.filter.value = this.query;
    const filter = () => { if (!this.composing) { this.query = this.filter.value; this.render(); this.save(); } };
    this.filter.addEventListener('compositionstart', () => { this.composing = true; });
    this.filter.addEventListener('compositionend', () => { this.composing = false; filter(); });
    this.filter.addEventListener('input', filter);
    document.getElementById('outline-clear')?.addEventListener('click', () => { this.filter.value = ''; this.query = ''; this.render(); this.save(); this.filter.focus(); });
    document.getElementById('expand-all')?.addEventListener('click', () => { this.expanded = new Set(this.headings.map(h => h.id)); this.render(); this.save(); });
    document.getElementById('collapse-all')?.addEventListener('click', () => { this.expanded.clear(); this.render(); this.save(); });
    this.pane.addEventListener('scroll', () => { clearTimeout(this.saveTimer); this.saveTimer = setTimeout(() => this.save(), 200); }, { passive: true });
    root.addEventListener('click', event => {
      const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('button') : null;
      if (button?.dataset.toggle !== undefined) {
        const id = button.dataset.toggle;
        this.expanded.has(id) ? this.expanded.delete(id) : this.expanded.add(id);
        this.focused = id; this.render(); this.focus(id); this.save();
      } else if (button?.dataset.heading !== undefined) this.onJump(button.dataset.heading);
    });
    root.addEventListener('focusin', event => {
      const button = event.target as HTMLButtonElement;
      if (!button.dataset.heading) return;
      this.focused = button.dataset.heading;
      for (const item of root.querySelectorAll<HTMLButtonElement>('button[data-heading]')) item.tabIndex = item === button ? 0 : -1;
    });
    root.addEventListener('keydown', event => this.keydown(event));
  }

  update(headings: Heading[], preferences: Preferences): void {
    const previous = new Set(this.headings.map(h => h.id)), current = new Set(headings.map(h => h.id));
    const depthChanged = this.preferences && this.preferences.outlineExpandDepth !== preferences.outlineExpandDepth;
    this.headings = headings; this.preferences = preferences;
    if (depthChanged) this.expanded.clear();
    for (const h of headings) if ((!previous.has(h.id) || depthChanged) && (preferences.outlineExpandDepth === 'all' || h.level < preferences.outlineExpandDepth)) this.expanded.add(h.id);
    if (this.initial && headings.length) {
      this.expanded = new Set(this.initial.expanded.filter(id => current.has(id)));
    }
    for (const id of this.expanded) if (!current.has(id)) this.expanded.delete(id);
    this.render();
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    if (visible && this.dirty) this.render();
  }

  highlight(id?: string): void {
    if (id === this.current) return;
    this.current = id;
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('button[data-heading]')) {
      if (button.dataset.heading === id) {
        button.setAttribute('aria-current', 'true');
        if (this.preferences?.outlineFollow && !button.closest('[hidden]')) button.scrollIntoView?.({ block: 'nearest' });
      } else button.removeAttribute('aria-current');
    }
  }

  private save(): void {
    const state = readOutlineState({ expanded: [...this.expanded], query: this.query, scrollTop: this.pane.scrollTop });
    if (state) this.onChange(state);
  }
  private focus(id?: string): void {
    if (id) this.root.querySelector<HTMLButtonElement>('button[data-heading="' + CSS.escape(id) + '"]')?.focus();
  }
  private keydown(event: KeyboardEvent): void {
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const visible = [...this.root.querySelectorAll<HTMLButtonElement>('button[data-heading]')].filter(b => !b.closest('[hidden]'));
    const button = event.target as HTMLButtonElement, index = visible.indexOf(button);
    if (index < 0) return;
    event.preventDefault();
    const id = button.dataset.heading!;
    let next = id;
    if (event.key === 'Home') next = visible[0].dataset.heading!;
    else if (event.key === 'End') next = visible[visible.length - 1].dataset.heading!;
    else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') next = visible[Math.max(0, Math.min(visible.length - 1, index + (event.key === 'ArrowUp' ? -1 : 1)))].dataset.heading!;
    else if (event.key === 'ArrowRight') {
      if (!this.expanded.has(id) && this.children.get(id)?.length) this.expanded.add(id);
      else next = this.children.get(id)?.[0] ?? id;
    } else if (this.expanded.has(id) && this.children.get(id)?.length) this.expanded.delete(id);
    else next = this.parents.get(id) ?? id;
    this.focused = next; this.render(); this.focus(next); this.save();
  }

  private render(): void {
    if (!this.visible) { this.dirty = true; return; }
    this.dirty = false;
    const hadFocus = this.root.contains(document.activeElement), scrollTop = this.pane.scrollTop;
    this.parents.clear(); this.children.clear();
    const query = this.query.trim().toLocaleLowerCase();
    const count = this.headings.filter(h => h.text.toLocaleLowerCase().includes(query)).length;
    const status = document.getElementById('outline-count');
    if (status) status.textContent = query ? count + ' / ' + this.headings.length + ' 个标题' : this.headings.length + ' 个标题';
    if (!this.headings.length) { this.root.textContent = '本文没有标题'; return; }
    const matches = (node: OutlineNode<Heading>): boolean => node.heading.text.toLocaleLowerCase().includes(query) || node.children.some(matches);
    const build = (nodes: OutlineNode<Heading>[], level: number, parent?: string) => {
      const list = document.createElement('ol'); list.setAttribute('role', level === 1 ? 'tree' : 'group');
      for (const node of nodes) {
        if (query && !matches(node)) continue;
        const id = node.heading.id;
        if (parent) this.parents.set(id, parent);
        this.children.set(id, node.children.filter(child => !query || matches(child)).map(child => child.heading.id));
        const li = document.createElement('li'), row = document.createElement('div'); row.className = 'outline-row';
        const expanded = Boolean(query) || this.expanded.has(id);
        const toggle = document.createElement('button'); toggle.type = 'button'; toggle.className = 'outline-toggle'; toggle.tabIndex = -1;
        toggle.textContent = node.children.length ? expanded ? '▾' : '▸' : ''; toggle.dataset.toggle = id;
        toggle.disabled = !node.children.length; toggle.setAttribute('aria-label', expanded ? '折叠章节' : '展开章节');
        const button = document.createElement('button'); button.type = 'button'; button.dataset.heading = id;
        button.textContent = node.heading.text || '未命名标题'; button.title = node.heading.text;
        button.setAttribute('role', 'treeitem'); button.setAttribute('aria-level', String(level)); button.tabIndex = -1;
        if (node.children.length) button.setAttribute('aria-expanded', String(expanded));
        if (id === this.current) button.setAttribute('aria-current', 'true');
        row.append(toggle, button); li.append(row);
        if (node.children.length) { const children = build(node.children, level + 1, id); children.hidden = !expanded; li.append(children); }
        list.append(li);
      }
      return list;
    };
    const list = build(outlineTree(this.headings), 1);
    this.root.replaceChildren(list);
    const visible = [...this.root.querySelectorAll<HTMLButtonElement>('button[data-heading]')].filter(b => !b.closest('[hidden]'));
    const active = visible.find(b => b.dataset.heading === this.focused) ?? visible[0];
    if (active) { active.tabIndex = 0; this.focused = active.dataset.heading; }
    if (!list.children.length) this.root.textContent = '没有匹配的标题';
    this.pane.scrollTop = scrollTop;
    if (this.initial && this.headings.length) { this.pane.scrollTop = this.initial.scrollTop; this.initial = undefined; }
    if (hadFocus) this.focus(this.focused);
  }
}

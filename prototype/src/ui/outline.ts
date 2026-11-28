import { outlineTree, type Preferences, type OutlineNode } from '../models';
import type { Heading } from '../protocol';
export class OutlineController {
  private headings: Heading[] = [];
  private expanded = new Set<string>();
  private current?: string;
  private query = '';
  private preferences?: Preferences;
  constructor(private root: HTMLElement, private onJump: (id: string) => void) {
    document.getElementById('outline-filter')?.addEventListener('input', event => { this.query = (event.target as HTMLInputElement).value.trim().toLocaleLowerCase(); this.render(); });
    document.getElementById('expand-all')?.addEventListener('click', () => { this.expanded = new Set(this.headings.map(h => h.id)); this.render(); });
    document.getElementById('collapse-all')?.addEventListener('click', () => { this.expanded.clear(); this.render(); });
    root.addEventListener('click', event => {
      const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('button') : null;
      if (button?.dataset.toggle !== undefined) { const id = button.dataset.toggle; this.expanded.has(id) ? this.expanded.delete(id) : this.expanded.add(id); this.render(); }
      else if (button?.dataset.heading !== undefined) this.onJump(button.dataset.heading);
    });
    root.addEventListener('keydown', event => {
      if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      const buttons = [...root.querySelectorAll<HTMLButtonElement>('button[data-heading]')].filter(b => !b.closest('[hidden]'));
      const current = event.target as HTMLButtonElement, index = buttons.indexOf(current); if (index < 0) return;
      event.preventDefault();
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') buttons[Math.max(0, Math.min(buttons.length - 1, index + (event.key === 'ArrowUp' ? -1 : 1)))]?.focus();
      else { const id = current.dataset.heading!; if (event.key === 'ArrowRight') this.expanded.add(id); else this.expanded.delete(id); this.render(); root.querySelector<HTMLButtonElement>('button[data-heading="' + CSS.escape(id) + '"]')?.focus(); }
    });
  }
  update(headings: Heading[], preferences: Preferences): void {
    const previous = new Set(this.headings.map(h => h.id)), current = new Set(headings.map(h => h.id));
    const depthChanged = this.preferences && this.preferences.outlineExpandDepth !== preferences.outlineExpandDepth;
    this.headings = headings; this.preferences = preferences;
    if (depthChanged) this.expanded.clear();
    for (const h of headings) if ((!previous.has(h.id) || depthChanged) && (preferences.outlineExpandDepth === 'all' || h.level < preferences.outlineExpandDepth)) this.expanded.add(h.id);
    for (const id of this.expanded) if (!current.has(id)) this.expanded.delete(id);
    this.render();
  }
  highlight(id?: string): void {
    if (id === this.current) return; this.current = id;
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('button[data-heading]')) {
      if (button.dataset.heading === id) { button.setAttribute('aria-current', 'true'); if (this.preferences?.outlineFollow && !button.closest('[hidden]')) button.scrollIntoView?.({ block: 'nearest' }); }
      else button.removeAttribute('aria-current');
    }
  }
  private render(): void {
    if (!this.headings.length) { this.root.textContent = '本文没有标题'; return; }
    const matches = (node: OutlineNode<Heading>): boolean => node.heading.text.toLocaleLowerCase().includes(this.query) || node.children.some(matches);
    const build = (nodes: OutlineNode<Heading>[], level: number) => {
      const list = document.createElement('ol'); list.setAttribute('role', level === 1 ? 'tree' : 'group');
      for (const node of nodes) {
        if (this.query && !matches(node)) continue;
        const li = document.createElement('li'), row = document.createElement('div'); row.className = 'outline-row';
        const expanded = Boolean(this.query) || this.expanded.has(node.heading.id);
        const toggle = document.createElement('button'); toggle.type = 'button'; toggle.className = 'outline-toggle'; toggle.tabIndex = -1;
        toggle.textContent = node.children.length ? expanded ? '▾' : '▸' : ''; toggle.dataset.toggle = node.heading.id;
        toggle.disabled = !node.children.length; toggle.setAttribute('aria-label', expanded ? '折叠章节' : '展开章节');
        const button = document.createElement('button'); button.type = 'button'; button.dataset.heading = node.heading.id;
        button.textContent = node.heading.text || '未命名标题'; button.title = node.heading.text;
        button.setAttribute('role', 'treeitem'); button.setAttribute('aria-level', String(level));
        if (node.children.length) button.setAttribute('aria-expanded', String(expanded));
        if (node.heading.id === this.current) button.setAttribute('aria-current', 'true');
        row.append(toggle, button); li.append(row);
        if (node.children.length) { const children = build(node.children, level + 1); children.hidden = !expanded; li.append(children); }
        list.append(li);
      }
      return list;
    };
    const list = build(outlineTree(this.headings), 1);
    this.root.replaceChildren(list);
    if (!list.children.length) this.root.textContent = '没有匹配的标题';
  }
}

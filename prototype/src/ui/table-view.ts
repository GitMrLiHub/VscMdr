import type { ModalCoordinator } from './modal';
import type { LayoutController } from './layout';
import type { FindController } from './find';
export class TableViewer {
  private root = document.getElementById('table-panel')!;
  constructor(private modal: ModalCoordinator, private layout: LayoutController, private find: FindController, private changed: () => void) {
    document.getElementById('table-close')!.addEventListener('click', () => modal.close('user'));
  }
  measure(content: HTMLElement): void {
    for (const viewport of content.querySelectorAll<HTMLElement>('.table-scroll')) {
      const hint = viewport.parentElement?.querySelector<HTMLElement>('.table-hint');
      if (hint) hint.hidden = viewport.scrollWidth <= viewport.clientWidth + 1;
    }
  }
  open(wrapper: HTMLElement, trigger: HTMLElement): void {
    this.modal.close('replace');
    const table = wrapper.querySelector('table'), parent = table?.parentElement;
    if (!table || !parent) return;
    this.layout.cancel(); this.layout.publish(); const reflow = this.layout.captureReflow(), pause = this.layout.pause();
    const documentView = document.getElementById('document')!, width = documentView.clientWidth, height = documentView.clientHeight;
    this.find.suspend();
    const oldTableHeight = table.getBoundingClientRect().height;
    const placeholder = document.createElement('div'); placeholder.className = 'table-placeholder'; placeholder.style.height = oldTableHeight + 'px';
    const horizontal = parent.scrollLeft; table.replaceWith(placeholder);
    const viewport = document.getElementById('table-viewport')!; viewport.replaceChildren(table);
    const copy = document.getElementById('table-modal-copy') as HTMLButtonElement;
    copy.dataset.tableCopy = wrapper.dataset.tableIndex;
    copy.disabled = wrapper.querySelector('[data-unavailable]') !== null;
    document.getElementById('table-modal-status')!.textContent = '';
    document.getElementById('table-description')!.textContent = '表格 ' + (Number(wrapper.dataset.tableIndex) + 1) + ' · ' + table.rows.length + ' 行';
    this.modal.open(this.root, reason => {
      // Restore synchronously before any caller may replace the content tree.
      if (placeholder.isConnected) placeholder.replaceWith(table); else table.remove();
      parent.scrollLeft = horizontal; viewport.replaceChildren(); delete copy.dataset.tableCopy;
      pause.release(); this.find.resume(); this.changed();
      if (reason === 'user' && (documentView.clientWidth !== width || documentView.clientHeight !== height || Math.abs(table.getBoundingClientRect().height - oldTableHeight) > 1)) this.layout.restoreReflow(reflow);
    }, trigger);
    viewport.scrollTop = 0; viewport.scrollLeft = horizontal;
  }
}

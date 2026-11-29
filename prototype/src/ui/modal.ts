export type CloseReason = 'user' | 'navigation' | 'find' | 'loading' | 'replace' | 'dispose' | 'inactive';
export class ModalCoordinator {
  private entry?: { root: HTMLElement; cleanup(reason: CloseReason): void; trigger?: HTMLElement };
  constructor(private surface: HTMLElement, private fallback: HTMLElement, private changed: () => void) {
    document.addEventListener('keydown', event => {
      const root = this.entry?.root; if (!root || event.isComposing) return;
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); this.close('user'); }
      if (event.key === 'Tab') {
        const nodes = [...root.querySelectorAll<HTMLElement>('button,input,select,textarea,a[href],[tabindex]')]
          .filter(node => !node.hasAttribute('disabled') && node.tabIndex !== -1 && !node.closest('[hidden],[inert]'));
        if (!nodes.length) { event.preventDefault(); root.focus(); return; }
        const index = nodes.indexOf(document.activeElement as HTMLElement);
        const next = index < 0 ? event.shiftKey ? nodes.length - 1 : 0 : (index + (event.shiftKey ? -1 : 1) + nodes.length) % nodes.length;
        event.preventDefault(); nodes[next]?.focus();
      }
    }, true);
  }
  get root(): HTMLElement | undefined { return this.entry?.root; }
  open(root: HTMLElement, cleanup: (reason: CloseReason) => void, trigger?: HTMLElement): void {
    const origin = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : undefined);
    this.close('replace');
    this.entry = { root, cleanup, trigger: origin }; root.hidden = false; this.surface.inert = true;
    root.querySelector<HTMLElement>('button:not(:disabled),input,select,[tabindex]')?.focus(); this.changed();
  }
  close(reason: CloseReason): void {
    const entry = this.entry; if (!entry) return;
    this.entry = undefined; entry.cleanup(reason); entry.root.hidden = true; this.surface.inert = false;
    if (reason === 'user') {
      if (entry.trigger?.isConnected && !entry.trigger.closest('[hidden],[inert]')) entry.trigger.focus(); else this.fallback.focus();
    }
    this.changed();
  }
}

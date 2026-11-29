import type { ModalCoordinator } from './modal';
import type { LayoutController } from './layout';

/** Reuses only a decoded local raster URI already accepted by the host. */
export class ImageViewer {
  private viewport = document.getElementById('image-viewport')!;
  private image = document.getElementById('image-view-content') as HTMLImageElement;
  private root = document.getElementById('image-panel')!;
  private scale = 1; private x = 0; private y = 0; private width = 0; private height = 0;
  private dragging?: { pointer: number; x: number; y: number };
  private openVersion = 0;
  private fitMode = true;
  private reflowed = false;
  constructor(private modal: ModalCoordinator, private layout: LayoutController) {
    document.getElementById('image-close')!.addEventListener('click', () => modal.close('user'));
    document.getElementById('image-fit')!.addEventListener('click', () => this.fit());
    document.getElementById('image-actual')!.addEventListener('click', () => this.zoom(1));
    document.getElementById('image-in')!.addEventListener('click', () => this.zoom(this.scale * 1.2));
    document.getElementById('image-out')!.addEventListener('click', () => this.zoom(this.scale / 1.2));
    this.viewport.addEventListener('wheel', event => {
      if (event.ctrlKey || event.metaKey) return;
      event.preventDefault(); const rect = this.viewport.getBoundingClientRect();
      const delta = Math.max(-240, Math.min(240, event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? this.viewport.clientHeight : 1)));
      this.zoom(this.scale * Math.exp(-delta * .002), event.clientX - rect.left - rect.width / 2, event.clientY - rect.top - rect.height / 2);
    }, { passive: false });
    this.viewport.addEventListener('pointerdown', event => {
      if (event.button !== 0) return; event.preventDefault();
      this.dragging = { pointer: event.pointerId, x: event.clientX - this.x, y: event.clientY - this.y };
      this.viewport.setPointerCapture?.(event.pointerId);
    });
    this.viewport.addEventListener('pointermove', event => {
      if (this.dragging?.pointer !== event.pointerId) return;
      this.x = event.clientX - this.dragging.x; this.y = event.clientY - this.dragging.y; this.paint();
    });
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) this.viewport.addEventListener(name, () => { this.dragging = undefined; });
    this.root.addEventListener('keydown', event => {
      if (event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;
      if (['+', '=', '-', '0', '1', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) event.preventDefault();
      if (event.key === '+' || event.key === '=') this.zoom(this.scale * 1.2);
      else if (event.key === '-') this.zoom(this.scale / 1.2);
      else if (event.key === '0') this.fit();
      else if (event.key === '1') this.zoom(1);
      else if (event.key.startsWith('Arrow')) { this.x += event.key === 'ArrowLeft' ? 40 : event.key === 'ArrowRight' ? -40 : 0; this.y += event.key === 'ArrowUp' ? 40 : event.key === 'ArrowDown' ? -40 : 0; this.paint(); }
    });
    window.addEventListener('resize', () => { if (!this.root.hidden) { this.reflowed = true; if (this.fitMode) this.fit(); else this.paint(); } });
    window.addEventListener('blur', () => { this.dragging = undefined; });
  }
  open(source: HTMLImageElement, version: number, trigger: HTMLElement): void {
    if (!source.isConnected || !source.complete || !source.naturalWidth || !/^data:image\/(?:png|jpeg|gif|webp|bmp);base64,/i.test(source.src)) return;
    this.modal.close('navigation'); this.layout.cancel(); this.layout.publish();
    const position = this.layout.capture(), pause = this.layout.pause();
    this.openVersion = version; this.reflowed = false; this.width = source.naturalWidth; this.height = source.naturalHeight;
    this.image.src = source.src; this.image.alt = source.alt;
    document.getElementById('image-description')!.textContent = (source.alt || '图片 ' + (Number(source.dataset.resourceId) + 1)) + ' · ' + this.width + ' × ' + this.height + ' CSS 像素';
    this.modal.open(this.root, reason => {
      this.openVersion = 0; this.dragging = undefined; this.image.removeAttribute('src'); pause.release();
      if (reason === 'user' && this.reflowed && position) this.layout.restore(position);
    }, trigger);
    this.fit();
  }
  private fitScale(): number { return Math.min(1, this.viewport.clientWidth / this.width, this.viewport.clientHeight / this.height); }
  private fit(): void { if (!this.viewport.clientWidth || !this.viewport.clientHeight) return; this.fitMode = true; this.x = this.y = 0; this.scale = this.fitScale(); this.paint(); }
  private zoom(next: number, cx = 0, cy = 0): void {
    if (![next, cx, cy].every(Number.isFinite) || !this.viewport.clientWidth || !this.viewport.clientHeight) return;
    this.fitMode = false; next = Math.max(Math.min(.1, this.fitScale()), Math.min(4, next));
    this.x = cx - (cx - this.x) * next / this.scale; this.y = cy - (cy - this.y) * next / this.scale;
    this.scale = next; this.paint();
  }
  private paint(): void {
    if (!this.openVersion) return;
    const boundX = Math.max(0, (this.width * this.scale - this.viewport.clientWidth) / 2);
    const boundY = Math.max(0, (this.height * this.scale - this.viewport.clientHeight) / 2);
    this.x = Math.max(-boundX, Math.min(boundX, this.x)); this.y = Math.max(-boundY, Math.min(boundY, this.y));
    this.image.style.width = this.width + 'px'; this.image.style.height = this.height + 'px';
    this.image.style.transform = 'translate(-50%,-50%) translate(' + this.x + 'px,' + this.y + 'px) scale(' + this.scale + ')';
    document.getElementById('image-scale')!.textContent = Math.round(this.scale * 100) + '%';
  }
}

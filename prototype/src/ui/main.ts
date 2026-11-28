import type { PageMessage, ReaderPayload } from '../protocol';
import { defaults, type Preferences, type ReadingPosition, type StateSnapshot } from '../models';
import { OutlineController } from './outline';
import { FindController } from './find';
import { LayoutController } from './layout';

declare function acquireVsCodeApi(): { postMessage(value: unknown): void; getState?(): { position?: ReadingPosition }; setState?(value: unknown): void };
const api = acquireVsCodeApi(), token = document.body.dataset.token!, home = document.body.dataset.home === 'true';
const pageId = globalThis.crypto?.randomUUID?.() ?? 'page-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
const pageStartedAt = Date.now();
document.body.dataset.pageId = pageId; document.body.dataset.pageStartedAt = String(pageStartedAt);
function required<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id); if (!node) throw new Error('Missing UI element: ' + id); return node as T;
}
const scroll = required('document'), content = required('content'), notice = required('notice'), state = required('state');
let current: ReaderPayload | undefined, latestRequest = 0, rendering = 0, preferences: Preferences = { ...defaults };
let snapshot: StateSnapshot = { preferences, preferencesRevision: 0, recent: [], closed: [] };
let scheduled = false, stale = false, lastPositionAt = 0, copyTimer: ReturnType<typeof setTimeout> | undefined;
let positionTimer: ReturnType<typeof setTimeout> | undefined;
let pendingJump: { version: number; id: string; requestId?: number; epoch: number } | undefined, pendingPosition: { version: number; position: ReadingPosition; requestId?: number } | undefined;
let navigationEpoch = 0, latestNavigation = 0, headingsDirty = true;
let preferencesApplied = false;
let headingOffsets: Array<{ id: string; top: number }> = [];
let savedPosition = api.getState?.()?.position, focusedBeforeDialog: HTMLElement | undefined;
const resourceQueue = new Map<number, Map<number, { data?: string; error?: string }>>();
const resourceCompletion = new Map<number, string[]>();
const send = (message: PageMessage) => api.postMessage({ ...message, token, pageId, pageStartedAt });
const announce = (message: string) => { notice.hidden = !message; notice.textContent = message; };
const layout = new LayoutController(scroll, position => {
  if (!current || document.body.dataset.active === 'false' || document.visibilityState === 'hidden') return;
  savedPosition = position; api.setState?.({ position });
  send({ type: 'position', version: current.version, position });
});
const outline = new OutlineController(required('outline'), id => {
  if (!current) return; userNavigation(); layout.publish();
  send({ type: 'navigate', version: current.version, id });
});
const find = new FindController(content, scroll, userNavigation);

function codeTheme(): void {
  const dark = preferences.theme === 'dark' || preferences.theme === 'system' && (document.body.classList.contains('vscode-dark') || document.body.classList.contains('vscode-high-contrast'));
  required<HTMLLinkElement>('code-light').disabled = dark; required<HTMLLinkElement>('code-dark').disabled = !dark;
}
function applyPreferences(next: Preferences): void {
  if (preferencesApplied && Object.keys(defaults).every(key => next[key as keyof Preferences] === preferences[key as keyof Preferences])) return;
  preferencesApplied = true;
  const epoch = navigationEpoch;
  headingsDirty = true;
  const position = current ? layout.capture() : undefined; preferences = { ...defaults, ...next };
  const root = document.documentElement;
  root.dataset.theme = preferences.theme; root.dataset.outline = String(preferences.outlineVisible); root.dataset.longTitle = preferences.outlineLongTitle;
  root.style.setProperty('--reader-font', preferences.fontFamily);
  root.style.setProperty('--reader-size', preferences.fontSizePx + 'px');
  root.style.setProperty('--reader-line-height', String(preferences.lineHeight));
  root.style.setProperty('--reader-width', preferences.contentMaxWidthPx + 'px');
  root.style.setProperty('--outline-width', preferences.outlineWidthPx + 'px');
  required('splitter').setAttribute('aria-valuenow', String(preferences.outlineWidthPx));
  for (const input of required('settings').querySelectorAll<HTMLInputElement | HTMLSelectElement>('[name]')) {
    const value = preferences[input.name as keyof Preferences];
    if (input instanceof HTMLInputElement && input.type === 'checkbox') input.checked = Boolean(value);
    else input.value = String(value);
  }
  outline.update(current?.headings ?? [], preferences); codeTheme();
  if (position) requestAnimationFrame(() => { if (epoch !== navigationEpoch) return; layout.recalculate(); layout.restore(position); updateProgress(); find.draw(); });
}
function updateProgress(): void {
  scheduled = false;
  const total = scroll.scrollHeight - scroll.clientHeight;
  required('progress').textContent = current ? Math.round(total > 0 ? scroll.scrollTop / total * 100 : 100) + '%' : '';
  if (current) {
    if (headingsDirty) {
      const rootTop = scroll.getBoundingClientRect().top;
      headingOffsets = current.headings.flatMap(h => { const element = document.getElementById('vscmdr-heading-' + h.id); return element ? [{ id: h.id, top: element.getBoundingClientRect().top - rootTop + scroll.scrollTop }] : []; });
      headingsDirty = false;
    }
    let active = current.headings[0]?.id;
    let low = 0, high = headingOffsets.length;
    while (low < high) { const middle = (low + high) >> 1; if (headingOffsets[middle].top <= scroll.scrollTop + 24) low = middle + 1; else high = middle; }
    if (low) active = headingOffsets[low - 1].id;
    outline.highlight(active);
  }
  find.draw();
}
function jump(id: string): void {
  if (!current) return;
  layout.cancel();
  if (!id) scroll.scrollTop = 0;
  else if (current.headings.some(h => h.id === id)) document.getElementById('vscmdr-heading-' + id)?.scrollIntoView({ block: 'start' });
  else { announce('目标章节未找到，文档仍可继续阅读。'); return; }
  updateProgress(); layout.publish();
}
function missingImage(image: HTMLImageElement): void {
  const span = document.createElement('span'); span.className = 'resource-error'; span.textContent = '图片未加载：' + (image.alt || '未命名图片');
  image.replaceWith(span); requestAnimationFrame(() => { layout.recalculate(); updateProgress(); });
}
function resource(version: number, index: number, value: { data?: string; error?: string }): void {
  if (version < (current?.version ?? 0) || version < latestRequest) return;
  const items = resourceQueue.get(version) ?? new Map(); items.set(index, value); resourceQueue.set(version, items);
  if (current?.version !== version) return;
  const image = content.querySelector<HTMLImageElement>('img[data-resource-id="' + index + '"]');
  if (!image) return;
  if (value.data) {
    image.addEventListener('error', () => missingImage(image), { once: true });
    image.src = value.data;
    image.addEventListener('load', () => { layout.recalculate(); updateProgress(); }, { once: true });
  } else missingImage(image);
}
function finishRender(payload: ReaderPayload, previous?: ReadingPosition, epoch = navigationEpoch): void {
  if (payload.version !== rendering || payload.version < latestRequest) return;
  current = payload; stale = false; headingsDirty = true; clearTimeout(copyTimer); required('copy-state').textContent = '';
  required('path').textContent = payload.path; required('path').title = payload.path;
  state.textContent = '只读';
  required('encoding-state').textContent = (payload.encoding ?? 'utf-8').toUpperCase();
  required<HTMLSelectElement>('encoding').value = payload.encoding ?? 'utf-8';
  required('recovery').hidden = true;
  announce(payload.warnings.join(' ')); layout.setPayload(payload);
  outline.update(payload.headings, preferences);
  for (const image of content.querySelectorAll<HTMLImageElement>('img[data-resource-id]')) {
    const id = Number(image.dataset.resourceId), data = payload.imageData[String(id)];
    if (data) resource(payload.version, id, { data });
    else if (!payload.resourcesPending) missingImage(image);
  }
  for (const [id, value] of resourceQueue.get(payload.version) ?? []) resource(payload.version, id, value);
  for (const version of resourceQueue.keys()) if (version < payload.version) resourceQueue.delete(version);
  const warnings = resourceCompletion.get(payload.version);
  if (warnings) announce(warnings.join(' '));
  for (const version of resourceCompletion.keys()) if (version < payload.version) resourceCompletion.delete(version);
  const position = pendingPosition?.version === payload.version ? pendingPosition.position : payload.position ?? previous ?? savedPosition;
  requestAnimationFrame(() => {
    if (current !== payload) return;
    if (epoch !== navigationEpoch) { layout.cancel(); layout.publish(); }
    else if (pendingJump?.version === payload.version && pendingJump.epoch === navigationEpoch) {
      jump(pendingJump.id); if (pendingJump.requestId) send({ type: 'navigated', version: payload.version, requestId: pendingJump.requestId }); pendingJump = undefined;
    } else { layout.restore(position); if (pendingPosition?.requestId) send({ type: 'navigated', version: payload.version, requestId: pendingPosition.requestId }); }
    pendingPosition = undefined;
    updateProgress(); find.refresh(); send({ type: 'rendered', version: payload.version });
  });
}
function render(payload: ReaderPayload): void {
  if (!payload || !Number.isSafeInteger(payload.version) || payload.version < 1 || payload.version < latestRequest || payload.version < (current?.version ?? 0)) return;
  latestRequest = rendering = payload.version;
  const epoch = navigationEpoch;
  const previous = current?.path === payload.path ? layout.capture() : undefined;
  const fragments = payload.fragments;
  if (!fragments || payload.html && payload.html.length < 256 * 1024) { content.innerHTML = payload.html || '<p class="empty">文档为空。</p>'; finishRender(payload, previous, epoch); return; }
  const staging = document.createDocumentFragment(); let index = 0, nodes = 0;
  const step = () => {
    if (rendering !== payload.version || latestRequest !== payload.version) return;
    const started = Date.now();
    while (index < fragments.length && Date.now() - started < 8) {
      const template = document.createElement('template'); template.innerHTML = fragments[index++];
      nodes += template.content.querySelectorAll('*').length;
      if (nodes > 200000) { rendering = -1; send({ type: 'renderFailed', version: payload.version, message: '正文节点超过保护上限，请使用较小文档。' }); return; }
      staging.append(template.content);
    }
    if (index < fragments.length) requestAnimationFrame(step);
    else { content.replaceChildren(staging); finishRender(payload, previous, epoch); }
  };
  requestAnimationFrame(step);
}

function recentList(root: HTMLElement | null, items: StateSnapshot['recent'], closed = false): void {
  if (!root) return;
  root.replaceChildren();
  if (!items.length) { root.textContent = closed ? '暂无最近关闭的文档' : '暂无最近阅读'; return; }
  for (const entry of items) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'recent-item'; button.title = entry.path;
    const name = document.createElement('strong'), description = document.createElement('span');
    name.textContent = entry.path.replace(/\\/g, '/').split('/').pop() ?? entry.path;
    description.textContent = entry.path; button.append(name, description);
    button.addEventListener('click', () => { closeDialog(); layout.publish(); send({ type: 'openRecent', path: entry.path, recordId: closed ? entry.recordId : undefined }); });
    root.append(button);
  }
}
function openDialog(id: string): void {
  focusedBeforeDialog = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
  required('recent-panel').hidden = id !== 'recent-panel'; required('settings').hidden = id !== 'settings';
  required(id).querySelector<HTMLElement>('button,input,select')?.focus();
}
function closeDialog(): void { required('recent-panel').hidden = true; required('settings').hidden = true; focusedBeforeDialog?.focus(); }
function handleUi(action: string): void {
  if (action === 'find' && !home) find.open();
  if (action === 'settings') openDialog('settings');
  if (action === 'recent') openDialog('recent-panel');
}
function action(name: 'home' | 'back' | 'forward' | 'restore' | 'clearRecent' | 'allowLarge'): void {
  userNavigation(); layout.publish(); send({ type: 'action', action: name });
}

document.getElementById('open')?.addEventListener('click', () => { layout.publish(); send({ type: 'open' }); });
for (const [id, name] of Object.entries({ 'clear-recent': 'clearRecent', 'allow-large': 'allowLarge' } as const)) {
  required(id).addEventListener('click', () => action(name));
}
required('recent-close').addEventListener('click', closeDialog); required('settings-close').addEventListener('click', closeDialog);
required('reset-settings').addEventListener('click', () => send({ type: 'preferences', patch: defaults }));
required('retry-encoding').addEventListener('click', () => send({ type: 'encoding', encoding: required<HTMLSelectElement>('encoding').value as 'utf-8' | 'gbk' | 'gb18030' }));
required('cancel-load').addEventListener('click', () => { rendering = -1; send({ type: 'cancel' }); });
required('settings').addEventListener('change', event => {
  const input = event.target as HTMLInputElement | HTMLSelectElement; if (!input.name) return;
  const value = input instanceof HTMLInputElement && input.type === 'checkbox' ? input.checked
    : ['fontSizePx', 'lineHeight', 'contentMaxWidthPx', 'outlineWidthPx'].includes(input.name) ? Number(input.value)
    : input.name === 'outlineExpandDepth' && input.value !== 'all' ? Number(input.value) : input.value;
  send({ type: 'preferences', patch: { [input.name]: value } });
});
const splitter = required('splitter');
let dragging = false, width = preferences.outlineWidthPx;
splitter.addEventListener('pointerdown', event => { width = preferences.outlineWidthPx; dragging = true; splitter.setPointerCapture?.(event.pointerId); });
splitter.addEventListener('pointermove', event => {
  if (!dragging) return; width = Math.max(160, Math.min(480, event.clientX));
  document.documentElement.style.setProperty('--outline-width', width + 'px'); layout.recalculate();
});
splitter.addEventListener('pointerup', () => { if (!dragging) return; dragging = false; send({ type: 'preferences', patch: { outlineWidthPx: width } }); });
const cancelResize = () => { if (dragging) { dragging = false; document.documentElement.style.setProperty('--outline-width', preferences.outlineWidthPx + 'px'); layout.recalculate(); } };
splitter.addEventListener('pointercancel', cancelResize); splitter.addEventListener('lostpointercapture', cancelResize);
splitter.addEventListener('keydown', event => {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  event.preventDefault(); send({ type: 'preferences', patch: { outlineWidthPx: Math.max(160, Math.min(480, preferences.outlineWidthPx + (event.key === 'ArrowLeft' ? -10 : 10))) } });
});
content.addEventListener('click', event => {
  if (!current || !(event.target instanceof Element)) return;
  const link = event.target.closest<HTMLAnchorElement>('a[data-link-id]'), copy = event.target.closest<HTMLButtonElement>('button[data-copy-id]');
  if (link) { event.preventDefault(); userNavigation(); layout.publish(); send({ type: 'link', version: current.version, index: Number(link.dataset.linkId) }); }
  else if (copy) send({ type: 'copy', version: current.version, index: Number(copy.dataset.copyId) });
});
for (const type of ['dragover', 'drop']) document.addEventListener(type, event => { event.preventDefault(); event.stopPropagation(); if (type === 'drop') announce('请使用“打开文件”选择 Markdown，或将文件拖到 VscMdr.exe。'); });
scroll.addEventListener('scroll', () => {
  if (!scheduled) { scheduled = true; requestAnimationFrame(updateProgress); }
  if (Date.now() - lastPositionAt > 200) { lastPositionAt = Date.now(); layout.publish(); }
  clearTimeout(positionTimer); positionTimer = setTimeout(() => { lastPositionAt = Date.now(); layout.publish(); }, 200);
}, { passive: true });
function userNavigation(): void { navigationEpoch++; if (pendingJump?.requestId) send({ type: 'navigated', version: pendingJump.version, requestId: pendingJump.requestId }); pendingJump = undefined; layout.userNavigation(); }
for (const type of ['wheel', 'touchstart', 'pointerdown']) scroll.addEventListener(type, userNavigation, { passive: true });
scroll.addEventListener('keydown', event => { if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' '].includes(event.key)) userNavigation(); });
content.addEventListener('toggle', () => { layout.recalculate(); find.refresh(); }, true);
scroll.addEventListener('load', () => { headingsDirty = true; layout.recalculate(); updateProgress(); }, true);
window.addEventListener('resize', () => { headingsDirty = true; layout.recalculate(); updateProgress(); });
window.addEventListener('blur', () => layout.publish());
document.addEventListener('keydown', event => {
  const overlay = !required('settings').hidden ? required('settings') : !required('recent-panel').hidden ? required('recent-panel') : undefined;
  if (overlay && event.key === 'Escape') { event.preventDefault(); closeDialog(); return; }
  if (overlay && event.key === 'Tab') {
    const nodes = [...overlay.querySelectorAll<HTMLElement>('button,input,select')].filter(n => !n.hasAttribute('disabled'));
    const index = nodes.indexOf(document.activeElement as HTMLElement), next = (index + (event.shiftKey ? -1 : 1) + nodes.length) % nodes.length;
    event.preventDefault(); nodes[next]?.focus();
  }
  if (event.ctrlKey && event.key.toLowerCase() === 'f' && !home) { event.preventDefault(); find.open(); }
  if (event.key === 'Escape' && !required('findbar').hidden) { event.preventDefault(); find.close(); }
});
window.addEventListener('message', (event: MessageEvent) => {
  const message = event.data; if (!message || message.token !== token) return;
  if (message.pageId && message.pageId !== pageId) { document.body.dataset.active = 'false'; return; }
  if (message.type === 'render') render(message.payload);
  else if (message.type === 'bootstrap') {
    if (!message.state || message.state.preferencesRevision < snapshot.preferencesRevision) return;
    snapshot = message.state; layout.setSequence(message.sequence ?? 0);
    if (typeof message.active === 'boolean') document.body.dataset.active = String(message.active);
    applyPreferences(snapshot.preferences);
    recentList(required('recent-list'), snapshot.recent); recentList(required('closed-list'), snapshot.closed, true);
    recentList(document.getElementById('home-recent'), snapshot.recent.slice(0, 8));
  } else if (message.type === 'loading') {
    if (!Number.isSafeInteger(message.version) || message.version < latestRequest) return;
    latestRequest = message.version; state.textContent = '正在读取…';
    required('recovery').hidden = false; required('allow-large').hidden = true;
    if (typeof message.path === 'string') { required('path').textContent = message.path; required('path').title = message.path; }
    if (!current) content.textContent = '正在读取 Markdown 文档…';
  } else if (message.type === 'error') {
    if (!Number.isSafeInteger(message.version) || message.version < latestRequest) return;
    latestRequest = message.version; rendering = -1; stale = Boolean(message.stale);
    state.textContent = stale ? '只读 · 旧快照' : '无法读取';
    announce((stale ? '当前显示为旧快照。' : '') + String(message.message));
    required('recovery').hidden = false; required('allow-large').hidden = !String(message.message).includes('INPUT_LIMIT');
    if (!current) content.textContent = '无法显示文档，请重试刷新或选择其他 Markdown 文件。';
  } else if (message.type === 'jump' && (current?.version === message.version || rendering === message.version)) {
    if (message.requestId !== undefined && message.requestId < latestNavigation) return;
    latestNavigation = Math.max(latestNavigation, message.requestId ?? 0);
    const navigation = pendingJump = { version: message.version, id: String(message.id), requestId: message.requestId, epoch: navigationEpoch };
    requestAnimationFrame(() => { if (current?.version === message.version && pendingJump === navigation && navigation.epoch === navigationEpoch) { jump(navigation.id); pendingJump = undefined; if (navigation.requestId) send({ type: 'navigated', version: message.version, requestId: navigation.requestId }); } });
  } else if (message.type === 'restorePosition') {
    if (message.requestId !== undefined && message.requestId < latestNavigation) return;
    latestNavigation = Math.max(latestNavigation, message.requestId ?? 0);
    pendingPosition = { version: message.version, position: message.position, requestId: message.requestId };
    if (current?.version === message.version) { layout.restore(message.position); if (message.requestId) send({ type: 'navigated', version: message.version, requestId: message.requestId }); pendingPosition = undefined; }
  } else if (message.type === 'resource') resource(message.version, message.index, message);
  else if (message.type === 'resourcesDone' && Number.isSafeInteger(message.version) && message.version >= latestRequest) {
    resourceCompletion.set(message.version, message.warnings);
    if (current?.version === message.version) { if (!stale) announce(message.warnings.join(' ')); layout.recalculate(); }
  }
  else if (message.type === 'copied' && current?.version === message.version) {
    clearTimeout(copyTimer); required('copy-state').textContent = '代码已复制'; copyTimer = setTimeout(() => { required('copy-state').textContent = ''; }, 2000);
  } else if (message.type === 'viewState') { document.body.dataset.active = String(message.active); find.clear(); if (message.active) { layout.recalculate(); updateProgress(); } else layout.cancel(); }
  else if (message.type === 'ui') handleUi(message.action);
});
codeTheme(); new MutationObserver(codeTheme).observe(document.body, { attributes: true, attributeFilter: ['class'] });
if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { headingsDirty = true; layout.recalculate(); updateProgress(); }).observe(content);
if (document.fonts?.ready) void document.fonts.ready.then(() => layout.recalculate());
if (home) required('outline').textContent = '打开文档后显示标题';
send({ type: 'ready' });

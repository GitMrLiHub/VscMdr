import type { PageMessage, ReaderViewPayload as ReaderPayload, NavigationTarget, ModalKind } from '../protocol';
import { defaults, validPosition, validatePreferences, type Preferences, type ReadingPosition, type StateSnapshot } from '../models';
import { OutlineController, readOutlineState } from './outline';
import { FindController } from './find';
import { LayoutController } from './layout';
import { ModalCoordinator } from './modal';
import { ImageViewer } from './image-view';
import { TableViewer } from './table-view';
import { CodeBlockController } from './code-block';

declare function acquireVsCodeApi(): { postMessage(value: unknown): void; getState?(): unknown; setState?(value: unknown): void };
const api = acquireVsCodeApi(), token = document.body.dataset.token!, home = document.body.dataset.home === 'true';
const pageId = globalThis.crypto?.randomUUID?.() ?? 'page-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
const pageStartedAt = Date.now();
document.body.dataset.pageId = pageId; document.body.dataset.pageStartedAt = String(pageStartedAt);
function required<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id); if (!node) throw new Error('Missing UI element: ' + id); return node as T;
}
const scroll = required('document'), content = required('content'), notice = required('notice'), state = required('state');
let current: ReaderPayload | undefined, latestRequest = 0, rendering = 0, preferences: Preferences = { ...defaults };
let snapshot: StateSnapshot = { preferences, preferencesRevision: 0, codeWrapRevision: 1, recent: [], closed: [] };
let scheduled = false, stale = false, loading = false, narrowOutlineOpen = false, lastPositionAt = 0;
let positionTimer: ReturnType<typeof setTimeout> | undefined;
let pendingJump: { version: number; target: NavigationTarget; requestId?: number; epoch: number } | undefined, pendingPosition: { version: number; position: ReadingPosition; requestId?: number } | undefined;
let navigationEpoch = 0, latestNavigation = 0, headingsDirty = true;
let preferencesApplied = false;
let pendingFind = false;
let positionedVersion = 0;
let pendingHeadingIndex: number | undefined, lastUiCommand = 0, appliedWrapRevision = 0;
let preferenceFrame = false;
let headingOffsets: Array<{ id: string; top: number }> = [];
const stored = api.getState?.() as { position?: unknown; outline?: unknown; codeWrap?: unknown } | undefined;
let savedPosition = validPosition(stored?.position) ? stored.position : undefined;
let outlineState = readOutlineState(stored?.outline);
function saveUiState(): void { api.setState?.({ version: 2, position: savedPosition, outline: outlineState, codeWrap: codes?.state() }); }
const resourceQueue = new Map<number, Map<number, { data?: string; error?: string }>>();
const resourceCompletion = new Map<number, string[]>();
const send = (message: PageMessage) => api.postMessage({ ...message, token, pageId, pageStartedAt });
const announce = (message: string) => { notice.hidden = !message; notice.textContent = message; };
let committedVersion = 0, intentSequence = 0, copySequence = 0, contextRevision = 0, composing = false, previousContext = '';
let ackTimers: Array<ReturnType<typeof setTimeout>> = [];
const images = new Map<number, { image: HTMLImageElement; button: HTMLButtonElement; version: number }>();
const copies = new Map<number, { version: number; index: number; kind: 'code' | 'table'; button: HTMLButtonElement; timer: ReturnType<typeof setTimeout> }>();
let navigationResult: { version: number; requestId: number; result: 'ok' | 'missing' | 'canceled'; position?: ReadingPosition } | undefined;
const layout = new LayoutController(scroll, position => {
  if (!current || committedVersion !== current.version || document.body.dataset.active === 'false' || document.visibilityState === 'hidden') return;
  savedPosition = position; saveUiState();
  send({ type: 'position', version: current.version, position });
});
const outline = new OutlineController(required('outline'), id => {
  if (!current || committedVersion !== current.version) return;
  const anchor = current.anchors.find(a => a.kind === 'heading' && a.id === id); if (!anchor) return;
  navigate({ kind: 'anchor', anchorIndex: anchor.index });
  if (window.innerWidth <= 700) { narrowOutlineOpen = false; updateSidebar(); }
  scroll.focus();
}, value => { outlineState = value; saveUiState(); }, outlineState);
const find = new FindController(content, scroll, userNavigation);
let imageFindPaused = false;
const modal = new ModalCoordinator(required('reading-surface'), scroll, () => {
  if (modal.root?.id === 'image-panel') { find.suspend(); imageFindPaused = true; }
  else if (imageFindPaused) { imageFindPaused = false; find.resume(); }
  sendContext();
});
const imageViewer = new ImageViewer(modal, layout);
const tableViewer = new TableViewer(modal, layout, find, scheduleLayout);
const codes = new CodeBlockController(content, stored?.codeWrap, saveUiState);
function sendContext(): void {
  const focus = document.activeElement;
  const textInput = Boolean(focus instanceof Element && focus.closest('input,textarea,select,[contenteditable="true"]'));
  const id = modal?.root?.id;
  const kind: ModalKind = id === 'image-panel' ? 'image' : id === 'table-panel' ? 'table' : id === 'settings' ? 'settings' : id === 'recent-panel' ? 'recent' : narrowOutlineOpen ? 'outline' : 'none';
  const value = { version: committedVersion, textInput, composing, modal: kind };
  const key = JSON.stringify(value); if (key === previousContext) return;
  previousContext = key; send({ type: 'uiContext', ...value, revision: ++contextRevision });
}
function enableControls(ready: boolean): void {
  for (const button of content.querySelectorAll<HTMLButtonElement>('button[data-copy-id],button[data-code-wrap],button[data-table-open],button[data-table-copy]')) button.disabled = !ready || button.dataset.unavailable === 'true';
  for (const item of images.values()) item.button.disabled = !ready || !item.image.complete || !item.image.naturalWidth;
}
function clearOperations(): void {
  for (const timer of ackTimers) clearTimeout(timer); ackTimers = [];
  for (const copy of copies.values()) clearTimeout(copy.timer); copies.clear(); images.clear(); navigationResult = undefined;
  committedVersion = 0; document.body.dataset.contentReady = 'false'; sendContext();
}
function navigate(target: NavigationTarget): void {
  if (!current || committedVersion !== current.version) return;
  modal.close('navigation'); userNavigation(); layout.cancel();
  send({ type: 'navigate', version: current.version, intentId: ++intentSequence, target, sourcePosition: layout.capture() });
}

function codeTheme(): void {
  const dark = preferences.theme === 'dark' || preferences.theme === 'system' && (document.body.classList.contains('vscode-dark') || document.body.classList.contains('vscode-high-contrast'));
  required<HTMLLinkElement>('code-light').disabled = dark; required<HTMLLinkElement>('code-dark').disabled = !dark;
}
function applyPreferences(next: Preferences): void {
  if (preferencesApplied && appliedWrapRevision === snapshot.codeWrapRevision && Object.keys(defaults).every(key => next[key as keyof Preferences] === preferences[key as keyof Preferences])) return;
  const firstPreferences = !preferencesApplied; preferencesApplied = true;
  const epoch = navigationEpoch;
  outline.setVisible(false);
  headingsDirty = true;
  const expectedVersion = current?.version;
  const reflow = current && positionedVersion === current.version ? layout.captureReflow() : undefined;
  const updateOutline = firstPreferences || ['outlineExpandDepth', 'outlineLongTitle', 'outlineFollow'].some(key => next[key as keyof Preferences] !== preferences[key as keyof Preferences]);
  preferences = { ...defaults, ...next }; appliedWrapRevision = snapshot.codeWrapRevision;
  const root = document.documentElement;
  root.dataset.theme = preferences.theme; root.dataset.longTitle = preferences.outlineLongTitle;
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
  if (updateOutline) outline.update(current?.headings ?? [], preferences); codeTheme(); updateSidebar();
  if (current) codes.update(preferences, snapshot.codeWrapRevision, current.fingerprint ?? String(current.version));
  if (reflow) requestAnimationFrame(() => { if (epoch !== navigationEpoch || current?.version !== expectedVersion) return; layout.restoreReflow(reflow); updateProgress(); find.draw(); });
}
function headingCommand(action: string, anchorIndex?: number): void {
  if (!current || committedVersion !== current.version || modal.root || narrowOutlineOpen) return;
  if (action === 'headingSelected' && Number.isSafeInteger(anchorIndex) && current.anchors[anchorIndex!]?.kind === 'heading') {
    navigate({ kind: 'anchor', anchorIndex: anchorIndex! }); return;
  }
  const candidates = current.headings.flatMap(h => {
    const anchor = current!.anchors.find(a => a.kind === 'heading' && a.id === h.id), element = anchor && document.getElementById(anchor.domId);
    return anchor && element ? [{ index: anchor.index, top: element.getBoundingClientRect().top - scroll.getBoundingClientRect().top }] : [];
  });
  let index = -1;
  if (pendingHeadingIndex !== undefined) {
    index = candidates.findIndex(h => h.index === pendingHeadingIndex) + (action === 'headingPrevious' ? -1 : 1);
  } else if (action === 'headingNext') index = candidates.findIndex(h => h.top > 24);
  else {
    for (let i = 0; i < candidates.length; i++) if (candidates[i].top < -24) index = i;
  }
  if (index < 0 || index >= candidates.length) return;
  const target = candidates[index].index; navigate({ kind: 'anchor', anchorIndex: target }); pendingHeadingIndex = target;
}
function updateProgress(): void {
  scheduled = false;
  const total = scroll.scrollHeight - scroll.clientHeight;
  let progress = total > 0 ? scroll.scrollTop / total : 1;
  if (current?.large && current.blocks?.length) {
    const position = layout.capture();
    if (position?.blockOrdinal !== undefined) progress = Math.min(1, (position.blockOrdinal + position.blockOffsetRatio) / current.blocks.length);
  }
  required('progress').textContent = current ? (current.large ? '约 ' : '') + Math.round(progress * 100) + '%' : '';
  if (current && document.documentElement.dataset.outline === 'true') {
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
function jump(target: NavigationTarget): boolean {
  if (!current) return false;
  if (target.kind === 'start') { layout.cancel(); scroll.scrollTop = 0; layout.publish(); }
  else {
    const anchor = current.anchors[target.anchorIndex], element = anchor && document.getElementById(anchor.domId);
    if (!element || !element.isConnected) { announce('目标章节未找到，文档仍可继续阅读。'); return false; }
    for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) if (ancestor.tagName === 'DETAILS') (ancestor as HTMLDetailsElement).open = true;
    layout.restoreAnchor(anchor.domId);
  }
  updateProgress(); layout.publish();
  return true;
}
function missingImage(image: HTMLImageElement): void {
  const entry = images.get(Number(image.dataset.resourceId)); if (entry?.image === image) { entry.button.remove(); images.delete(Number(image.dataset.resourceId)); }
  const span = document.createElement('span'); span.className = 'resource-error'; span.textContent = '图片未加载：' + (image.alt || '未命名图片');
  image.replaceWith(span); scheduleLayout();
}
function resource(version: number, index: number, value: { data?: string; error?: string }): void {
  if (version < (current?.version ?? 0) || version < latestRequest) return;
  const items = resourceQueue.get(version) ?? new Map(); items.set(index, value); resourceQueue.set(version, items);
  if (current?.version !== version) return;
  const entry = images.get(index), image = entry?.version === version ? entry.image : undefined;
  if (!image) return;
  if (value.data) {
    if (image.src === value.data) return;
    image.addEventListener('error', () => { if (images.get(index)?.image === image) missingImage(image); }, { once: true });
    image.src = value.data;
    image.addEventListener('load', () => { if (images.get(index)?.image !== image) return; image.dataset.imageReady = 'true'; entry!.button.disabled = committedVersion !== version; scheduleLayout(); }, { once: true });
  } else missingImage(image);
}
function finishRender(payload: ReaderPayload, previous?: ReadingPosition, epoch = navigationEpoch): void {
  if (payload.version !== rendering || payload.version < latestRequest) return;
  current = payload; stale = false; loading = false; headingsDirty = true; required('copy-state').textContent = '';
  document.body.dataset.large = String(Boolean(payload.large || payload.layoutLarge));
  payload.fragments = undefined; payload.html = '';
  required('path').textContent = payload.path; required('path').title = payload.path;
  state.textContent = '只读';
  required('encoding-state').textContent = (payload.encoding ?? 'utf-8').toUpperCase();
  required('mode-state').textContent = payload.large ? '大文档 · ' + ((payload.bytes ?? 0) / 1048576).toFixed(1) + ' MiB' : '';
  for (const id of ['path', 'encoding-state', 'reveal-file']) required<HTMLButtonElement>(id).disabled = false;
  required('cancel-load').hidden = true;
  scroll.setAttribute('aria-busy', 'false');
  required<HTMLSelectElement>('encoding').value = payload.encoding ?? 'utf-8';
  required('recovery').hidden = true;
  announce(payload.warnings.join(' ')); layout.setPayload(payload);
  codes.update(preferences, snapshot.codeWrapRevision, payload.fingerprint ?? String(payload.version));
  outline.update(payload.headings, preferences);
  saveUiState();
  for (const image of content.querySelectorAll<HTMLImageElement>('img[data-resource-id]')) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'image-open'; button.textContent = '查看图片'; button.dataset.imageOpen = image.dataset.resourceId; button.disabled = true; button.setAttribute('data-reader-control', 'true');
    const link = image.closest('a'); (link ?? image).after(button);
    images.set(Number(image.dataset.resourceId), { image, button, version: payload.version });
    const id = Number(image.dataset.resourceId), data = payload.imageData[String(id)];
    if (data) resource(payload.version, id, { data });
    else if (!payload.resourcesPending) missingImage(image);
  }
  for (const [id, value] of resourceQueue.get(payload.version) ?? []) resource(payload.version, id, value);
  for (const version of resourceQueue.keys()) if (version < payload.version) resourceQueue.delete(version);
  const warnings = resourceCompletion.get(payload.version);
  if (warnings) announce(warnings.join(' '));
  for (const version of resourceCompletion.keys()) if (version < payload.version) resourceCompletion.delete(version);
  for (const table of content.querySelectorAll('table')) if (!table.closest('.table-scroll')) {
    const wrapper = document.createElement('div'); wrapper.className = 'table-scroll'; wrapper.tabIndex = 0;
    table.replaceWith(wrapper); wrapper.append(table);
  }
  if (content.querySelectorAll('*').length > 200000) {
    rendering = -1; content.style.visibility = ''; enableControls(false);
    send({ type: 'renderFailed', version: payload.version, message: '正文与阅读控件超过节点上限，请使用较小文档。' }); return;
  }
  enableControls(false);
  if (pendingFind) { pendingFind = false; handleUi('find'); }
  const position = pendingPosition?.version === payload.version ? pendingPosition.position : payload.position ?? previous ?? savedPosition;
  requestAnimationFrame(() => {
    if (current !== payload) return;
    const initial = payload.initialNavigation;
    if (epoch !== navigationEpoch) {
      layout.cancel(); layout.publish();
      if (initial) navigationResult = { version: payload.version, requestId: initial.requestId, result: 'canceled', position: layout.capture() };
    }
    else if (pendingJump?.version === payload.version && pendingJump.epoch === navigationEpoch) {
      const ok = jump(pendingJump.target); if (pendingJump.requestId) navigationResult = { version: payload.version, requestId: pendingJump.requestId, result: ok ? 'ok' : 'missing', position: layout.capture() }; pendingJump = undefined;
    } else if (initial) {
      const ok = initial.position ? (layout.restore(initial.position), true) : initial.target ? jump(initial.target) : false;
      if (initial.missing) announce('目标章节未找到，文档仍可继续阅读。');
      navigationResult = { version: payload.version, requestId: initial.requestId, result: initial.missing || !ok ? 'missing' : 'ok', position: layout.capture() };
    } else { layout.restore(position); if (pendingPosition?.requestId) navigationResult = { version: payload.version, requestId: pendingPosition.requestId, result: 'ok', position: layout.capture() }; }
    pendingPosition = undefined;
    positionedVersion = payload.version;
    content.style.visibility = ''; updateProgress(); find.refresh(); tableViewer.measure(content);
    reportFirstContent(payload.version); document.body.dataset.renderedAt = String(Date.now());
    send({ type: 'rendered', version: payload.version });
    ackTimers = [500, 1500].map(delay => setTimeout(() => { if (current === payload && committedVersion !== payload.version && document.body.dataset.active !== 'false') { send({ type: 'rendered', version: payload.version }); if (delay === 1500) required('copy-state').textContent = '阅读操作尚未就绪，请刷新'; } }, delay));
    firstContent(payload.version);
  });
}
interface PendingRender {
  payload: ReaderPayload; previous?: ReadingPosition; epoch: number;
  staging: DocumentFragment; progressive: boolean; published: boolean; processing: boolean;
  nodes: number; offset: number;
}
let pendingRender: PendingRender | undefined;
function firstContent(version: number): void {
  requestAnimationFrame(() => reportFirstContent(version));
}
function reportFirstContent(version: number): void {
  if (version !== rendering || version !== latestRequest) return;
  if (document.body.dataset.firstContentVersion === String(version)) return;
  document.body.dataset.firstContentVersion = String(version);
  document.body.dataset.firstContentAt = String(Date.now());
  send({ type: 'firstPaint', version });
}
function consumeFragments(version: number, offset: number, fragments: string[], nextOffset: number, done: boolean): void {
  const pending = pendingRender;
  if (!pending || pending.processing || version !== rendering || version !== latestRequest || offset !== pending.offset
    || !Array.isArray(fragments) || nextOffset !== offset + fragments.length) return;
  pending.processing = true;
  let index = 0;
  const step = () => {
    if (pendingRender !== pending || rendering !== version || latestRequest !== version) return;
    const batch = document.createDocumentFragment(), started = Date.now();
    while (index < fragments.length && Date.now() - started < 8) {
      const template = document.createElement('template'); template.innerHTML = fragments[index++];
      pending.nodes += template.content.querySelectorAll('*').length;
      if (pending.nodes > 200000) {
        rendering = -1; pendingRender = undefined;
        send({ type: 'renderFailed', version, message: '正文节点超过保护上限，请使用较小文档。' }); return;
      }
      batch.append(template.content);
    }
    if (!pending.published && (pendingJump || pendingPosition)) pending.progressive = false;
    if (pending.progressive) {
      for (const button of batch.querySelectorAll<HTMLButtonElement>('button[data-copy-id]')) button.disabled = true;
      if (!pending.published) { content.replaceChildren(batch); pending.published = true; firstContent(version); }
      else content.append(batch);
    } else pending.staging.append(batch);
    if (index < fragments.length) { requestAnimationFrame(step); return; }
    pending.offset = nextOffset; pending.processing = false;
    if (done) {
      if (!pending.progressive) { clearOperations(); enableControls(false); content.style.visibility = 'hidden'; content.replaceChildren(pending.staging); }
      pendingRender = undefined; pending.payload.stream = undefined;
      finishRender(pending.payload, pending.previous, pending.epoch);
    } else {
      const total = pending.payload.stream?.fragments ?? nextOffset;
      state.textContent = '正在排版… ' + Math.round(nextOffset / Math.max(1, total) * 100) + '%';
      send({ type: 'renderChunkRequest', version, offset: nextOffset });
    }
  };
  // Receiving a host batch already yields to the event loop. Use another frame
  // only when parsing exceeds the budget, rather than limiting every IPC batch
  // to one display frame.
  if (pending.payload.stream) step(); else requestAnimationFrame(step);
}
function render(payload: ReaderPayload): void {
  if (!payload || !Number.isSafeInteger(payload.version) || payload.version < 1 || payload.version < latestRequest || payload.version < (current?.version ?? 0)) return;
  latestRequest = rendering = payload.version; pendingRender = undefined; positionedVersion = 0;
  modal.close('replace');
  document.body.dataset.firstContentVersion = ''; document.body.dataset.firstContentAt = '';
  const epoch = navigationEpoch;
  const previous = current?.path === payload.path ? layout.capture() : undefined;
  const fragments = payload.fragments;
  document.body.dataset.large = String(Boolean(payload.large || payload.layoutLarge));
  if (!payload.stream && (!fragments || payload.html && payload.html.length < 256 * 1024)) {
    clearOperations(); enableControls(false);
    content.style.visibility = 'hidden'; content.innerHTML = payload.html || '<p class="empty">文档为空。</p>';
    finishRender(payload, previous, epoch); return;
  }
  pendingRender = { payload, previous, epoch, staging: document.createDocumentFragment(),
    progressive: !current && !payload.position && !payload.initialNavigation && !savedPosition && !pendingJump && !pendingPosition,
    published: false, processing: false, nodes: 0, offset: 0 };
  if (pendingRender.progressive) { clearOperations(); enableControls(false); }
  state.textContent = payload.large ? '大文档正在排版…' : '正在排版…';
  if (payload.stream) send({ type: 'renderChunkRequest', version: payload.version, offset: 0 });
  else consumeFragments(payload.version, 0, fragments!, fragments!.length, true);
}

const recentKeys = new WeakMap<HTMLElement, string>();
function recentList(root: HTMLElement | null, items: StateSnapshot['recent'], closed = false): void {
  if (!root) return;
  const filterId = root.id === 'home-recent' ? undefined : closed ? 'closed-filter' : 'recent-filter';
  const query = filterId ? required<HTMLInputElement>(filterId).value.trim().toLocaleLowerCase() : '';
  const key = JSON.stringify([query, items]);
  if (recentKeys.get(root) === key) return;
  recentKeys.set(root, key);
  root.replaceChildren();
  if (!items.length) { root.textContent = closed ? '暂无最近关闭的文档' : '暂无最近阅读'; return; }
  const filtered = items.filter(entry => entry.path.toLocaleLowerCase().includes(query));
  if (!filtered.length) { root.textContent = '没有匹配的记录'; return; }
  for (const entry of filtered) {
    const row = document.createElement('div'); row.className = 'recent-row';
    const button = document.createElement('button'); button.type = 'button'; button.className = 'recent-item'; button.title = entry.path;
    const name = document.createElement('strong'), description = document.createElement('span');
    name.textContent = entry.path.replace(/\\/g, '/').split('/').pop() ?? entry.path;
    description.textContent = entry.path; button.append(name, description);
    button.addEventListener('click', () => { closeDialog(); layout.publish(); send({ type: 'openRecent', path: entry.path, recordId: closed ? entry.recordId : undefined }); });
    row.append(button);
    if (filterId) {
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'recent-remove';
      remove.textContent = '移除'; remove.title = '从列表移除 ' + entry.path;
      remove.addEventListener('click', () => {
        required(filterId).focus();
        send({ type: 'removeRecent', path: entry.path, recordId: closed ? entry.recordId : undefined });
      });
      row.append(remove);
    }
    root.append(row);
  }
}
function activeDialog(): HTMLElement | undefined {
  return modal.root;
}
function updateSidebar(): void {
  const narrow = window.innerWidth <= 700;
  const expanded = !home && (narrow ? narrowOutlineOpen : preferences.outlineVisible);
  document.documentElement.dataset.outline = String(expanded);
  document.documentElement.dataset.outlineOpen = String(narrow && expanded);
  required('outline-pane').inert = !expanded;
  required('outline-pane').setAttribute('aria-hidden', String(!expanded));
  required('outline-pane').setAttribute('role', narrow && expanded ? 'dialog' : 'complementary');
  if (narrow && expanded) required('outline-pane').setAttribute('aria-modal', 'true');
  else required('outline-pane').removeAttribute('aria-modal');
  required('outline-open').setAttribute('aria-expanded', String(expanded));
  required('outline-backdrop').hidden = !(narrow && expanded);
  scroll.inert = Boolean(narrow && expanded);
  outline.setVisible(expanded);
  sendContext();
}
function toggleSidebar(): void {
  if (home) return;
  userNavigation(); layout.publish();
  if (window.innerWidth <= 700) { narrowOutlineOpen = !narrowOutlineOpen; updateSidebar(); }
  else {
    const visible = !preferences.outlineVisible;
    applyPreferences({ ...preferences, outlineVisible: visible });
    send({ type: 'preferences', patch: { outlineVisible: visible } });
  }
  const expanded = document.documentElement.dataset.outline === 'true';
  required(expanded ? 'outline-filter' : 'outline-open').focus();
}
function openDialog(id: string): void {
  pendingFind = false;
  if (!required('findbar').hidden) find.close();
  narrowOutlineOpen = false; updateSidebar();
  if (id === 'recent-panel') {
    recentList(required('recent-list'), snapshot.recent); recentList(required('closed-list'), snapshot.closed, true);
  }
  if (id === 'settings') required('settings-status').textContent = '';
  modal.open(required(id), () => {});
}
function closeDialog(): void {
  modal.close('user');
}
function handleUi(action: string): void {
  if (['find', 'findNext', 'findPrevious'].includes(action) && !home && !current) { pendingFind = true; return; }
  if (['find', 'findNext', 'findPrevious', 'toggleOutline', 'encoding'].includes(action)) {
    modal.close(['find', 'findNext', 'findPrevious'].includes(action) ? 'find' : 'navigation');
    if (action !== 'toggleOutline' && narrowOutlineOpen) { narrowOutlineOpen = false; updateSidebar(); }
  }
  if (action === 'toggleOutline') toggleSidebar();
  if (action === 'encoding' && !home) {
    required('recovery').hidden = false; required('cancel-load').hidden = !loading; required('encoding').focus();
  }
  if (['find', 'findNext', 'findPrevious'].includes(action) && !home) {
    if (action === 'find' || required('findbar').hidden) find.open();
    else find.move(action === 'findNext' ? 1 : -1);
  }
  if (action === 'settings') openDialog('settings');
  if (action === 'recent') openDialog('recent-panel');
}
function action(name: 'home' | 'back' | 'forward' | 'restore' | 'clearRecent' | 'copyPath' | 'revealFile'): void {
  userNavigation(); layout.publish(); send({ type: 'action', action: name });
}

document.getElementById('open')?.addEventListener('click', () => { layout.publish(); send({ type: 'open' }); });
for (const [id, name] of Object.entries({ 'clear-recent': 'clearRecent', 'path': 'copyPath', 'reveal-file': 'revealFile' } as const)) {
  required(id).addEventListener('click', () => action(name));
}
required('recent-close').addEventListener('click', closeDialog); required('settings-close').addEventListener('click', closeDialog);
document.getElementById('recent-more')?.addEventListener('click', () => openDialog('recent-panel'));
for (const id of ['outline-open', 'outline-close', 'outline-backdrop']) required(id).addEventListener('click', toggleSidebar);
required('encoding-state').addEventListener('click', () => handleUi('encoding'));
required('encoding-close').addEventListener('click', () => { required('recovery').hidden = true; scroll.focus(); });
required('recent-filter').addEventListener('input', () => recentList(required('recent-list'), snapshot.recent));
required('closed-filter').addEventListener('input', () => recentList(required('closed-list'), snapshot.closed, true));
required('reset-settings').addEventListener('click', () => send({ type: 'preferences', patch: defaults }));
required('retry-encoding').addEventListener('click', () => send({ type: 'encoding', encoding: required<HTMLSelectElement>('encoding').value as 'utf-8' | 'gbk' | 'gb18030' }));
required('cancel-load').addEventListener('click', () => { rendering = -1; loading = false; required('cancel-load').hidden = true; send({ type: 'cancel' }); });
required('settings').addEventListener('change', event => {
  const input = event.target as HTMLInputElement | HTMLSelectElement; if (!input.name) return;
  const value = input instanceof HTMLInputElement && input.type === 'checkbox' ? input.checked
    : ['fontSizePx', 'lineHeight', 'contentMaxWidthPx', 'outlineWidthPx'].includes(input.name) ? Number(input.value)
    : input.name === 'outlineExpandDepth' && input.value !== 'all' ? Number(input.value) : input.value;
  const patch = { [input.name]: value };
  try {
    if (input instanceof HTMLInputElement && input.checkValidity && !input.checkValidity()) throw new Error(input.validationMessage);
    validatePreferences(patch);
  } catch {
    const label = input.closest('label')?.querySelector('span')?.textContent ?? '设置';
    const limits = input instanceof HTMLInputElement && input.type === 'number' ? '，范围为 ' + input.min + '–' + input.max : '';
    required('settings-status').textContent = label + '的值无效' + limits + '，已恢复原值。';
    const previous = preferences[input.name as keyof Preferences];
    if (input instanceof HTMLInputElement && input.type === 'checkbox') input.checked = Boolean(previous);
    else input.value = String(previous);
    return;
  }
  required('settings-status').textContent = '';
  send({ type: 'preferences', patch });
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
function copyRequest(button: HTMLButtonElement, kind: 'code' | 'table', index: number): void {
  if (!current || committedVersion !== current.version || copies.size >= 16 || button.disabled) return;
  const requestId = ++copySequence, version = current.version; button.disabled = true;
  copies.set(requestId, { version, index, kind, button, timer: setTimeout(() => {
    const item = copies.get(requestId); if (!item) return; copies.delete(requestId); item.button.disabled = false;
    copyFeedback(kind, index, '复制尚未返回');
  }, 5000) });
  send({ type: kind === 'code' ? 'copy' : 'copyTable', version, index, requestId });
}
function copyFeedback(kind: 'code' | 'table', index: number, text: string): void {
  const node = content.querySelector<HTMLElement>('[data-' + kind + '-status="' + index + '"]'); if (node) node.textContent = text;
  if (kind === 'table' && required('table-modal-copy').dataset.tableCopy === String(index)) required('table-modal-status').textContent = text;
}
let pointerOrigin: { x: number; y: number } | undefined;
document.addEventListener('pointerdown', event => { pointerOrigin = { x: event.clientX, y: event.clientY }; });
document.addEventListener('click', event => {
  if (!current || !(event.target instanceof Element) || !event.target.closest('#content,#table-panel')) return;
  const element = event.target, link = element.closest<HTMLAnchorElement>('a[data-link-id]'), anchor = element.closest<HTMLElement>('[data-anchor-index]');
  if (link || anchor) {
    event.preventDefault(); if (committedVersion !== current.version) return;
    if (anchor) navigate({ kind: 'anchor', anchorIndex: Number(anchor.dataset.anchorIndex) });
    else { modal.close('navigation'); userNavigation(); layout.cancel(); send({ type: 'link', version: current.version, index: Number(link!.dataset.linkId), intentId: ++intentSequence, sourcePosition: layout.capture() }); }
    return;
  }
  if (committedVersion !== current.version || event.button !== 0 || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
  const button = element.closest<HTMLButtonElement>('button');
  if (button?.disabled) return;
  if (button?.dataset.copyId !== undefined) copyRequest(button, 'code', Number(button.dataset.copyId));
  else if (button?.dataset.tableCopy !== undefined) copyRequest(button, 'table', Number(button.dataset.tableCopy));
  else if (button?.dataset.codeWrap !== undefined) {
    const reflow = layout.captureReflow(); userNavigation(); const epoch = navigationEpoch; codes.toggle(button); scheduleLayout();
    requestAnimationFrame(() => { if (epoch !== navigationEpoch) return; layout.restoreReflow(reflow); updateProgress(); });
  } else if (button?.dataset.tableOpen !== undefined) {
    narrowOutlineOpen = false; updateSidebar(); tableViewer.open(button.closest<HTMLElement>('.reader-table')!, button);
  } else {
    const image = button?.dataset.imageOpen !== undefined ? images.get(Number(button.dataset.imageOpen))?.image
      : element.tagName === 'IMG' && !element.closest('a') ? element as HTMLImageElement : undefined;
    if (!image) return;
    // Explicit controls also work with keyboard activation and an existing
    // selection. Only direct image clicks need selection/drag protection.
    if (!button && (window.getSelection?.()?.toString() || event.detail > 0 && pointerOrigin && Math.hypot(event.clientX - pointerOrigin.x, event.clientY - pointerOrigin.y) > 5)) return;
    narrowOutlineOpen = false; updateSidebar();
    imageViewer.open(image, current.version, button ?? images.get(Number(image.dataset.resourceId))!.button);
  }
});
for (const type of ['dragover', 'drop']) document.addEventListener(type, event => { event.preventDefault(); event.stopPropagation(); if (type === 'drop') announce('请使用“打开文件”选择 Markdown，或将文件拖到 VscMdR.exe。'); });
scroll.addEventListener('scroll', () => {
  if (!scheduled) { scheduled = true; requestAnimationFrame(updateProgress); }
  if (Date.now() - lastPositionAt > 200) { lastPositionAt = Date.now(); layout.publish(); }
  clearTimeout(positionTimer); positionTimer = setTimeout(() => { lastPositionAt = Date.now(); layout.publish(); }, 200);
}, { passive: true });
function userNavigation(): void {
  navigationEpoch++;
  const requestId = pendingJump?.requestId ?? pendingPosition?.requestId ?? navigationResult?.requestId;
  if (requestId && current) {
    const result = { version: current.version, requestId, result: 'canceled' as const, position: layout.capture() };
    if (committedVersion === current.version) send({ type: 'navigated', ...result }); else navigationResult = result;
  }
  pendingJump = undefined; pendingPosition = undefined; layout.userNavigation(); pendingHeadingIndex = undefined;
}
for (const type of ['wheel', 'touchstart', 'pointerdown']) scroll.addEventListener(type, userNavigation, { passive: true });
scroll.addEventListener('keydown', event => { if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' '].includes(event.key)) userNavigation(); });
content.addEventListener('toggle', () => { layout.recalculate(); find.refresh(); }, true);
scroll.addEventListener('load', () => { headingsDirty = true; layout.recalculate(); updateProgress(); }, true);
window.addEventListener('resize', () => { updateSidebar(); headingsDirty = true; layout.recalculate(); updateProgress(); });
window.addEventListener('blur', () => layout.publish());
document.addEventListener('keydown', event => {
  if (event.isComposing) return;
  const dialog = activeDialog();
  const overlay = !dialog && window.innerWidth <= 700 && narrowOutlineOpen ? required('outline-pane') : undefined;
  if (overlay && event.key === 'Escape') { event.preventDefault(); if (dialog) closeDialog(); else toggleSidebar(); return; }
  if (overlay && event.key === 'Tab') {
    const nodes = [...overlay.querySelectorAll<HTMLElement>('button,input,select')].filter(n => !n.hasAttribute('disabled') && n.tabIndex !== -1 && !n.closest('[hidden]'));
    const index = nodes.indexOf(document.activeElement as HTMLElement);
    const next = index < 0 ? event.shiftKey ? nodes.length - 1 : 0 : (index + (event.shiftKey ? -1 : 1) + nodes.length) % nodes.length;
    event.preventDefault(); nodes[next]?.focus();
  }
  if (event.ctrlKey && event.key.toLowerCase() === 'f' && !home) { event.preventDefault(); handleUi('find'); }
  if (event.key === 'Escape' && !required('findbar').hidden) { event.preventDefault(); find.close(); }
});
window.addEventListener('message', (event: MessageEvent) => {
  const message = event.data; if (!message || message.token !== token) return;
  if (message.pageId && message.pageId !== pageId) return;
  if (message.type === 'render') render(message.payload);
  else if (message.type === 'renderChunk') consumeFragments(message.version, message.offset, message.fragments, message.nextOffset, message.done);
  else if (message.type === 'bootstrap') {
    if (!message.state || message.state.preferencesRevision < snapshot.preferencesRevision) return;
    snapshot = message.state; layout.setSequence(message.sequence ?? 0);
    if (typeof message.active === 'boolean') document.body.dataset.active = String(message.active);
    if (!preferenceFrame) { preferenceFrame = true; requestAnimationFrame(() => { preferenceFrame = false; applyPreferences(snapshot.preferences); }); }
    if (!required('recent-panel').hidden) {
      recentList(required('recent-list'), snapshot.recent); recentList(required('closed-list'), snapshot.closed, true);
    }
    if (home) recentList(document.getElementById('home-recent'), snapshot.recent.slice(0, 8));
  } else if (message.type === 'commitAccepted' && current?.version === message.version && rendering === message.version) {
    committedVersion = message.version; document.body.dataset.contentReady = 'true';
    for (const timer of ackTimers) clearTimeout(timer); ackTimers = []; required('copy-state').textContent = '';
    enableControls(true); sendContext();
    if (!modal.root && !narrowOutlineOpen && document.body.dataset.active !== 'false' && (!document.activeElement || document.activeElement === document.body)) scroll.focus({ preventScroll: true });
    const result = navigationResult;
    if (result && result.version === message.version) { send({ type: 'navigated', ...result }); navigationResult = undefined; }
    layout.publish();
  } else if (message.type === 'uiCommand' && current?.version === message.version && committedVersion === message.version) {
    if (message.requestId <= lastUiCommand) return; lastUiCommand = message.requestId;
    headingCommand(message.action, message.anchorIndex);
  } else if (message.type === 'loading') {
    if (!Number.isSafeInteger(message.version) || message.version < latestRequest) return;
    latestRequest = message.version;
    modal.close('loading');
    if (pendingRender?.payload.version !== message.version) pendingRender = undefined;
    state.textContent = '正在读取…';
    loading = true; scroll.setAttribute('aria-busy', 'true');
    if (message.stage === 'parse') state.textContent = message.large ? '正在解析大文档…' : '正在解析…';
    required('recovery').hidden = false; required('cancel-load').hidden = false;
    if (typeof message.path === 'string') { required('path').textContent = message.path; required('path').title = message.path; }
    if (!current) content.textContent = '正在读取 Markdown 文档…';
  } else if (message.type === 'error') {
    if (!Number.isSafeInteger(message.version) || message.version < latestRequest) return;
    latestRequest = message.version; rendering = -1; pendingRender = undefined; loading = false; stale = Boolean(message.stale);
    content.style.visibility = '';
    scroll.setAttribute('aria-busy', 'false'); required('cancel-load').hidden = true;
    if (typeof message.path === 'string') {
      required('path').textContent = message.path; required('path').title = message.path;
      required('encoding-state').textContent = (current?.encoding ?? 'utf-8').toUpperCase();
      for (const id of ['path', 'encoding-state', 'reveal-file']) required<HTMLButtonElement>(id).disabled = false;
    }
    state.textContent = stale ? '只读 · 旧快照' : '无法读取';
    announce((stale ? '当前显示为旧快照。' : '') + String(message.message));
    if (!current) pendingFind = false;
    required('recovery').hidden = false;
    if (!current) content.textContent = '无法显示文档，请重试刷新或选择其他 Markdown 文件。';
  } else if (message.type === 'jump' && (current?.version === message.version || rendering === message.version)) {
    if (message.requestId !== undefined && message.requestId < latestNavigation) return;
    latestNavigation = Math.max(latestNavigation, message.requestId ?? 0);
    modal.close('navigation');
    const navigation = pendingJump = { version: message.version, target: message.target, requestId: message.requestId, epoch: navigationEpoch };
    requestAnimationFrame(() => { if (current?.version === message.version && pendingJump === navigation && navigation.epoch === navigationEpoch) {
      const ok = jump(navigation.target); pendingJump = undefined;
      if (navigation.requestId) {
        const result = { version: message.version, requestId: navigation.requestId, result: ok ? 'ok' as const : 'missing' as const, position: layout.capture() };
        if (committedVersion === message.version) send({ type: 'navigated', ...result }); else navigationResult = result;
      }
    } });
  } else if (message.type === 'restorePosition') {
    if (message.requestId !== undefined && message.requestId < latestNavigation) return;
    latestNavigation = Math.max(latestNavigation, message.requestId ?? 0);
    pendingPosition = { version: message.version, position: message.position, requestId: message.requestId };
    if (current?.version === message.version) {
      modal.close('navigation'); layout.restore(message.position);
      if (message.requestId) {
        const result = { version: message.version, requestId: message.requestId, result: 'ok' as const, position: layout.capture() };
        if (committedVersion === message.version) send({ type: 'navigated', ...result }); else navigationResult = result;
      }
      pendingPosition = undefined;
    }
  } else if (message.type === 'resource') resource(message.version, message.index, message);
  else if (message.type === 'resourcesDone' && Number.isSafeInteger(message.version) && message.version >= latestRequest) {
    resourceCompletion.set(message.version, message.warnings);
    if (current?.version === message.version) { if (!stale) announce(message.warnings.join(' ')); scheduleLayout(); }
  }
  else if (message.type === 'copyResult' && current?.version === message.version) {
    const item = copies.get(message.requestId);
    if (!item || item.version !== message.version || item.kind !== message.kind || item.index !== message.index) return;
    copyFeedback(item.kind, item.index, ({ pending: '正在复制…', copied: '已复制', failed: '复制失败，请重试', busy: '复制队列繁忙，请稍后重试', canceled: '复制已取消' } as Record<string, string>)[message.status] ?? '');
    if (message.status !== 'pending') { clearTimeout(item.timer); copies.delete(message.requestId); if (item.button.isConnected) item.button.disabled = false; }
  } else if (message.type === 'viewState') {
    document.body.dataset.active = String(message.active); find.clear();
    if (message.active) { layout.recalculate(); updateProgress(); enableControls(committedVersion === current?.version); sendContext(); }
    else { modal.close('inactive'); layout.cancel(); enableControls(false); }
  }
  else if (message.type === 'ui') handleUi(message.action);
});
codeTheme(); new MutationObserver(codeTheme).observe(document.body, { attributes: true, attributeFilter: ['class'] });
document.addEventListener('focusin', sendContext);
document.addEventListener('focusout', () => { requestAnimationFrame(sendContext); });
document.addEventListener('compositionstart', () => { composing = true; sendContext(); });
document.addEventListener('compositionend', () => { composing = false; sendContext(); });
let layoutScheduled = false;
function scheduleLayout(): void {
  headingsDirty = true;
  if (layoutScheduled) return;
  layoutScheduled = true;
  requestAnimationFrame(() => {
    layoutScheduled = false;
    if (pendingRender) return;
    layout.recalculate(); updateProgress(); tableViewer.measure(content);
  });
}
if (typeof ResizeObserver !== 'undefined') new ResizeObserver(scheduleLayout).observe(content);
if (document.fonts?.ready) void document.fonts.ready.then(scheduleLayout);
updateSidebar();
if (home) required('outline').textContent = '打开文档后显示标题';
send({ type: 'ready' });

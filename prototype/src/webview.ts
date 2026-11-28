import type { ClientMessage, ReaderPayload } from './protocol';

declare function acquireVsCodeApi(): { postMessage(value: unknown): void };

const api = acquireVsCodeApi();
const token = document.body.dataset.token!;
const home = document.body.dataset.home === 'true';
function required<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error('Missing UI element: ' + id);
  return node as T;
}
const body = required<HTMLElement>('document');
const outline = required<HTMLElement>('outline');
const notice = required<HTMLElement>('notice');
const state = required<HTMLElement>('state');
let current: ReaderPayload | undefined;
let scheduled = false;
let latestRequest = 0;
let copyTimer: ReturnType<typeof setTimeout> | undefined;

function syncCodeTheme(): void {
  const dark = document.body.classList.contains('vscode-dark')
    || document.body.classList.contains('vscode-high-contrast');
  required<HTMLLinkElement>('code-light').disabled = dark;
  required<HTMLLinkElement>('code-dark').disabled = !dark;
}
syncCodeTheme();
new MutationObserver(syncCodeTheme).observe(document.body, { attributes: true, attributeFilter: ['class'] });

function send(message: ClientMessage): void { api.postMessage({ ...message, token }); }
function announce(message: string): void {
  notice.hidden = !message;
  notice.textContent = message;
}
function updateProgress(): void {
  scheduled = false;
  const total = body.scrollHeight - body.clientHeight;
  required('progress').textContent = current ? Math.round(total > 0 ? body.scrollTop / total * 100 : 100) + '%' : '';
  if (!current) return;
  let active = current.headings[0]?.id;
  const top = body.getBoundingClientRect().top + 24;
  for (const heading of current.headings) {
    const target = document.getElementById('vscmdr-heading-' + heading.id);
    if (target && target.getBoundingClientRect().top <= top) active = heading.id;
  }
  for (const button of outline.querySelectorAll<HTMLButtonElement>('button[data-heading]')) {
    if (button.dataset.heading === active) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
  }
}
function jump(id: string): void {
  if (!current) return;
  if (!id) { body.scrollTop = 0; updateProgress(); return; }
  if (!current.headings.some(heading => heading.id === id)) {
    announce('目标章节未找到，文档仍可继续阅读。');
    return;
  }
  document.getElementById('vscmdr-heading-' + id)?.scrollIntoView({ block: 'start' });
  updateProgress();
}
function render(payload: ReaderPayload): void {
  if (!payload || !Number.isSafeInteger(payload.version) || payload.version < 1
    || payload.version < latestRequest || payload.version < (current?.version ?? 0)) return;
  latestRequest = payload.version;
  const sameFile = current?.path === payload.path;
  const previous = sameFile ? body.scrollTop / Math.max(1, body.scrollHeight - body.clientHeight) : 0;
  current = payload;
  clearTimeout(copyTimer);
  required('copy-state').textContent = '';
  body.innerHTML = payload.html || '<p class="empty">文档为空。</p>';
  const missingImage = (image: HTMLImageElement) => {
    const missing = document.createElement('span');
    missing.className = 'resource-error';
    missing.textContent = '图片未加载：' + (image.alt || '未命名图片');
    image.replaceWith(missing);
    requestAnimationFrame(() => { if (current === payload) updateProgress(); });
  };
  for (const image of body.querySelectorAll<HTMLImageElement>('img[data-resource-id]')) {
    const data = payload.imageData[image.dataset.resourceId!];
    if (data) {
      image.addEventListener('error', () => missingImage(image), { once: true });
      image.src = data;
    }
    else missingImage(image);
  }
  const list = document.createElement('ol');
  for (const heading of payload.headings) {
    const item = document.createElement('li');
    item.className = 'level-' + heading.level;
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.heading = heading.id;
    button.textContent = heading.text || '未命名标题';
    button.title = heading.text;
    item.append(button);
    list.append(item);
  }
  outline.replaceChildren(list);
  if (!payload.headings.length) outline.textContent = '本文没有标题';
  required('path').textContent = payload.path;
  required('path').title = payload.path;
  state.textContent = '只读 · UTF-8';
  announce(payload.warnings.join(' '));
  requestAnimationFrame(() => {
    if (current !== payload) return;
    body.scrollTop = previous * Math.max(0, body.scrollHeight - body.clientHeight);
    updateProgress();
    send({ type: 'rendered', version: payload.version });
  });
}

required('open').addEventListener('click', () => send({ type: 'open' }));
required('refresh').hidden = home;
required('refresh').addEventListener('click', () => send({ type: 'refresh' }));
outline.addEventListener('click', event => {
  const target = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('button[data-heading]') : null;
  if (target) jump(target.dataset.heading!);
});
body.addEventListener('click', event => {
  if (!current || !(event.target instanceof Element)) return;
  const link = event.target.closest<HTMLAnchorElement>('a[data-link-id]');
  const copy = event.target.closest<HTMLButtonElement>('button[data-copy-id]');
  if (link) {
    event.preventDefault();
    send({ type: 'link', version: current.version, index: Number(link.dataset.linkId) });
  } else if (copy) {
    send({ type: 'copy', version: current.version, index: Number(copy.dataset.copyId) });
  }
});
for (const type of ['dragover', 'drop']) {
  document.addEventListener(type, event => {
    event.preventDefault();
    if (type === 'drop') announce('请使用“打开 Markdown”选择文件。拖入文件将在后续阶段接入。');
  });
}
body.addEventListener('scroll', () => {
  if (!scheduled) { scheduled = true; requestAnimationFrame(updateProgress); }
}, { passive: true });
body.addEventListener('load', updateProgress, true);
window.addEventListener('resize', updateProgress);
window.addEventListener('message', (event: MessageEvent) => {
  const message = event.data;
  if (!message || message.token !== token) return;
  if (message.type === 'render') render(message.payload as ReaderPayload);
  else if (message.type === 'loading') {
    if (!Number.isSafeInteger(message.version) || message.version < latestRequest) return;
    latestRequest = message.version;
    state.textContent = '正在读取…';
    if (typeof message.path === 'string') {
      required('path').textContent = message.path;
      required('path').title = message.path;
    }
    if (!current) body.textContent = '正在读取 Markdown 文档…';
  }
  else if (message.type === 'error') {
    if (!Number.isSafeInteger(message.version) || message.version < latestRequest) return;
    latestRequest = message.version;
    state.textContent = message.stale ? '只读 · 旧快照' : '无法读取';
    announce((message.stale ? '当前显示为旧快照。' : '') + String(message.message));
    if (!current) body.textContent = '无法显示文档，请重试刷新或选择其他 Markdown 文件。';
  } else if (message.type === 'jump' && current?.version === message.version) {
    requestAnimationFrame(() => { if (current?.version === message.version) jump(String(message.id)); });
  } else if (message.type === 'copied' && current?.version === message.version) {
    clearTimeout(copyTimer);
    required('copy-state').textContent = '代码已复制';
    copyTimer = setTimeout(() => { required('copy-state').textContent = ''; }, 2000);
  }
});
if (home) outline.textContent = '打开文档后显示标题';
else send({ type: 'ready' });

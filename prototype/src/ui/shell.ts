import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';

export function createShell(webview: vscode.Webview, extensionUri: vscode.Uri, home: boolean): { html: string; token: string } {
  const token = randomBytes(24).toString('hex');
  const base = vscode.Uri.joinPath(extensionUri, 'dist', 'webview');
  const asset = (name: string) => webview.asWebviewUri(vscode.Uri.joinPath(base, name)).toString();
  const csp = ["default-src 'none'", 'img-src ' + webview.cspSource + ' data:', 'style-src ' + webview.cspSource,
    "script-src 'nonce-" + token + "'", "connect-src 'none'", "frame-src 'none'", "form-action 'none'", "base-uri 'none'"].join('; ');
  const button = (id: string, label: string, title = label) => '<button id="' + id + '" type="button" title="' + title + '">' + label + '</button>';
  const setting = (label: string, control: string) => '<label class="setting"><span>' + label + '</span>' + control + '</label>';
  const select = (name: string, options: Array<[string, string]>) => '<select name="' + name + '">' + options.map(([value, label]) => '<option value="' + value + '">' + label + '</option>').join('') + '</select>';
  const settings = [
    setting('主题', select('theme', [['system', '跟随工作台'], ['light', '浅色'], ['dark', '暗色']])),
    setting('正文字体', '<input name="fontFamily" maxlength="128" type="text">'),
    setting('字号', '<input name="fontSizePx" type="number" min="12" max="32" step="1">'),
    setting('行间距', '<input name="lineHeight" type="number" min="1.2" max="2.4" step="0.05">'),
    setting('正文宽度', '<input name="contentMaxWidthPx" type="number" min="480" max="1600" step="20">'),
    setting('代码默认换行', '<input name="codeWrap" type="checkbox">'),
    setting('显示大纲', '<input name="outlineVisible" type="checkbox">'),
    setting('大纲宽度', '<input name="outlineWidthPx" type="number" min="160" max="480" step="10">'),
    setting('默认展开层级', select('outlineExpandDepth', [['all', '全部'], ...[1, 2, 3, 4, 5, 6].map(i => [String(i), String(i)] as [string, string])])),
    setting('长标题', select('outlineLongTitle', [['wrap', '换行'], ['ellipsis', '截断']])),
    setting('跟随当前章节', '<input name="outlineFollow" type="checkbox">')
  ].join('');
  return { token, html: [
    '<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta http-equiv="Content-Security-Policy" content="' + csp + '">',
    '<link rel="stylesheet" href="' + asset('reader.css') + '"><link id="code-light" rel="stylesheet" href="' + asset('code-light.css') + '"><link id="code-dark" rel="stylesheet" href="' + asset('code-dark.css') + '"><title>VscMdR</title></head>',
    '<body data-home="' + home + '" data-token="' + token + '"><div id="reading-surface">',
    '<div id="notice" role="status" hidden></div><div id="recovery" class="alert" hidden>',
    '<label for="encoding">读取编码：</label><select id="encoding"><option value="utf-8">UTF-8</option><option value="gbk">GBK</option><option value="gb18030">GB18030</option></select>',
    button('retry-encoding', '按所选编码读取'), button('cancel-load', '取消加载'), button('encoding-close', '关闭'), '</div>',
    '<div id="findbar" hidden><label for="query">查找</label><input id="query" type="search" maxlength="256" autocomplete="off" placeholder="当前文档中的文字">',
    '<label><input id="case-sensitive" type="checkbox">区分大小写</label>', button('find-previous', '上一处'), button('find-next', '下一处'),
    '<span id="find-count" role="status"></span>', button('find-close', '关闭'), '</div>',
    '<main><div id="outline-rail"><button id="outline-open" type="button" aria-label="展开左侧大纲" aria-expanded="false" aria-controls="outline-pane" title="展开左侧大纲">❯</button></div>',
    '<button id="outline-backdrop" type="button" aria-label="收起左侧大纲" tabindex="-1" hidden></button>',
    '<aside id="outline-pane" aria-label="标题大纲"><div class="outline-head"><div class="outline-title"><h2>文档大纲</h2>',
    '<button id="outline-close" type="button" aria-label="收起左侧大纲" aria-expanded="true" aria-controls="outline-pane" title="收起左侧大纲">❮</button></div>',
    '<input id="outline-filter" type="search" placeholder="过滤标题" aria-label="过滤当前大纲" maxlength="256"><div class="outline-actions">',
    button('expand-all', '展开章节'), button('collapse-all', '折叠章节'), button('outline-clear', '清除过滤'), '</div><span id="outline-count" role="status"></span></div><nav id="outline"></nav></aside>',
    '<div id="splitter" tabindex="0" role="separator" aria-orientation="vertical" aria-label="调整大纲宽度" aria-valuemin="160" aria-valuemax="480"></div>',
    '<article id="document" tabindex="0" aria-label="Markdown 正文"><div id="content"><div class="welcome"><p class="eyebrow">本地 · 只读 · 专注阅读</p><h1>从一篇文档开始</h1>',
    '<p>点击窗口标题栏的“打开 Markdown 文件”，或使用 Ctrl+O 开始阅读。</p>',
    home ? button('open', '打开文件', '打开 Markdown · Ctrl+O') : '',
    '<p>支持 .md、.markdown、.mkd；位置和偏好保存在阅读器中。</p><h2>最近阅读</h2><div id="home-recent">暂无最近阅读</div>',
    home ? button('recent-more', '查看全部最近阅读') : '', '</div></div></article></main>',
    '<footer><span id="state" role="status">只读阅读</span><span id="mode-state"></span><button id="path" type="button" title="复制完整路径" disabled>尚未打开文档</button>',
    '<button id="reveal-file" type="button" title="在资源管理器中显示" aria-label="在资源管理器中显示" disabled>↗</button>',
    '<button id="encoding-state" type="button" title="以编码重新读取" disabled></button><span id="copy-state" role="status"></span><span id="progress"></span></footer></div>',
    '<section id="recent-panel" class="drawer" role="dialog" aria-modal="true" aria-label="最近阅读" hidden><div class="drawer-head"><h2>继续阅读</h2>', button('recent-close', '关闭'), '</div><h3>最近阅读</h3>',
    '<input id="recent-filter" type="search" maxlength="256" placeholder="按文件名或路径过滤" aria-label="过滤最近阅读"><div id="recent-list"></div>',
    '<h3>最近关闭</h3><input id="closed-filter" type="search" maxlength="256" placeholder="按文件名或路径过滤" aria-label="过滤最近关闭"><div id="closed-list"></div>', button('clear-recent', '清空最近阅读列表'), '</section>',
    '<section id="settings" class="drawer" role="dialog" aria-modal="true" aria-label="阅读设置" hidden><div class="drawer-head"><h2>阅读设置</h2>', button('settings-close', '关闭'), '</div>',
    '<p id="settings-status" role="status"></p>', settings, '<div class="settings-actions">', button('reset-settings', '恢复默认'), '</div></section>',
    '<section id="image-panel" class="reader-modal" role="dialog" aria-modal="true" aria-label="查看图片" hidden><div class="modal-head"><span id="image-description"></span>',
    button('image-fit', '适应窗口'), button('image-actual', '原始尺寸'), button('image-out', '−', '缩小'), '<span id="image-scale" role="status"></span>', button('image-in', '+', '放大'), button('image-close', '关闭'),
    '</div><div id="image-viewport" tabindex="0" aria-label="图片视口，可拖动或使用方向键"><img id="image-view-content" alt="" draggable="false"></div><p class="modal-help">滚轮缩放 · 拖动平移 · 0 适应窗口 · 1 原始尺寸 · Esc 关闭</p></section>',
    '<section id="table-panel" class="reader-modal reader-body" role="dialog" aria-modal="true" aria-label="展开表格" hidden><div class="modal-head"><span id="table-description"></span>',
    button('table-modal-copy', '复制表格'), '<span id="table-modal-status" role="status"></span>', button('table-close', '关闭'), '</div><div id="table-viewport" class="table-scroll" tabindex="0" aria-label="展开的表格"></div></section>',
    '<div id="find-layer" aria-hidden="true"></div><script nonce="' + token + '" src="' + asset('main.js') + '"></script></body></html>'
  ].join('') };
}

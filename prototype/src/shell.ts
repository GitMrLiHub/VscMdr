import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';

export function createShell(webview: vscode.Webview, extensionUri: vscode.Uri, home: boolean): { html: string; token: string } {
  const token = randomBytes(24).toString('hex');
  const base = vscode.Uri.joinPath(extensionUri, 'dist', 'webview');
  const asset = (name: string) => webview.asWebviewUri(vscode.Uri.joinPath(base, name)).toString();
  const csp = [
    "default-src 'none'",
    'img-src data:',
    'style-src ' + webview.cspSource,
    "script-src 'nonce-" + token + "'",
    "connect-src 'none'",
    "frame-src 'none'",
    "form-action 'none'",
    "base-uri 'none'"
  ].join('; ');
  return {
    token,
    html: '<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8">'
      + '<meta name="viewport" content="width=device-width,initial-scale=1">'
      + '<meta http-equiv="Content-Security-Policy" content="' + csp + '">'
      + '<link rel="stylesheet" href="' + asset('reader.css') + '">'
      + '<link id="code-light" rel="stylesheet" href="' + asset('code-light.css') + '">'
      + '<link id="code-dark" rel="stylesheet" href="' + asset('code-dark.css') + '">'
      + '<title>VscMdr</title></head><body data-home="' + home + '" data-token="' + token + '">'
      + '<header><strong>VscMdr</strong><button id="open" type="button">打开 Markdown</button>'
      + '<button id="refresh" type="button">刷新</button><span id="state" role="status">只读阅读</span></header>'
      + '<div id="notice" role="status" hidden></div>'
      + '<main><aside aria-label="标题大纲"><h2>文档大纲</h2><nav id="outline"></nav></aside>'
      + '<article id="document" tabindex="0" aria-label="Markdown 正文">'
      + '<div class="welcome"><h1>打开本地 Markdown 文档</h1>'
      + '<p>点击“打开 Markdown”，选择文件后显示只读正文。</p>'
      + '<p>支持 .md、.markdown、.mkd，以及 UTF-8 编码。</p></div></article></main>'
      + '<footer><span>只读</span><span id="path">尚未打开文档</span><span id="copy-state" role="status"></span><span id="progress"></span></footer>'
      + '<script nonce="' + token + '" src="' + asset('main.js') + '"></script></body></html>'
  };
}

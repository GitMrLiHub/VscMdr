import * as vscode from 'vscode';
import path from 'node:path';
import { canonicalMarkdown, loadLocalImage, readMarkdown, resolveReference } from './files';
import { MAX_IMAGE_TOTAL_BYTES, MAX_IMAGE_TOTAL_PIXELS } from './limits';
import { isClientMessage, type ReaderPayload } from './protocol';
import { createShell } from './shell';
import { renderMarkdown } from './worker-client';

interface ReaderDocument extends vscode.CustomDocument {
  canonicalPath: string;
}

interface Session {
  panel: vscode.WebviewPanel;
  filePath: string;
  token: string;
  version: number;
  ready: boolean;
  disposed: boolean;
  lastNavigationRequest: number;
  fragment?: string;
  payload?: ReaderPayload;
  controller?: AbortController;
  failure?: { version: number; message: string };
  renderedVersion?: number;
}

class ReaderProvider implements vscode.CustomReadonlyEditorProvider<ReaderDocument>, vscode.Disposable {
  private readonly readers = new Map<string, Session>();
  private readonly opening = new Map<string, Promise<void>>();
  private requestSequence = 0;
  private disposed = false;
  private home?: vscode.WebviewPanel;
  private readonly log = vscode.window.createOutputChannel('VscMdr');

  constructor(private readonly context: vscode.ExtensionContext) {}

  private report(error: unknown): void {
    const message = error instanceof Error ? error.message : '无法打开文档。';
    this.log.appendLine(message);
    void vscode.window.showErrorMessage('VscMdr：' + message);
  }

  async choose(): Promise<void> {
    const files = await vscode.window.showOpenDialog({
      canSelectFiles: true,
      canSelectFolders: false,
      canSelectMany: true,
      filters: { Markdown: ['md', 'markdown', 'mkd'] },
      title: '选择要阅读的 Markdown 文件'
    });
    for (const file of files ?? []) {
      try { await this.open(file); } catch (error) { this.report(error); }
    }
  }

  async open(uri: vscode.Uri, fragment?: string): Promise<void> {
    const requestId = ++this.requestSequence;
    if (uri.scheme !== 'file') throw new Error('原型仅打开本地文件。');
    const knownPath = path.resolve(uri.fsPath);
    const filePath = this.readers.has(knownPath) ? knownPath : await canonicalMarkdown(uri.fsPath);
    if (this.disposed) return;
    if (!this.readers.has(filePath)) {
      let operation = this.opening.get(filePath);
      if (!operation) {
        operation = Promise.resolve().then(async () => {
          if (!this.disposed) {
            await vscode.commands.executeCommand('vscode.openWith', vscode.Uri.file(filePath), 'vscmdr.reader', { preview: false });
          }
        });
        this.opening.set(filePath, operation);
      }
      try { await operation; }
      finally { if (this.opening.get(filePath) === operation) this.opening.delete(filePath); }
    }
    const session = this.readers.get(filePath);
    if (!session || session.disposed || this.disposed) return;
    session.panel.reveal(undefined, false);
    this.navigate(session, fragment, requestId);
  }

  private navigate(session: Session, fragment: string | undefined, requestId: number): void {
    if (fragment !== undefined && requestId > session.lastNavigationRequest) {
      session.lastNavigationRequest = requestId;
      session.fragment = fragment;
      this.jump(session);
    }
  }

  async openCustomDocument(uri: vscode.Uri): Promise<ReaderDocument> {
    if (uri.scheme !== 'file') throw new Error('原型仅打开本地文件。');
    const canonicalPath = await canonicalMarkdown(uri.fsPath);
    return { uri, canonicalPath, dispose() {} };
  }

  async resolveCustomEditor(document: ReaderDocument, panel: vscode.WebviewPanel): Promise<void> {
    if (this.disposed) { panel.dispose(); return; }
    const existing = this.readers.get(document.canonicalPath);
    if (existing) {
      existing.panel.reveal(undefined, false);
      panel.dispose();
      return;
    }
    panel.webview.options = {
      enableScripts: true,
      enableCommandUris: false,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'webview')]
    };
    const shell = createShell(panel.webview, this.context.extensionUri, false);
    const session: Session = {
      panel, filePath: document.canonicalPath, token: shell.token,
      version: 0, ready: false, disposed: false, lastNavigationRequest: 0
    };
    this.readers.set(document.canonicalPath, session);
    panel.webview.onDidReceiveMessage(value => { void this.onMessage(session, value); });
    panel.onDidDispose(() => {
      session.disposed = true;
      session.controller?.abort();
      if (this.readers.get(session.filePath) === session) this.readers.delete(session.filePath);
    });
    panel.webview.html = shell.html;
  }

  private async onMessage(session: Session, value: unknown): Promise<void> {
    if (!isClientMessage(value) || (value as { token?: unknown }).token !== session.token || session.disposed || this.disposed) return;
    try {
      if (value.type === 'ready') {
        if (session.ready) {
          if (session.payload) {
            await this.post(session, { type: 'render', payload: session.payload });
            this.jump(session);
          }
          if (session.failure) {
            await this.post(session, { type: 'error', ...session.failure, stale: Boolean(session.payload) });
          } else if (session.version > (session.payload?.version ?? 0)) {
            await this.post(session, { type: 'loading', version: session.version, path: session.filePath });
          }
          return;
        }
        session.ready = true;
        await this.refresh(session);
      } else if (value.type === 'open') {
        await this.choose();
      } else if (value.type === 'refresh') {
        await this.refresh(session);
      } else {
        const payload = session.payload;
        if (!payload || value.version !== payload.version) return;
        if (value.type === 'rendered') {
          session.renderedVersion = value.version;
        } else if (value.type === 'copy') {
          const code = payload.codeBlocks[value.index];
          if (typeof code === 'string') {
            await vscode.env.clipboard.writeText(code);
            await this.post(session, { type: 'copied', version: payload.version });
          }
        } else {
          const href = payload.links[value.index];
          if (typeof href !== 'string') return;
          const reference = resolveReference(session.filePath, href);
          if (reference.kind === 'web') await vscode.env.openExternal(vscode.Uri.parse(reference.href));
          else if (reference.path === session.filePath) {
            this.navigate(session, reference.fragment, ++this.requestSequence);
          } else await this.open(vscode.Uri.file(reference.path), reference.fragment);
        }
      }
    } catch (error) {
      this.report(error);
    }
  }

  diagnostics(): Array<{ path: string; contentVersion: number; renderedVersion: number; headings: number; images: number; loadedResources: number; codeBlocks: number }> {
    return [...this.readers.values()].map(session => ({
      path: session.filePath,
      contentVersion: session.payload?.version ?? 0,
      renderedVersion: session.renderedVersion ?? 0,
      headings: session.payload?.headings.length ?? 0,
      images: session.payload?.images.length ?? 0,
      loadedResources: Object.keys(session.payload?.imageData ?? {}).length,
      codeBlocks: session.payload?.codeBlocks.length ?? 0
    }));
  }

  private async post(session: Session, message: Record<string, unknown>): Promise<boolean> {
    if (session.disposed || this.disposed) return false;
    try { return await session.panel.webview.postMessage({ ...message, token: session.token }); }
    catch (error) {
      if (!session.disposed) this.log.appendLine('页面消息发送失败：' + String(error));
      return false;
    }
  }

  private jump(session: Session): void {
    if (!session.payload || session.fragment === undefined || !session.ready) return;
    void this.post(session, { type: 'jump', version: session.payload.version, id: session.fragment });
    session.fragment = undefined;
  }

  private async refresh(session: Session): Promise<void> {
    session.controller?.abort();
    const controller = new AbortController();
    session.controller = controller;
    const version = ++session.version;
    session.failure = undefined;
    void this.post(session, { type: 'loading', version, path: session.filePath });
    try {
      const markdown = await readMarkdown(session.filePath, controller.signal);
      if (session.disposed || controller.signal.aborted) return;
      const output = await renderMarkdown(
        path.join(this.context.extensionPath, 'dist', 'render-worker.cjs'), markdown, controller.signal
      );
      const imageData: Record<string, string> = {};
      const warnings: string[] = [];
      let imageBytes = 0;
      let imagePixels = 0;
      for (const image of output.images) {
        if (session.disposed || controller.signal.aborted) return;
        try {
          const resource = await loadLocalImage(session.filePath, image.href, controller.signal);
          if (imageBytes + resource.bytes > MAX_IMAGE_TOTAL_BYTES) throw new Error('图片总量超过原型上限。');
          if (imagePixels + resource.pixels > MAX_IMAGE_TOTAL_PIXELS) throw new Error('图片总像素数量超过原型上限。');
          imageBytes += resource.bytes;
          imagePixels += resource.pixels;
          imageData[String(image.id)] = resource.data;
        } catch (error) {
          if (controller.signal.aborted) return;
          const reason = error instanceof Error ? error.message : '请检查格式、大小和路径。';
          warnings.push('图片未加载：' + reason.slice(0, 256));
        }
      }
      if (session.disposed || controller.signal.aborted || version !== session.version) return;
      session.payload = {
        ...output, version, path: session.filePath, imageData, warnings: [...new Set(warnings)]
      };
      await this.post(session, { type: 'render', payload: session.payload });
      this.jump(session);
    } catch (error) {
      if (session.disposed || controller.signal.aborted || version !== session.version) return;
      const message = error instanceof Error ? error.message : '无法读取文档。';
      session.failure = { version, message };
      this.log.appendLine(message);
      await this.post(session, { type: 'error', version, message, stale: Boolean(session.payload) });
    }
  }

  showHome(): void {
    if (this.disposed) return;
    if (this.home) { this.home.reveal(); return; }
    const panel = vscode.window.createWebviewPanel('vscmdr.home', 'VscMdr 起始页', vscode.ViewColumn.One, {
      enableScripts: true,
      enableCommandUris: false,
      retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'webview')]
    });
    this.home = panel;
    const shell = createShell(panel.webview, this.context.extensionUri, true);
    panel.webview.onDidReceiveMessage(value => {
      if (isClientMessage(value) && value.type === 'open' && (value as { token?: unknown }).token === shell.token) {
        void this.choose().catch(error => this.report(error));
      }
    });
    panel.onDidDispose(() => { if (this.home === panel) this.home = undefined; });
    panel.webview.html = shell.html;
  }

  dispose(): void {
    this.disposed = true;
    for (const session of this.readers.values()) session.panel.dispose();
    this.home?.dispose();
    this.log.dispose();
  }
}

function isPrototypeSession(context: vscode.ExtensionContext): boolean {
  const sessionRoot = process.env.VSCMDR_P0_SESSION;
  if (process.env.VSCMDR_P0 !== '1' || !sessionRoot || !path.isAbsolute(sessionRoot)) return false;
  const expected = path.join(sessionRoot, 'user-data', 'User', 'globalStorage');
  const relative = path.relative(expected, context.globalStorageUri.fsPath);
  return Boolean(relative) && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

export async function activate(context: vscode.ExtensionContext): Promise<{ readers: () => ReturnType<ReaderProvider['diagnostics']> } | undefined> {
  const reader = new ReaderProvider(context);
  context.subscriptions.push(
    reader,
    vscode.window.registerCustomEditorProvider('vscmdr.reader', reader, {
      supportsMultipleEditorsPerDocument: false,
      webviewOptions: { retainContextWhenHidden: true }
    }),
    vscode.commands.registerCommand('vscmdr.open', (uri?: vscode.Uri) => uri ? reader.open(uri) : reader.choose()),
    vscode.commands.registerCommand('vscmdr.home', () => reader.showHome())
  );
  const prototypeSession = isPrototypeSession(context);
  if (prototypeSession) {
    try {
      const extensionSettings = vscode.workspace.getConfiguration('extensions');
      const defaultValue = extensionSettings.inspect<unknown>('autoUpdate')?.defaultValue;
      await extensionSettings.update(
        'autoUpdate', typeof defaultValue === 'string' ? 'off' : false, vscode.ConfigurationTarget.Global
      );
    } catch (error) {
      void vscode.window.showWarningMessage('VscMdr：无法设置专用环境的扩展更新策略：' + String(error));
    }
  }
  if (prototypeSession && !vscode.workspace.workspaceFolders) {
    const startupId = process.env.VSCMDR_P0_SESSION;
    if (!startupId || context.globalState.get<string>('consumedStartupId') !== startupId) {
      if (startupId) await context.globalState.update('consumedStartupId', startupId);
      const file = process.env.VSCMDR_P0_FILE;
      if (file) {
        void reader.open(vscode.Uri.file(file)).catch(error => {
          reader.showHome();
          void vscode.window.showErrorMessage(error instanceof Error ? error.message : '无法打开文件。');
        });
      } else reader.showHome();
    }
  }
  if (process.env.VSCMDR_INTEGRATION === '1' && context.extensionMode !== vscode.ExtensionMode.Production) {
    return { readers: () => reader.diagnostics() };
  }
}

import * as vscode from 'vscode';
import path from 'node:path';
import { watch, type FSWatcher } from 'node:fs';
import { canonicalMarkdown, loadLocalImage, readMarkdownDetailed, resolveReference, resolveImageReference, fileSignature } from './files';
import { MAX_IMAGE_TOTAL_BYTES, MAX_IMAGE_TOTAL_PIXELS } from './limits';
import { isClientMessage, type ReaderPayload } from './protocol';
import { type ReadingPosition, type StateSnapshot, type TextEncoding } from './models';
import { createShell } from './shell';
import { renderMarkdown } from './worker-client';
import { ReadingState } from './reading-state';
import { ResourceQueue } from './resource-queue';

interface ReaderDocument extends vscode.CustomDocument { canonicalPath: string }
interface Session {
  panel: vscode.WebviewPanel; filePath: string; token: string; version: number;
  ready: boolean; disposed: boolean; lastNavigationRequest: number; fragment?: string;
  pageId?: string; pageStartedAt?: number;
  payload?: ReaderPayload; previousPayload?: ReaderPayload; controller?: AbortController; failure?: { version: number; message: string };
  renderedVersion?: number; lastUsed: number; position?: ReadingPosition; positionSequence: number;
  pendingPosition?: ReadingPosition; pendingUi?: string; encoding?: TextEncoding; large?: boolean;
  watcher?: FSWatcher; poll?: ReturnType<typeof setInterval>; refreshTimer?: ReturnType<typeof setTimeout>;
  positionTimer?: ReturnType<typeof setTimeout>; signature?: string; loading: boolean;
  resourceWatchers: Map<string, FSWatcher>; resourceSignatures: Map<string, string>; checking?: boolean; resourceCursor: number;
}

export class ReaderProvider implements vscode.CustomReadonlyEditorProvider<ReaderDocument>, vscode.Disposable {
  private readonly readers = new Map<string, Session>();
  private readonly opening = new Map<string, Promise<void>>();
  private requestSequence = 0;
  private disposed = false;
  private home?: vscode.WebviewPanel;
  private homeToken?: string;
  private homePageId?: string;
  private homePageStartedAt = 0;
  private homePendingUi?: string;
  private readonly nativeContext = new Map<string, boolean>();
  private snapshot: StateSnapshot;
  private history: Array<{ path: string; position?: ReadingPosition; fragment?: string }> = [];
  private cursor = -1;
  private active?: Session;
  private readonly closing = new Set<Promise<unknown>>();
  private readonly log = vscode.window.createOutputChannel('VscMdr');
  async ui(action: string): Promise<void> {
    const session = this.active, panel = session?.panel ?? this.home;
    if (!panel) return;
    if (session) session.pendingUi = action; else this.homePendingUi = action;
    panel.reveal(undefined, false);
    if (session ? session.pageId : this.homePageId) await this.flushUi(session);
  }
  private async flushUi(session?: Session): Promise<void> {
    const action = session ? session.pendingUi : this.homePendingUi;
    if (!action) return;
    if (session) session.pendingUi = undefined; else this.homePendingUi = undefined;
    await this.post(session, { type: 'ui', action });
  }
  private updateNativeContext(): void {
    const document = Boolean(this.active && !this.active.disposed && this.active.panel.active !== false);
    const values = { 'vscmdr.documentActive': document, 'vscmdr.canBack': document && this.cursor > 0,
      'vscmdr.canForward': document && this.cursor + 1 < this.history.length, 'vscmdr.canRestore': this.snapshot.closed.length > 0 };
    for (const [key, value] of Object.entries(values)) if (this.nativeContext.get(key) !== value) {
      this.nativeContext.set(key, value);
      void Promise.resolve(vscode.commands.executeCommand('setContext', key, value)).catch(() => undefined);
    }
  }
  async refreshActive(): Promise<void> { if (this.active) await this.refresh(this.active); }

  private renderQueue: Promise<unknown> = Promise.resolve();
  private readonly resources = new ResourceQueue();
  constructor(private readonly context: vscode.ExtensionContext, private readonly local: ReadingState) {
    this.snapshot = local.snapshot();
    this.updateNativeContext();
  }
  showHomeIfEmpty(): void { if (!this.disposed && !this.readers.size && !this.opening.size && !this.home) this.showHome(); }
  private report(error: unknown): void {
    const message = error instanceof Error ? error.message : '无法打开文档。';
    this.log.appendLine(message); void vscode.window.showErrorMessage('VscMdr：' + message);
  }
  private applySnapshot(snapshot: StateSnapshot): void {
    this.snapshot = snapshot;
    this.updateNativeContext();
    if (this.home) void this.post(undefined, { type: 'bootstrap', state: snapshot });
    for (const session of this.readers.values()) void this.post(session, { type: 'bootstrap', state: snapshot, sequence: session.positionSequence, active: session.panel.active ?? true });
  }
  private recordRead(session: Session): void {
    if (this.snapshot.recent[0]?.path === session.filePath) return;
    this.local.read(session.filePath);
    this.applySnapshot(this.local.snapshot());
  }
  async choose(): Promise<void> {
    const files = await vscode.window.showOpenDialog({ canSelectFiles: true, canSelectFolders: false, canSelectMany: true,
      filters: { Markdown: ['md', 'markdown', 'mkd'] }, title: '选择要阅读的 Markdown 文件' });
    if (!files?.length) return;
    for (const file of files) { try { await this.open(file); } catch (error) { this.report(error); } }
  }
  async open(uri: vscode.Uri, fragment?: string): Promise<void> {
    if (uri.scheme !== 'file') throw new Error('仅打开本地磁盘文件。');
    await this.openLocal(uri, fragment);
  }
  private async openLocal(uri: vscode.Uri, fragment?: string, position?: ReadingPosition): Promise<Session | undefined> {
    const requestId = ++this.requestSequence;
    const knownPath = path.resolve(uri.fsPath);
    const filePath = this.readers.has(knownPath) ? knownPath : await canonicalMarkdown(uri.fsPath);
    if (this.disposed) return;
    if (!this.readers.has(filePath)) {
      let operation = this.opening.get(filePath);
      if (!operation) {
        operation = Promise.resolve().then(async () => {
          if (!this.disposed) await vscode.commands.executeCommand('vscode.openWith', vscode.Uri.file(filePath), 'vscmdr.reader', { preview: false, preserveFocus: true });
        });
        this.opening.set(filePath, operation);
      }
      try { await operation; } finally { if (this.opening.get(filePath) === operation) this.opening.delete(filePath); }
    }
    const session = this.readers.get(filePath);
    if (!session || session.disposed || requestId !== this.requestSequence) return;
    if (position) { session.pendingPosition = position; session.lastNavigationRequest = requestId; if (session.payload) void this.post(session, { type: 'restorePosition', version: session.payload.version, position, requestId }); }
    session.panel.reveal(undefined, false); this.active = session;
    this.updateNativeContext();
    if (session.failure && session.ready) void this.refresh(session);
    this.navigate(session, fragment, requestId);
    return session;
  }
  private navigate(session: Session, fragment: string | undefined, requestId: number): void {
    if (fragment !== undefined && requestId >= session.lastNavigationRequest) {
      session.lastNavigationRequest = requestId; session.fragment = fragment; this.jump(session);
    }
  }
  async openCustomDocument(uri: vscode.Uri): Promise<ReaderDocument> {
    if (uri.scheme !== 'file') throw new Error('仅打开真实文件。');
    const canonicalPath = await canonicalMarkdown(uri.fsPath);
    return { uri, canonicalPath, dispose() {} };
  }
  async resolveCustomEditor(document: ReaderDocument, panel: vscode.WebviewPanel): Promise<void> {
    if (this.disposed) { panel.dispose(); return; }
    const existing = this.readers.get(document.canonicalPath);
    if (existing) { existing.panel.reveal(undefined, false); panel.dispose(); return; }
    panel.webview.options = { enableScripts: true, enableCommandUris: false, localResourceRoots: [
      vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'webview')] };
    const shell = createShell(panel.webview, this.context.extensionUri, false);
    const session: Session = { panel, filePath: document.canonicalPath, token: shell.token, version: 0, ready: false, disposed: false,
      lastNavigationRequest: 0, lastUsed: Date.now(), positionSequence: this.local.position(document.canonicalPath)?.sequence ?? 0, encoding: this.local.encoding(document.canonicalPath),
      pendingPosition: this.local.position(document.canonicalPath), resourceWatchers: new Map(), resourceSignatures: new Map(), resourceCursor: 0, loading: false };
    this.readers.set(session.filePath, session); if (panel.active !== false) this.active = session;
    this.updateNativeContext();
    panel.webview.onDidReceiveMessage(value => { void this.onMessage(session, shell.token, value); });
    panel.onDidChangeViewState?.(event => {
      void this.post(session, { type: 'viewState', active: event.webviewPanel.active });
      if (event.webviewPanel.visible === false) {
        session.pageId = undefined;
        if (session.large && session.loading) session.controller?.abort();
      }
      if (event.webviewPanel.active) {
        const previous = this.active;
        if (previous && previous !== session) void this.post(previous, { type: 'viewState', active: false });
        this.active = session; void this.post(session, { type: 'viewState', active: true });
        session.lastUsed = Date.now();
        this.trimSnapshots();
        this.resources.resume();
        if (session.renderedVersion) this.recordRead(session);
        if (!session.payload && session.ready) void this.refresh(session); else void this.checkSignature(session);
      }
      this.updateNativeContext();
    });
    panel.onDidDispose(() => this.closeSession(session));
    panel.webview.html = shell.html;
  }
  private closeSession(session: Session): void {
    session.disposed = true; session.controller?.abort();
    clearInterval(session.poll); clearTimeout(session.refreshTimer); clearTimeout(session.positionTimer);
    session.watcher?.close(); for (const watcher of session.resourceWatchers.values()) watcher.close();
    if (this.readers.get(session.filePath) === session) this.readers.delete(session.filePath);
    if (this.active === session) this.active = undefined;
    this.updateNativeContext();
    const close = async () => {
      await this.persistPosition(session);
      if (session.renderedVersion) { this.local.close(session.filePath, session.position); this.applySnapshot(this.local.snapshot()); }
    };
    const pending = close().catch(error => this.log.appendLine('关闭状态保存失败：' + String(error))).finally(() => this.closing.delete(pending));
    this.closing.add(pending);
  }
  private async onMessage(session: Session | undefined, token: string, value: unknown): Promise<void> {
    if (!isClientMessage(value) || (value as { token?: unknown }).token !== token || session?.disposed || this.disposed) return;
    const { pageId, pageStartedAt } = value as unknown as { pageId: unknown; pageStartedAt: unknown };
    if (typeof pageId !== 'string' || !/^[a-zA-Z0-9-]{8,96}$/.test(pageId) || typeof pageStartedAt !== 'number' || !Number.isFinite(pageStartedAt) || pageStartedAt <= 0) return;
    if (value.type === 'ready') {
      if (pageStartedAt < (session?.pageStartedAt ?? this.homePageStartedAt)) return;
      if (session) { session.pageId = pageId; session.pageStartedAt = pageStartedAt; }
      else { this.homePageId = pageId; this.homePageStartedAt = pageStartedAt; }
    } else if (pageId !== (session?.pageId ?? this.homePageId)) return;
    try {
      if (value.type === 'ready') {
        await this.post(session, { type: 'bootstrap', state: this.snapshot, sequence: session?.positionSequence ?? 0, active: session?.panel.active ?? true });
        await this.flushUi(session);
        if (session?.disposed || this.disposed) return;
        if (!session) return;
        if (session.ready && session.payload) {
          if (session.payload) { await this.post(session, { type: 'render', payload: { ...session.payload, position: session.pendingPosition ?? session.position } }); this.jump(session); }
          if (session.failure) await this.post(session, { type: 'error', ...session.failure, stale: Boolean(session.payload) });
          return;
        }
        session.ready = true; this.watchSession(session); await this.refresh(session); return;
      }
      if (value.type === 'open') { await this.choose(); return; }
      if (value.type === 'action') { await this.action(value.action); return; }
      if (value.type === 'preferences') {
        this.local.patch(value.patch); this.applySnapshot(this.local.snapshot());
        return;
      }
      if (value.type === 'openRecent' || value.type === 'removeRecent') {
        const entry = [...this.snapshot.recent, ...this.snapshot.closed].find(item => item.path === value.path && (value.recordId === undefined || item.recordId === value.recordId));
        if (!entry) throw new Error('阅读记录已失效。');
        if (value.type === 'removeRecent') {
          if (value.recordId !== undefined) this.local.removeClosed(value.recordId);
          else this.local.removeRecent(entry.path);
          this.applySnapshot(this.local.snapshot());
          return;
        }
        const opened = await this.openLocal(vscode.Uri.file(entry.path), undefined, value.recordId !== undefined ? entry.position : undefined);
        if (opened && value.recordId !== undefined) { this.local.removeClosed(value.recordId); this.applySnapshot(this.local.snapshot()); }
        return;
      }
      if (!session) return;
      if (value.type === 'cancel') {
        session.controller?.abort();
        if (session.payload?.version !== session.renderedVersion) { session.payload = session.previousPayload; session.previousPayload = undefined; }
        session.failure = { version: session.version, message: '已取消本次加载。' }; 
        await this.post(session, { type: 'error', ...session.failure, stale: Boolean(session.payload) }); return;
      }
      if (value.type === 'encoding') {
        session.encoding = value.encoding;
        await this.refresh(session); return;
      }
      if (value.type === 'refresh') { await this.refresh(session); return; }
      if (value.type === 'renderFailed' && session.payload?.version === value.version) {
        session.controller?.abort(); session.payload = session.previousPayload; session.previousPayload = undefined;
        session.failure = { version: value.version, message: value.message }; 
        await this.post(session, { type: 'error', ...session.failure, stale: Boolean(session.payload) }); return;
      }
      const payload = session.payload?.version === ('version' in value ? value.version : -1) ? session.payload : session.previousPayload;
      if (!payload || !('version' in value) || value.version !== payload.version) return;
      if (value.type === 'navigated') { if (value.requestId === session.lastNavigationRequest) { session.fragment = undefined; session.pendingPosition = undefined; } return; }
      if (value.type === 'position') {
        if (session.panel.active === false) return;
        session.position = { ...value.position, sequence: ++session.positionSequence };
        clearTimeout(session.positionTimer);
        session.positionTimer = setTimeout(() => { void this.persistPosition(session).catch(error => this.report(error)); }, 750);
      } else if (value.type === 'rendered') {
        if (payload !== session.payload) return;
        session.previousPayload = undefined; session.pendingPosition = undefined;
        session.renderedVersion = value.version;
        if (payload.encoding) {
          session.encoding = payload.encoding;
          if (this.local.encoding(session.filePath) !== payload.encoding) this.local.setEncoding(session.filePath, payload.encoding);
        }
        if (session.panel.active !== false) this.recordRead(session);
        this.trimSnapshots();
        
      } else if (value.type === 'copy') {
        const code = payload.codeBlocks[value.index];
        if (typeof code === 'string') { await vscode.env.clipboard.writeText(code); await this.post(session, { type: 'copied', version: payload.version }); }
      } else if (value.type === 'navigate') {
        if (value.id !== '' && !payload.headings.some(h => h.id === value.id)) return;
        await this.go(session, session.filePath, value.id);
      } else if (value.type === 'link') {
        const href = payload.links[value.index]; if (typeof href !== 'string') return;
        const reference = resolveReference(session.filePath, href);
        if (reference.kind === 'web') await vscode.env.openExternal(vscode.Uri.parse(reference.href));
        else await this.go(session, reference.path, reference.fragment);
      }
    } catch (error) { this.report(error); }
  }
  private async persistPosition(session: Session): Promise<void> {
    if (!session.position) return;
    this.local.savePosition(session.filePath, session.position); await this.local.flush();
  }
  private async go(source: Session, filePath: string, fragment?: string): Promise<void> {
    await this.persistPosition(source);
    const before = { path: source.filePath, position: source.position };
    const target = await this.openLocal(vscode.Uri.file(filePath), fragment);
    if (!target) return;
    this.history = this.history.slice(0, this.cursor + 1);
    if (this.cursor >= 0) this.history[this.cursor] = before;
    else this.history.push(before);
    this.history.push({ path: target.filePath, fragment, position: target.position });
    this.history = this.history.slice(-100); this.cursor = this.history.length - 1;
    await this.historyState();
  }
  private async historyState(): Promise<void> { this.updateNativeContext(); }
  async action(action: string): Promise<void> {
    if (action === 'home') { this.showHome(); return; }
    if (action === 'recent' || action === 'settings') { await this.ui(action); return; }
    if (action === 'clearRecent') {
      this.local.clearRecent(); this.applySnapshot(this.local.snapshot());
    } else if (action === 'restore') {
      const item = this.snapshot.closed[0]; if (!item) return;
      if (await this.openLocal(vscode.Uri.file(item.path), undefined, item.position)) {
        this.local.removeClosed(item.recordId!); this.applySnapshot(this.local.snapshot());
      }
    } else if (action === 'back' || action === 'forward') {
      if (this.active) { await this.persistPosition(this.active); if (this.cursor >= 0 && this.history[this.cursor]?.path === this.active.filePath) this.history[this.cursor].position = this.active.position; }
      const index = this.cursor + (action === 'back' ? -1 : 1), entry = this.history[index]; if (!entry) return;
      if (await this.openLocal(vscode.Uri.file(entry.path), entry.position ? undefined : entry.fragment, entry.position)) { this.cursor = index; await this.historyState(); }
    } else if (action === 'copyPath' && this.active) {
      await vscode.env.clipboard.writeText(this.active.filePath);
    } else if (action === 'revealFile' && this.active) {
      await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(this.active.filePath));
    }
  }
  private async post(session: Session | undefined, message: Record<string, unknown>): Promise<boolean> {
    if (this.disposed || session?.disposed) return false;
    const panel = session?.panel ?? this.home, token = session?.token ?? this.homeToken;
    if (!panel) return false;
    try { return await panel.webview.postMessage({ ...message, token, pageId: session?.pageId ?? this.homePageId }); }
    catch { return false; }
  }
  private jump(session: Session): void {
    if (!session.payload || session.fragment === undefined || !session.ready) return;
    void this.post(session, { type: 'jump', version: session.payload.version, id: session.fragment, requestId: session.lastNavigationRequest });
  }
  private async refresh(session: Session): Promise<void> {
    session.controller?.abort(); const controller = new AbortController(); session.controller = controller;
    const version = ++session.version; session.failure = undefined; session.loading = true;
    void this.post(session, { type: 'loading', version, path: session.filePath });
    let release!: () => void;
    const previous = this.renderQueue; this.renderQueue = new Promise<void>(resolve => { release = resolve; });
    let observedSignature: string | undefined;
    try {
      await previous;
      if (session.disposed || controller.signal.aborted) return;
      observedSignature = await this.signature(session.filePath, controller.signal);
      const document = await readMarkdownDetailed(session.filePath, controller.signal, session.encoding);
      if (session.disposed || controller.signal.aborted) return;
      session.large = document.large;
      void this.post(session, { type: 'loading', version, path: session.filePath, stage: 'parse', bytes: document.bytes, large: document.large });
      const output = await renderMarkdown(path.join(this.context.extensionPath, 'dist', 'render-worker.cjs'), document.text, controller.signal, document.large ? 30000 : 3000, document.large);
      if (session.disposed || controller.signal.aborted || version !== session.version) return;
      if (session.payload?.version === session.renderedVersion) session.previousPayload = session.payload;
      session.payload = { ...output, version, path: session.filePath, encoding: document.encoding, fingerprint: document.fingerprint,
        position: session.pendingPosition ?? session.position, imageData: {}, warnings: [], resourcesPending: output.images.length > 0,
        bytes: document.bytes, large: document.large };
      if (output.html) session.payload.fragments = undefined;
      session.failure = undefined;
      await this.post(session, { type: 'render', payload: session.payload }); this.jump(session);
      void this.loadResources(session, version, controller.signal).catch(error => {
        if (!controller.signal.aborted && !session.disposed) this.log.appendLine('资源读取失败：' + String(error));
      });
    } catch (error) {
      if (session.disposed || controller.signal.aborted || version !== session.version) return;
      const message = error instanceof Error ? error.message : '无法读取文档。';
      session.encoding = this.local.encoding(session.filePath) ?? session.previousPayload?.encoding;
      session.failure = { version, message }; 
      this.log.appendLine(message); await this.post(session, { type: 'error', version, message, stale: Boolean(session.payload) });
    } finally {
      release();
      if (version === session.version) {
        session.loading = false;
        if (!controller.signal.aborted && observedSignature !== undefined) session.signature = observedSignature;
      }
    }
  }
  private async loadResources(session: Session, version: number, signal: AbortSignal): Promise<void> {
    const payload = session.payload!; let bytes = 0, pixels = 0;
    const targets = new Set<string>();
    for (const image of payload.images) { try { targets.add(resolveImageReference(session.filePath, image.href)); } catch { } }
    for (const [folder, watcher] of session.resourceWatchers) if (![...targets].some(target => path.dirname(target) === folder)) { watcher.close(); session.resourceWatchers.delete(folder); }
    session.resourceSignatures = new Map([...targets].map(target => [target, session.resourceSignatures.get(target) ?? 'unknown']));
    for (const image of payload.images) {
      if (session.disposed || signal.aborted || session.payload !== payload) return;
      try {
        const resource = await this.resources.enqueue(signal,
          () => session.disposed ? 0 : this.active === session ? 2 : session.panel.visible !== false ? 1 : 0,
          async () => {
            const target = resolveImageReference(session.filePath, image.href);
            this.watchResource(session, target);
            session.resourceSignatures.set(target, await this.signature(target, signal));
            return loadLocalImage(session.filePath, image.href, signal);
          });
        if (session.disposed || signal.aborted || session.payload !== payload) return;
        if (bytes + resource.bytes > MAX_IMAGE_TOTAL_BYTES || pixels + resource.pixels > MAX_IMAGE_TOTAL_PIXELS) throw new Error('图片总量或总像素超过预算。');
        bytes += resource.bytes; pixels += resource.pixels;
        let data = resource.data;
        if (session.disposed || signal.aborted || session.payload !== payload) return;
        payload.imageData[String(image.id)] = data;
        await this.post(session, { type: 'resource', version, index: image.id, data });
      } catch (error) {
        if (signal.aborted || session.disposed) return;
        const message = '图片未加载：' + (error instanceof Error ? error.message : '资源失效。');
        payload.warnings.push(message); await this.post(session, { type: 'resource', version, index: image.id, error: message });
      }
    }
    payload.resourcesPending = false; payload.warnings = [...new Set(payload.warnings)];
    await this.post(session, { type: 'resourcesDone', version, warnings: payload.warnings });
  }
  private trimSnapshots(): void {
    const retained = [...this.readers.values()].filter(s => s.payload).sort((a,b) => b.lastUsed - a.lastUsed);
    const keep = new Set([this.active, ...retained.filter(s => s !== this.active && !s.payload?.large).slice(0, 1)]);
    for (const session of retained) if (!keep.has(session) && session.panel.active === false) {
      session.controller?.abort(); session.payload = undefined; session.previousPayload = undefined;
      session.pendingPosition = session.position ?? this.local.position(session.filePath);
      for (const watcher of session.resourceWatchers.values()) watcher.close();
      session.resourceWatchers.clear(); session.resourceSignatures.clear();
    }
  }
  private watchResource(session: Session, target: string): void {
    if (session.disposed) return;
    const folder = path.dirname(target); if (session.resourceWatchers.has(folder)) return;
    try {
      const watcher = watch(folder, (_event, filename) => {
        if (!filename || [...session.resourceSignatures.keys()].some(file => path.dirname(file) === folder && path.basename(file).toLowerCase() === filename.toString().toLowerCase())) this.scheduleRefresh(session);
      });
      watcher.on('error', () => { watcher.close(); session.resourceWatchers.delete(folder); }); session.resourceWatchers.set(folder, watcher);
    } catch { /* Exact-file polling and manual refresh remain available. */ }
  }
  private watchSession(session: Session): void {
    if (session.disposed || session.poll) return;
    if (!session.filePath.startsWith('\\\\')) {
      try {
        session.watcher = watch(path.dirname(session.filePath), (_event, filename) => { if (!filename || filename.toString() === path.basename(session.filePath)) this.scheduleRefresh(session); });
        session.watcher.on('error', () => session.watcher?.close());
      } catch { /* Exact-file polling backs up unreliable filesystem notifications. */ }
    }
    session.poll = setInterval(() => { void this.checkSignature(session).catch(() => undefined); }, 5000); session.poll.unref();
  }
  private async signature(file: string, signal?: AbortSignal): Promise<string> { try { return await fileSignature(file, signal); } catch { return 'missing'; } }
  private async checkSignature(session: Session): Promise<void> {
    if (session.disposed || session.loading || session.checking || (!session.payload && session.panel.visible === false)) return;
    session.checking = true;
    try {
      const signature = await this.signature(session.filePath);
      if (session.signature !== undefined && signature !== session.signature) { this.scheduleRefresh(session); return; }
      const resources = [...session.resourceSignatures];
      const local = resources.filter(([file]) => !file.startsWith('\\\\'));
      const remote = resources.filter(([file]) => file.startsWith('\\\\'));
      const sample = remote.length ? Array.from({ length: Math.min(4, remote.length) }, () => remote[session.resourceCursor++ % remote.length]) : [];
      for (const [file, previous] of [...local, ...sample]) {
        if (session.disposed || session.loading) return;
        if (previous === 'unknown') continue;
        if (await this.signature(file) !== previous) { this.scheduleRefresh(session); return; }
      }
    } finally { session.checking = false; }
  }
  private scheduleRefresh(session: Session): void {
    if (session.disposed || (!session.payload && session.panel.visible === false)) return;
    clearTimeout(session.refreshTimer);
    session.refreshTimer = setTimeout(() => { void this.refresh(session); }, 250);
  }
  showHome(): void {
    if (this.disposed) return;
    if (this.home) { this.home.reveal(); return; }
    const panel = vscode.window.createWebviewPanel('vscmdr.home', 'VscMdr 起始页', vscode.ViewColumn.One,
      { enableScripts: true, enableCommandUris: false, retainContextWhenHidden: false, localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'webview')] });
    this.home = panel; this.active = undefined; this.trimSnapshots(); this.updateNativeContext();
    panel.onDidChangeViewState?.(event => {
      if (event.webviewPanel.visible === false) this.homePageId = undefined;
      if (event.webviewPanel.active) { this.active = undefined; this.trimSnapshots(); }
      this.updateNativeContext();
    });
    const shell = createShell(panel.webview, this.context.extensionUri, true); this.homeToken = shell.token;
    panel.webview.onDidReceiveMessage(value => { void this.onMessage(undefined, shell.token, value); });
    panel.onDidDispose(() => { if (this.home === panel) { this.home = undefined; this.homePageId = undefined; } this.updateNativeContext(); });
    panel.webview.html = shell.html;
  }
  diagnostics(): Array<{ path: string; contentVersion: number; renderedVersion: number; headings: number; images: number; loadedResources: number; codeBlocks: number }> {
    return [...this.readers.values()].map(session => ({ path: session.filePath, contentVersion: session.payload?.version ?? 0, renderedVersion: session.renderedVersion ?? 0,
      headings: session.payload?.headings.length ?? 0, images: session.payload?.images.length ?? 0, loadedResources: Object.keys(session.payload?.imageData ?? {}).length,
      codeBlocks: session.payload?.codeBlocks.length ?? 0 }));
  }
  async shutdown(): Promise<void> {
    for (const session of this.readers.values()) { try { await this.persistPosition(session); } catch { } }
    await Promise.allSettled(this.closing);
    await this.local.flush();
  }
  dispose(): void {
    for (const session of this.readers.values()) session.panel.dispose();
    this.home?.dispose(); this.disposed = true; void this.shutdown().catch(() => undefined); this.log.dispose();
  }
}

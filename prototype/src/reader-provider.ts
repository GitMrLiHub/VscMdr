import * as vscode from 'vscode';
import path from 'node:path';
import { watch, type FSWatcher } from 'node:fs';
import { canonicalMarkdown, loadLocalImage, resolveReference, resolveImageReference, fileSignature } from './files';
import { MAX_IMAGE_TOTAL_BYTES, MAX_IMAGE_TOTAL_PIXELS } from './limits';
import { isClientMessage, type ReaderPayload, type ReaderViewPayload, type NavigationTarget, type ModalKind, type HostMessage } from './protocol';
import { type ReadingPosition, type StateSnapshot, type TextEncoding } from './models';
import { createShell } from './shell';
import { MarkdownRenderer } from './worker-client';
import { ReadingState } from './reading-state';
import { ResourceQueue } from './resource-queue';
import { ClipboardQueue, type CopyRequest } from './clipboard';

interface ReaderDocument extends vscode.CustomDocument { canonicalPath: string }
interface Session {
  panel: vscode.WebviewPanel; filePath: string; token: string; version: number;
  ready: boolean; disposed: boolean; lastNavigationRequest: number; fragment?: string;
  pageId?: string; pageStartedAt?: number;
  acknowledgedPageId?: string; uiRevision?: number; intentSequence?: number;
  uiContext?: { textInput: boolean; composing: boolean; modal: ModalKind };
  payload?: ReaderPayload; previousPayload?: ReaderPayload; controller?: AbortController; failure?: { version: number; message: string };
  renderedVersion?: number; lastUsed: number; position?: ReadingPosition; positionSequence: number;
  pendingPosition?: ReadingPosition; pendingUi?: string; encoding?: TextEncoding; large?: boolean;
  watcher?: FSWatcher; poll?: ReturnType<typeof setInterval>; refreshTimer?: ReturnType<typeof setTimeout>;
  positionTimer?: ReturnType<typeof setTimeout>; signature?: string; loading: boolean;
  resourceWatchers: Map<string, FSWatcher>; resourceSignatures: Map<string, string>; checking?: boolean; resourceCursor: number;
  dirty?: boolean; snapshotBytes?: number; delivered?: string; resourcesVersion?: number;
  stream?: { payload: ReaderPayload; pageId: string; offset: number };
}
interface NavigationIntent {
  requestId: number; origin: Session; originPageId: string; originVersion: number; originPosition?: ReadingPosition;
  targetSession?: Session; targetPageId?: string; targetVersion?: number; target?: NavigationTarget;
  fragment?: string; position?: ReadingPosition; replayCursor?: number; timer: ReturnType<typeof setTimeout>;
  revealed?: boolean;
  expectedPath: string;
  initialDelivered?: boolean;
  locationSent?: boolean;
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
  private pendingNavigation?: NavigationIntent;
  private headingPicker?: vscode.QuickPick<vscode.QuickPickItem & { anchorIndex: number }>;
  private pickerDispose?: () => void;
  private readonly clipboard = new ClipboardQueue(request => this.copyText(request), text => vscode.env.clipboard.writeText(text), result => {
    const session = this.copySession(result);
    if (session) void this.postToPage(session, result.pageId, { type: 'copyResult', version: result.version, kind: result.kind, index: result.index, requestId: result.requestId, status: result.status });
  });
  private readonly closing = new Set<Promise<unknown>>();
  private readonly log = vscode.window.createOutputChannel('VscMdR');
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
    const payload = this.active && this.getCommittedPayload(this.active);
    const values = { 'vscmdr.documentActive': document, 'vscmdr.contentReady': Boolean(document && payload),
      'vscmdr.hasHeadings': Boolean(document && payload?.headings.length), 'vscmdr.pageModal': Boolean(document && this.active?.uiContext?.modal && this.active.uiContext.modal !== 'none'),
      'vscmdr.readerTextInput': Boolean(document && this.active?.uiContext?.textInput), 'vscmdr.readerComposing': Boolean(document && this.active?.uiContext?.composing),
      'vscmdr.headingPickerOpen': Boolean(this.headingPicker), 'vscmdr.canBack': document && this.cursor > 0,
      'vscmdr.canForward': document && this.cursor + 1 < this.history.length, 'vscmdr.canRestore': this.snapshot.closed.length > 0 };
    for (const [key, value] of Object.entries(values)) if (this.nativeContext.get(key) !== value) {
      this.nativeContext.set(key, value);
      void Promise.resolve(vscode.commands.executeCommand('setContext', key, value)).catch(() => undefined);
    }
  }
  private getCommittedPayload(session: Session): ReaderPayload | undefined {
    if (!session.pageId || session.acknowledgedPageId !== session.pageId || session.disposed) return;
    return [session.payload, session.previousPayload].find(p => p?.version === session.renderedVersion);
  }
  private copySession(request: CopyRequest): Session | undefined {
    const session = this.readers.get(request.file);
    return session && session.token === request.token && session.pageId === request.pageId && this.getCommittedPayload(session)?.version === request.version ? session : undefined;
  }
  private copyText(request: CopyRequest): string | undefined {
    const session = this.copySession(request), payload = session && this.getCommittedPayload(session);
    return request.kind === 'code' ? payload?.codeBlocks[request.index] : payload?.tables[request.index]?.text;
  }
  private postToPage(session: Session, pageId: string, message: HostMessage | Record<string, unknown>): Promise<boolean> {
    if (session.pageId !== pageId) return Promise.resolve(false);
    return this.post(session, message as Record<string, unknown>);
  }
  async refreshActive(): Promise<void> { if (this.active) await this.refresh(this.active); }
  async readingCommand(action: 'fontIncrease' | 'fontDecrease' | 'fontReset' | 'pickHeading' | 'headingPrevious' | 'headingNext'): Promise<void> {
    const session = this.active, payload = session && this.getCommittedPayload(session);
    if (!this.dedicated || !session || !payload || !session.pageId || this.disposed || session.uiContext?.modal && session.uiContext.modal !== 'none') return;
    if (action.startsWith('font')) {
      const current = this.local.snapshot().preferences.fontSizePx;
      const next = action === 'fontReset' ? 16 : Math.max(12, Math.min(32, current + (action === 'fontIncrease' ? 1 : -1)));
      if (next !== current) { this.local.patch({ fontSizePx: next }); this.applySnapshot(this.local.snapshot()); }
      return;
    }
    if (!payload.headings.length) { void vscode.window.showInformationMessage('当前文档没有标题。'); return; }
    if (action !== 'pickHeading') {
      await this.postToPage(session, session.pageId, { type: 'uiCommand', action, version: payload.version, requestId: ++this.commandSequence }); return;
    }
    this.pickerDispose?.();
    const pageId = session.pageId, version = payload.version;
    const picker = vscode.window.createQuickPick<vscode.QuickPickItem & { anchorIndex: number }>();
    this.headingPicker = picker;
    picker.title = '快速跳转标题'; picker.placeholder = '输入标题文字，Enter 跳转，Esc 取消'; picker.matchOnDescription = true;
    picker.items = payload.headings.map(h => ({ label: Array.from(h.text.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\$\(/g, '\\$(')).slice(0, 256).join('') || '未命名标题',
      description: 'H' + h.level + ' · 第 ' + (h.line + 1) + ' 行', anchorIndex: payload.anchors.find(a => a.kind === 'heading' && a.id === h.id)!.index }));
    const selected = payload.headings.findIndex(h => h.id === session.position?.headingId);
    picker.activeItems = [picker.items[Math.max(0, selected)]];
    const subscriptions: vscode.Disposable[] = [];
    let done = false;
    const close = () => {
      if (done) return; done = true; for (const item of subscriptions) item.dispose(); picker.dispose();
      if (this.headingPicker === picker) { this.headingPicker = undefined; this.pickerDispose = undefined; this.updateNativeContext(); }
    };
    this.pickerDispose = close;
    subscriptions.push(picker.onDidHide(close), picker.onDidAccept(() => {
      const target = picker.selectedItems[0] ?? picker.activeItems[0];
      const valid = this.active === session && session.pageId === pageId && this.getCommittedPayload(session)?.version === version;
      close();
      if (valid && target) void this.postToPage(session, pageId, { type: 'uiCommand', action: 'headingSelected', version, requestId: ++this.commandSequence, anchorIndex: target.anchorIndex });
    }));
    this.updateNativeContext(); picker.show();
  }
  private commandSequence = 0;
  private dedicated = false;
  setDedicated(value: boolean): void { this.dedicated = value; }

  private readonly renderer: MarkdownRenderer;
  private rendererShutdown?: Promise<void>;
  private displayReady!: () => void;
  readonly firstDisplay = new Promise<void>(resolve => { this.displayReady = resolve; });
  private readonly resources = new ResourceQueue();
  constructor(private readonly context: vscode.ExtensionContext, private readonly local: ReadingState) {
    this.renderer = new MarkdownRenderer(path.join(context.extensionPath, 'dist', 'render-worker.cjs'));
    this.snapshot = local.snapshot();
    this.updateNativeContext();
  }
  showHomeIfEmpty(): void { if (!this.disposed && !this.readers.size && !this.opening.size && !this.home) this.showHome(); }
  private report(error: unknown): void {
    const message = error instanceof Error ? error.message : '无法打开文档。';
    this.log.appendLine(message); void vscode.window.showErrorMessage('VscMdR：' + message);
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
  private async openLocal(uri: vscode.Uri, fragment?: string, position?: ReadingPosition, intent?: NavigationIntent): Promise<Session | undefined> {
    if (!intent) this.cancelNavigation();
    const requestId = intent?.requestId ?? ++this.requestSequence;
    const knownPath = path.resolve(uri.fsPath);
    const filePath = this.readers.has(knownPath) ? knownPath : await canonicalMarkdown(uri.fsPath);
    if (this.disposed || intent && this.pendingNavigation !== intent) return;
    if (intent) intent.expectedPath = filePath;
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
    if (!session || session.disposed || requestId !== this.requestSequence || intent && this.pendingNavigation !== intent) return;
    if (intent) { intent.targetSession = session; intent.targetPageId = session.pageId; intent.revealed = true; session.lastNavigationRequest = requestId; }
    else if (position) { session.pendingPosition = position; session.lastNavigationRequest = requestId; if (this.getCommittedPayload(session)) void this.post(session, { type: 'restorePosition', version: session.renderedVersion, position, requestId }); }
    session.panel.reveal(undefined, false); this.active = session;
    this.updateNativeContext();
    if (session.failure && session.ready) void this.refresh(session);
    if (intent) this.locateIntent(intent); else this.navigate(session, fragment, requestId);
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
    if (this.pendingNavigation?.expectedPath === session.filePath) this.pendingNavigation.targetSession = session;
    this.updateNativeContext();
    panel.webview.onDidReceiveMessage(value => { void this.onMessage(session, shell.token, value); });
    panel.onDidChangeViewState?.(event => {
      void this.post(session, { type: 'viewState', active: event.webviewPanel.active });
      if (event.webviewPanel.visible === false) {
        session.acknowledgedPageId = undefined; session.uiContext = undefined; this.clipboard.forget(session.token);
        session.pageId = undefined; session.ready = false; session.stream = undefined;
        if (session.loading) { session.dirty = true; session.controller?.abort(); }
      }
      if (event.webviewPanel.active) {
        this.pickerDispose?.();
        if (this.pendingNavigation && this.pendingNavigation.expectedPath !== session.filePath) this.cancelNavigation();
        const previous = this.active;
        if (previous && previous !== session) void this.post(previous, { type: 'viewState', active: false });
        this.active = session; void this.post(session, { type: 'viewState', active: true });
        session.lastUsed = Date.now();
        this.trimSnapshots();
        this.resources.resume();
        this.renderer.resume();
        if (session.renderedVersion) this.recordRead(session);
        if ((!session.payload || session.dirty) && !session.loading) void this.refresh(session); else void this.checkSignature(session);
      }
      this.updateNativeContext();
    });
    panel.onDidDispose(() => this.closeSession(session));
    panel.webview.html = shell.html;
    this.watchSession(session);
    void this.refresh(session);
  }
  private closeSession(session: Session): void {
    if (this.pendingNavigation?.origin === session || this.pendingNavigation?.targetSession === session) this.cancelNavigation();
    this.pickerDispose?.(); this.clipboard.forget(session.token);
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
      if (session) {
        if (session.pageId !== pageId) { session.acknowledgedPageId = undefined; session.uiRevision = 0; session.intentSequence = 0; session.uiContext = undefined; this.clipboard.forget(session.token); this.pickerDispose?.(); }
        session.pageId = pageId; session.pageStartedAt = pageStartedAt; this.updateNativeContext();
      }
      else { this.homePageId = pageId; this.homePageStartedAt = pageStartedAt; }
    } else if (pageId !== (session?.pageId ?? this.homePageId)) return;
    try {
      if (value.type === 'ready') {
        await this.post(session, { type: 'bootstrap', state: this.snapshot, sequence: session?.positionSequence ?? 0, active: session?.panel.active ?? true });
        await this.flushUi(session);
        if (session?.disposed || this.disposed) return;
        if (pageId !== (session?.pageId ?? this.homePageId)) return;
        if (!session) { this.displayReady(); return; }
        session.ready = true;
        if (session.dirty && !session.loading) { await this.refresh(session); return; }
        if (session.payload) await this.deliver(session);
        if (session.failure) await this.post(session, { type: 'error', ...session.failure, stale: Boolean(session.payload) });
        else if (session.loading && session.payload?.version !== session.version)
          await this.post(session, { type: 'loading', version: session.version, path: session.filePath });
        else if (!session.payload) await this.refresh(session);
        return;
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
        session.dirty = false; session.stream = undefined; session.controller?.abort();
        if (session.payload?.version !== session.renderedVersion) { session.payload = session.previousPayload; session.previousPayload = undefined; }
        session.failure = { version: session.version, message: '已取消本次加载。' }; 
        await this.post(session, { type: 'error', ...session.failure, stale: Boolean(session.payload) }); return;
      }
      if (value.type === 'encoding') {
        session.encoding = value.encoding;
        await this.refresh(session); return;
      }
      if (value.type === 'refresh') { await this.refresh(session); return; }
      if (value.type === 'uiContext') {
        if (value.revision <= (session.uiRevision ?? 0)) return;
        if (value.version !== 0 && value.version !== this.getCommittedPayload(session)?.version) return;
        session.uiRevision = value.revision;
        session.uiContext = value.version === 0 ? undefined : { textInput: value.textInput, composing: value.composing, modal: value.modal };
        this.updateNativeContext(); return;
      }
      if (value.type === 'renderFailed' && session.payload?.version === value.version) {
        session.controller?.abort(); session.payload = session.previousPayload; session.previousPayload = undefined;
        session.failure = { version: value.version, message: value.message }; 
        await this.post(session, { type: 'error', ...session.failure, stale: Boolean(session.payload) }); return;
      }
      const payload = session.payload?.version === ('version' in value ? value.version : -1) ? session.payload : session.previousPayload;
      if (!payload || !('version' in value) || value.version !== payload.version) return;
      if (value.type === 'renderChunkRequest') { await this.sendChunk(session, payload, value.offset); return; }
      if (value.type === 'firstPaint') { this.displayReady(); return; }
      if (value.type === 'navigated') { this.completeNavigation(session, value.version, value.requestId, value.result, value.position); return; }
      if (value.type !== 'rendered' && this.getCommittedPayload(session) !== payload) return;
      if (value.type === 'position') {
        if (session.panel.active === false) return;
        session.position = { ...value.position, sequence: ++session.positionSequence };
        clearTimeout(session.positionTimer);
        session.positionTimer = setTimeout(() => { void this.persistPosition(session).catch(error => this.report(error)); }, 750);
      } else if (value.type === 'rendered') {
        if (payload !== session.payload) return;
        if (session.delivered !== pageId + ':' + payload.version || session.stream && session.stream.offset !== payload.fragments?.length) return;
        const duplicate = session.acknowledgedPageId === pageId && session.renderedVersion === value.version;
        this.displayReady(); session.stream = undefined;
        session.previousPayload = undefined;
        session.renderedVersion = value.version;
        session.acknowledgedPageId = pageId;
        await this.postToPage(session, pageId, { type: 'commitAccepted', version: value.version });
        this.updateNativeContext();
        if (duplicate) return;
        this.pickerDispose?.();
        if (!this.pendingNavigation) { session.fragment = undefined; session.pendingPosition = undefined; }
        else if (this.pendingNavigation.targetSession === session) this.locateIntent(this.pendingNavigation);
        if (payload.encoding) {
          session.encoding = payload.encoding;
          if (this.local.encoding(session.filePath) !== payload.encoding) this.local.setEncoding(session.filePath, payload.encoding);
        }
        if (session.panel.active !== false) this.recordRead(session);
        this.trimSnapshots();
        
      } else if (value.type === 'copy' || value.type === 'copyTable') {
        this.clipboard.enqueue({ file: session.filePath, token: session.token, pageId, version: value.version, kind: value.type === 'copy' ? 'code' : 'table', index: value.index, requestId: value.requestId });
      } else if (value.type === 'navigate') {
        if (value.intentId <= (session.intentSequence ?? 0) || value.target.kind === 'anchor' && !payload.anchors[value.target.anchorIndex]) return;
        session.intentSequence = value.intentId;
        await this.go(session, session.filePath, undefined, value.sourcePosition, value.target);
      } else if (value.type === 'link') {
        if (value.intentId <= (session.intentSequence ?? 0)) return; session.intentSequence = value.intentId;
        const href = payload.links[value.index]; if (typeof href !== 'string') return;
        const reference = resolveReference(session.filePath, href);
        if (reference.kind === 'web') await vscode.env.openExternal(vscode.Uri.parse(reference.href));
        else await this.go(session, reference.path, reference.fragment ?? '', value.sourcePosition);
      }
    } catch (error) { this.report(error); }
  }
  private async persistPosition(session: Session): Promise<void> {
    if (!session.position) return;
    this.local.savePosition(session.filePath, session.position); await this.local.flush();
  }
  private cancelNavigation(): void {
    const intent = this.pendingNavigation; if (!intent) return;
    this.pendingNavigation = undefined; clearTimeout(intent.timer); ++this.requestSequence;
    if (intent.targetSession?.lastNavigationRequest === intent.requestId) { intent.targetSession.fragment = undefined; intent.targetSession.pendingPosition = undefined; }
  }
  private async go(source: Session, filePath: string, fragment?: string, position?: ReadingPosition, target?: NavigationTarget, replayCursor?: number, restore?: ReadingPosition): Promise<void> {
    const committed = this.getCommittedPayload(source); if (!committed || !source.pageId) return;
    const previous = this.pendingNavigation;
    const origin = previous?.origin === source ? previous.origin : source;
    const originPosition = previous?.origin === source ? previous.originPosition : position ?? source.position;
    this.cancelNavigation();
    if (position) { source.position = { ...position, sequence: ++source.positionSequence }; this.local.savePosition(source.filePath, source.position); }
    const intent: NavigationIntent = { requestId: ++this.requestSequence, origin, originPageId: origin.pageId!, originVersion: this.getCommittedPayload(origin)?.version ?? committed.version,
      originPosition, target, fragment, replayCursor, position: restore, expectedPath: path.resolve(filePath),
      timer: setTimeout(() => { if (this.pendingNavigation === intent) this.cancelNavigation(); }, 60_000) };
    this.pendingNavigation = intent;
    try { await this.openLocal(vscode.Uri.file(filePath), undefined, undefined, intent); }
    catch (error) { if (this.pendingNavigation === intent) this.cancelNavigation(); throw error; }
  }
  private intentTarget(intent: NavigationIntent, payload: ReaderPayload): NavigationTarget | undefined {
    if (intent.target) return intent.target;
    if (intent.position) return;
    if (!intent.fragment) return { kind: 'start' };
    const anchor = payload.anchors.find(a => a.id === intent.fragment);
    return anchor && { kind: 'anchor', anchorIndex: anchor.index };
  }
  private locateIntent(intent: NavigationIntent): void {
    const session = intent.targetSession;
    if (!session || this.pendingNavigation !== intent || intent.initialDelivered || intent.locationSent) return;
    const payload = this.getCommittedPayload(session) ?? (session.ready && session.payload && session.delivered === session.pageId + ':' + session.payload.version ? session.payload : undefined);
    if (!payload || !session.pageId) return;
    intent.targetPageId = session.pageId; intent.targetVersion = payload.version;
    const target = this.intentTarget(intent, payload);
    if (intent.position) { intent.locationSent = true; void this.postToPage(session, session.pageId, { type: 'restorePosition', version: payload.version, requestId: intent.requestId, position: intent.position }); }
    else if (target) { intent.locationSent = true; void this.postToPage(session, session.pageId, { type: 'jump', version: payload.version, requestId: intent.requestId, target }); }
    else {
      if (!this.getCommittedPayload(session)) return;
      void vscode.window.showInformationMessage('目标章节未找到，文档仍可继续阅读。');
      this.completeNavigation(session, payload.version, intent.requestId, 'missing', session.position);
    }
  }
  private completeNavigation(session: Session, version: number, requestId: number, result: 'ok' | 'missing' | 'canceled', position?: ReadingPosition): void {
    const intent = this.pendingNavigation;
    if (!intent || intent.requestId !== requestId || intent.targetSession !== session || intent.targetVersion !== version || intent.targetPageId !== session.pageId || !this.getCommittedPayload(session)) return;
    const crossDocument = intent.origin !== session;
    this.pendingNavigation = undefined; clearTimeout(intent.timer); session.fragment = undefined; session.pendingPosition = undefined;
    if (result !== 'ok' && !crossDocument) return;
    if (position) session.position = { ...position, sequence: ++session.positionSequence };
    if (intent.replayCursor !== undefined) this.cursor = intent.replayCursor;
    else {
      const before = { path: intent.origin.filePath, position: intent.originPosition };
      const after = { path: session.filePath, position: session.position };
      if (!crossDocument && intent.originPosition && position && intent.originPosition.blockId === position.blockId && Math.abs(intent.originPosition.progressRatio - position.progressRatio) < .0001) return;
      this.history = this.history.slice(0, this.cursor + 1);
      if (this.cursor >= 0) this.history[this.cursor] = before; else this.history.push(before);
      this.history.push(after); this.history = this.history.slice(-100); this.cursor = this.history.length - 1;
    }
    this.updateNativeContext();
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
      if (this.active) await this.go(this.active, entry.path, entry.position ? undefined : entry.fragment, this.active.position, undefined, index, entry.position);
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
    if (session && message.type === 'error') message = { ...message, path: session.filePath };
    try { return await panel.webview.postMessage({ ...message, token, pageId: session?.pageId ?? this.homePageId }); }
    catch { return false; }
  }
  private jump(session: Session): void {
    if (!session.payload || session.fragment === undefined || !session.ready) return;
    const anchor = session.payload.anchors.find(a => a.id === session.fragment);
    if (session.acknowledgedPageId === session.pageId && (anchor || !session.fragment)) {
      void this.post(session, { type: 'jump', version: session.payload.version, target: anchor ? { kind: 'anchor', anchorIndex: anchor.index } : { kind: 'start' }, requestId: session.lastNavigationRequest });
      session.fragment = undefined;
    }
  }
  private toViewPayload(session: Session, payload: ReaderPayload): ReaderViewPayload {
    const value: ReaderViewPayload = { ...payload, tables: payload.tables.map(({ text: _text, ...table }) => table), links: [], codeBlocks: [],
      position: session.pendingPosition ?? session.position ?? payload.position };
    const intent = this.pendingNavigation;
    if (intent?.targetSession === session || intent?.expectedPath === session.filePath) {
      intent.targetSession = session; intent.targetPageId = session.pageId; intent.targetVersion = payload.version;
      intent.initialDelivered = true;
      const target = this.intentTarget(intent, payload);
      value.initialNavigation = { requestId: intent.requestId, target, position: intent.position, missing: !target && !intent.position };
    } else if (session.fragment !== undefined) {
      const anchor = payload.anchors.find(a => a.id === session.fragment);
      value.initialNavigation = { requestId: session.lastNavigationRequest, target: anchor ? { kind: 'anchor', anchorIndex: anchor.index } : { kind: 'start' }, missing: Boolean(session.fragment && !anchor) };
    }
    return value;
  }
  private async deliver(session: Session): Promise<void> {
    const payload = session.payload, pageId = session.pageId;
    if (!payload || !session.ready || !pageId || session.disposed) return;
    const key = pageId + ':' + payload.version;
    if (session.delivered === key) return;
    session.delivered = key;
    // A refresh can be staged while the previous committed body is still on
    // screen. Keep that page's actions valid until its replacement commits.
    if (!this.getCommittedPayload(session)) { session.acknowledgedPageId = undefined; session.uiContext = undefined; }
    this.updateNativeContext();
    const fragments = !payload.html ? payload.fragments : undefined;
    const view = this.toViewPayload(session, payload);
    if (fragments?.length) {
      session.stream = { payload, pageId, offset: 0 };
      await this.postToPage(session, pageId, { type: 'render', payload: { ...view, html: '', fragments: undefined, stream: { fragments: fragments.length } } });
    } else await this.postToPage(session, pageId, { type: 'render', payload: view });
    if (session.payload !== payload || session.pageId !== pageId) return;
    this.jump(session);
    if (session.resourcesVersion !== payload.version && session.controller && !session.controller.signal.aborted) {
      session.resourcesVersion = payload.version;
      void this.loadResources(session, payload.version, session.controller.signal).catch(error => {
        if (!session.disposed) this.log.appendLine('资源读取失败：' + String(error));
      });
    }
  }
  private async sendChunk(session: Session, payload: ReaderPayload, offset: number): Promise<void> {
    const stream = session.stream, fragments = payload.fragments;
    if (!stream || stream.payload !== payload || stream.pageId !== session.pageId || stream.offset !== offset || !fragments) return;
    const chunk: string[] = []; let characters = 0;
    const characterLimit = offset === 0 ? 64 * 1024 : 512 * 1024;
    while (stream.offset < fragments.length && chunk.length < (offset === 0 ? 32 : 512)) {
      const fragment = fragments[stream.offset];
      if (chunk.length && characters + fragment.length > characterLimit) break;
      chunk.push(fragment); characters += fragment.length; stream.offset++;
    }
    await this.post(session, { type: 'renderChunk', version: payload.version, offset, fragments: chunk,
      nextOffset: stream.offset, done: stream.offset === fragments.length });
  }
  private async refresh(session: Session): Promise<void> {
    if (session.disposed || this.disposed) return;
    if (!this.isVisible(session)) { session.dirty = true; return; }
    this.pickerDispose?.();
    if (this.pendingNavigation?.targetSession === session && this.pendingNavigation.targetVersion !== undefined) this.cancelNavigation();
    session.controller?.abort(); const controller = new AbortController(); session.controller = controller;
    const version = ++session.version; session.failure = undefined; session.loading = true; session.dirty = false;
    session.stream = undefined;
    if (session.ready) void this.post(session, { type: 'loading', version, path: session.filePath });
    let observedSignature: string | undefined;
    try {
      observedSignature = await this.signature(session.filePath, controller.signal);
      const output = await this.renderer.renderFile(session.filePath, session.encoding, {
        signal: controller.signal,
        priority: () => session.disposed ? 0 : this.active === session ? 3 : session.panel.visible !== false ? 1 : 0,
        onStage: stage => {
          if (controller.signal.aborted || session.disposed || version !== session.version) return;
          session.large = stage.large;
          if (session.ready) void this.post(session, { type: 'loading', version, path: session.filePath, stage: 'parse', ...stage });
        }
      });
      if (session.disposed || controller.signal.aborted || version !== session.version) return;
      if (session.payload?.version === session.renderedVersion) session.previousPayload = session.payload;
      session.payload = { ...output, version, path: session.filePath,
        position: session.pendingPosition ?? session.position, imageData: {}, warnings: [], resourcesPending: output.images.length > 0 };
      if (output.html || !output.fragments?.length) session.payload.fragments = undefined;
      session.large = output.large; session.failure = undefined;
      session.snapshotBytes = this.snapshotSize(session.payload);
      await this.deliver(session);
    } catch (error) {
      if (session.disposed || controller.signal.aborted || version !== session.version) return;
      const message = error instanceof Error ? error.message : '无法读取文档。';
      session.encoding = this.local.encoding(session.filePath) ?? session.previousPayload?.encoding;
      session.failure = { version, message };
      this.log.appendLine(message);
      if (session.ready) await this.post(session, { type: 'error', version, message, stale: Boolean(session.payload) });
    } finally {
      if (version === session.version) {
        session.loading = false;
        if (!controller.signal.aborted && observedSignature !== undefined) session.signature = observedSignature;
        if (session.dirty && !session.disposed && session.panel.visible !== false) void this.refresh(session);
      }
    }
  }
  private isVisible(session: Session): boolean { return session.panel.visible !== false; }
  private snapshotSize(payload: ReaderPayload): number {
    const strings = [payload.html, ...(payload.fragments ?? []), ...payload.codeBlocks, ...payload.links, ...payload.tables.map(t => t.text ?? ''), ...payload.anchors.map(a => a.id + a.domId),
      ...payload.headings.map(h => h.id + h.text), ...(payload.blocks ?? []).map(b => b.id + b.text)];
    return strings.reduce((bytes, text) => bytes + text.length * 2, 0) + (payload.blocks?.length ?? 0) * 96;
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
        session.snapshotBytes = (session.snapshotBytes ?? 0) + data.length * 2;
        await this.post(session, { type: 'resource', version, index: image.id, data });
      } catch (error) {
        if (signal.aborted || session.disposed) return;
        const message = '图片未加载：' + (error instanceof Error ? error.message : '资源失效。');
        payload.warnings.push(message); await this.post(session, { type: 'resource', version, index: image.id, error: message });
      }
    }
    payload.resourcesPending = false; payload.warnings = [...new Set(payload.warnings)];
    await this.post(session, { type: 'resourcesDone', version, warnings: payload.warnings });
    this.trimSnapshots();
  }
  private trimSnapshots(): void {
    const retained = [...this.readers.values()].filter(s => s.payload).sort((a,b) => b.lastUsed - a.lastUsed);
    const keep = new Set<Session | undefined>([this.active]); let bytes = 0, count = 0;
    for (const session of retained) if (session !== this.active && !session.payload?.large && count < 3
      && bytes + (session.snapshotBytes ?? 0) <= 8 * 1024 * 1024) {
      keep.add(session); count++; bytes += session.snapshotBytes ?? 0;
    }
    for (const session of retained) if (!keep.has(session) && session.panel.active === false) {
      session.controller?.abort(); session.payload = undefined; session.previousPayload = undefined; session.stream = undefined; session.dirty = true;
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
    if (session.disposed) return;
    if (session.panel.visible === false) { session.dirty = true; return; }
    clearTimeout(session.refreshTimer);
    session.refreshTimer = setTimeout(() => { void this.refresh(session); }, 250);
  }
  showHome(): void {
    if (this.disposed) return;
    this.cancelNavigation(); this.pickerDispose?.();
    if (this.home) { this.home.reveal(); return; }
    const panel = vscode.window.createWebviewPanel('vscmdr.home', 'VscMdR 起始页', vscode.ViewColumn.One,
      { enableScripts: true, enableCommandUris: false, retainContextWhenHidden: false, localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'webview')] });
    this.home = panel; this.active = undefined; this.trimSnapshots(); this.updateNativeContext();
    panel.onDidChangeViewState?.(event => {
      if (event.webviewPanel.visible === false) this.homePageId = undefined;
      if (event.webviewPanel.active) { this.cancelNavigation(); this.pickerDispose?.(); this.active = undefined; this.trimSnapshots(); }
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
  renderingDiagnostics(): ReturnType<MarkdownRenderer['diagnostics']> { return this.renderer.diagnostics(); }
  get isDisposed(): boolean { return this.disposed; }
  async shutdown(): Promise<void> {
    await this.rendererShutdown;
    for (const session of this.readers.values()) { try { await this.persistPosition(session); } catch { } }
    await Promise.allSettled(this.closing);
    await this.local.flush();
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true; this.cancelNavigation(); this.pickerDispose?.(); this.clipboard.dispose();
    for (const session of this.readers.values()) session.panel.dispose();
    this.home?.dispose();
    this.rendererShutdown = this.renderer.dispose(); void this.shutdown().catch(() => undefined); this.log.dispose();
  }
}

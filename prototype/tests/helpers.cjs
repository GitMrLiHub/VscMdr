const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const Module = require('node:module');
const { pathToFileURL } = require('node:url');

const projectRoot = path.resolve(__dirname, '..');
const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

async function until(predicate, description = 'condition', timeout = 5000) {
  const deadline = Date.now() + timeout;
  while (!predicate()) {
    if (Date.now() >= deadline) assert.fail('Timed out waiting for ' + description);
    await sleep(10);
  }
}

function emitter() {
  const listeners = new Set();
  return {
    event(listener) { listeners.add(listener); return { dispose: () => listeners.delete(listener) }; },
    fire(value) { for (const listener of [...listeners]) listener(value); }
  };
}

async function createHost(t, options = {}) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'vscmdr-host-test-'));
  const commands = new Map();
  const panels = [];
  const errors = [];
  const warnings = [];
  const log = [];
  const copied = [];
  const external = [];
  const updates = [];
  let provider;
  let openCalls = 0;
  const envNames = ['VSCMDR_P0', 'VSCMDR_P0_FILE', 'VSCMDR_P0_SESSION'];
  const oldEnv = Object.fromEntries(envNames.map(name => [name, process.env[name]]));
  for (const name of envNames) delete process.env[name];
  if (options.prototype) {
    process.env.VSCMDR_P0 = '1';
    process.env.VSCMDR_P0_SESSION = folder;
  }

  class Uri {
    constructor(fsPath, scheme = 'file', href) { this.fsPath = fsPath; this.scheme = scheme; this.href = href; }
    static file(filePath) { return new Uri(path.resolve(filePath)); }
    static joinPath(uri, ...parts) { return new Uri(path.join(uri.fsPath, ...parts), uri.scheme); }
    static parse(href) { return new Uri('', new URL(href).protocol.slice(0, -1), href); }
    toString() { return this.href ?? pathToFileURL(this.fsPath).href; }
  }

  function panel(viewType, title) {
    const received = emitter();
    const disposed = emitter();
    const changed = emitter();
    const item = {
      viewType, title, visible: true, disposed: false, reveals: 0,
      webview: {
        options: {}, html: '', cspSource: 'https://vscode-resource.test', posted: [],
        asWebviewUri: uri => uri,
        onDidReceiveMessage: received.event,
        async postMessage(message) {
          if (item.disposed) return false;
          this.posted.push(structuredClone(message));
          return true;
        }
      },
      onDidDispose: disposed.event,
      onDidChangeViewState: changed.event,
      reveal() { this.reveals++; this.visible = true; changed.fire({ webviewPanel: this }); },
      receive(message) { received.fire({ token: this.token, ...message }); },
      dispose() { if (!this.disposed) { this.disposed = true; disposed.fire(); } },
      get token() { return /data-token="([a-f0-9]+)"/.exec(this.webview.html)?.[1]; }
    };
    panels.push(item);
    return item;
  }

  const values = new Map();
  const context = {
    subscriptions: [], extensionPath: projectRoot, extensionUri: Uri.file(projectRoot),
    globalStorageUri: Uri.file(options.ordinaryStorage ? path.join(folder, 'ordinary', 'globalStorage') : path.join(folder, 'user-data', 'User', 'globalStorage', 'local-vscmdr.vscmdr-prototype')),
    globalState: { get: key => values.get(key), async update(key, value) { values.set(key, value); } }
  };
  const mock = {
    Uri, ViewColumn: { One: 1 }, ConfigurationTarget: { Global: 1 },
    workspace: {
      workspaceFolders: undefined,
      getConfiguration() { return {
        inspect: () => ({ defaultValue: options.autoUpdateDefault ?? false }),
        async update(...args) {
          updates.push(args);
          if (options.rejectConfig) throw new Error('configuration is managed by policy');
        }
      }; }
    },
    env: {
      clipboard: { async writeText(text) { copied.push(text); } },
      async openExternal(uri) { external.push(uri.toString()); return true; }
    },
    commands: {
      registerCommand(name, fn) { commands.set(name, fn); return { dispose: () => commands.delete(name) }; },
      async executeCommand(name, uri, viewType) {
        assert.equal(name, 'vscode.openWith');
        assert.equal(viewType, 'vscmdr.reader');
        openCalls++;
        await options.beforeOpen?.();
        const document = await provider.openCustomDocument(uri, {}, { isCancellationRequested: false });
        await provider.resolveCustomEditor(document, panel(viewType, path.basename(uri.fsPath)), { isCancellationRequested: false });
      }
    },
    window: {
      createOutputChannel() { return { appendLine: text => log.push(text), dispose() {} }; },
      showErrorMessage: async text => { errors.push(text); },
      showWarningMessage: async text => { warnings.push(text); },
      showOpenDialog: async () => options.selection?.map(Uri.file),
      registerCustomEditorProvider(viewType, value) {
        assert.equal(viewType, 'vscmdr.reader'); provider = value;
        return { dispose() {} };
      },
      createWebviewPanel: (viewType, title) => panel(viewType, title)
    }
  };
  const file = path.join(projectRoot, 'dist', 'extension.cjs');
  const extension = new Module(file, module);
  extension.filename = file;
  extension.paths = Module._nodeModulePaths(projectRoot);
  const localRequire = Module.createRequire(file);
  extension.require = name => name === 'vscode' ? mock : localRequire(name);
  extension._compile(await fs.readFile(file, 'utf8'), file);
  t.after(async () => {
    for (const subscription of [...context.subscriptions].reverse()) subscription.dispose();
    for (const name of envNames) {
      if (oldEnv[name] === undefined) delete process.env[name];
      else process.env[name] = oldEnv[name];
    }
    const relative = path.relative(os.tmpdir(), folder);
    assert(relative && !relative.startsWith('..') && !path.isAbsolute(relative));
    assert(path.basename(folder).startsWith('vscmdr-host-test-'));
    await fs.rm(folder, { recursive: true, force: true });
  });
  await extension.exports.activate(context);
  return {
    folder, context, commands, panels, errors, warnings, log, copied, external, updates, Uri,
    get provider() { return provider; }, get openCalls() { return openCalls; },
    async file(name = 'sample.md', markdown = '# Chapter\n\n[Go](#chapter)\n\n~~~js\nconst value = 1;\n~~~\n') {
      const target = path.join(folder, name);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, markdown);
      return target;
    },
    async open(filePath, fragment) {
      await provider.open(Uri.file(filePath), fragment);
      return panels.find(item => item.viewType === 'vscmdr.reader' && !item.disposed && item.title === path.basename(filePath));
    }
  };
}

async function ready(panel) {
  panel.receive({ type: 'ready' });
  await until(() => panel.webview.posted.some(message => message.type === 'render' || message.type === 'error'), 'reader render');
  const result = panel.webview.posted.findLast(message => message.type === 'render');
  assert(result, JSON.stringify(panel.webview.posted));
  return result.payload;
}

module.exports = { createHost, ready, until, sleep, projectRoot };

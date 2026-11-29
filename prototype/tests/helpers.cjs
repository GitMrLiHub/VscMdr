const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const Module = require('node:module');
const { pathToFileURL } = require('node:url');
const { randomUUID } = require('node:crypto');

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
  const contexts = new Map();
  const dialogs = [];
  const panels = [];
  const revealed = [];
  const errors = [];
  const warnings = [];
  const log = [];
  const copied = [];
  const external = [];
  const updates = [];
  const launches = [];
  const information = [];
  let provider;
  let openCalls = 0;
  const envNames = ['VSCMDR_TEST_MODE', 'VSCMDR_TEST_ROOT', 'VSCMDR_PROFILE_ROOT', 'VSCMDR_LAUNCHER_PATH'];
  const oldEnv = Object.fromEntries(envNames.map(name => [name, process.env[name]]));
  for (const name of envNames) delete process.env[name];
  if (options.prototype) {
    process.env.VSCMDR_TEST_MODE = '1';
    process.env.VSCMDR_TEST_ROOT = folder;
    if (!options.missingLauncher) {
      const launcher = path.join(folder, '安装 目录', 'VscMdR.exe');
      await fs.mkdir(path.dirname(launcher), {recursive:true}); await fs.writeFile(launcher, 'test launcher');
      process.env.VSCMDR_LAUNCHER_PATH = launcher;
    }
  }

  class Uri {
    constructor(fsPath, scheme = 'file', href) { this.fsPath = fsPath; this.scheme = scheme; this.href = href; }
    static file(filePath) { return new Uri(path.resolve(filePath)); }
    static joinPath(uri, ...parts) { return new Uri(path.join(uri.fsPath, ...parts), uri.scheme); }
    static parse(href) { return new Uri('', new URL(href).protocol.slice(0, -1), href); }
    toString() { return this.href ?? pathToFileURL(this.fsPath).href; }
  }

  function panel(viewType, title, active = true) {
    const received = emitter();
    const disposed = emitter();
    const changed = emitter();
    const item = {
      viewType, title, visible: true, active, disposed: false, reveals: 0, pageId: randomUUID(), pageStartedAt: Date.now(),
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
      reveal() { revealed.push(this.title); this.reveals++; this.visible = true; this.active = true; changed.fire({ webviewPanel: this }); },
      changeState(state) { Object.assign(this, state); changed.fire({ webviewPanel: this }); },
      receive(message) { received.fire({ token: this.token, pageId: this.pageId, pageStartedAt: this.pageStartedAt, ...message }); },
      dispose() { if (!this.disposed) { this.disposed = true; disposed.fire(); } },
      get token() { return /data-token="([a-f0-9]+)"/.exec(this.webview.html)?.[1]; }
    };
    panels.push(item);
    return item;
  }

  const values = new Map([['profileDefaultsVersion','0.3.3'], ...Object.entries(options.initialState ?? {})]);
  const configuration = new Map(Object.entries(options.initialConfig ?? {}));
  const context = {
    subscriptions: [], extensionPath: projectRoot, extensionUri: Uri.file(projectRoot),
    globalStorageUri: Uri.file(options.ordinaryStorage ? path.join(folder, 'ordinary', 'globalStorage') : path.join(folder, 'user-data', 'User', 'globalStorage', 'local-vscmdr.vscmdr-prototype')),
    globalState: { get: key => values.get(key), async update(key, value) { values.set(key, value); } }
  };
  const mock = {
    Uri, ViewColumn: { One: 1 }, ConfigurationTarget: { Global: 1 },
    workspace: {
      workspaceFolders: undefined,
      getConfiguration(section) { return {
        inspect: key => ({ defaultValue: options.autoUpdateDefault ?? false, globalValue: configuration.get(section ? section + '.' + key : key) }),
        async update(...args) {
          updates.push(args);
          if (options.rejectConfig) throw new Error('configuration is managed by policy');
          await options.beforeConfig?.(...args);
          configuration.set(section ? section + '.' + args[0] : args[0], args[1]);
        }
      }; }
    },
    env: {
      clipboard: { async writeText(text) { copied.push(text); } },
      async openExternal(uri) { external.push(uri.toString()); return true; }
    },
    commands: {
      registerCommand(name, fn) { commands.set(name, fn); return { dispose: () => commands.delete(name) }; },
      async executeCommand(name, uri, viewType, openOptions) {
        if (name === 'setContext') { contexts.set(uri, viewType); return; }
        if (name !== 'vscode.openWith') return;
        assert.equal(viewType, 'vscmdr.reader');
        openCalls++;
        await options.beforeOpen?.(uri);
        const document = await provider.openCustomDocument(uri, {}, { isCancellationRequested: false });
        await provider.resolveCustomEditor(document, panel(viewType, path.basename(uri.fsPath), !openOptions?.preserveFocus), { isCancellationRequested: false });
      }
    },
    window: {
      createOutputChannel() { return { appendLine: text => log.push(text), dispose() {} }; },
      showErrorMessage: async text => { errors.push(text); },
      showWarningMessage: async text => { warnings.push(text); },
      showInformationMessage: async text => { information.push(text); },
      showOpenDialog: async settings => { dialogs.push(settings); return options.selection?.map(Uri.file); },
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
  extension.require = name => name === 'vscode' ? mock : name === 'node:child_process' ? {execFile(file, args, settings, callback) {
    launches.push({file,args,settings});
    queueMicrotask(() => callback(options.rejectLauncher ? new Error('launcher failed') : null, '', options.rejectLauncher ?? ''));
  }} : name === 'node:fs' && options.disableWatch
    ? { ...localRequire(name), watch() { throw new Error('watch unavailable'); } } : localRequire(name);
  extension._compile(await fs.readFile(file, 'utf8'), file);
  t.after(async () => {
    for (const subscription of [...context.subscriptions].reverse()) subscription.dispose();
    await extension.exports.deactivate?.();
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
    folder, context, commands, contexts, dialogs, panels, revealed, errors, warnings, information, launches, log, copied, external, updates, Uri,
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
  await until(() => panel.webview.posted.some(message => message.pageId === panel.pageId && (message.type === 'render' || message.type === 'error')), 'reader render');
  const result = panel.webview.posted.findLast(message => message.pageId === panel.pageId && message.type === 'render');
  assert(result, JSON.stringify(panel.webview.posted));
  return result.payload;
}

async function commit(panel) {
  const value = await ready(panel);
  panel.receive({ type: 'rendered', version: value.version });
  await until(() => panel.webview.posted.some(message => message.type === 'commitAccepted' && message.pageId === panel.pageId && message.version === value.version), 'page commit');
  return value;
}

module.exports = { createHost, ready, commit, until, sleep, projectRoot };

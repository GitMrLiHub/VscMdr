import * as vscode from 'vscode';
import path from 'node:path';
import { writeFile, readFile, unlink } from 'node:fs/promises';
import { ReaderProvider } from './reader-provider';
import { ReadingState } from './reading-state';
import profileDefaults from '../profile-defaults.json';
import { LanguagePackUpdater } from './language-updates';
import { registerDefaultApplication } from './system-integration';

async function updateSetting(key: string, value: unknown): Promise<void> {
  const config = vscode.workspace.getConfiguration();
  if (JSON.stringify(config.inspect(key)?.globalValue) !== JSON.stringify(value))
    await config.update(key, value, vscode.ConfigurationTarget.Global);
}

async function migrateDefaults(context: vscode.ExtensionContext): Promise<void> {
  try {
    if (context.globalState.get<string>('profileDefaultsVersion') !== '0.3.3') {
      for (const [key, value] of Object.entries(profileDefaults)) {
        if (key === 'extensions.autoUpdate') continue;
        if (key === 'window.title') {
          const title = vscode.workspace.getConfiguration().inspect<string>(key)?.globalValue;
          if (title !== undefined && title !== '${activeEditorShort}${separator}VscMdr' && title !== value) continue;
        }
        await updateSetting(key, value);
      }
      await context.globalState.update('profileDefaultsVersion', '0.3.3');
    }
    if (context.globalState.get<string>('readingUiDefaultsVersion') !== '0.4.0') {
      for (const key of ['workbench.iconTheme', 'workbench.editor.showIcons', 'security.workspace.trust.startupPrompt',
        'security.workspace.trust.banner', 'security.workspace.trust.untrustedFiles'] as const) {
        await updateSetting(key, profileDefaults[key]);
      }
      await context.globalState.update('readingUiDefaultsVersion', '0.4.0');
    }
    const config = vscode.workspace.getConfiguration('extensions'), original = config.inspect<unknown>('autoUpdate')?.defaultValue;
    const value = typeof original === 'string' ? 'off' : false;
    if (config.inspect('autoUpdate')?.globalValue !== value) await config.update('autoUpdate', value, vscode.ConfigurationTarget.Global);
  } catch (error) { void vscode.window.showWarningMessage('VscMdR：无法设置专用环境的扩展更新策略：' + String(error)); }
}

let provider: ReaderProvider | undefined;
let activeMarker: string | undefined;
export async function activate(context: vscode.ExtensionContext): Promise<{ readers: () => ReturnType<ReaderProvider['diagnostics']> }> {
  let reported = false;
  const local = new ReadingState(context.globalState, error => {
    if (!reported) { reported = true; void vscode.window.showWarningMessage('VscMdR：' + error.message); }
  });
  await local.load();
  const reader = new ReaderProvider(context, local); provider = reader;
  context.subscriptions.push(reader, vscode.window.registerCustomEditorProvider('vscmdr.reader', reader,
    { supportsMultipleEditorsPerDocument: false, webviewOptions: { retainContextWhenHidden: false } }),
    vscode.commands.registerCommand('vscmdr.open', () => reader.choose()),
    vscode.commands.registerCommand('vscmdr.home', () => reader.showHome()));
  for (const [command, action] of Object.entries({ recent: 'recent', settings: 'settings', back: 'back', forward: 'forward', restoreClosed: 'restore' }))
    context.subscriptions.push(vscode.commands.registerCommand('vscmdr.' + command, () => reader.action(action)));
  context.subscriptions.push(vscode.commands.registerCommand('vscmdr.find', () => reader.ui('find')),
    vscode.commands.registerCommand('vscmdr.refresh', () => reader.refreshActive()));
  for (const action of ['toggleOutline', 'encoding', 'findNext', 'findPrevious'])
    context.subscriptions.push(vscode.commands.registerCommand('vscmdr.' + action, () => reader.ui(action)));
  for (const action of ['copyPath', 'revealFile'])
    context.subscriptions.push(vscode.commands.registerCommand('vscmdr.' + action, () => reader.action(action)));
  for (const action of ['fontIncrease', 'fontDecrease', 'fontReset', 'pickHeading', 'headingPrevious', 'headingNext'] as const)
    context.subscriptions.push(vscode.commands.registerCommand('vscmdr.' + action, () => reader.readingCommand(action)));
  const productRoot = process.env.VSCMDR_PROFILE_ROOT ?? (process.env.VSCMDR_TEST_MODE === '1' && process.env.VSCMDR_TEST_ROOT
    ? process.env.VSCMDR_TEST_ROOT : path.join(process.env.LOCALAPPDATA ?? '', 'VscMdr', 'slim'));
  const root = path.join(productRoot, 'user-data', 'User', 'globalStorage');
  const relative = path.relative(root, context.globalStorageUri.fsPath);
  const specialized = path.isAbsolute(productRoot) && Boolean(relative) && !relative.startsWith('..') && !path.isAbsolute(relative);
  reader.setDedicated(specialized);
  context.subscriptions.push(vscode.commands.registerCommand('vscmdr.registerDefault', async () => {
    try {
      if (!specialized) throw new Error('请从 VscMdR.exe 启动专用阅读窗口后登记默认打开方式。');
      await registerDefaultApplication(process.env.VSCMDR_LAUNCHER_PATH, productRoot);
      void vscode.window.showInformationMessage('已注册 VscMdR。请在打开的 Windows“默认应用”中，将 .md、.markdown、.mkd 的默认程序选择为 VscMdR。');
    } catch (error) { void vscode.window.showErrorMessage('VscMdR：' + (error instanceof Error ? error.message : String(error))); }
  }));
  if (specialized) {
    activeMarker = path.join(productRoot, 'active.pid');
    await writeFile(activeMarker, String(process.pid) + ' ' + String(Math.floor(Date.now() - process.uptime() * 1000)), 'utf8').catch(() => undefined);
    // Update only the title previously managed by the product; preserve custom titles.
    try {
      const title = vscode.workspace.getConfiguration().inspect<string>('window.title')?.globalValue;
      if (title === '${activeEditorShort}${separator}VscMdr') await updateSetting('window.title', profileDefaults['window.title']);
    } catch (error) { void vscode.window.showWarningMessage('VscMdR：无法更新窗口标题：' + String(error)); }
    // Routing and source protection must be ready before resolving custom editors.
    if (context.globalState.get<string>('profileDefaultsVersion') !== '0.3.3') {
      try {
        for (const key of ['workbench.editorAssociations', 'files.readonlyInclude'] as const) await updateSetting(key, profileDefaults[key]);
      } catch (error) { void vscode.window.showWarningMessage('VscMdR：无法更新专用阅读关联：' + String(error)); }
    }
    let stopped = false, started = false;
    const configure = () => {
      if (stopped || started || reader.isDisposed) return;
      started = true; clearTimeout(configurationTimer);
      void migrateDefaults(context);
    };
    const configurationTimer = setTimeout(configure, 1500);
    context.subscriptions.push({ dispose() { stopped = true; clearTimeout(configurationTimer); } });
    void reader.firstDisplay.then(configure);
    const languageUpdates = new LanguagePackUpdater({
      now: Date.now,
      nextCheck: () => context.globalState.get<number>('languagePack.nextCheck'),
      saveNextCheck: value => context.globalState.update('languagePack.nextCheck', value),
      install: async extensionId => {
        await vscode.commands.executeCommand('workbench.extensions.installExtension', extensionId,
          { donotSync: true, installPreReleaseVersion: false });
        console.info('VscMdR：中文语言包自动更新检查完成。');
      },
      report: error => console.warn('VscMdR：中文语言包更新检查失败，将在后续检查时重试：' + String(error))
    });
    context.subscriptions.push(languageUpdates);
    if (process.env.VSCMDR_TEST_MODE !== '1') languageUpdates.start();
    void Promise.resolve(vscode.commands.executeCommand('setContext', 'vscmdr.session', true)).catch(() => undefined);
    void Promise.resolve(vscode.commands.executeCommand('workbench.action.closeSidebar')).catch(() => undefined);
    void Promise.resolve(vscode.commands.executeCommand('workbench.action.closePanel')).catch(() => undefined);
    // An existing profile may predate our editor association. Repair already
    // opened, clean Markdown tabs after applying the product defaults.
    const sourceTabs = vscode.window.tabGroups?.all.flatMap(group => group.tabs).filter(tab => !tab.isDirty
      && tab.input instanceof vscode.TabInputText && tab.input.uri.scheme === 'file'
      && ['.md', '.markdown', '.mkd'].includes(path.extname(tab.input.uri.fsPath).toLowerCase())) ?? [];
    // Run after activation has returned, avoiding a recursive activation wait.
    const repairTimer = setTimeout(() => { if (!stopped) void (async () => {
        for (const tab of sourceTabs) {
          if (stopped) break;
          const uri = (tab.input as vscode.TabInputText).uri;
          try {
            await reader.open(uri);
            if (!tab.isDirty && tab.input instanceof vscode.TabInputText && vscode.window.tabGroups.all.some(group => group.tabs.includes(tab)))
              await vscode.window.tabGroups.close(tab, true);
          } catch (error) { void vscode.window.showErrorMessage('VscMdR：无法切换到只读阅读：' + String(error)); }
        }
    })(); }, 0);
    context.subscriptions.push({ dispose() { clearTimeout(repairTimer); } });
    const reconcile = () => {
      if (vscode.workspace.workspaceFolders?.length) return;
      const tabs = vscode.window.tabGroups?.all.flatMap(group => group.tabs) ?? [];
      if (!tabs.length) reader.showHomeIfEmpty();
    };
    if (vscode.window.tabGroups?.onDidChangeTabs) context.subscriptions.push(vscode.window.tabGroups.onDidChangeTabs(() => queueMicrotask(reconcile)));
    reconcile();
    if (vscode.workspace.workspaceFolders?.length) void vscode.window.showWarningMessage('当前窗口已打开文件夹。请关闭该工作区后重新从 VscMdR 打开 Markdown。');
  }
  else if (process.env.VSCMDR_PROFILE_ROOT) void vscode.window.showErrorMessage('VscMdR：实际配置目录与指定的数据目录不一致，请关闭此窗口后检查所选 VS Code 版本与启动参数。');
  return { readers: () => reader.diagnostics() };
}
export async function deactivate(): Promise<void> {
  provider?.dispose();
  await provider?.shutdown();
  provider = undefined;
  if (activeMarker && (await readFile(activeMarker, 'utf8').catch(() => '')).split(' ')[0] === String(process.pid)) await unlink(activeMarker).catch(() => undefined);
}

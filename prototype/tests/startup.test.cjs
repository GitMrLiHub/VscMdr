const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const path = require('node:path');
const fs = require('node:fs/promises');
const os = require('node:os');
const run = promisify(execFile);
const script = path.resolve(__dirname, '../scripts/start.ps1');
const windows = process.platform === 'win32';
let folder;
let executable;
let localAppData;
const sessions = [];

before(async () => {
  if (!windows) return;
  folder = await fs.mkdtemp(path.join(os.tmpdir(), 'vscmdr-launch-test-'));
  executable = path.join(folder, 'Code fixture with spaces', 'Code.exe');
  await fs.mkdir(path.dirname(executable));
  const compile = `
$source = @'
using System;
using System.IO;
using System.Collections.Generic;
[assembly: System.Reflection.AssemblyProduct("Visual Studio Code")]
[assembly: System.Reflection.AssemblyInformationalVersion("1.90.0")]
public static class VscMdrCodeFixture {
  public static void Main(string[] args) {
    var lines = new List<string>(args);
    foreach (var name in new[] { "VSCMDR_P0", "VSCMDR_P0_FILE", "VSCMDR_P0_SESSION", "VSCODE_PORTABLE", "VSCODE_CODE_CACHE_PATH", "VSCODE_NLS_CONFIG", "ELECTRON_RUN_AS_NODE" }) {
      lines.Add(name + "=" + Environment.GetEnvironmentVariable(name));
    }
    File.WriteAllLines(Environment.GetEnvironmentVariable("VSCMDR_LAUNCH_CAPTURE"), lines);
  }
}
'@
Add-Type -TypeDefinition $source -OutputAssembly $env:VSCMDR_FIXTURE_EXE -OutputType ConsoleApplication
[Console]::Write([Environment]::GetFolderPath('LocalApplicationData'))
`;
  const result = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', compile], {
    env: { ...process.env, VSCMDR_FIXTURE_EXE: executable }
  });
  localAppData = result.stdout.trim();
});

after(async () => {
  if (!folder) return;
  for (const session of sessions) {
    const expectedRoot = path.join(localAppData, 'VscMdr', 'prototype');
    const relative = path.relative(expectedRoot, session);
    assert(/^session-[a-f0-9]{32}$/.test(relative) && !path.isAbsolute(relative));
    await fs.rm(session, { recursive: true, force: true });
  }
  const relative = path.relative(os.tmpdir(), folder);
  assert(relative && !relative.startsWith('..') && !path.isAbsolute(relative));
  assert(path.basename(folder).startsWith('vscmdr-launch-test-'));
  await fs.rm(folder, { recursive: true, force: true });
});

test('PowerShell launcher passes a real parser check', { skip: !windows }, async () => {
  const check = "$tokens=$null; $errors=$null; [void][System.Management.Automation.Language.Parser]::ParseFile($env:VSCMDR_SCRIPT_CHECK,[ref]$tokens,[ref]$errors); if ($errors.Count) { $errors | ForEach-Object { [Console]::Error.WriteLine($_.Message) }; exit 1 }";
  await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', check], {
    env: { ...process.env, VSCMDR_SCRIPT_CHECK: script }
  });
});

test('launcher rejects an unrelated executable before starting a product session', { skip: !windows }, async () => {
  await assert.rejects(
    run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-CodePath', process.execPath]),
    error => /not a Microsoft VS Code installation/.test(error.stderr)
  );
});

test('launcher preserves spaced executable arguments, Unicode file paths and session isolation', { skip: !windows }, async () => {
  const source = path.join(folder, '文档 空格.MD');
  const capture = path.join(folder, 'captured.txt');
  await fs.writeFile(source, '# Source');
  const result = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script,
    '-CodePath', executable, '-FilePath', source], {
    env: { ...process.env, VSCMDR_LAUNCH_CAPTURE: capture, VSCODE_PORTABLE: 'inherited-portable',
      VSCODE_CODE_CACHE_PATH: 'inherited-cache', VSCODE_NLS_CONFIG: 'inherited-language-config', ELECTRON_RUN_AS_NODE: '1' }
  });
  const session = /Prototype session: ([^\r\n]+)/.exec(result.stdout)?.[1];
  assert(session, result.stdout);
  sessions.push(session);
  // The fixture is a console executable: execFile waits for it, unlike an actual GUI launch.
  const lines = (await fs.readFile(capture, 'utf8')).trimEnd().split(/\r?\n/);
  assert.equal(lines[0], '--new-window');
  assert.equal(lines[lines.indexOf('--user-data-dir') + 1], path.join(session, 'user-data'));
  assert.equal(lines[lines.indexOf('--extensions-dir') + 1], path.join(localAppData, 'VscMdr', 'prototype', 'extensions'));
  assert(lines.includes('--extensionDevelopmentPath=' + path.resolve(__dirname, '..')));
  assert(lines.includes('VSCMDR_P0_FILE=' + source));
  assert(lines.includes('VSCMDR_P0_SESSION=' + session));
  assert(lines.includes('VSCODE_PORTABLE='));
  assert(lines.includes('VSCODE_CODE_CACHE_PATH='));
  assert(lines.includes('VSCODE_NLS_CONFIG='));
  assert(lines.includes('ELECTRON_RUN_AS_NODE='));
  const settings = JSON.parse(await fs.readFile(path.join(session, 'user-data/User/settings.json'), 'utf8'));
  assert.equal(settings['files.hotExit'], 'off');
  assert.equal(settings['window.restoreWindows'], 'none');
  assert.equal(settings['workbench.editor.enablePreview'], false);
  assert.equal(settings['telemetry.telemetryLevel'], 'off');
  assert.equal(settings['workbench.editorAssociations']['*.[mM][dD]'], 'vscmdr.reader');
  assert.equal(await fs.readFile(source, 'utf8'), '# Source');
});

test('launcher refuses portable data that would override isolation', { skip: !windows }, async () => {
  const data = path.join(path.dirname(executable), 'data');
  await fs.mkdir(data);
  try {
    await assert.rejects(run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script,
      '-CodePath', executable]), error => /Portable VS Code data overrides/.test(error.stderr));
  } finally { await fs.rmdir(data); }
});

test('launcher refuses a directory supplied as a Markdown file', { skip: !windows }, async () => {
  const directory = path.join(folder, 'folder.md');
  await fs.mkdir(directory);
  await assert.rejects(run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script,
    '-CodePath', executable, '-FilePath', directory]), error => /must point to an existing/.test(error.stderr));
});

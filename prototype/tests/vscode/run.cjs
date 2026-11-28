const vscode = require('vscode');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');

exports.run = async function run() {
  const source = process.env.VSCMDR_P0_FILE;
  const reportPath = process.env.VSCMDR_INTEGRATION_REPORT;
  if (!source || !reportPath) throw new Error('Integration test requires explicit source and report paths.');
  const results = [];
  const report = { vscode: vscode.version, node: process.versions.node, results };
  const wait = async (predicate, label) => {
    const deadline = Date.now() + 20_000;
    while (!predicate()) {
      if (Date.now() >= deadline) throw new Error('Timed out waiting for ' + label);
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  };
  const hash = bytes => createHash('sha256').update(bytes).digest('hex');
  try {
    const extension = vscode.extensions.getExtension('local-vscmdr.vscmdr-prototype');
    assert(extension, 'Prototype extension must be available');
    const api = await extension.activate();
    assert.equal(typeof api?.readers, 'function');
    const canonical = await fs.realpath(source);
    const before = hash(await fs.readFile(canonical));
    await wait(() => api.readers().some(reader => reader.path === canonical && reader.renderedVersion === 1), 'real Webview render acknowledgement');
    const reader = api.readers().find(item => item.path === canonical);
    assert(reader.headings >= 1);
    assert(reader.codeBlocks >= 1);
    assert.equal(reader.images, 1);
    assert.equal(reader.loadedResources, 1);
    results.push({ name: 'real custom editor, CSP script, Markdown DOM and local image resource', passed: true, reader });
    const readerTabs = () => vscode.window.tabGroups.all.flatMap(group => group.tabs)
      .filter(tab => tab.input instanceof vscode.TabInputCustom && tab.input.viewType === 'vscmdr.reader');
    assert.equal(readerTabs().length, 1);
    assert(!vscode.window.tabGroups.all.flatMap(group => group.tabs)
      .some(tab => tab.input instanceof vscode.TabInputText && tab.input.uri.fsPath === canonical));
    results.push({ name: 'Markdown uses a readonly custom editor without a source tab', passed: true });
    await vscode.commands.executeCommand('vscmdr.open', vscode.Uri.file(canonical));
    assert.equal(readerTabs().length, 1);
    assert.equal(api.readers()[0].contentVersion, 1);
    results.push({ name: 'reopening the same URI reuses the existing tab', passed: true });
    const second = path.join(path.dirname(reportPath), 'same-name', path.basename(canonical));
    await fs.mkdir(path.dirname(second), { recursive: true });
    await fs.writeFile(second, '# Another document\n\nA distinct path.\n');
    await vscode.commands.executeCommand('vscmdr.open', vscode.Uri.file(second));
    await wait(() => api.readers().length === 2 && api.readers().every(item => item.renderedVersion === 1), 'second document render');
    assert.equal(readerTabs().length, 2);
    assert.notEqual(api.readers()[0].path, api.readers()[1].path);
    results.push({ name: 'same filenames at different paths render as different documents', passed: true });
    assert.equal(hash(await fs.readFile(canonical)), before);
    results.push({ name: 'real source bytes are unchanged', passed: true });
    await vscode.window.tabGroups.close(readerTabs());
    await wait(() => api.readers().length === 0, 'reader disposal');
    results.push({ name: 'closing reader tabs releases every session', passed: true });
  } catch (error) {
    report.error = error instanceof Error ? error.stack : String(error);
    throw error;
  } finally {
    await fs.writeFile(reportPath, JSON.stringify(report, null, 2));
  }
};

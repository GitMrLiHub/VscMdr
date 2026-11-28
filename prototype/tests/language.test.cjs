const { test } = require('node:test');
const assert = require('node:assert/strict');
const { LanguagePackUpdater, LANGUAGE_PACK_ID } = require('../dist/core.cjs');
const HOUR = 60 * 60 * 1000;
function host(overrides = {}) {
  const state = { now: 100 * HOUR, next: undefined, installs: [], errors: [] };
  const value = {
    now: () => state.now, nextCheck: () => state.next,
    async saveNextCheck(next) { state.next = next; },
    async install(id) { state.installs.push(id); },
    report: error => state.errors.push(error), ...overrides
  };
  return { state, value, updater: new LanguagePackUpdater(value) };
}
test('automatic updates target only the Chinese language pack and wait 24 hours after success', async () => {
  const { state, updater } = host();
  assert.equal(await updater.check(), 'checked');
  assert.deepEqual(state.installs, ['ms-ceintl.vscode-language-pack-zh-hans']);
  assert.equal(state.next, state.now + 24 * HOUR);
  state.now += 23 * HOUR; assert.equal(await updater.check(), 'skipped');
  state.now += HOUR; assert.equal(await updater.check(), 'checked');
  assert.equal(state.installs.length, 2);
});
test('offline failures preserve reading operation and retry after an hour', async () => {
  const { state, updater } = host({ install: async () => { throw new Error('offline'); } });
  assert.equal(await updater.check(), 'failed'); assert.equal(state.next, state.now + HOUR);
  assert.equal(state.errors.length, 1); assert.equal(await updater.check(), 'skipped');
  state.now += HOUR; assert.equal(await updater.check(), 'failed'); assert.equal(state.errors.length, 2);
});
test('persisted update times survive a new updater instance', async () => {
  const { state, value, updater } = host(); await updater.check();
  const restored = new LanguagePackUpdater(value); assert.equal(await restored.check(), 'skipped');
  assert.equal(state.installs.length, 1);
});
test('overlapping checks share the in-progress update instead of installing twice', async () => {
  let release; const pending = new Promise(resolve => { release = resolve; });
  const { updater } = host({ install: () => pending });
  const first = updater.check(); assert.equal(await updater.check(), 'skipped');
  release(); assert.equal(await first, 'checked');
});
test('clock changes and invalid persisted dates cannot disable updates indefinitely', async () => {
  for (const next of [NaN, Infinity, 500 * HOUR]) {
    const { state, updater } = host(); state.next = next;
    assert.equal(await updater.check(), 'checked');
  }
});
test('disposing the updater prevents later network requests', async () => {
  const { state, updater } = host(); updater.start(); updater.dispose();
  assert.equal(await updater.check(), 'skipped'); assert.equal(state.installs.length, 0);
});
test('startup waits thirty seconds before beginning a background check', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { state, updater } = host();
  try {
    updater.start(); t.mock.timers.tick(29_999); assert.equal(state.installs.length, 0);
    t.mock.timers.tick(1); await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(state.installs, ['ms-ceintl.vscode-language-pack-zh-hans']);
    assert.equal(state.next, state.now + 24 * HOUR);
  } finally { updater.dispose(); }
});

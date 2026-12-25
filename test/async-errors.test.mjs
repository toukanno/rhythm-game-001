// Regression tests for async load error handling (issues #10 / #12).
// Run with `npm test` (node:test). Requires Node >= 22.18 for type stripping,
// since the TypeScript sources are imported directly.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

// Minimal AudioContext mock with a controllable decodeAudioData.
class MockAudioContext {
  static instances = [];
  constructor() {
    this.currentTime = 0;
    this.state = 'running';
    this.destination = {};
    this.decodeCalls = 0;
    this.decodeError = null;
    MockAudioContext.instances.push(this);
  }
  createGain() { return { connect() {}, gain: { value: 0 } }; }
  createBufferSource() {
    return { buffer: null, onended: null, connect() {}, start() {}, stop() {} };
  }
  resume() { this.state = 'running'; }
  async decodeAudioData(arrayBuf) {
    this.decodeCalls++;
    if (this.decodeError) throw this.decodeError;
    return { duration: arrayBuf.byteLength };
  }
}

globalThis.AudioContext = MockAudioContext;
const { AudioManager } = await import('../src/engine/audio.ts');
const { ensureOk, fetchJson } = await import('../src/http.ts');

const realFetch = globalThis.fetch;

function stubFetch(handler) {
  globalThis.fetch = handler;
}

beforeEach(() => {
  MockAudioContext.instances = [];
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

test('ensureOk passes through OK responses and throws with the status otherwise', () => {
  const ok = { ok: true, status: 200 };
  assert.equal(ensureOk(ok, 'a.json'), ok);
  assert.throws(() => ensureOk({ ok: false, status: 404 }, 'a.json'), /HTTP 404/);
  assert.throws(() => ensureOk({ ok: false, status: 500 }, 'a.json'), /HTTP 500/);
});

test('fetchJson returns parsed JSON on success', async () => {
  stubFetch(async () => ({ ok: true, status: 200, json: async () => [{ easy: 'x.json' }] }));
  assert.deepEqual(await fetchJson('songlist.json'), [{ easy: 'x.json' }]);
});

test('fetchJson rejects on HTTP error instead of parsing the error page', async () => {
  stubFetch(async () => ({
    ok: false,
    status: 404,
    json: async () => { throw new SyntaxError('not json'); },
  }));
  await assert.rejects(fetchJson('songlist.json'), /HTTP 404/);
});

test('fetchJson rejects on network failure', async () => {
  stubFetch(async () => { throw new TypeError('fetch failed'); });
  await assert.rejects(fetchJson('songlist.json'), /fetch failed/);
});

test('loadFromUrl rejects on HTTP 404 without attempting to decode', async () => {
  const audio = new AudioManager();
  const ctx = MockAudioContext.instances[0];
  stubFetch(async () => ({
    ok: false,
    status: 404,
    arrayBuffer: async () => new ArrayBuffer(4),
  }));
  await assert.rejects(audio.loadFromUrl('missing.mp3'), /HTTP 404/);
  assert.equal(ctx.decodeCalls, 0);
});

test('loadFromUrl loads and decodes on success', async () => {
  const audio = new AudioManager();
  const ctx = MockAudioContext.instances[0];
  stubFetch(async () => ({
    ok: true,
    status: 200,
    arrayBuffer: async () => new ArrayBuffer(7),
  }));
  await audio.loadFromUrl('song.mp3');
  assert.equal(ctx.decodeCalls, 1);
  audio.play(0);
  assert.equal(audio.playing, true);
});

test('loadFromUrl propagates decode failures and keeps the previous buffer', async () => {
  const audio = new AudioManager();
  const ctx = MockAudioContext.instances[0];
  await audio.loadBuffer({ duration: 10 });

  ctx.decodeError = new Error('decode failed');
  stubFetch(async () => ({
    ok: true,
    status: 200,
    arrayBuffer: async () => new ArrayBuffer(3),
  }));
  await assert.rejects(audio.loadFromUrl('broken.mp3'), /decode failed/);

  // Previous buffer is untouched, so playback still works.
  audio.play(0);
  assert.equal(audio.playing, true);
});

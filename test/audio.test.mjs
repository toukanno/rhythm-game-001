// Regression tests for AudioManager (issue #8).
// Run with `npm test` (node:test). Requires Node >= 22.18 for type stripping,
// since the TypeScript source is imported directly.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// Minimal AudioContext mock. Sources record start/stop calls and let the
// test fire onended manually, mirroring the browser's async delivery.
class MockSource {
  constructor() {
    this.buffer = null;
    this.onended = null;
    this.startedWith = null;
    this.stopped = false;
  }
  connect() {}
  start(when, offset) { this.startedWith = { when, offset }; }
  stop() { this.stopped = true; }
  fireEnded() { this.onended?.(); }
}

class MockAudioContext {
  static instances = [];
  constructor() {
    this.currentTime = 0;
    this.state = 'running';
    this.destination = {};
    this.sources = [];
    MockAudioContext.instances.push(this);
  }
  createGain() { return { connect() {}, gain: { value: 0 } }; }
  createBufferSource() {
    const source = new MockSource();
    this.sources.push(source);
    return source;
  }
  resume() { this.state = 'running'; }
}

globalThis.AudioContext = MockAudioContext;
const { AudioManager } = await import('../src/engine/audio.ts');

let audio;
let ctx;

beforeEach(async () => {
  MockAudioContext.instances = [];
  audio = new AudioManager();
  ctx = MockAudioContext.instances[0];
  await audio.loadBuffer({ duration: 10 }); // 10s buffer
});

test('stale onended from a replaced source does not stop new playback', () => {
  audio.play(0);
  const first = ctx.sources[0];
  ctx.currentTime = 2;
  audio.play(0); // restart; first.stop() called, its onended fires later
  const second = ctx.sources[1];
  assert.equal(first.stopped, true);
  assert.equal(audio.playing, true);

  first.fireEnded(); // async onended of the old source
  assert.equal(audio.playing, true);
  ctx.currentTime = 3;
  assert.equal(audio.currentTime, 1000); // still advancing from restart
  assert.equal(second.stopped, false);
});

test('pause immediately after start (pausedAt ~ 0) can still resume', () => {
  audio.play(0);
  audio.pause(); // ctx.currentTime is still 0, so pausedAt === 0
  assert.equal(audio.playing, false);
  assert.equal(audio.currentTime, 0);

  audio.resume();
  assert.equal(audio.playing, true);
  assert.equal(ctx.sources.length, 2);
  assert.equal(ctx.sources[1].startedWith.offset, 0);
});

test('pause/resume keeps the position and ignores the paused source onended', () => {
  audio.play(0);
  ctx.currentTime = 2.5;
  audio.pause();
  assert.equal(audio.currentTime, 2500);

  ctx.sources[0].fireEnded(); // async onended after pause's stop()
  assert.equal(audio.currentTime, 2500);

  audio.resume();
  assert.equal(audio.playing, true);
  assert.equal(ctx.sources[1].startedWith.offset, 2.5);
  ctx.currentTime = 3.5;
  assert.equal(audio.currentTime, 3500);
});

test('natural end keeps currentTime at buffer duration instead of rewinding', () => {
  audio.play(0);
  ctx.currentTime = 10;
  ctx.sources[0].fireEnded();
  assert.equal(audio.playing, false);
  assert.equal(audio.currentTime, 10000);

  // Not paused, so resume() must not restart playback.
  audio.resume();
  assert.equal(audio.playing, false);
  assert.equal(ctx.sources.length, 1);
});

test('stop resets position and a late onended does not resurrect it', () => {
  audio.play(0);
  ctx.currentTime = 4;
  audio.stop();
  assert.equal(audio.playing, false);
  assert.equal(audio.currentTime, 0);

  ctx.sources[0].fireEnded();
  assert.equal(audio.currentTime, 0);

  audio.resume(); // stopped, not paused
  assert.equal(audio.playing, false);
  assert.equal(ctx.sources.length, 1);
});

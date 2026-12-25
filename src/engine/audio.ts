// Explicit .ts extension: this module is imported directly by the
// node:test regression tests, which require it (tsconfig allows it).
import { ensureOk } from '../http.ts';

/**
 * Audio manager — handles loading & playback via Web Audio API.
 * Also generates a simple demo song procedurally.
 */
export class AudioManager {
  private ctx: AudioContext;
  private buffer: AudioBuffer | null = null;
  private source: AudioBufferSourceNode | null = null;
  private gainNode: GainNode;
  private startedAt = 0;
  private pausedAt = 0;
  private _playing = false;
  private _paused = false;
  /**
   * Generation of the current playback. Incremented whenever a source is
   * replaced or invalidated so that a stale source's `onended` (which can
   * fire after a new playback has already started) can be ignored.
   */
  private playbackId = 0;

  constructor() {
    this.ctx = new AudioContext();
    this.gainNode = this.ctx.createGain();
    this.gainNode.connect(this.ctx.destination);
    this.gainNode.gain.value = 0.7;
  }

  get currentTime(): number {
    if (!this._playing) return this.pausedAt;
    return (this.ctx.currentTime - this.startedAt) * 1000;
  }

  get playing(): boolean {
    return this._playing;
  }

  async loadFromUrl(url: string): Promise<void> {
    // fetch does not reject on HTTP errors: without this check a 404 page
    // would be handed to decodeAudioData and fail with an opaque error.
    // The previous buffer is kept untouched until decoding succeeds, so a
    // failed load never leaves a half-loaded state behind.
    const resp = ensureOk(await fetch(url), url);
    const arrayBuf = await resp.arrayBuffer();
    this.buffer = await this.ctx.decodeAudioData(arrayBuf);
  }

  async loadBuffer(buf: AudioBuffer): Promise<void> {
    this.buffer = buf;
  }

  play(offsetMs = 0): void {
    if (!this.buffer) return;
    if (this.ctx.state === 'suspended') this.ctx.resume();

    // Invalidate any previous source before replacing it; its `onended`
    // may still fire after the new playback starts.
    this.stopSource();
    const playbackId = ++this.playbackId;
    const source = this.ctx.createBufferSource();
    this.source = source;
    source.buffer = this.buffer;
    source.connect(this.gainNode);

    const offsetSec = Math.max(0, offsetMs / 1000);
    source.onended = () => {
      // Ignore the end of a source that is no longer the current playback
      // (e.g. it was stopped by pause()/stop()/a subsequent play()).
      if (playbackId !== this.playbackId || this.source !== source) return;
      this.source = null;
      this._playing = false;
      this._paused = false;
      // Keep currentTime at the end of the track instead of rewinding to 0.
      this.pausedAt = this.buffer ? this.buffer.duration * 1000 : this.pausedAt;
    };
    source.start(0, offsetSec);
    this.startedAt = this.ctx.currentTime - offsetSec;
    this.pausedAt = offsetSec * 1000;
    this._paused = false;
    this._playing = true;
  }

  pause(): void {
    if (!this._playing) return;
    this.pausedAt = this.currentTime;
    this._paused = true;
    this._playing = false;
    this.stopSource();
  }

  resume(): void {
    // `_paused` is tracked separately from `pausedAt` so that pausing
    // immediately after starting (pausedAt === 0) can still be resumed.
    if (this._playing || !this._paused) return;
    this.play(this.pausedAt);
  }

  stop(): void {
    this.stopSource();
    this._playing = false;
    this._paused = false;
    this.pausedAt = 0;
  }

  /** Stop and detach the current source, invalidating its `onended`. */
  private stopSource(): void {
    this.playbackId++;
    try { this.source?.stop(); } catch { /* ignore */ }
    this.source = null;
  }

  setVolume(v: number): void {
    this.gainNode.gain.value = Math.max(0, Math.min(1, v));
  }

  getContext(): AudioContext {
    return this.ctx;
  }
}

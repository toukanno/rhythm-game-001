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
  // Incremented whenever the current source is replaced or stopped, so a
  // stale source's onended (fired asynchronously after stop()) can be told
  // apart from the current source's natural end.
  private generation = 0;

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
    const resp = await fetch(url);
    const arrayBuf = await resp.arrayBuffer();
    this.buffer = await this.ctx.decodeAudioData(arrayBuf);
  }

  async loadBuffer(buf: AudioBuffer): Promise<void> {
    this.buffer = buf;
  }

  play(offsetMs = 0): void {
    if (!this.buffer) return;
    if (this.ctx.state === 'suspended') this.ctx.resume();

    // Invalidate the previous source before stopping it: its onended fires
    // asynchronously and must not mark this new playback as stopped.
    const generation = ++this.generation;
    try { this.source?.stop(); } catch { /* ignore */ }
    this.source = this.ctx.createBufferSource();
    this.source.buffer = this.buffer;
    this.source.connect(this.gainNode);

    const offsetSec = Math.max(0, offsetMs / 1000);
    this.source.start(0, offsetSec);
    this.startedAt = this.ctx.currentTime - offsetSec;
    this.pausedAt = 0;
    this._playing = true;
    this._paused = false;

    this.source.onended = () => {
      if (generation !== this.generation) return; // stale source
      this._playing = false;
      this._paused = false;
      this.source = null;
      // Keep currentTime at the end of the buffer instead of rewinding to 0.
      if (this.buffer) this.pausedAt = this.buffer.duration * 1000;
    };
  }

  pause(): void {
    if (!this._playing) return;
    this.pausedAt = this.currentTime;
    // Invalidate before stopping so the async onended is ignored. The
    // _paused flag (not pausedAt === 0) tracks the paused state, so pausing
    // immediately after starting (pausedAt still ~0) can still resume.
    this.generation++;
    try { this.source?.stop(); } catch { /* ignore */ }
    this.source = null;
    this._playing = false;
    this._paused = true;
  }

  resume(): void {
    if (this._playing || !this._paused) return;
    this.play(this.pausedAt);
  }

  stop(): void {
    this.generation++;
    try { this.source?.stop(); } catch { /* ignore */ }
    this.source = null;
    this._playing = false;
    this._paused = false;
    this.pausedAt = 0;
  }

  setVolume(v: number): void {
    this.gainNode.gain.value = Math.max(0, Math.min(1, v));
  }

  getContext(): AudioContext {
    return this.ctx;
  }
}

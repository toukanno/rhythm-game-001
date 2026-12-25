import { Game } from './engine/game';
import { keyConfig } from './engine/keyConfig';
import { renderTitleScreen } from './screens/title';
import { renderSongSelectScreen, type SongEntry } from './screens/songSelect';
import { renderGameplayScreen } from './screens/gameplay';
import { renderResultsScreen } from './screens/results';
import { renderSettingsScreen } from './screens/settings';
import { loadCustomBeatmap, validateBeatmap } from './beatmaps/customLoader';
import type { Beatmap, GameState } from './engine/types';
import './style.css';

function baseUrl(path: string): string {
  return import.meta.env.BASE_URL + path;
}

declare const __CATALOGUE__: SongEntry[];

class App {
  private container: HTMLElement;
  private game: Game | null = null;
  private currentSong: SongEntry | null = null;
  private loadedSongs: SongEntry[] = __CATALOGUE__.map(entry => ({
    ...entry, beatmap: { ...entry.beatmap, audioFile: baseUrl(entry.beatmap.audioFile) },
  }));
  private startingGame = false;

  constructor() {
    this.container = document.querySelector<HTMLDivElement>('#app')!;
    this.init();
  }

  private init(): void {
    // Apply saved orientation mode
    const orient = localStorage.getItem('rhythmOrientation') || 'auto';
    document.body.classList.remove('force-landscape', 'force-portrait');
    if (orient === 'landscape') document.body.classList.add('force-landscape');
    else if (orient === 'portrait') document.body.classList.add('force-portrait');

    this.showTitle();
  }

  private showTitle(): void {
    renderTitleScreen(
      this.container,
      () => this.showSongSelect(),
      () => this.showSettings(),
    );
  }

  private showSettings(): void {
    renderSettingsScreen(this.container, () => this.showTitle());
  }

  private showSongSelect(): void {
    this.showSongSelectWith(this.loadedSongs);
  }

  private showSongSelectWith(songs: SongEntry[]): void {
    renderSongSelectScreen(
      this.container,
      songs,
      (entry) => this.startGame(entry),
      () => this.handleCustomLoad(songs),
      this.currentSong,
      () => this.showTitle(),  // back button → title
    );
  }

  private async startGame(entry: SongEntry): Promise<void> {
    // Guard against re-entry while a previous start is still loading
    // (e.g. Enter + click, or a stale listener firing twice).
    if (this.startingGame) return;
    this.startingGame = true;
    try {
      this.currentSong = entry;
      const gp = renderGameplayScreen(this.container);

      this.game = new Game(gp.canvas);
      try {
        const ctx = this.game.getAudio().getContext();
        if (ctx.state === 'suspended') await ctx.resume();
        let chart = entry.customBeatmap;
        if (entry.path) {
          const signal = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(20000) : undefined;
          const response = await fetch(baseUrl(entry.path), { signal });
          if (!response.ok) throw new Error(`Chart HTTP ${response.status}`);
          chart = validateBeatmap(await response.json());
        }
        if (!chart) throw new Error('Chart missing');
        const notes = chart.notes.map(note => ({
          ...note,
          lane: Math.min(note.lane, keyConfig.laneCount - 1),
        }));
        await this.game.loadBeatmap({ ...chart, notes, audioFile: entry.beatmap.audioFile }, entry.audioBuffer);
      } catch (error) {
        console.warn('楽曲を読み込めませんでした', error);
        gp.destroy();
        this.game.stop();
        await this.game.getAudio().getContext().close().catch(() => {});
        this.game = null;
        this.showSongSelect();
        const notice = document.createElement('p');
        notice.setAttribute('role', 'alert');
        notice.textContent = '楽曲を読み込めませんでした。曲を選び直してください。';
        (this.container.firstElementChild ?? this.container).prepend(notice);
        return;
      }

      const doPause = () => {
        if (!this.game || this.game.isPaused) return;
        this.game.pause();
        gp.showPause();
      };

      const doResume = () => {
        gp.hidePause();
        this.game?.resume();
      };

      // ESC to toggle pause
      const escHandler = (e: KeyboardEvent) => {
        if (e.key === 'Escape' && !e.repeat) {
          if (this.game?.isPaused) doResume();
          else doPause();
        }
      };
      window.addEventListener('keydown', escHandler);

      const cleanup = () => {
        window.removeEventListener('keydown', escHandler);
        gp.destroy();
      };

      // Pause button
      this.container.querySelector('#btn-pause')?.addEventListener('click', doPause);

      // Pause overlay buttons
      gp.onResume(doResume);
      gp.onVolumeChange((volume) => this.game?.getAudio().setVolume(volume));
      gp.onQuitToSelect(() => { cleanup(); this.game?.stop(); this.showSongSelect(); });
      gp.onQuitToTitle(() => { cleanup(); this.game?.stop(); this.showTitle(); });

      this.game.start(
        (state: GameState) => { cleanup(); this.showResults(state); },
      );
    } finally {
      this.startingGame = false;
    }
  }

  private showResults(state: GameState): void {
    const title = this.currentSong?.beatmap.title || 'Unknown';
    renderResultsScreen(
      this.container,
      state,
      title,
      () => { if (this.currentSong) this.startGame(this.currentSong); },
      () => this.showSongSelect(),
    );
  }

  private async handleCustomLoad(songs: SongEntry[]): Promise<void> {
    const result = await loadCustomBeatmap();
    if (!result) {
      // The song-select screen detached its keyboard handler before handing
      // over, so re-render it to restore a working screen on cancel.
      this.showSongSelectWith(songs);
      return;
    }

    const ctx = new AudioContext();
    const arrayBuf = await result.audioFile.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuf);

    const { notes, ...beatmap } = result.beatmap;
    const entry: SongEntry = {
      beatmap,
      count: notes.length,
      end: notes.reduce((end, note) => Math.max(end, note.time + (note.duration ?? 0)), 0),
      customBeatmap: result.beatmap,
      audioBuffer,
      previewFile: result.audioFile,
    };
    this.currentSong = entry;
    this.loadedSongs.push(entry);
    this.showSongSelectWith(songs);
  }
}

new App();

import { Game } from './engine/game';
import { keyConfig } from './engine/keyConfig';
import { renderTitleScreen } from './screens/title';
import { renderSongSelectScreen, type SongEntry } from './screens/songSelect';
import { renderGameplayScreen } from './screens/gameplay';
import { renderResultsScreen } from './screens/results';
import { renderSettingsScreen } from './screens/settings';
import { loadCustomBeatmap } from './beatmaps/customLoader';
import type { Beatmap, GameState } from './engine/types';
import './style.css';

function baseUrl(path: string): string {
  return import.meta.env.BASE_URL + path;
}

class App {
  private container: HTMLElement;
  private game: Game | null = null;
  private currentSong: SongEntry | null = null;
  private loadedSongs: SongEntry[] = [];
  private startingGame = false;
  private catalogueReady: Promise<void> = Promise.resolve();

  constructor() {
    this.container = document.querySelector<HTMLDivElement>('#app')!;
    this.init();
  }

  private async init(): Promise<void> {
    // Apply saved orientation mode
    const orient = localStorage.getItem('rhythmOrientation') || 'auto';
    document.body.classList.remove('force-landscape', 'force-portrait');
    if (orient === 'landscape') document.body.classList.add('force-landscape');
    else if (orient === 'portrait') document.body.classList.add('force-portrait');

    this.catalogueReady = this.loadSongList();
    this.showTitle();
  }

  private async loadSongList(): Promise<void> {
    try {
      const resp = await fetch(baseUrl('beatmaps/songlist.json'));
      const list: Array<{ easy?: string; normal?: string; hard?: string }> = await resp.json();

      const paths: string[] = [];
      for (const entry of list) {
        for (const [, path] of Object.entries(entry)) {
          if (path) paths.push(path);
        }
      }

      const results = await Promise.allSettled(
        paths.map(async (path) => {
          const bmResp = await fetch(baseUrl(path));
          const bm: Beatmap = await bmResp.json();
          bm.audioFile = baseUrl(bm.audioFile);
          return bm;
        })
      );

      for (const result of results) {
        if (result.status === 'fulfilled') {
          this.loadedSongs.push({ beatmap: result.value });
        }
      }
    } catch (e) {
      console.warn('songlist.jsonの読み込みに失敗しました', e);
    }
  }

  private buildSongList(): SongEntry[] {
    const lc = keyConfig.laneCount;
    return this.loadedSongs.map(entry => {
      const cloned = { ...entry, beatmap: { ...entry.beatmap, notes: entry.beatmap.notes.map(n => ({ ...n })) } };
      for (const note of cloned.beatmap.notes) {
        if (note.lane >= lc) note.lane = lc - 1;
      }
      return cloned;
    });
  }

  private showTitle(): void {
    renderTitleScreen(
      this.container,
      async () => {
        const startButton = this.container.querySelector<HTMLButtonElement>('#btn-start');
        if (!startButton || startButton.disabled) return;
        startButton.disabled = true;
        await this.catalogueReady;
        if (startButton.isConnected) this.showSongSelect();
      },
      () => this.showSettings(),
    );
  }

  private showSettings(): void {
    renderSettingsScreen(this.container, () => this.showTitle());
  }

  private showSongSelect(): void {
    this.showSongSelectWith(this.buildSongList());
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
        await this.game.loadBeatmap(entry.beatmap, entry.audioBuffer);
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

    const lc = keyConfig.laneCount;
    for (const note of result.beatmap.notes) {
      if (note.lane >= lc) note.lane = lc - 1;
    }

    const entry = { beatmap: result.beatmap, audioBuffer, previewFile: result.audioFile };
    this.currentSong = entry;
    this.loadedSongs.push(entry);
    songs.push(entry);
    this.showSongSelectWith(songs);
  }
}

new App();

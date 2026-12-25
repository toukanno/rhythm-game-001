import { Game } from './engine/game';
import { keyConfig } from './engine/keyConfig';
import { renderTitleScreen } from './screens/title';
import { renderSongSelectScreen, type SongEntry, type SongListStatus } from './screens/songSelect';
import { fetchJson } from './http';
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
  // Which screen is currently shown, so async completions (song list load)
  // can re-render it instead of leaving a stale empty list (issue #12).
  private screen: 'title' | 'settings' | 'songSelect' | 'gameplay' | 'results' = 'title';
  // True while the song-select screen shows the bundled list (as opposed to
  // a list with custom entries appended, which must not be clobbered).
  private songSelectBuiltIn = false;
  private songListState: SongListStatus['state'] = 'loading';
  private songListError: string | null = null;
  private loadingSongList = false;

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

    this.showTitle();
    this.loadSongList();
  }

  private async loadSongList(): Promise<void> {
    if (this.loadingSongList) return;
    this.loadingSongList = true;
    this.songListState = 'loading';
    this.songListError = null;
    try {
      const list = await fetchJson<Array<{ easy?: string; normal?: string; hard?: string }>>(
        baseUrl('beatmaps/songlist.json'),
      );

      const paths: string[] = [];
      for (const entry of list) {
        for (const [, path] of Object.entries(entry)) {
          if (path) paths.push(path);
        }
      }

      const results = await Promise.allSettled(
        paths.map(async (path) => {
          const bm = await fetchJson<Beatmap>(baseUrl(path));
          bm.audioFile = baseUrl(bm.audioFile);
          return bm;
        })
      );

      const songs: SongEntry[] = [];
      let failed = 0;
      for (const result of results) {
        if (result.status === 'fulfilled') {
          songs.push({ beatmap: result.value });
        } else {
          failed++;
        }
      }
      if (songs.length === 0 && paths.length > 0) {
        throw new Error('譜面データの読み込みに失敗しました');
      }
      if (failed > 0) {
        console.warn(`譜面 ${failed}/${paths.length} 件の読み込みに失敗しました`);
      }
      this.loadedSongs = songs;
      this.songListState = 'ready';
    } catch (e) {
      console.warn('songlist.jsonの読み込みに失敗しました', e);
      this.songListState = 'error';
      this.songListError = e instanceof Error ? e.message : '曲リストの読み込みに失敗しました';
    } finally {
      this.loadingSongList = false;
      // If the player already reached song select (empty list while
      // loading), refresh it now that the state changed (issue #12).
      // A list containing custom entries is left alone.
      if (this.screen === 'songSelect' && this.songSelectBuiltIn) {
        this.showSongSelect();
      }
    }
  }

  private songListStatus(): SongListStatus {
    return {
      state: this.songListState,
      message: this.songListError ?? undefined,
      onRetry: () => {
        void this.loadSongList();
        this.showSongSelect();
      },
    };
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
    this.screen = 'title';
    renderTitleScreen(
      this.container,
      () => this.showSongSelect(),
      () => this.showSettings(),
    );
  }

  private showSettings(): void {
    this.screen = 'settings';
    renderSettingsScreen(this.container, () => this.showTitle());
  }

  private showSongSelect(): void {
    this.showSongSelectWith(this.buildSongList(), true);
  }

  private showSongSelectWith(songs: SongEntry[], builtIn = false): void {
    this.screen = 'songSelect';
    this.songSelectBuiltIn = builtIn;
    renderSongSelectScreen(
      this.container,
      songs,
      (entry) => this.startGame(entry),
      () => this.handleCustomLoad(songs),
      () => this.showTitle(),  // back button → title
      builtIn ? this.songListStatus() : undefined,
    );
  }

  private async startGame(entry: SongEntry): Promise<void> {
    // Guard against re-entry while a previous start is still loading
    // (e.g. Enter + click, or a stale listener firing twice).
    if (this.startingGame) return;
    this.startingGame = true;
    this.screen = 'gameplay';
    const gp = renderGameplayScreen(this.container);
    gp.setLoading(true);
    let cleanup: (() => void) | null = null;
    try {
      this.currentSong = entry;

      this.game = new Game(gp.canvas);
      await this.game.loadBeatmap(entry.beatmap, entry.audioBuffer);
      gp.setLoading(false);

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
        if (e.key === 'Escape') {
          if (this.game?.isPaused) doResume();
          else doPause();
        }
      };
      window.addEventListener('keydown', escHandler);

      cleanup = () => {
        window.removeEventListener('keydown', escHandler);
        gp.destroy();
      };

      // Pause button
      this.container.querySelector('#btn-pause')?.addEventListener('click', doPause);

      // Pause overlay buttons
      gp.onResume(doResume);
      gp.onQuitToSelect(() => { cleanup?.(); this.game?.stop(); this.showSongSelect(); });
      gp.onQuitToTitle(() => { cleanup?.(); this.game?.stop(); this.showTitle(); });

      this.game.start(
        (state: GameState) => { cleanup?.(); this.showResults(state); },
      );
    } catch (e) {
      // Audio fetch/decode failures must not trap the player on a dead
      // gameplay screen: explain and offer retry / back (issue #10).
      console.error('ゲーム開始に失敗しました', e);
      this.game?.stop();
      this.game = null;
      const leaveGameplay = () => { if (cleanup) cleanup(); else gp.destroy(); };
      gp.showError(
        e instanceof Error ? e.message : '音声データの読み込みに失敗しました',
        () => { leaveGameplay(); void this.startGame(entry); },
        () => { leaveGameplay(); this.showSongSelect(); },
      );
    } finally {
      this.startingGame = false;
    }
  }

  private showResults(state: GameState): void {
    this.screen = 'results';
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
    // While the modal is open the bundled list may finish loading; do not
    // let loadSongList re-render (and re-attach handlers) behind the modal.
    // The fresh list is picked up when this flow re-renders song select.
    const wasBuiltIn = this.songSelectBuiltIn;
    this.songSelectBuiltIn = false;
    const restoreSelect = (extra?: SongEntry) => {
      const base = wasBuiltIn ? this.buildSongList() : songs;
      if (extra) base.push(extra);
      if (wasBuiltIn && !extra) this.showSongSelect();
      else this.showSongSelectWith(base);
    };
    try {
      const result = await loadCustomBeatmap();
      if (!result) {
        // The song-select screen detached its keyboard handler before handing
        // over, so re-render it to restore a working screen on cancel.
        restoreSelect();
        return;
      }

      const ctx = new AudioContext();
      let audioBuffer: AudioBuffer;
      try {
        const arrayBuf = await result.audioFile.arrayBuffer();
        audioBuffer = await ctx.decodeAudioData(arrayBuf);
      } finally {
        // The decoded buffer stays usable after the context is closed;
        // without this every custom load leaks an AudioContext.
        void ctx.close().catch(() => { /* ignore */ });
      }

      const lc = keyConfig.laneCount;
      for (const note of result.beatmap.notes) {
        if (note.lane >= lc) note.lane = lc - 1;
      }

      restoreSelect({ beatmap: result.beatmap, audioBuffer });
    } catch (e) {
      // e.g. an audio file the browser cannot decode. The song-select
      // keyboard handler was already detached, so always re-render it
      // instead of leaving a dead screen (issue #10).
      console.error('カスタム譜面の読み込みに失敗しました', e);
      alert('音声ファイルの読み込みに失敗しました。対応形式のファイルを選んでください。');
      restoreSelect();
    }
  }
}

new App();

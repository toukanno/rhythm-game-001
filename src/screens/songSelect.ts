import type { Beatmap } from '../engine/types';
import { keyConfig, type DifficultyOption } from '../engine/keyConfig';

export interface SongEntry {
  beatmap: Beatmap;
  audioBuffer?: AudioBuffer;
}

/** Loading state of the bundled song list, shown when no songs are listed yet. */
export interface SongListStatus {
  state: 'loading' | 'ready' | 'error';
  message?: string;
  onRetry?: () => void;
}

/** A song grouped by audio file, with entries per difficulty. */
interface SongGroup {
  title: string;
  artist: string;
  audioFile: string;
  bpm: number;
  entries: Record<string, SongEntry>; // key = 'EASY' | 'NORMAL' | 'HARD'
}

function artGradient(title: string): string {
  let hash = 0;
  for (let i = 0; i < title.length; i++) hash = title.charCodeAt(i) + ((hash << 5) - hash);
  const h1 = Math.abs(hash % 360);
  const h2 = (h1 + 40) % 360;
  return `linear-gradient(135deg, hsl(${h1},70%,55%), hsl(${h2},80%,45%))`;
}

/** Estimate a difficulty level (1-20) from note count & BPM */
function estimateLevel(beatmap: Beatmap): number {
  const noteCount = beatmap.notes.length;
  if (noteCount === 0) return 1;
  const lastNote = beatmap.notes[beatmap.notes.length - 1];
  const durationSec = Math.max((lastNote.time + (lastNote.duration || 0)) / 1000, 10);
  const nps = noteCount / durationSec;
  const level = Math.round(1 + (nps / 8) * 19);
  return Math.max(1, Math.min(20, level));
}

function groupSongs(songs: SongEntry[]): SongGroup[] {
  const map = new Map<string, SongGroup>();
  for (const entry of songs) {
    const key = entry.beatmap.audioFile;
    if (!map.has(key)) {
      map.set(key, {
        title: entry.beatmap.title,
        artist: entry.beatmap.artist,
        audioFile: entry.beatmap.audioFile,
        bpm: entry.beatmap.bpm,
        entries: {},
      });
    }
    map.get(key)!.entries[entry.beatmap.difficulty] = entry;
  }
  return Array.from(map.values());
}

function getMaxLevel(group: SongGroup): number {
  let max = 0;
  for (const entry of Object.values(group.entries)) {
    max = Math.max(max, estimateLevel(entry.beatmap));
  }
  return max;
}

const DIFF_META: Array<{ key: DifficultyOption; label: string; color: string }> = [
  { key: 'EASY', label: 'Beginner', color: '#4FC3F7' },
  { key: 'NORMAL', label: 'Skillful', color: '#66BB6A' },
  { key: 'HARD', label: 'Expert', color: '#EF5350' },
];

export function renderSongSelectScreen(
  container: HTMLElement,
  songs: SongEntry[],
  onSelect: (entry: SongEntry) => void,
  onCustomLoad: () => void,
  onBack?: () => void,
  status?: SongListStatus,
): void {
  const groups = groupSongs(songs);
  let selectedIndex = 0;
  let selectedDiff: DifficultyOption = keyConfig.defaultDifficulty || 'HARD';

  container.innerHTML = `
    <div class="screen ss2">
      <div class="ss2-bg"></div>

      <!-- Left panel: song list -->
      <div class="ss2-left">
        <div class="ss2-left-header">
          ${onBack ? '<button class="ss2-back" id="ss2-back">\u2190</button>' : ''}
          <span class="ss2-header-title">\u697D\u66F2\u9078\u629E</span>
        </div>
        <div class="ss2-list" id="ss2-list"></div>
        <div class="ss2-list-footer">
          <button class="ss2-footer-btn" id="ss2-custom" title="\u30AB\u30B9\u30BF\u30E0\u8B5C\u9762\u3092\u8AAD\u307F\u8FBC\u3080">\uFF0B \u30AB\u30B9\u30BF\u30E0</button>
        </div>
      </div>

      <!-- Right panel: detail -->
      <div class="ss2-right" id="ss2-right">
        <div class="ss2-detail-top">
          <div class="ss2-jacket" id="ss2-jacket"></div>
          <div class="ss2-meta" id="ss2-meta"></div>
        </div>
        <div class="ss2-detail-bottom">
          <div class="ss2-diffs" id="ss2-diffs"></div>
          <button class="ss2-play-btn" id="ss2-play">PLAY</button>
        </div>
      </div>
    </div>
  `;

  const listEl = container.querySelector('#ss2-list') as HTMLElement;

  // Render song list items
  groups.forEach((group, idx) => {
    const art = artGradient(group.title);
    const maxLv = getMaxLevel(group);
    const item = document.createElement('div');
    item.className = 'ss2-item' + (idx === selectedIndex ? ' ss2-item--active' : '');
    item.dataset.idx = String(idx);
    item.innerHTML = `
      <div class="ss2-item-art"></div>
      <div class="ss2-item-info">
        <span class="ss2-item-title"></span>
        <span class="ss2-item-artist"></span>
      </div>
      <span class="ss2-item-bpm"></span>
      <span class="ss2-item-lv"></span>
    `;
    // Title/artist may come from a user-supplied beatmap file, so assign
    // them via textContent instead of interpolating into innerHTML.
    (item.querySelector('.ss2-item-art') as HTMLElement).style.background = art;
    item.querySelector('.ss2-item-title')!.textContent = group.title;
    item.querySelector('.ss2-item-artist')!.textContent = group.artist;
    item.querySelector('.ss2-item-bpm')!.textContent = String(group.bpm);
    item.querySelector('.ss2-item-lv')!.textContent = String(maxLv);
    listEl.appendChild(item);
  });

  // Empty list: say whether songs are still loading, failed to load, or
  // simply do not exist, instead of showing a blank screen (issue #12).
  // The caller re-renders this screen when loading finishes.
  if (groups.length === 0) {
    const placeholder = document.createElement('div');
    placeholder.className = 'ss2-list-status';
    if (status?.state === 'loading') {
      placeholder.textContent = '曲リストを読み込み中…';
    } else if (status?.state === 'error') {
      const msg = document.createElement('p');
      msg.textContent = status.message || '曲リストの読み込みに失敗しました';
      placeholder.appendChild(msg);
      if (status.onRetry) {
        const retryBtn = document.createElement('button');
        retryBtn.className = 'ss2-footer-btn';
        retryBtn.id = 'ss2-retry';
        retryBtn.textContent = '再試行';
        placeholder.appendChild(retryBtn);
      }
    } else {
      placeholder.textContent = '曲がありません';
    }
    listEl.appendChild(placeholder);
    (container.querySelector('#ss2-play') as HTMLButtonElement).disabled = true;
  }

  function updateDetail(): void {
    if (groups.length === 0) return;
    const group = groups[selectedIndex];
    const art = artGradient(group.title);

    // Jacket
    const jacketEl = container.querySelector('#ss2-jacket') as HTMLElement;
    jacketEl.style.background = art;
    jacketEl.innerHTML = '';
    const jacketTitle = document.createElement('div');
    jacketTitle.className = 'ss2-jacket-title';
    jacketTitle.textContent = group.title;
    const jacketArtist = document.createElement('div');
    jacketArtist.className = 'ss2-jacket-artist';
    jacketArtist.textContent = group.artist;
    jacketEl.append(jacketTitle, jacketArtist);

    // Meta info
    const metaEl = container.querySelector('#ss2-meta') as HTMLElement;
    metaEl.innerHTML = `
      <div class="ss2-meta-row"><span class="ss2-meta-label">HI-SCORE</span><span class="ss2-meta-val">\u2014</span></div>
      <div class="ss2-meta-row"><span class="ss2-meta-label">COMBO</span><span class="ss2-meta-val">0</span></div>
      <div class="ss2-meta-row"><span class="ss2-meta-label">BPM</span><span class="ss2-meta-val" data-field="bpm"></span></div>
      <div class="ss2-meta-row"><span class="ss2-meta-label">Composer</span><span class="ss2-meta-val" data-field="artist"></span></div>
    `;
    metaEl.querySelector('[data-field="bpm"]')!.textContent = String(group.bpm);
    metaEl.querySelector('[data-field="artist"]')!.textContent = group.artist;

    // If selected diff doesn't exist, select first available
    const availableDiffs = DIFF_META.filter(d => group.entries[d.key]);
    if (!group.entries[selectedDiff] && availableDiffs.length > 0) {
      selectedDiff = availableDiffs[availableDiffs.length - 1].key;
    }

    // Difficulty buttons
    const diffsEl = container.querySelector('#ss2-diffs') as HTMLElement;
    diffsEl.innerHTML = '';
    for (const dm of DIFF_META) {
      const entry = group.entries[dm.key];
      if (!entry) continue;
      const lv = estimateLevel(entry.beatmap);
      const noteCount = entry.beatmap.notes.length;
      const isActive = dm.key === selectedDiff;
      const btn = document.createElement('button');
      btn.className = 'ss2-diff-btn' + (isActive ? ' ss2-diff-btn--active' : '');
      btn.style.setProperty('--diff-color', dm.color);
      btn.dataset.diff = dm.key;
      btn.innerHTML = `
        <span class="ss2-diff-label">${dm.label}</span>
        <span class="ss2-diff-lv">${lv}</span>
        <span class="ss2-diff-notes">${noteCount} notes</span>
      `;
      btn.addEventListener('click', () => {
        selectedDiff = dm.key;
        updateDetail();
      });
      diffsEl.appendChild(btn);
    }

    // Highlight active list item
    listEl.querySelectorAll('.ss2-item').forEach((el, i) => {
      el.classList.toggle('ss2-item--active', i === selectedIndex);
    });

    // Scroll active item into view
    const activeItem = listEl.querySelector('.ss2-item--active');
    if (activeItem) activeItem.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  // Always detach the keyboard handler before leaving this screen, whichever
  // control triggers the transition; otherwise Enter/arrows would keep
  // acting on this (hidden) screen during gameplay. The flag also guards
  // against double entry (e.g. Enter + click).
  let left = false;
  const leave = (next: () => void) => {
    if (left) return;
    left = true;
    window.removeEventListener('keydown', keyHandler);
    next();
  };

  const selectCurrent = () => {
    const group = groups[selectedIndex];
    if (!group) return;
    const entry = group.entries[selectedDiff] || Object.values(group.entries)[0];
    if (entry) leave(() => onSelect(entry));
  };

  // Keyboard navigation
  const keyHandler = (e: KeyboardEvent) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      selectedIndex = Math.max(0, selectedIndex - 1);
      updateDetail();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      selectedIndex = Math.min(groups.length - 1, selectedIndex + 1);
      updateDetail();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const avail = DIFF_META.filter(d => groups[selectedIndex]?.entries[d.key]);
      const ci = avail.findIndex(d => d.key === selectedDiff);
      if (ci > 0) { selectedDiff = avail[ci - 1].key; updateDetail(); }
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      const avail = DIFF_META.filter(d => groups[selectedIndex]?.entries[d.key]);
      const ci = avail.findIndex(d => d.key === selectedDiff);
      if (ci < avail.length - 1) { selectedDiff = avail[ci + 1].key; updateDetail(); }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      selectCurrent();
    } else if (e.key === 'Escape') {
      leave(() => onBack?.());
    }
  };
  window.addEventListener('keydown', keyHandler);

  // Click song list item
  listEl.addEventListener('click', (e) => {
    const item = (e.target as HTMLElement).closest('.ss2-item') as HTMLElement;
    if (!item) return;
    selectedIndex = parseInt(item.dataset.idx || '0');
    updateDetail();
  });

  // Play button
  container.querySelector('#ss2-play')!.addEventListener('click', selectCurrent);

  // Custom load (the caller re-renders this screen afterwards, including on
  // cancel, so detaching here does not leave a dead screen behind)
  container.querySelector('#ss2-custom')?.addEventListener('click', () => leave(onCustomLoad));

  // Back
  container.querySelector('#ss2-back')?.addEventListener('click', () => leave(() => onBack?.()));

  // Retry loading the song list (the caller re-renders this screen)
  container.querySelector('#ss2-retry')?.addEventListener('click', () => leave(() => status?.onRetry?.()));

  // Initial render
  updateDetail();
}

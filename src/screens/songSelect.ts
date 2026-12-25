import type { Beatmap } from '../engine/types';
import { keyConfig, type DifficultyOption } from '../engine/keyConfig';
import { getMusicVolume } from '../engine/musicVolume';
import './songSelect.css';

export interface SongEntry {
  beatmap: Beatmap;
  audioBuffer?: AudioBuffer;
  previewFile?: File;
}

/** A song grouped by audio file, with entries per difficulty. */
interface SongGroup {
  title: string;
  artist: string;
  audioFile: string;
  bpm: number;
  entries: Record<string, SongEntry>; // key = 'EASY' | 'NORMAL' | 'HARD'
}

const motifs = ['✦', '◈', '✺', '☾', '✿', '☀', '❋', '◉', '↗', '♬', '⚡', '✧'];

function renderArtwork(element: HTMLElement, group: SongGroup): void {
  let hash = 0;
  for (const character of group.audioFile) {
    hash = (Math.imul(hash, 31) + character.codePointAt(0)!) >>> 0;
  }
  const hue = hash % 360;
  const title = group.title.normalize('NFKC').trim();
  const words = title.split(/[\s._-]+/);
  const initials = words.length > 1
    ? words.slice(0, 2).map(word => Array.from(word)[0]).join('')
    : Array.from(title).slice(0, 2).join('');

  element.style.setProperty('--cover-hue', String(hue));
  element.style.setProperty('--cover-accent', String((hue + 52 + hash % 57) % 360));
  element.style.setProperty('--cover-angle', `${25 + hash % 130}deg`);
  element.dataset.pattern = String(hash % 3);
  const motif = document.createElement('span');
  motif.className = 'song-cover-motif';
  motif.textContent = motifs[hash % motifs.length];
  const mark = document.createElement('span');
  mark.className = 'song-cover-mark';
  mark.textContent = initials.toLocaleUpperCase();
  element.replaceChildren(motif, mark);
}

/** Estimate a difficulty level (1-20) from note count & BPM */
function estimateLevel(entry: SongEntry): number {
  const { notes } = entry.beatmap;
  const duration = notes.reduce((end, note) => Math.max(end, note.time + (note.duration ?? 0)), 0);
  const nps = notes.length / Math.max(duration / 1000, 10);
  const level = Math.round(1 + (nps / 8) * 19);
  return Math.max(1, Math.min(20, level));
}

function groupSongs(songs: SongEntry[]): SongGroup[] {
  const map = new Map<string, SongGroup>();
  for (const entry of songs) {
    const key = entry.previewFile ? `custom:${map.size}:${entry.previewFile.name}` : entry.beatmap.audioFile;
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
    max = Math.max(max, estimateLevel(entry));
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
  previous: SongEntry | null,
  onBack?: () => void,
): void {
  const groups = groupSongs(songs);
  let selectedIndex = Math.max(0, groups.findIndex(group =>
    Object.values(group.entries).some(entry => previous?.previewFile
      ? entry.previewFile === previous.previewFile
      : entry.beatmap.audioFile === previous?.beatmap.audioFile)));
  let selectedDiff: DifficultyOption = keyConfig.defaultDifficulty || 'HARD';

  if (previous) selectedDiff = previous.beatmap.difficulty as DifficultyOption;

  container.innerHTML = `
    <div class="screen ss2">
      <header class="ss2-header">
        ${onBack ? '<button class="ss2-back" id="ss2-back" aria-label="タイトルに戻る">←</button>' : ''}
        <h1>楽曲選択</h1>
        <button class="ss2-footer-btn" id="ss2-custom">＋ カスタム譜面</button>
      </header>
      <section class="ss2-left" aria-label="楽曲一覧">
        <div class="ss2-filters">
          <input id="ss2-search" type="search" placeholder="曲名・アーティストで検索" aria-label="曲名・アーティストで検索">
          <span class="ss2-count" role="status"></span>
        </div>
        <div class="ss2-list" id="ss2-list"></div>
      </section>

      <section class="ss2-right" id="ss2-right" aria-label="選択中の楽曲">
        <div class="ss2-detail-top">
          <div class="ss2-jacket song-cover" id="ss2-jacket" aria-hidden="true"></div>
          <div class="ss2-track">
            <h2 id="ss2-title"></h2>
            <p id="ss2-artist"></p>
            <div class="ss2-meta" id="ss2-meta"></div>
            <button class="ss2-preview" id="ss2-preview">▶ 試聴</button>
          </div>
        </div>
        <div class="ss2-detail-bottom">
          <div class="ss2-diffs" id="ss2-diffs" aria-label="難易度"></div>
          <button class="ss2-play-btn" id="ss2-play">ライブ開始 <span aria-hidden="true">▶</span></button>
        </div>
        <div class="play-guide">長押しは帯の最後まで · ◆ は上にスワイプ（PCはキーを押す）</div>
      </section>
      <p class="ss2-empty" hidden>該当する楽曲がありません</p>
    </div>
  `;

  const listEl = container.querySelector<HTMLElement>('#ss2-list')!;
  const search = container.querySelector<HTMLInputElement>('#ss2-search')!;
  const detail = container.querySelector<HTMLElement>('#ss2-right')!;
  const empty = container.querySelector<HTMLElement>('.ss2-empty')!;
  const previewButton = container.querySelector<HTMLButtonElement>('#ss2-preview')!;
  let preview: HTMLAudioElement | null = null;
  let previewUrl: string | undefined;
  let previewTimer: ReturnType<typeof setTimeout> | undefined;
  let visibleItems: HTMLButtonElement[] = [];

  function stopPreview(): void {
    const audio = preview;
    preview = null;
    audio?.pause();
    if (audio) {
      audio.removeAttribute('src');
      audio.load();
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = undefined;
    clearTimeout(previewTimer);
    previewButton.textContent = '▶ 試聴';
  }

  const items = groups.map((group, idx) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'ss2-item';
    item.dataset.idx = String(idx);
    item.innerHTML = `
      <span class="ss2-item-art song-cover" aria-hidden="true"></span>
      <span class="ss2-item-info">
        <span class="ss2-item-title"></span>
        <span class="ss2-item-artist"></span>
      </span>
      <span class="ss2-item-bpm"></span>
      <span class="ss2-item-lv"></span>
    `;
    renderArtwork(item.querySelector('.song-cover')!, group);
    item.querySelector('.ss2-item-title')!.textContent = group.title;
    item.querySelector('.ss2-item-artist')!.textContent = group.artist;
    item.querySelector('.ss2-item-bpm')!.textContent = `${group.bpm} BPM`;
    item.querySelector('.ss2-item-lv')!.textContent = `Lv. ${getMaxLevel(group)}`;
    listEl.appendChild(item);
    return item;
  });

  function updateDetail(): void {
    const group = groups[selectedIndex];
    detail.hidden = !group;
    empty.hidden = Boolean(group);
    if (!group) return;

    renderArtwork(container.querySelector('#ss2-jacket')!, group);
    container.querySelector('#ss2-title')!.textContent = group.title;
    container.querySelector('#ss2-artist')!.textContent = group.artist;

    container.querySelector('#ss2-meta')!.textContent = `${group.bpm} BPM`;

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
      const lv = estimateLevel(entry);
      const noteCount = entry.beatmap.notes.length;
      const isActive = dm.key === selectedDiff;
      const btn = document.createElement('button');
      btn.className = 'ss2-diff-btn' + (isActive ? ' ss2-diff-btn--active' : '');
      btn.style.setProperty('--diff-color', dm.color);
      btn.setAttribute('aria-pressed', String(isActive));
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

    items.forEach((item, index) => {
      item.classList.toggle('ss2-item--active', index === selectedIndex);
      item.setAttribute('aria-pressed', String(index === selectedIndex));
    });
    items[selectedIndex]?.scrollIntoView({ block: 'nearest' });
  }

  function choose(index: number): void {
    if (index !== selectedIndex) stopPreview();
    selectedIndex = index;
    updateDetail();
  }

  function applySearch(): void {
    const terms = search.value.normalize('NFKC').toLocaleLowerCase().trim().split(/\s+/);
    visibleItems = items.filter((item, index) => {
      const { title, artist } = groups[index];
      const haystack = `${title} ${artist}`.normalize('NFKC').toLocaleLowerCase();
      item.hidden = !terms.every(term => haystack.includes(term));
      return !item.hidden;
    });
    container.querySelector('.ss2-count')!.textContent = `${visibleItems.length} 曲`;
    if (!items[selectedIndex] || items[selectedIndex].hidden) {
      choose(Number(visibleItems[0]?.dataset.idx ?? -1));
    } else {
      updateDetail();
    }
  }

  search.addEventListener('input', applySearch);
  previewButton.addEventListener('click', async () => {
    if (preview) {
      stopPreview();
      return;
    }
    const group = groups[selectedIndex];
    if (!group) return;
    const custom = Object.values(group.entries)[0]?.previewFile;
    const objectUrl = custom ? URL.createObjectURL(custom) : undefined;
    previewUrl = objectUrl;
    const audio = new Audio(objectUrl ?? group.audioFile);
    preview = audio;
    audio.volume = getMusicVolume() / 100;
    audio.addEventListener('ended', () => {
      if (preview === audio) stopPreview();
    }, { once: true });
    previewButton.textContent = '■ 試聴を停止';
    try {
      await audio.play();
      if (preview === audio) previewTimer = setTimeout(stopPreview, 15000);
    } catch {
      if (preview !== audio) return;
      stopPreview();
      previewButton.textContent = '試聴を再試行';
    }
  });

  // Always detach the keyboard handler before leaving this screen, whichever
  // control triggers the transition; otherwise Enter/arrows would keep
  // acting on this (hidden) screen during gameplay. The flag also guards
  // against double entry (e.g. Enter + click).
  let left = false;
  const leave = (next: () => void) => {
    if (left) return;
    left = true;
    stopPreview();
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
    if (e.target === search || e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'Enter' && (e.repeat || e.target instanceof HTMLButtonElement)) return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const current = visibleItems.indexOf(items[selectedIndex]);
      const next = Math.max(0, Math.min(visibleItems.length - 1,
        current + (e.key === 'ArrowDown' ? 1 : -1)));
      if (visibleItems[next]) choose(Number(visibleItems[next].dataset.idx));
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
    } else if (e.key === 'Escape' && onBack) {
      leave(onBack);
    }
  };
  window.addEventListener('keydown', keyHandler);

  // Click song list item
  listEl.addEventListener('click', (e) => {
    const item = (e.target as HTMLElement).closest('.ss2-item') as HTMLElement;
    if (!item) return;
    choose(Number(item.dataset.idx));
  });

  // Play button
  container.querySelector('#ss2-play')!.addEventListener('click', selectCurrent);

  // Custom load (the caller re-renders this screen afterwards, including on
  // cancel, so detaching here does not leave a dead screen behind)
  container.querySelector('#ss2-custom')?.addEventListener('click', () => leave(onCustomLoad));

  // Back
  container.querySelector('#ss2-back')?.addEventListener('click', () => leave(() => onBack?.()));

  applySearch();
}

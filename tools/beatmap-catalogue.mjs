import { readFileSync, statSync } from 'node:fs';

const publicRoot = new URL('../public/', import.meta.url);

function readJson(path) {
  return JSON.parse(readFileSync(new URL(path, publicRoot), 'utf8'));
}

export function buildCatalogue() {
  const errors = [];
  const entries = [];
  for (const song of readJson('beatmaps/songlist.json')) {
    for (const [difficulty, path] of Object.entries(song)) {
      const { notes, ...beatmap } = readJson(path);
      if (!notes.length || beatmap.difficulty !== difficulty.toUpperCase()) {
        errors.push(`${path}: empty chart or mismatched difficulty`);
      }
      if (!statSync(new URL(beatmap.audioFile, publicRoot), { throwIfNoEntry: false })?.isFile()) {
        errors.push(`${path}: missing audio ${beatmap.audioFile}`);
      }
      let end = 0;
      for (const lanes of [6, 7]) {
        const occupiedUntil = Array(lanes).fill(-1);
        for (const note of [...notes].sort((a, b) => a.time - b.time)) {
          const lane = Math.min(note.lane, lanes - 1);
          const tail = note.time + (note.type === 'hold' ? note.duration : 0);
          if (!Number.isInteger(note.lane) || note.lane < 0 || note.lane > 6 ||
              !Number.isFinite(tail) || !Number.isFinite(note.time) || note.time < 0 ||
              (note.type === 'hold' && tail <= note.time)) {
            errors.push(`${path}: invalid note at ${note.time} ms`);
            continue;
          }
          if (note.time <= occupiedUntil[lane]) {
            errors.push(`${path}: collision at ${note.time} ms in lane ${lane + 1} (${lanes} lanes)`);
          }
          occupiedUntil[lane] = Math.max(occupiedUntil[lane], tail);
          end = Math.max(end, tail);
        }
      }
      entries.push({ path, beatmap, count: notes.length, end });
    }
  }
  if (errors.length) throw new Error(`Beatmap validation failed:\n${[...new Set(errors)].join('\n')}`);
  return entries;
}

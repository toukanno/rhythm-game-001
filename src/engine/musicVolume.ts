const storageKey = 'rhythmMusicVolume';
export const defaultMusicVolume = 70;

export function getMusicVolume(): number {
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved !== null && /^\d{1,3}$/.test(saved) && Number(saved) <= 100) {
      return Number(saved);
    }
  } catch { /* Storage may be unavailable. */ }
  return defaultMusicVolume;
}

export function setMusicVolume(volume: number): void {
  try {
    localStorage.setItem(storageKey, String(volume));
  } catch { /* The current game can still adjust its gain. */ }
}

export function renderMusicVolumeControl(): string {
  const volume = getMusicVolume();
  return `
    <label for="music-volume">楽曲音量</label>
    <div class="offset-control">
      <input id="music-volume" type="range" min="0" max="100" step="1" value="${volume}" aria-valuetext="${volume}%" />
      <output class="offset-value" for="music-volume">${volume}%</output>
    </div>`;
}

export function bindMusicVolumeControl(container: HTMLElement, onChange?: (volume: number) => void): void {
  const slider = container.querySelector<HTMLInputElement>('#music-volume')!;
  const output = container.querySelector<HTMLOutputElement>('output[for="music-volume"]')!;
  slider.addEventListener('input', () => {
    const volume = slider.valueAsNumber;
    setMusicVolume(volume);
    output.value = `${volume}%`;
    slider.setAttribute('aria-valuetext', output.value);
    onChange?.(volume / 100);
  });
}

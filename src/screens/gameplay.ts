/**
 * Gameplay screen with canvas, pause button, and pause modal overlay.
 */
export function renderGameplayScreen(container: HTMLElement): {
  canvas: HTMLCanvasElement;
  showPause: () => void;
  hidePause: () => void;
  onResume: (cb: () => void) => void;
  onQuitToSelect: (cb: () => void) => void;
  onQuitToTitle: (cb: () => void) => void;
  setLoading: (loading: boolean) => void;
  showError: (message: string, onRetry: () => void, onBack: () => void) => void;
  destroy: () => void;
} {
  container.innerHTML = `
    <div class="screen gameplay-screen">
      <canvas id="game-canvas"></canvas>
      <button class="btn-pause-icon" id="btn-pause">❚❚</button>

      <div class="pause-overlay" id="loading-overlay" style="display:none">
        <div class="pause-modal">
          <h2 class="pause-title">読み込み中…</h2>
        </div>
      </div>

      <div class="pause-overlay" id="error-overlay" style="display:none">
        <div class="pause-modal">
          <h2 class="pause-title">読み込みに失敗しました</h2>
          <p class="load-error-message" id="load-error-message"></p>
          <div class="pause-actions">
            <button class="btn btn-primary pause-btn" id="btn-error-retry">もう一度試す</button>
            <button class="btn btn-secondary pause-btn" id="btn-error-back">曲選択に戻る</button>
          </div>
        </div>
      </div>

      <div class="pause-overlay" id="pause-overlay" style="display:none">
        <div class="pause-modal">
          <h2 class="pause-title">一時停止</h2>
          <div class="pause-actions">
            <button class="btn btn-primary pause-btn" id="btn-resume">つづける</button>
            <button class="btn btn-secondary pause-btn" id="btn-quit-select">曲選択に戻る</button>
            <button class="btn btn-secondary pause-btn" id="btn-quit-title">やめる</button>
          </div>
        </div>
      </div>
    </div>
  `;

  const canvas = container.querySelector('#game-canvas') as HTMLCanvasElement;
  const gameplayDiv = container.querySelector('.gameplay-screen') as HTMLElement;
  const overlay = container.querySelector('#pause-overlay') as HTMLElement;
  const loadingOverlay = container.querySelector('#loading-overlay') as HTMLElement;
  const errorOverlay = container.querySelector('#error-overlay') as HTMLElement;

  const resize = () => {
    canvas.style.width = `${gameplayDiv.clientWidth}px`;
    canvas.style.height = `${gameplayDiv.clientHeight}px`;
  };
  resize();
  window.addEventListener('resize', resize);

  let resumeCb: (() => void) | null = null;
  let quitSelectCb: (() => void) | null = null;
  let quitTitleCb: (() => void) | null = null;
  let errorRetryCb: (() => void) | null = null;
  let errorBackCb: (() => void) | null = null;

  container.querySelector('#btn-resume')?.addEventListener('click', () => resumeCb?.());
  container.querySelector('#btn-quit-select')?.addEventListener('click', () => quitSelectCb?.());
  container.querySelector('#btn-quit-title')?.addEventListener('click', () => quitTitleCb?.());
  container.querySelector('#btn-error-retry')?.addEventListener('click', () => errorRetryCb?.());
  container.querySelector('#btn-error-back')?.addEventListener('click', () => errorBackCb?.());

  return {
    canvas,
    showPause: () => { overlay.style.display = 'flex'; },
    hidePause: () => { overlay.style.display = 'none'; },
    onResume: (cb) => { resumeCb = cb; },
    onQuitToSelect: (cb) => { quitSelectCb = cb; },
    onQuitToTitle: (cb) => { quitTitleCb = cb; },
    // Shown while the beatmap/audio is loading so the player is not left
    // staring at a dead canvas (issue #10). Covers the pause button too.
    setLoading: (loading) => { loadingOverlay.style.display = loading ? 'flex' : 'none'; },
    // Terminal load failure: explain what happened and offer a way back
    // instead of trapping the player on an unresponsive screen.
    showError: (message, onRetry, onBack) => {
      loadingOverlay.style.display = 'none';
      // The message can contain a URL from the beatmap, so assign it via
      // textContent instead of interpolating into innerHTML.
      container.querySelector('#load-error-message')!.textContent = message;
      errorRetryCb = onRetry;
      errorBackCb = onBack;
      errorOverlay.style.display = 'flex';
    },
    // Detach the window resize listener; call when leaving this screen so
    // handlers do not accumulate across plays.
    destroy: () => { window.removeEventListener('resize', resize); },
  };
}

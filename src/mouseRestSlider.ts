import { DEFAULT_MOUSE_REST_SECONDS, MOUSE_REST_NEVER_SECONDS, normalizeMouseRestSeconds } from './mouseRest';

export function bindMouseRestSlider(save: (seconds: number) => void) {
  const slider = document.getElementById('mouse-rest-slider') as HTMLInputElement | null;
  const valueBtn = document.getElementById('mouse-rest-value') as HTMLButtonElement | null;
  const neverBtn = document.getElementById('mouse-rest-never') as HTMLButtonElement | null;
  let savedSeconds = DEFAULT_MOUSE_REST_SECONDS;
  let lastTimedSeconds = DEFAULT_MOUSE_REST_SECONDS;
  let dragging = false;

  const fill = (seconds: number) =>
    `${((seconds - Number(slider?.min ?? 0.5)) / (Number(slider?.max ?? 30) - Number(slider?.min ?? 0.5))) * 100}%`;

  const render = (seconds: number) => {
    const never = seconds === MOUSE_REST_NEVER_SECONDS;
    if (slider) {
      slider.disabled = never;
      slider.value = String(never ? lastTimedSeconds : seconds);
      slider.style.setProperty('--pct', never ? '100%' : fill(seconds));
      slider.setAttribute('aria-valuetext', never ? '永不站立' : `${seconds} 秒`);
    }
    if (valueBtn) valueBtn.textContent = never ? '永不' : `${seconds} 秒`;
    neverBtn?.classList.toggle('active', never);
    neverBtn?.setAttribute('aria-pressed', String(never));
  };

  if (slider) {
    slider.addEventListener('pointerdown', () => { dragging = true; });
    slider.addEventListener('pointerup', () => { dragging = false; });
    slider.addEventListener('pointercancel', () => {
      dragging = false;
      render(savedSeconds);
    });
    slider.addEventListener('input', () => {
      const seconds = normalizeMouseRestSeconds(slider.valueAsNumber);
      if (slider.valueAsNumber > 0) lastTimedSeconds = seconds;
      render(seconds);
    });
    slider.addEventListener('change', () => {
      dragging = false;
      save(normalizeMouseRestSeconds(slider.valueAsNumber));
    });
  }
  valueBtn?.addEventListener('click', () => {
    lastTimedSeconds = DEFAULT_MOUSE_REST_SECONDS;
    render(DEFAULT_MOUSE_REST_SECONDS);
    save(DEFAULT_MOUSE_REST_SECONDS);
  });
  neverBtn?.addEventListener('click', () => {
    save(savedSeconds === MOUSE_REST_NEVER_SECONDS ? lastTimedSeconds : MOUSE_REST_NEVER_SECONDS);
  });

  return (value: number | undefined) => {
    savedSeconds = normalizeMouseRestSeconds(value);
    if (savedSeconds !== MOUSE_REST_NEVER_SECONDS) lastTimedSeconds = savedSeconds;
    if (!dragging) render(savedSeconds);
  };
}

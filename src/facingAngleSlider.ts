import { normalizeFacingAngle } from './facingAngle';

export function bindFacingAngleSlider(preview: (angle: number) => void, save: (angle: number) => void) {
  const slider = document.getElementById('facing-angle-slider') as HTMLInputElement;
  const reset = document.getElementById('facing-angle-value') as HTMLButtonElement;
  let savedAngle = 0;
  let dragging = false;

  const render = (angle: number) => {
    slider.value = String(angle);
    slider.style.setProperty('--pct', `${(angle + 45) / 90 * 100}%`);
    slider.setAttribute('aria-valuetext', angle === 0 ? '正面' : `${angle < 0 ? '左转' : '右转'} ${Math.abs(angle)}°`);
    reset.textContent = `${angle > 0 ? '+' : ''}${angle}°`;
  };

  slider.addEventListener('pointerdown', () => { dragging = true; });
  slider.addEventListener('pointerup', () => { dragging = false; });
  slider.addEventListener('pointercancel', () => {
    dragging = false;
    render(savedAngle);
    preview(savedAngle);
  });
  slider.addEventListener('input', () => {
    const angle = slider.valueAsNumber;
    render(angle);
    preview(angle);
  });
  slider.addEventListener('change', () => {
    dragging = false;
    save(slider.valueAsNumber);
  });
  reset.addEventListener('click', () => {
    render(0);
    save(0);
  });

  return (value: number | undefined) => {
    savedAngle = normalizeFacingAngle(value);
    if (!dragging) render(savedAngle);
  };
}

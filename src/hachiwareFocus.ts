export const DEFAULT_HACHIWARE_FOCUS_TONGUE_CHANCE = 0.2;

export function normalizeHachiwareFocusTongueChance(chance: number | undefined): number {
  return typeof chance === 'number' && Number.isFinite(chance)
    ? Math.max(0, Math.min(1, chance))
    : DEFAULT_HACHIWARE_FOCUS_TONGUE_CHANCE;
}

export function bindHachiwareFocusTongueSlider(save: (chance: number) => void) {
  const slider = document.querySelector<HTMLInputElement>('#focus-tongue-slider');
  const output = document.querySelector<HTMLOutputElement>('#focus-tongue-value');
  const showValue = (percent: number) => {
    const label = `${percent}%`;
    slider?.style.setProperty('--pct', label);
    slider?.setAttribute('aria-valuetext', label);
    if (output) output.value = label;
  };

  slider?.addEventListener('input', () => showValue(slider.valueAsNumber));
  slider?.addEventListener('change', () => save(slider.valueAsNumber / 100));

  return (chance: number | undefined) => {
    const percent = Math.round(normalizeHachiwareFocusTongueChance(chance) * 100);
    if (slider) slider.value = String(percent);
    showValue(percent);
  };
}

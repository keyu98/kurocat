import { invoke } from '@tauri-apps/api/core';

export async function toggleFeatherWand(button: HTMLButtonElement): Promise<void> {
  button.disabled = true;
  const label = button.querySelector('[data-wand-label]');
  if (label) label.textContent = '逗猫棒模式';
  try {
    await invoke('toggle_feather_wand');
  } catch (error) {
    if (label) label.textContent = '暂时无法打开逗猫棒';
    console.error(error);
  } finally {
    button.disabled = false;
  }
}

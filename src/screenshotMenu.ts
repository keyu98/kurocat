import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

interface ShortcutInfo {
  shortcut: string;
  warning: string | null;
}

export function bindScreenshotMenu(isMac: boolean): void {
  const controls = document.querySelector<HTMLElement>('#screenshot-controls')!;
  const start = document.querySelector<HTMLButtonElement>('#screenshot-start')!;
  const shortcut = document.querySelector<HTMLButtonElement>('#screenshot-shortcut')!;
  const hint = document.querySelector<HTMLElement>('#screenshot-hint')!;
  let info: ShortcutInfo | null = null;
  let recording = false;
  let busy = false;
  let readVersion = 0;

  function render(message = info?.warning ?? ''): void {
    controls.hidden = !info;
    shortcut.textContent = recording ? '请按组合键…' : info?.shortcut
      .replace('CommandOrControl', isMac ? '⌘' : 'Ctrl')
      .replace('Super', isMac ? '⌘' : 'Win')
      .replace(/(?:Key|Digit)([A-Z0-9])$/, '$1') ?? '';
    shortcut.setAttribute('aria-label', `更改截图快捷键（${shortcut.textContent}）`);
    shortcut.setAttribute('aria-pressed', String(recording));
    shortcut.disabled = busy;
    hint.textContent = message;
    hint.hidden = !message;
  }

  async function refresh(): Promise<void> {
    if (recording || busy) return;
    const version = ++readVersion;
    const latest = await invoke<ShortcutInfo | null>('get_screenshot_shortcut').catch(() => null);
    if (version !== readVersion || recording || busy) return;
    info = latest;
    render();
  }

  start.addEventListener('click', async () => {
    try {
      await invoke('take_screenshot');
    } catch (error) {
      render(String(error));
    }
  });

  shortcut.addEventListener('click', () => {
    recording = !recording;
    render(recording ? '按下新的组合键，Esc 取消' : undefined);
  });
  shortcut.addEventListener('blur', () => {
    if (!recording) return;
    recording = false;
    render();
  });
  shortcut.addEventListener('keydown', async (event) => {
    if (!recording || event.key === 'Tab') return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') {
      recording = false;
      render();
      return;
    }
    if (event.repeat || /^(Control|Shift|Alt|Meta)(Left|Right)$/.test(event.code)) return;
    const modifiers = [
      event.ctrlKey ? 'Ctrl' : '',
      event.altKey ? 'Alt' : '',
      event.shiftKey ? 'Shift' : '',
      event.metaKey ? 'Super' : '',
    ].filter(Boolean);
    if (!modifiers.length || !event.code) {
      render('请同时按住一个修饰键和另一个按键');
      return;
    }
    recording = false;
    busy = true;
    render();
    let message = '';
    try {
      info = await invoke<ShortcutInfo>('set_screenshot_shortcut', {
        shortcut: [...modifiers, event.code].join('+'),
      });
      message = '快捷键已保存';
    } catch (error) {
      message = String(error);
    } finally {
      busy = false;
      render(message);
    }
  });

  void Promise.all([
    listen('kuro-screenshot-shortcut', () => void refresh()),
    listen('kuro-menu-opened', () => void refresh()),
    listen('kuro-settings', () => void refresh()),
  ]).then(() => refresh()).catch(console.error);
}

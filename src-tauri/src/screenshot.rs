use crate::{close_context_menu, config, AppState};
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Listener, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

#[cfg_attr(not(any(windows, target_os = "macos")), allow(dead_code))]
pub(crate) mod picker;

#[cfg(target_os = "macos")]
mod macos_capture;
#[cfg(windows)]
mod windows_capture;

#[derive(Default)]
pub(crate) struct ScreenshotState {
    active: AtomicBool,
    binding: Mutex<Binding>,
    picker: picker::Picker,
}

#[derive(Default)]
struct Binding {
    requested: Option<String>,
    registered: Option<Shortcut>,
    warning: Option<String>,
}

#[derive(Clone, Serialize)]
pub(crate) struct ScreenshotShortcut {
    shortcut: String,
    warning: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(tag = "phase", rename_all = "camelCase")]
enum CaptureEvent {
    Selecting,
    Cancelled,
    Saved { path: String, copied: bool },
    Error { message: String },
}

#[cfg(windows)]
pub(crate) fn is_selecting(app: &AppHandle) -> bool {
    app.state::<AppState>()
        .screenshot
        .active
        .load(Ordering::Relaxed)
}

fn supported() -> bool {
    #[cfg(windows)]
    if crate::win_needs_win7_ulw() {
        return false;
    }
    config::INTERACTION_MODES && cfg!(any(windows, target_os = "macos"))
}

pub(crate) fn install_shortcuts(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    if !supported() {
        return builder;
    }
    builder.plugin(
        tauri_plugin_global_shortcut::Builder::new()
            .with_handler(|app, _, event| {
                if event.state == ShortcutState::Released
                    && !app.state::<AppState>().menu_open.load(Ordering::Relaxed)
                {
                    if let Err(message) = start(app) {
                        emit(app, CaptureEvent::Error { message });
                    }
                }
            })
            .build(),
    )
}

pub(crate) fn setup(app: &AppHandle) {
    if !supported() {
        return;
    }
    let schedule_sync = |app: AppHandle| {
        tauri::async_runtime::spawn_blocking(move || sync_binding(&app));
    };
    schedule_sync(app.clone());
    let handle = app.clone();
    app.listen("kuro-settings", move |_| schedule_sync(handle.clone()));
}

fn parse_shortcut(value: &str) -> Result<Shortcut, String> {
    let parsed: Shortcut = value.parse().map_err(|_| "无法识别快捷键".to_string())?;
    if parsed.mods.is_empty() {
        return Err("请同时按住 Ctrl、Shift、Alt 或系统键中的至少一个".into());
    }
    Ok(parsed)
}

// The worker serializes shortcut changes. The plugin dispatches OS registration to the app thread.
fn register(app: &AppHandle, binding: &mut Binding, next: Option<Shortcut>) -> Result<(), String> {
    let previous = binding.registered;
    if next == previous {
        return Ok(());
    }
    let keys = app.global_shortcut();
    if let Some(next) = next {
        keys.register(next)
            .map_err(|_| "快捷键注册失败，可能已被其他应用或系统占用".to_string())?;
    }
    if let Some(previous) = previous {
        if let Err(error) = keys.unregister(previous) {
            if let Some(next) = next {
                let _ = keys.unregister(next);
            }
            return Err(format!("无法释放原快捷键（{error}）"));
        }
    }
    binding.registered = next;
    Ok(())
}

fn sync_binding(app: &AppHandle) {
    let state = app.state::<AppState>();
    let mut binding = state.screenshot.binding.lock().unwrap();
    let requested = {
        let settings = state.settings.lock().unwrap();
        (settings.cat_breed == "hachiware").then(|| settings.screenshot_shortcut.clone())
    };
    if binding.requested == requested {
        return;
    }
    let result = requested
        .as_deref()
        .map(parse_shortcut)
        .transpose()
        .and_then(|key| register(app, &mut binding, key));
    binding.requested = requested;
    binding.warning = result.err();
    let _ = app.emit_to("menu", "kuro-screenshot-shortcut", ());
}

#[tauri::command]
pub(crate) async fn get_screenshot_shortcut(app: AppHandle) -> Option<ScreenshotShortcut> {
    if !supported() {
        return None;
    }
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let binding = state.screenshot.binding.lock().unwrap();
        let settings = state.settings.lock().unwrap();
        (settings.cat_breed == "hachiware").then(|| ScreenshotShortcut {
            shortcut: settings.screenshot_shortcut.clone(),
            warning: binding.warning.clone(),
        })
    })
    .await
    .ok()
    .flatten()
}

#[tauri::command]
pub(crate) async fn set_screenshot_shortcut(
    app: AppHandle,
    shortcut: String,
) -> Result<ScreenshotShortcut, String> {
    if !supported() {
        return Err("当前平台不支持小八截图".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let mut binding = state.screenshot.binding.lock().unwrap();
        if state.settings.lock().unwrap().cat_breed != "hachiware" {
            return Err("请先切换到小八外观".into());
        }
        let shortcut = shortcut.trim();
        let next = parse_shortcut(shortcut)?;
        let previous = binding.registered;
        register(&app, &mut binding, Some(next))?;
        let persisted = {
            let mut settings = state.settings.lock().unwrap();
            let mut updated = settings.clone();
            updated.screenshot_shortcut = shortcut.to_string();
            config::try_save_settings(&updated).map(|_| *settings = updated)
        };
        if let Err(error) = persisted {
            if let Err(rollback_error) = register(&app, &mut binding, previous) {
                binding.warning = Some(rollback_error);
            }
            return Err(format!("无法保存快捷键（{error}）"));
        }
        binding.requested = Some(shortcut.to_string());
        binding.warning = None;
        Ok(ScreenshotShortcut {
            shortcut: shortcut.to_string(),
            warning: None,
        })
    })
    .await
    .map_err(|error| error.to_string())?
}

fn emit(app: &AppHandle, event: CaptureEvent) {
    let _ = app.emit_to("main", "kuro-screenshot", event);
}

fn start(app: &AppHandle) -> Result<(), String> {
    if !supported() {
        return Err("当前平台不支持小八截图".into());
    }
    let state = app.state::<AppState>();
    if state.screenshot.active.load(Ordering::Acquire) {
        return Ok(());
    }
    if state.settings.lock().unwrap().cat_breed != "hachiware" {
        return Err("请先切换到小八外观".into());
    }
    if state.paused_guard.load(Ordering::Relaxed)
        || crate::input_hook::password_privacy_active()
        || crate::feather_wand::is_visible(app)
        || crate::fishing::is_visible(app)
    {
        return Err("请先退出隐私、暂停或桌面小游戏，再开始截图".into());
    }
    if state.screenshot.active.swap(true, Ordering::AcqRel) {
        return Ok(());
    }
    close_context_menu(app.clone());
    crate::clear_edge_peek(app.clone());
    emit(app, CaptureEvent::Selecting);
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let event = match capture(&handle) {
            Ok(Some(screenshot)) => CaptureEvent::Saved {
                path: screenshot.path,
                copied: screenshot.copied,
            },
            Ok(None) => CaptureEvent::Cancelled,
            Err(message) => CaptureEvent::Error { message },
        };
        #[cfg(any(windows, target_os = "macos"))]
        let saved = matches!(&event, CaptureEvent::Saved { .. });
        emit(&handle, event);
        #[cfg(any(windows, target_os = "macos"))]
        if saved {
            play_shutter();
        }
        handle
            .state::<AppState>()
            .screenshot
            .active
            .store(false, Ordering::Release);
    });
    Ok(())
}

struct SavedScreenshot {
    path: String,
    copied: bool,
}

#[cfg(any(windows, target_os = "macos"))]
fn capture(app: &AppHandle) -> Result<Option<SavedScreenshot>, String> {
    use std::{fs, time::SystemTime};

    let directory = app
        .path()
        .picture_dir()
        .map_err(|error| format!("无法打开系统图片目录（{error}）"))?
        .join("KuroCat");
    fs::create_dir_all(&directory).map_err(|error| format!("无法创建截图目录（{error}）"))?;
    let timestamp = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .map_err(|error| error.to_string())?
        .as_millis();
    let name = format!("Screenshot-{timestamp}-{}", std::process::id());
    let pending = directory.join(format!(".{name}.part.png"));
    let destination = directory.join(format!("{name}.png"));

    // Allow the pet to raise the camera before it becomes part of the frozen desktop.
    std::thread::sleep(std::time::Duration::from_millis(140));
    #[cfg(windows)]
    let frames =
        vec![windows_capture::freeze_desktop()
            .map_err(|error| format!("无法定格屏幕（{error}）"))?];
    #[cfg(target_os = "macos")]
    let frames = macos_capture::freeze_desktop(app)?;
    let Some((frame, area)) = picker::select(app, frames)? else {
        return Ok(None);
    };
    let result = (|| {
        picker::crop_frame(&frame.bytes, area)?
            .save(&pending)
            .map_err(|error| format!("截图保存失败（{error}）"))?;
        fs::rename(&pending, &destination).map_err(|error| format!("截图保存失败（{error}）"))?;
        let copied = match copy_screenshot(&destination) {
            Ok(()) => true,
            Err(error) => {
                eprintln!("[kurocat] screenshot clipboard: {error}");
                false
            }
        };
        Ok(Some(SavedScreenshot {
            path: destination.to_string_lossy().into_owned(),
            copied,
        }))
    })();
    let _ = fs::remove_file(pending);
    result
}

#[cfg(any(windows, target_os = "macos"))]
fn copy_screenshot(path: &std::path::Path) -> Result<(), Box<dyn std::error::Error>> {
    let image = tauri::image::Image::from_path(path)?;
    arboard::Clipboard::new()?.set_image(arboard::ImageData {
        width: image.width() as usize,
        height: image.height() as usize,
        bytes: std::borrow::Cow::Borrowed(image.rgba()),
    })?;
    Ok(())
}

#[cfg(any(windows, target_os = "macos"))]
fn play_shutter() {
    const RATE: u32 = 22_050;
    const FRAMES: u32 = RATE / 8;
    const SIZE: u32 = FRAMES * 2;
    let mut wav = Vec::with_capacity(44 + SIZE as usize);
    wav.extend_from_slice(b"RIFF");
    wav.extend_from_slice(&(36 + SIZE).to_le_bytes());
    wav.extend_from_slice(b"WAVEfmt ");
    wav.extend_from_slice(&16u32.to_le_bytes());
    wav.extend_from_slice(&[1, 0, 1, 0]); // PCM mono
    wav.extend_from_slice(&RATE.to_le_bytes());
    wav.extend_from_slice(&(RATE * 2).to_le_bytes());
    wav.extend_from_slice(&[2, 0, 16, 0]); // 16 bit samples
    wav.extend_from_slice(b"data");
    wav.extend_from_slice(&SIZE.to_le_bytes());
    let mut seed = 7u32;
    for i in 0..FRAMES {
        let t = f64::from(i) / f64::from(RATE);
        seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        let noise = f64::from(seed >> 16) / 32_768.0 - 1.0;
        let (decay, gain) = if t < 0.043 {
            (t, 1.0)
        } else {
            (t - 0.043, 0.58)
        };
        let tone = (decay * 1_650.0).sin() * 0.27;
        let sample = (noise * 0.73 + tone) * gain * (-decay * 145.0).exp();
        let sample = (sample * 22_000.0) as i16;
        wav.extend_from_slice(&sample.to_le_bytes());
    }
    #[cfg(windows)]
    windows_capture::play_shutter(&wav);
    #[cfg(target_os = "macos")]
    macos_capture::play_shutter(&wav);
}

#[cfg(not(any(windows, target_os = "macos")))]
fn capture(_: &AppHandle) -> Result<Option<SavedScreenshot>, String> {
    Err("当前平台不支持小八截图".into())
}

#[cfg(test)]
mod tests {
    use super::parse_shortcut;

    #[test]
    fn shortcut_requires_a_modifier_and_normalizes_aliases() {
        assert!(parse_shortcut("F9").is_err());
        assert!(parse_shortcut("Ctrl+").is_err());
        assert!(parse_shortcut("CommandOrControl+Shift+9").is_ok());
        assert_eq!(
            parse_shortcut("Control+Shift+Digit9").unwrap(),
            parse_shortcut("Shift+Ctrl+9").unwrap()
        );
    }
}

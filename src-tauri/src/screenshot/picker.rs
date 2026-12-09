use crate::AppState;
#[cfg(target_os = "macos")]
use objc2_foundation::NSRect;
use serde::Deserialize;
#[cfg(target_os = "macos")]
use std::collections::HashSet;
use std::sync::{mpsc, Arc, Mutex};
#[cfg(target_os = "macos")]
use std::time::{Duration, Instant};
use tauri::{ipc, Manager, WebviewWindow};
#[cfg(target_os = "macos")]
use tauri::{AppHandle, WebviewUrl, WebviewWindowBuilder};

#[derive(Default)]
pub(crate) struct Picker {
    session: Mutex<Option<Session>>,
}

pub(super) struct Frame {
    #[cfg(target_os = "macos")]
    pub(super) bounds: NSRect,
    pub(super) bytes: Vec<u8>,
}

#[derive(Clone, Copy, Deserialize)]
pub(crate) struct PixelRect {
    x: u32,
    y: u32,
    width: u32,
    height: u32,
}

enum Message {
    Ready(String, bool),
    Finished(String, Option<PixelRect>),
}

struct Session {
    frames: Vec<(String, Arc<Frame>)>,
    messages: mpsc::Sender<Message>,
}

impl Session {
    fn frame(&self, label: &str) -> Option<&Arc<Frame>> {
        self.frames
            .iter()
            .find_map(|(name, frame)| (name == label).then_some(frame))
    }
}

#[cfg(target_os = "macos")]
struct OpenPicker<'a> {
    picker: &'a Picker,
    windows: Vec<WebviewWindow>,
}

#[cfg(target_os = "macos")]
impl Drop for OpenPicker<'_> {
    fn drop(&mut self) {
        self.picker.session.lock().unwrap().take();
        for window in &self.windows {
            let _ = window.destroy();
        }
    }
}

#[tauri::command]
pub(crate) async fn screenshot_frame(window: WebviewWindow) -> Result<ipc::Response, String> {
    let state = window.state::<AppState>();
    let frame = state
        .screenshot
        .picker
        .session
        .lock()
        .unwrap()
        .as_ref()
        .and_then(|session| session.frame(window.label()))
        .cloned()
        .ok_or("找不到当前定格画面")?;
    Ok(ipc::Response::new(frame.bytes.clone()))
}

fn send(window: &WebviewWindow, message: Message) -> Result<(), String> {
    let state = window.state::<AppState>();
    let session = state.screenshot.picker.session.lock().unwrap();
    let current = session
        .as_ref()
        .filter(|session| session.frame(window.label()).is_some())
        .ok_or("截图选区已关闭")?;
    current
        .messages
        .send(message)
        .map_err(|_| "截图选区已关闭".into())
}

#[tauri::command]
pub(crate) fn screenshot_picker_ready(window: WebviewWindow, loaded: bool) -> Result<(), String> {
    send(&window, Message::Ready(window.label().into(), loaded))
}

#[tauri::command]
pub(crate) fn finish_screenshot_selection(
    window: WebviewWindow,
    area: Option<PixelRect>,
) -> Result<(), String> {
    send(&window, Message::Finished(window.label().into(), area))
}

#[cfg(target_os = "macos")]
pub(super) fn select(
    app: &AppHandle,
    frames: Vec<Frame>,
    on_shown: impl FnOnce() -> Result<(), String>,
) -> Result<Option<(Arc<Frame>, PixelRect)>, String> {
    use std::sync::atomic::{AtomicU64, Ordering};
    static NEXT_PICKER: AtomicU64 = AtomicU64::new(0);
    let id = NEXT_PICKER.fetch_add(1, Ordering::Relaxed);
    let frames: Vec<_> = frames
        .into_iter()
        .enumerate()
        .map(|(index, frame)| (format!("screenshot-picker-{id}-{index}"), Arc::new(frame)))
        .collect();
    let state = app.state::<AppState>();
    let picker = &state.screenshot.picker;
    let (sender, messages) = mpsc::channel();
    *picker.session.lock().unwrap() = Some(Session {
        frames: frames.clone(),
        messages: sender.clone(),
    });
    let mut open = OpenPicker {
        picker,
        windows: Vec::new(),
    };
    let mut create_windows = || -> tauri::Result<()> {
        for (label, frame) in &frames {
            // We are on the capture worker, outside the WebView/main thread.
            let window =
                WebviewWindowBuilder::new(app, label, WebviewUrl::App("screenshot.html".into()))
                    .title("区域截图")
                    .decorations(false)
                    .resizable(false)
                    .shadow(false)
                    .always_on_top(true)
                    .skip_taskbar(true)
                    .focused(false)
                    .visible(false)
                    .additional_browser_args("--autoplay-policy=no-user-gesture-required")
                    .build()?;
            open.windows.push(window.clone());
            let sender = sender.clone();
            let label = label.clone();
            window.on_window_event(move |event| {
                if matches!(event, tauri::WindowEvent::Destroyed) {
                    let _ = sender.send(Message::Finished(label.clone(), None));
                }
            });
            crate::macos_window::configure_fullscreen(&window, true);
            // Apply position and size in AppKit's point coordinates in one operation.
            crate::macos_window::set_screenshot_picker_frame(&window, frame.bounds)?;
        }
        Ok(())
    };
    create_windows().map_err(|error| format!("无法打开截图选区（{error}）"))?;
    drop(sender);

    let deadline = Instant::now() + Duration::from_secs(12);
    let mut ready = HashSet::new();
    while ready.len() < frames.len() {
        match messages.recv_timeout(deadline.saturating_duration_since(Instant::now())) {
            Ok(Message::Ready(label, true)) => {
                ready.insert(label);
            }
            Ok(Message::Ready(_, false)) => return Err("无法显示定格画面".into()),
            Ok(Message::Finished(_, _)) => return Ok(None),
            Err(_) => return Err("截图选区加载超时".into()),
        }
    }

    for window in &open.windows {
        window.show().map_err(|error| error.to_string())?;
    }
    if let Some(window) = open.windows.first() {
        let _ = window.set_focus();
    }
    on_shown()?;
    while let Ok(message) = messages.recv() {
        if let Message::Finished(label, area) = message {
            return match area {
                None => Ok(None),
                Some(area) => frames
                    .iter()
                    .find_map(|(name, frame)| (*name == label).then(|| (frame.clone(), area)))
                    .map(Some)
                    .ok_or_else(|| "找不到截图选区".into()),
            };
        }
    }
    Ok(None)
}

pub(super) fn crop_frame(bytes: &[u8], area: PixelRect) -> Result<image::DynamicImage, String> {
    let frame =
        image::load_from_memory(bytes).map_err(|error| format!("无法读取定格画面（{error}）"))?;
    if area.width < 2
        || area.height < 2
        || area
            .x
            .checked_add(area.width)
            .is_none_or(|right| right > frame.width())
        || area
            .y
            .checked_add(area.height)
            .is_none_or(|bottom| bottom > frame.height())
    {
        return Err("截图选区超出了定格画面".into());
    }
    Ok(frame.crop_imm(area.x, area.y, area.width, area.height))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crops_the_pixels_from_the_frozen_frame_and_rejects_invalid_rectangles() {
        let image = image::RgbImage::from_fn(8, 6, |x, y| image::Rgb([x as u8, y as u8, 0]));
        let mut bytes = std::io::Cursor::new(Vec::new());
        image.write_to(&mut bytes, image::ImageFormat::Png).unwrap();
        let area = PixelRect {
            x: 2,
            y: 1,
            width: 4,
            height: 3,
        };
        let cropped = crop_frame(bytes.get_ref(), area).unwrap().to_rgb8();
        assert_eq!(cropped.dimensions(), (4, 3));
        assert_eq!(cropped.get_pixel(0, 0).0, [2, 1, 0]);
        assert_eq!(cropped.get_pixel(3, 2).0, [5, 3, 0]);
        assert!(crop_frame(
            bytes.get_ref(),
            PixelRect {
                width: u32::MAX,
                ..area
            }
        )
        .is_err());
        assert!(crop_frame(bytes.get_ref(), PixelRect { y: 4, ..area }).is_err());
        assert!(crop_frame(bytes.get_ref(), PixelRect { width: 1, ..area }).is_err());
    }
}

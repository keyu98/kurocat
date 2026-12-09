use block2::RcBlock;
use libloading::os::unix::Library;
use objc2::MainThreadMarker;
use objc2_app_kit::NSScreen;
use objc2_core_graphics::{
    CGDisplayStream, CGDisplayStreamFrameAvailableHandler, CGError, CGGetActiveDisplayList,
    CGMainDisplayID,
};
use objc2_foundation::NSRect;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::time::Duration;
use std::{fs, io::Write, process::Command};
use tauri::AppHandle;

use super::picker::Frame;

const PERMISSION_REQUIRED: &str =
    "请在「系统设置 → 隐私与安全性」中允许小八录制屏幕，再按截图快捷键";

pub(super) fn ensure_permission() -> Result<(), String> {
    static REQUESTED: AtomicBool = AtomicBool::new(false);

    if objc2::available!(macos = 11.0) {
        // Resolve these symbols at runtime because Catalina does not export them.
        type AccessFn = unsafe extern "C" fn() -> bool;
        let symbols = Library::this();
        if unsafe { symbols.get::<AccessFn>(b"CGPreflightScreenCaptureAccess") }
            .is_ok_and(|preflight| unsafe { preflight() })
        {
            return Ok(());
        }
        if !REQUESTED.swap(true, Ordering::AcqRel) {
            if let Ok(request) = unsafe { symbols.get::<AccessFn>(b"CGRequestScreenCaptureAccess") }
            {
                unsafe { request() };
            }
        }
    } else if catalina_screen_capture_access() {
        return Ok(());
    }
    Err(PERMISSION_REQUIRED.into())
}

fn catalina_screen_capture_access() -> bool {
    // Catalina checks permission when creating a display stream. Never start it or read pixels.
    let callback = RcBlock::new(|_, _, _, _| {});
    let handler: CGDisplayStreamFrameAvailableHandler = RcBlock::as_ptr(&callback);
    let bgra = i32::from_be_bytes(*b"BGRA");
    #[allow(deprecated)]
    unsafe {
        CGDisplayStream::new(CGMainDisplayID(), 1, 1, bgra, None, handler).is_some()
    }
}

#[derive(Clone, Copy, PartialEq)]
struct Display {
    id: u32,
    bounds: NSRect,
    scale: f64,
}

fn active_displays() -> Result<Vec<Display>, String> {
    let mtm = MainThreadMarker::new().ok_or("无法读取显示器布局")?;
    let mut count = 0;
    // A null buffer asks Core Graphics for the count. The second call fills that many IDs.
    let status = unsafe { CGGetActiveDisplayList(0, std::ptr::null_mut(), &mut count) };
    if status != CGError::Success || count == 0 {
        return Err("找不到可截图的显示器".into());
    }
    let mut ids = vec![0; count as usize];
    let status = unsafe { CGGetActiveDisplayList(count, ids.as_mut_ptr(), &mut count) };
    if status != CGError::Success || count == 0 {
        return Err("找不到可截图的显示器".into());
    }
    ids.truncate(count as usize);

    // Keep the capture file order from Core Graphics and match each file to its AppKit screen.
    let screens: Vec<_> = NSScreen::screens(mtm)
        .iter()
        .filter_map(|screen| {
            Some(Display {
                id: crate::macos_window::screen_number(&screen)?,
                bounds: screen.frame(),
                scale: screen.backingScaleFactor(),
            })
        })
        .collect();
    ids.into_iter()
        .map(|id| {
            screens
                .iter()
                .find(|screen| screen.id == id)
                .copied()
                .ok_or_else(|| "显示器布局已变化，请重新截图".into())
        })
        .collect()
}

fn display_layout(app: &AppHandle) -> Result<Vec<Display>, String> {
    let (sender, receiver) = mpsc::sync_channel(1);
    app.run_on_main_thread(move || {
        let _ = sender.send(active_displays());
    })
    .map_err(|error| error.to_string())?;
    receiver
        .recv_timeout(Duration::from_secs(5))
        .map_err(|error| format!("无法读取显示器布局（{error}）"))?
}

pub(super) fn freeze_desktop(app: &AppHandle) -> Result<Vec<Frame>, String> {
    let displays = display_layout(app)?;
    let temporary = tempfile::tempdir().map_err(|error| error.to_string())?;
    let files: Vec<_> = (0..displays.len())
        .map(|index| temporary.path().join(format!("display-{index}.png")))
        .collect();
    let result = Command::new("/usr/sbin/screencapture")
        .args(["-x", "-t", "png"])
        .args(&files)
        .output()
        .map_err(|error| format!("无法打开系统截图工具（{error}）"))?;
    if !result.status.success() || files.iter().any(|path| !path.is_file()) {
        eprintln!(
            "[kurocat] screencapture: {}",
            String::from_utf8_lossy(&result.stderr).trim()
        );
        return Err("无法定格屏幕。请检查「隐私与安全性」中的屏幕录制权限".into());
    }
    if display_layout(app)? != displays {
        return Err("显示器布局已变化，请重新截图".into());
    }
    displays
        .into_iter()
        .zip(files)
        .map(|(display, path)| {
            let bytes = fs::read(path).map_err(|error| format!("无法读取定格画面（{error}）"))?;
            Ok(Frame {
                bounds: display.bounds,
                bytes,
            })
        })
        .collect()
}

pub(super) fn play_shutter(wav: &[u8]) {
    let result = (|| {
        let mut audio = tempfile::Builder::new().suffix(".wav").tempfile()?;
        audio.write_all(wav)?;
        Command::new("/usr/bin/afplay").arg(audio.path()).status()
    })();
    if let Err(error) = result {
        eprintln!("[kurocat] screenshot shutter: {error}");
    }
}

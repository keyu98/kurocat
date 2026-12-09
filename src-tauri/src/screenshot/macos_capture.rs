use std::{fs, io::Write, process::Command};
use tauri::{AppHandle, LogicalPosition, LogicalSize};

use super::picker::Frame;

pub(super) fn freeze_desktop(app: &AppHandle) -> Result<Vec<Frame>, String> {
    fn display_bounds(
        app: &AppHandle,
    ) -> tauri::Result<Vec<(LogicalPosition<f64>, LogicalSize<f64>)>> {
        // Tao enumerates Core Graphics' active display list, also used by screencapture.
        Ok(app
            .available_monitors()?
            .iter()
            .map(|monitor| {
                let scale = monitor.scale_factor();
                (
                    monitor.position().to_logical(scale),
                    monitor.size().to_logical(scale),
                )
            })
            .collect())
    }

    let bounds = display_bounds(app).map_err(|error| error.to_string())?;
    if bounds.is_empty() {
        return Err("找不到可截图的显示器".into());
    }
    let temporary = tempfile::tempdir().map_err(|error| error.to_string())?;
    let files: Vec<_> = (0..bounds.len())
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
    if display_bounds(app).map_err(|error| error.to_string())? != bounds {
        return Err("显示器布局已变化，请重新截图".into());
    }
    bounds
        .into_iter()
        .zip(files)
        .map(|((position, size), path)| {
            let bytes = fs::read(path).map_err(|error| format!("无法读取定格画面（{error}）"))?;
            Ok(Frame::new(position, size, bytes))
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

use crate::{close_context_menu, AppState};
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewWindow};

pub(crate) const LABEL: &str = "feather-wand";

#[derive(Default)]
pub(crate) struct WandState {
    opening: AtomicBool,
    session: Mutex<Option<Session>>,
}

#[derive(Default)]
struct Session {
    positioned: bool,
    resume_pet: bool,
    bounds: Option<Bounds>,
    head_reference: Option<(String, f64)>,
}

#[derive(Clone, Copy)]
struct Bounds {
    position: PhysicalPosition<i32>,
    size: PhysicalSize<u32>,
    scale: f64,
}

impl Bounds {
    fn relative(self, x: f64, y: f64) -> (f64, f64) {
        (
            (x - f64::from(self.position.x)) / f64::from(self.size.width.max(1)),
            (y - f64::from(self.position.y)) / f64::from(self.size.height.max(1)),
        )
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WandStart {
    cat_breed: String,
    scale: f64,
    spawn_x: f64,
    spawn_y: f64,
    keyboard_layout: String,
    hachiware_outfit: Option<String>,
    hachiware_holiday_outfits: bool,
    hide_hachiware_held_props: bool,
    head_height: Option<f64>,
}

#[derive(Serialize)]
pub(crate) struct WandCursor {
    x: f64,
    y: f64,
    inside: bool,
}

pub(crate) fn supported() -> bool {
    #[cfg(windows)]
    if crate::win_needs_win7_ulw() {
        return false;
    }
    crate::config::INTERACTION_MODES
}

pub(crate) fn is_visible(app: &AppHandle) -> bool {
    app.state::<AppState>()
        .wand
        .session
        .lock()
        .unwrap()
        .as_ref()
        .is_some_and(|session| session.bounds.is_some())
}

pub(crate) fn stop(app: &AppHandle, restore: bool) {
    let session = app.state::<AppState>().wand.session.lock().unwrap().take();
    let Some(session) = session else { return };
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.destroy();
    }
    if restore
        && session.resume_pet
        && !app.state::<AppState>().paused_guard.load(Ordering::Relaxed)
    {
        crate::set_pet_window_visible(app, true);
    }
}

// WebView2 needs the builder to run outside a synchronous main-thread command.
#[tauri::command]
pub(crate) async fn toggle_feather_wand(app: AppHandle) -> Result<(), String> {
    if !supported() {
        return Err("当前桌宠版本无法打开逗猫棒模式".into());
    }
    let state = app.state::<AppState>();
    let wand = &state.wand;
    if wand.opening.swap(true, Ordering::AcqRel) {
        return Ok(());
    }
    struct Opening<'a>(&'a AtomicBool);
    impl Drop for Opening<'_> {
        fn drop(&mut self) {
            self.0.store(false, Ordering::Release);
        }
    }
    let _opening = Opening(&wand.opening);
    if wand.session.lock().unwrap().is_some() {
        stop(&app, true);
        return Ok(());
    }
    if state.paused_guard.load(Ordering::Relaxed) || state.dragging.load(Ordering::Relaxed) {
        return Err("请先恢复桌宠或松开拖拽，再打开逗猫棒".into());
    }
    crate::fishing::stop(&app, true);
    let main = app.get_webview_window("main").ok_or("找不到桌宠窗口")?;
    let monitor = main
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| main.primary_monitor().ok().flatten())
        .ok_or("找不到桌宠所在的显示器")?;
    let area = monitor.work_area();
    let (position, size) = if area.size.width > 0 && area.size.height > 0 {
        (area.position, area.size)
    } else {
        (*monitor.position(), *monitor.size())
    };
    let scale = monitor.scale_factor();
    let logical_size = size.to_logical::<f64>(scale);
    *wand.session.lock().unwrap() = Some(Session::default());
    let _ = main.emit("kuro-feather-wand-reference", ());
    let result = (|| -> tauri::Result<()> {
        let window = tauri::WebviewWindowBuilder::new(
            &app,
            LABEL,
            tauri::WebviewUrl::App("wand.html".into()),
        )
        .title("逗猫棒模式")
        .inner_size(logical_size.width, logical_size.height)
        .decorations(false)
        .resizable(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .focusable(false)
        .visible(false)
        // WebView2 requires the same arguments as the main and menu windows.
        .additional_browser_args("--autoplay-policy=no-user-gesture-required")
        .build()?;
        let app_on_close = app.clone();
        window.on_window_event(move |event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                stop(&app_on_close, true);
            }
        });
        window.set_ignore_cursor_events(true)?;
        #[cfg(target_os = "macos")]
        {
            // Cocoa interprets physical positions using the window's current
            // scale, which may still be that of a different display.
            window.set_position(position.to_logical::<f64>(scale))?;
            window.set_size(logical_size)?;
        }
        #[cfg(not(target_os = "macos"))]
        {
            window.set_position(position)?;
            window.set_size(size)?;
        }
        let mut session = wand.session.lock().unwrap();
        if let Some(session) = session.as_mut() {
            session.positioned = true;
        } else {
            drop(session);
            window.destroy()?;
        }
        Ok(())
    })();
    if let Err(error) = result {
        stop(&app, true);
        return Err(error.to_string());
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn attach_feather_wand(window: WebviewWindow) -> Result<Option<WandStart>, String> {
    if window.label() != LABEL {
        return Err("逗猫棒窗口尚未打开".into());
    }
    let app = window.app_handle();
    let state = app.state::<AppState>();
    let wand = &state.wand;
    let mut current = wand.session.lock().unwrap();
    let session = current.as_mut().ok_or("逗猫棒已退出")?;
    if !session.positioned {
        return Ok(None);
    }
    let main = app.get_webview_window("main").ok_or("找不到桌宠窗口")?;
    let bounds = Bounds {
        position: window.inner_position().map_err(|err| err.to_string())?,
        size: window.inner_size().map_err(|err| err.to_string())?,
        scale: window.scale_factor().unwrap_or(1.0),
    };
    let mut spawn = (0.72, 0.78);
    let mut pet_height = None;
    if let (Ok(position), Ok(size)) = (main.inner_position(), main.inner_size()) {
        pet_height = Some(f64::from(size.height) / bounds.scale);
        spawn = bounds.relative(
            f64::from(position.x) + f64::from(size.width) * 0.50,
            f64::from(position.y) + f64::from(size.height) * 0.77,
        );
    }
    if session.bounds.is_none() {
        window.show().map_err(|err| err.to_string())?;
        if main.is_visible().unwrap_or(false) {
            main.hide().map_err(|err| err.to_string())?;
            session.resume_pet = true;
        }
        session.bounds = Some(bounds);
    }
    let reference = session.head_reference.clone();
    drop(current);
    close_context_menu(app.clone());
    let settings = state.settings.lock().unwrap();
    Ok(Some(WandStart {
        cat_breed: settings.cat_breed.clone(),
        scale: settings.scale,
        spawn_x: spawn.0.clamp(0.0, 1.0),
        spawn_y: spawn.1.clamp(0.0, 1.0),
        keyboard_layout: settings.keyboard_layout.clone(),
        hachiware_outfit: settings.hachiware_outfit.clone(),
        hachiware_holiday_outfits: settings.hachiware_holiday_outfits,
        hide_hachiware_held_props: settings.hide_hachiware_held_props,
        head_height: reference.and_then(|(breed, fraction)| {
            (breed == settings.cat_breed).then_some(pet_height? * fraction)
        }),
    }))
}

#[tauri::command]
pub(crate) fn set_feather_wand_reference(window: WebviewWindow, cat_breed: String, fraction: f64) {
    if window.label() == "main" && (0.02..0.85).contains(&fraction) {
        if let Some(session) = window
            .state::<AppState>()
            .wand
            .session
            .lock()
            .unwrap()
            .as_mut()
        {
            session.head_reference = Some((cat_breed, fraction));
        }
    }
}

#[tauri::command]
pub(crate) fn feather_wand_cursor(window: WebviewWindow) -> Option<WandCursor> {
    if window.label() != LABEL {
        return None;
    }
    let bounds = window
        .state::<AppState>()
        .wand
        .session
        .lock()
        .unwrap()
        .as_ref()?
        .bounds?;
    let (cursor_x, cursor_y) = crate::get_cursor_pos(bounds.scale)?;
    let (x, y) = bounds.relative(f64::from(cursor_x), f64::from(cursor_y));
    Some(WandCursor {
        x,
        y,
        inside: (0.0..1.0).contains(&x) && (0.0..1.0).contains(&y),
    })
}

#[tauri::command]
pub(crate) fn stop_feather_wand(window: WebviewWindow) {
    if window.label() == LABEL {
        stop(window.app_handle(), true);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cursor_is_relative_to_the_play_monitor_not_the_primary_screen() {
        let bounds = Bounds {
            position: PhysicalPosition::new(-2560, 40),
            size: PhysicalSize::new(2560, 1400),
            scale: 2.0,
        };
        assert_eq!(bounds.relative(-1920.0, 740.0), (0.25, 0.5));
        assert_eq!(bounds.relative(256.0, 40.0), (1.1, 0.0));
    }
}

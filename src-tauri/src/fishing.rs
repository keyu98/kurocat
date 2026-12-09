use crate::{close_context_menu, AppState};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{
    AppHandle, Emitter, Manager, Monitor, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};

pub(crate) const SCENE: &str = "fishing";
const JOURNAL: &str = "fishing-journal";

#[derive(Clone, Copy, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum FishKind {
    Crucian,
    Topmouth,
    BlueLoach,
    GoldenWhiteCloud,
    RosyBitterling,
    SilverHalfbeak,
    TigerBarb,
    CalicoKoi,
    JadeGoby,
    PearlGourami,
    CloudedCatfish,
    TelescopeGoldfish,
    EmeraldBetta,
    CheckerPuffer,
    FlowerEel,
    SpeckledSeaBass,
    RedSeaBream,
    Clownfish,
    ReefTriggerfish,
    Lionfish,
    OceanSunfish,
    BlueMarlin,
    LanternAnglerfish,
    ReefOctopus,
    RedKingCrab,
}

const JOURNAL_RETENTION_MS: u64 = 7 * 24 * 60 * 60 * 1000;
const MAX_RELEASED_FISH: usize = 100;

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Fish {
    id: u32,
    kind: FishKind,
    caught_at: u64,
    released: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    released_at: Option<u64>,
}

#[derive(Default, Clone, Serialize, Deserialize)]
pub(crate) struct Journal {
    fish: Vec<Fish>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    history: Option<Vec<u32>>,
}

impl Journal {
    fn recall_fish(&mut self) -> usize {
        self.fish
            .iter_mut()
            .map(|fish| {
                fish.released_at = None;
                usize::from(std::mem::take(&mut fish.released))
            })
            .sum()
    }

    fn retain_recent(&mut self, now: u64) {
        let cutoff = now.saturating_sub(JOURNAL_RETENTION_MS);
        let caught_at: HashMap<u32, u64> = self
            .fish
            .iter()
            .map(|fish| (fish.id, fish.caught_at))
            .collect();
        self.history
            .get_or_insert_with(|| self.fish.iter().map(|fish| fish.id).collect())
            .retain(|id| caught_at.get(id).is_some_and(|caught| *caught >= cutoff));
    }

    fn enforce_release_limit(&mut self) {
        let excess = self
            .fish
            .iter()
            .filter(|fish| fish.released)
            .count()
            .saturating_sub(MAX_RELEASED_FISH);
        if excess == 0 {
            return;
        }
        let mut released: Vec<usize> = self
            .fish
            .iter()
            .enumerate()
            .filter(|(_, fish)| fish.released)
            .map(|(index, _)| index)
            .collect();
        released.sort_by_key(|&index| {
            let fish = &self.fish[index];
            (fish.released_at.unwrap_or(0), fish.caught_at, fish.id)
        });
        for index in released.into_iter().take(excess) {
            self.fish[index].released = false;
            self.fish[index].released_at = None;
        }
    }

    fn refresh(&mut self, now: u64) {
        self.retain_recent(now);
        self.enforce_release_limit();
    }

    fn released_ids(&self) -> Vec<u32> {
        self.fish
            .iter()
            .filter(|fish| fish.released)
            .map(|fish| fish.id)
            .collect()
    }

    fn load(path: &Path) -> Result<Self, String> {
        match fs::read(path) {
            Ok(bytes) => {
                serde_json::from_slice(&bytes).map_err(|err| format!("无法读取鱼篓：{err}"))
            }
            Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(Self::default()),
            Err(err) => Err(format!("无法读取鱼篓：{err}")),
        }
    }

    fn save(&self, path: &Path) -> Result<(), String> {
        let temporary = path.with_extension(format!("{}.tmp", std::process::id()));
        let result = (|| -> io::Result<()> {
            if let Some(parent) = path.parent() {
                fs::create_dir_all(parent)?;
            }
            fs::write(
                &temporary,
                serde_json::to_vec(self).map_err(io::Error::other)?,
            )?;
            fs::rename(&temporary, path)
        })();
        if result.is_err() {
            let _ = fs::remove_file(temporary);
        }
        result.map_err(|err| format!("无法保存鱼篓：{err}"))
    }
}

#[derive(Default)]
pub(crate) struct FishingState {
    opening: AtomicBool,
    opening_journal: AtomicBool,
    opening_menu: AtomicBool,
    active: AtomicBool,
    positioned: AtomicBool,
    resume_pet: AtomicBool,
    pointer_interactive: AtomicBool,
    keystrokes: AtomicU32,
    cat_reference: Mutex<Option<CatReference>>,
    journal_write: Mutex<()>,
}

struct Opening<'a>(&'a AtomicBool);

impl<'a> Opening<'a> {
    fn start(flag: &'a AtomicBool) -> Option<Self> {
        if flag.swap(true, Ordering::AcqRel) {
            None
        } else {
            Some(Self(flag))
        }
    }
}

impl Drop for Opening<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

fn path() -> PathBuf {
    crate::config::app_data_dir().join("fishing.json")
}

pub(crate) fn supported() -> bool {
    crate::feather_wand::supported() && cfg!(any(windows, target_os = "macos"))
}

pub(crate) fn is_visible(app: &AppHandle) -> bool {
    app.state::<AppState>()
        .fishing
        .active
        .load(Ordering::Acquire)
}

pub(crate) fn stop(app: &AppHandle, restore: bool) {
    let state = app.state::<AppState>();
    let fishing = &state.fishing;
    if fishing.active.swap(false, Ordering::AcqRel) {
        close_context_menu(app.clone());
        let _ = app.emit("kuro-fishing-active", false);
    }
    fishing.positioned.store(false, Ordering::Release);
    fishing.keystrokes.store(0, Ordering::Relaxed);
    fishing.pointer_interactive.store(false, Ordering::Relaxed);
    for label in [JOURNAL, SCENE] {
        if let Some(window) = app.get_webview_window(label) {
            let _ = window.destroy();
        }
    }
    if fishing.resume_pet.swap(false, Ordering::AcqRel)
        && restore
        && !state.paused_guard.load(Ordering::Relaxed)
    {
        crate::set_pet_window_visible(app, true);
    }
}

pub(crate) fn set_always_on_top(app: &AppHandle, on_top: bool) {
    for label in [SCENE, JOURNAL] {
        if let Some(window) = app.get_webview_window(label) {
            let _ = window.set_always_on_top(on_top);
        }
    }
}

pub(crate) fn key_down(app: &AppHandle, vk: u32) {
    // Count editing, IME and printable keys. Held repeats are filtered by the input hook.
    if matches!(vk, 0x08 | 0x0D | 0x20 | 0x30..=0x39 | 0x41..=0x5A | 0x60..=0x6F | 0xBA..=0xC0 | 0xDB..=0xDF | 0xE2 | 0xE5 | 0xE7)
    {
        let state = app.state::<AppState>();
        if state.fishing.active.load(Ordering::Relaxed) {
            state.fishing.keystrokes.fetch_add(1, Ordering::Relaxed);
        }
    }
}

fn find_monitor(window: &WebviewWindow) -> Result<Monitor, String> {
    window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten())
        .ok_or_else(|| "找不到桌宠所在的显示器".into())
}

#[tauri::command]
pub(crate) async fn toggle_fishing(app: AppHandle) -> Result<(), String> {
    if !supported() {
        return Err("当前桌宠版本无法打开钓鱼模式".into());
    }
    let state = app.state::<AppState>();
    let fishing = &state.fishing;
    let Some(_opening) = Opening::start(&fishing.opening) else {
        return Ok(());
    };
    if app.get_webview_window(SCENE).is_some() {
        stop(&app, true);
        return Ok(());
    }
    if state.paused_guard.load(Ordering::Relaxed) || state.dragging.load(Ordering::Relaxed) {
        return Err("请先恢复桌宠或松开拖拽，再打开钓鱼模式".into());
    }
    crate::feather_wand::stop(&app, true);
    let main = app.get_webview_window("main").ok_or("找不到桌宠窗口")?;
    *fishing.cat_reference.lock().unwrap() = None;
    let _ = main.emit("kuro-measure-fishing-cats", ());
    let monitor = find_monitor(&main)?;
    let scale = monitor.scale_factor();
    let size = monitor.size().to_logical::<f64>(scale);
    let on_top = state.settings.lock().unwrap().always_on_top;
    let result = (|| -> tauri::Result<()> {
        let window = WebviewWindowBuilder::new(&app, SCENE, WebviewUrl::App("fishing.html".into()))
            .title("桌边钓鱼")
            .inner_size(size.width, size.height)
            .decorations(false)
            .resizable(false)
            .transparent(true)
            .shadow(false)
            .always_on_top(on_top)
            .skip_taskbar(true)
            .focused(false)
            .focusable(false)
            .visible(false)
            .additional_browser_args("--autoplay-policy=no-user-gesture-required")
            .build()?;
        let handle = app.clone();
        window.on_window_event(move |event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                stop(&handle, true);
            }
        });
        window.set_ignore_cursor_events(true)?;
        #[cfg(target_os = "macos")]
        window.set_position(monitor.position().to_logical::<f64>(scale))?;
        #[cfg(not(target_os = "macos"))]
        window.set_position(*monitor.position())?;
        #[cfg(target_os = "macos")]
        window.set_size(size)?;
        #[cfg(not(target_os = "macos"))]
        window.set_size(*monitor.size())?;
        if state.paused_guard.load(Ordering::Relaxed) {
            window.destroy()?;
        } else {
            fishing.positioned.store(true, Ordering::Release);
        }
        Ok(())
    })();
    result.map_err(|err| {
        stop(&app, true);
        err.to_string()
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FishingStart {
    settings: crate::config::AppSettings,
    journal: Journal,
    insets: [f64; 4],
    cat_reference: Option<CatReference>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CatReference {
    cat_breed: String,
    keyboard_layout: String,
    head_fractions: Vec<f64>,
}

#[tauri::command]
pub(crate) fn set_fishing_cat_reference(window: WebviewWindow, reference: CatReference) {
    let state = window.state::<AppState>();
    if window.label() != "main"
        || !(1..=2).contains(&reference.head_fractions.len())
        || !reference
            .head_fractions
            .iter()
            .all(|height| (0.02..0.85).contains(height))
    {
        return;
    }
    *state.fishing.cat_reference.lock().unwrap() = Some(reference.clone());
    if let Some(scene) = window.app_handle().get_webview_window(SCENE) {
        let _ = scene.emit("kuro-fishing-cat-reference", reference);
    }
}

#[tauri::command]
pub(crate) fn attach_fishing(window: WebviewWindow) -> Result<Option<FishingStart>, String> {
    if window.label() != SCENE {
        return Err("钓鱼窗口尚未打开".into());
    }
    let state = window.state::<AppState>();
    if !state.fishing.positioned.load(Ordering::Acquire) {
        return Ok(None);
    }
    let monitor = find_monitor(&window)?;
    let area = monitor.work_area();
    let origin = monitor.position();
    let size = monitor.size();
    let scale = monitor.scale_factor();
    let insets = if area.size.width == 0 || area.size.height == 0 {
        [0.0; 4]
    } else {
        [
            f64::from(area.position.x - origin.x),
            f64::from(area.position.y - origin.y),
            f64::from(origin.x - area.position.x) + f64::from(size.width)
                - f64::from(area.size.width),
            f64::from(origin.y - area.position.y) + f64::from(size.height)
                - f64::from(area.size.height),
        ]
        .map(|value| value.max(0.0) / scale)
    };
    let mut journal = Journal::load(&path())?;
    journal.refresh(now_millis());
    let settings = state.settings.lock().unwrap().clone();
    let cat_reference = state.fishing.cat_reference.lock().unwrap().clone();
    Ok(Some(FishingStart {
        settings,
        journal,
        insets,
        cat_reference,
    }))
}

#[tauri::command]
pub(crate) fn show_fishing(window: WebviewWindow) -> Result<(), String> {
    let app = window.app_handle();
    let state = app.state::<AppState>();
    let fishing = &state.fishing;
    if window.label() != SCENE
        || !fishing.positioned.load(Ordering::Acquire)
        || state.paused_guard.load(Ordering::Relaxed)
    {
        return Err("钓鱼模式已退出".into());
    }
    window.show().map_err(|err| err.to_string())?;
    if let Some(main) = app.get_webview_window("main") {
        if main.is_visible().unwrap_or(false) {
            main.hide().map_err(|err| err.to_string())?;
            fishing.resume_pet.store(true, Ordering::Release);
        }
    }
    fishing.active.store(true, Ordering::Release);
    let _ = app.emit("kuro-fishing-active", true);
    close_context_menu(app.clone());
    Ok(())
}

#[tauri::command]
pub(crate) fn stop_fishing(window: WebviewWindow) {
    if window.label() == SCENE || window.label() == JOURNAL {
        stop(window.app_handle(), true);
    }
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FishingPulse {
    keystrokes: u32,
    near_basket: bool,
}

fn contains([left, top, right, bottom]: [f64; 4], x: f64, y: f64, padding: f64) -> bool {
    (left - padding..right + padding).contains(&x) && (top - padding..bottom + padding).contains(&y)
}

#[tauri::command]
pub(crate) fn fishing_pulse(
    window: WebviewWindow,
    hitboxes: [[f64; 4]; 2],
    captured: bool,
) -> Result<FishingPulse, String> {
    let state = window.state::<AppState>();
    let fishing = &state.fishing;
    if window.label() != SCENE || !fishing.active.load(Ordering::Acquire) {
        return Ok(FishingPulse::default());
    }
    let scale = window.scale_factor().map_err(|err| err.to_string())?;
    let origin = window.inner_position().map_err(|err| err.to_string())?;
    let locked =
        state.settings.lock().unwrap().click_through_locked && !crate::input_hook::is_alt_pressed();
    let cursor = crate::get_cursor_pos(scale).map(|(x, y)| {
        (
            f64::from(x - origin.x) / scale,
            f64::from(y - origin.y) / scale,
        )
    });
    let interactive = captured
        || (!locked
            && cursor
                .is_some_and(|(x, y)| hitboxes.iter().any(|&bounds| contains(bounds, x, y, 0.0))));
    if fishing.pointer_interactive.load(Ordering::Relaxed) != interactive {
        window
            .set_ignore_cursor_events(!interactive)
            .map_err(|err| err.to_string())?;
        fishing
            .pointer_interactive
            .store(interactive, Ordering::Relaxed);
    }
    Ok(FishingPulse {
        keystrokes: fishing.keystrokes.swap(0, Ordering::Relaxed),
        near_basket: !locked
            && !captured
            && cursor.is_some_and(|(x, y)| contains(hitboxes[1], x, y, 15.0)),
    })
}

#[tauri::command]
pub(crate) fn is_fishing_active(app: AppHandle) -> bool {
    is_visible(&app)
}

#[tauri::command]
pub(crate) async fn open_fishing_menu(
    window: WebviewWindow,
    bounds: [f64; 4],
) -> Result<(), String> {
    if window.label() != SCENE || !is_visible(window.app_handle()) {
        return Err("钓鱼窗口尚未打开".into());
    }
    let state = window.state::<AppState>();
    let Some(_opening) = Opening::start(&state.fishing.opening_menu) else {
        return Ok(());
    };
    let monitor = find_monitor(&window)?;
    let factor = monitor.scale_factor();
    let origin = window.inner_position().map_err(|err| err.to_string())?;
    let [left, top, right, bottom] = bounds;
    if !bounds.into_iter().all(f64::is_finite) || right <= left || bottom <= top {
        return Err("无法定位小船菜单".into());
    }
    let physical = |pixels: f64| (pixels * factor).round() as i32;
    let rect = (
        origin.x + physical(left),
        origin.y + physical(top),
        physical(right - left),
        physical(bottom - top),
    );
    let area = monitor.work_area();
    let (pos, size) = if area.size.width > 0 && area.size.height > 0 {
        (area.position, area.size)
    } else {
        (*monitor.position(), *monitor.size())
    };
    let geometry = crate::side_menu_geometry_for(
        rect,
        (pos.x, pos.y, size.width as i32, size.height as i32),
        factor,
    );
    crate::open_context_menu_at(window.app_handle().clone(), geometry).await
}

#[tauri::command]
pub(crate) async fn open_fishing_journal(app: AppHandle) -> Result<(), String> {
    let state = app.state::<AppState>();
    let Some(_opening) = Opening::start(&state.fishing.opening_journal) else {
        return Ok(());
    };
    if !is_visible(&app) {
        return Err("请先打开钓鱼模式".into());
    }
    if let Some(window) = app.get_webview_window(JOURNAL) {
        if window.is_minimized().unwrap_or(false) {
            let _ = window.unminimize();
        }
        return window.set_focus().map_err(|err| err.to_string());
    }
    let scene = app.get_webview_window(SCENE).ok_or("找不到钓鱼窗口")?;
    let monitor = find_monitor(&scene)?;
    let scale = monitor.scale_factor();
    let area = monitor.work_area();
    let origin = area.position.to_logical::<f64>(scale);
    let available = area.size.to_logical::<f64>(scale);
    let width = 358.0_f64.min((available.width - 24.0).max(280.0));
    let height = 540.0_f64.min((available.height - 24.0).max(340.0));
    let x = origin.x + (available.width - width - 30.0).max(0.0);
    let y = origin.y + (available.height - height - 105.0).max(0.0);
    let on_top = state.settings.lock().unwrap().always_on_top;
    let window = WebviewWindowBuilder::new(
        &app,
        JOURNAL,
        WebviewUrl::App("fishing-journal.html".into()),
    )
    .title("鱼篓与图鉴")
    .inner_size(width, height)
    .decorations(false)
    .transparent(true)
    .resizable(false)
    .shadow(false)
    .position(x, y)
    .always_on_top(on_top)
    .skip_taskbar(true)
    .additional_browser_args("--autoplay-policy=no-user-gesture-required")
    .build()
    .map_err(|err| err.to_string())?;
    #[cfg(not(target_os = "macos"))]
    let _ = window.set_position(tauri::PhysicalPosition::new(
        (x * scale).round() as i32,
        (y * scale).round() as i32,
    ));
    if !is_visible(&app) {
        let _ = window.destroy();
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn close_fishing_journal(window: WebviewWindow) -> Result<(), String> {
    if window.label() == JOURNAL {
        window.destroy().map_err(|err| err.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn get_fishing_journal(window: WebviewWindow) -> Result<Journal, String> {
    if window.label() != JOURNAL {
        return Err("请从鱼篓窗口查看收获".into());
    }
    let mut journal = Journal::load(&path())?;
    journal.refresh(now_millis());
    Ok(journal)
}

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn edit_journal<T>(
    window: &WebviewWindow,
    edit: impl FnOnce(&mut Journal) -> Result<T, String>,
) -> Result<T, String> {
    let state = window.state::<AppState>();
    let _write = state.fishing.journal_write.lock().unwrap();
    let path = path();
    let mut journal = Journal::load(&path)?;
    let previous_released = journal.released_ids();
    journal.refresh(now_millis());
    let result = edit(&mut journal)?;
    journal.save(&path)?;
    if previous_released != journal.released_ids() {
        let swimming: Vec<Fish> = journal
            .fish
            .iter()
            .filter(|fish| fish.released)
            .cloned()
            .collect();
        let _ = window
            .app_handle()
            .emit_to(SCENE, "kuro-fishing-release-state", &swimming);
    }
    if window.app_handle().get_webview_window(JOURNAL).is_some() {
        let _ = window
            .app_handle()
            .emit_to(JOURNAL, "kuro-fishing-journal", &journal);
    }
    Ok(result)
}

#[tauri::command]
pub(crate) fn add_fishing_catch(window: WebviewWindow, kind: FishKind) -> Result<Fish, String> {
    if window.label() != SCENE || !is_visible(window.app_handle()) {
        return Err("钓鱼模式尚未打开".into());
    }
    edit_journal(&window, |journal| {
        let fish = Fish {
            id: journal.fish.last().map_or(1, |last| last.id + 1),
            kind,
            caught_at: now_millis(),
            released: false,
            released_at: None,
        };
        journal.history.get_or_insert_with(Vec::new).push(fish.id);
        journal.fish.push(fish.clone());
        Ok(fish)
    })
}

#[tauri::command]
pub(crate) fn release_fishing_fish(window: WebviewWindow, kind: FishKind) -> Result<Fish, String> {
    if window.label() != JOURNAL || !is_visible(window.app_handle()) {
        return Err("请从鱼篓窗口放归鱼".into());
    }
    edit_journal(&window, |journal| {
        let fish = journal
            .fish
            .iter_mut()
            .find(|fish| fish.kind == kind && !fish.released)
            .ok_or("这种鱼在鱼篓里已经没有余量了")?;
        fish.released = true;
        fish.released_at = Some(now_millis());
        Ok(fish.clone())
    })
}

#[tauri::command]
pub(crate) fn recall_fishing_fish(window: WebviewWindow) -> Result<usize, String> {
    if window.label() != JOURNAL || !is_visible(window.app_handle()) {
        return Err("请从鱼篓窗口收回桌面上的鱼".into());
    }
    edit_journal(&window, |journal| Ok(journal.recall_fish()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn basket_hint_extends_past_its_clickable_area() {
        let basket = [110.0, 240.0, 154.0, 282.0];
        assert!(contains(basket, 125.0, 258.0, 0.0));
        assert!(!contains(basket, 161.0, 258.0, 0.0));
        assert!(contains(basket, 161.0, 258.0, 15.0));
        assert!(!contains(basket, 172.0, 258.0, 15.0));
    }

    #[test]
    fn fishing_species_round_trip_with_frontend_ids() {
        let ids = serde_json::json!([
            "crucian",
            "topmouth",
            "blueLoach",
            "goldenWhiteCloud",
            "rosyBitterling",
            "silverHalfbeak",
            "tigerBarb",
            "calicoKoi",
            "jadeGoby",
            "pearlGourami",
            "cloudedCatfish",
            "telescopeGoldfish",
            "emeraldBetta",
            "checkerPuffer",
            "flowerEel",
            "speckledSeaBass",
            "redSeaBream",
            "clownfish",
            "reefTriggerfish",
            "lionfish",
            "oceanSunfish",
            "blueMarlin",
            "lanternAnglerfish",
            "reefOctopus",
            "redKingCrab"
        ]);
        let fish = ids
            .as_array()
            .unwrap()
            .iter()
            .enumerate()
            .map(|(index, kind)| {
                serde_json::json!({ "id": index + 1, "kind": kind, "caughtAt": 1234, "released": false })
            })
            .collect::<Vec<_>>();
        let save = serde_json::json!({ "fish": fish });
        let journal: Journal = serde_json::from_value(save.clone()).unwrap();
        assert_eq!(serde_json::to_value(&journal).unwrap(), save);
    }

    #[test]
    fn journal_migrates_legacy_save_and_keeps_catches_after_reopening() {
        let path =
            std::env::temp_dir().join(format!("kurocat-fishing-{}.json", std::process::id()));
        let journal = Journal {
            fish: vec![Fish {
                id: 1,
                kind: FishKind::BlueLoach,
                caught_at: 1234,
                released: false,
                released_at: None,
            }],
            history: None,
        };
        journal.save(&path).unwrap();
        let mut journal = Journal::load(&path).unwrap();
        assert!(!journal.fish[0].released);
        journal.refresh(5678);
        assert_eq!(journal.history.as_deref(), Some(&[1][..]));
        journal.fish[0].released = true;
        journal.fish.push(Fish {
            id: 2,
            kind: FishKind::Crucian,
            caught_at: 5678,
            released: false,
            released_at: None,
        });
        journal.history.as_mut().unwrap().push(2);
        journal.save(&path).unwrap();
        let mut reopened = Journal::load(&path).unwrap();
        assert_eq!(reopened.fish.len(), 2);
        assert_eq!(reopened.history.as_deref(), Some(&[1, 2][..]));
        assert!(matches!(reopened.fish[0].kind, FishKind::BlueLoach));
        assert_eq!(reopened.fish[0].caught_at, 1234);
        assert!(reopened.fish[0].released);
        assert_eq!(reopened.fish[0].released_at, None);
        assert!(!reopened.fish[1].released);
        assert_eq!(reopened.recall_fish(), 1);
        assert_eq!(reopened.recall_fish(), 0);
        reopened.save(&path).unwrap();
        let recalled = Journal::load(&path).unwrap();
        fs::remove_file(path).unwrap();
        assert_eq!(recalled.fish.len(), 2);
        assert!(matches!(recalled.fish[0].kind, FishKind::BlueLoach));
        assert_eq!(recalled.fish[0].caught_at, 1234);
        assert!(recalled.fish.iter().all(|fish| !fish.released));
        assert!(recalled.fish.iter().all(|fish| fish.released_at.is_none()));
    }

    #[test]
    fn journal_cleans_only_history_after_seven_days() {
        let now = 10 * JOURNAL_RETENTION_MS;
        let mut journal = Journal {
            fish: vec![
                Fish {
                    id: 1,
                    kind: FishKind::Crucian,
                    caught_at: now - JOURNAL_RETENTION_MS - 1,
                    released: true,
                    released_at: Some(now - JOURNAL_RETENTION_MS),
                },
                Fish {
                    id: 2,
                    kind: FishKind::Topmouth,
                    caught_at: now - JOURNAL_RETENTION_MS,
                    released: false,
                    released_at: None,
                },
                Fish {
                    id: 3,
                    kind: FishKind::BlueLoach,
                    caught_at: now,
                    released: true,
                    released_at: Some(now),
                },
            ],
            history: None,
        };
        journal.retain_recent(now);
        assert_eq!(journal.history.as_deref(), Some(&[2, 3][..]));
        let ids: Vec<u32> = journal.fish.iter().map(|fish| fish.id).collect();
        assert_eq!(ids, [1, 2, 3]);
        assert!(journal.fish[0].released);
    }

    #[test]
    fn release_limit_recalls_the_oldest_one_hundredth_boundary() {
        let mut journal = Journal {
            fish: (1..=105)
                .map(|id| Fish {
                    id,
                    kind: FishKind::Crucian,
                    caught_at: 1_000 + u64::from(id),
                    released: true,
                    released_at: Some(10_000 + u64::from(id)),
                })
                .collect(),
            history: None,
        };
        journal.enforce_release_limit();
        assert_eq!(
            journal.fish.iter().filter(|fish| fish.released).count(),
            100
        );
        assert!(journal.fish[..5]
            .iter()
            .all(|fish| !fish.released && fish.released_at.is_none()));
        assert!(journal.fish[5..].iter().all(|fish| fish.released));
        assert_eq!(journal.recall_fish(), 100);
        assert!(journal.fish.iter().all(|fish| fish.released_at.is_none()));
    }
}

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};

const FACAI_ONLY: bool = cfg!(feature = "facai-only");
pub(crate) const TUDOU_ONLY: bool = cfg!(feature = "tudou-only");
pub(crate) const HACHIWARE_ONLY: bool = cfg!(feature = "hachiware-only");
pub(crate) const SINGLE_CAT: bool = FACAI_ONLY || TUDOU_ONLY || HACHIWARE_ONLY;
pub(crate) const DUO_EDITION: bool = cfg!(feature = "duo") && !HACHIWARE_ONLY;
pub(crate) const INTERACTION_MODES: bool = DUO_EDITION || HACHIWARE_ONLY;
pub(crate) const DUO_CAT_ID: &str = "tudou-facai";
pub(crate) const PET_EDITION: bool = SINGLE_CAT || DUO_EDITION;
pub(crate) const APP_NAME: &str = if HACHIWARE_ONLY {
    "KuroCat 小八版"
} else if TUDOU_ONLY {
    "土豆"
} else if FACAI_ONLY {
    "发财"
} else if DUO_EDITION {
    "土豆和发财"
} else {
    "KuroCat"
};
const APP_DATA_FOLDER: &str = if HACHIWARE_ONLY {
    "kuro-cat-hachiware"
} else if TUDOU_ONLY {
    "kuro-cat-tudou"
} else if FACAI_ONLY {
    "kuro-cat-facai"
} else if DUO_EDITION {
    "kuro-cat-duo"
} else {
    "kuro-cat-pet"
};

pub(crate) fn default_cat_breed() -> String {
    if HACHIWARE_ONLY {
        "hachiware"
    } else if FACAI_ONLY && !TUDOU_ONLY {
        "orange-white-longhair"
    } else if TUDOU_ONLY || DUO_EDITION {
        "tudou"
    } else {
        "black"
    }
    .to_string()
}

fn default_mcp_enabled() -> bool {
    !PET_EDITION
}

fn default_privacy_password_guard() -> bool {
    true
}

fn default_mcp_port() -> u16 {
    27420
}

fn default_obs_enabled() -> bool {
    false
}

pub(crate) fn default_obs_port() -> u16 {
    if HACHIWARE_ONLY { 27422 } else { 27421 }
}

fn default_obs_hide_pet() -> bool {
    false
}

pub fn default_render_mode() -> String {
    "3d".to_string()
}

pub fn normalize_render_mode(raw: &str) -> String {
    if PET_EDITION {
        return "3d".to_string();
    }
    match raw.trim().to_ascii_lowercase().as_str() {
        "2d" => "2d".to_string(),
        _ => "3d".to_string(),
    }
}

pub fn normalize_cat_render_mode(raw: &str, cat_breed: &str) -> String {
    if matches!(cat_breed, "orange-white-longhair" | "tudou" | "hachiware") {
        "3d".to_string()
    } else {
        normalize_render_mode(raw)
    }
}

pub fn default_collar_color() -> String {
    "none".to_string()
}

pub fn normalize_collar_color(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "red" => "red".to_string(),
        "blue" => "blue".to_string(),
        "pink" => "pink".to_string(),
        "green" => "green".to_string(),
        "brown" => "brown".to_string(),
        _ => "none".to_string(),
    }
}

pub fn default_headphone_mode() -> String {
    "off".to_string()
}

pub fn default_head_pat_swat_chance() -> f64 {
    1.0
}

fn default_show_speech_bubbles() -> bool {
    true
}

pub fn default_mouse_rest_seconds() -> f64 {
    4.0
}

/// -1 is the "never stand" sentinel: once Hachiware holds the mouse it stays
/// at the desk; other values clamp to the supported 0.5-30s range.
pub fn normalize_mouse_rest_seconds(value: f64) -> f64 {
    if value.is_finite() {
        if value < 0.0 {
            -1.0
        } else {
            value.clamp(0.5, 30.0)
        }
    } else {
        default_mouse_rest_seconds()
    }
}

fn default_hachiware_holiday_outfits() -> bool {
    true
}

pub fn default_hide_keyboard() -> bool {
    false
}

pub fn normalize_head_pat_swat_chance(value: f64) -> f64 {
    if value.is_finite() {
        value.clamp(0.0, 1.0)
    } else {
        default_head_pat_swat_chance()
    }
}

pub fn normalize_headphone_mode(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "auto" => "auto".to_string(),
        "on" => "on".to_string(),
        _ => "off".to_string(),
    }
}

pub fn default_keyboard_layout() -> String {
    if cfg!(feature = "layout-108") {
        "108".to_string()
    } else {
        "65".to_string()
    }
}

pub fn normalize_keyboard_layout(raw: &str) -> String {
    if raw.trim() == "108" {
        "108".to_string()
    } else {
        "65".to_string()
    }
}

pub fn normalize_facing_angle(angle: f64) -> f64 {
    if angle.is_finite() {
        angle.clamp(-45.0, 45.0).round()
    } else {
        0.0
    }
}

pub fn default_keyboard_orientation() -> String {
    "cat".to_string()
}

pub fn normalize_keyboard_orientation(raw: &str) -> String {
    if raw.trim() == "viewer" {
        "viewer".to_string()
    } else {
        "cat".to_string()
    }
}

pub fn default_tail_key_mode() -> String {
    "smart".to_string()
}

pub fn normalize_tail_key_mode(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "custom" => "custom".to_string(),
        "edge" => "edge".to_string(),
        "off" => "off".to_string(),
        _ => "smart".to_string(),
    }
}

pub fn default_tail_key_ids() -> Vec<String> {
    vec![
        "enter".to_string(),
        "space".to_string(),
        "bs".to_string(),
        "esc".to_string(),
    ]
}

pub fn normalize_tail_key_ids(raw: &[String]) -> Vec<String> {
    let mut out = Vec::with_capacity(raw.len().min(120));
    for item in raw {
        let clean: String = item
            .trim()
            .to_ascii_lowercase()
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '_')
            .take(24)
            .collect();
        if !clean.is_empty() && !out.contains(&clean) {
            out.push(clean);
            if out.len() >= 120 {
                break;
            }
        }
    }
    out
}

pub(crate) fn default_screenshot_shortcut() -> String {
    "CommandOrControl+Shift+9".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub x: Option<i32>,
    pub y: Option<i32>,
    #[cfg(target_os = "macos")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub display_id: Option<String>,
    #[cfg(windows)]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub windows_display_id: Option<String>,
    pub scale: f64,
    #[serde(default)]
    pub facing_angle: f64,
    pub always_on_top: bool,
    pub click_through_locked: bool,
    pub show_key_bubbles: bool,
    #[serde(default = "default_show_speech_bubbles")]
    pub show_speech_bubbles: bool,
    pub sound_enabled: bool,
    pub autostart: bool,
    #[serde(default = "default_cat_breed")]
    pub cat_breed: String,
    #[serde(default = "default_mcp_enabled")]
    pub mcp_enabled: bool,
    #[serde(default = "default_mcp_port")]
    pub mcp_port: u16,
    #[serde(default = "default_keyboard_layout")]
    pub keyboard_layout: String,
    #[serde(default = "default_keyboard_orientation")]
    pub keyboard_orientation: String,
    #[serde(default = "default_privacy_password_guard")]
    pub privacy_password_guard: bool,
    #[serde(default = "default_tail_key_mode")]
    pub tail_key_mode: String,
    #[serde(default = "default_tail_key_ids")]
    pub tail_key_ids: Vec<String>,
    #[serde(default = "default_obs_enabled")]
    pub obs_enabled: bool,
    #[serde(default = "default_obs_port")]
    pub obs_port: u16,
    #[serde(default = "default_obs_hide_pet")]
    pub obs_hide_pet: bool,
    #[serde(default = "default_render_mode")]
    pub render_mode: String,
    #[serde(default = "default_collar_color")]
    pub collar_color: String,
    #[serde(default = "default_headphone_mode")]
    pub headphone_mode: String,
    #[serde(default = "default_head_pat_swat_chance")]
    pub head_pat_swat_chance: f64,
    #[serde(default = "default_mouse_rest_seconds")]
    pub mouse_rest_seconds: f64,
    #[serde(default = "default_hide_keyboard")]
    pub hide_keyboard: bool,
    #[serde(default)]
    pub hide_hachiware_desk_props: bool,
    #[serde(default)]
    pub hide_hachiware_held_props: bool,
    #[serde(default)]
    pub hachiware_outfit: Option<String>,
    #[serde(default = "default_hachiware_holiday_outfits")]
    pub hachiware_holiday_outfits: bool,
    #[serde(default)]
    pub mirror_pet: bool,
    #[serde(default = "default_screenshot_shortcut")]
    pub(crate) screenshot_shortcut: String,
    #[serde(default, rename = "duoCooperation", skip_serializing)]
    legacy_duo_cooperation: bool,
}

impl AppSettings {
    pub(crate) fn migrate_duo_appearance(&mut self) {
        if DUO_EDITION && self.legacy_duo_cooperation {
            self.cat_breed = DUO_CAT_ID.to_string();
        }
        self.legacy_duo_cooperation = false;
    }
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            x: None,
            y: None,
            #[cfg(target_os = "macos")]
            display_id: None,
            #[cfg(windows)]
            windows_display_id: None,
            scale: 1.0,
            facing_angle: 0.0,
            always_on_top: true,
            click_through_locked: false,
            show_key_bubbles: true,
            show_speech_bubbles: default_show_speech_bubbles(),
            sound_enabled: true,
            autostart: false,
            cat_breed: default_cat_breed(),
            mcp_enabled: default_mcp_enabled(),
            mcp_port: default_mcp_port(),
            keyboard_layout: default_keyboard_layout(),
            keyboard_orientation: default_keyboard_orientation(),
            privacy_password_guard: default_privacy_password_guard(),
            tail_key_mode: default_tail_key_mode(),
            tail_key_ids: default_tail_key_ids(),
            obs_enabled: default_obs_enabled(),
            obs_port: default_obs_port(),
            obs_hide_pet: default_obs_hide_pet(),
            render_mode: default_render_mode(),
            collar_color: default_collar_color(),
            headphone_mode: default_headphone_mode(),
            head_pat_swat_chance: default_head_pat_swat_chance(),
            mouse_rest_seconds: default_mouse_rest_seconds(),
            hide_keyboard: default_hide_keyboard(),
            hide_hachiware_desk_props: false,
            hide_hachiware_held_props: false,
            hachiware_outfit: None,
            hachiware_holiday_outfits: default_hachiware_holiday_outfits(),
            mirror_pet: false,
            screenshot_shortcut: default_screenshot_shortcut(),
            legacy_duo_cooperation: false,
        }
    }
}

pub fn app_data_dir() -> PathBuf {
    #[cfg(windows)]
    {
        let base = std::env::var("APPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|_| PathBuf::from("."));
        base.join(APP_DATA_FOLDER)
    }
    #[cfg(target_os = "macos")]
    {
        let home = std::env::var("HOME")
            .map(PathBuf::from)
            .unwrap_or_else(|_| PathBuf::from("."));
        home.join("Library")
            .join("Application Support")
            .join(APP_DATA_FOLDER)
    }
    #[cfg(all(not(windows), not(target_os = "macos")))]
    {
        let home = std::env::var("HOME")
            .map(PathBuf::from)
            .unwrap_or_else(|_| PathBuf::from("."));
        home.join(".config").join(APP_DATA_FOLDER)
    }
}

pub fn config_path() -> PathBuf {
    app_data_dir().join("settings.json")
}

pub fn load_settings() -> AppSettings {
    let path = config_path();
    if let Ok(content) = fs::read_to_string(&path) {
        if let Ok(mut parsed) = serde_json::from_str::<AppSettings>(&content) {
            parsed.migrate_duo_appearance();
            if SINGLE_CAT {
                parsed.cat_breed = default_cat_breed();
            } else if DUO_EDITION {
                let clean = crate::cats::sanitize_cat_id(&parsed.cat_breed);
                parsed.cat_breed = if crate::cats::cat_exists(&clean) {
                    clean
                } else {
                    default_cat_breed()
                };
            }
            if PET_EDITION {
                parsed.mcp_enabled = false;
            }
            parsed.scale = parsed.scale.clamp(0.20, 1.50);
            parsed.facing_angle = normalize_facing_angle(parsed.facing_angle);
            parsed.tail_key_mode = normalize_tail_key_mode(&parsed.tail_key_mode);
            parsed.tail_key_ids = normalize_tail_key_ids(&parsed.tail_key_ids);
            parsed.render_mode = normalize_cat_render_mode(&parsed.render_mode, &parsed.cat_breed);
            parsed.collar_color = normalize_collar_color(&parsed.collar_color);
            parsed.headphone_mode = normalize_headphone_mode(&parsed.headphone_mode);
            parsed.head_pat_swat_chance = normalize_head_pat_swat_chance(parsed.head_pat_swat_chance);
            parsed.mouse_rest_seconds = normalize_mouse_rest_seconds(parsed.mouse_rest_seconds);
            return parsed;
        }
    }
    AppSettings::default()
}

pub fn save_settings(settings: &AppSettings) {
    let _ = try_save_settings(settings);
}

pub fn try_save_settings(settings: &AppSettings) -> std::io::Result<()> {
    static NEXT_WRITE: AtomicUsize = AtomicUsize::new(0);
    let path = config_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let json = serde_json::to_string_pretty(settings).map_err(std::io::Error::other)?;
    let write_id = NEXT_WRITE.fetch_add(1, Ordering::Relaxed);
    let temporary_path = path.with_extension(format!("json.{}.{write_id}.tmp", std::process::id()));
    let result = fs::write(&temporary_path, json).and_then(|()| fs::rename(&temporary_path, path));
    if result.is_err() {
        let _ = fs::remove_file(temporary_path);
    }
    result
}

#[cfg(windows)]
pub fn set_windows_autostart(enabled: bool) -> Result<(), String> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegDeleteValueW, RegOpenKeyExW, RegSetValueExW, HKEY, HKEY_CURRENT_USER,
        KEY_SET_VALUE, REG_SZ,
    };

    fn to_wide(s: &str) -> Vec<u16> {
        OsStr::new(s)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    }

    let subkey = to_wide("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
    let value_name = to_wide(if HACHIWARE_ONLY {
        "KuroCatHachiware"
    } else if TUDOU_ONLY {
        "KuroCatTudou"
    } else if FACAI_ONLY {
        "KuroCatFacai"
    } else if DUO_EDITION {
        "KuroCatDuo"
    } else {
        "KuroCat"
    });
    let legacy_value_name = to_wide("KuroCatPet");

    unsafe {
        let mut hkey: HKEY = std::ptr::null_mut();
        let status = RegOpenKeyExW(
            HKEY_CURRENT_USER,
            subkey.as_ptr(),
            0,
            KEY_SET_VALUE,
            &mut hkey,
        );
        if status != 0 {
            return Err(format!("RegOpenKeyExW failed with code {}", status));
        }

        // Clean up legacy autostart key so users upgrading from <=v4.2 never run two copies
        if !PET_EDITION {
            let _ = RegDeleteValueW(hkey, legacy_value_name.as_ptr());
        }

        let result = if enabled {
            let exe = std::env::current_exe()
                .map_err(|e| e.to_string())?
                .to_string_lossy()
                .to_string();
            let quoted = format!("\"{}\"", exe);
            let data = to_wide(&quoted);
            let byte_len = (data.len() * std::mem::size_of::<u16>()) as u32;
            let st = RegSetValueExW(
                hkey,
                value_name.as_ptr(),
                0,
                REG_SZ,
                data.as_ptr() as *const u8,
                byte_len,
            );
            if st == 0 {
                Ok(())
            } else {
                Err(format!("RegSetValueExW failed with code {}", st))
            }
        } else {
            let _ = RegDeleteValueW(hkey, value_name.as_ptr());
            Ok(())
        };

        RegCloseKey(hkey);
        result
    }
}

#[cfg(target_os = "macos")]
pub fn set_windows_autostart(enabled: bool) -> Result<(), String> {
    let home = std::env::var("HOME").map_err(|e| e.to_string())?;
    let agents_dir = PathBuf::from(home).join("Library").join("LaunchAgents");
    let identifier = if HACHIWARE_ONLY {
        "com.kurocat.hachiware"
    } else if TUDOU_ONLY {
        "com.kurocat.tudou"
    } else if FACAI_ONLY {
        "com.kurocat.facai"
    } else if DUO_EDITION {
        "com.kurocat.duo"
    } else {
        "com.kurocat.pet"
    };
    let plist_path = agents_dir.join(format!("{identifier}.plist"));

    if enabled {
        fs::create_dir_all(&agents_dir).map_err(|e| e.to_string())?;
        let exe = std::env::current_exe()
            .map_err(|e| e.to_string())?
            .to_string_lossy()
            .to_string();
        let plist = format!(
            r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>{identifier}</string>
    <key>ProgramArguments</key>
    <array>
        <string>{}</string>
    </array>
    <key>RunAtLoad</key>
    <true/>
</dict>
</plist>
"#,
            exe
        );
        fs::write(plist_path, plist).map_err(|e| e.to_string())
    } else {
        if plist_path.exists() {
            let _ = fs::remove_file(plist_path);
        }
        Ok(())
    }
}

#[cfg(all(not(windows), not(target_os = "macos")))]
pub fn set_windows_autostart(enabled: bool) -> Result<(), String> {
    let config_root = std::env::var("XDG_CONFIG_HOME")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            let home = std::env::var("HOME").unwrap_or_else(|_| ".".to_string());
            PathBuf::from(home).join(".config")
        });
    let autostart_dir = config_root.join("autostart");
    let desktop_path = autostart_dir.join(if HACHIWARE_ONLY {
        "kurocat-hachiware.desktop"
    } else {
        "kurocat.desktop"
    });

    if enabled {
        fs::create_dir_all(&autostart_dir).map_err(|e| e.to_string())?;
        let exe = std::env::current_exe()
            .map_err(|e| e.to_string())?
            .to_string_lossy()
            .to_string();
        let entry = format!(
            "[Desktop Entry]\n\
             Type=Application\n\
             Name={name}\n\
             Comment=Minimalist desktop cat typing & mouse companion\n\
             Exec=\"{exe}\"\n\
             Icon=KuroCat\n\
             Terminal=false\n\
             X-GNOME-Autostart-enabled=true\n",
            name = if HACHIWARE_ONLY { APP_NAME } else { "KuroCat" },
            exe = exe.replace('"', "\\\"")
        );
        fs::write(desktop_path, entry).map_err(|e| e.to_string())
    } else {
        if desktop_path.exists() {
            let _ = fs::remove_file(desktop_path);
        }
        Ok(())
    }
}

#[cfg(windows)]
pub fn create_desktop_shortcut() -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;

    const CREATE_NO_WINDOW: u32 = 0x08000000;

    let exe_path = std::env::current_exe().map_err(|e| e.to_string())?;
    let exe_str = exe_path.to_string_lossy().replace('\'', "''");
    let work_dir = exe_path
        .parent()
        .map(|p| p.to_string_lossy().replace('\'', "''"))
        .unwrap_or_default();

    let script = format!(
        "$desktop = [Environment]::GetFolderPath('Desktop'); \
         $lnk = Join-Path $desktop '{shortcut}'; \
         $ws = New-Object -ComObject WScript.Shell; \
         $s = $ws.CreateShortcut($lnk); \
         $s.TargetPath = '{exe}'; \
         $s.WorkingDirectory = '{wd}'; \
         $s.IconLocation = '{exe},0'; \
         $s.Description = '{name}'; \
         $s.Save(); \
         Write-Output $lnk",
        exe = exe_str,
        wd = work_dir,
        shortcut = if HACHIWARE_ONLY {
            "KuroCat 小八版.lnk"
        } else if TUDOU_ONLY {
            "Tudou.lnk"
        } else if FACAI_ONLY {
            "Facai.lnk"
        } else if DUO_EDITION {
            "TudouFacai.lnk"
        } else {
            "KuroCat.lnk"
        },
        name = if PET_EDITION { format!("{APP_NAME}桌面宠物") } else { "KuroCat Desktop Companion".to_string() },
    );

    let output = Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", &script])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Failed to invoke PowerShell: {}", e))?;

    if output.status.success() {
        let path = String::from_utf8_lossy(&output.stdout).trim().to_string();
        Ok(path)
    } else {
        let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
        Err(if err.is_empty() {
            "Failed to create desktop shortcut".to_string()
        } else {
            err
        })
    }
}

#[cfg(not(windows))]
pub fn create_desktop_shortcut() -> Result<String, String> {
    Ok("Desktop shortcut is managed via Applications on this OS".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sculpted_cats_are_3d_even_with_legacy_2d_settings() {
        assert_eq!(normalize_cat_render_mode("2d", "orange-white-longhair"), "3d");
        assert_eq!(normalize_cat_render_mode("3d", "orange-white-longhair"), "3d");
        assert_eq!(normalize_cat_render_mode("2d", "tudou"), "3d");
        assert_eq!(normalize_cat_render_mode("3d", "tudou"), "3d");
        assert_eq!(normalize_cat_render_mode("2d", "hachiware"), "3d");
        assert_eq!(normalize_cat_render_mode("2d", "black"), if PET_EDITION { "3d" } else { "2d" });
    }

    #[test]
    fn legacy_cooperation_toggle_migrates_to_the_pair_appearance() {
        let mut legacy = serde_json::to_value(AppSettings::default()).unwrap();
        legacy["duoCooperation"] = serde_json::json!(true);
        let mut settings: AppSettings = serde_json::from_value(legacy).unwrap();
        settings.migrate_duo_appearance();
        let expected = if DUO_EDITION { DUO_CAT_ID.to_string() } else { default_cat_breed() };
        assert_eq!(settings.cat_breed, expected);
        assert!(serde_json::to_value(settings).unwrap().get("duoCooperation").is_none());
    }

    #[test]
    fn head_pat_swat_chance_defaults_and_normalizes() {
        let mut legacy = serde_json::to_value(AppSettings::default()).unwrap();
        legacy.as_object_mut().unwrap().remove("headPatSwatChance");
        let restored: AppSettings = serde_json::from_value(legacy).unwrap();
        assert_eq!(restored.head_pat_swat_chance, 1.0);
        let mut explicit = serde_json::to_value(AppSettings::default()).unwrap();
        explicit["headPatSwatChance"] = serde_json::json!(0.25);
        let preserved: AppSettings = serde_json::from_value(explicit).unwrap();
        assert_eq!(preserved.head_pat_swat_chance, 0.25);
        assert_eq!(normalize_head_pat_swat_chance(-1.0), 0.0);
        assert_eq!(normalize_head_pat_swat_chance(2.0), 1.0);
        assert_eq!(normalize_head_pat_swat_chance(f64::NAN), 1.0);
        assert_eq!(normalize_head_pat_swat_chance(0.3), 0.3);
    }

    #[test]
    fn mouse_rest_seconds_defaults_and_normalizes() {
        let mut legacy = serde_json::to_value(AppSettings::default()).unwrap();
        legacy.as_object_mut().unwrap().remove("mouseRestSeconds");
        let restored: AppSettings = serde_json::from_value(legacy).unwrap();
        assert_eq!(restored.mouse_rest_seconds, 4.0);
        let mut explicit = serde_json::to_value(AppSettings::default()).unwrap();
        explicit["mouseRestSeconds"] = serde_json::json!(8.0);
        let preserved: AppSettings = serde_json::from_value(explicit).unwrap();
        assert_eq!(preserved.mouse_rest_seconds, 8.0);
        assert_eq!(normalize_mouse_rest_seconds(0.0), 0.5);
        assert_eq!(normalize_mouse_rest_seconds(60.0), 30.0);
        assert_eq!(normalize_mouse_rest_seconds(f64::NAN), 4.0);
        assert_eq!(normalize_mouse_rest_seconds(6.0), 6.0);
        assert_eq!(normalize_mouse_rest_seconds(-1.0), -1.0);
        assert_eq!(normalize_mouse_rest_seconds(-8.0), -1.0);
    }

    #[test]
    fn tail_key_mode_normalizes_safely() {
        assert_eq!(normalize_tail_key_mode("smart"), "smart");
        assert_eq!(normalize_tail_key_mode(" CUSTOM "), "custom");
        assert_eq!(normalize_tail_key_mode("edge"), "edge");
        assert_eq!(normalize_tail_key_mode("OFF"), "off");
        assert_eq!(normalize_tail_key_mode("invalid"), "smart");
    }

    #[test]
    fn tail_key_ids_dedupes_and_sanitizes() {
        let raw = vec![
            "Enter".to_string(),
            " enter ".to_string(),
            "NP_0".to_string(),
            "bad-key!$".to_string(),
            "".to_string(),
        ];
        assert_eq!(
            normalize_tail_key_ids(&raw),
            vec!["enter".to_string(), "np_0".to_string(), "badkey".to_string()]
        );
    }

    #[test]
    fn legacy_settings_json_deserializes_with_tail_and_facing_defaults() {
        let legacy = r#"{
            "x": null,
            "y": null,
            "scale": 1.0,
            "alwaysOnTop": true,
            "clickThroughLocked": false,
            "showKeyBubbles": true,
            "soundEnabled": true,
            "autostart": false,
            "hachiwareFocusTongueChance": 0.2
        }"#;
        let parsed: AppSettings = serde_json::from_str(legacy).expect("legacy json should parse");
        assert_eq!(parsed.facing_angle, 0.0);
        assert!(!parsed.mirror_pet);
        assert!(!parsed.hide_hachiware_desk_props);
        assert!(!parsed.hide_hachiware_held_props);
        assert_eq!(parsed.hachiware_outfit, None);
        assert!(parsed.hachiware_holiday_outfits);
        assert_eq!(parsed.tail_key_mode, "smart");
        assert_eq!(parsed.tail_key_ids, default_tail_key_ids());
        let saved = serde_json::to_value(parsed).unwrap();
        assert!(saved.get("hachiwareFocusTongueChance").is_none());
    }

    #[test]
    fn hachiware_outfit_round_trips_in_settings() {
        let settings = AppSettings {
            hachiware_outfit: Some("christmas".to_string()),
            hachiware_holiday_outfits: false,
            hide_hachiware_held_props: true,
            ..AppSettings::default()
        };
        let json = serde_json::to_value(&settings).unwrap();
        assert_eq!(json["hachiwareOutfit"], "christmas");
        assert_eq!(json["hachiwareHolidayOutfits"], false);
        assert_eq!(json["hideHachiwareHeldProps"], true);
        let parsed: AppSettings = serde_json::from_value(json).unwrap();
        assert_eq!(parsed.hachiware_outfit.as_deref(), Some("christmas"));
        assert!(!parsed.hachiware_holiday_outfits);
        assert!(parsed.hide_hachiware_held_props);
    }

    #[test]
    fn facing_angle_clamps_and_round_trips_in_settings() {
        assert_eq!(normalize_facing_angle(-90.0), -45.0);
        assert_eq!(normalize_facing_angle(90.0), 45.0);
        assert_eq!(normalize_facing_angle(f64::NAN), 0.0);
        let settings = AppSettings {
            facing_angle: normalize_facing_angle(-27.8),
            ..AppSettings::default()
        };
        let json = serde_json::to_value(&settings).unwrap();
        assert_eq!(json["facingAngle"], -28.0);
        let parsed: AppSettings = serde_json::from_value(json).unwrap();
        assert_eq!(parsed.facing_angle, -28.0);
    }
}

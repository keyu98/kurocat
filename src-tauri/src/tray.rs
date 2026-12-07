use crate::config::{default_obs_port, AppSettings, APP_NAME, PET_EDITION};
use crate::{
    apply_breed_and_save, apply_keyboard_layout_and_save, apply_keyboard_orientation_and_save,
    apply_scale_and_save, apply_tail_key_mode_and_save, is_pet_visible, reset_window_position,
    set_pet_always_on_top, set_pet_visible, shutdown_pet_windows, AppState,
};
use tauri::image::Image;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Listener, Manager};

fn default_tray_tooltip() -> &'static str {
    if PET_EDITION {
        return APP_NAME;
    }
    #[cfg(windows)]
    {
        if crate::win_is_elevated() {
            return "KuroCat（管理员 · 游戏模式就绪）";
        }
    }
    "KuroCat"
}

pub fn setup_tray(app: &AppHandle, initial: &AppSettings) -> tauri::Result<()> {
    #[cfg(windows)]
    let display_menu = crate::windows_display::create_menu(app)?;
    #[cfg(target_os = "macos")]
    let display_menu = crate::macos_window::create_display_menu(app)?;
    let toggle_show = MenuItem::with_id(
        app,
        "toggle_show",
        if PET_EDITION { format!("显示 / 隐藏{APP_NAME}") } else { "显示 / 隐藏小黑猫".to_string() },
        true,
        None::<&str>,
    )?;
    let pause_guard = CheckMenuItem::with_id(
        app,
        "pause_guard",
        "暂停监听并隐藏（游戏反作弊护航）",
        true,
        false,
        None::<&str>,
    )?;
    #[cfg(any(feature = "duo", feature = "hachiware-only"))]
    let feather_wand = MenuItem::with_id(
        app,
        "feather_wand",
        "逗猫棒模式（开始 / 退出）",
        crate::feather_wand::supported(),
        None::<&str>,
    )?;
    #[cfg(any(feature = "duo", feature = "hachiware-only"))]
    let fishing = MenuItem::with_id(app, "fishing", "钓鱼模式（开始 / 退出）", crate::fishing::supported(), None::<&str>)?;
    #[cfg(any(feature = "duo", feature = "hachiware-only"))]
    let fishing_journal = MenuItem::with_id(app, "fishing_journal", "打开鱼篓与图鉴", false, None::<&str>)?;
    #[cfg(windows)]
    let restart_as_admin = {
        let elevated = crate::win_is_elevated();
        let label = if elevated {
            "✓ 已管理员运行（游戏键鼠就绪）"
        } else {
            "以管理员身份重启（捕获游戏键鼠）"
        };
        MenuItem::with_id(app, "restart_as_admin", label, !elevated, None::<&str>)?
    };
    let click_through_label = if cfg!(target_os = "macos") {
        "锁定鼠标穿透（按住 Option 可临时操作）"
    } else {
        "锁定鼠标穿透（按住 Alt 可临时操作）"
    };
    let click_through = CheckMenuItem::with_id(
        app,
        "click_through",
        click_through_label,
        true,
        initial.click_through_locked,
        None::<&str>,
    )?;
    let key_bubbles = CheckMenuItem::with_id(
        app,
        "key_bubbles",
        "显示悬浮按键气泡",
        true,
        initial.show_key_bubbles,
        None::<&str>,
    )?;
    let privacy_guard = CheckMenuItem::with_id(
        app,
        "privacy_guard",
        "输入密码自动闭眼防偷窥",
        true,
        initial.privacy_password_guard,
        None::<&str>,
    )?;
    let sound_toggle = CheckMenuItem::with_id(
        app,
        "sound_toggle",
        "摸头呼噜声",
        true,
        initial.sound_enabled,
        None::<&str>,
    )?;
    let always_on_top = CheckMenuItem::with_id(
        app,
        "always_on_top",
        "始终置顶显示",
        true,
        initial.always_on_top,
        None::<&str>,
    )?;
    let autostart = CheckMenuItem::with_id(
        app,
        "autostart",
        "开机自动启动",
        true,
        initial.autostart,
        None::<&str>,
    )?;
    let mcp_toggle = CheckMenuItem::with_id(
        app,
        "mcp_toggle",
        "开启 MCP 扩展服务",
        true,
        initial.mcp_enabled,
        None::<&str>,
    )?;

    let obs_port = if initial.obs_port == 0 { default_obs_port() } else { initial.obs_port };
    let obs_toggle = CheckMenuItem::with_id(
        app,
        "obs_toggle",
        format!("开启 OBS 透明直播源 (127.0.0.1:{})", obs_port),
        true,
        initial.obs_enabled,
        None::<&str>,
    )?;
    let obs_hide_pet = CheckMenuItem::with_id(
        app,
        "obs_hide_pet",
        "仅 OBS 显示（隐藏桌面猫）",
        true,
        initial.obs_enabled && initial.obs_hide_pet,
        None::<&str>,
    )?;
    let obs_open_browser = MenuItem::with_id(
        app,
        "obs_open_browser",
        "在浏览器中预览 OBS 透明源",
        true,
        None::<&str>,
    )?;
    let obs_menu = Submenu::with_items(
        app,
        "OBS 透明直播源",
        true,
        &[&obs_toggle, &obs_hide_pet, &obs_open_browser],
    )?;

    #[cfg(not(any(feature = "tudou-only", feature = "duo", feature = "hachiware-only")))]
    let breed_menu = {
        let breed_black = MenuItem::with_id(app, "breed_black", "经典小黑猫", true, None::<&str>)?;
        let breed_ragdoll = MenuItem::with_id(app, "breed_ragdoll", "暖奶茶布偶猫", true, None::<&str>)?;
        let breed_orange = MenuItem::with_id(app, "breed_orange", "大橘猫（虎斑）", true, None::<&str>)?;
        let breed_calico = MenuItem::with_id(app, "breed_calico", "三花猫", true, None::<&str>)?;
        let breed_tuxedo = MenuItem::with_id(app, "breed_tuxedo", "奶牛猫", true, None::<&str>)?;
        let breed_siamese = MenuItem::with_id(app, "breed_siamese", "暹罗猫", true, None::<&str>)?;
        let breed_dafeiyu = MenuItem::with_id(app, "breed_dafeiyu", "🐳 大肥鱼（鲸鱼娘）", true, None::<&str>)?;
        Submenu::with_items(
            app,
            "角色外观",
            true,
            &[
                &breed_black,
                &breed_ragdoll,
                &breed_orange,
                &breed_calico,
                &breed_tuxedo,
                &breed_siamese,
                &breed_dafeiyu,
            ],
        )?
    };

    #[cfg(all(feature = "duo", not(any(feature = "tudou-only", feature = "hachiware-only"))))]
    let breed_menu = {
        let submenu = Submenu::new(app, "角色外观", true)?;
        for cat in crate::cats::builtin_cats() {
            let item = MenuItem::with_id(
                app, format!("duo-breed:{}", cat.id),
                if cfg!(any(windows, target_os = "macos")) {
                    cat.name.replace('&', "&&")
                } else {
                    cat.name
                },
                true, None::<&str>,
            )?;
            submenu.append(&item)?;
        }
        submenu
    };

    let scale_25 = MenuItem::with_id(app, "scale_25", "25%（迷你）", true, None::<&str>)?;
    let scale_50 = MenuItem::with_id(app, "scale_50", "50%（小巧）", true, None::<&str>)?;
    let scale_75 = MenuItem::with_id(app, "scale_75", "75%（适中）", true, None::<&str>)?;
    let scale_100 = MenuItem::with_id(app, "scale_100", "100%（默认）", true, None::<&str>)?;
    let scale_125 = MenuItem::with_id(app, "scale_125", "125%（偏大）", true, None::<&str>)?;
    let scale_150 = MenuItem::with_id(app, "scale_150", "150%（大号）", true, None::<&str>)?;
    let scale_menu = Submenu::with_items(
        app,
        "缩放大小",
        true,
        &[&scale_25, &scale_50, &scale_75, &scale_100, &scale_125, &scale_150],
    )?;

    let kb_65 = MenuItem::with_id(app, "kb_65", "65% 紧凑键盘", true, None::<&str>)?;
    let kb_108 = MenuItem::with_id(app, "kb_108", "108 键全尺寸（含小键盘）", true, None::<&str>)?;
    let kb_sep = PredefinedMenuItem::separator(app)?;
    let kb_cat = MenuItem::with_id(app, "kb_cat", "面向猫咪（180° 真实视角）", true, None::<&str>)?;
    let kb_viewer = MenuItem::with_id(app, "kb_viewer", "面向观众（正向字母易读）", true, None::<&str>)?;
    let kb_menu = Submenu::with_items(
        app,
        "键盘配列与方向",
        true,
        &[&kb_65, &kb_108, &kb_sep, &kb_cat, &kb_viewer],
    )?;

    let tail_smart = MenuItem::with_id(app, "tail_smart", "智能第三只手（忙时出尾）", true, None::<&str>)?;
    let tail_custom = MenuItem::with_id(app, "tail_custom", "自定义尾巴按键", true, None::<&str>)?;
    let tail_edge = MenuItem::with_id(app, "tail_edge", "近尾边缘区（不拆 WASD）", true, None::<&str>)?;
    let tail_off = MenuItem::with_id(app, "tail_off", "仅摆动不拍键", true, None::<&str>)?;
    let tail_sep = PredefinedMenuItem::separator(app)?;
    let tail_pick = MenuItem::with_id(app, "tail_pick_keys", "🐾 在键盘上点选尾巴按键…", true, None::<&str>)?;
    let tail_menu = Submenu::with_items(
        app,
        "尾巴拍键模式",
        true,
        &[
            &tail_smart,
            &tail_custom,
            &tail_edge,
            &tail_off,
            &tail_sep,
            &tail_pick,
        ],
    )?;

    let reset_pos = MenuItem::with_id(app, "reset_pos", "重置位置到右下角", true, None::<&str>)?;
    #[cfg(windows)]
    let desktop_shortcut =
        MenuItem::with_id(app, "desktop_shortcut", format!("创建桌面快捷方式 ({APP_NAME})"), true, None::<&str>)?;
    #[cfg(target_os = "macos")]
    let mac_input_menu = {
        let mac_reconnect = MenuItem::with_id(
            app,
            "mac_reconnect_input",
            "重新连接键盘监听（兼容 Karabiner）",
            true,
            None::<&str>,
        )?;
        let mac_diag = MenuItem::with_id(
            app,
            "mac_diagnose_input",
            "查看键盘监听与权限诊断",
            true,
            None::<&str>,
        )?;
        let mac_sep = PredefinedMenuItem::separator(app)?;
        let mac_open_listen = MenuItem::with_id(
            app,
            "mac_open_input_monitoring",
            "打开「输入监控」隐私设置",
            true,
            None::<&str>,
        )?;
        let mac_open_ax = MenuItem::with_id(
            app,
            "mac_open_accessibility",
            "打开「辅助功能」隐私设置",
            true,
            None::<&str>,
        )?;
        Submenu::with_items(
            app,
            "键盘监听与权限",
            true,
            &[
                &mac_reconnect,
                &mac_diag,
                &mac_sep,
                &mac_open_listen,
                &mac_open_ax,
            ],
        )?
    };
    #[cfg(any(feature = "hachiware-only", not(any(feature = "facai-only", feature = "tudou-only"))))]
    let check_update = MenuItem::with_id(
        app,
        "check_update",
        format!("检查更新 (v{})", crate::updater::CURRENT_VERSION),
        true,
        None::<&str>,
    )?;
    let quit = MenuItem::with_id(app, "quit", format!("退出 {APP_NAME}"), true, None::<&str>)?;

    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;

    #[cfg(windows)]
    let menu = Menu::with_items(
        app,
        &[
            &toggle_show,
            #[cfg(any(feature = "duo", feature = "hachiware-only"))]
            &feather_wand,
            #[cfg(any(feature = "duo", feature = "hachiware-only"))]
            &fishing,
            #[cfg(any(feature = "duo", feature = "hachiware-only"))]
            &fishing_journal,
            &pause_guard,
            &restart_as_admin,
            &sep1,
            &click_through,
            &privacy_guard,
            &key_bubbles,
            #[cfg(not(feature = "hachiware-only"))]
            &sound_toggle,
            &always_on_top,
            #[cfg(not(any(feature = "tudou-only", feature = "hachiware-only")))]
            &breed_menu,
            &kb_menu,
            &tail_menu,
            &scale_menu,
            &desktop_shortcut,
            &display_menu,
            &reset_pos,
            &autostart,
            &obs_menu,
            #[cfg(not(any(feature = "facai-only", feature = "tudou-only", feature = "duo", feature = "hachiware-only")))]
            &mcp_toggle,
            #[cfg(any(feature = "hachiware-only", not(any(feature = "facai-only", feature = "tudou-only"))))]
            &check_update,
            &sep2,
            &quit,
        ],
    )?;

    #[cfg(target_os = "macos")]
    let menu = Menu::with_items(
        app,
        &[
            &toggle_show,
            #[cfg(any(feature = "duo", feature = "hachiware-only"))]
            &feather_wand,
            #[cfg(any(feature = "duo", feature = "hachiware-only"))]
            &fishing,
            #[cfg(any(feature = "duo", feature = "hachiware-only"))]
            &fishing_journal,
            &pause_guard,
            &sep1,
            &click_through,
            &privacy_guard,
            &key_bubbles,
            #[cfg(not(feature = "hachiware-only"))]
            &sound_toggle,
            &always_on_top,
            #[cfg(not(any(feature = "tudou-only", feature = "hachiware-only")))]
            &breed_menu,
            &kb_menu,
            &tail_menu,
            &scale_menu,
            &mac_input_menu,
            &display_menu,
            &reset_pos,
            &autostart,
            &obs_menu,
            #[cfg(not(any(feature = "facai-only", feature = "tudou-only", feature = "duo", feature = "hachiware-only")))]
            &mcp_toggle,
            #[cfg(any(feature = "hachiware-only", not(any(feature = "facai-only", feature = "tudou-only"))))]
            &check_update,
            &sep2,
            &quit,
        ],
    )?;

    #[cfg(all(not(windows), not(target_os = "macos")))]
    let menu = Menu::with_items(
        app,
        &[
            &toggle_show,
            #[cfg(any(feature = "duo", feature = "hachiware-only"))]
            &feather_wand,
            #[cfg(any(feature = "duo", feature = "hachiware-only"))]
            &fishing,
            #[cfg(any(feature = "duo", feature = "hachiware-only"))]
            &fishing_journal,
            &pause_guard,
            &sep1,
            &click_through,
            &privacy_guard,
            &key_bubbles,
            #[cfg(not(feature = "hachiware-only"))]
            &sound_toggle,
            &always_on_top,
            #[cfg(not(any(feature = "tudou-only", feature = "hachiware-only")))]
            &breed_menu,
            &kb_menu,
            &tail_menu,
            &scale_menu,
            &reset_pos,
            &autostart,
            &obs_menu,
            #[cfg(not(any(feature = "facai-only", feature = "tudou-only", feature = "duo", feature = "hachiware-only")))]
            &mcp_toggle,
            #[cfg(any(feature = "hachiware-only", not(any(feature = "facai-only", feature = "tudou-only"))))]
            &check_update,
            &sep2,
            &quit,
        ],
    )?;

    #[cfg(all(feature = "facai-only", not(any(feature = "tudou-only", feature = "hachiware-only"))))]
    let icon = Image::from_bytes(include_bytes!("../icons/facai-tray.png"))?;
    #[cfg(not(any(feature = "facai-only", feature = "tudou-only", feature = "duo", feature = "hachiware-only")))]
    let icon = Image::from_bytes(include_bytes!("../icons/tray-icon.png"))?;
    #[cfg(all(feature = "tudou-only", not(feature = "hachiware-only")))]
    let icon = Image::from_bytes(include_bytes!("../icons/tudou-tray.png"))?;
    #[cfg(all(feature = "duo", not(any(feature = "facai-only", feature = "tudou-only", feature = "hachiware-only"))))]
    let icon = Image::from_bytes(include_bytes!("../icons/duo-tray.png"))?;
    #[cfg(feature = "hachiware-only")]
    let icon = Image::from_bytes(include_bytes!("../icons/hachiware.png"))?;
    let pause_guard_for_click = pause_guard.clone();

    // Keep tray checkmarks synchronized when settings change from right-click menu, toast, or MCP.
    {
        let ct = click_through.clone();
        let kb = key_bubbles.clone();
        let pg = privacy_guard.clone();
        let st = sound_toggle.clone();
        let aot = always_on_top.clone();
        let auto = autostart.clone();
        let ot = obs_toggle.clone();
        let oh = obs_hide_pet.clone();
        let mt = mcp_toggle.clone();
        app.listen("kuro-settings", move |ev| {
            if let Ok(s) = serde_json::from_str::<AppSettings>(ev.payload()) {
                let _ = ct.set_checked(s.click_through_locked);
                let _ = kb.set_checked(s.show_key_bubbles);
                let _ = pg.set_checked(s.privacy_password_guard);
                let _ = st.set_checked(s.sound_enabled);
                let _ = aot.set_checked(s.always_on_top);
                let _ = auto.set_checked(s.autostart);
                let _ = ot.set_checked(s.obs_enabled);
                let _ = oh.set_checked(s.obs_enabled && s.obs_hide_pet);
                let _ = mt.set_checked(s.mcp_enabled);
            }
        });
    }

    #[cfg(any(feature = "hachiware-only", all(feature = "duo", not(any(feature = "facai-only", feature = "tudou-only")))))]
    app.listen("kuro-update-status", move |event| {
        let Ok(status) = serde_json::from_str::<crate::updater::UpdateProgressEvent>(event.payload()) else {
            return;
        };
        let Some(info) = status.info else { return };
        let label = if info.has_update && info.download_url.is_some() {
            format!("更新至 v{}", info.latest_version)
        } else {
            format!("检查更新 (v{})", info.current_version)
        };
        let _ = check_update.set_text(label);
    });

    #[cfg(any(feature = "duo", feature = "hachiware-only"))]
    app.listen("kuro-fishing-active", move |event| {
        let _ = fishing_journal.set_enabled(event.payload() == "true");
    });

    TrayIconBuilder::with_id("kuro-tray")
        .icon(icon)
        .tooltip(default_tray_tooltip())
        .menu(&menu)
        .show_menu_on_left_click(cfg!(target_os = "macos"))
        .on_tray_icon_event(move |tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app = tray.app_handle();
                let state = app.state::<AppState>();
                if state.paused_guard.load(std::sync::atomic::Ordering::SeqCst) {
                    state
                        .paused_guard
                        .store(false, std::sync::atomic::Ordering::SeqCst);
                    crate::input_hook::set_hooks_paused(false);
                    let _ = pause_guard_for_click.set_checked(false);
                    let _ = tray.set_tooltip(Some(default_tray_tooltip()));
                    set_pet_visible(app, true);
                } else {
                    let vis = is_pet_visible(app);
                    set_pet_visible(app, !vis);
                }
            }
        })
        .on_menu_event(move |app, event| {
            let state = app.state::<AppState>();
            match event.id().as_ref() {
                #[cfg(any(feature = "duo", feature = "hachiware-only"))]
                "feather_wand" => {
                    let handle = app.clone();
                    tauri::async_runtime::spawn(async move {
                        if let Err(error) = crate::feather_wand::toggle_feather_wand(handle).await {
                            eprintln!("[kurocat] {error}");
                        }
                    });
                }
                #[cfg(any(feature = "duo", feature = "hachiware-only"))]
                "fishing" | "fishing_journal" => {
                    let handle = app.clone();
                    let journal = event.id().as_ref() == "fishing_journal";
                    tauri::async_runtime::spawn(async move {
                        let result = if journal {
                            crate::fishing::open_fishing_journal(handle).await
                        } else {
                            crate::fishing::toggle_fishing(handle).await
                        };
                        if let Err(error) = result {
                            eprintln!("[kurocat] {error}");
                        }
                    });
                }
                "toggle_show" => {
                    if state.paused_guard.load(std::sync::atomic::Ordering::SeqCst) {
                        state
                            .paused_guard
                            .store(false, std::sync::atomic::Ordering::SeqCst);
                        crate::input_hook::set_hooks_paused(false);
                        let _ = pause_guard.set_checked(false);
                        if let Some(tray) = app.tray_by_id("kuro-tray") {
                            let _ = tray.set_tooltip(Some(default_tray_tooltip()));
                        }
                        set_pet_visible(app, true);
                    } else {
                        let next_vis = !is_pet_visible(app);
                        if next_vis {
                            let mut s = state.settings.lock().unwrap();
                            if s.obs_hide_pet {
                                s.obs_hide_pet = false;
                                crate::config::save_settings(&s);
                                let _ = obs_hide_pet.set_checked(false);
                                let _ = app.emit("kuro-settings", s.clone());
                            }
                        }
                        set_pet_visible(app, next_vis);
                    }
                }
                "pause_guard" => {
                    let next = !state
                        .paused_guard
                        .load(std::sync::atomic::Ordering::SeqCst);
                    state
                        .paused_guard
                        .store(next, std::sync::atomic::Ordering::SeqCst);
                    crate::input_hook::set_hooks_paused(next);
                    let _ = pause_guard.set_checked(next);
                    if let Some(tray) = app.tray_by_id("kuro-tray") {
                        let tip = if next {
                            "KuroCat（已暂停监听 · 反作弊护航中）"
                        } else {
                            default_tray_tooltip()
                        };
                        let _ = tray.set_tooltip(Some(tip));
                    }
                    set_pet_visible(app, !next);
                }
                #[cfg(windows)]
                "restart_as_admin" => {
                    if !crate::win_is_elevated() {
                        crate::win_restart_as_admin(app.clone());
                    }
                }
                "click_through" => {
                    let mut s = state.settings.lock().unwrap();
                    s.click_through_locked = !s.click_through_locked;
                    let locked = s.click_through_locked;
                    crate::config::save_settings(&s);
                    let _ = click_through.set_checked(locked);
                    let _ = app.emit("kuro-settings", s.clone());
                }
                "key_bubbles" => {
                    let mut s = state.settings.lock().unwrap();
                    s.show_key_bubbles = !s.show_key_bubbles;
                    let enabled = s.show_key_bubbles;
                    crate::config::save_settings(&s);
                    let _ = key_bubbles.set_checked(enabled);
                    let _ = app.emit("kuro-settings", s.clone());
                }
                "privacy_guard" => {
                    let mut s = state.settings.lock().unwrap();
                    s.privacy_password_guard = !s.privacy_password_guard;
                    let enabled = s.privacy_password_guard;
                    crate::config::save_settings(&s);
                    let _ = privacy_guard.set_checked(enabled);
                    let _ = app.emit("kuro-settings", s.clone());
                }
                "sound_toggle" => {
                    let mut s = state.settings.lock().unwrap();
                    s.sound_enabled = !s.sound_enabled;
                    let enabled = s.sound_enabled;
                    crate::config::save_settings(&s);
                    let _ = sound_toggle.set_checked(enabled);
                    let _ = app.emit("kuro-settings", s.clone());
                }
                "always_on_top" => {
                    let (on_top, updated) = {
                        let mut s = state.settings.lock().unwrap();
                        s.always_on_top = !s.always_on_top;
                        let on_top = s.always_on_top;
                        crate::config::save_settings(&s);
                        (on_top, s.clone())
                    };
                    let _ = always_on_top.set_checked(on_top);
                    set_pet_always_on_top(app, on_top);
                    let _ = app.emit("kuro-settings", updated);
                }
                "autostart" => {
                    let mut s = state.settings.lock().unwrap();
                    let next = !s.autostart;
                    if crate::config::set_windows_autostart(next).is_ok() {
                        s.autostart = next;
                        crate::config::save_settings(&s);
                        let _ = autostart.set_checked(next);
                        let _ = app.emit("kuro-settings", s.clone());
                    }
                }
                "obs_toggle" => {
                    let (enabled, port, updated) = {
                        let mut s = state.settings.lock().unwrap();
                        s.obs_enabled = !s.obs_enabled;
                        if !s.obs_enabled {
                            s.obs_hide_pet = false;
                        }
                        if s.obs_port == 0 {
                            s.obs_port = default_obs_port();
                        }
                        crate::config::save_settings(&s);
                        (s.obs_enabled, s.obs_port, s.clone())
                    };
                    crate::obs::sync_obs_server(app, enabled, port);
                    let _ = obs_toggle.set_checked(enabled);
                    if !enabled {
                        let _ = obs_hide_pet.set_checked(false);
                        if !state.paused_guard.load(std::sync::atomic::Ordering::Relaxed) {
                            set_pet_visible(app, true);
                        }
                    }
                    let _ = app.emit("kuro-settings", updated);
                }
                "obs_hide_pet" => {
                    let (hide_now, port, updated) = {
                        let mut s = state.settings.lock().unwrap();
                        let next_hide = !(s.obs_enabled && s.obs_hide_pet);
                        if next_hide && !s.obs_enabled {
                            s.obs_enabled = true;
                        }
                        if s.obs_port == 0 {
                            s.obs_port = default_obs_port();
                        }
                        s.obs_hide_pet = next_hide;
                        crate::config::save_settings(&s);
                        (next_hide, s.obs_port, s.clone())
                    };
                    crate::obs::sync_obs_server(app, updated.obs_enabled, port);
                    let _ = obs_toggle.set_checked(updated.obs_enabled);
                    let _ = obs_hide_pet.set_checked(hide_now);
                    if !state.paused_guard.load(std::sync::atomic::Ordering::Relaxed) {
                        set_pet_visible(app, !hide_now);
                    }
                    let _ = app.emit("kuro-settings", updated);
                }
                "obs_open_browser" => {
                    let (port, enabled_changed, updated) = {
                        let mut s = state.settings.lock().unwrap();
                        if s.obs_port == 0 {
                            s.obs_port = default_obs_port();
                        }
                        let changed = !s.obs_enabled;
                        if changed {
                            s.obs_enabled = true;
                            crate::config::save_settings(&s);
                        }
                        (s.obs_port, changed, s.clone())
                    };
                    crate::obs::sync_obs_server(app, true, port);
                    if enabled_changed {
                        let _ = obs_toggle.set_checked(true);
                        let _ = app.emit("kuro-settings", updated);
                    }
                    crate::updater::open_url_in_browser(&crate::obs::obs_url(port));
                }
                "mcp_toggle" => {
                    let mut s = state.settings.lock().unwrap();
                    s.mcp_enabled = !s.mcp_enabled;
                    let enabled = s.mcp_enabled;
                    state
                        .mcp_enabled
                        .store(enabled, std::sync::atomic::Ordering::Relaxed);
                    crate::config::save_settings(&s);
                    let _ = mcp_toggle.set_checked(enabled);
                    let _ = app.emit("kuro-settings", s.clone());
                }
                "breed_black" => apply_breed_and_save(app, "black"),
                "breed_ragdoll" => apply_breed_and_save(app, "ragdoll"),
                "breed_orange" => apply_breed_and_save(app, "orange-tabby"),
                "breed_calico" => apply_breed_and_save(app, "calico"),
                "breed_tuxedo" => apply_breed_and_save(app, "tuxedo"),
                "breed_siamese" => apply_breed_and_save(app, "siamese"),
                "breed_dafeiyu" => apply_breed_and_save(app, "dafeiyu"),
                "scale_25" => apply_scale_and_save(app, 0.25),
                "scale_50" => apply_scale_and_save(app, 0.5),
                "scale_75" => apply_scale_and_save(app, 0.75),
                "scale_100" => apply_scale_and_save(app, 1.0),
                "scale_125" => apply_scale_and_save(app, 1.25),
                "scale_150" => apply_scale_and_save(app, 1.5),
                "kb_65" => apply_keyboard_layout_and_save(app, "65"),
                "kb_108" => apply_keyboard_layout_and_save(app, "108"),
                "kb_cat" => apply_keyboard_orientation_and_save(app, "cat"),
                "kb_viewer" => apply_keyboard_orientation_and_save(app, "viewer"),
                "tail_smart" => apply_tail_key_mode_and_save(app, "smart"),
                "tail_custom" => apply_tail_key_mode_and_save(app, "custom"),
                "tail_edge" => apply_tail_key_mode_and_save(app, "edge"),
                "tail_off" => apply_tail_key_mode_and_save(app, "off"),
                "tail_pick_keys" => {
                    set_pet_visible(app, true);
                    let _ = app.emit("kuro-open-tail-picker", ());
                }
                "desktop_shortcut" => {
                    let _ = crate::config::create_desktop_shortcut();
                }
                #[cfg(target_os = "macos")]
                "mac_reconnect_input" => {
                    crate::input_hook::macos_hook::trigger_macos_reconnect();
                }
                #[cfg(target_os = "macos")]
                "mac_diagnose_input" => {
                    crate::input_hook::macos_hook::show_macos_diagnostics_dialog();
                }
                #[cfg(target_os = "macos")]
                "mac_open_input_monitoring" => {
                    crate::input_hook::macos_hook::open_macos_privacy_pane("input_monitoring");
                }
                #[cfg(target_os = "macos")]
                "mac_open_accessibility" => {
                    crate::input_hook::macos_hook::open_macos_privacy_pane("accessibility");
                }
                "check_update" if crate::updater::ENABLED => {
                    let app = app.clone();
                    set_pet_visible(&app, true);
                    std::thread::spawn(move || crate::updater::check_or_install_from_tray(&app));
                }
                "reset_pos" => reset_window_position(app),
                "quit" => {
                    shutdown_pet_windows();
                    app.exit(0);
                }
                _ => {
                    #[cfg(all(feature = "duo", not(feature = "hachiware-only")))]
                    if let Some(breed) = event.id().as_ref().strip_prefix("duo-breed:") {
                        apply_breed_and_save(app, breed);
                        return;
                    }
                    #[cfg(windows)]
                    crate::windows_display::handle_menu(app, event.id().as_ref());
                    #[cfg(target_os = "macos")]
                    crate::macos_window::handle_display_menu(app, event.id().as_ref());
                }
            }
        })
        .build(app)?;

    Ok(())
}

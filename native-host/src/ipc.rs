use crate::data::HostData;
use crate::engine::{EnginePhase, RestEngine, rest_home_label};
use serde_json::{Value, json};
use std::sync::mpsc::Sender;

#[derive(Clone, Debug)]
pub enum HostCommand {
    OpenHome,
    OpenPage {
        page: String,
        query: String,
        title: String,
        width: u32,
        height: u32,
    },
    FitHome { content_height: u32 },
    StartRest,
    HideRest,
    HidePreRest,
    HideShutdown,
    ShowPreRest { remaining_ms: u64 },
    ShowShutdown { label: String, remaining_ms: u64 },
    SetPreRestLayout { layout: String },
    SetShutdownLayout { layout: String },
    TryEmergencySkip { password: String },
    EmergencyFailed,
    ContinueWork,
    Quit,
}

pub fn handle_ipc(
    data: &mut HostData,
    engine: &mut RestEngine,
    commands: &Sender<HostCommand>,
    ns: &str,
    method: &str,
    args: &[Value],
) -> Result<Value, String> {
    match (ns, method) {
        ("pocket", "overlayState") => Ok(serde_json::to_value(engine.snapshot()).unwrap_or(json!({}))),
        ("pocket", "getSettings") => Ok(data.public_settings()),
        ("pocket", "saveSettings") => data.save_settings_patch(args.first().unwrap_or(&json!({}))),
        ("pocket", "pocketSummary") => {
            let snapshot = engine.tick();
            Ok(json!({
                "restLabel": rest_home_label(data.rest_enabled(), &snapshot),
                "vaultUnlocked": data.vault_unlocked,
                "restEnabled": data.rest_enabled(),
                "phase": snapshot.phase,
                "workRemainingMs": snapshot.work_remaining_ms,
                "restRemainingMs": snapshot.rest_remaining_ms
            }))
        }
        ("pocket", "pocketExtendWork") => {
            let minutes = args.first().and_then(|value| value.as_u64()).unwrap_or(0) as u32;
            if ![10, 15, 30].contains(&minutes) {
                return Ok(json!({ "ok": false, "message": "仅支持延长 10 / 15 / 30 分钟" }));
            }
            if engine.extend_work(minutes) {
                Ok(json!({ "ok": true }))
            } else {
                Ok(json!({ "ok": false, "message": "仅在工作计时阶段可以延长本段" }))
            }
        }
        ("pocket", "homeWidgetsGet") => Ok(data.home_widgets()),
        ("pocket", "homeWidgetsSaveCountdowns") => {
            let items = args.first().cloned().unwrap_or(json!([]));
            data.write_wrapped("home-widgets.json", &json!({ "countdowns": items }))?;
            Ok(data.home_widgets())
        }
        ("pocket", "homeWidgetsSaveCountdown") => Ok(data.home_widgets()),
        ("pocket", "homeFeedGetPrefs") => Ok(data.home_feed_prefs()),
        ("pocket", "homeFeedWeather") => Ok(data.weather_view()),
        ("pocket", "homeFeedSetWeatherCity") => {
            let city = args.first().and_then(|value| value.as_str()).unwrap_or("").trim();
            let mut prefs = data.home_feed_prefs();
            if let Some(object) = prefs.as_object_mut() {
                object.insert("weatherCity".to_string(), json!(city));
            }
            data.write_wrapped("home-feed.json", &prefs)?;
            Ok(json!({ "prefs": data.home_feed_prefs(), "weather": data.weather_view() }))
        }
        ("pocket", "homeFeedSaveHotPrefs") => {
            let input = args.first().cloned().unwrap_or(json!({}));
            let mut prefs = data.home_feed_prefs();
            if let Some(object) = prefs.as_object_mut() {
                if let Some(sources) = input.get("hotSources") {
                    object.insert("hotSources".to_string(), sources.clone());
                }
                if let Some(active) = input.get("activeHotSource") {
                    object.insert("activeHotSource".to_string(), active.clone());
                }
            }
            data.write_wrapped("home-feed.json", &prefs)?;
            Ok(data.home_feed_prefs())
        }
        ("pocket", "homeFeedHotList") => {
            let source = args.first().and_then(|value| value.as_str());
            Ok(data.hot_list(source))
        }
        ("pocket", "homeFeedOpenLink") => Ok(json!({ "ok": true })),
        ("pocket", "homeToolsGet") => Ok(data.home_tools()),
        ("pocket", "homeToolsSave") => {
            let tools = args.first().cloned().unwrap_or(json!([]));
            data.write_wrapped("home-tools.json", &json!({ "tools": tools }))?;
            Ok(data.home_tools())
        }
        ("pocket", "decideOptionsGet") => Ok(data.decide_options()),
        ("pocket", "decideOptionsSave") => {
            let options = args.first().cloned().unwrap_or(json!([]));
            data.write_wrapped("decide-options.json", &json!({ "options": options }))?;
            Ok(data.decide_options())
        }
        ("pocket", "almanacGetDay") => {
            let date_key = args.first().and_then(|value| value.as_str()).unwrap_or("");
            Ok(data.almanac_day(date_key))
        }
        ("pocket", "timelessqHolidays") => {
            let year = args.first().and_then(|value| value.as_i64()).unwrap_or(2026) as i32;
            Ok(data.holidays(year))
        }
        ("pocket", "timelessqHistory") => {
            let date_key = args.first().and_then(|value| value.as_str()).unwrap_or("");
            Ok(data.history(date_key))
        }
        ("pocket", "timelessqNutrition") | ("pocket", "timelessqRecipe") => {
            Ok(fetch_food(method == "timelessqRecipe", args.first().unwrap_or(&json!({}))))
        }
        ("pocket", "cloudGet") => Ok(data.cloud_view()),
        ("pocket", "cloudSave") => crate::ops::cloud_save(data, args.first().unwrap_or(&json!({}))),
        ("pocket", "cloudBackup") => crate::ops::cloud_backup(data),
        ("pocket", "cloudRestore") => {
            if !confirm_yes("用备份密码解密云端备份，并覆盖本机数据？", "只覆盖这份备份里有的类别。此操作不能撤销。") {
                return Ok(json!({ "ok": false, "cancelled": true }));
            }
            crate::ops::cloud_restore(data)
        }
        ("pocket", "haxunState") | ("pocket", "haxunRefresh") => Ok(data.haxun_state()),
        ("pocket", "haxunSave") => crate::ops::haxun_save(data, args.first().unwrap_or(&json!({}))),
        ("pocket", "haxunForget") => crate::ops::haxun_forget(data),
        ("pocket", "haxunEnabled") => {
            let mut prefs = crate::data::read_json(&data.data_dir.join("haxun-autofill.json")).unwrap_or(json!({}));
            if let Some(object) = prefs.as_object_mut() {
                object.insert("enabled".to_string(), json!(args.first().and_then(|value| value.as_bool()).unwrap_or(false)));
            }
            crate::data::write_json(&data.data_dir.join("haxun-autofill.json"), &prefs)?;
            Ok(data.haxun_state())
        }
        ("pocket", "haxunSetTotpAccount") | ("pocket", "haxunSetHotkey") => {
            let mut prefs = crate::data::read_json(&data.data_dir.join("haxun-autofill.json")).unwrap_or(json!({}));
            if let Some(object) = prefs.as_object_mut() {
                if method == "haxunSetTotpAccount" {
                    object.insert("totpAccountId".to_string(), args.first().cloned().unwrap_or(json!("")));
                } else {
                    object.insert("hotkey".to_string(), args.first().cloned().unwrap_or(json!("")));
                }
            }
            crate::data::write_json(&data.data_dir.join("haxun-autofill.json"), &prefs)?;
            Ok(data.haxun_state())
        }
        ("pocket", "haxunTriggerScan") => crate::ops::haxun_fill_once(data),
        ("pocket", "homeHotkeysGet") => Ok(data.home_hotkeys()),
        ("pocket", "homeHotkeysSave") => Ok(data.home_hotkeys()),
        ("pocket", "fitHomeWindow") => {
            let height = args.first().and_then(|value| value.as_u64()).unwrap_or(0) as u32;
            let _ = commands.send(HostCommand::FitHome { content_height: height });
            Ok(json!({ "height": height }))
        }
        ("pocket", "openAuthenticator") => {
            send_page(commands, "authenticator", "", "私人口袋 — 认证器", 520, 720);
            Ok(Value::Null)
        }
        ("pocket", "openVault") => {
            send_page(commands, "vault", "", "私人口袋 — 密码工具箱", 860, 720);
            Ok(Value::Null)
        }
        ("pocket", "openNotes") => {
            send_page(commands, "notes", "", "私人口袋 — 备忘录", 980, 760);
            Ok(Value::Null)
        }
        ("pocket", "openClipboard") => {
            send_page(commands, "clipboard", "", "私人口袋 — 剪贴板", 560, 640);
            Ok(Value::Null)
        }
        ("pocket", "openDevbox") => {
            send_page(commands, "devbox", "", "私人口袋 — 开发工具箱", 980, 760);
            Ok(Value::Null)
        }
        ("pocket", "openRestSettings") => {
            send_tool(commands, "rest");
            Ok(Value::Null)
        }
        ("pocket", "openToolView") => {
            let view = args.first().and_then(|value| value.as_str()).unwrap_or("rest");
            send_tool(commands, view);
            Ok(Value::Null)
        }
        ("pocket", "continueWork") => {
            engine.continue_work();
            let _ = commands.send(HostCommand::HideRest);
            Ok(Value::Null)
        }
        ("pocket", "emergencySkip") => {
            let password = args.first().and_then(|value| value.as_str()).unwrap_or("");
            if !data.verify_emergency_password(password) {
                return Ok(json!({ "ok": false, "message": "密码错误" }));
            }
            engine.emergency_skip();
            let _ = commands.send(HostCommand::HideRest);
            Ok(json!({ "ok": true }))
        }
        ("pocket", "extendWorkWithPassword") => {
            let minutes = args
                .first()
                .and_then(|value| value.as_u64().or_else(|| value.get("minutes").and_then(|item| item.as_u64())))
                .unwrap_or(0) as u32;
            let password = args
                .get(1)
                .and_then(|value| value.as_str())
                .or_else(|| args.first().and_then(|value| value.get("password")).and_then(|value| value.as_str()))
                .unwrap_or("");
            if !data.verify_emergency_password(password) {
                return Ok(json!({ "ok": false, "message": "密码错误" }));
            }
            if engine.extend_work(minutes) {
                let _ = commands.send(HostCommand::HidePreRest);
                Ok(json!({ "ok": true }))
            } else {
                Ok(json!({ "ok": false, "message": "当前无法延长" }))
            }
        }
        ("pocket", "dismissPreRestToast") => {
            let _ = commands.send(HostCommand::HidePreRest);
            Ok(Value::Null)
        }
        ("pocket", "dismissShutdownToast") => {
            let _ = commands.send(HostCommand::HideShutdown);
            Ok(Value::Null)
        }
        ("pocket", "setPreRestLayout") => {
            let layout = args.first().and_then(|value| value.as_str()).unwrap_or("main");
            let _ = commands.send(HostCommand::SetPreRestLayout { layout: layout.to_string() });
            Ok(json!({ "ok": true }))
        }
        ("pocket", "setShutdownLayout") => {
            let layout = args.first().and_then(|value| value.as_str()).unwrap_or("main");
            let _ = commands.send(HostCommand::SetShutdownLayout { layout: layout.to_string() });
            Ok(json!({ "ok": true }))
        }
        ("pocket", "setupPassword") | ("pocket", "completeOnboarding") => Ok(json!({ "ok": true })),
        ("pocket", "cancelShutdown") => {
            let password = args
                .first()
                .and_then(|value| value.as_str())
                .or_else(|| args.first().and_then(|value| value.get("password")).and_then(|value| value.as_str()))
                .unwrap_or("");
            if !data.verify_emergency_password(password) {
                return Ok(json!({ "ok": false, "message": "密码错误" }));
            }
            let scope = args.get(1).and_then(|value| value.as_str()).unwrap_or("once");
            let mut settings = data.settings();
            crate::shutdown::apply_cancel(&mut settings, scope);
            crate::data::write_json(&data.data_dir.join("settings.json"), &settings)?;
            let _ = commands.send(HostCommand::HideShutdown);
            Ok(json!({ "ok": true }))
        }
        ("pocket", "deferShutdown") => {
            let password = args
                .first()
                .and_then(|value| value.as_str())
                .or_else(|| args.first().and_then(|value| value.get("password")).and_then(|value| value.as_str()))
                .unwrap_or("");
            if !data.verify_emergency_password(password) {
                return Ok(json!({ "ok": false, "message": "密码错误" }));
            }
            let minutes = args.get(1).and_then(|value| value.as_u64()).unwrap_or(0);
            if ![15, 30].contains(&minutes) {
                return Ok(json!({ "ok": false, "message": "仅支持推迟 15 或 30 分钟" }));
            }
            let mut settings = data.settings();
            crate::shutdown::apply_defer(&mut settings, minutes);
            crate::data::write_json(&data.data_dir.join("settings.json"), &settings)?;
            let _ = commands.send(HostCommand::HideShutdown);
            Ok(json!({ "ok": true }))
        }
        ("notes", "list") => {
            let filter = args.first().and_then(|value| value.as_str()).unwrap_or("all");
            Ok(data.notes_list_filtered(filter))
        }
        ("notes", "get") => {
            let id = args.first().and_then(|value| value.as_str()).unwrap_or("");
            Ok(data.note_get(id))
        }
        ("notes", "openLink") => Ok(json!({ "ok": true })),
        ("notes", "save") => crate::ops::notes_save(data, args.first().unwrap_or(&json!({}))),
        ("notes", "setPinned") => {
            let id = args.first().and_then(|value| value.get("id")).and_then(|value| value.as_str()).unwrap_or("");
            let pinned = args.first().and_then(|value| value.get("pinned")).cloned().unwrap_or(json!(false));
            crate::ops::notes_patch(data, id, "pinned", pinned)
        }
        ("notes", "setStatus") => {
            let id = args.first().and_then(|value| value.get("id")).and_then(|value| value.as_str()).unwrap_or("");
            let status = args.first().and_then(|value| value.get("status")).cloned().unwrap_or(json!("todo"));
            crate::ops::notes_patch(data, id, "status", status)
        }
        ("notes", "remove") => {
            let id = args.first().and_then(|value| value.as_str()).unwrap_or("");
            let title = data
                .note_get(id)
                .get("title")
                .and_then(|value| value.as_str())
                .unwrap_or("这条备忘录")
                .to_string();
            if !confirm_yes(&format!("确定删除「{title}」？"), "删除后无法恢复。") {
                let listed = data.notes_list();
                return Ok(json!({ "ok": false, "cancelled": true, "notes": listed.get("notes").cloned().unwrap_or(json!([])), "loadError": null }));
            }
            crate::ops::notes_remove(data, id)
        }
        ("clipboardHistory", "list") => Ok(clipboard_public(data)),
        ("clipboardHistory", "copy") => clipboard_copy(data, args.first().and_then(|value| value.as_u64()).unwrap_or(0) as usize),
        ("clipboardHistory", "clear") => {
            if !confirm_yes("确定清空本机保存的复制记录？", "文字和图片都会删掉。只删除私人口袋里的列表。") {
                return Ok(json!({ "ok": false, "cancelled": true, "items": clipboard_public(data).get("items").cloned().unwrap_or(json!([])) }));
            }
            data.clipboard_items.clear();
            data.persist_clipboard()?;
            Ok(json!({ "ok": true, "items": [] }))
        }
        ("authenticator", "listAccounts") => Ok(json!(data.authenticator_public())),
        ("authenticator", "liveCodes") => Ok(json!(data.authenticator_codes())),
        ("authenticator", "meta") => Ok(json!({
            "encryptionAvailable": true,
            "storagePath": data.data_dir.join("authenticator").join("accounts.enc.json").to_string_lossy(),
            "count": data.authenticator_public().len(),
            "loadError": null
        })),
        ("authenticator", "addAccount") => crate::ops::authenticator_add(data, args.first().unwrap_or(&json!({}))),
        ("authenticator", "removeAccounts") => {
            let ids = args.first().and_then(|value| value.as_array()).cloned().unwrap_or_default();
            if ids.is_empty() {
                return Ok(json!({ "removed": 0 }));
            }
            if !confirm_yes(&format!("确定删除选中的 {} 个账号？", ids.len()), "删除后无法恢复。若其它设备仍需该码，请先导出备份。") {
                return Ok(json!({ "removed": 0, "cancelled": true }));
            }
            Ok(crate::ops::authenticator_remove(data, &ids))
        }
        ("authenticator", "revealSecret") | ("authenticator", "copySecret") => {
            let id = args.first().and_then(|value| value.as_str()).unwrap_or("");
            let secret = data.authenticator_accounts.iter().find(|account| account.get("id").and_then(|value| value.as_str()) == Some(id)).and_then(|account| account.get("secret").and_then(|value| value.as_str())).unwrap_or("");
            if method == "copySecret" {
                if !confirm_yes("即将把 Base32 密钥复制到剪贴板", "复制后请尽快粘贴并清空剪贴板。") {
                    return Ok(json!({ "cancelled": true }));
                }
                crate::clipboard_win::write_text(secret)?;
                Ok(json!({ "ok": true }))
            } else {
                if !confirm_yes("即将显示 Base32 密钥", "请确保周围无人窥视。密钥等同于账号第二因素。") {
                    return Ok(json!({ "cancelled": true }));
                }
                Ok(json!({ "secret": secret }))
            }
        }
        ("authenticator", "copyCode") => {
            let id = args.first().and_then(|value| value.as_str()).unwrap_or("");
            let code = data.authenticator_codes().into_iter().find(|item| item.get("id").and_then(|value| value.as_str()) == Some(id)).and_then(|item| item.get("code").and_then(|value| value.as_str()).map(|text| text.to_string())).unwrap_or_default();
            crate::clipboard_win::write_text(&code)?;
            Ok(json!({ "ok": true, "code": code }))
        }
        ("authenticator", "setDefault") => {
            let id = args.first().and_then(|value| value.as_str()).unwrap_or("");
            for account in &mut data.authenticator_accounts {
                if let Some(object) = account.as_object_mut() {
                    let current = object.get("id").and_then(|value| value.as_str()).unwrap_or("");
                    object.insert("isDefault".to_string(), json!(current == id));
                }
            }
            crate::ops::persist_authenticator(data)?;
            Ok(json!({ "ok": true }))
        }
        ("authenticator", "otpauthUri") => crate::ops::authenticator_otpauth(data, args.first().and_then(|value| value.as_str()).unwrap_or("")).map(|uri| json!(uri)),
        ("authenticator", "qrDataUrl") => crate::ops::authenticator_qr(data, args.first().and_then(|value| value.as_str()).unwrap_or("")),
        ("authenticator", "exportAccounts") => {
            if !confirm_yes("即将导出账号的明文密钥", "导出文件含完整 otpauth URI 与 Base32 密钥，等同于二因素凭据。") {
                return Ok(json!({ "cancelled": true }));
            }
            let picked = rfd::FileDialog::new().set_file_name("私人口袋-认证器.json").save_file();
            if let Some(path) = picked {
                let payload = json!({
                    "exportedAt": "",
                    "app": "mypocket-authenticator",
                    "warning": "含明文 TOTP 密钥，请妥善保管。",
                    "accounts": data.authenticator_accounts
                });
                std::fs::write(&path, serde_json::to_string_pretty(&payload).unwrap_or_default()).map_err(|error| error.to_string())?;
                Ok(json!({ "ok": true, "path": path.to_string_lossy(), "count": data.authenticator_accounts.len() }))
            } else {
                Ok(json!({ "cancelled": true }))
            }
        }
        ("authenticator", "scanAllScreens") => Ok(json!({ "ok": true, "hits": crate::scan::scan_all_screens() })),
        ("authenticator", "startRegionScan") => {
            send_page(commands, "auth-capture", "", "框选二维码", 800, 600);
            Ok(json!({ "ok": true }))
        }
        ("authenticator", "submitRegionScan") => {
            let region = args.first().cloned().unwrap_or(Value::Null);
            if region.is_null() {
                return Ok(json!({ "ok": false, "message": "已取消框选" }));
            }
            let x = region.get("x").and_then(|value| value.as_i64()).unwrap_or(0) as i32;
            let y = region.get("y").and_then(|value| value.as_i64()).unwrap_or(0) as i32;
            let width = region.get("width").and_then(|value| value.as_i64()).unwrap_or(0) as i32;
            let height = region.get("height").and_then(|value| value.as_i64()).unwrap_or(0) as i32;
            if let Some(uri) = crate::scan::scan_region(x, y, width, height) {
                Ok(json!({ "ok": true, "uri": uri }))
            } else {
                Ok(json!({ "ok": false, "message": "未在选区识别到 otpauth 二维码" }))
            }
        }
        ("authenticator", "pickImageScan") => {
            let picked = rfd::FileDialog::new().add_filter("图片", &["png", "jpg", "jpeg", "bmp"]).pick_file();
            if let Some(path) = picked {
                if let Some(uri) = crate::scan::scan_image_file(&path.to_string_lossy()) {
                    Ok(json!({ "ok": true, "uri": uri }))
                } else {
                    Ok(json!({ "ok": false, "message": "图片中未识别到 otpauth 二维码" }))
                }
            } else {
                Ok(json!({ "ok": false, "message": "已取消" }))
            }
        }
        ("authenticator", "showItemInFolder") => Ok(Value::Null),
        ("vault", "status") => Ok(data.vault_status()),
        ("vault", "unlock") => {
            let password = args.first().and_then(|value| value.as_str()).unwrap_or("");
            Ok(data.unlock_vault(password))
        }
        ("vault", "lock") => Ok(data.lock_vault()),
        ("vault", "groups") => Ok(data.vault_groups_public()),
        ("vault", "saveEntry") => crate::ops::vault_save_entry(data, args.first().unwrap_or(&json!({}))),
        ("vault", "saveGroup") => crate::ops::vault_save_group(data, args.first().unwrap_or(&json!({}))),
        ("vault", "createGroup") => {
            let group = crate::ops::vault_save_group(data, &json!({ "name": args.first().and_then(|value| value.as_str()).unwrap_or("") }))?;
            let mut result = data.vault_groups_public();
            if let Some(object) = result.as_object_mut() {
                object.insert("group".to_string(), json!({ "id": group.get("id"), "name": group.get("name") }));
            }
            Ok(result)
        }
        ("vault", "removeGroup") => {
            let id = args.first().and_then(|value| value.as_str()).unwrap_or("");
            let name = data
                .vault_groups
                .iter()
                .find(|group| group.get("id").and_then(|value| value.as_str()) == Some(id))
                .and_then(|group| group.get("name").and_then(|value| value.as_str()))
                .unwrap_or("这个分组")
                .to_string();
            if !confirm_yes(&format!("确定删除分组「{name}」？"), "分组里的密码会改为未分组，不会被删除。") {
                return Ok(json!({ "ok": false, "cancelled": true, "status": data.vault_status() }));
            }
            crate::ops::vault_remove_group(data, id)
        }
        ("vault", "removeEntry") => {
            let id = args.first().and_then(|value| value.as_str()).unwrap_or("");
            let name = data
                .vault_entries
                .iter()
                .find(|entry| entry.get("id").and_then(|value| value.as_str()) == Some(id))
                .and_then(|entry| entry.get("siteName").and_then(|value| value.as_str()))
                .unwrap_or("这条密码")
                .to_string();
            if !confirm_yes(&format!("确定删除「{name}」？"), "删除后无法恢复。若还需要这份密码，请先导出加密备份。") {
                return Ok(json!({ "ok": false, "cancelled": true, "status": data.vault_status() }));
            }
            crate::ops::vault_remove_entry(data, id)
        }
        ("vault", "copyField") => {
            let id = args.first().and_then(|value| value.get("id")).and_then(|value| value.as_str()).unwrap_or("");
            let field = args.first().and_then(|value| value.get("field")).and_then(|value| value.as_str()).unwrap_or("");
            crate::ops::vault_copy_field(data, id, field)
        }
        ("vault", "openUrl") => Ok(json!({ "ok": true })),
        ("vault", "generatePassword") => {
            let length = args.first().and_then(|value| value.get("length")).and_then(|value| value.as_u64()).unwrap_or(16);
            let symbols = args.first().and_then(|value| value.get("includeSymbols")).and_then(|value| value.as_bool()).unwrap_or(true);
            Ok(json!({ "password": crate::ops::generate_password(length, symbols) }))
        }
        ("vault", "exportBackup") | ("vault", "importBackup") => Ok(json!({ "ok": true, "status": data.vault_status() })),
        ("vault", "setIdleMinutes") => Ok(json!({ "idleLockMinutes": args.first().and_then(|value| value.as_u64()).unwrap_or(5), "status": data.vault_status() })),
        ("vault", "setRequireUnlockPassword") => {
            let required = args.first().and_then(|value| value.as_bool()).unwrap_or(true);
            data.write_wrapped("vault-prefs.json", &json!({ "requireUnlockPassword": required }))?;
            Ok(json!({ "ok": true, "prefs": { "requireUnlockPassword": required }, "status": data.vault_status() }))
        }
        ("vault", "acknowledgeWarning") => Ok(data.vault_status()),
        ("vault", "abandon") => Ok(json!({ "ok": true, "status": data.lock_vault() })),
        ("vault", "showItemInFolder") => Ok(Value::Null),
        ("devbox", "get") => Ok(json!({
            "drafts": data.devbox_drafts,
            "prefs": data.wrapped_data("devbox/prefs.json")
        })),
        ("devbox", "patch") => {
            if let (Some(target), Some(patch)) = (data.devbox_drafts.as_object_mut(), args.first().and_then(|value| value.as_object())) {
                for (key, value) in patch {
                    target.insert(key.clone(), value.clone());
                }
            }
            Ok(data.devbox_drafts.clone())
        }
        ("devbox", "clearField") => {
            let field = args.first().and_then(|value| value.as_str()).unwrap_or("");
            data.devbox_undo = Some(data.devbox_drafts.clone());
            if let Some(object) = data.devbox_drafts.as_object_mut() {
                object.insert(field.to_string(), json!(""));
            }
            Ok(data.devbox_drafts.clone())
        }
        ("devbox", "undo") => {
            if let Some(previous) = data.devbox_undo.take() {
                data.devbox_drafts = previous;
            }
            Ok(data.devbox_drafts.clone())
        }
        ("devbox", "clearAll") => {
            data.devbox_drafts = crate::data::default_devbox_drafts();
            Ok(data.devbox_drafts.clone())
        }
        ("devbox", "savePrefs") => {
            data.write_wrapped("devbox/prefs.json", args.first().unwrap_or(&json!({})))?;
            Ok(data.wrapped_data("devbox/prefs.json"))
        }
        ("devbox", "openFile") => {
            let picked = rfd::FileDialog::new().pick_file();
            if let Some(path) = picked {
                let text = std::fs::read_to_string(path).unwrap_or_default();
                Ok(json!({ "ok": true, "text": text }))
            } else {
                Ok(json!({ "ok": false, "message": "已取消" }))
            }
        }
        ("devbox", "md5") => Ok(json!(crate::ops::md5_hex(args.first().and_then(|value| value.as_str()).unwrap_or("")))),
        ("devbox", "bcryptHash") => Ok(json!(bcrypt::hash(args.first().and_then(|value| value.as_str()).unwrap_or(""), 10).unwrap_or_default())),
        ("devbox", "bcryptVerify") => Ok(json!(bcrypt::verify(args.first().and_then(|value| value.as_str()).unwrap_or(""), args.get(1).and_then(|value| value.as_str()).unwrap_or("")).unwrap_or(false))),
        ("devbox", "cipher") => Ok(json!({ "error": "开发工具箱加解密仍走页面本地计算" })),
        _ => Err(format!("未接通 {ns}.{method}")),
    }
}

pub fn tick_runtime(data: &HostData, engine: &mut RestEngine, commands: &Sender<HostCommand>) {
    if !data.rest_enabled() {
        return;
    }
    let snapshot = engine.tick();
    if snapshot.phase == EnginePhase::Resting || snapshot.phase == EnginePhase::AwaitContinue {
        let _ = commands.send(HostCommand::StartRest);
        let _ = commands.send(HostCommand::HidePreRest);
    } else if snapshot.pre_rest_warning {
        let _ = commands.send(HostCommand::ShowPreRest {
            remaining_ms: snapshot.work_remaining_ms,
        });
    } else {
        let _ = commands.send(HostCommand::HidePreRest);
    }
    let _ = commands;
}

pub fn tick_shutdown(
    data: &HostData,
    runtime: &mut crate::shutdown::ShutdownRuntime,
    commands: &Sender<HostCommand>,
    events: &crate::http::EventHub,
) {
    let mut settings = data.settings();
    match crate::shutdown::evaluate(&settings, runtime) {
        crate::shutdown::ShutdownDecision::Noop | crate::shutdown::ShutdownDecision::HideWarn => {
            runtime.warning_shown_for_key.clear();
            let _ = commands.send(HostCommand::HideShutdown);
        }
        crate::shutdown::ShutdownDecision::Warn {
            remaining_ms,
            shutdown_at_label,
            slot_key,
            deferred,
            silent,
        } => {
            if !deferred {
                runtime.armed_slot_key = slot_key.clone();
                if let Some(object) = settings.as_object_mut() {
                    object.insert("shutdownArmedSlot".to_string(), json!(slot_key.clone()));
                }
                let _ = crate::data::write_json(&data.data_dir.join("settings.json"), &settings);
            }
            if silent {
                let _ = commands.send(HostCommand::HideShutdown);
                return;
            }
            runtime.warning_shown_for_key = slot_key;
            events.broadcast(
                "shutdown:state",
                json!({
                    "shutdownAtLabel": shutdown_at_label,
                    "remainingMs": remaining_ms,
                    "deferred": deferred
                }),
            );
            let _ = commands.send(HostCommand::ShowShutdown {
                label: shutdown_at_label,
                remaining_ms,
            });
        }
        crate::shutdown::ShutdownDecision::ConsumeSkipNext | crate::shutdown::ShutdownDecision::MissedSlot { .. } => {
            runtime.armed_slot_key.clear();
            if let Some(object) = settings.as_object_mut() {
                object.insert("shutdownSkipNext".to_string(), json!(false));
                object.insert("shutdownSkippedSlot".to_string(), json!(""));
                object.insert("shutdownArmedSlot".to_string(), json!(""));
            }
            let _ = crate::data::write_json(&data.data_dir.join("settings.json"), &settings);
            let _ = commands.send(HostCommand::HideShutdown);
        }
        crate::shutdown::ShutdownDecision::Shutdown => {
            let _ = commands.send(HostCommand::HideShutdown);
            let _ = std::process::Command::new("shutdown").args(["/s", "/t", "0"]).spawn();
        }
    }
}

pub fn poll_clipboard(data: &mut HostData) {
    let mut changed = false;
    if let Some((id, png_base64)) = crate::clipboard_win::read_image_png() {
        if id != data.last_clipboard_image {
            data.last_clipboard_image = id.clone();
            data.clipboard_items.retain(|item| {
                !(item.get("kind").and_then(|value| value.as_str()) == Some("image")
                    && item.get("id").and_then(|value| value.as_str()) == Some(id.as_str()))
            });
            data.clipboard_items.insert(0, json!({ "kind": "image", "id": id, "pngBase64": png_base64 }));
            changed = true;
        }
    }
    if let Some(text) = crate::clipboard_win::read_text() {
        if !text.is_empty() && text != data.last_clipboard_text {
            data.last_clipboard_text = text.clone();
            data.clipboard_items.retain(|item| {
                !(item.get("kind").and_then(|value| value.as_str()) == Some("text")
                    && item.get("text").and_then(|value| value.as_str()) == Some(text.as_str()))
            });
            data.clipboard_items.insert(0, json!({ "kind": "text", "text": text }));
            changed = true;
        } else if !text.is_empty() {
            data.last_clipboard_text = text;
        }
    }
    if changed {
        data.clipboard_items.truncate(50);
        let _ = data.persist_clipboard();
    }
}

fn confirm_yes(message: &str, detail: &str) -> bool {
    rfd::MessageDialog::new()
        .set_title("私人口袋")
        .set_description(&format!("{message}\n\n{detail}"))
        .set_buttons(rfd::MessageButtons::YesNo)
        .show()
        == rfd::MessageDialogResult::Yes
}

fn local_date_key() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let secs = SystemTime::now().duration_since(UNIX_EPOCH).map(|item| item.as_secs()).unwrap_or(0) + 8 * 3600;
    let days = secs / 86400;
    // 1970-01-01 起算，只给关机「当天取消」用。
    let mut year = 1970i32;
    let mut remain = days as i64;
    loop {
        let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
        let year_days = if leap { 366 } else { 365 };
        if remain < year_days {
            break;
        }
        remain -= year_days;
        year += 1;
    }
    let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
    let month_days = [31, if leap { 29 } else { 28 }, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    let mut month = 1;
    for days_in_month in month_days {
        if remain < days_in_month {
            break;
        }
        remain -= days_in_month;
        month += 1;
    }
    format!("{year:04}-{month:02}-{:02}", remain + 1)
}

fn maybe_shutdown_toast(data: &HostData, commands: &Sender<HostCommand>) {
    let settings = data.settings();
    if settings.get("dailyShutdownEnabled").and_then(|value| value.as_bool()) != Some(true) {
        let _ = commands.send(HostCommand::HideShutdown);
        return;
    }
    let time = settings.get("shutdownTime").and_then(|value| value.as_str()).unwrap_or("23:30");
    let warn = settings.get("shutdownWarnMinutes").and_then(|value| value.as_u64()).unwrap_or(5);
    let now = chrono_like_now();
    if let Some(remaining) = shutdown_remaining_ms(time, now) {
        if remaining <= warn * 60_000 {
            let _ = commands.send(HostCommand::ShowShutdown {
                label: time.to_string(),
                remaining_ms: remaining,
            });
            return;
        }
    }
    let _ = commands.send(HostCommand::HideShutdown);
}

fn chrono_like_now() -> (u32, u32) {
    use std::time::{SystemTime, UNIX_EPOCH};
    let secs = SystemTime::now().duration_since(UNIX_EPOCH).map(|item| item.as_secs()).unwrap_or(0) + 8 * 3600;
    let day_secs = (secs % 86400) as u32;
    (day_secs / 3600, (day_secs % 3600) / 60)
}

fn shutdown_remaining_ms(time: &str, now: (u32, u32)) -> Option<u64> {
    let parts: Vec<&str> = time.split(':').collect();
    if parts.len() != 2 {
        return None;
    }
    let hour = parts[0].parse::<u32>().ok()?;
    let minute = parts[1].parse::<u32>().ok()?;
    let target = hour * 60 + minute;
    let current = now.0 * 60 + now.1;
    if target >= current {
        Some(u64::from(target - current) * 60_000)
    } else {
        None
    }
}

fn clipboard_public(data: &HostData) -> Value {
    let items = data
        .clipboard_items
        .iter()
        .map(|item| {
            if item.get("kind").and_then(|value| value.as_str()) == Some("image") {
                let thumb = item
                    .get("pngBase64")
                    .and_then(|value| value.as_str())
                    .map(|png| format!("data:image/png;base64,{png}"))
                    .unwrap_or_default();
                json!({ "kind": "image", "thumb": thumb })
            } else {
                let text = item.get("text").and_then(|value| value.as_str()).unwrap_or("");
                json!({ "kind": "text", "preview": text.chars().take(180).collect::<String>() })
            }
        })
        .collect::<Vec<_>>();
    json!({ "items": items })
}

fn clipboard_copy(data: &mut HostData, index: usize) -> Result<Value, String> {
    let item = data.clipboard_items.get(index).cloned().ok_or_else(|| "这条记录不存在".to_string())?;
    if item.get("kind").and_then(|value| value.as_str()) == Some("text") {
        let text = item.get("text").and_then(|value| value.as_str()).unwrap_or("");
        crate::clipboard_win::write_text(text)?;
    }
    Ok(json!({ "ok": true, "items": clipboard_public(data).get("items").cloned().unwrap_or(json!([])) }))
}

fn fetch_food(recipe: bool, input: &Value) -> Value {
    let keyword = input.get("keyword").and_then(|value| value.as_str()).unwrap_or("").trim();
    let page = input.get("page").and_then(|value| value.as_u64()).unwrap_or(1);
    if keyword.is_empty() {
        return json!({ "ok": false, "page": { "count": 0, "totalPages": 0, "pageSize": 10, "currentPage": 1, "items": [] }, "fromCache": false, "message": "请输入食物名称" });
    }
    let path = if recipe { "food/recipe" } else { "food/nutrition" };
    let url = format!("https://api.timelessq.com/{path}?keyword={keyword}&page={page}&pageSize=8");
    match ureq::get(&url).call() {
        Ok(mut response) => {
            let text = response.body_mut().read_to_string().unwrap_or_default();
            let body: Value = serde_json::from_str(&text).unwrap_or(json!({}));
            json!({ "ok": true, "page": body.get("data").cloned().unwrap_or(body), "fromCache": false })
        }
        Err(error) => json!({ "ok": false, "page": { "count": 0, "totalPages": 0, "pageSize": 10, "currentPage": 1, "items": [] }, "fromCache": false, "message": error.to_string() }),
    }
}

fn send_page(commands: &Sender<HostCommand>, page: &str, query: &str, title: &str, width: u32, height: u32) {
    let _ = commands.send(HostCommand::OpenPage {
        page: page.to_string(),
        query: query.to_string(),
        title: title.to_string(),
        width,
        height,
    });
}

fn send_tool(commands: &Sender<HostCommand>, view: &str) {
    let (title, width, height) = match view {
        "backup" => ("私人口袋 — 备份", 640, 720),
        "haxun" => ("私人口袋 — 安全助手", 640, 780),
        "calendar" => ("私人口袋 — 万年历", 980, 760),
        "food" => ("私人口袋 — 食谱", 980, 760),
        "kinship" => ("私人口袋 — 称呼计算", 860, 720),
        "mortgage" => ("私人口袋 — 房贷计算器", 860, 720),
        "decide" => ("私人口袋 — 做个决定", 860, 720),
        _ => ("私人口袋 — 设置提醒", 520, 720),
    };
    send_page(commands, "settings", &format!("view={view}"), title, width, height);
}

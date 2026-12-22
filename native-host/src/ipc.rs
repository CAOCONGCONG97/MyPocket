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
        ("pocket", "timelessqNutrition") | ("pocket", "timelessqRecipe") => Ok(json!({
            "ok": false,
            "page": { "count": 0, "totalPages": 0, "pageSize": 10, "currentPage": 1, "items": [] },
            "fromCache": false,
            "message": "食谱联网检索尚未接到新宿主"
        })),
        ("pocket", "cloudGet") => Ok(data.cloud_view()),
        ("pocket", "cloudSave") => Ok(data.cloud_view()),
        ("pocket", "cloudBackup") | ("pocket", "cloudRestore") => {
            Ok(json!({ "ok": false, "message": "云备份尚未接到新宿主" }))
        }
        ("pocket", "haxunState") | ("pocket", "haxunRefresh") => Ok(data.haxun_state()),
        ("pocket", "haxunSave")
        | ("pocket", "haxunForget")
        | ("pocket", "haxunEnabled")
        | ("pocket", "haxunSetTotpAccount")
        | ("pocket", "haxunSetHotkey")
        | ("pocket", "haxunTriggerScan") => Ok(data.haxun_state()),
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
        ("pocket", "extendWorkWithPassword") => Ok(json!({ "ok": false, "message": "休息前提醒尚未接到新宿主" })),
        ("pocket", "dismissPreRestToast")
        | ("pocket", "setPreRestLayout")
        | ("pocket", "setShutdownLayout")
        | ("pocket", "dismissShutdownToast")
        | ("pocket", "setupPassword")
        | ("pocket", "completeOnboarding")
        | ("pocket", "cancelShutdown")
        | ("pocket", "deferShutdown") => Ok(json!({ "ok": true })),
        ("notes", "list") => Ok(data.notes_list()),
        ("notes", "get") => {
            let id = args.first().and_then(|value| value.as_str()).unwrap_or("");
            Ok(data.note_get(id))
        }
        ("notes", "openLink") => Ok(json!({ "ok": true })),
        ("notes", "save") | ("notes", "setPinned") | ("notes", "setStatus") | ("notes", "remove") => {
            Ok(json!({ "ok": false, "message": "备忘录写入尚未接到新宿主" }))
        }
        ("clipboardHistory", "list") => Ok(data.clipboard_list()),
        ("clipboardHistory", "copy") => Ok(json!({ "ok": false, "message": "剪贴板写回尚未接到新宿主" })),
        ("clipboardHistory", "clear") => Ok(json!({ "ok": false, "cancelled": true, "items": data.clipboard_list().get("items").cloned().unwrap_or(json!([])) })),
        ("authenticator", "listAccounts") => Ok(json!(data.authenticator_public())),
        ("authenticator", "liveCodes") => Ok(json!(data.authenticator_codes())),
        ("authenticator", "meta") => Ok(json!({
            "encryptionAvailable": true,
            "storagePath": data.data_dir.join("authenticator").join("accounts.enc.json").to_string_lossy(),
            "count": data.authenticator_public().len(),
            "loadError": null
        })),
        ("authenticator", "addAccount")
        | ("authenticator", "removeAccounts")
        | ("authenticator", "revealSecret")
        | ("authenticator", "copyCode")
        | ("authenticator", "setDefault")
        | ("authenticator", "copySecret")
        | ("authenticator", "otpauthUri")
        | ("authenticator", "qrDataUrl")
        | ("authenticator", "exportAccounts")
        | ("authenticator", "scanAllScreens")
        | ("authenticator", "startRegionScan")
        | ("authenticator", "submitRegionScan")
        | ("authenticator", "pickImageScan")
        | ("authenticator", "showItemInFolder") => Ok(json!({ "ok": false, "message": "认证器写操作尚未接到新宿主" })),
        ("vault", "status") => Ok(data.vault_status()),
        ("vault", "unlock") => {
            let password = args.first().and_then(|value| value.as_str()).unwrap_or("");
            Ok(data.unlock_vault(password))
        }
        ("vault", "lock") => Ok(data.lock_vault()),
        ("vault", "groups") => Ok(data.vault_groups_public()),
        ("vault", "saveEntry")
        | ("vault", "saveGroup")
        | ("vault", "createGroup")
        | ("vault", "removeGroup")
        | ("vault", "removeEntry")
        | ("vault", "copyField")
        | ("vault", "openUrl")
        | ("vault", "generatePassword")
        | ("vault", "exportBackup")
        | ("vault", "importBackup")
        | ("vault", "setIdleMinutes")
        | ("vault", "setRequireUnlockPassword")
        | ("vault", "acknowledgeWarning")
        | ("vault", "abandon")
        | ("vault", "showItemInFolder") => Ok(json!({ "ok": false, "message": "密码库写操作尚未接到新宿主", "status": data.vault_status() })),
        ("devbox", "get") => Ok(json!({
            "drafts": {
                "tab": "json",
                "jsonTool": "parse",
                "jsonInput": "",
                "jsonOriginal": "",
                "jwtInput": "",
                "diffLeft": "",
                "diffRight": "",
                "diffMode": "text",
                "diffIgnore": "",
                "ignoreWhitespace": false,
                "onlyChanges": false,
                "stackInput": "",
                "timeInput": "",
                "timeUnit": "auto",
                "codecInput": "",
                "codecKind": "url"
            },
            "prefs": { "timeZone": "Asia/Shanghai", "fontSize": 13, "packagePrefixes": [] }
        })),
        ("devbox", "patch")
        | ("devbox", "clearField")
        | ("devbox", "undo")
        | ("devbox", "clearAll")
        | ("devbox", "savePrefs")
        | ("devbox", "openFile")
        | ("devbox", "md5")
        | ("devbox", "bcryptHash")
        | ("devbox", "bcryptVerify")
        | ("devbox", "cipher") => Ok(json!({ "ok": false, "message": "开发工具箱宿主能力尚未全部接通" })),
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
    }
    let _ = data;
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

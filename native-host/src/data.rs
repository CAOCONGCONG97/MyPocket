use crate::engine::{EngineConfig, TriggerMode};
use crate::oscrypt::{decrypt_safe_storage, decrypt_safe_storage_b64, load_os_crypt_key};
use crate::totp::generate_totp;
use aes_gcm::aead::{Aead, KeyInit};
use scrypt::{Params, scrypt};
use serde_json::{Value, json};
use std::fs;
use std::path::{Path, PathBuf};

const HOME_TOOL_IDS: [&str; 12] = [
    "authenticator",
    "haxun",
    "vault",
    "notes",
    "clipboard",
    "devbox",
    "backup",
    "rest",
    "food",
    "kinship",
    "mortgage",
    "decide",
];

pub struct HostData {
    pub data_dir: PathBuf,
    pub(crate) os_key: Option<[u8; 32]>,
    pub vault_unlocked: bool,
    pub(crate) vault_entries: Vec<Value>,
    pub(crate) vault_groups: Vec<Value>,
    vault_load_error: Option<String>,
    pub(crate) vault_sealed: Option<Value>,
    pub(crate) session_password: Option<String>,
    pub(crate) authenticator_accounts: Vec<Value>,
    authenticator_load_error: Option<String>,
    pub(crate) notes: Vec<Value>,
    pub(crate) clipboard_items: Vec<Value>,
    pub(crate) last_clipboard_text: String,
    pub(crate) last_clipboard_image: String,
    pub(crate) devbox_drafts: Value,
    pub(crate) devbox_undo: Option<Value>,
    pub(crate) cloud_config: Value,
}

impl HostData {
    pub fn open(data_dir: PathBuf) -> Self {
        let mut host = Self {
            data_dir,
            os_key: None,
            vault_unlocked: false,
            vault_entries: Vec::new(),
            vault_groups: Vec::new(),
            vault_load_error: None,
            vault_sealed: None,
            session_password: None,
            authenticator_accounts: Vec::new(),
            authenticator_load_error: None,
            notes: Vec::new(),
            clipboard_items: Vec::new(),
            last_clipboard_text: String::new(),
            last_clipboard_image: String::new(),
            devbox_drafts: default_devbox_drafts(),
            devbox_undo: None,
            cloud_config: json!({ "serverUrl": "", "accessToken": "", "backupPassword": "" }),
        };
        match load_os_crypt_key(&host.data_dir) {
            Ok(key) => host.os_key = Some(key),
            Err(error) => {
                host.vault_load_error = Some(error.clone());
                host.authenticator_load_error = Some(error);
            }
        }
        host.reload_authenticator();
        host.reload_vault_outer();
        host.try_auto_unlock_vault();
        host.reload_notes();
        host.reload_clipboard();
        host.reload_cloud();
        host.load_devbox_prefs();
        host
    }

    pub fn settings(&self) -> Value {
        read_json(&self.data_dir.join("settings.json")).unwrap_or_else(|_| default_settings())
    }

    pub fn public_settings(&self) -> Value {
        let settings = self.settings();
        let mut public = settings.clone();
        if let Some(object) = public.as_object_mut() {
            let has_password = object
                .get("passwordHash")
                .and_then(|value| value.as_str())
                .map(|value| !value.is_empty())
                .unwrap_or(false);
            object.remove("passwordHash");
            object.insert("hasPassword".to_string(), json!(has_password));
        }
        public
    }

    pub fn engine_config(&self) -> EngineConfig {
        let settings = self.settings();
        EngineConfig {
            trigger_mode: if settings.get("triggerMode").and_then(|value| value.as_str()) == Some("cumulative") {
                TriggerMode::Cumulative
            } else {
                TriggerMode::Fixed
            },
            work_minutes: settings.get("workMinutes").and_then(|value| value.as_u64()).unwrap_or(60) as u32,
            rest_minutes: settings.get("restMinutes").and_then(|value| value.as_u64()).unwrap_or(5) as u32,
            pre_rest_warn_minutes: settings
                .get("preRestWarnMinutes")
                .and_then(|value| value.as_u64())
                .unwrap_or(2) as u32,
        }
    }

    pub fn rest_enabled(&self) -> bool {
        self.settings()
            .get("restEnabled")
            .and_then(|value| value.as_bool())
            .unwrap_or(true)
    }

    pub fn save_settings_patch(&self, patch: &Value) -> Result<Value, String> {
        let mut settings = self.settings();
        let object = settings
            .as_object_mut()
            .ok_or_else(|| "settings.json 格式无效".to_string())?;
        if let Some(patch_object) = patch.as_object() {
            for (key, value) in patch_object {
                if key == "password" || key == "passwordConfirm" || key == "autoStart" {
                    // 自启仍指向 D:\mypocket 的 0.1.98，新宿主先不改注册表。
                    continue;
                }
                object.insert(key.clone(), value.clone());
            }
        }
        write_json(&self.data_dir.join("settings.json"), &settings)?;
        Ok(self.public_settings())
    }

    pub fn verify_emergency_password(&self, password: &str) -> bool {
        let stored = self
            .settings()
            .get("passwordHash")
            .and_then(|value| value.as_str())
            .unwrap_or("")
            .to_string();
        verify_password(password, &stored)
    }

    pub fn wrapped_data(&self, file_name: &str) -> Value {
        match read_json(&self.data_dir.join(file_name)) {
            Ok(parsed) => parsed.get("data").cloned().unwrap_or(parsed),
            Err(_) => json!({}),
        }
    }

    pub fn write_wrapped(&self, file_name: &str, data: &Value) -> Result<(), String> {
        write_json(
            &self.data_dir.join(file_name),
            &json!({ "version": 1, "data": data }),
        )
    }

    pub fn home_feed_prefs(&self) -> Value {
        let data = self.wrapped_data("home-feed.json");
        if data.get("weatherCity").is_some() {
            data
        } else {
            json!({
                "weatherCity": "北京",
                "weatherCities": ["北京"],
                "hotSources": [
                    {"id":"weibo","enabled":true},
                    {"id":"baidu","enabled":true},
                    {"id":"toutiao","enabled":true},
                    {"id":"bilibili","enabled":true},
                    {"id":"zhihu","enabled":true},
                    {"id":"ithome","enabled":true}
                ],
                "activeHotSource": "weibo"
            })
        }
    }

    pub fn weather_view(&self) -> Value {
        let prefs = self.home_feed_prefs();
        let city = prefs
            .get("weatherCity")
            .and_then(|value| value.as_str())
            .unwrap_or("北京");
        let cache = self.wrapped_data("home-feed-cache.json");
        if let Some(entry) = cache.pointer(&format!("/weather/{city}")) {
            let fetched_at = entry.get("fetchedAt").and_then(|value| value.as_u64()).unwrap_or(0);
            return json!({
                "ok": true,
                "data": entry.get("data").cloned().unwrap_or(json!({})),
                "meta": {
                    "source": entry.get("provider").cloned().unwrap_or(json!("cache")),
                    "provider": entry.get("provider").cloned().unwrap_or(json!("cache")),
                    "fetchedAt": fetched_at,
                    "fromCache": true,
                    "stale": false
                }
            });
        }
        json!({
            "ok": false,
            "message": "天气缓存还没有这座城市",
            "meta": { "source": "cache", "provider": "cache", "fetchedAt": 0, "fromCache": true, "stale": true }
        })
    }

    pub fn hot_list(&self, source: Option<&str>) -> Value {
        let prefs = self.home_feed_prefs();
        let source_id = source
            .filter(|value| !value.is_empty())
            .or_else(|| prefs.get("activeHotSource").and_then(|value| value.as_str()))
            .unwrap_or("weibo");
        let cache = self.wrapped_data("home-feed-cache.json");
        if let Some(entry) = cache.pointer(&format!("/hot/{source_id}")) {
            return json!({
                "ok": true,
                "source": source_id,
                "items": entry.get("items").cloned().unwrap_or(json!([])),
                "meta": {
                    "source": source_id,
                    "provider": source_id,
                    "fetchedAt": entry.get("fetchedAt").cloned().unwrap_or(json!(0)),
                    "fromCache": true,
                    "stale": false
                }
            });
        }
        json!({
            "ok": false,
            "source": source_id,
            "items": [],
            "message": "热搜缓存为空",
            "meta": { "source": source_id, "provider": source_id, "fetchedAt": 0, "fromCache": true, "stale": true }
        })
    }

    pub fn home_tools(&self) -> Value {
        let data = self.wrapped_data("home-tools.json");
        let mut tools = data
            .get("tools")
            .and_then(|value| value.as_array())
            .cloned()
            .unwrap_or_default();
        for tool_id in HOME_TOOL_IDS {
            let exists = tools.iter().any(|item| item.get("id").and_then(|value| value.as_str()) == Some(tool_id));
            if !exists {
                tools.push(json!({ "id": tool_id, "pinned": false, "hidden": false }));
            }
        }
        json!({ "tools": tools })
    }

    pub fn home_widgets(&self) -> Value {
        let data = self.wrapped_data("home-widgets.json");
        if data.get("countdowns").is_some() {
            data
        } else {
            json!({
                "countdowns": [{
                    "id": "default-offwork",
                    "kind": "offwork",
                    "title": "距离下班还有",
                    "dailyTime": "18:00"
                }]
            })
        }
    }

    pub fn decide_options(&self) -> Value {
        let data = self.wrapped_data("decide-options.json");
        let options = data
            .get("options")
            .and_then(|value| value.as_array())
            .cloned()
            .unwrap_or_default();
        if options.len() >= 2 {
            json!({ "options": options })
        } else {
            json!({ "options": ["火锅", "烧烤", "日料", "自己做", "点外卖", "再等等"] })
        }
    }

    pub fn almanac_day(&self, date_key: &str) -> Value {
        let cache = self.wrapped_data("almanac-day-cache.json");
        if let Some(remote) = cache.pointer(&format!("/days/{date_key}")) {
            json!({ "ok": true, "dateKey": date_key, "remote": remote, "fromCache": true })
        } else {
            json!({ "ok": false, "dateKey": date_key, "remote": null, "fromCache": false, "message": "黄历缓存没有这一天" })
        }
    }

    pub fn holidays(&self, year: i32) -> Value {
        let cache = self.wrapped_data("timelessq-cache.json");
        let key = year.to_string();
        if let Some(entry) = cache.pointer(&format!("/holidaysByYear/{key}")) {
            let ranges = entry.get("ranges").cloned().unwrap_or(json!([]));
            json!({ "ok": true, "marks": expand_holiday_marks(&ranges), "fromCache": true })
        } else {
            json!({ "ok": false, "marks": {}, "fromCache": false, "message": "节假日缓存为空" })
        }
    }

    pub fn history(&self, date_key: &str) -> Value {
        let cache = self.wrapped_data("timelessq-cache.json");
        let mmdd = history_param(date_key);
        if let Some(param) = mmdd {
            if let Some(entry) = cache.pointer(&format!("/historyByDate/{param}")) {
                return json!({
                    "ok": true,
                    "items": entry.get("items").cloned().unwrap_or(json!([])),
                    "fromCache": true
                });
            }
        }
        json!({ "ok": false, "items": [], "fromCache": false, "message": "历史上的今天缓存为空" })
    }

    pub fn notes_list(&self) -> Value {
        self.notes_list_filtered("all")
    }

    pub fn notes_list_filtered(&self, filter: &str) -> Value {
        let notes = self
            .notes
            .iter()
            .filter(|note| {
                if filter == "todo" || filter == "done" {
                    note.get("status").and_then(|value| value.as_str()) == Some(filter)
                } else {
                    true
                }
            })
            .cloned()
            .map(|mut note| {
                if let Some(object) = note.as_object_mut() {
                    object.remove("doc");
                }
                note
            })
            .collect::<Vec<_>>();
        json!({ "notes": notes, "loadError": null })
    }

    pub fn note_get(&self, id: &str) -> Value {
        self.notes
            .iter()
            .find(|note| note.get("id").and_then(|value| value.as_str()) == Some(id))
            .cloned()
            .unwrap_or(Value::Null)
    }

    pub fn clipboard_list(&self) -> Value {
        match read_json(&self.data_dir.join("clipboard").join("history.json")) {
            Ok(parsed) => {
                let items = parsed
                    .get("items")
                    .and_then(|value| value.as_array())
                    .cloned()
                    .unwrap_or_default()
                    .into_iter()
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
                            let flat = text.split_whitespace().collect::<Vec<_>>().join(" ");
                            let preview = if flat.chars().count() > 180 {
                                format!("{}…", flat.chars().take(180).collect::<String>())
                            } else {
                                flat
                            };
                            json!({ "kind": "text", "preview": preview })
                        }
                    })
                    .collect::<Vec<_>>();
                json!({ "items": items })
            }
            Err(_) => json!({ "items": [] }),
        }
    }

    pub fn authenticator_public(&self) -> Vec<Value> {
        self.authenticator_accounts
            .iter()
            .map(|account| {
                json!({
                    "id": account.get("id").cloned().unwrap_or(json!("")),
                    "issuer": account.get("issuer").cloned().unwrap_or(json!("")),
                    "label": account.get("label").cloned().unwrap_or(json!("")),
                    "algorithm": account.get("algorithm").cloned().unwrap_or(json!("SHA1")),
                    "digits": account.get("digits").cloned().unwrap_or(json!(6)),
                    "period": account.get("period").cloned().unwrap_or(json!(30)),
                    "createdAt": account.get("createdAt").cloned().unwrap_or(json!(0)),
                    "updatedAt": account.get("updatedAt").cloned().unwrap_or(json!(0)),
                    "isDefault": account.get("isDefault").cloned().unwrap_or(json!(false))
                })
            })
            .collect()
    }

    pub fn authenticator_codes(&self) -> Vec<Value> {
        let now_ms = crate::engine::now_ms();
        self.authenticator_accounts
            .iter()
            .filter_map(|account| {
                let secret = account.get("secret").and_then(|value| value.as_str())?;
                let algorithm = account.get("algorithm").and_then(|value| value.as_str()).unwrap_or("SHA1");
                let digits = account.get("digits").and_then(|value| value.as_u64()).unwrap_or(6) as u32;
                let period = account.get("period").and_then(|value| value.as_u64()).unwrap_or(30) as u32;
                let (code, remaining) = generate_totp(secret, algorithm, digits, period, now_ms)?;
                Some(json!({
                    "id": account.get("id").cloned().unwrap_or(json!("")),
                    "code": code,
                    "remainingSec": remaining,
                    "period": period
                }))
            })
            .collect()
    }

    pub fn vault_status(&self) -> Value {
        let prefs = self.wrapped_data("vault-prefs.json");
        let require_unlock = prefs
            .get("requireUnlockPassword")
            .and_then(|value| value.as_bool())
            .unwrap_or(true);
        json!({
            "unlocked": self.vault_unlocked,
            "hasVault": !self.vault_entries.is_empty() || self.vault_load_error.is_none(),
            "hasEmergencyPassword": self.public_settings().get("hasPassword").and_then(|value| value.as_bool()).unwrap_or(false),
            "encryptionAvailable": self.os_key.is_some(),
            "warningSeen": true,
            "idleLockMinutes": 5,
            "entryCount": if self.vault_unlocked { self.vault_entries.len() } else { self.vault_disk_count() },
            "entries": if self.vault_unlocked { self.vault_entries.clone() } else { Vec::<Value>::new() },
            "groups": if self.vault_unlocked { self.vault_groups.clone() } else { Vec::<Value>::new() },
            "storagePath": self.data_dir.join("vault").join("vault.enc.json").to_string_lossy(),
            "loadError": self.vault_load_error,
            "requireUnlockPassword": require_unlock
        })
    }

    pub fn vault_groups_public(&self) -> Value {
        json!({
            "unlocked": self.vault_unlocked,
            "groups": if self.vault_unlocked {
                self.vault_groups.iter().map(|group| json!({
                    "id": group.get("id").cloned().unwrap_or(json!("")),
                    "name": group.get("name").cloned().unwrap_or(json!(""))
                })).collect::<Vec<_>>()
            } else {
                Vec::<Value>::new()
            }
        })
    }

    pub fn unlock_vault(&mut self, password: &str) -> Value {
        if !self.verify_emergency_password(password) {
            return json!({ "ok": false, "message": "密码错误" });
        }
        match self.open_vault_inner(password) {
            Ok(()) => json!({ "ok": true, "status": self.vault_status() }),
            Err(message) => json!({ "ok": false, "message": message }),
        }
    }

    pub fn lock_vault(&mut self) -> Value {
        self.vault_unlocked = false;
        self.vault_entries.clear();
        self.vault_groups.clear();
        self.session_password = None;
        self.vault_status()
    }

    pub fn cloud_view(&self) -> Value {
        let Some(key) = self.os_key else {
            return json!({ "serverUrl": "", "hasToken": false, "hasBackupPassword": false });
        };
        let path = self.data_dir.join("cloud").join("config.enc.json");
        let Ok(parsed) = read_json(&path) else {
            return json!({ "serverUrl": "", "hasToken": false, "hasBackupPassword": false });
        };
        let payload = parsed.get("payload").and_then(|value| value.as_str()).unwrap_or("");
        let json_text = if parsed.get("dpapi").and_then(|value| value.as_bool()).unwrap_or(false) {
            decrypt_safe_storage_b64(&key, payload).unwrap_or_default()
        } else {
            payload.to_string()
        };
        let config: Value = serde_json::from_str(&json_text).unwrap_or(json!({}));
        json!({
            "serverUrl": config.get("serverUrl").cloned().unwrap_or(json!("")),
            "hasToken": config.get("accessToken").and_then(|value| value.as_str()).map(|value| !value.is_empty()).unwrap_or(false),
            "hasBackupPassword": config.get("backupPassword").and_then(|value| value.as_str()).map(|value| !value.is_empty()).unwrap_or(false)
        })
    }

    pub fn haxun_state(&self) -> Value {
        let prefs = read_json(&self.data_dir.join("haxun-autofill.json")).unwrap_or(json!({}));
        let entry_id = prefs.get("vaultEntryId").and_then(|value| value.as_str()).unwrap_or("");
        let entry = self.vault_entries.iter().find(|item| item.get("id").and_then(|value| value.as_str()) == Some(entry_id));
        let account = entry
            .and_then(|item| item.get("account"))
            .and_then(|value| value.as_str())
            .unwrap_or("");
        let hotkey = prefs
            .get("hotkey")
            .and_then(|value| value.as_str())
            .unwrap_or("CommandOrControl+Alt+Shift+Q");
        json!({
            "enabled": prefs.get("enabled").and_then(|value| value.as_bool()).unwrap_or(false),
            "saved": entry.is_some() || !entry_id.is_empty(),
            "account": if self.vault_unlocked { account } else { "" },
            "phase": if entry_id.is_empty() { "no-login" } else { "armed-idle" },
            "totpAccountId": prefs.get("totpAccountId").cloned().unwrap_or(json!("")),
            "hotkey": hotkey,
            "hotkeyLabel": hotkey.replace("CommandOrControl", "Ctrl").replace("Control", "Ctrl"),
            "scanning": false,
            "vaultLocked": !self.vault_unlocked,
            "scanRemainingMs": 0
        })
    }

    pub fn home_hotkeys(&self) -> Value {
        let data = self.wrapped_data("home-hotkeys.json");
        let hotkeys = data.get("hotkeys").cloned().unwrap_or(json!({}));
        json!({ "hotkeys": hotkeys, "labels": {}, "conflicts": [] })
    }

    pub fn window_bounds(&self) -> Option<(i32, i32, u32, u32)> {
        let parsed = read_json(&self.data_dir.join("pocket-window.json")).ok()?;
        Some((
            parsed.get("x")?.as_i64()? as i32,
            parsed.get("y")?.as_i64()? as i32,
            parsed.get("width")?.as_u64()? as u32,
            parsed.get("height")?.as_u64()? as u32,
        ))
    }

    pub(crate) fn reload_authenticator(&mut self) {
        self.authenticator_accounts.clear();
        let Some(key) = self.os_key else {
            return;
        };
        let path = self.data_dir.join("authenticator").join("accounts.enc.json");
        let Ok(parsed) = read_json(&path) else {
            return;
        };
        let payload = parsed.get("payload").and_then(|value| value.as_str()).unwrap_or("");
        let json_text = if parsed.get("encrypted").and_then(|value| value.as_bool()).unwrap_or(false) {
            match decrypt_safe_storage_b64(&key, payload) {
                Ok(text) => text,
                Err(error) => {
                    self.authenticator_load_error = Some(error);
                    return;
                }
            }
        } else {
            payload.to_string()
        };
        if let Ok(store) = serde_json::from_str::<Value>(&json_text) {
            self.authenticator_accounts = store
                .get("accounts")
                .and_then(|value| value.as_array())
                .cloned()
                .unwrap_or_default();
            self.authenticator_load_error = None;
        }
    }

    fn reload_vault_outer(&mut self) {
        self.vault_load_error = None;
        let Some(key) = self.os_key else {
            return;
        };
        let Ok(parsed) = read_json(&self.data_dir.join("vault").join("vault.enc.json")) else {
            return;
        };
        let payload = parsed.get("payload").and_then(|value| value.as_str()).unwrap_or("");
        if payload.is_empty() {
            return;
        }
        let outer = if parsed.get("dpapi").and_then(|value| value.as_bool()).unwrap_or(false) {
            match decrypt_safe_storage_b64(&key, payload) {
                Ok(text) => text,
                Err(error) => {
                    self.vault_load_error = Some(error);
                    return;
                }
            }
        } else {
            payload.to_string()
        };
        if let Ok(cipher) = serde_json::from_str::<Value>(&outer) {
            self.vault_sealed = Some(cipher);
        }
    }

    fn try_auto_unlock_vault(&mut self) {
        let prefs = self.wrapped_data("vault-prefs.json");
        let require_unlock = prefs
            .get("requireUnlockPassword")
            .and_then(|value| value.as_bool())
            .unwrap_or(true);
        if require_unlock {
            return;
        }
        let Some(key) = self.os_key else {
            return;
        };
        let secret_path = self.data_dir.join("vault-unlock.secret");
        let Ok(blob) = fs::read(&secret_path) else {
            return;
        };
        if let Ok(password) = decrypt_safe_storage(&key, &blob) {
            let _ = self.open_vault_inner(&password);
        }
    }

    fn open_vault_inner(&mut self, password: &str) -> Result<(), String> {
        let key = self.os_key.ok_or_else(|| "本机加密不可用".to_string())?;
        let parsed = read_json(&self.data_dir.join("vault").join("vault.enc.json"))
            .map_err(|_| "密码库文件读不出".to_string())?;
        let payload = parsed.get("payload").and_then(|value| value.as_str()).unwrap_or("");
        let outer = if parsed.get("dpapi").and_then(|value| value.as_bool()).unwrap_or(false) {
            decrypt_safe_storage_b64(&key, payload)?
        } else {
            payload.to_string()
        };
        let cipher: Value = serde_json::from_str(&outer).map_err(|_| "密码库外层不是有效 JSON".to_string())?;
        let plain = open_vault_cipher(&cipher, password)?;
        let payload: Value = serde_json::from_str(&plain).map_err(|_| "密码库内层不是有效 JSON".to_string())?;
        self.vault_entries = payload
            .get("entries")
            .and_then(|value| value.as_array())
            .cloned()
            .unwrap_or_default();
        self.vault_groups = payload
            .get("groups")
            .and_then(|value| value.as_array())
            .cloned()
            .unwrap_or_default();
        self.vault_sealed = Some(cipher);
        self.session_password = Some(password.to_string());
        self.vault_unlocked = true;
        self.vault_load_error = None;
        Ok(())
    }

    pub(crate) fn reload_notes(&mut self) {
        self.notes = read_json(&self.data_dir.join("notes").join("notes.json"))
            .ok()
            .and_then(|parsed| parsed.get("notes").and_then(|value| value.as_array()).cloned())
            .unwrap_or_default();
    }

    pub(crate) fn persist_notes(&self) -> Result<(), String> {
        write_json(
            &self.data_dir.join("notes").join("notes.json"),
            &json!({ "version": 1, "notes": self.notes }),
        )
    }

    pub(crate) fn reload_clipboard(&mut self) {
        self.clipboard_items = read_json(&self.data_dir.join("clipboard").join("history.json"))
            .ok()
            .and_then(|parsed| parsed.get("items").and_then(|value| value.as_array()).cloned())
            .unwrap_or_default();
    }

    pub(crate) fn persist_clipboard(&self) -> Result<(), String> {
        write_json(
            &self.data_dir.join("clipboard").join("history.json"),
            &json!({ "version": 2, "items": self.clipboard_items }),
        )
    }

    pub(crate) fn reload_cloud(&mut self) {
        let Some(key) = self.os_key else {
            return;
        };
        let path = self.data_dir.join("cloud").join("config.enc.json");
        let Ok(parsed) = read_json(&path) else {
            return;
        };
        let payload = parsed.get("payload").and_then(|value| value.as_str()).unwrap_or("");
        let json_text = if parsed.get("dpapi").and_then(|value| value.as_bool()).unwrap_or(false) {
            decrypt_safe_storage_b64(&key, payload).unwrap_or_default()
        } else {
            payload.to_string()
        };
        if let Ok(config) = serde_json::from_str::<Value>(&json_text) {
            self.cloud_config = config;
        }
    }

    pub(crate) fn load_devbox_prefs(&mut self) {
        let prefs = self.wrapped_data("devbox/prefs.json");
        if prefs.get("timeZone").is_some() {
            self.devbox_drafts
                .as_object_mut()
                .map(|object| object.insert("prefsLoaded".to_string(), json!(true)));
        }
        let _ = prefs;
    }

    fn vault_disk_count(&self) -> usize {
        read_json(&self.data_dir.join("vault").join("vault.enc.json"))
            .ok()
            .and_then(|parsed| parsed.get("entryCount").and_then(|value| value.as_u64()))
            .unwrap_or(0) as usize
    }
}

pub fn read_json(path: &Path) -> Result<Value, String> {
    let text = fs::read_to_string(path).map_err(|error| error.to_string())?;
    serde_json::from_str(&text).map_err(|error| error.to_string())
}

pub fn write_json(path: &Path, value: &Value) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    fs::write(path, serde_json::to_vec_pretty(value).map_err(|error| error.to_string())?)
        .map_err(|error| error.to_string())
}

pub(crate) fn default_devbox_drafts() -> Value {
    json!({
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
    })
}

fn default_settings() -> Value {
    json!({
        "triggerMode": "fixed",
        "workMinutes": 60,
        "restMinutes": 5,
        "preRestWarnMinutes": 2,
        "restEnabled": true,
        "passwordHash": "",
        "autoStart": false,
        "dailyShutdownEnabled": false,
        "shutdownTime": "23:30",
        "shutdownWarnMinutes": 5
    })
}

fn verify_password(plain: &str, stored: &str) -> bool {
    let parts: Vec<&str> = stored.split('$').collect();
    if parts.len() != 6 || parts[0] != "scrypt" {
        return false;
    }
    let Ok(n) = parts[1].parse::<u32>() else {
        return false;
    };
    let Ok(r) = parts[2].parse::<u32>() else {
        return false;
    };
    let Ok(p) = parts[3].parse::<u32>() else {
        return false;
    };
    let Ok(salt) = hex_to_bytes(parts[4]) else {
        return false;
    };
    let Ok(expected) = hex_to_bytes(parts[5]) else {
        return false;
    };
    let log_n = (n as f64).log2() as u8;
    let Ok(params) = Params::new(log_n, r, p) else {
        return false;
    };
    let mut output = vec![0u8; expected.len()];
    if scrypt(plain.as_bytes(), &salt, &params, &mut output).is_err() {
        return false;
    }
    output == expected
}

pub(crate) fn open_vault_cipher(cipher: &Value, password: &str) -> Result<String, String> {
    let salt = hex_to_bytes(cipher.get("salt").and_then(|value| value.as_str()).unwrap_or(""))?;
    let iv = hex_to_bytes(cipher.get("iv").and_then(|value| value.as_str()).unwrap_or(""))?;
    let tag = hex_to_bytes(cipher.get("tag").and_then(|value| value.as_str()).unwrap_or(""))?;
    let ciphertext = base64::Engine::decode(
        &base64::engine::general_purpose::STANDARD,
        cipher.get("ciphertext").and_then(|value| value.as_str()).unwrap_or(""),
    )
    .map_err(|_| "密码库密文无效".to_string())?;
    let n = cipher.get("N").and_then(|value| value.as_u64()).unwrap_or(16384) as u32;
    let r = cipher.get("r").and_then(|value| value.as_u64()).unwrap_or(8) as u32;
    let p = cipher.get("p").and_then(|value| value.as_u64()).unwrap_or(1) as u32;
    let params = Params::new((n as f64).log2() as u8, r, p).map_err(|_| "scrypt 参数无效".to_string())?;
    let mut key = [0u8; 32];
    scrypt(password.as_bytes(), &salt, &params, &mut key).map_err(|_| "无法派生密码库密钥".to_string())?;
    let mut blob = ciphertext;
    blob.extend_from_slice(&tag);
    let aes = aes_gcm::Aes256Gcm::new_from_slice(&key).map_err(|_| "AES 密钥无效".to_string())?;
    let nonce = aes_gcm::Nonce::from_slice(&iv);
    let plain = aes.decrypt(nonce, blob.as_ref()).map_err(|_| "无法用该密码解密".to_string())?;
    String::from_utf8(plain).map_err(|_| "密码库明文不是 UTF-8".to_string())
}

pub(crate) fn hex_to_bytes(hex: &str) -> Result<Vec<u8>, String> {
    if hex.len() % 2 != 0 {
        return Err("十六进制长度无效".to_string());
    }
    (0..hex.len())
        .step_by(2)
        .map(|index| u8::from_str_radix(&hex[index..index + 2], 16).map_err(|_| "十六进制无效".to_string()))
        .collect()
}

fn history_param(date_key: &str) -> Option<String> {
    let parts: Vec<&str> = date_key.split('-').collect();
    if parts.len() != 3 {
        return None;
    }
    let month = parts[1].parse::<u32>().ok()?;
    let day = parts[2].parse::<u32>().ok()?;
    Some(format!("{month:02}-{day:02}"))
}

fn expand_holiday_marks(ranges: &Value) -> Value {
    let mut marks = serde_json::Map::new();
    let Some(list) = ranges.as_array() else {
        return Value::Object(marks);
    };
    for range in list {
        let name = range.get("name").and_then(|value| value.as_str()).unwrap_or("");
        let start = range.get("start").and_then(|value| value.as_str()).unwrap_or("");
        let end = range.get("end").and_then(|value| value.as_str()).unwrap_or("");
        for date_key in iso_range_keys(start, end) {
            marks.insert(date_key, json!({ "name": name, "kind": "rest" }));
        }
        if let Some(work_days) = range.get("work").and_then(|value| value.as_array()) {
            for work in work_days {
                if let Some(iso) = work.as_str() {
                    marks.insert(iso_to_date_key(iso), json!({ "name": format!("{name}调休"), "kind": "work" }));
                }
            }
        }
    }
    Value::Object(marks)
}

fn iso_to_date_key(iso: &str) -> String {
    iso.chars().filter(|char| *char != '-').collect()
}

fn iso_range_keys(start: &str, end: &str) -> Vec<String> {
    let Some(start_days) = iso_to_days(start) else {
        return Vec::new();
    };
    let Some(end_days) = iso_to_days(end) else {
        return Vec::new();
    };
    (start_days..=end_days).map(days_to_date_key).collect()
}

fn iso_to_days(iso: &str) -> Option<i32> {
    let parts: Vec<&str> = iso.split('-').collect();
    if parts.len() != 3 {
        return None;
    }
    let year = parts[0].parse::<i32>().ok()?;
    let month = parts[1].parse::<i32>().ok()?;
    let day = parts[2].parse::<i32>().ok()?;
    Some(days_from_civil(year, month, day))
}

fn days_to_date_key(days: i32) -> String {
    let (year, month, day) = civil_from_days(days);
    format!("{year:04}{month:02}{day:02}")
}

fn days_from_civil(year: i32, month: i32, day: i32) -> i32 {
    let year = if month <= 2 { year - 1 } else { year };
    let era = if year >= 0 { year } else { year - 399 } / 400;
    let year_of_era = year - era * 400;
    let month_prime = if month > 2 { month - 3 } else { month + 9 };
    let day_of_year = (153 * month_prime + 2) / 5 + day - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
    era * 146097 + day_of_era - 719468
}

fn civil_from_days(days: i32) -> (i32, i32, i32) {
    let shifted = days + 719468;
    let era = if shifted >= 0 { shifted } else { shifted - 146096 } / 146097;
    let day_of_era = shifted - era * 146097;
    let year_of_era = (day_of_era - day_of_era / 1460 + day_of_era / 36524 - day_of_era / 146096) / 365;
    let year = year_of_era + era * 400;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let month_prime = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * month_prime + 2) / 5 + 1;
    let month = if month_prime < 10 { month_prime + 3 } else { month_prime - 9 };
    let year = if month <= 2 { year + 1 } else { year };
    (year, month, day)
}

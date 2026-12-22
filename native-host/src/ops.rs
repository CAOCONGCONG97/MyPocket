use crate::data::{hex_to_bytes, open_vault_cipher, write_json, HostData};
use crate::oscrypt::{decrypt_safe_storage_b64, encrypt_safe_storage_b64};
use crate::totp::generate_totp;
use aes_gcm::aead::{Aead, KeyInit};
use base64::Engine;
use getrandom::fill;
use md5::{Digest, Md5};
use scrypt::{scrypt, Params};
use serde_json::{json, Value};
use std::fs;
use std::io::Write;
use std::process::{Command, Stdio};
use std::time::{SystemTime, UNIX_EPOCH};

pub fn persist_vault(data: &mut HostData) -> Result<(), String> {
    let password = data
        .session_password
        .clone()
        .ok_or_else(|| "密码库还锁着".to_string())?;
    let payload = json!({ "entries": data.vault_entries, "groups": data.vault_groups });
    let sealed = seal_vault_cipher(&payload.to_string(), &password)?;
    data.vault_sealed = Some(sealed.clone());
    let key = data.os_key.ok_or_else(|| "本机加密不可用".to_string())?;
    let outer = encrypt_safe_storage_b64(&key, &sealed.to_string())?;
    let disk = read_vault_disk(data);
    write_json(
        &data.data_dir.join("vault").join("vault.enc.json"),
        &json!({
            "version": 1,
            "dpapi": true,
            "idleLockMinutes": disk.0,
            "warningSeen": disk.1,
            "entryCount": data.vault_entries.len(),
            "payload": outer
        }),
    )
}

pub fn persist_authenticator(data: &HostData) -> Result<(), String> {
    let key = data.os_key.ok_or_else(|| "本机加密不可用".to_string())?;
    let payload = encrypt_safe_storage_b64(&key, &json!({ "accounts": data.authenticator_accounts }).to_string())?;
    write_json(
        &data.data_dir.join("authenticator").join("accounts.enc.json"),
        &json!({ "version": 1, "encrypted": true, "payload": payload }),
    )
}

pub fn persist_cloud(data: &HostData) -> Result<(), String> {
    let key = data.os_key.ok_or_else(|| "本机加密不可用".to_string())?;
    let payload = encrypt_safe_storage_b64(&key, &data.cloud_config.to_string())?;
    write_json(
        &data.data_dir.join("cloud").join("config.enc.json"),
        &json!({ "version": 1, "dpapi": true, "payload": payload }),
    )
}

pub fn vault_save_entry(data: &mut HostData, input: &Value) -> Result<Value, String> {
    ensure_unlocked(data)?;
    let site_name = input.get("siteName").and_then(|value| value.as_str()).unwrap_or("").trim();
    if site_name.is_empty() {
        return Err("请填写网站名".to_string());
    }
    let now = now_ms();
    let group_id = resolve_group_id(data, input.get("groupId").and_then(|value| value.as_str()).unwrap_or(""));
    if let Some(id) = input.get("id").and_then(|value| value.as_str()).filter(|value| !value.is_empty()) {
        let index = data
            .vault_entries
            .iter()
            .position(|entry| entry.get("id").and_then(|value| value.as_str()) == Some(id))
            .ok_or_else(|| "条目不存在".to_string())?;
        let mut updated = data.vault_entries[index].clone();
        if let Some(object) = updated.as_object_mut() {
            object.insert("siteName".to_string(), json!(site_name));
            object.insert("url".to_string(), json!(input.get("url").and_then(|value| value.as_str()).unwrap_or("")));
            object.insert("account".to_string(), json!(input.get("account").and_then(|value| value.as_str()).unwrap_or("")));
            object.insert("password".to_string(), json!(input.get("password").and_then(|value| value.as_str()).unwrap_or("")));
            object.insert("note".to_string(), json!(input.get("note").and_then(|value| value.as_str()).unwrap_or("")));
            object.insert("port".to_string(), json!(input.get("port").and_then(|value| value.as_str()).unwrap_or("")));
            object.insert("groupId".to_string(), json!(group_id));
            object.insert("updatedAt".to_string(), json!(now));
        }
        data.vault_entries[index] = updated.clone();
        persist_vault(data)?;
        return Ok(json!({ "entry": updated, "status": data.vault_status() }));
    }
    let created = json!({
        "id": uuid::Uuid::new_v4().to_string(),
        "siteName": site_name,
        "url": input.get("url").and_then(|value| value.as_str()).unwrap_or(""),
        "account": input.get("account").and_then(|value| value.as_str()).unwrap_or(""),
        "password": input.get("password").and_then(|value| value.as_str()).unwrap_or(""),
        "note": input.get("note").and_then(|value| value.as_str()).unwrap_or(""),
        "port": input.get("port").and_then(|value| value.as_str()).unwrap_or(""),
        "groupId": group_id,
        "createdAt": now,
        "updatedAt": now
    });
    data.vault_entries.push(created.clone());
    persist_vault(data)?;
    Ok(json!({ "entry": created, "status": data.vault_status() }))
}

pub fn vault_save_group(data: &mut HostData, input: &Value) -> Result<Value, String> {
    ensure_unlocked(data)?;
    let name = input.get("name").and_then(|value| value.as_str()).unwrap_or("").trim();
    if name.is_empty() {
        return Err("请填写分组名称".to_string());
    }
    let now = now_ms();
    if let Some(id) = input.get("id").and_then(|value| value.as_str()).filter(|value| !value.is_empty()) {
        let index = data
            .vault_groups
            .iter()
            .position(|group| group.get("id").and_then(|value| value.as_str()) == Some(id))
            .ok_or_else(|| "分组不存在".to_string())?;
        let mut updated = data.vault_groups[index].clone();
        if let Some(object) = updated.as_object_mut() {
            object.insert("name".to_string(), json!(name));
            object.insert("updatedAt".to_string(), json!(now));
        }
        data.vault_groups[index] = updated.clone();
        persist_vault(data)?;
        return Ok(json!({ "group": updated, "status": data.vault_status() }));
    }
    let created = json!({
        "id": uuid::Uuid::new_v4().to_string(),
        "name": name,
        "createdAt": now,
        "updatedAt": now
    });
    data.vault_groups.push(created.clone());
    persist_vault(data)?;
    Ok(created)
}

pub fn vault_remove_entry(data: &mut HostData, id: &str) -> Result<Value, String> {
    ensure_unlocked(data)?;
    let before = data.vault_entries.len();
    data.vault_entries
        .retain(|entry| entry.get("id").and_then(|value| value.as_str()) != Some(id));
    if data.vault_entries.len() == before {
        return Ok(json!({ "ok": false, "message": "条目不存在", "status": data.vault_status() }));
    }
    persist_vault(data)?;
    Ok(json!({ "ok": true, "status": data.vault_status() }))
}

pub fn vault_remove_group(data: &mut HostData, id: &str) -> Result<Value, String> {
    ensure_unlocked(data)?;
    let before = data.vault_groups.len();
    data.vault_groups
        .retain(|group| group.get("id").and_then(|value| value.as_str()) != Some(id));
    if data.vault_groups.len() == before {
        return Ok(json!({ "ok": false, "message": "分组不存在", "status": data.vault_status() }));
    }
    let mut detached = 0;
    for entry in &mut data.vault_entries {
        if entry.get("groupId").and_then(|value| value.as_str()) == Some(id) {
            if let Some(object) = entry.as_object_mut() {
                object.insert("groupId".to_string(), json!(""));
            }
            detached += 1;
        }
    }
    persist_vault(data)?;
    Ok(json!({ "ok": true, "detached": detached, "status": data.vault_status() }))
}

pub fn vault_copy_field(data: &HostData, id: &str, field: &str) -> Result<Value, String> {
    ensure_unlocked(data)?;
    let entry = data
        .vault_entries
        .iter()
        .find(|item| item.get("id").and_then(|value| value.as_str()) == Some(id))
        .ok_or_else(|| "条目不存在".to_string())?;
    let value = entry.get(field).and_then(|item| item.as_str()).unwrap_or("");
    if value.is_empty() {
        return Ok(json!({ "ok": false }));
    }
    crate::clipboard_win::write_text(value)?;
    Ok(json!({ "ok": true, "clipboardClears": field == "password" }))
}

pub fn generate_password(length: u64, include_symbols: bool) -> String {
    let size = length.clamp(8, 64) as usize;
    let lower = b"abcdefghijklmnopqrstuvwxyz";
    let upper = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    let digits = b"0123456789";
    let symbols = b"!@#$%^&*()-_=+[]{}:,.?";
    let mut pools: Vec<&[u8]> = vec![lower, upper, digits];
    if include_symbols {
        pools.push(symbols);
    }
    let alphabet: Vec<u8> = pools.iter().flat_map(|pool| pool.iter().copied()).collect();
    let mut chars: Vec<u8> = pools.iter().map(|pool| pool[rand_index(pool.len())]).collect();
    while chars.len() < size {
        chars.push(alphabet[rand_index(alphabet.len())]);
    }
    String::from_utf8(chars).unwrap_or_else(|_| "A1b2C3d4E5f6G7h8".to_string())
}

pub fn notes_save(data: &mut HostData, input: &Value) -> Result<Value, String> {
    let title = input.get("title").and_then(|value| value.as_str()).unwrap_or("").trim();
    if title.is_empty() {
        return Err("请填写标题".to_string());
    }
    let now = now_ms();
    if let Some(id) = input.get("id").and_then(|value| value.as_str()).filter(|value| !value.is_empty()) {
        let index = data
            .notes
            .iter()
            .position(|note| note.get("id").and_then(|value| value.as_str()) == Some(id))
            .ok_or_else(|| "备忘录不存在".to_string())?;
        let mut updated = data.notes[index].clone();
        if let Some(object) = updated.as_object_mut() {
            object.insert("title".to_string(), json!(title));
            if let Some(doc) = input.get("doc") {
                object.insert("doc".to_string(), doc.clone());
                object.insert("body".to_string(), json!(rich_doc_text(doc)));
            } else if let Some(body) = input.get("body") {
                object.insert("body".to_string(), body.clone());
            }
            if let Some(group_id) = input.get("groupId") {
                object.insert("groupId".to_string(), group_id.clone());
            }
            if let Some(pinned) = input.get("pinned") {
                object.insert("pinned".to_string(), pinned.clone());
            }
            if let Some(status) = input.get("status") {
                object.insert("status".to_string(), status.clone());
            }
            object.insert("updatedAt".to_string(), json!(now));
        }
        data.notes[index] = updated.clone();
        data.persist_notes()?;
        let mut public = updated;
        if let Some(object) = public.as_object_mut() {
            object.remove("doc");
        }
        let listed = data.notes_list();
        return Ok(json!({ "note": public, "notes": listed.get("notes").cloned().unwrap_or(json!([])), "loadError": null }));
    }
    let body = if let Some(doc) = input.get("doc") {
        rich_doc_text(doc)
    } else {
        input.get("body").and_then(|value| value.as_str()).unwrap_or("").to_string()
    };
    let mut created = json!({
        "id": uuid::Uuid::new_v4().to_string(),
        "title": title,
        "body": body,
        "groupId": input.get("groupId").and_then(|value| value.as_str()).unwrap_or(""),
        "pinned": input.get("pinned").and_then(|value| value.as_bool()).unwrap_or(false),
        "status": input.get("status").and_then(|value| value.as_str()).unwrap_or("todo"),
        "createdAt": now,
        "updatedAt": now
    });
    if let Some(doc) = input.get("doc") {
        if let Some(object) = created.as_object_mut() {
            object.insert("doc".to_string(), doc.clone());
        }
    }
    data.notes.push(created.clone());
    data.persist_notes()?;
    let mut public = created;
    if let Some(object) = public.as_object_mut() {
        object.remove("doc");
    }
    let listed = data.notes_list();
    Ok(json!({ "note": public, "notes": listed.get("notes").cloned().unwrap_or(json!([])), "loadError": null }))
}

pub fn notes_patch(data: &mut HostData, id: &str, key: &str, value: Value) -> Result<Value, String> {
    let index = data
        .notes
        .iter()
        .position(|note| note.get("id").and_then(|item| item.as_str()) == Some(id))
        .ok_or_else(|| "备忘录不存在".to_string())?;
    if let Some(object) = data.notes[index].as_object_mut() {
        object.insert(key.to_string(), value);
        object.insert("updatedAt".to_string(), json!(now_ms()));
    }
    data.persist_notes()?;
    Ok(json!({ "ok": true }))
}

pub fn notes_remove(data: &mut HostData, id: &str) -> Result<Value, String> {
    data.notes
        .retain(|note| note.get("id").and_then(|value| value.as_str()) != Some(id));
    data.persist_notes()?;
    let listed = data.notes_list();
    Ok(json!({ "ok": true, "notes": listed.get("notes").cloned().unwrap_or(json!([])), "loadError": null }))
}

pub fn authenticator_add(data: &mut HostData, input: &Value) -> Result<Value, String> {
    let parsed = if input.get("source").and_then(|value| value.as_str()) == Some("otpauth") {
        parse_otpauth(input.get("uri").and_then(|value| value.as_str()).unwrap_or(""))?
    } else {
        json!({
            "secret": normalize_base32(input.get("secret").and_then(|value| value.as_str()).unwrap_or("")),
            "issuer": input.get("issuer").and_then(|value| value.as_str()).unwrap_or("手动添加"),
            "label": input.get("label").and_then(|value| value.as_str()).unwrap_or("账号"),
            "algorithm": input.get("algorithm").and_then(|value| value.as_str()).unwrap_or("SHA1"),
            "digits": input.get("digits").and_then(|value| value.as_u64()).unwrap_or(6),
            "period": input.get("period").and_then(|value| value.as_u64()).unwrap_or(30)
        })
    };
    let now = now_ms();
    let record = json!({
        "id": uuid::Uuid::new_v4().to_string(),
        "issuer": parsed.get("issuer").cloned().unwrap_or(json!("")),
        "label": parsed.get("label").cloned().unwrap_or(json!("")),
        "secret": parsed.get("secret").cloned().unwrap_or(json!("")),
        "algorithm": parsed.get("algorithm").cloned().unwrap_or(json!("SHA1")),
        "digits": parsed.get("digits").cloned().unwrap_or(json!(6)),
        "period": parsed.get("period").cloned().unwrap_or(json!(30)),
        "createdAt": now,
        "updatedAt": now
    });
    data.authenticator_accounts.push(record.clone());
    persist_authenticator(data)?;
    Ok(public_account(&record))
}

pub fn authenticator_remove(data: &mut HostData, ids: &[Value]) -> Value {
    let wanted: Vec<String> = ids.iter().filter_map(|value| value.as_str().map(|item| item.to_string())).collect();
    let before = data.authenticator_accounts.len();
    data.authenticator_accounts.retain(|account| {
        let id = account.get("id").and_then(|value| value.as_str()).unwrap_or("");
        !wanted.iter().any(|item| item == id)
    });
    let removed = before - data.authenticator_accounts.len();
    let _ = persist_authenticator(data);
    json!({ "removed": removed })
}

pub fn authenticator_otpauth(data: &HostData, id: &str) -> Result<String, String> {
    let account = find_account(data, id)?;
    Ok(build_otpauth(&account))
}

pub fn authenticator_qr(data: &HostData, id: &str) -> Result<Value, String> {
    let uri = authenticator_otpauth(data, id)?;
    let code = qrcode::QrCode::new(uri.as_bytes()).map_err(|_| "二维码生成失败".to_string())?;
    let image = code.render::<image::Luma<u8>>().build();
    let mut png = Vec::new();
    image
        .write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png)
        .map_err(|_| "二维码导出失败".to_string())?;
    Ok(json!({
        "uri": uri,
        "dataUrl": format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(png))
    }))
}

pub fn haxun_save(data: &mut HostData, input: &Value) -> Result<Value, String> {
    ensure_unlocked(data)?;
    let account = input.get("account").and_then(|value| value.as_str()).unwrap_or("").trim();
    let password = input.get("password").and_then(|value| value.as_str()).unwrap_or("");
    let confirm = input.get("confirm").and_then(|value| value.as_str()).unwrap_or("");
    if account.is_empty() {
        return Err("请填写账号".to_string());
    }
    let prefs = read_haxun_pref(data);
    let entry_id = prefs.get("vaultEntryId").and_then(|value| value.as_str()).unwrap_or("");
    let existing = find_haxun_entry(data, entry_id);
    let secret = if password.is_empty() {
        existing
            .as_ref()
            .and_then(|entry| entry.get("password").and_then(|value| value.as_str()))
            .unwrap_or("")
            .to_string()
    } else {
        if password != confirm {
            return Err("两次输入的密码不一致".to_string());
        }
        password.to_string()
    };
    if secret.is_empty() {
        return Err("请输入账号密码".to_string());
    }
    let saved = vault_save_entry(
        data,
        &json!({
            "id": existing.as_ref().and_then(|entry| entry.get("id").cloned()),
            "siteName": "哈讯 VPN",
            "url": existing.as_ref().and_then(|entry| entry.get("url").cloned()).unwrap_or(json!("")),
            "account": account,
            "password": secret,
            "note": "mypocket:haxun-vpn",
            "port": existing.as_ref().and_then(|entry| entry.get("port").cloned()).unwrap_or(json!("")),
            "groupId": existing.as_ref().and_then(|entry| entry.get("groupId").cloned()).unwrap_or(json!(""))
        }),
    )?;
    let id = saved.pointer("/entry/id").and_then(|value| value.as_str()).unwrap_or("");
    write_haxun_pref(
        data,
        &json!({
            "enabled": true,
            "totpAccountId": prefs.get("totpAccountId").cloned().unwrap_or(json!("")),
            "hotkey": prefs.get("hotkey").cloned().unwrap_or(json!("CommandOrControl+Alt+Shift+Q")),
            "vaultEntryId": id
        }),
    )?;
    Ok(data.haxun_state())
}

pub fn haxun_forget(data: &mut HostData) -> Result<Value, String> {
    ensure_unlocked(data)?;
    let prefs = read_haxun_pref(data);
    if let Some(entry) = find_haxun_entry(data, prefs.get("vaultEntryId").and_then(|value| value.as_str()).unwrap_or("")) {
        if let Some(id) = entry.get("id").and_then(|value| value.as_str()) {
            let _ = vault_remove_entry(data, id);
        }
    }
    write_haxun_pref(
        data,
        &json!({
            "enabled": false,
            "totpAccountId": "",
            "hotkey": prefs.get("hotkey").cloned().unwrap_or(json!("CommandOrControl+Alt+Shift+Q")),
            "vaultEntryId": ""
        }),
    )?;
    let _ = run_haxun_helper("forget", None, None);
    Ok(data.haxun_state())
}

pub fn haxun_fill_once(data: &HostData) -> Result<Value, String> {
    if !data.vault_unlocked {
        return Err("密码库锁着时不能填写".to_string());
    }
    let prefs = read_haxun_pref(data);
    let entry = find_haxun_entry(data, prefs.get("vaultEntryId").and_then(|value| value.as_str()).unwrap_or(""))
        .ok_or_else(|| "还没有保存过密码".to_string())?;
    let account = entry.get("account").and_then(|value| value.as_str()).unwrap_or("");
    let password = entry.get("password").and_then(|value| value.as_str()).unwrap_or("");
    let totp_id = prefs.get("totpAccountId").and_then(|value| value.as_str()).unwrap_or("");
    let code = data
        .authenticator_accounts
        .iter()
        .find(|item| totp_id.is_empty() || item.get("id").and_then(|value| value.as_str()) == Some(totp_id))
        .and_then(|account| {
            generate_totp(
                account.get("secret").and_then(|value| value.as_str()).unwrap_or(""),
                account.get("algorithm").and_then(|value| value.as_str()).unwrap_or("SHA1"),
                account.get("digits").and_then(|value| value.as_u64()).unwrap_or(6) as u32,
                account.get("period").and_then(|value| value.as_u64()).unwrap_or(30) as u32,
                now_ms(),
            )
        })
        .map(|item| item.0);
    run_haxun_helper("tick", Some((account, password)), code.as_deref())?;
    Ok(data.haxun_state())
}

pub fn cloud_save(data: &mut HostData, input: &Value) -> Result<Value, String> {
    let server = input.get("serverUrl").and_then(|value| value.as_str()).unwrap_or("").trim();
    if !server.starts_with("https://") {
        return Err("服务器地址必须是 HTTPS".to_string());
    }
    let token = input.get("accessToken").and_then(|value| value.as_str()).unwrap_or("");
    let password = input.get("backupPassword").and_then(|value| value.as_str()).unwrap_or("");
    let current_token = data.cloud_config.get("accessToken").and_then(|value| value.as_str()).unwrap_or("");
    let current_password = data.cloud_config.get("backupPassword").and_then(|value| value.as_str()).unwrap_or("");
    data.cloud_config = json!({
        "serverUrl": server,
        "accessToken": if token.is_empty() { current_token } else { token },
        "backupPassword": if password.is_empty() { current_password } else { password }
    });
    persist_cloud(data)?;
    Ok(data.cloud_view())
}

pub fn cloud_backup(data: &HostData) -> Result<Value, String> {
    let endpoint = backup_endpoint(data.cloud_config.get("serverUrl").and_then(|value| value.as_str()).unwrap_or(""))?;
    let token = data.cloud_config.get("accessToken").and_then(|value| value.as_str()).unwrap_or("");
    let password = data.cloud_config.get("backupPassword").and_then(|value| value.as_str()).unwrap_or("");
    if token.is_empty() || password.is_empty() {
        return Err("请先保存 HTTPS 服务器地址、访问令牌和备份密码".to_string());
    }
    let bundle = json!({
        "app": "mypocket",
        "format": 1,
        "settings": data.settings(),
        "notes": data.notes,
        "authenticator": data.authenticator_accounts,
        "vault": data.vault_sealed,
        "present": { "settings": true, "notes": true, "authenticator": true, "vault": true }
    });
    let cipher = seal_cloud_bundle(&bundle, password)?;
    let response = ureq::put(&endpoint)
        .header("Authorization", &format!("Bearer {token}"))
        .header("Content-Type", "application/json")
        .send(cipher.to_string())
        .map_err(|error| format!("云端备份失败（{error}）"))?;
    if response.status().as_u16() >= 400 {
        return Err(format!("云端备份失败（{}）", response.status()));
    }
    Ok(json!({ "ok": true }))
}

pub fn cloud_restore(data: &mut HostData) -> Result<Value, String> {
    let endpoint = backup_endpoint(data.cloud_config.get("serverUrl").and_then(|value| value.as_str()).unwrap_or(""))?;
    let token = data.cloud_config.get("accessToken").and_then(|value| value.as_str()).unwrap_or("");
    let password = data.cloud_config.get("backupPassword").and_then(|value| value.as_str()).unwrap_or("");
    let mut response = ureq::get(&endpoint)
        .header("Authorization", &format!("Bearer {token}"))
        .call()
        .map_err(|error| format!("下载云端备份失败（{error}）"))?;
    let text = response
        .body_mut()
        .read_to_string()
        .map_err(|_| "云端响应无法解析".to_string())?;
    let body: Value = serde_json::from_str(&text).map_err(|_| "云端响应无法解析".to_string())?;
    let bundle = open_cloud_bundle(&body, password)?;
    if bundle.pointer("/present/authenticator").and_then(|value| value.as_bool()) == Some(true) {
        if let Some(accounts) = bundle.get("authenticator").and_then(|value| value.as_array()) {
            data.authenticator_accounts = accounts.clone();
            persist_authenticator(data)?;
        }
    }
    if bundle.pointer("/present/notes").and_then(|value| value.as_bool()) == Some(true) {
        if let Some(notes) = bundle.get("notes").and_then(|value| value.as_array()) {
            data.notes = notes.clone();
            data.persist_notes()?;
        }
    }
    if bundle.pointer("/present/settings").and_then(|value| value.as_bool()) == Some(true) {
        if let Some(settings) = bundle.get("settings") {
            write_json(&data.data_dir.join("settings.json"), settings)?;
        }
    }
    if bundle.pointer("/present/vault").and_then(|value| value.as_bool()) == Some(true) {
        install_portable_cipher(data, bundle.get("vault").cloned().unwrap_or(Value::Null))?;
    }
    Ok(json!({ "ok": true }))
}

fn install_portable_cipher(data: &mut HostData, cipher: Value) -> Result<(), String> {
    data.lock_vault();
    let key = data.os_key.ok_or_else(|| "本机加密不可用".to_string())?;
    let disk = read_vault_disk(data);
    if cipher.is_null() {
        data.vault_sealed = None;
        return write_json(
            &data.data_dir.join("vault").join("vault.enc.json"),
            &json!({
                "version": 1,
                "dpapi": true,
                "idleLockMinutes": disk.0,
                "warningSeen": disk.1,
                "entryCount": 0,
                "payload": null
            }),
        );
    }
    data.vault_sealed = Some(cipher.clone());
    let outer = encrypt_safe_storage_b64(&key, &cipher.to_string())?;
    write_json(
        &data.data_dir.join("vault").join("vault.enc.json"),
        &json!({
            "version": 1,
            "dpapi": true,
            "idleLockMinutes": disk.0,
            "warningSeen": disk.1,
            "entryCount": disk_entry_count(data),
            "payload": outer
        }),
    )
}

fn disk_entry_count(data: &HostData) -> u64 {
    crate::data::read_json(&data.data_dir.join("vault").join("vault.enc.json"))
        .ok()
        .and_then(|parsed| parsed.get("entryCount").and_then(|value| value.as_u64()))
        .unwrap_or(0)
}

pub fn md5_hex(text: &str) -> String {
    Md5::digest(text.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

fn ensure_unlocked(data: &HostData) -> Result<(), String> {
    if data.vault_unlocked {
        Ok(())
    } else {
        Err("请先解锁密码工具箱".to_string())
    }
}

fn resolve_group_id(data: &HostData, group_id: &str) -> String {
    if group_id.is_empty() {
        return String::new();
    }
    if data
        .vault_groups
        .iter()
        .any(|group| group.get("id").and_then(|value| value.as_str()) == Some(group_id))
    {
        group_id.to_string()
    } else {
        String::new()
    }
}

fn read_vault_disk(data: &HostData) -> (u64, bool) {
    let parsed = crate::data::read_json(&data.data_dir.join("vault").join("vault.enc.json")).unwrap_or(json!({}));
    (
        parsed.get("idleLockMinutes").and_then(|value| value.as_u64()).unwrap_or(5),
        parsed.get("warningSeen").and_then(|value| value.as_bool()).unwrap_or(true),
    )
}

fn seal_vault_cipher(plain: &str, password: &str) -> Result<Value, String> {
    seal_scrypt_aes(plain, password, "mypocket-vault")
}

fn seal_cloud_bundle(bundle: &Value, password: &str) -> Result<Value, String> {
    seal_scrypt_aes(&bundle.to_string(), password, "mypocket-cloud")
}

fn seal_scrypt_aes(plain: &str, password: &str, app: &str) -> Result<Value, String> {
    let mut salt = [0u8; 16];
    let mut iv = [0u8; 12];
    fill(&mut salt).map_err(|_| "无法生成盐".to_string())?;
    fill(&mut iv).map_err(|_| "无法生成向量".to_string())?;
    let params = Params::new(14, 8, 1).map_err(|_| "scrypt 参数无效".to_string())?;
    let mut key = [0u8; 32];
    scrypt(password.as_bytes(), &salt, &params, &mut key).map_err(|_| "无法派生密钥".to_string())?;
    let cipher = aes_gcm::Aes256Gcm::new_from_slice(&key).map_err(|_| "AES 密钥无效".to_string())?;
    let nonce = aes_gcm::Nonce::from_slice(&iv);
    let encrypted = cipher
        .encrypt(nonce, plain.as_bytes())
        .map_err(|_| "加密失败".to_string())?;
    let tag = &encrypted[encrypted.len() - 16..];
    let ciphertext = &encrypted[..encrypted.len() - 16];
    Ok(json!({
        "app": app,
        "format": 1,
        "kdf": "scrypt",
        "N": 16384,
        "r": 8,
        "p": 1,
        "salt": to_hex(&salt),
        "iv": to_hex(&iv),
        "tag": to_hex(tag),
        "ciphertext": base64::engine::general_purpose::STANDARD.encode(ciphertext)
    }))
}

fn open_cloud_bundle(cipher: &Value, password: &str) -> Result<Value, String> {
    let salt = hex_to_bytes(cipher.get("salt").and_then(|value| value.as_str()).unwrap_or(""))?;
    let iv = hex_to_bytes(cipher.get("iv").and_then(|value| value.as_str()).unwrap_or(""))?;
    let tag = hex_to_bytes(cipher.get("tag").and_then(|value| value.as_str()).unwrap_or(""))?;
    let ciphertext = base64::engine::general_purpose::STANDARD
        .decode(cipher.get("ciphertext").and_then(|value| value.as_str()).unwrap_or(""))
        .map_err(|_| "云端密文无效".to_string())?;
    let params = Params::new(14, 8, 1).map_err(|_| "scrypt 参数无效".to_string())?;
    let mut key = [0u8; 32];
    scrypt(password.as_bytes(), &salt, &params, &mut key).map_err(|_| "无法派生备份密钥".to_string())?;
    let mut blob = ciphertext;
    blob.extend_from_slice(&tag);
    let aes = aes_gcm::Aes256Gcm::new_from_slice(&key).map_err(|_| "AES 密钥无效".to_string())?;
    let nonce = aes_gcm::Nonce::from_slice(&iv);
    let plain = aes
        .decrypt(nonce, blob.as_ref())
        .map_err(|_| "备份密码无法解密这份云端备份。忘记备份密码则无法恢复。".to_string())?;
    serde_json::from_slice(&plain).map_err(|_| "云端备份内容无效".to_string())
}

fn backup_endpoint(server_url: &str) -> Result<String, String> {
    let trimmed = server_url.trim();
    if !trimmed.starts_with("https://") {
        return Err("服务器地址必须是 HTTPS".to_string());
    }
    if trimmed.contains("/pocket/backup") {
        Ok(trimmed.trim_end_matches('/').to_string())
    } else {
        Ok(format!("{}/pocket/backup", trimmed.trim_end_matches('/')))
    }
}

fn parse_otpauth(uri: &str) -> Result<Value, String> {
    let trimmed = uri.trim();
    if !trimmed.starts_with("otpauth://totp/") {
        return Err("仅支持 otpauth://totp/".to_string());
    }
    let rest = &trimmed["otpauth://totp/".len()..];
    let (path, query) = rest.split_once('?').unwrap_or((rest, ""));
    let decoded = urlencoding_decode(path);
    let (issuer_from_path, label) = decoded
        .split_once(':')
        .map(|(issuer, label)| (issuer.trim().to_string(), label.trim().to_string()))
        .unwrap_or((String::new(), decoded));
    let mut secret = String::new();
    let mut issuer = issuer_from_path;
    let mut digits = 6u64;
    let mut period = 30u64;
    let mut algorithm = "SHA1".to_string();
    for pair in query.split('&') {
        let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
        let value = urlencoding_decode(value);
        match key {
            "secret" => secret = normalize_base32(&value),
            "issuer" => issuer = value,
            "digits" => digits = value.parse().unwrap_or(6),
            "period" => period = value.parse().unwrap_or(30),
            "algorithm" => algorithm = value.to_uppercase(),
            _ => {}
        }
    }
    if secret.is_empty() {
        return Err("URI 缺少 secret 参数".to_string());
    }
    Ok(json!({
        "secret": secret,
        "issuer": if issuer.is_empty() { "未知" } else { issuer.as_str() },
        "label": if label.is_empty() { "账号" } else { label.as_str() },
        "algorithm": algorithm,
        "digits": digits,
        "period": period
    }))
}

fn build_otpauth(account: &Value) -> String {
    let issuer = account.get("issuer").and_then(|value| value.as_str()).unwrap_or("");
    let label = account.get("label").and_then(|value| value.as_str()).unwrap_or("");
    let secret = account.get("secret").and_then(|value| value.as_str()).unwrap_or("");
    format!(
        "otpauth://totp/{}:{}?secret={}&issuer={}&algorithm={}&digits={}&period={}",
        issuer,
        label,
        secret,
        issuer,
        account.get("algorithm").and_then(|value| value.as_str()).unwrap_or("SHA1"),
        account.get("digits").and_then(|value| value.as_u64()).unwrap_or(6),
        account.get("period").and_then(|value| value.as_u64()).unwrap_or(30)
    )
}

fn public_account(account: &Value) -> Value {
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
}

fn find_account(data: &HostData, id: &str) -> Result<Value, String> {
    data.authenticator_accounts
        .iter()
        .find(|account| account.get("id").and_then(|value| value.as_str()) == Some(id))
        .cloned()
        .ok_or_else(|| "账号不存在".to_string())
}

fn find_haxun_entry(data: &HostData, entry_id: &str) -> Option<Value> {
    if !entry_id.is_empty() {
        if let Some(found) = data
            .vault_entries
            .iter()
            .find(|entry| entry.get("id").and_then(|value| value.as_str()) == Some(entry_id))
        {
            return Some(found.clone());
        }
    }
    data.vault_entries
        .iter()
        .find(|entry| entry.get("note").and_then(|value| value.as_str()) == Some("mypocket:haxun-vpn"))
        .cloned()
}

fn read_haxun_pref(data: &HostData) -> Value {
    crate::data::read_json(&data.data_dir.join("haxun-autofill.json")).unwrap_or(json!({}))
}

fn write_haxun_pref(data: &HostData, pref: &Value) -> Result<(), String> {
    write_json(&data.data_dir.join("haxun-autofill.json"), pref)
}

fn run_haxun_helper(op: &str, login: Option<(&str, &str)>, totp: Option<&str>) -> Result<(), String> {
    let helper = helper_path();
    let mut command = Command::new(&helper);
    command.args(["-Op", op, "-Target", "HaxunVPN/login"]);
    if op == "tick" {
        command.args([
            "-ClientPath",
            r"C:\Program Files\HaxunVPN\haxun-ui.exe",
            "-WindowClass",
            "WailsWebviewWindow",
            "-WindowTitle",
            "超拼iOA零信任",
        ]);
    }
    command.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = command.spawn().map_err(|_| "找不到填写助手".to_string())?;
    if let Some(stdin) = child.stdin.as_mut() {
        let payload = if let Some((account, password)) = login {
            format!(
                "{account}\n{}\n{}\n",
                base64::engine::general_purpose::STANDARD.encode(password.as_bytes()),
                totp.unwrap_or("")
            )
        } else {
            "\n".to_string()
        };
        let _ = stdin.write_all(payload.as_bytes());
    }
    let _ = child.wait();
    Ok(())
}

fn helper_path() -> String {
    let candidates = [
        std::env::var("MYPOCKET_REPO_ROOT").unwrap_or_else(|_| r"C:\Users\caocc\dev\mypocket".to_string()) + r"\resources\haxun-fill\haxun-fill.exe",
        r"C:\Users\caocc\dev\mypocket\resources\haxun-fill\haxun-fill.exe".to_string(),
    ];
    candidates
        .into_iter()
        .find(|path| fs::metadata(path).is_ok())
        .unwrap_or_else(|| r"C:\Users\caocc\dev\mypocket\resources\haxun-fill\haxun-fill.exe".to_string())
}

fn rich_doc_text(doc: &Value) -> String {
    match doc {
        Value::String(text) => text.clone(),
        Value::Array(items) => items.iter().map(rich_doc_text).collect::<Vec<_>>().join(""),
        Value::Object(object) => {
            if let Some(text) = object.get("text").and_then(|value| value.as_str()) {
                text.to_string()
            } else if let Some(content) = object.get("content") {
                rich_doc_text(content)
            } else {
                String::new()
            }
        }
        _ => String::new(),
    }
}

fn normalize_base32(input: &str) -> String {
    input
        .chars()
        .filter(|char| !char.is_whitespace() && *char != '=' && *char != '-')
        .map(|char| char.to_ascii_uppercase())
        .collect()
}

fn urlencoding_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::new();
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            if let Ok(value) = u8::from_str_radix(&input[index + 1..index + 3], 16) {
                out.push(value);
                index += 3;
                continue;
            }
        }
        out.push(bytes[index]);
        index += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn to_hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

fn rand_index(len: usize) -> usize {
    let mut bytes = [0u8; 4];
    let _ = fill(&mut bytes);
    (u32::from_le_bytes(bytes) as usize) % len.max(1)
}

#[allow(dead_code)]
fn unused_open_vault() {
    let _ = open_vault_cipher;
    let _ = decrypt_safe_storage_b64;
}

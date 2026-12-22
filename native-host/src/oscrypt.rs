use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use base64::Engine;
use getrandom::fill;
use std::fs;
use std::path::Path;
use windows::Win32::Foundation::{HLOCAL, LocalFree};
use windows::Win32::Security::Cryptography::{CRYPT_INTEGER_BLOB, CryptUnprotectData};

/// 解开 Chromium Local State 里的 OSCrypt 主密钥。Electron safeStorage 在 Windows 上走同一把钥匙。
pub fn load_os_crypt_key(data_dir: &Path) -> Result<[u8; 32], String> {
    let local_state_path = data_dir.join("Local State");
    let text = fs::read_to_string(&local_state_path).map_err(|_| "找不到 Local State".to_string())?;
    let parsed: serde_json::Value =
        serde_json::from_str(&text).map_err(|_| "Local State 不是有效 JSON".to_string())?;
    let encoded = parsed
        .pointer("/os_crypt/encrypted_key")
        .and_then(|value| value.as_str())
        .ok_or_else(|| "Local State 缺少 encrypted_key".to_string())?;
    let raw = base64::engine::general_purpose::STANDARD
        .decode(encoded)
        .map_err(|_| "encrypted_key 不是有效 Base64".to_string())?;
    if raw.len() < 6 || &raw[..5] != b"DPAPI" {
        return Err("encrypted_key 缺少 DPAPI 前缀".to_string());
    }
    let plain = dpapi_unprotect(&raw[5..])?;
    if plain.len() != 32 {
        return Err("OSCrypt 主密钥长度不是 32 字节".to_string());
    }
    let mut key = [0u8; 32];
    key.copy_from_slice(&plain);
    Ok(key)
}

/// Electron safeStorage 密文：v10/v11 + 12 字节 nonce + 密文 + 16 字节 tag。
pub fn decrypt_safe_storage(key: &[u8; 32], blob: &[u8]) -> Result<String, String> {
    if blob.len() < 3 + 12 + 16 {
        return Err("safeStorage 密文太短".to_string());
    }
    let prefix = &blob[..3];
    if prefix != b"v10" && prefix != b"v11" {
        return Err("safeStorage 密文不是 v10/v11".to_string());
    }
    let nonce_bytes = &blob[3..15];
    let cipher_and_tag = &blob[15..];
    let cipher = Aes256Gcm::new_from_slice(key).map_err(|_| "AES 密钥无效".to_string())?;
    let nonce = Nonce::from_slice(nonce_bytes);
    let plain = cipher
        .decrypt(nonce, cipher_and_tag)
        .map_err(|_| "safeStorage 解密失败".to_string())?;
    String::from_utf8(plain).map_err(|_| "safeStorage 明文不是 UTF-8".to_string())
}

pub fn encrypt_safe_storage(key: &[u8; 32], plain: &str) -> Result<Vec<u8>, String> {
    let mut nonce_bytes = [0u8; 12];
    fill(&mut nonce_bytes).map_err(|_| "无法生成加密随机数".to_string())?;
    let cipher = Aes256Gcm::new_from_slice(key).map_err(|_| "AES 密钥无效".to_string())?;
    let nonce = Nonce::from_slice(&nonce_bytes);
    let cipher_and_tag = cipher
        .encrypt(nonce, plain.as_bytes())
        .map_err(|_| "safeStorage 加密失败".to_string())?;
    let mut blob = Vec::with_capacity(3 + 12 + cipher_and_tag.len());
    blob.extend_from_slice(b"v10");
    blob.extend_from_slice(&nonce_bytes);
    blob.extend_from_slice(&cipher_and_tag);
    Ok(blob)
}

pub fn encrypt_safe_storage_b64(key: &[u8; 32], plain: &str) -> Result<String, String> {
    let blob = encrypt_safe_storage(key, plain)?;
    Ok(base64::engine::general_purpose::STANDARD.encode(blob))
}

pub fn decrypt_safe_storage_b64(key: &[u8; 32], payload_b64: &str) -> Result<String, String> {
    let blob = base64::engine::general_purpose::STANDARD
        .decode(payload_b64)
        .map_err(|_| "密文不是有效 Base64".to_string())?;
    decrypt_safe_storage(key, &blob)
}

fn dpapi_unprotect(protected: &[u8]) -> Result<Vec<u8>, String> {
    unsafe {
        let mut input = CRYPT_INTEGER_BLOB {
            cbData: protected.len() as u32,
            pbData: protected.as_ptr() as *mut u8,
        };
        let mut output = CRYPT_INTEGER_BLOB::default();
        CryptUnprotectData(
            &mut input,
            None,
            None,
            None,
            None,
            0,
            &mut output,
        )
        .map_err(|_| "DPAPI 解不开 Local State 主密钥".to_string())?;
        if output.pbData.is_null() || output.cbData == 0 {
            return Err("DPAPI 返回空密钥".to_string());
        }
        let bytes = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        let _ = LocalFree(Some(HLOCAL(output.pbData as *mut _)));
        Ok(bytes)
    }
}

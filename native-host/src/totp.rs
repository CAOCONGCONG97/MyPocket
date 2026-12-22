use hmac::{Hmac, KeyInit, Mac};
use sha1::Sha1;
use sha2::{Sha256, Sha512};

const BASE32_ALPHABET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

pub fn generate_totp(secret_base32: &str, algorithm: &str, digits: u32, period: u32, now_ms: u64) -> Option<(String, u32)> {
    let key = decode_base32(secret_base32)?;
    let period = period.max(1);
    let digits = digits.clamp(6, 8);
    let epoch_sec = now_ms / 1000;
    let counter = epoch_sec / u64::from(period);
    let remaining = period - (epoch_sec % u64::from(period)) as u32;
    let mut counter_bytes = [0u8; 8];
    counter_bytes[..4].copy_from_slice(&((counter >> 32) as u32).to_be_bytes());
    counter_bytes[4..].copy_from_slice(&(counter as u32).to_be_bytes());
    let digest = match algorithm {
        "SHA256" => hmac_sha256(&key, &counter_bytes)?,
        "SHA512" => hmac_sha512(&key, &counter_bytes)?,
        _ => hmac_sha1(&key, &counter_bytes)?,
    };
    let offset = (digest[digest.len() - 1] & 0x0f) as usize;
    if offset + 3 >= digest.len() {
        return None;
    }
    let binary = ((u32::from(digest[offset]) & 0x7f) << 24)
        | (u32::from(digest[offset + 1]) << 16)
        | (u32::from(digest[offset + 2]) << 8)
        | u32::from(digest[offset + 3]);
    let otp = binary % 10u32.pow(digits);
    Some((format!("{otp:0width$}", width = digits as usize), remaining))
}

fn hmac_sha1(key: &[u8], data: &[u8]) -> Option<Vec<u8>> {
    let mut mac = Hmac::<Sha1>::new_from_slice(key).ok()?;
    mac.update(data);
    Some(mac.finalize().into_bytes().to_vec())
}

fn hmac_sha256(key: &[u8], data: &[u8]) -> Option<Vec<u8>> {
    let mut mac = Hmac::<Sha256>::new_from_slice(key).ok()?;
    mac.update(data);
    Some(mac.finalize().into_bytes().to_vec())
}

fn hmac_sha512(key: &[u8], data: &[u8]) -> Option<Vec<u8>> {
    let mut mac = Hmac::<Sha512>::new_from_slice(key).ok()?;
    mac.update(data);
    Some(mac.finalize().into_bytes().to_vec())
}

fn decode_base32(secret: &str) -> Option<Vec<u8>> {
    let cleaned: String = secret
        .chars()
        .filter(|char| !char.is_whitespace() && *char != '=' && *char != '-')
        .map(|char| char.to_ascii_uppercase())
        .collect();
    if cleaned.is_empty() {
        return None;
    }
    let mut bits = String::new();
    for char in cleaned.chars() {
        let index = BASE32_ALPHABET.iter().position(|item| *item as char == char)?;
        bits.push_str(&format!("{index:05b}"));
    }
    let mut bytes = Vec::new();
    let mut cursor = 0;
    while cursor + 8 <= bits.len() {
        bytes.push(u8::from_str_radix(&bits[cursor..cursor + 8], 2).ok()?);
        cursor += 8;
    }
    if bytes.is_empty() {
        None
    } else {
        Some(bytes)
    }
}

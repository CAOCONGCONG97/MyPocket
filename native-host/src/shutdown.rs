use serde_json::{json, Value};
use std::time::{SystemTime, UNIX_EPOCH};
use windows::Win32::System::SystemInformation::GetLocalTime;

#[derive(Clone, Debug)]
pub struct ShutdownRuntime {
    pub armed_slot_key: String,
    pub acknowledged_slot_key: String,
    pub warning_shown_for_key: String,
    pub missed_slot_key: String,
}

impl ShutdownRuntime {
    pub fn from_settings(settings: &Value) -> Self {
        Self {
            armed_slot_key: settings
                .get("shutdownArmedSlot")
                .and_then(|value| value.as_str())
                .unwrap_or("")
                .to_string(),
            acknowledged_slot_key: String::new(),
            warning_shown_for_key: String::new(),
            missed_slot_key: String::new(),
        }
    }
}

#[derive(Clone, Debug)]
pub enum ShutdownDecision {
    Noop,
    HideWarn,
    Warn {
        remaining_ms: u64,
        shutdown_at_label: String,
        slot_key: String,
        deferred: bool,
        silent: bool,
    },
    Shutdown,
    ConsumeSkipNext,
    MissedSlot { slot_key: String },
}

pub fn evaluate(settings: &Value, runtime: &ShutdownRuntime) -> ShutdownDecision {
    if settings.get("dailyShutdownEnabled").and_then(|value| value.as_bool()) != Some(true) {
        return ShutdownDecision::Noop;
    }
    let now = local_now();
    let today = local_date_key(&now);
    let cancelled = settings
        .get("shutdownCancelledDate")
        .and_then(|value| value.as_str())
        .unwrap_or("");
    if cancelled == today {
        return ShutdownDecision::Noop;
    }
    let shutdown_time = settings
        .get("shutdownTime")
        .and_then(|value| value.as_str())
        .unwrap_or("23:30");
    let warn_minutes = settings
        .get("shutdownWarnMinutes")
        .and_then(|value| value.as_u64())
        .unwrap_or(5)
        .max(1);
    let skip_next = settings.get("shutdownSkipNext").and_then(|value| value.as_bool()) == Some(true);
    let skipped_slot = settings
        .get("shutdownSkippedSlot")
        .and_then(|value| value.as_str())
        .unwrap_or("");
    let deferred_until = settings
        .get("shutdownDeferredUntil")
        .and_then(|value| value.as_u64())
        .unwrap_or(0);
    let now_ms = now_ms();
    let slot_key = format!("{today}@{shutdown_time}");

    if deferred_until > now_ms {
        let remaining_ms = deferred_until - now_ms;
        let label = clock_label_from_ms(deferred_until);
        let defer_key = format!("defer:{deferred_until}");
        return ShutdownDecision::Warn {
            remaining_ms,
            shutdown_at_label: label,
            slot_key: defer_key.clone(),
            deferred: true,
            silent: runtime.acknowledged_slot_key == defer_key,
        };
    }
    if deferred_until > 0 && deferred_until <= now_ms {
        if skip_next {
            return ShutdownDecision::ConsumeSkipNext;
        }
        return ShutdownDecision::Shutdown;
    }

    let Some(target_ms) = today_shutdown_ms(&now, shutdown_time) else {
        return ShutdownDecision::Noop;
    };
    let remaining = target_ms as i64 - now_ms as i64;
    let skip_this = skip_next && (skipped_slot.is_empty() || skipped_slot == slot_key);
    if remaining <= 0 {
        if skip_this {
            return ShutdownDecision::ConsumeSkipNext;
        }
        let armed = if runtime.armed_slot_key.is_empty() {
            settings
                .get("shutdownArmedSlot")
                .and_then(|value| value.as_str())
                .unwrap_or("")
        } else {
            runtime.armed_slot_key.as_str()
        };
        if armed == slot_key {
            return ShutdownDecision::Shutdown;
        }
        return ShutdownDecision::MissedSlot { slot_key };
    }
    if remaining as u64 <= warn_minutes * 60_000 {
        if skip_this {
            return ShutdownDecision::HideWarn;
        }
        return ShutdownDecision::Warn {
            remaining_ms: remaining as u64,
            shutdown_at_label: shutdown_time.to_string(),
            slot_key: slot_key.clone(),
            deferred: false,
            silent: runtime.acknowledged_slot_key == slot_key,
        };
    }
    ShutdownDecision::HideWarn
}

pub fn apply_cancel(settings: &mut Value, scope: &str) {
    let today = local_date_key(&local_now());
    let time = settings
        .get("shutdownTime")
        .and_then(|value| value.as_str())
        .unwrap_or("23:30")
        .to_string();
    if let Some(object) = settings.as_object_mut() {
        if scope == "today" {
            object.insert("shutdownCancelledDate".to_string(), json!(today));
            object.insert("shutdownSkipNext".to_string(), json!(false));
            object.insert("shutdownSkippedSlot".to_string(), json!(""));
        } else {
            object.insert("shutdownSkipNext".to_string(), json!(true));
            object.insert("shutdownSkippedSlot".to_string(), json!(format!("{today}@{time}")));
        }
        object.insert("shutdownArmedSlot".to_string(), json!(""));
        object.insert("shutdownDeferredUntil".to_string(), json!(0));
    }
}

pub fn apply_defer(settings: &mut Value, minutes: u64) {
    if let Some(object) = settings.as_object_mut() {
        object.insert("shutdownDeferredUntil".to_string(), json!(now_ms() + minutes * 60_000));
        object.insert("shutdownSkipNext".to_string(), json!(false));
        object.insert("shutdownSkippedSlot".to_string(), json!(""));
        object.insert("shutdownArmedSlot".to_string(), json!(""));
    }
}

struct LocalNow {
    year: u16,
    month: u16,
    day: u16,
    hour: u16,
    minute: u16,
    second: u16,
}

fn local_now() -> LocalNow {
    unsafe {
        let stamp = GetLocalTime();
        LocalNow {
            year: stamp.wYear,
            month: stamp.wMonth,
            day: stamp.wDay,
            hour: stamp.wHour,
            minute: stamp.wMinute,
            second: stamp.wSecond,
        }
    }
}

fn local_date_key(now: &LocalNow) -> String {
    format!("{:04}-{:02}-{:02}", now.year, now.month, now.day)
}

fn today_shutdown_ms(now: &LocalNow, hhmm: &str) -> Option<u64> {
    let parts: Vec<&str> = hhmm.split(':').collect();
    if parts.len() != 2 {
        return None;
    }
    let hour = parts[0].parse::<u16>().ok()?;
    let minute = parts[1].parse::<u16>().ok()?;
    let now_ms = now_ms();
    let now_secs_today = u64::from(now.hour) * 3600 + u64::from(now.minute) * 60 + u64::from(now.second);
    let target_secs_today = u64::from(hour) * 3600 + u64::from(minute) * 60;
    if target_secs_today >= now_secs_today {
        Some(now_ms + (target_secs_today - now_secs_today) * 1000)
    } else {
        Some(now_ms.saturating_sub((now_secs_today - target_secs_today) * 1000))
    }
}

fn clock_label_from_ms(target_ms: u64) -> String {
    let now = local_now();
    let delta = target_ms as i64 - now_ms() as i64;
    let total_minutes = i64::from(now.hour) * 60 + i64::from(now.minute) + delta / 60_000;
    let wrapped = ((total_minutes % 1440) + 1440) % 1440;
    format!("{:02}:{:02}", wrapped / 60, wrapped % 60)
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

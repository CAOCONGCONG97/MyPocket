use serde::Serialize;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TriggerMode {
    Fixed,
    Cumulative,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum EnginePhase {
    Working,
    Resting,
    AwaitContinue,
}

#[derive(Clone, Debug)]
pub struct EngineConfig {
    pub trigger_mode: TriggerMode,
    pub work_minutes: u32,
    pub rest_minutes: u32,
    pub pre_rest_warn_minutes: u32,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineSnapshot {
    pub phase: EnginePhase,
    pub work_elapsed_ms: u64,
    pub work_remaining_ms: u64,
    pub rest_remaining_ms: u64,
    pub pre_rest_warning: bool,
    pub work_bonus_ms: u64,
    pub session_paused: bool,
}

/// 与 0.1.98 `RestEngine` 同一套计时：固定间隔按墙钟，累计模式锁屏暂停。
pub struct RestEngine {
    config: EngineConfig,
    phase: EnginePhase,
    session_paused: bool,
    work_segment_started_at: u64,
    cumulative_banked_ms: u64,
    paused_accumulated_ms: u64,
    pause_started_at: u64,
    work_bonus_ms: u64,
    rest_ends_at: u64,
    last_now_ms: u64,
}

impl RestEngine {
    pub fn new(config: EngineConfig) -> Self {
        let now_ms = now_ms();
        Self {
            config: normalize_config(config),
            phase: EnginePhase::Working,
            session_paused: false,
            work_segment_started_at: now_ms,
            cumulative_banked_ms: 0,
            paused_accumulated_ms: 0,
            pause_started_at: 0,
            work_bonus_ms: 0,
            rest_ends_at: 0,
            last_now_ms: now_ms,
        }
    }

    pub fn snapshot(&self) -> EngineSnapshot {
        self.snapshot_at(self.last_now_ms)
    }

    pub fn tick(&mut self) -> EngineSnapshot {
        let now_ms = now_ms();
        self.last_now_ms = now_ms;
        if self.phase == EnginePhase::Resting {
            if now_ms >= self.rest_ends_at {
                self.phase = EnginePhase::AwaitContinue;
            }
            return self.snapshot_at(now_ms);
        }
        if self.phase == EnginePhase::Working && !self.session_paused {
            self.maybe_trigger_rest(now_ms);
        }
        self.snapshot_at(now_ms)
    }

    pub fn start_rest_now(&mut self) -> EngineSnapshot {
        let now_ms = now_ms();
        self.last_now_ms = now_ms;
        if self.phase == EnginePhase::Resting || self.phase == EnginePhase::AwaitContinue {
            return self.snapshot_at(now_ms);
        }
        self.session_paused = false;
        self.enter_rest(now_ms);
        self.snapshot_at(now_ms)
    }

    pub fn extend_work(&mut self, minutes: u32) -> bool {
        let now_ms = now_ms();
        self.last_now_ms = now_ms;
        if self.phase != EnginePhase::Working || minutes == 0 {
            return false;
        }
        self.work_bonus_ms += u64::from(minutes) * 60_000;
        true
    }

    pub fn continue_work(&mut self) {
        let now_ms = now_ms();
        self.last_now_ms = now_ms;
        if self.phase != EnginePhase::AwaitContinue && self.phase != EnginePhase::Resting {
            return;
        }
        self.reset_work_segment(now_ms);
    }

    pub fn emergency_skip(&mut self) {
        self.continue_work();
    }

    pub fn apply_config(&mut self, config: EngineConfig) {
        self.config = normalize_config(config);
    }

    fn snapshot_at(&self, now_ms: u64) -> EngineSnapshot {
        let work_elapsed_ms = self.compute_work_elapsed_ms(now_ms);
        let work_remaining_ms = self.compute_work_remaining_ms(now_ms, work_elapsed_ms);
        let warn_ms = u64::from(self.config.pre_rest_warn_minutes) * 60_000;
        EngineSnapshot {
            phase: self.phase,
            work_elapsed_ms,
            work_remaining_ms,
            rest_remaining_ms: self.compute_rest_remaining_ms(now_ms),
            pre_rest_warning: self.phase == EnginePhase::Working
                && !self.session_paused
                && work_remaining_ms > 0
                && work_remaining_ms <= warn_ms,
            work_bonus_ms: self.work_bonus_ms,
            session_paused: self.session_paused,
        }
    }

    fn enter_rest(&mut self, now_ms: u64) {
        self.phase = EnginePhase::Resting;
        self.session_paused = false;
        self.rest_ends_at = now_ms + u64::from(self.config.rest_minutes) * 60_000;
    }

    fn maybe_trigger_rest(&mut self, now_ms: u64) {
        if self.phase != EnginePhase::Working || self.session_paused {
            return;
        }
        if self.compute_work_elapsed_ms(now_ms) >= self.effective_work_limit_ms() {
            self.enter_rest(now_ms);
        }
    }

    fn reset_work_segment(&mut self, now_ms: u64) {
        self.phase = EnginePhase::Working;
        self.session_paused = false;
        self.cumulative_banked_ms = 0;
        self.paused_accumulated_ms = 0;
        self.pause_started_at = 0;
        self.work_bonus_ms = 0;
        self.work_segment_started_at = now_ms;
        self.rest_ends_at = 0;
    }

    fn compute_work_elapsed_ms(&self, now_ms: u64) -> u64 {
        if self.phase != EnginePhase::Working {
            return 0;
        }
        if self.config.trigger_mode == TriggerMode::Cumulative {
            let active = if self.session_paused {
                0
            } else {
                now_ms.saturating_sub(self.work_segment_started_at)
            };
            return self.cumulative_banked_ms + active;
        }
        now_ms.saturating_sub(self.work_segment_started_at)
    }

    fn compute_work_remaining_ms(&self, _now_ms: u64, work_elapsed_ms: u64) -> u64 {
        if self.phase != EnginePhase::Working {
            return 0;
        }
        self.effective_work_limit_ms().saturating_sub(work_elapsed_ms)
    }

    fn compute_rest_remaining_ms(&self, now_ms: u64) -> u64 {
        if self.phase == EnginePhase::Resting {
            self.rest_ends_at.saturating_sub(now_ms)
        } else {
            0
        }
    }

    fn effective_work_limit_ms(&self) -> u64 {
        u64::from(self.config.work_minutes) * 60_000 + self.work_bonus_ms
    }
}

pub fn rest_home_label(rest_enabled: bool, snapshot: &EngineSnapshot) -> String {
    if !rest_enabled {
        return "休息提醒已关闭".to_string();
    }
    match snapshot.phase {
        EnginePhase::Resting => format!("休息中 · 还剩 {}", format_duration_zh(snapshot.rest_remaining_ms)),
        EnginePhase::AwaitContinue => "休息结束，等待继续工作".to_string(),
        EnginePhase::Working if snapshot.session_paused => "计时已暂停".to_string(),
        EnginePhase::Working => format!("距下次休息 {}", format_duration_zh(snapshot.work_remaining_ms)),
    }
}

pub fn format_duration_zh(ms: u64) -> String {
    let total_sec = ms.div_ceil(1000);
    let minutes = total_sec / 60;
    let seconds = total_sec % 60;
    if minutes >= 60 {
        let hours = minutes / 60;
        let remain_min = minutes % 60;
        return format!("{hours} 小时 {remain_min} 分");
    }
    if minutes > 0 {
        return format!("{minutes} 分 {seconds:02} 秒");
    }
    format!("{seconds} 秒")
}

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

fn normalize_config(config: EngineConfig) -> EngineConfig {
    EngineConfig {
        trigger_mode: config.trigger_mode,
        work_minutes: config.work_minutes.max(1),
        rest_minutes: config.rest_minutes.max(1),
        pre_rest_warn_minutes: config.pre_rest_warn_minutes.max(1),
    }
}

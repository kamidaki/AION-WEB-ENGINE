// launcher/src/discord_webhook/monitor.rs
// Sliding window monitor and deduplication controller for system resources and queue limits

use super::events::DiscordEvent;
use std::collections::HashMap;
use std::time::{Duration, Instant};

pub struct ResourceMonitor {
    // CPU tracking
    cpu_high_since: Option<Instant>,
    cpu_alert_sent: bool,

    // RAM tracking
    ram_high_since: Option<Instant>,
    ram_alert_sent: bool,

    // Queue / Server Full tracking
    server_full_alert_sent: bool,

    // Security violation tracking
    security_alerts: HashMap<String, Instant>,

    // Thresholds
    high_threshold: f32, // 90.0%
    norm_threshold: f32, // 80.0%
    sustained_duration: Duration, // 2 minutes (120s)
}

impl Default for ResourceMonitor {
    fn default() -> Self {
        Self {
            cpu_high_since: None,
            cpu_alert_sent: false,
            ram_high_since: None,
            ram_alert_sent: false,
            server_full_alert_sent: false,
            security_alerts: HashMap::new(),
            high_threshold: 90.0,
            norm_threshold: 80.0,
            sustained_duration: Duration::from_secs(120),
        }
    }
}

impl ResourceMonitor {
    pub fn new() -> Self {
        Self::default()
    }

    /// Evaluates current CPU percentage. If >= 90% for > 2 min, returns Some(ResourceAlert).
    /// If recovered (< 80%) after alert, returns Some(ResourceRecovered).
    pub fn check_cpu(&mut self, cpu_percent: f32, process_name: &str, timestamp: &str) -> Option<DiscordEvent> {
        let now = Instant::now();

        if cpu_percent >= self.high_threshold {
            if self.cpu_high_since.is_none() {
                self.cpu_high_since = Some(now);
            } else if let Some(started) = self.cpu_high_since {
                let duration = now.duration_since(started);
                if duration >= self.sustained_duration && !self.cpu_alert_sent {
                    self.cpu_alert_sent = true;
                    return Some(DiscordEvent::ResourceAlert {
                        resource: "CPU".to_string(),
                        percent: cpu_percent,
                        duration_secs: duration.as_secs(),
                        process_name: process_name.to_string(),
                        timestamp: timestamp.to_string(),
                    });
                }
            }
        } else {
            // CPU is below 90%
            if cpu_percent <= self.norm_threshold {
                self.cpu_high_since = None;
                if self.cpu_alert_sent {
                    self.cpu_alert_sent = false;
                    return Some(DiscordEvent::ResourceRecovered {
                        resource: "CPU".to_string(),
                        percent: cpu_percent,
                        timestamp: timestamp.to_string(),
                    });
                }
            }
        }

        None
    }

    /// Evaluates current RAM percentage. If >= 90% for > 2 min, returns Some(ResourceAlert).
    /// If recovered (< 80%) after alert, returns Some(ResourceRecovered).
    pub fn check_ram(&mut self, ram_percent: f32, process_name: &str, timestamp: &str) -> Option<DiscordEvent> {
        let now = Instant::now();

        if ram_percent >= self.high_threshold {
            if self.ram_high_since.is_none() {
                self.ram_high_since = Some(now);
            } else if let Some(started) = self.ram_high_since {
                let duration = now.duration_since(started);
                if duration >= self.sustained_duration && !self.ram_alert_sent {
                    self.ram_alert_sent = true;
                    return Some(DiscordEvent::ResourceAlert {
                        resource: "Memoria RAM".to_string(),
                        percent: ram_percent,
                        duration_secs: duration.as_secs(),
                        process_name: process_name.to_string(),
                        timestamp: timestamp.to_string(),
                    });
                }
            }
        } else {
            // RAM is below 90%
            if ram_percent <= self.norm_threshold {
                self.ram_high_since = None;
                if self.ram_alert_sent {
                    self.ram_alert_sent = false;
                    return Some(DiscordEvent::ResourceRecovered {
                        resource: "Memoria RAM".to_string(),
                        percent: ram_percent,
                        timestamp: timestamp.to_string(),
                    });
                }
            }
        }

        None
    }

    /// Evaluates queue / player limit status.
    /// Emits ServerFull event only once when transition happens.
    pub fn check_server_capacity(
        &mut self,
        current_players: usize,
        max_capacity: usize,
        waiting_players: usize,
        timestamp: &str,
    ) -> Option<DiscordEvent> {
        let is_full = max_capacity > 0 && current_players >= max_capacity;

        if is_full {
            if !self.server_full_alert_sent {
                self.server_full_alert_sent = true;
                return Some(DiscordEvent::ServerFull {
                    current_players,
                    max_capacity,
                    waiting_players,
                    timestamp: timestamp.to_string(),
                });
            }
        } else {
            // Server has capacity available again
            self.server_full_alert_sent = false;
        }

        None
    }

    /// Evaluates a security violation or IP block. Deduplicates per IP with a 60-second cooldown window.
    pub fn check_security_violation(
        &mut self,
        incident_type: &str,
        ip: &str,
        reason: &str,
        action: &str,
        timestamp: &str,
    ) -> Option<DiscordEvent> {
        let now = Instant::now();
        if let Some(last) = self.security_alerts.get(ip) {
            if now.duration_since(*last) < Duration::from_secs(60) {
                return None;
            }
        }
        self.security_alerts.insert(ip.to_string(), now);

        Some(DiscordEvent::SecurityViolation {
            incident_type: incident_type.to_string(),
            ip: ip.to_string(),
            reason: reason.to_string(),
            attempts: 1,
            action: action.to_string(),
            status: "BLOQUEADO / MITIGADO".to_string(),
            timestamp: timestamp.to_string(),
        })
    }
}

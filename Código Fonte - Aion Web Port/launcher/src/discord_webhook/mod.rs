// launcher/src/discord_webhook/mod.rs
// Master Discord Webhook Service for AION WEB ENGINE

pub mod client;
pub mod config;
pub mod embeds;
pub mod events;
pub mod monitor;

use client::WebhookClient;
pub use config::WebhookConfig;
use embeds::EmbedBuilder;
pub use events::DiscordEvent;
pub use monitor::ResourceMonitor;

use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

#[derive(Clone)]
pub struct DiscordWebhookService {
    sender: Option<Sender<DiscordEvent>>,
    config: WebhookConfig,
    monitor: Arc<Mutex<ResourceMonitor>>,
}

impl DiscordWebhookService {
    pub fn from_env(root_dir: &std::path::Path) -> Self {
        let config = WebhookConfig::from_env_file(&root_dir.join(".env"));
        Self::new(config)
    }

    pub fn new(config: WebhookConfig) -> Self {
        let monitor = Arc::new(Mutex::new(ResourceMonitor::new()));

        if !config.enabled || config.webhook_url.is_none() {
            return Self {
                sender: None,
                config,
                monitor,
            };
        }

        let (tx, rx): (Sender<DiscordEvent>, Receiver<DiscordEvent>) = channel();
        let client = WebhookClient::new(
            Duration::from_millis(config.timeout_ms),
            config.max_retries,
        );
        let webhook_url = config.webhook_url.clone().unwrap_or_default();

        // Spawn detached background worker thread
        thread::Builder::new()
            .name("aion-discord-webhook".to_string())
            .spawn(move || {
                while let Ok(event) = rx.recv() {
                    let payload = EmbedBuilder::build_payload(&event);
                    if let Err(err) = client.send_payload(&webhook_url, &payload) {
                        eprintln!("[DiscordWebhook] Falha ao enviar evento {}: {}", event.event_type_name(), err);
                    }
                }
            })
            .ok();

        Self {
            sender: Some(tx),
            config,
            monitor,
        }
    }

    pub fn is_enabled(&self) -> bool {
        self.config.enabled && self.sender.is_some()
    }

    pub fn masked_url(&self) -> String {
        self.config.masked_url()
    }

    /// Dispatches an event asynchronously without blocking the UI or game engine
    pub fn dispatch(&self, event: DiscordEvent) {
        if let Some(ref tx) = self.sender {
            let _ = tx.send(event);
        }
    }

    /// Synchronously dispatches an event with a hard timeout. Essential for Graceful Shutdown sequence.
    pub fn dispatch_sync(&self, event: &DiscordEvent, timeout: Duration) -> Result<(), String> {
        if !self.config.enabled {
            return Ok(());
        }
        let url = match &self.config.webhook_url {
            Some(u) => u,
            None => return Ok(()),
        };

        let client = WebhookClient::new(timeout, 1);
        let payload = EmbedBuilder::build_payload(event);
        client.send_payload(url, &payload)
    }

    /// Resource monitor checks: evaluates CPU and RAM usage and dispatches alerts when >90% for >2 min
    pub fn check_system_telemetry(
        &self,
        cpu_percent: f32,
        ram_percent: f32,
        process_name: &str,
        timestamp: &str,
    ) {
        if !self.is_enabled() {
            return;
        }

        if let Ok(mut mon) = self.monitor.lock() {
            if let Some(cpu_event) = mon.check_cpu(cpu_percent, process_name, timestamp) {
                self.dispatch(cpu_event);
            }
            if let Some(ram_event) = mon.check_ram(ram_percent, process_name, timestamp) {
                self.dispatch(ram_event);
            }
        }
    }

    /// Queue capacity check: dispatches ServerFull alert on transition to 100% capacity
    pub fn check_server_capacity(
        &self,
        current_players: usize,
        max_capacity: usize,
        waiting_players: usize,
        timestamp: &str,
    ) {
        if !self.is_enabled() {
            return;
        }

        if let Ok(mut mon) = self.monitor.lock() {
            if let Some(ev) = mon.check_server_capacity(current_players, max_capacity, waiting_players, timestamp) {
                self.dispatch(ev);
            }
        }
    }

    /// Evaluates a security violation or blocked IP and dispatches alert if not deduplicated
    pub fn check_security_violation(
        &self,
        incident_type: &str,
        ip: &str,
        reason: &str,
        action: &str,
        timestamp: &str,
    ) {
        if !self.is_enabled() {
            return;
        }

        if let Ok(mut mon) = self.monitor.lock() {
            if let Some(ev) = mon.check_security_violation(incident_type, ip, reason, action, timestamp) {
                self.dispatch(ev);
            }
        }
    }
}

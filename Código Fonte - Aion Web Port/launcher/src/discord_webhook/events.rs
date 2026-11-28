// launcher/src/discord_webhook/events.rs
// Strongly typed event representation for AION WEB ENGINE Discord Webhook Notifications

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum DiscordEvent {
    EngineStarted {
        app_name: String,
        event_name: String,
        timestamp: String,
        version: String,
        client_version: String,
        status: String,
    },
    EngineRestarted {
        app_name: String,
        event_name: String,
        timestamp: String,
        version: String,
        client_version: String,
        status: String,
    },
    ServerFull {
        current_players: usize,
        max_capacity: usize,
        waiting_players: usize,
        timestamp: String,
    },
    ResourceAlert {
        resource: String,
        percent: f32,
        duration_secs: u64,
        process_name: String,
        timestamp: String,
    },
    ResourceRecovered {
        resource: String,
        percent: f32,
        timestamp: String,
    },
    SecurityViolation {
        incident_type: String,
        ip: String,
        reason: String,
        attempts: usize,
        action: String,
        status: String,
        timestamp: String,
    },
    UpdateCompleted {
        old_version: String,
        new_version: String,
        result: String,
        timestamp: String,
    },
    EngineStopped {
        reason: String,
        disconnected_players: usize,
        graceful: bool,
        timestamp: String,
    },
}

impl DiscordEvent {
    pub fn event_type_name(&self) -> &'static str {
        match self {
            Self::EngineStarted { .. } => "ENGINE_STARTED",
            Self::EngineRestarted { .. } => "ENGINE_RESTARTED",
            Self::ServerFull { .. } => "SERVER_FULL",
            Self::ResourceAlert { .. } => "RESOURCE_ALERT",
            Self::ResourceRecovered { .. } => "RESOURCE_RECOVERED",
            Self::SecurityViolation { .. } => "SECURITY_VIOLATION",
            Self::UpdateCompleted { .. } => "UPDATE_COMPLETED",
            Self::EngineStopped { .. } => "ENGINE_STOPPED",
        }
    }
}

// launcher/src/discord_webhook/config.rs
// Configuration loader and validator for Discord Webhook integration

use std::path::Path;

#[derive(Debug, Clone, Default)]
pub struct WebhookConfig {
    pub webhook_url: Option<String>,
    pub enabled: bool,
    pub timeout_ms: u64,
    pub max_retries: usize,
}

impl WebhookConfig {
    pub fn from_env(env_vars: &std::collections::HashMap<String, String>) -> Self {
        let raw_url = env_vars
            .get("DISCORD_WEBHOOK_URL")
            .map(|s| s.trim().to_string())
            .unwrap_or_default();

        let is_valid = Self::validate_url(&raw_url);
        let enabled = is_valid && !raw_url.is_empty();

        Self {
            webhook_url: if enabled { Some(raw_url) } else { None },
            enabled,
            timeout_ms: 4500,
            max_retries: 2,
        }
    }

    pub fn from_env_file(path: &Path) -> Self {
        if !path.exists() {
            return Self::default();
        }

        let content = std::fs::read_to_string(path).unwrap_or_default();
        let mut map = std::collections::HashMap::new();
        for line in content.lines() {
            let trimmed = line.trim();
            if trimmed.is_empty() || trimmed.starts_with('#') {
                continue;
            }
            if let Some((k, v)) = trimmed.split_once('=') {
                map.insert(k.trim().to_string(), v.trim().to_string());
            }
        }
        Self::from_env(&map)
    }

    pub fn validate_url(url: &str) -> bool {
        if url.is_empty() {
            return false;
        }
        // Must be an authentic HTTPS Discord Webhook endpoint
        if !url.starts_with("https://discord.com/api/webhooks/")
            && !url.starts_with("https://discordapp.com/api/webhooks/")
            && !url.starts_with("https://canary.discord.com/api/webhooks/")
        {
            return false;
        }

        let remainder = &url[33..];
        let parts: Vec<&str> = remainder.split('/').collect();
        // Needs at least webhook ID and webhook token
        parts.len() >= 2 && !parts[0].is_empty() && !parts[1].is_empty()
    }

    /// Returns a strictly masked string for display or logging without exposing secrets
    pub fn masked_url(&self) -> String {
        match &self.webhook_url {
            Some(url) if !url.is_empty() => {
                if let Some(pos) = url.rfind('/') {
                    let prefix = &url[..pos];
                    format!("{}/********************", prefix)
                } else {
                    "https://discord.com/api/webhooks/******".to_string()
                }
            }
            _ => "Nao configurado".to_string(),
        }
    }
}

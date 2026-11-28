// launcher/src/discord_webhook/client.rs
// Resilient Discord Webhook HTTP client with rate-limiting backoff and retry logic

use reqwest::blocking::Client;
use serde_json::Value;
use std::time::Duration;

#[derive(Debug, Clone)]
pub struct WebhookClient {
    client: Client,
    #[allow(dead_code)]
    timeout: Duration,
    max_retries: usize,
}

impl WebhookClient {
    pub fn new(timeout: Duration, max_retries: usize) -> Self {
        let client = Client::builder()
            .timeout(timeout)
            .connect_timeout(Duration::from_millis(2500))
            .build()
            .unwrap_or_else(|_| Client::new());

        Self {
            client,
            timeout,
            max_retries,
        }
    }

    pub fn send_payload(&self, url: &str, payload: &Value) -> Result<(), String> {
        let mut retries = 0;

        while retries <= self.max_retries {
            let res = self
                .client
                .post(url)
                .header("Content-Type", "application/json")
                .header("User-Agent", "AionWebEngine-Launcher/1.0.3")
                .json(payload)
                .send();

            match res {
                Ok(response) => {
                    let status = response.status();
                    if status.is_success() || status.as_u16() == 204 {
                        return Ok(());
                    }

                    if status.as_u16() == 429 {
                        // Rate limited by Discord API
                        let mut wait_secs = 2.0;
                        if let Some(retry_after_hdr) = response.headers().get("Retry-After") {
                            if let Ok(retry_str) = retry_after_hdr.to_str() {
                                if let Ok(val) = retry_str.parse::<f64>() {
                                    wait_secs = val.min(5.0);
                                }
                            }
                        }
                        std::thread::sleep(Duration::from_secs_f64(wait_secs));
                        retries += 1;
                        continue;
                    }

                    if status.is_server_error() {
                        // Discord transient server error (5xx)
                        retries += 1;
                        std::thread::sleep(Duration::from_millis(1000 * retries as u64));
                        continue;
                    }

                    let err_text = response.text().unwrap_or_default();
                    return Err(format!("Discord HTTP {}: {}", status, err_text));
                }
                Err(err) => {
                    retries += 1;
                    if retries > self.max_retries {
                        return Err(format!("Falha na conexao com o Discord Webhook: {}", err));
                    }
                    std::thread::sleep(Duration::from_millis(800 * retries as u64));
                }
            }
        }

        Err("Tentativas esgotadas ao enviar notificacao para o Discord Webhook.".to_string())
    }
}

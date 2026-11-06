// launcher/src/discord_webhook/embeds.rs
// Generates professional Obsidian-themed Discord Embeds for AION WEB ENGINE notifications

use super::events::DiscordEvent;
use serde_json::{json, Value};

pub struct EmbedBuilder;

impl EmbedBuilder {
    pub fn build_payload(event: &DiscordEvent) -> Value {
        let (title, description, color, fields) = match event {
            DiscordEvent::EngineStarted {
                app_name,
                event_name,
                timestamp,
                version,
                client_version,
                status,
            } => {
                let title = format!("[STATUS] {} - {}", app_name, event_name);
                let desc = "O motor de jogo nativo do Aion foi inicializado com sucesso e conectado ao barramento de streaming Web Port.".to_string();
                let color = 0x00FFCC; // Neon Cyan
                let fields = vec![
                    json!({"name": "Versao Web Engine", "value": version, "inline": true}),
                    json!({"name": "Cliente Detectado", "value": client_version, "inline": true}),
                    json!({"name": "Estado do Motor", "value": status, "inline": true}),
                    json!({"name": "Data e Horario", "value": timestamp, "inline": false}),
                ];
                (title, desc, color, fields)
            }
            DiscordEvent::EngineRestarted {
                app_name,
                event_name,
                timestamp,
                version,
                client_version,
                status,
            } => {
                let title = format!("[RESTART] {} - {}", app_name, event_name);
                let desc = "Reinicializacao solicitada do motor de jogo. A sessao anterior foi finalizada e novos buffers graficos foram recriados.".to_string();
                let color = 0x00FFCC; // Neon Cyan
                let fields = vec![
                    json!({"name": "Versao Web Engine", "value": version, "inline": true}),
                    json!({"name": "Cliente Detectado", "value": client_version, "inline": true}),
                    json!({"name": "Estado", "value": status, "inline": true}),
                    json!({"name": "Data e Horario", "value": timestamp, "inline": false}),
                ];
                (title, desc, color, fields)
            }
            DiscordEvent::ServerFull {
                current_players,
                max_capacity,
                waiting_players,
                timestamp,
            } => {
                let title = "[CAPACIDADE] Servidor Cheio - Limite Atingido".to_string();
                let desc = "O limite maximo de sessoes simultaneas foi alcancado no Web Port. Novos acessos estao sendo enfileirados.".to_string();
                let color = 0xFFB300; // Amber Warning
                let fields = vec![
                    json!({"name": "Jogadores Online", "value": format!("{}/{}", current_players, max_capacity), "inline": true}),
                    json!({"name": "Capacidade Maxima", "value": format!("{} sessoes", max_capacity), "inline": true}),
                    json!({"name": "Fila de Espera", "value": format!("{} na fila", waiting_players), "inline": true}),
                    json!({"name": "Data e Horario", "value": timestamp, "inline": false}),
                ];
                (title, desc, color, fields)
            }
            DiscordEvent::ResourceAlert {
                resource,
                percent,
                duration_secs,
                process_name,
                timestamp,
            } => {
                let title = format!("[ALERTA DE RECURSOS] Consumo Critico de {}", resource);
                let desc = format!(
                    "O recurso {} ultrapassou 90% continuamente por mais de {} minutos, exigindo atencao da administracao.",
                    resource, duration_secs / 60
                );
                let color = 0xFF3366; // Crimson Neon
                let fields = vec![
                    json!({"name": "Recurso Afetado", "value": resource, "inline": true}),
                    json!({"name": "Utilizacao Atual", "value": format!("{:.1}%", percent), "inline": true}),
                    json!({"name": "Duracao Contínua", "value": format!("{} segundos (>2 min)", duration_secs), "inline": true}),
                    json!({"name": "Processo Monitorado", "value": process_name, "inline": true}),
                    json!({"name": "Data e Horario", "value": timestamp, "inline": false}),
                ];
                (title, desc, color, fields)
            }
            DiscordEvent::ResourceRecovered {
                resource,
                percent,
                timestamp,
            } => {
                let title = format!("[RECUPERACAO] Consumo Normalizado: {}", resource);
                let desc = format!("O uso de {} retornou a níveis estaveis de operacao.", resource);
                let color = 0x00FFCC; // Neon Cyan
                let fields = vec![
                    json!({"name": "Recurso", "value": resource, "inline": true}),
                    json!({"name": "Percentual Atual", "value": format!("{:.1}%", percent), "inline": true}),
                    json!({"name": "Status", "value": "Normalizado (<80%)", "inline": true}),
                    json!({"name": "Data e Horario", "value": timestamp, "inline": false}),
                ];
                (title, desc, color, fields)
            }
            DiscordEvent::SecurityViolation {
                incident_type,
                ip,
                reason,
                attempts,
                action,
                status,
                timestamp,
            } => {
                let title = format!("[SEGURANCA] Incidente Detectado: {}", incident_type);
                let desc = "O motor de defesa e controle de acesso identificou e mitigou uma atividade hostil.".to_string();
                let color = 0xFF3366; // Crimson Neon
                let fields = vec![
                    json!({"name": "Tipo de Ocorrencia", "value": incident_type, "inline": true}),
                    json!({"name": "Endereco IP", "value": ip, "inline": true}),
                    json!({"name": "Tentativas Registradas", "value": format!("{}", attempts), "inline": true}),
                    json!({"name": "Acao Aplicada", "value": action, "inline": true}),
                    json!({"name": "Resultado", "value": status, "inline": true}),
                    json!({"name": "Motivo da Deteccao", "value": reason, "inline": false}),
                    json!({"name": "Data e Horario", "value": timestamp, "inline": false}),
                ];
                (title, desc, color, fields)
            }
            DiscordEvent::UpdateCompleted {
                old_version,
                new_version,
                result,
                timestamp,
            } => {
                let title = "[ATUALIZACAO] Nova Versao Instalada com Sucesso".to_string();
                let desc = "O processo de atualizacao automatica via GitHub Releases foi concluido com integridade verificada.".to_string();
                let color = 0x00FFCC; // Neon Cyan
                let fields = vec![
                    json!({"name": "Versao Anterior", "value": old_version, "inline": true}),
                    json!({"name": "Nova Versao Ativa", "value": new_version, "inline": true}),
                    json!({"name": "Resultado", "value": result, "inline": true}),
                    json!({"name": "Data e Horario", "value": timestamp, "inline": false}),
                ];
                (title, desc, color, fields)
            }
            DiscordEvent::EngineStopped {
                reason,
                disconnected_players,
                graceful,
                timestamp,
            } => {
                let title = "[ENCERRAMENTO] Motor de Jogo Desconectado".to_string();
                let desc = "O encerramento sequencial do motor web foi finalizado.".to_string();
                let color = 0x64748B; // Obsidian Slate
                let fields = vec![
                    json!({"name": "Motivo", "value": reason, "inline": true}),
                    json!({"name": "Jogadores Desconectados", "value": format!("{}", disconnected_players), "inline": true}),
                    json!({"name": "Tipo de Shutdown", "value": if *graceful { "Gracioso (Controlado)" } else { "Forcado (Timeout)" }, "inline": true}),
                    json!({"name": "Data e Horario", "value": timestamp, "inline": false}),
                ];
                (title, desc, color, fields)
            }
        };

        json!({
            "username": "AION WEB ENGINE",
            "avatar_url": "https://kamidaki.github.io/AION-WEB-ENGINE/assets/icon.png",
            "embeds": [
                {
                    "title": title,
                    "description": description,
                    "color": color,
                    "fields": fields,
                    "footer": {
                        "text": "Aion Web Engine • Lost Academy Group • Autonomous Production Runtime"
                    }
                }
            ]
        })
    }
}

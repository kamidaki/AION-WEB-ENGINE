# Webhooks Discord, Telemetria e Shutdown Gracioso — AION WEB ENGINE

Versão em inglês: [English version](./webhooks-discord.en.md)

---

## 1. Pipeline de Telemetria Assíncrona

O Launcher Desktop (`launcher/src/main.rs`) gerencia fila de despacho assíncrono com deduplicação de incidentes e respeito automático a cabeçalhos HTTP `429 Retry-After`, exigindo `DISCORD_WEBHOOK_URL` configurada exclusivamente em `.env` local (nunca versionada no Git) com prefixo HTTPS válido da API Discord.

## 2. Eventos Oficiais Disparados

| Evento | Gatilho Técnico | Conteúdo Entregue |
| :--- | :--- | :--- |
| **`ENGINE_STARTED`** | Gateway ativo respondendo `/api/health` | Nome `AION WEB ENGINE`, versão `1.2.9`, cliente detectado, horário local |
| **`ENGINE_RESTARTED`** | Hot-restart ou reinício a frio no painel | Perfil ativo, status `REINICIANDO`, versão atual |
| **`SERVER_FULL`** | Lotação máxima atingida (`MAX_PLAYERS`) com fila FIFO | Jogadores online, tamanho da fila de espera (deduplicado) |
| **`RESOURCE_ALERT` / `RECOVERED`** | Carga contínua >90% por >120s / retorno <80% | Recurso (`CPU`/`RAM`), utilização medida e processo monitorado |
| **`SECURITY_VIOLATION`** | Bloqueio GeoIP, excesso de sessões/dispositivo ou flood | Classificação do incidente, IP bloqueado e ação (`DROP`/`BLOCK`) |
| **`ENGINE_STOPPED`** | Sequência graciosa de 5 etapas concluída | Sessões desconectadas com persistência via `dispatch_sync` |

---

## 3. Sequência de Encerramento Seguro em 5 Etapas

1. Bloqueio imediato de novas admissões na fila e novas conexões WebSocket/HTTP.
2. Envio de encerramento seguro aos túneis e desconexão persistida de sessões ativas.
3. Drenagem limpa de canais `/ws/aion` e liberação de leases em `SessionManager`.
4. Envio síncrono do resumo final para o Discord (`dispatch_sync` com timeout de segurança).
5. Encerramento ordenado do servidor Node.js (`node.exe`) e saída do executável Desktop.

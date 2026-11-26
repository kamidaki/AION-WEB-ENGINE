# AION WEB ENGINE — Documentação do Sistema de Webhooks Discord

Este documento descreve a arquitetura, configuração, catálogo de eventos, segurança e procedimentos operacionais do serviço de notificações via Webhook Discord integrado ao Launcher Desktop (`launcher/src/discord_webhook.rs`).

> [!NOTE]
> As citações abaixo a processos legados `Aion.bin` / `LostAcademy.bin` referem-se exclusivamente ao monitoramento opcional do modo `?mode=legacy` (`OBSOLETO`). Na arquitetura padrão em navegador (`WASM_CRYENGINE` / WebGPU + `/ws/aion`), os alertas acompanham o servidor Node.js, fila de espera, WAF GeoIP e eventos operacionais configurados em [architecture.md](./architecture.md).

---

## 1. Visão Geral da Arquitetura

O subsistema de webhooks do AION WEB ENGINE é construído com arquitetura resiliente, de modo a garantir que notificações críticas sejam transmitidas sem jamais bloquear o loop de renderização da interface gráfica do Launcher ou o servidor HTTP/WebSocket.

### Componentes Principais

1. **Cliente HTTP Dedicado (`WebhookClient`)**:
   - Implementado em Rust com base no `reqwest` (TLS nativo via `rustls-tls` ou `native-tls`).
   - Política de repetições automáticas (retries) com backoff exponencial para lidar com limites de taxa (Rate Limits / HTTP 429) e falhas transientes de rede.
   - Timeout rígido configurável (padrão de 4500 ms) para evitar retenção de threads.

2. **Fila Assíncrona Não-Bloqueante (`DiscordWebhookService`)**:
   - Canal multi-produtor e consumidor único (`std::sync::mpsc::channel`) isolado em thread de segundo plano dedicada (`aion-discord-webhook`).
   - Todos os despachos de rotina (início de motor, alertas de sobrecarga, bloqueios de segurança) são enfileirados em menos de 1 microsegundo, garantindo 0% de impacto na latência de entrada e saída.

3. **Mecanismo de Despacho Síncrono (`dispatch_sync`)**:
   - Canal de prioridade utilizado com exclusividade durante a sequência de encerramento seguro (`Graceful Shutdown`).
   - Permite que o encerramento do processo aguarde confirmação de entrega do relatório final de telemetria por até 3 segundos antes da liberação de portas e término dos binários nativos.

4. **Monitor de Telemetria de Recursos (`ResourceMonitor`)**:
   - Rastreamento de estado interno com temporizador de histerese.
   - Dispara alerta de sobrecarga exclusivamente quando o uso de CPU ou memória RAM do motor ultrapassar 90% ininterruptamente por mais de 120 segundos.
   - Deduplica avisos contínuos e emite evento de recuperação (`RESOURCE_RECOVERED`) quando o consumo retorna aos parâmetros normais.

---

## 2. Variáveis de Configuração (.env)

A integração é integralmente configurável via arquivo `.env` localizado na raiz da aplicação. O arquivo `.env` contém credenciais e jamais deve ser versionado no repositório Git.

| Variável | Tipo | Padrão | Descrição |
| :--- | :--- | :--- | :--- |
| `DISCORD_WEBHOOK_URL` | String (URL) | `""` | URL oficial do webhook gerada nas configurações de integração do canal Discord. |
| `DISCORD_WEBHOOK_ENABLED` | Booleano | `true` | Habilita ou suspende o despacho global de mensagens via webhook. |
| `DISCORD_WEBHOOK_TIMEOUT_MS` | Inteiro | `4500` | Tempo limite em milissegundos para respostas da API do Discord. |
| `DISCORD_WEBHOOK_MAX_RETRIES` | Inteiro | `2` | Número máximo de tentativas de reenvio em caso de erro 5xx ou 429. |

### Exemplo de Configuração no `.env`

```env
# Integracao Discord Webhook (AION WEB ENGINE)
DISCORD_WEBHOOK_URL=https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_
DISCORD_WEBHOOK_ENABLED=true
DISCORD_WEBHOOK_TIMEOUT_MS=4500
DISCORD_WEBHOOK_MAX_RETRIES=2
```

---

## 3. Segurança e Política de Mascaramento

Para prevenir vazamento acidental de tokens e credenciais em capturas de tela, transmissões ou logs técnicos:

1. **Mascaramento Automático na Interface Gráfica**:
   - Qualquer exibição da URL de webhook no Launcher ou Painel Administrativo omite o token secreto.
   - Formato padronizado: `https://discord.com/api/webhooks/<ID>/********************`.
2. **Proteção no Git**:
   - O arquivo `.env` é listado no `.gitignore` de forma estrita.
   - O repositório disponibiliza exclusivamente o `.env.example` sanitizado.
3. **Validação de Endpoint**:
   - Endpoints são validados rigorosamente. São aceitos apenas domínios oficiais (`discord.com`, `discordapp.com`, `canary.discord.com`) sob protocolo HTTPS.

---

## 4. Catálogo de Eventos e Formato dos Embeds

Todas as mensagens enviadas ao Discord utilizam embeds formatados com a identidade visual Dark Obsidian e paleta neon correspondente ao tipo de evento.

### 4.1. Inicialização do Motor (`ENGINE_STARTED`)
- **Cor**: Ciano Neon (`0x00E5FF`)
- **Gatilho**: Transição de inicialização sequencial para o estado ONLINE.
- **Campos**:
  - `Aplicação`: AION WEB ENGINE
  - `Versão`: 1.2.4
  - `Cliente Aion Detectado`: Classic 5.0 (BYOC)
  - `Status`: ONLINE
  - `Horário`: Horário do host

### 4.2. Reinício do Motor (`ENGINE_RESTARTED`)
- **Cor**: Laranja Alerta (`0xF59E0B`)
- **Gatilho**: Execução de reinicialização quente (hot-restart) ou reinício a frio via painel.
- **Campos**:
  - `Aplicação`: AION WEB ENGINE
  - `Versão`: 1.2.4
  - `Cliente Ativo`: Classic ou Aion 4.8
  - `Status`: REINICIANDO

### 4.3. Servidor Lotado (`SERVER_FULL`)
- **Cor**: Âmbar Intenso (`0xF59E0B`)
- **Gatilho**: Capacidade de jogadores atinge 100% de `MAX_PLAYERS` e ativação da fila de espera. O monitor deduplica o alerta para evitar flood enquanto a lotação persistir.
- **Campos**:
  - `Jogadores Online`: Total conectado / Limite máximo
  - `Fila de Espera`: Quantidade de contas retidas
  - `Ação`: Fila automatizada com reserva de aluguel ativa

### 4.4. Alerta de Sobrecarga de Recursos (`RESOURCE_ALERT`)
- **Cor**: Vermelho Crítico (`0xEF4444`)
- **Gatilho**: Consumo contínuo de CPU ou RAM acima de 90% por tempo superior a 120 segundos.
- **Campos**:
  - `Recurso`: CPU ou Memória RAM
  - `Utilização Atual`: Porcentagem registrada
  - `Duração da Sobrecarga`: Segundos contínuos em alerta (>120s)
  - `Processo Alvo`: Binário monitorado (`Aion.bin` ou `LostAcademy.bin`)

### 4.5. Normalização de Recursos (`RESOURCE_RECOVERED`)
- **Cor**: Verde Sucesso (`0x22C55E`)
- **Gatilho**: Consumo de CPU/RAM retorna abaixo de 80% após um estado de `RESOURCE_ALERT`.
- **Campos**:
  - `Recurso`: CPU ou Memória RAM
  - `Utilização Estabilizada`: Porcentagem normalizada

### 4.6. Violação de Segurança e Bloqueio de Borda (`SECURITY_VIOLATION`)
- **Cor**: Vermelho Escuro (`0xDC2626`)
- **Gatilho**: Bloqueio de IP por violação de GeoIP (fora do Brasil/LAN), limite de conexões por dispositivo excedido ou suspeita de flood/ataque.
- **Campos**:
  - `Tipo de Incidente`: GEOIP_REJECTED, MAX_SESSIONS_PER_DEVICE, RATE_LIMIT_EXCEEDED
  - `Endereço IP`: IP do cliente bloqueado
  - `Motivo`: Descrição da regra violada
  - `Ação Aplicada`: DROP / REJECT / BLOCK

### 4.7. Encerramento Seguro com Estatísticas (`ENGINE_STOPPED`)
- **Cor**: Cinza Ardósia / Neutro (`0x64748B`)
- **Gatilho**: Conclusão da sequência de desligamento do Aion Web Engine.
- **Campos**:
  - `Motivo`: Encerramento seguro solicitado pelo operador
  - `Jogadores Desconectados com Sucesso`: Quantidade de sessões salvas e persistidas
  - `Tipo de Desligamento`: Gracioso (Graceful)
  - `Horário`: Horário do host

---

## 5. Sequência Operacional de Encerramento Seguro

Durante o encerramento seguro acionado pelo operador, o sistema executa rigorosamente 5 etapas sequenciais:

1. **Etapa 1 — Bloqueio de Admissões**:
   - Rejeição imediata de novos ingressos na fila e bloqueio de novas conexões HTTP/WebSocket.
2. **Etapa 2 — Desconexão Segura de Jogadores**:
   - Transmissão de pacotes de persistência e logout seguro ao GameServer para cada jogador ativo.
3. **Etapa 3 — Término Limpo do Motor de Jogo**:
   - Encerramento dos processos gráficos nativos (`aion.bin` e `lostacademy.bin`).
4. **Etapa 4 — Transmissão Síncrona do Webhook Discord**:
   - Envio do relatório com resumo final via `dispatch_sync` com timeout de segurança.
5. **Etapa 5 — Finalização do Servidor e Interface**:
   - Desligamento ordenado do processo Node.js e encerramento do executável Rust.

---

## 6. Solução de Problemas (Troubleshooting)

### O webhook não envia mensagens ao iniciar o servidor
- Verifique se a variável `DISCORD_WEBHOOK_URL` está preenchida corretamente no `.env`.
- Confirme que a URL inicia com `https://discord.com/api/webhooks/`.
- Teste a conectividade com o comando:
  ```powershell
  curl.exe -H "Content-Type: application/json" -d "{\"content\":\"Teste de conectividade Aion Web Engine\"}" "<SUA_URL_DO_WEBHOOK>"
  ```
- Verifique se o Launcher exibe `Status da Integração: ATIVO` na aba Configurações.

### Mensagens demoradas ou ausência de alertas de sobrecarga
- O monitor de sobrecarga possui tempo de tolerância intencional de 120 segundos para picos normais de carregamento de mapas.
- Alertas só são emitidos após sustentação comprovada de carga >90%.

### Erro HTTP 429 (Rate Limit) nos logs
- O `WebhookClient` gerencia esperas de rate limit de forma automática com retries. Nenhuma ação manual é requerida.

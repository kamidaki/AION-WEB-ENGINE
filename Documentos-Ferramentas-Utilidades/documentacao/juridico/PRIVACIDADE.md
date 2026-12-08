# Política de Privacidade e Proteção de Dados — AION WEB ENGINE

Versão em inglês: [English version](./PRIVACIDADE.en.md)

> [!IMPORTANT]
> **PRIVACY BY DESIGN & ZERO TELEMETRIA EXTERNA:**  
> O código-fonte distribuído não possui rastreadores externos, coleta comercial ou envio de dados para terceiros, em alinhamento com a **LGPD (Lei 13.709/2018)**, **GDPR (UE 2016/679)** e **CCPA**.

---

## 1. Fluxo Local de Dados

```mermaid
flowchart TB
    subgraph LocalUser["Navegador do Jogador"]
        IDB["IndexedDB / OPFS<br/>Cache Local de Fatias .pak e Catálogos ACLG"]
        Mem["Memória Volátil WebAssembly / WebGPU"]
    end

    subgraph LocalHost["Host Web Port"]
        Met["Telemetria Local de Hardware (127.0.0.1)"]
        Logs["Logs Operacionais Locais (Ignorados pelo .gitignore)"]
    end

    External["Serviços Externos / Trackers"]
    LocalHost -.->|"BLOQUEADO: ZERO TELEMETRIA EXTERNA"| External
```

## 2. Matriz de Processamento

| Dado | Local de Armazenamento | Finalidade | Envio Externo |
| :--- | :--- | :--- | :---: |
| **Fatias `.pak` / Catálogos `ACLG`** | `IndexedDB` / `OPFS` do navegador do jogador | Evitar retráfego e validar integridade local | Nenhum |
| **Métricas de CPU/RAM do Host** | Memória local (`127.0.0.1`) | Monitoramento operacional no Launcher / `/admin` | Nenhum |
| **Webhooks Discord (Opcional)** | Somente se `DISCORD_WEBHOOK_URL` for configurada pelo operador | Notificações de estado do servidor próprio | Apenas destino do operador |

Para limpar localmente o cache do navegador a qualquer momento, basta limpar os dados do site ou executar `indexedDB.deleteDatabase('aion_asset_cache_v1')`.

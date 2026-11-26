# Contrato de Interoperabilidade e Compatibilidade de Emuladores
## Arquitetura de Referência: AION WEB ENGINE

Este documento estabelece o contrato técnico oficial de compatibilidade entre o **AION WEB ENGINE (Browser Port)** e servidores/emuladores de terceiros.

---

> [!IMPORTANT]
> **REGRA DE OURO DA ARQUITETURA:**  
> **O AION WEB ENGINE é a arquitetura de referência.**  
> Qualquer emulador ou servidor de terceiros que deseje interoperar com este motor web deve se adaptar ao protocolo e comportamento aqui definidos. É expressamente vedada a submissão de Pull Requests que modifiquem a arquitetura do Web Port para acomodar particularidades de emuladores proprietários ou modificações não padronizadas.

---

## 1. Fluxo de Vida de Conexão e Sessão Web (CryEngine WASM `/ws/aion`)

Na arquitetura nativa em navegador (`WASM_CRYENGINE` / Fase 5), toda criptografia (`LoginCrypt` Blowfish/XORPass/Checksum/RSA-1024 `'WEBP'` `0x57454250` e `GameCrypt` `SM_KEY`/Rolling-XOR) ocorre localmente dentro de [AionNetAion.cpp](../../engine-wasm/src/AionNetAion.cpp), trafegando via proxy binário transparente `/ws/aion` ([AionWsTcpProxy.js](../../server/AionWsTcpProxy.js)) até o LoginServer (`:2106`) e GameServer (`:7777`):

```mermaid
sequenceDiagram
    autonumber
    actor Player as Jogador (Navegador + CryEngine WASM)
    participant Proxy as Proxy Binário WS->TCP (/ws/aion)
    participant LS as LoginServer (TCP :2106)
    participant GS as GameServer (TCP :7777)

    Player->>Proxy: WebSocket /ws/aion?target=login
    Proxy->>LS: Conexão TCP 2106 (stream LE 16-bit)
    LS-->>Player: SM_INIT (Blowfish+XORPass+RSA Scrambled)
    Player->>LS: CM_AUTH_GG + CM_LOGIN (RSA 'WEBP' 0x57454250)
    LS-->>Player: SM_LOGIN_OK + SM_SERVER_LIST + SM_PLAY_OK
    Player->>Proxy: WebSocket /ws/aion?target=game
    Proxy->>GS: Conexão TCP 7777
    GS-->>Player: SM_KEY (Chave Dinâmica GameCrypt)
    Player->>GS: CM_VERSION_CHECK + CM_L2AUTH_LOGIN_CHECK + CM_ENTER_WORLD
    GS-->>Player: SM_PLAYER_SPAWN + SM_PLAYER_INFO + SM_NPC_INFO + SM_MOVE + SM_MESSAGE
```

*(Nota Histórica `[LEGADO OBSOLETO]`: No modo descontinuado `?mode=legacy`, o host Windows iniciava `Aion.bin -webPort` com `version.dll` e `AionHostEngine.js`. Esse fluxo não é utilizado no cliente WASM/WebGPU padrão.)*

---

## 2. Requisitos Mandatórios para Emuladores Java

Para que um emulador seja compatível com clientes executando sob o AION WEB ENGINE, dois componentes devem ser adaptados:
1. **Rastreamento de Conexão WebPort (`LoginConnection.java` e `AionConnection.java`)**: Identificar se a conexão do cliente foi originada em modo `-webPort`.
2. **Recepção de Pacote de Login (`CM_LOGIN.java`)**: Ler o marcador de cliente web durante o handshake de credenciais.
3. **Tratamento de Desconexão / Logout Individual**: Ao receber encerramento de sessão de um cliente em modo web, fechar o socket lógico sem acionar rotinas destrutivas que assumam fechamento total de janela.

---

## 3. Implementação Real no Emulador (Código Java)

Os exemplos a seguir são baseados no código-fonte real dos emuladores Aion Classic da comunidade:

### 3.1 Rastreamento no LoginServer (`LoginConnection.java`)
**Arquivo:** `login-server/src/com/aionemu/loginserver/network/aion/LoginConnection.java`

```java
package com.aionemu.loginserver.network.aion;

import com.aionemu.commons.network.AConnection;
import java.nio.channels.SocketChannel;

public class LoginConnection extends AConnection {
    // Flag de controle do contrato WebPort
    private boolean webPortClient = false;

    public LoginConnection(SocketChannel sc) {
        super(sc);
    }

    public boolean isWebPortClient() {
        return this.webPortClient;
    }

    public void setWebPortClient(boolean webPortClient) {
        this.webPortClient = webPortClient;
    }

    @Override
    protected void onDisconnect() {
        if (this.webPortClient) {
            // Em conexões web, limpa sessões temporárias sem reter tickets bloqueados
            AccountTimeController.releaseWebReservation(this);
        }
        super.onDisconnect();
    }
}
```

### 3.2 Ativação no Pacote de Login (`CM_LOGIN.java`)
**Arquivo:** `login-server/src/com/aionemu/loginserver/network/aion/clientpackets/CM_LOGIN.java`

```java
package com.aionemu.loginserver.network.aion.clientpackets;

import com.aionemu.loginserver.network.aion.AionAuthResponse;
import com.aionemu.loginserver.network.aion.LoginConnection;
import com.aionemu.loginserver.network.aion.serverpackets.SM_LOGIN_FAIL;

public class CM_LOGIN extends AionClientPacket {
    private String user;
    private String password;
    private boolean isWebClient;

    @Override
    protected void readImpl() {
        this.user = readS();
        this.password = readS();
        // Leitura de campo opcional de telemetria / WebPort
        if (getRemainingBytes() > 0) {
            int flag = readC();
            if (flag == 0x57) { // 'W' para WebPort Mode
                this.isWebClient = true;
            }
        }
    }

    @Override
    protected void runImpl() {
        LoginConnection con = getConnection();
        if (this.isWebClient) {
            con.setWebPortClient(true);
        }
        // Prossegue com autenticação padrão...
    }
}
```

### 3.3 Rastreamento no GameServer (`AionConnection.java`)
**Módulos:** `game-server-remake`, `game-server-battleroyale`, `game-server-gameforge`  
**Arquivo:** `com/aionemu/gameserver/network/aion/AionConnection.java`

```java
package com.aionemu.gameserver.network.aion;

public class AionConnection extends AConnection {
    private boolean webPortClient = false;

    public boolean isWebPortClient() {
        return this.webPortClient;
    }

    public void setWebPortClient(boolean webPortClient) {
        this.webPortClient = webPortClient;
    }

    /**
     * Tratamento de logout individual
     */
    public void onPlayerLogout() {
        Player player = getActivePlayer();
        if (player != null) {
            PlayerLeaveWorldService.startLeaveWorldDelay(player, 10);
            if (this.webPortClient) {
                // Notifica WebPort API para desalocar viewport se necessário
                WebPortNotificationService.notifySessionReleased(player.getObjectId());
            }
        }
    }
}
```

---

## 4. Marcador `ncotp = 0x57454250` (`WEBP`) e Compatibilidade com Protocolo

- **AION WEB ENGINE (`AionNetAion.cpp`):** Grava explicitamente `ncotp = 0x57454250` (`"WEBP"` em ASCII) no bloco RSA-1024 de `CM_LOGIN`, compatível diretamente com `CM_LOGIN.java` sem requerer executáveis Win32 em servidor ou proxy de captura de vídeo.
- **Adaptadores de Versão:** As regras legítimas originalmente injetadas por `version.dll` (multi-servidor, redirecionamento de IP/domínio oficial, Quna `0x11B`, trade fracionado, Bardo/Harpa e UI) foram auditadas via REA em [VERSION_DLL.md](./VERSION_DLL.md) e encapsuladas em adaptadores Web nativos em [WebCompatibilityAdapter.js](../../public/js/net/WebCompatibilityAdapter.js).

### Recomendações de Idioma:
- Nosso ambiente interno utiliza `-lang:BRA`.
- **Emuladores e clientes externos:** Devem configurar `-lang:ENG` ou `-lang:ENU`, de acordo com a pasta `l10n` suportada pelo seu respectivo cliente. O Web Port **não impõe** a localização `BRA` como dependência externa.

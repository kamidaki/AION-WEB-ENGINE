# Contrato de Interoperabilidade e Compatibilidade de Emuladores
## Arquitetura de Referência: AION WEB ENGINE

Este documento estabelece o contrato técnico oficial de compatibilidade entre o **AION WEB ENGINE (Browser Port)** e servidores/emuladores de terceiros.

---

> [!IMPORTANT]
> **REGRA DE OURO DA ARQUITETURA:**  
> **O AION WEB ENGINE é a arquitetura de referência.**  
> Qualquer emulador ou servidor de terceiros que deseje interoperar com este motor web deve se adaptar ao protocolo e comportamento aqui definidos. É expressamente vedada a submissão de Pull Requests que modifiquem a arquitetura do Web Port para acomodar particularidades de emuladores proprietários ou modificações não padronizadas.

---

## 1. Fluxo de Vida de Conexão e Sessão Web

Quando o motor do Web Port orquestra a execução de um cliente nativo para streaming web ou conecta clientes ao LoginServer / GameServer, o seguinte fluxo sequencial ocorre:

```mermaid
sequenceDiagram
    autonumber
    actor Player as Jogador (Navegador)
    participant WP as Web Port Engine (Node.js)
    participant Host as Processo Hospedeiro (Aion.bin)
    participant LS as LoginServer (Java)
    participant GS as GameServer (Java)

    Player->>WP: Abertura de WebSocket / Autenticação Web
    WP->>Host: Despacho de Input / Inicialização Headless (-webPort)
    Host->>LS: Conexão TCP 2106 (CM_LOGIN com flag WebPort)
    LS-->>Host: SM_LOGIN_OK (Sessão Web Marcada)
    Host->>GS: Conexão TCP 7778 (CM_ENTER_WORLD)
    GS-->>Host: SM_ENTER_WORLD_CHECK
    Player->>WP: Fechamento de Aba / Timeout AFK / Logout
    WP->>GS: Disparo de Desconexão / Sessão Expirada
    GS-->>Host: Encerramento de Sessão Individual
    Note over Host: version.dll intercepta ExitProcess(0)<br/>Shared Host PERMANECE ATIVO!
```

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

## 4. Comunicação e Argumentos de Inicialização

O cliente executado sob o Web Port recebe a linha de comando injetada pela `version.dll` contendo as diretivas mandatórias:
```bash
bin64\Aion.bin -ip:<SERVER_IP> -port:<LOGIN_PORT> -lang:<LANG> -cc:2 -dss -dce -probability -multithread -webPort
```

### Recomendações de Idioma:
- Nosso ambiente interno utiliza `-lang:BRA`.
- **Emuladores e clientes externos:** Devem configurar `-lang:ENG` ou `-lang:ENU`, de acordo com a pasta `l10n` suportada pelo seu respectivo cliente. O Web Port **não impõe** a localização `BRA` como dependência externa.

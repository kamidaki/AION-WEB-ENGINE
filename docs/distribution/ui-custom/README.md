# Pacote de UI Customizada — Aion Classic Browser Port
## `z_UI_WebPort.pak` (Distribuição Autorizada de Interface de Usuário)

Este pacote é a **única exceção** autorizada para distribuição de ativos do cliente dentro do projeto AION WEB ENGINE. Ele contém exclusivamente definições de interface visual (arquivos XML/UI, tabelas de strings de interface e fontes de layout), sem conter executáveis, DLLs proprietárias ou conteúdo protegido do jogo base.

---

## 1. O que é o Pacote e Qual sua Finalidade

O arquivo `z_UI_WebPort.pak` é um pacote de customização de interface gráfica projetado especificamente para adaptar a experiência de tela cheia do cliente nativo Aion Classic para a experiência web no navegador via **AION WEB ENGINE**.

### Principais Objetivos:
1. **Otimização para Navegador Web:** Ajusta o fluxo de telas de login, seleção de servidores, criação de personagens e menus internos para que funcionem harmoniosamente sem elementos visuais redundantes ou conflitantes.
2. **Remoção de Interrupções de Janela:** Elimina botões convencionais de fechamento de processo (`Sair`, `EXIT`, `Fechar Jogo`), garantindo que o jogador encerre sua sessão fechando a aba do navegador sem desestabilizar o processo hospedeiro offscreen.
3. **Compatibilidade com o Modo WebPort:** Desativa abas de configuração gráfica nativa (resolução de monitor, proporção de aspecto, modo janela) que poderiam conflitar com o renderizador WebGPU/WebGL2 do navegador.

---

## 2. Estrutura Interna do Arquivo

O pacote foi compactado no formato padrão DEFLATE reconhecido nativamente pelo subsistema de carregamento de recursos do CryEngine. Sua estrutura interna é composta estritamente por:

```text
z_UI_WebPort.pak
│
├── fonts/          # Fontes TrueType e definições tipográficas para a UI
├── strings/        # Tabelas de strings e mensagens traduzidas em PT-BR
└── ui/             # Arquivos descritivos de layout XML
    ├── UI_Login.xml
    ├── UI_Select.xml
    ├── UI_Create.xml
    ├── ui_serverselect.xml
    ├── ui_customizing.xml
    ├── UI_UserAgreement.xml
    └── game/
        ├── global_option_dialog.xml
        ├── select_char_dialog.xml
        ├── select_char_dialog_new.xml
        ├── system_menu_dialog.xml
        ├── v3_player_info_dialog.xml
        └── who_dialog.xml
```

> [!NOTE]
> Todos os arquivos XML contidos no pacote utilizam estritamente a codificação **UTF-16LE com BOM (Byte Order Mark)**, formato mandatório exigido pelo interpretador de XML do CryEngine.

---

## 3. Alterações Visuais Detalhadas

| Arquivo XML | Alteração Realizada | Motivo Arquitetural |
| :--- | :--- | :--- |
| `ui_serverselect.xml` | Container expandido de 520x310 para 530x510. Grid de servidores ampliado para 524x430. Botão `quit_button` removido. | Exibe todos os servidores simultaneamente em coluna vertical sem barra de rolagem interna. |
| `global_option_dialog.xml` | Aba de opções gráficas/vídeo (`btn_option_1`) removida. Abas remanescentes (Jogo, Som, Atalhos) balanceadas com 232px cada. | Previne que o usuário altere configurações de vídeo no cliente que interfiram no pipeline de captura offscreen. |
| `v3_player_info_dialog.xml` | Aba de faturamento/conta (`tabbtn_account_info`) removida. 5 abas de jogo redistribuídas com 135px cada. | Oculta dados de faturamento e cartões de loja nativa incompatíveis com a arquitetura web. |
| `who_dialog.xml` | Aba de procura global (`page_search`) suprimida. Divisão de 664px entre amigos e bloqueados. | Elimina queries globais pesadas no GameServer em interfaces simplificadas. |
| `system_menu_dialog.xml` | Botões `menu_hud` e `menu_ratio` marcados com `flag="not_visible"`. | Impede alteração da resolução nativa pela CryEngine. |
| Telas de Login, Criação e Diálogos | Botões `Quit-Yes`, `quit_button`, `quit_login` suprimidos em todas as telas. | Em aplicações web, o encerramento da sessão ocorre ao fechar a aba do navegador. |

---

## 4. Requisitos e Compatibilidade

- **Versão do Cliente:** Aion Classic 5.0 (ou clientes compatíveis com a árvore CryEngine 1.x modificada).
- **Idioma Padrão:** `BRA` (Localização Português do Brasil).
- **Clientes em outros idiomas (`ENG` / `ENU`):** Para clientes em inglês, o pacote pode ser instalado na pasta correspondente (`l10n\ENG\Data` ou `l10n\ENU\Data`), desde que as strings contidas sejam compatíveis com a identificação de tags da interface.

---

## 5. Como Instalar

1. Localize a pasta de instalação do seu cliente Aion Classic (definida na variável `AION_CLIENT_PATH` do seu `.env`).
2. Acesse o subdiretório de localização:
   ```
   <AION_CLIENT_PATH>\l10n\BRA\Data\
   ```
   *(Caso a pasta `Data` não exista dentro de `BRA`, crie-a manualmente).*
3. Copie o arquivo `z_UI_WebPort.pak` para dentro do diretório:
   ```
   <AION_CLIENT_PATH>\l10n\BRA\Data\z_UI_WebPort.pak
   ```
4. **Ordem de carregamento:** O prefixo `z_` garante que a CryEngine carregue este pacote por último, sobrescrevendo com prioridade as definições originais de UI.

---

## 6. Validação de Integridade e Instalação

### Hash Oficial (SHA-256):
```
2620e7a845b555f82fc06c32f1b5d48c544d05c357bbf7ffda5a53a43410c1cc
```

### Como Validar via PowerShell:
```powershell
Get-FileHash -Path ".\z_UI_WebPort.pak" -Algorithm SHA256
```

Se o hash corresponder exatamente ao valor acima, o arquivo é autêntico e íntegro.

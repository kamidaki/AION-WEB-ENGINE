# REA (Reverse Engineer Anything) — Integração Permanente e Política de Uso Mandatória

**Versão**: 6.8.0  
**Data**: 04/11/2026  
**Status**: Integrado e Homologado em Todos os Ambientes Antigravity e Agentes do Sistema  

---

## 1. Visão Geral e Arquitetura do REA

O **REA (Reverse Engineer Anything)** é a plataforma unificada de engenharia reversa para agentes autônomos e desenvolvedores. Ele expõe um conjunto de 175 comandos CLI e 229 ferramentas MCP (Model Context Protocol), conectando agentes de IA a motores nativos de descompilação (Ghidra, Hopper, IDA, Kuna, JADX) e analisadores de alto nível para Web, Electron, .NET, Pacotes e Binários PE/ELF/Mach-O.

### 1.1 Localização dos Componentes
- **Repositório Git Compartilhado**: `C:\tools\rea` (Origem: `https://github.com/morluto/rea.git`, Branch `main`, com todos os submódulos third_party inicializados e verificados).
- **Injeção de Regra Global do Antigravity**: `C:\Users\Fire\.gemini\GEMINI.md` (Seção 2, injetada compulsoriamente na tag `<RULE[user_global]>` para todos os agentes e conversas).
- **Regra de Políticas em Configuração**: `C:\Users\Fire\.gemini\config\rules\rea_mandatory_policy.md` (backup e referência declarativa permanente).
- **Pacote Global Instalado**: `rea-agents@6.8.0` (`C:\Users\Fire\AppData\Roaming\npm\node_modules\rea-agents`).
- **Runtime Node.js Dedicado**: Node.js v26.12.1 x64 em `C:\tools\node-v26.12.1-win-x64` (copiado para `C:\Users\Fire\AppData\Roaming\npm\node.exe`).
- **Motor de Análise Profunda Nativa**: Ghidra 12.1.4 Público em `C:\tools\ghidra_12.1.4_PUBLIC` com JDK 21 em `C:\Program Files\Java\jdk-21`.
- **Skills Bundled**: `C:\Users\Fire\.gemini\config\skills\rea` e `C:\Users\Fire\.gemini\config\skills\reverse-engineer-anything`.


---

## 2. Método Correto de Instalação e Descoberta

O REA utiliza uma **arquitetura híbrida de três camadas**:

1. **Camada de Instruções e Decisão (Agent Skill)**:
   - Reside nos diretórios de configuração de skills dos agentes (ex: `~/.gemini/config/skills/rea/SKILL.md`).
   - Define a política de roteamento ("Route the target first"), árvore de decisão de ferramentas, limites de evidência e procedimentos de recuperação.
2. **Camada de Protocolo (MCP Server)**:
   - Configurado nos arquivos de registro MCP de cada ambiente (ex: `C:\Users\Fire\.gemini\antigravity\mcp_config.json`, `C:\Users\Fire\.gemini\config\mcp_config.json`).
   - Inicializado pelo comando: `"C:\Users\Fire\AppData\Roaming\npm\node.exe" "C:\Users\Fire\AppData\Roaming\npm\node_modules\rea-agents\scripts\rea.mjs" mcp`.
   - Injeta as 229 ferramentas diretamente no contexto do agente sob demanda (`binary_session`, `open_binary`, `inspect_artifact`, `decompile`, etc.).
3. **Camada de Execução de Linha de Comando (CLI Global)**:
   - Binário global `rea` e `rea-agents` disponível no `PATH`.
   - Permite execuções em segundo plano, diagnósticos rápidos (`rea doctor`), inspeções estáticas de cabeçalhos sem overhead de contexto (`rea inspect-pe-imports`, `rea inspect-native-exports`, `rea inspect-byte-entropy`).

---

## 3. POLÍTICA DE USO MANDATÓRIA (Regra Permanente)

> [!IMPORTANT]
> **ESTA É UMA REGRA PERMANENTE PARA TODOS OS AGENTES.**

Sempre que qualquer solicitação envolver as seguintes atividades, o agente **DEVE OBRIGATORIAMENTE** consultar e utilizar o REA antes de iniciar qualquer inferência ou análise empírica:

1. **Engenharia Reversa** de código executável ou bibliotecas binárias.
2. **Análise de Executáveis Compilados** (`.exe`, `.bin`, `.elf`, `.macho`).
3. **Consulta e Inspeção de DLLs** (`.dll`, `.so`, `.dylib`).
4. **Identificação de Funções Exportadas e Importadas** (`inspect-native-exports`, `inspect-pe-imports`).
5. **Análise de Funções Internas e Descompilação** (`rea decompile`, `rea function`, motor Ghidra).
6. **Investigação de Estruturas de Dados e Tipos** (`inspect-native-data-type`).
7. **Análise de Chamadas de Funções e Referências Cruzadas** (`rea xrefs`, `resolve-native-call-targets`).
8. **Identificação de Dependências e Runtimes** (CRT, VC++, DirectX, FMOD, SQLite, etc.).
9. **Investigação de Formatos Proprietários e Empacotamento** (`inspect-artifact`, `inspect-byte-entropy`, `.pak`, `.zip`).
10. **Recuperação de Informações de Implementações sem Código-Fonte Disponível**.

### Fluxo de Trabalho Obrigatório do Agente:
1. **Identificar**: Detectar se o problema requer validação binária ou engenharia reversa.
2. **Consultar o REA**: Verificar disponibilidade com `rea doctor --format json` se necessário.
3. **Inspecionar Evidência Primária**:
   - Para visão geral do contêiner e formato: `rea inspect-artifact <caminho>`.
   - Para imports e DLLs dependentes: `rea inspect-pe-imports <caminho>`.
   - Para interfaces exportadas/factories: `rea inspect-native-exports <caminho>`.
   - Para entropia e detecção de packers: `rea inspect-byte-entropy <caminho>`.
   - Para símbolos e descompilação: `rea search <caminho> <termo>` ou `rea decompile <caminho> --procedure <nome>`.
4. **Registrar Evidência Categórica**: Nunca emitir afirmações como "o executável parece usar DirectX 9" sem citar a prova obtida via REA (ex: *Import de d3d9.dll e d3dx9_38.dll no índice 1 da IAT de XRenderD3D9.dll*).

---

## 4. Integração Multi-Ambiente no Sistema Antigravity e Outros Agentes

O comando `rea setup --yes --all-detected --skill` homologou e alinhou a integração em todos os 13 ambientes presentes na máquina do operador:

| Ambiente / Agente | Caminho de Configuração | Status MCP |
| :--- | :--- | :--- |
| **Antigravity IDE / CLI** | `C:\Users\Fire\.gemini\config\mcp_config.json`<br>`C:\Users\Fire\.gemini\antigravity\mcp_config.json` | **Aligned** |
| **Claude Code** | `C:\Users\Fire\.claude.json` | **Aligned** |
| **Claude Desktop** | `C:\Users\Fire\AppData\Roaming\Claude\claude_desktop_config.json` | **Aligned** |
| **Codex** | `C:\Users\Fire\.codex\config.toml` | **Aligned** |
| **Cursor** | `C:\Users\Fire\.cursor\mcp.json` | **Aligned** |
| **Gemini CLI** | `C:\Users\Fire\.gemini\settings.json` | **Aligned** |
| **VS Code** | `C:\Users\Fire\AppData\Roaming\Code\User\mcp.json` | **Aligned** |
| **Trae** | `C:\Users\Fire\AppData\Roaming\Trae\User\mcp.json` | **Aligned** |
| **GitHub Copilot CLI** | `C:\Users\Fire\.copilot\mcp-config.json` | **Aligned** |
| **OpenCode** | `C:\Users\Fire\.config\opencode\opencode.jsonc` | **Aligned** |
| **Kimi Code** | `C:\Users\Fire\.kimi-code\mcp.json` | **Aligned** |
| **ZCode** | `C:\Users\Fire\.zcode\cli\config.json` | **Aligned** |
| **DeepSeek Harness (DSH)** | `C:\Users\Fire\.dsh\cordis.patch.yml` | **Aligned** |

### Persistência:
- Arquivos de configuração possuem snapshots de recuperação (`.rea.backup`).
- O runtime Node.js v26 está fixado na pasta global do npm (`C:\Users\Fire\AppData\Roaming\npm\node.exe`), garantindo que comandos e subprocessos MCP sobrevivam a reinicializações de terminal e do sistema operacional.

---

## 5. Registro de Testes de Aceitação Realizados (Section 1.5)

Os seguintes testes reais foram executados comprovando a robustez da integração:

1. **Teste de Sanidade Global (`rea doctor`)**:
   - `healthy: true`
   - `environment_healthy: true`
   - `node: 26.12.1 (ok: true)`
   - `ghidra: 12.1.4 (ok: true)`
   - `skill: aligned (ok: true, 229 tools)`
   - `registrations: 13/13 aligned`.
2. **Inspeção de Contêiner e Formato (`rea inspect-artifact`)**:
   - Binário testado: `D:\GameForge\aionclassic\bin64\XRenderD3D9.dll`.
   - Resultado: PE32+ x86_64, SHA-256 verificado, tamanho 5.080.576 bytes.
3. **Inspeção de Imports PE (`rea inspect-pe-imports`)**:
   - Binário testado: `XRenderD3D9.dll`.
   - Resultado: 20 DLLs examinadas, 280 imports extraídos com precisão, confirmando dependências de `d3d9.dll`, `d3dx9_38.dll`, `WINMM.dll`, CRT.
4. **Inspeção de Exports Nativos (`rea inspect-native-exports`)**:
   - Binários testados: `XRenderD3D9.dll`, `CrySystem.dll`, `Game.dll`, `Cry3DEngine.dll`, `CryAnimation.dll`.
   - Resultado: Mapeamento de todas as funções construtoras do motor CryEngine (`PackageRenderConstructor`, `CreateSystemInterface`, `CreateGameInstance`, `CreateCry3DEngine`, `CreateCharManager`).
5. **Inspeção de Entropia (`rea inspect-byte-entropy`)**:
   - Binário testado: `Aion.bin`.
   - Resultado: Detecção de seções de alta entropia (> 7.4) e empacotamento com SecureEngine / proteção GameGuard.
6. **Análise Profunda com Ghidra Headless (`rea search`)**:
   - Binário testado: `CrySystem.dll` (8.1 MB).
   - Resultado: Descompilação headless executada com sucesso, PDB `CrySystem.pdb` identificado e classes internas de `CryPak` localizadas em memória.

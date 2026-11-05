# AUDITORIA COMPARATIVA E PLANO DE MIGRAÇÃO OFICIAL DO REPOSITÓRIO
## AION WEB ENGINE — Consolidação Oficial do Browser Port

**Data da Auditoria:** 05 de Novembro de 2026  
**Repositório Oficial:** `https://github.com/kamidaki/AION-WEB-ENGINE`  
**Origem das Configurações Legadas:** `D:\GameForge\Aion Classic - Cloud Port`  
**Novo Projeto Oficial (Destino):** `D:\AION CLASSIC - BROWSER PORT`  
**Repositório do Emulador / version.dll:** `D:\AION CLASSIC 5.0 - EMULADOR`  
**Local do Backup Pré-Migração:** `D:\MIGRATION_BACKUP_20261105`

---

## 1. Auditoria Comparativa dos Projetos

### 1.1 Projeto Antigo (`D:\GameForge\Aion Classic - Cloud Port`)
- **Git & GitHub:**
  - Remote: `https://github.com/kamidaki/AION-WEB-ENGINE.git`
  - Branch principal: `main` (commit `731e97f673b01000b613c075353f45ebe5017a22`)
  - Tag legada: `v1.0.0-alpha` (`8a5d0d087fb80dd2e3e08ae92155fe72652ea921`)
  - Releases remotas: Release legada ID `421985845` vinculada a `v1.0.0-alpha`.
  - Configurações em `.github`:
    - `CODEOWNERS` (governança @kamidaki)
    - `PULL_REQUEST_TEMPLATE.md` (critérios rigorosos, PT-BR obrigatório)
    - `ISSUE_TEMPLATE/bug_report.md` e `config.yml`
- **Políticas e Governança:**
  - `LICENSE`: Licença de pesquisa educacional não comercial, cláusulas estritas de BYOC (Bring Your Own Client).
  - `CODE_OF_CONDUCT.md`: Código de Conduta Contributor Covenant 2.1 adaptado para Português Brasil.
  - `CONTRIBUTING.md`: Idioma estritamente PT-BR, convenções de commits, regras de clean-room.
  - `SECURITY.md`: Política de reporte responsável de vulnerabilidades, escopo do WAF e GeoIP.
  - `SUPPORT.md`: Fornecimento estritamente "COMO É" (*AS-IS*), sem suporte técnico para emuladores ou clientes de terceiros.
- **Documentação Legada (`docs/`):**
  - Modularizada em `development/`, `installation/`, `legal/` e espelho em inglês `docs/en/`.
  - Referenciava a pilha antiga (Wasm/Emscripten, `aioncloud.properties`, Cloud Manager legado).
- **Código e Binários:**
  - Executável legado `Aion Game Cloud.exe`.
  - Arquivos obsoletos de compilação Emscripten e testes Wasm.

### 1.2 Novo Projeto (`D:\AION CLASSIC - BROWSER PORT`)
- **Arquitetura Atual:**
  - Motor Node.js de alta performance (`server/AionHostEngine.js`, `server/AppDataManager.js`, `server/ConfigManager.js`, `server/GeoIPService.js`, `server/GitHubUpdater.js`).
  - Launcher portátil nativo em Rust (`launcher/`, compilando para `Aion Web Port.exe` com eframe/egui).
  - Web client moderno (`public/` com renderização WebGPU/WebGL2, áudio WebAudio, input bridge e dashboard administrativo em `/admin`).
  - Suporte à `version.dll` em modo dual (Modo Windows convencional e Modo WebPort offscreen).
- **Estado dos Testes:**
  - Suite de testes completa com 68 testes unitários e de integração E2E (`npm test` com 100% de sucesso).
- **Pendências Identificadas na Raiz:**
  - Acúmulo de arquivos `.md` avulsos de planejamento, relatórios temporários e tarefas concluídas na raiz do projeto.
  - Ausência de `.git` inicializado e ausência de `.github` consolidado no novo diretório.
  - `.env` na raiz continha caminhos locais da máquina de desenvolvimento (`D:\GameForge\aionclassic`) e segredos locais.
  - `GitHubUpdater.js` estava configurado de forma incompleta (chamava apenas `/releases/latest` sem filtragem pelo prefixo oficial `webport-v*` e sem ignorar prereleases).
  - Falta do pacote customizado de UI autorizado (`z_UI_WebPort.pak`) em `docs/distribution/ui-custom/`.
  - Ausência de screenshots reais da aplicação compilada para o README.

---

## 2. Matriz de Decisão da Migração

| Componente | Origem | Ação | Destino / Justificativa |
| :--- | :--- | :--- | :--- |
| `.git` e Histórico | Repositório Remoto | **Reinicializar** | Iniciar histórico Git limpo a partir de commit inicial consolidado; remover tags e releases obsoletas. |
| `.github` | Antigo + Modelos Aprimorados | **Migrar & Atualizar** | Preservar `CODEOWNERS`, templates e adicionar workflows de validação sem segredos sensíveis. |
| `.gitignore` | Antigo | **Migrar & Atualizar** | Atualizar para o novo ecossistema Node/Rust, protegendo `.env`, AppData, logs, garantindo exceção para o PAK autorizado. |
| Governança (`LICENSE`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `SUPPORT.md`, `CONTRIBUTING.md`) | Antigo | **Migrar & Atualizar** | Preservar políticas inegociáveis (PT-BR, AS-IS, BYOC), atualizando referências técnicas para o Browser Port. |
| Raiz do Projeto | Novo | **Higienizar** | Limpar documentações avulsas da raiz. Apenas executável oficial `Aion Web Port.exe`, docs essenciais e estrutura modular. |
| Documentações Técnicas Relevantes | Novo + Antigo | **Consolidar em `docs/`** | Organizar em pastas temáticas (`architecture/`, `development/`, `installation/`, `networking/`, `integration/`, `reverse-engineering/`, `testing/`, `governance/`, `legal/`, `releases/`, `distribution/`). |
| Documentos Obsoletos (Planos, Prompts, Rascunhos) | Ambos | **Descartar** | Exclusão definitiva de checklists concluídos e logs transitórios de engenharia. |
| UI Customizada (`z_UI_WebPort.pak`) | Cliente Local | **Migrar para `docs/distribution/ui-custom/`** | Única exceção autorizada para distribuição de UI, acompanhada de manual técnico. |
| `GitHubUpdater.js` | Novo | **Aprimorar** | Configurar repositório `kamidaki/AION-WEB-ENGINE`, filtro exclusivo de tags `webport-v*`, ignorar prereleases e validação de integridade. |
| `.env.example` | Novo | **Padronizar** | Variáveis genéricas e seguras, livres de dados de infraestrutura privada ou caminhos locais. |
| `README.md` | Ambos | **Reconstruir Integralmente** | README profissional, em conformidade com BYOC, contendo screenshots reais das interfaces em funcionamento. |
| `version.dll` no Emulador | `D:\AION CLASSIC 5.0 - EMULADOR` | **Sincronizar & Push** | Atualizar documentação e confirmar implementação do modo WebPort sem sobrescrever histórico do emulador. |

---

## 3. Preservação Administrativa do GitHub

A substituição do branch remoto `main` e a remoção das tags/releases legadas são efetuadas sem interferir em:
1. Configurações administrativas do repositório no GitHub.
2. Configurações de branch protection (se ativas).
3. Configurações de colaboradores e permissões de acesso.
4. Políticas de moderação e segurança.

---

## 4. Cronograma de Execução

1. **Backup Concluído:** Backup dos metadados salvo em `D:\MIGRATION_BACKUP_20261105`.
2. **Fase 1:** Migração de `.github`, governança e inicialização do novo Git com remote oficial.
3. **Fase 2:** Reorganização e higienização estrutural de `docs/` e remoção de arquivos avulsos da raiz.
4. **Fase 3 & 4:** Consolidação BYOC e elaboração de manuais de compatibilidade Java/C++.
5. **Fase 6:** Inclusão do PAK autorizado em `docs/distribution/ui-custom/`.
6. **Fase 9:** Redação completa do manual de integração com websites existentes (`EXISTING_WEBSITE.md`).
7. **Fase 10 & 11:** Auditoria de segurança, sanitização de `.env.example`, validação de `.gitignore` e Actions.
8. **Fase 12:** Atualização e testes do `GitHubUpdater.js`.
9. **Fase 13:** Captura de screenshots reais e reconstrução do `README.md`.
10. **Fase 14 & 15:** Compilação do executável final, geração do manifesto, publicação da release inicial estável `webport-v1.0.0` e documentação de release process.
11. **Fase 16:** Sincronização, commit e push preservando histórico no repositório do emulador.
12. **Fase 17 & 18:** Auditoria final e texto de divulgação no Discord.

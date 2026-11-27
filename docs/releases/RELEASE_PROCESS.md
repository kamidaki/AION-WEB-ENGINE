# Processo Oficial de Releases — AION WEB ENGINE
## Guia de Publicação, Versionamento Semântico e Integração com Auto-Updater

Este documento padroniza o ciclo operacional para publicação de novas versões estáveis e experimentais do **AION WEB ENGINE**.

---

## 1. Padrão Estrito de Tags e Versionamento Semântico

O sistema de auto-atualização do projeto (`GitHubUpdater`) é rigidamente desacoplado e monitora exclusivamente lançamentos finais estáveis.

### 1.1 Canal Estável (Consumido pelo Launcher em Produção)
Todas as versões estáveis para distribuição pública **DEVEM** obedecer ao padrão de tag:
```
webport-vMAJOR.MINOR.PATCH
```
**Exemplos válidos:**
- `webport-v1.0.0` (Lançamento inicial oficial)
- `webport-v1.0.1` (Correção de bug / hotfix)
- `webport-v1.1.0` (Nova funcionalidade compatível)
- `webport-v1.1.3` (Restauração completa de input nativo, CoreAudio AFK, Sheikah Terminal e otimização Rust)
- `webport-v1.1.4` (Correção definitiva de hit-testing `r_Fullscreen` em `Game.dll`, hover, cliques e digitação sem sequestro de cursor)
- `webport-v1.2.0` (AAA+ Directive: input sub-ms, 3D raycast, 120 FPS, WebGPU/WebGL2, multi-sessão 100+ e proteção Version.dll)
- `webport-v2.0.0` (Mudança estrutural incompatível)

### 1.2 Canais Não Finais e Experimentais (Ignorados pelo Canal Estável)
Tags com qualquer outro padrão **NUNCA** são baixadas ou aplicadas automaticamente pelos Launchers em produção:
- `dev-*` (Desenvolvimento contínuo interno)
- `test-*` (Builds de teste automatizado e CI)
- `beta-*` (Lançamentos beta para testadores voluntários)
- `rc-*` (Candidatas a lançamento)

---

## 2. Fluxo Operacional de Publicação de Release

Para publicar uma versão estável oficial, a equipe deve seguir rigorosamente a sequência de 15 etapas abaixo:

```mermaid
flowchart TD
    A["1. Atualizar Código & Docs"] --> B["2. Atualizar package.json & Cargo.toml"]
    B --> C["3. Atualizar CHANGELOG.md"]
    C --> D["4. Executar Testes (npm test)"]
    D --> E["5. Compilar Launcher (cargo build --release)"]
    E --> F["6. Gerar Artefatos & Executável"]
    F --> G["7. Gerar release_manifest.json"]
    G --> H["8. Calcular SHA-256 dos Arquivos"]
    H --> I["9. Validar Integridade & Hashes"]
    I --> J["10. Criar Tag Git: webport-vX.Y.Z"]
    J --> K["11. Criar GitHub Release Oficial"]
    K --> L["12. Marcar como Versão Final (Sem Prerelease)"]
    L --> M["13. Anexar Artefatos, Executável & Manifesto"]
    M --> N["14. Publicar Relatório de Release"]
    N --> O["15. Validar GitHubUpdater via API"]
```

### 2.1 Estrutura do Manifesto Versionado (`release_manifest.json`)
Cada release publicada no GitHub deve conter um arquivo `release_manifest.json` com os hashes SHA-256 de todos os artefatos anexados:

```json
{
  "version": "1.0.0",
  "tag": "webport-v1.0.0",
  "releaseDate": "2026-11-05T12:00:00Z",
  "channel": "stable",
  "minUpdaterVersion": "1.0.0",
  "files": {
    "Aion Web Port.exe": "HASH_SHA256_HEX_64_CHARS",
    "release_manifest.json": "HASH_SHA256_HEX_64_CHARS"
  },
  "compatibility": {
    "minNodeVersion": "18.0.0",
    "targetClient": "AION Multi-Version (Base inicial: Classic 5.0)"
  }
}
```

---

## 3. Formato do Relatório de Release (Changelog de Publicação)

Cada nova release deve conter o seguinte template no corpo (*Body*) da release no GitHub:

```markdown
# AION WEB ENGINE — Release [webport-vX.Y.Z]

**Data de Publicação:** YYYY-MM-DD  
**Canal:** Estável (Produção)  
**Compatibilidade:** AION Multi-Version BYOC (Base inicial: Classic 5.0)  

## 1. Resumo Executivo
[Resumo conciso das alterações principais introduzidas nesta versão]

## 2. Novas Funcionalidades
- Item 1
- Item 2

## 3. Correções e Otimizações
- Item 1
- Item 2

## 4. Alterações de Arquitetura e Segurança
- Item 1
- Item 2

## 5. Hashes Criptográficos (SHA-256)
- `Aion Web Port.exe`: `[HASH_SHA256]`
- `release_manifest.json`: `[HASH_SHA256]`
```

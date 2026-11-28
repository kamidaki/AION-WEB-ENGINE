# Instalação e Execução Standalone — AION WEB PORT

Versão em inglês: [English version](./instalacao.en.md)

---

## 1. Requisitos do Host

- **Sistema Operacional:** Windows x64 (para o Launcher Desktop Rust `Aion Web Engine.exe`) ou Linux/Windows com Node.js v20+ para execução direta de `backend/server.js`.
- **Emulador Aion Classic 5.0:** Acesso TCP aos serviços Login (`2106`), Game (`7777` / `7778`) e Chat (`10241`).
- **Arquivos de Cliente no Host:** Instalação local válida do cliente Aion referenciada exclusivamente no arquivo `.env` em `AION_CLIENT_PATH` (jamais comitada no Git).

---

## 2. Execução Imediata pela Pasta `Compilação Final/`

A pasta [`Compilação Final/`](../../Compilação%20Final/) é autossuficiente e não depende de diretórios de desenvolvimento ou ferramentas de compilação:

1. Copie `.env.example` para `.env` na raiz ou ao lado de `Compilação Final/Aion Web Engine.exe` e preencha `AION_CLIENT_PATH`, `AION_SERVER_IP` e segredos aleatórios (`AION_ADMIN_SECRET`, `AION_SESSION_SECRET`).
2. **Via Launcher Desktop:** Execute `Compilação Final\Aion Web Engine.exe` para controlar servidor Node, limites Job Object, métricas, atualização e túnel Cloudflare.
3. **Via CLI / Serviço Node.js:**
   ```powershell
   cd "Compilação Final"
   node backend/server.js
   ```
4. Acesse `http://127.0.0.1:3000/` (cliente Web) ou `http://127.0.0.1:3000/admin` (painel administrativo local).

---

## 3. Compilação Completa a Partir do Código-Fonte

Caso deseje recompilar os artefatos WASM, Rust, backend e dependências de produção a partir de [`Código Fonte - Aion Web Port/`](../../Código%20Fonte%20-%20Aion%20Web%20Port/):

```powershell
cmd /c "Código Fonte - Aion Web Port\build and publish.bat"
```

Pré-requisitos adicionais para compilação completa: `Node.js >= 20`, `Rust / Cargo`, `Emscripten SDK`, `CMake` e `Ninja` (detalhes em [`sistema-build.md`](./sistema-build.md)).

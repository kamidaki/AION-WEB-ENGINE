# Guia de Instalação e Primeiro Setup — AION WEB ENGINE

Este guia orienta a instalação e configuração inicial do ambiente de execução do **AION WEB ENGINE**.

---

## 1. Pré-Requisitos do Sistema

- **Navegador Moderno:** Chromium/Chrome, Edge ou Firefox com suporte a WebAssembly e **WebGPU** (ou **WebGL 2** fallback).
- **Node.js:** Versão 20 LTS ou superior (testado com `v26.12.1`).
- **Emscripten SDK (`emcc 7.0.1`) + CMake + Ninja (Opcional):** Necessário apenas caso deseje recompilar `engine-wasm/` via `scripts\build_wasm.bat` (`public/wasm/aion_cryengine.wasm` já acompanha o repositório).
- **Python 3.10+ (Opcional):** Para o script offline [PakExtractor.py](../../server/PakExtractor.py).
- **Cliente Aion Classic 5.0 (BYOC):** Pasta local do cliente Aion Classic (acesso somente leitura por HTTP `Range 206` ou arraste/seleção local de `.pak` no navegador).

*(Nota: O Launcher/Bridge Windows Rust/C++ com `aion_bridge.exe` pertence exclusivamente ao modo legado `OBSOLETO` `?mode=legacy`.)*

---

## 2. Passo a Passo de Instalação

### Passo 1: Download ou Clonagem
```powershell
git clone https://github.com/kamidaki/AION-WEB-ENGINE.git
cd AION-WEB-ENGINE
```

### Passo 2: Instalação das Dependências do Servidor
```powershell
npm install
```

### Passo 3: Configuração do Arquivo `.env`
Copie o template de variáveis de ambiente:
```powershell
Copy-Item .env.example .env
```
Edite o arquivo `.env` para informar o caminho do seu cliente Aion Classic:
```ini
AION_CLIENT_PATH=C:\Caminho\Para\Seu\AionClassic
```

### Passo 4: Instalação do Pacote de UI Customizada (Opcional, mas Recomendado)
Copie o arquivo `docs/distribution/ui-custom/z_UI_WebPort.pak` para a pasta de dados do cliente:
```powershell
Copy-Item "docs\distribution\ui-custom\z_UI_WebPort.pak" "$env:AION_CLIENT_PATH\l10n\BRA\Data\z_UI_WebPort.pak"
```

### Passo 5: Execução dos Testes Automatizados
Valide a integridade do ambiente executando:
```powershell
npm test
```
Todos os testes devem ser aprovados (100% de sucesso).

### Passo 6: Inicialização do Servidor
```powershell
npm start
```
O servidor iniciará em `http://127.0.0.1:3000`. O painel administrativo estará acessível em `http://127.0.0.1:3000/admin`.

# Guia de Instalação e Primeiro Setup — AION WEB ENGINE

Este guia orienta a instalação e configuração inicial do ambiente de execução do **AION WEB ENGINE**.

---

## 1. Pré-Requisitos do Sistema

- **Sistema Operacional:** Windows 10, Windows 11 ou Windows Server 2019/2022 (64 bits).
- **Node.js:** Versão 20 LTS ou superior.
- **Python:** 3.10 ou superior (necessário para scripts nativos de input e empacotamento).
- **Rust Toolchain:** Cargo / Rustc estável (necessário caso deseje compilar o Launcher a partir do código-fonte).
- **Cliente Aion Classic:** Instalação local do cliente Aion Classic (Modelo BYOC).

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

# Ambientes Suportados e Requisitos Operacionais — AION WEB ENGINE

Este documento especifica os requisitos de sistema operacional, software e navegadores para execução do **AION WEB ENGINE**.

---

## 1. Requisitos do Servidor Hospedeiro (Host)

| Componente | Requisito Mínimo | Recomendado | Notas |
| :--- | :--- | :--- | :--- |
| **Sistema Operacional** | Windows 10 (64-bit) / Windows Server 2019 | Windows 11 / Windows Server 2022 | Necessário para execução do binário `Aion.bin` e `version.dll`. |
| **Processador** | 4 núcleos (x86_64) | 8+ núcleos | Recomendado AVX/AVX2 para otimização matemática. |
| **Memória RAM** | 8 GB | 16+ GB | Dependente da quantidade de sessões simultâneas (`MAX_PLAYERS`). |
| **Node.js** | v20.x LTS | v20 LTS ou superior | Motor de orquestração assíncrona backend. |
| **Python** | 3.10 | 3.11 / 3.12 | Módulos auxiliares de extração e captura de janela. |
| **Rust Toolchain** | 1.80+ (stable) | Latest Stable | Compilação do Launcher nativo (`launcher/`). |

---

## 2. Requisitos do Cliente (Navegador do Jogador)

O AION WEB ENGINE utiliza renderização nativa via **WebGPU** com fallback para **WebGL 2.0**:

| Navegador | Versão Mínima | Backend Gráfico Primário | Backend Fallback |
| :--- | :--- | :--- | :--- |
| **Google Chrome / Chromium** | 113+ | WebGPU | WebGL 2.0 |
| **Microsoft Edge** | 113+ | WebGPU | WebGL 2.0 |
| **Mozilla Firefox** | 115+ | WebGL 2.0 | WebGL 1.0 |
| **Apple Safari** | 16.4+ (macOS/iOS) | WebGL 2.0 | WebGL 1.0 |
| **Brave / Opera / Vivaldi** | Versões Chromium equivalentes | WebGPU | WebGL 2.0 |

---

## 3. Dispositivos Móveis e Tablets

- Resoluções mínimas suportadas: 1280x720 (telas widescreen recomendadas).
- Controles virtuais ou teclado/mouse conectados são necessários para comandos de movimentação e combate do MMORPG.

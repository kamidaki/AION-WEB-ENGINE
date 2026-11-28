# Design System Visual e Identidade Unificada — AION WEB PORT

Versão em inglês: [English version](./design-system.en.md)

---

## 1. Identidade Visual Unificada (Release 1.2.6)

Todos os pontos de contato do projeto compartilham a identidade visual original (**Lost Academy Group** — **AION WEB ENGINE**):

- **Ícones e Logotipo Originais Preservados:** Os ativos originais do emblema oficial ([`logo-512x512.png`](../../Código%20Fonte%20-%20Aion%20Web%20Port/frontend/assets/icons/logo-512x512.png), [`logo.png`](../../Código%20Fonte%20-%20Aion%20Web%20Port/frontend/assets/logo.png) e conjunto `.ico`/PNG) são mantidos intactos e aplicados em:
  - Executável Desktop: [`Código Fonte - Aion Web Port/launcher/app_icon.ico`](../../Código%20Fonte%20-%20Aion%20Web%20Port/launcher/app_icon.ico) (embutido no PE de `Compilação Final/Aion Web Engine.exe`, tray icon e cabeçalho `AION WEB ENGINE / LOST ACADEMY GROUP`).
  - Cliente Web e `/admin`: [`frontend/favicon.ico`](../../Código%20Fonte%20-%20Aion%20Web%20Port/frontend/favicon.ico), [`frontend/assets/icons/favicon.ico`](../../Código%20Fonte%20-%20Aion%20Web%20Port/frontend/assets/icons/favicon.ico), `favicon-16x16.png`, `favicon-32x32.png`, `favicon.png`, `apple-touch-icon.png`, `logo-192x192.png`, `logo-512x512.png`, e marca de cabeçalho no painel `/admin`.
- **Metadados PE Unificados (`build.rs` & `resource.rc`):**
  - `CompanyName`: `Lost Academy Group`
  - `ProductName`: `AION WEB ENGINE`
  - `FileDescription`: `AION WEB ENGINE — Desktop Control Center & Runtime Server`
  - `ProductVersion` / `FileVersion`: `1.2.6.0`

---

## 2. Paleta de Cores e Tipografia (`Dark Obsidian Glassmorphism`)

| Token | Valor Hex | Aplicação |
| :--- | :---: | :--- |
| **Fundo Base / Console** | `#06090e` | Janela base e console de logs |
| **Fundo Painel Lateral / Cards** | `#0c121a` | Sidebar (`175px`), cards e superfícies glass |
| **Bordas 1.0px** | `#162230` | Contornos precisos (proibidas bordas grossas ou brancas sólidas) |
| **Destaque Primário** | `#00e5ff` | Ciano neon de ações ativas, borda ativa e barras |
| **Destaque AION** | `#d4af37` | Ouro Aion clássico para emblemas de versão e acentos |
| **Sucesso / Alerta / Crítico** | `#22c55e` / `#f59e0b` / `#ef4444` | Badges operacionais em PT-BR |

---

## 3. Diretrizes Rígidas de Interface

1. **Zero Emojis e Zero Arte ASCII** em painéis, logs, HTML, Rust `egui` e documentação.
2. **Textos Visíveis em Português do Brasil (`PT-BR`)** no Launcher Desktop e no Painel `/admin`.
3. **Telemetria Real Sem Mascaramento:** Métricas de CPU/RAM do painel refletem exclusivamente os processos reais (`Aion Web Engine.exe` + `node.exe`) sem clamps artificiais.

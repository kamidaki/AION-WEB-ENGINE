# MANUAL OFICIAL DE IDENTIDADE VISUAL E DESIGN SYSTEM
## Aion Classic Web Port — Dashboard & Launcher Desktop
**LOST ACADEMY GROUP — PADRÃO VISUAL PERMANENTE E INEGOCIÁVEL**

---

> [!IMPORTANT]
> **AUTORIDADE VISUAL PERMANENTE**: Este documento define a autoridade visual estrita para o Aion Classic Web Port Launcher. A referência visual absoluta é a especificação aprovada em `media_1793897022358_ee2dc6a6.png`, capturada no screenshot oficial em `docs/assets/screenshots/launcher_gui.png`. Qualquer modificação visual, nova tela, janela auxiliar ou contribuição futura de desenvolvedores ou agentes de inteligência artificial DEVE seguir integralmente e compulsoriamente os padrões e restrições aqui fixados. É expressamente proibido desviar deste padrão.

---

## 1. Filosofia de Design e Identidade Visual

O launcher do **Aion Classic Web Port** adota uma estética **Dark Cinematic Obsidian Glassmorphism**, inspirada na identidade épica e sombria de Atreia (Torre da Eternidade e ruínas celestes/abissais). O design transmite alta confiabilidade, precisão operacional de servidores MMORPG e elegância técnica minimalista.

### Princípios Cardinais
1. **Fidelidade Estrita ao Conceito Escuro**: Fundo de vidro obsidiana profundo (~70% a 95% de opacidade com absorção de luz), sem elementos brancos gritantes ou fundos claros.
2. **Hierarquia Tipográfica Clara**: Uso exclusivo de tipografia proporcional e monoespelhada com pesos diferenciados, títulos imponentes e subtítulos atenuados.
3. **Cromática Noturna com Destaque Ciano Neon**: O ciano neon (`#00e5ff` / `#22d3ee`) é a cor assinatura de status ativo, conexão etérea e fluidez do motor web.
4. **Precisão Vetorial Pura (ZERO EMOJIS)**: É terminantemente proibido o uso de caracteres de emoji em qualquer parte da interface (botões, listas, cabeçalhos, tooltips, modais ou logs). Toda iconografia é renderizada nativamente via geometria vetorial (`egui::Painter`).
5. **Localização Integral em Português do Brasil (PT-BR)**: Nenhum texto em inglês é exibido ao usuário final. Todos os termos técnicos possuem equivalentes naturais e elegantes em PT-BR.

---

## 2. Paleta de Cores Aprovada (Valores Hexadecimais e RGBA)

| Identificador | Hexadecimal | RGB / RGBA | Aplicação Obrigatória |
| :--- | :--- | :--- | :--- |
| `BACKGROUND_WINDOW` | `#070a0f` | `rgba(7, 10, 15, 255)` | Superfície raiz da janela com cantos arredondados. |
| `BACKGROUND_SIDEBAR` | `#0b1017` | `rgba(11, 16, 23, 255)` | Barra lateral de navegação e agrupamento de menus. |
| `SURFACE_CARD` | `#0c121a` | `rgba(12, 18, 26, 240)` | Superfície padrão dos cards de métricas e painéis. |
| `SURFACE_CONSOLE` | `#06090e` | `rgba(6, 9, 14, 255)` | Fundo escurecido de alta legibilidade do terminal. |
| `SURFACE_ACTIVITY` | `#080c12` | `rgba(8, 12, 18, 255)` | Fundo do painel de atividade recente. |
| `BORDER_SUBTLE` | `#162230` | `rgba(22, 34, 48, 200)` | Bordas finas de 1.0px nos cards, divisores e janela. |
| `ACCENT_CYAN` | `#00e5ff` | `rgba(0, 229, 255, 255)` | Valores numéricos principais, sparklines, badges ativos. |
| `ACCENT_CYAN_GLOW` | `#22d3ee` | `rgba(34, 211, 238, 200)` | Destaques secundários e hover em links. |
| `STATE_ONLINE` | `#22c55e` | `rgba(34, 197, 94, 255)` | Badge online, sucesso em logs e status de servidor ativo. |
| `STATE_WARNING` | `#f59e0b` | `rgba(245, 158, 11, 255)` | Alertas, estados intermediários de boot e avisos em logs. |
| `STATE_ERROR` | `#ef4444` | `rgba(239, 68, 68, 255)` | Erros, falhas de validação e botão de encerramento/revogação. |
| `TEXT_PRIMARY` | `#f8fafc` | `rgba(248, 250, 252, 255)` | Títulos principais, valores de destaque e cabeçalhos. |
| `TEXT_SECONDARY` | `#cbd5e1` | `rgba(203, 213, 225, 255)` | Rótulos de dados, mensagens normais de log e corpo de texto. |
| `TEXT_MUTED` | `#64748b` | `rgba(100, 116, 139, 255)` | Subtítulos, timestamps e descrições auxiliares. |
| `TEXT_DIM` | `#94a3b8` | `rgba(148, 163, 184, 255)` | Rótulos de cards, ícones inativos e dicas de preenchimento. |

---

## 3. Tipografia e Escala Hierárquica

- **Família Padrão**: Sistema Proporcional Nativo (Segoe UI / SF Pro / Roboto / Sans-serif neutro).
- **Família Monospaçada**: Consolas / JetBrains Mono / Cascadia Code (uso exclusivo no Console de Execução).

| Nível Hierárquico | Tamanho | Peso | Cor | Contexto de Aplicação |
| :--- | :--- | :--- | :--- | :--- |
| **Título da Janela** | 12.5px | Semi-bold | `#cbd5e1` / `#00e5ff` | Barra superior (`AION CLASSIC / WEB PORT`). |
| **Título da Tela** | 22.0px | Bold | `#ffffff` | Cabeçalho principal (`Visão Geral do Servidor`). |
| **Subtítulo da Tela** | 12.0px | Regular | `#64748b` | Descrição de contexto sob o título principal. |
| **Hero Card — Título** | 22.0px | Bold Serif | `#f8fafc` | Inscrição `AION CLASSIC` no card de destaque. |
| **Hero Card — Subtítulo**| 12.5px | Regular | `#94a3b8` | `Controle do Servidor Web`. |
| **Métrica — Valor** | 23.0px | Bold | `#00e5ff` | Valores numéricos nos cards (`0.8%`, `79 MB`, `0.0 KB/s`). |
| **Métrica — Rótulo** | 12.0px | Regular | `#94a3b8` | Nome do indicador no topo do card (`Uso de CPU`). |
| **Menu Lateral** | 13.0px | Regular / Bold | `#94a3b8` / `#ffffff` | Itens de navegação da barra lateral. |
| **Console Monospaçado** | 11.5px | Monospace | `#64748b` / `#00e5ff` / `#cbd5e1` | Linhas de log com timestamp, tag e conteúdo. |
| **Badges de Status** | 10.5px | Bold | Adaptativo | Badges compactos com fundo translúcido (`PARADO`, `ONLINE`). |

---

## 4. Sistema Espacial e Dimensões

- **Dimensão Padrão da Janela**: `1024 x 640 pixels` (proporção de referência 16:10).
- **Dimensão Mínima Permitida**: `960 x 580 pixels`.
- **Raio de Arredondamento da Janela**: `10.0px` contínuo.
- **Raio de Arredondamento de Cards e Painéis**: `8.0px` a `10.0px`.
- **Raio de Arredondamento de Botões**: `6.0px` a `8.0px`.
- **Raio de Arredondamento de Badges e Tags**: `4.0px`.
- **Largura da Barra Lateral**: `175.0px` fixa.
- **Espaçamento entre Cards (Grid)**: `12.0px` a `14.0px`.
- **Margens Internas de Cards**: `14.0px` a `16.0px`.

---

## 5. Anatomia e Especificação dos Componentes

### 5.1 Barra Superior e Interação de Janela
- **Arrasto Nativo Confiável**: A barra superior (altura de 44px) é a região nativa primária de arrasto da janela pelo sistema operacional. Ao clicar e arrastar em áreas desprovidas de controles interativos, o evento `StartDrag` é despachado confiavelmente ao Windows via `is_decidedly_dragging()`.
- **Duplo Clique**: Alterna entre maximização e restauração do tamanho original da janela, sem interferência de jitter de ponteiro.
- **Logo Oficial**: Exibição do emblema oficial prateado do Aion Classic (`public/assets/logo.png`) em proporção 18x18px, seguido pelo texto estilizado `AION CLASSIC / WEB PORT`.
- **Controles de Janela**:
  - Minimizar (`—`): linha vetorial de 1.3px de espessura, ação de minimizar para a barra de tarefas.
  - Maximizar/Restaurar (`□`): quadrado vetorial de 1.2px de espessura, alterna estado maximizado.
  - Fechar (`✕`): cruz vetorial de 1.3px, exibe modal de confirmação de encerramento seguro.
  - Hover: Minimizar e Maximizar recebem realce translúcido escuro; Fechar recebe realce vermelho suave (`#b91c1c`).

### 5.2 Barra Lateral de Navegação
- Fundo escuro contínuo (`#0b1017`) com divisor vertical sutil (`#162230`) à direita.
- **Item Ativo**: Fundo realçado (`rgba(12, 28, 42, 240)`), barra de destaque vertical em ciano (`#00e5ff`, largura 3px) no extremo esquerdo, ícone em ciano e texto em branco destacado.
- **Item Inativo**: Fundo transparente, ícone e texto em cinza atenuado (`#94a3b8`), com realce sutil ao passar o cursor (*hover*).
- **Especificação de Ícones da Barra Lateral**:
  - **Visão Geral**: Duas janelas/camadas sobrepostas (*layers/dashboard*).
  - **Jogadores**: Silhueta humana com cabeça circular e arco de ombros aberto descendente.
  - **Rede**: Globo terrestre esférico aramado com linha do equador e elipse de meridiano.
  - **Segurança**: Escudo clássico com marca de verificação (*checkmark* `✓`) interna.
  - **Configurações**: Engrenagem mecânica com furo central e 6 dentes radiais.
- **Rodapé da Barra Lateral**: Unidade servidora de 3 gavetas com LED de status e identificação empilhada: `Node` / `produção` e `Porta` / `3000`.

### 5.3 Card Hero (Controle do Servidor)
- Fundo texturizado com a arte das ruínas clássicas com obelisco ciano brilhante (`hero_card_backdrop.png`).
- Borda sutil de 1px com canto arredondado de 12px.
- Título em caixa alta com serifa clássica `AION CLASSIC`.
- Botão primário estilizado de vidro escuro translúcido com ícone de energia vetorial ciano/verde (arco com abertura no topo e barra vertical centrada):
  - Estado Parado: `[ (⏻) Iniciar servidor ]`
  - Estado Transição: `[ (⏻) Iniciando... ]`
  - Estado Ativo: `[ (⏻) Parar servidor ]`
- Texto de suporte operacional inferior: `O servidor está parado no momento` ou `O servidor está ativo e operacional`.

### 5.4 Grid de Métricas 2x2
1. **Uso de CPU**: Ícone de chip vetorial com pinos, valor em ciano (medido genuinamente sem clamping artificial), seguido por gráfico de onda (*sparkline*) suave em ciano.
2. **Memória**: Ícone de módulo RAM vetorial com divisores, valor em ciano (consumo real em MB), seguido por barra de progresso horizontal fina em trilho escurecido.
3. **Jogadores Online**: Ícone de usuário vetorial, valor em ciano (sessões conectadas em tempo real), seguido por linha de acento horizontal ciano.
4. **Tráfego de Rede**: Ícone vetorial de setas horizontais opostas (`⇄`), valor em ciano (ex: `0.0 KB/s`), seguido por linha de acento horizontal ciano.

### 5.5 Console de Execução e Atividade Recente
- **Console de Execução**: Ícone `>_`, título, caixa de busca arredondada com ícone de lupa vetorial e placeholder `Filtrar registros...`, botão `Limpar`. Fundo `#06090e`, tipografia monospace limpa, com timestamps formatados em cinza atenuado (`18:36:54`), tags em ciano (`INFO`), verde (`SUCESSO`), âmbar (`AVISO`) ou vermelho (`ERRO`), e mensagens em cinza claro legível.
- **Atividade Recente**: Ícone de lista, título, link de navegação `Ver tudo >`. Lista com marcadores dinâmicos circulares em ciano exibindo os eventos mais recentes do servidor e tags de severidade à direita.

---

## 6. Regras Rígidas e Práticas Proibidas

1. **É PROIBIDO usar emojis em qualquer elemento**: Não utilize caracteres Unicode de emojis como 🚀, 🟢, ⚙️, 🖥️, 🔒, 👥, etc. Toda comunicação gráfica deve ser feita por ícones vetoriais desenhados com precisão.
2. **É PROIBIDO usar bordas brancas brilhantes ou traços espessos**: Bordas devem ser estritamente de 1.0px com tons escuros (`#162230`).
3. **É PROIBIDO o uso de caixas de formulário HTML retangulares cinzas genéricas**: Controles de entrada devem ter fundos escuros translúcidos, cantos arredondados sutis e bordas refinadas.
4. **É PROIBIDO manter textos de interface em inglês**: Qualquer texto visível ao usuário deve estar 100% em Português do Brasil natural e correto.
5. **É PROIBIDO alterar proporções ou composição**: A relação espacial entre sidebar, hero card, grade de métricas e console é fixa e autorizada.
6. **É PROIBIDO exibir métricas globais do sistema operacional ou dados forçados artificialmente**: CPU e RAM apresentados devem refletir rigorosamente o consumo do aplicativo Aion Classic Web Port (Launcher + processos filhos Node.js e Aion.bin), sendo expressamente proibido qualquer mascaramento artificial por clamp (`.min()` ou `.max()`).

---

## 7. Conformidade e Aplicação

Toda adição de novas telas, caixas de diálogo ou telas de gerenciamento deve:
1. Reutilizar as cores exatas descritas na Seção 2.
2. Manter a barra lateral de 175px com a mesma linguagem visual.
3. Posicionar títulos de tela na escala de 22px em branco com subtítulo de 12px em cinza.
4. Utilizar containers com fundo `#0c121a` e borda `#162230`.
5. Validar todas as interações de arrasto e preservação de controles funcionais.

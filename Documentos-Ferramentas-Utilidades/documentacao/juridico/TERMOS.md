# Termos de Uso — AION WEB ENGINE

Versão em inglês: [English version](./TERMOS.en.md)

> [!CAUTION]
> **ISENÇÃO DE SUPORTE ("COMO ESTÁ" / *AS-IS*):**  
> Nenhum suporte técnico individual é fornecido. O **AION WEB ENGINE** é disponibilizado estritamente **"COMO ESTÁ"**, apenas para **pesquisa técnica, preservação digital e testes de interoperabilidade**, com proibição absoluta de exploração comercial e estrita adesão à diretriz `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.

---

## 1. Fluxo de Conformidade

```mermaid
flowchart LR
    U["Pesquisador / Operador"] --> Q1{"Uso Estritamente<br/>Não Comercial?"}
    Q1 -->|"Não"| B1["USO PROIBIDO<br/>Violação da Licença de Pesquisa"]
    Q1 -->|"Sim"| Q2{"Zero Ativos no Git?<br/>(BYOC dev-only / Host Client)"}
    Q2 -->|"Não"| B2["VIOLAÇÃO DE ESCOPO<br/>Ativos Proprietários Fora do Repo"]
    Q2 -->|"Sim"| OK["Autorizado para Estudo Técnico<br/>e Interoperabilidade"]
```

## 2. Escopo Permitido vs Proibido

- **Permitido:** Estudo acadêmico/técnico de WASM, WebGPU/WebGL2 e arquitetura CryEngine; contribuições auditadas via Pull Request (`CONTRIBUTING.md`).
- **Proibido:** Comercialização, aluguel, assinaturas, lojas pagas ou redistribuição de pacotes `.pak`, `.dll` ou `Aion.bin` proprietários.
- **Natureza Não Oficial:** Projeto independente sem afiliação corporativa com NCSoft, Gameforge ou Crytek. BYOC aplica-se apenas durante o desenvolvimento; na operação final apenas o Host retém os arquivos do cliente enquanto o jogador acessa pela URL.
- **Comunidade Discord:** O canal oficial (`https://discord.gg/Sjdrsg3gcb`) inicia em modo somente leitura; contribuidores com PR aceito podem informar opcionalmente `Discord-User: @usuario` para liberação de escrita.

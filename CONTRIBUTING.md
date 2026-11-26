# Guia de Contribuição e Regras Explícitas de Pull Request — AION WEB ENGINE

<p align="center">
  <a href="./CONTRIBUTING.md"><img src="https://img.shields.io/badge/Idioma-Portugu%C3%AAs_Brasil_(Padr%C3%A3o)-10b981?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR Padrão" /></a>
  <a href="./docs/en/CONTRIBUTING.md"><img src="https://img.shields.io/badge/Language-English_(Optional)-3b82f6?style=for-the-badge&logo=markdown&logoColor=white" alt="EN Optional" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Pull_Requests-10_Regras_Obrigat%C3%B3rias-0ea5e9?style=flat-square&logo=github&logoColor=white" alt="10 Regras" />
  <img src="https://img.shields.io/badge/Suite_de_Testes-100%25_PASSED_Exigido-10b981?style=flat-square&logo=node.js&logoColor=white" alt="100% PASSED" />
  <img src="https://img.shields.io/badge/Docs-Sincroniza%C3%A7%C3%A3o_PT--BR_%2B_EN-6366f1?style=flat-square&logo=markdown&logoColor=white" alt="Bilingual Sync" />
  <img src="https://img.shields.io/badge/Visual-Zero_Emojis_%26_Zero_ASCII_Art-ef4444?style=flat-square" alt="Zero Emojis & Zero ASCII" />
  <img src="https://img.shields.io/badge/Commits-Regra_do_Commit_M%C3%ADnimo-f59e0b?style=flat-square" alt="Regra do Commit Mínimo" />
</p>

> [!CAUTION]
> **LEITURA OBRIGATÓRIA ANTES DE SUBMETER QUALQUER CÓDIGO OU PULL REQUEST:**  
> 1. **NENHUM SUPORTE OU AJUDA SERÁ CONCEDIDA:** O projeto é disponibilizado estritamente como é (*AS-IS*), para testes e estudos (consulte [`SUPPORT.md`](./SUPPORT.md)).  
> 2. **IDIOMA EXCLUSIVO DE CONTRIBUIÇÃO:** Somente interações, issues, commits e Pull Requests em **Português (Brasil)** serão aceitos. Contribuições em outros idiomas serão recusadas.  
> 3. **O AION WEB PORT É A REFERÊNCIA:** É estritamente proibido modificar a arquitetura principal do AION WEB PORT para adaptá-lo ao emulador particular de um usuário. Emuladores externos devem se adaptar à arquitetura de referência do Port.  
> 4. **REJEIÇÃO IMEDIATA DE PRs INCOMPLETOS:** Qualquer Pull Request enviado sem testes comprovados (`npm test` 100% aprovado), sem cumprir a **Regra do Commit Mínimo**, sem declarar o ambiente BYOC testado, contendo emojis/arte ASCII, ou sem informar o usuário do Discord no commit será **fechado e rejeitado imediatamente sem análise**.

---

## 1. Fluxo de Trabalho e Desbloqueio de Acesso no Discord

```mermaid
sequenceDiagram
    autonumber
    actor Dev as Colaborador
    participant Local as Ambiente Local (npm test)
    participant GH as GitHub (Pull Request)
    participant Maintainer as Mantenedor (@kamidaki)
    participant Discord as Servidor Discord Oficial

    Dev->>Local: Aplica menor alteração eficaz (Regra do Commit Mínimo)
    Dev->>Local: Executa npm test no terminal
    Local-->>Dev: Resultado: 100% SUITES PASSED
    Dev->>Local: Atualiza documentação correspondente em docs/
    Dev->>GH: Envia Commit em PT-BR com Discord-User no rodapé
    GH->>Maintainer: Aciona revisão obrigatória via CODEOWNERS
    alt PR Cumpre as 10 Regras Explícitas e Preserva a Arquitetura de Referência
        Maintainer->>GH: Aprova e realiza Merge na branch main
        Maintainer->>Discord: Libera permissão de escrita para o Discord-User
    else PR Viola regras, altera arquitetura para emulador particular ou falha nos testes
        Maintainer->>GH: Fecha e rejeita sumariamente o Pull Request
    end
```

---

## 2. As 10 Regras Explícitas de Pull Request

| # | Regra Obrigatória | Exigência Técnica de Auditoria |
| :---: | :--- | :--- |
| **01** | **Proibição Absoluta de Código Sem Teste** | É proibido enviar commits baseados em suposição. Todo PR deve comprovar aprovação total em `npm test`. |
| **02** | **O Port é a Referência de Arquitetura** | É expressamente vedado introduzir dependências ou descaracterizar a arquitetura do AION WEB PORT / AION WEB ENGINE para compatibilizá-lo com emuladores externos específicos. Servidores externos devem se adaptar ao Port. |
| **03** | **Idioma Exclusivo em Português** | Todas as interações técnicas, títulos de commits, comentários e descrições de PRs devem ser redigidos em Português do Brasil. |
| **04** | **Identificação do Usuário do Discord** | Inclua `Discord-User: @seu_usuario` no rodapé da mensagem do commit para autorização pós-*merge*. |
| **05** | **Escopo Atômico e Commit Mínimo** | Commits devem conter estritamente as menores alterações efetivas necessárias. Modificações especulativas, otimizações prematuras ou refatorações amplas são proibidas. |
| **06** | **Zero Caminhos Hardcoded e Zero Segredos** | É proibido inserir caminhos fixos (`C:\`, `D:\`) ou credenciais no código. Toda configuração deve ser gerenciada via `.env` a partir do template `.env.example`. |
| **07** | **Zero Emojis e Zero Arte ASCII** | Nunca utilize emojis nem blocos de arte ASCII em commits, PRs, comentários ou documentos. Utilize diagramas Mermaid e alertas GitHub. |
| **08** | **Documentação Modular em `docs/`** | A raiz deve conter estritamente os arquivos oficiais do GitHub e o Launcher compilado. Toda documentação deve ser posicionada em pastas modulares dentro de `docs/`. |
| **09** | **Integridade do Viewport Web** | É proibido injetar barras externas, poluição visual ou fundos azuis sobre o canvas de renderização WebGPU/WebGL2. |
| **10** | **Zero Ativos Proprietários (BYOC)** | Jamais adicione arquivos `.pak` do jogo base, `.dll` privadas, `Aion.bin`, emuladores ou bancos de dados locais. A única exceção é o pacote autorizado `z_UI_WebPort.pak`. |

---

## 3. Regra do Commit Mínimo

1. **Modificações Especulativas São Proibidas:** Não adicione código para cenários hipotéticos sem testes reais.
2. **Proibição de Rotatividade de Estilo (*Style Churn*):** Não reformate blocos de código não relacionados à sua modificação.
3. **Soluções Cirúrgicas:** Prefira implementações diretas e localizadas.
4. **Convenção de Commits:** Utilize Conventional Commits em português do Brasil(`feat:`, `fix:`, `perf:`, `docs:`, `test:`, `chore:`).

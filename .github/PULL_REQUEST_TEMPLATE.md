# Formulário Obrigatório de Submissão de Pull Request — AION WEB ENGINE

<p align="center">
  <img src="https://img.shields.io/badge/Pull_Request-Auditoria_T%C3%A9cnica_Obrigat%C3%B3ria-0ea5e9?style=for-the-badge&logo=github&logoColor=white" alt="Auditoria Técnica" />
  <img src="https://img.shields.io/badge/Suite_de_Testes-100%25_PASSED_Exigido-10b981?style=for-the-badge&logo=node.js&logoColor=white" alt="Tests Passed" />
  <img src="https://img.shields.io/badge/Idioma_Obrigat%C3%B3rio-Portugu%C3%AAs_Brasil-6366f1?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR Obrigatório" />
</p>

> [!CAUTION]
> **AVISO OBRIGATÓRIO ANTES DE SUBMETER ESTE PULL REQUEST:**  
> **1. NENHUM SUPORTE TÉCNICO SERÁ CONCEDIDO. O PROJETO É FORNECIDO "COMO É" (*AS-IS*).**  
> **2. IDIOMA EXCLUSIVO: TODAS AS INTERAÇÕES, COMMITS E PRS DEVEM SER EM PORTUGUÊS (BRASIL).**  
> **3. O PORT É A REFERÊNCIA: É ESTRITAMENTE PROIBIDO MODIFICAR A ARQUITETURA PRINCIPAL DO BROWSER PORT PARA ADAPTÁ-LO A EMULADORES PARTICULARES. EMULADORES EXTERNOS DEVEM SE ADAPTAR AO PORT.**  
> Pull Requests enviados sem testes reais comprovados (`npm test`), sem identificação de ambiente, com emojis/arte ASCII, ou contendo arquivos proprietários serão **FECHADOS E REJEITADOS IMEDIATAMENTE**.  
> Leia obrigatoriamente: **[Guia de Contribuição](../CONTRIBUTING.md)**.

---

## [01] Identificação do Colaborador (Acesso ao Discord)

- **Usuário do Discord (ex.: `@seu_usuario`):** ``
- **O usuário do Discord foi incluído no rodapé da mensagem do commit (`Discord-User: @seu_usuario`)?**
  - [ ] Sim, consta na mensagem do commit.

---

## [02] Especificações do Ambiente Testado (Modelo BYOC)

| Parâmetro de Validação | Valor Utilizado nos Testes |
| :--- | :--- |
| **Versão do Cliente Aion Testado** | Ex.: `Aion Classic 5.0 — 5.0.0.x` |
| **Arquitetura do Cliente** | `bin64` (x86_64) |
| **Versão / Revisão do Emulador Utilizado** | Ex.: `Aion Classic 5.0 — Java 21 / 25 LTS` |
| **Parâmetros de Teste Utilizados** | Ex.: `-lang:BRA -cc:2 -webPort` |

- **Validação de Ciclo de Vida:**
  - [ ] **Modo Desktop Normal:** Janela convencional e saída padrão do Windows preservadas.
  - [ ] **Modo WebPort (`-webPort`):** Janela offscreen e intercepção de encerramento do hospedeiro compartilhada validadas.

---

## [03] Descrição Técnica das Alterações

- **Escopo afetado (`server/`, `launcher/`, `public/`, `tests/`, `docs/`):**
- **Resumo técnico da implementação ou correção:**

---

## [04] Comprovação de Testes Automatizados (`npm test`)

> [!IMPORTANT]
> Cole abaixo a saída completa da execução de `npm test` comprovando 100% dos testes aprovados:

```powershell
# Cole aqui a saída completa de npm test
```

---

## [05] Checklist de Conformidade Arquitetural

- [ ] **Regra 1 (Testes Reais):** Executei `npm test` e todos os testes passaram sem erros.
- [ ] **Regra 2 (Idioma Oficial):** Mensagem de commit, descrição do PR e documentação estão em Português Brasil.
- [ ] **Regra 3 (O Port é a Referência):** A alteração não introduz dependências ou quebras para acomodar emuladores particulares de terceiros.
- [ ] **Regra 4 (Identificação Discord):** Incluí `Discord-User: @seu_usuario` na mensagem do commit.
- [ ] **Regra 5 (Zero Caminhos Hardcoded / Segredos):** Não incluí caminhos locais (`C:\`, `D:\`), tokens, chaves ou senhas no código. Todas as configurações usam `.env.example`.
- [ ] **Regra 6 (Zero Emojis e Zero Arte ASCII):** Nenhum emoji ou caractere visual foi incluído no código ou nos commits.
- [ ] **Regra 7 (Documentação Sincronizada):** Documentações técnicas foram atualizadas em suas respectivas pastas dentro de `docs/`.
- [ ] **Regra 8 (Zero Ativos Proprietários):** Nenhum arquivo `.pak`, `.dll` privada, `Aion.bin` ou binário proprietário do jogo foi incluído no commit.

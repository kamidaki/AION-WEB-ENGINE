# Termos de Uso — AION WEB ENGINE

<p align="center">
  <a href="./TERMS.md"><img src="https://img.shields.io/badge/Idioma-Portugu%C3%AAs_Brasil_(Padr%C3%A3o)-10b981?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR Padrão" /></a>
  <a href="../en/legal/TERMS.md"><img src="https://img.shields.io/badge/Language-English_(Optional)-3b82f6?style=for-the-badge&logo=markdown&logoColor=white" alt="EN Optional" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Conformidade-Estudo_N%C3%A3o_Comercial-0ea5e9?style=flat-square&logo=github&logoColor=white" alt="Estudo Não Comercial" />
  <img src="https://img.shields.io/badge/Garantia-COMO_%C3%89_(AS--IS)-f59e0b?style=flat-square" alt="Como É" />
  <img src="https://img.shields.io/badge/Suporte_T%C3%A9cnico-NENHUM_SUPORTE-dc2626?style=flat-square" alt="Nenhum Suporte" />
  <img src="https://img.shields.io/badge/Discord-Acesso_Restrito_por_PR-5865F2?style=flat-square&logo=discord&logoColor=white" alt="Discord" />
</p>

> [!CAUTION]
> **DECLARAÇÃO DE ZERO SUPORTE E FORNECIMENTO "COMO É" (*AS-IS*):**  
> **NENHUM SUPORTE OU AJUDA TÉCNICA SERÁ CONCEDIDA.** O projeto **AION WEB ENGINE** é fornecido estritamente no estado em que se encontra (*AS-IS*), exclusivamente para **testes e estudos técnicos de interoperabilidade e preservação de software**. Não se trata de um produto comercial nem de um ambiente de desenvolvimento contínuo com atendimento ao usuário.

<p align="center">
  <img src="../../assets/svg/divider.svg" alt="Divider" width="100%" />
</p>

## 1. Aceitação Integral dos Termos

Ao clonar, visualizar, bifurcar (*fork*), compilar, executar ou interagir com qualquer arquivo do repositório oficial **[AION WEB ENGINE](https://github.com/kamidaki/AION-WEB-ENGINE)** ou com sua comunidade oficial no Discord (**[https://discord.gg/Sjdrsg3gcb](https://discord.gg/Sjdrsg3gcb)**), você declara ter lido, compreendido e aceitado integralmente estes **Termos de Uso**, a **[Política de Privacidade](./PRIVACY.md)** e os **[Termos Gerais e Conformidade Jurídica](./DISCLAIMER.md)**.

```mermaid
%%{init: {'theme': 'dark', 'themeVariables': { 'primaryColor': '#0f172a', 'primaryTextColor': '#f8fafc', 'primaryBorderColor': '#38bdf8', 'lineColor': '#38bdf8'}}}%%
flowchart LR
    U["Pesquisador / Usuário"] --> Q1{"Finalidade Estritamente<br/>Educacional e Não Comercial?"}
    Q1 -->|"Não"| B1["USO PROIBIDO<br/>Violação dos Termos de Uso"]
    Q1 -->|"Sim"| Q2{"Possui Cópia Legítima<br/>do Cliente Local (BYOC)?"}
    Q2 -->|"Não"| B2["EXECUÇÃO IMPOSSÍVEL<br/>Repositório Não Inclui Ativos"]
    Q2 -->|"Sim"| Q3{"Aceita Cláusula AS-IS<br/>(Zero Suporte Técnico)?"}
    Q3 -->|"Não"| B3["NÃO UTILIZE O PROJETO"]
    Q3 -->|"Sim"| OK["Uso Autorizado para<br/>Pesquisa e Interoperabilidade"]
```

---

## 2. Natureza Experimental, Não Oficial e Estritamente Educacional

1. **Projeto Independente de Pesquisa:** O **AION WEB ENGINE** é um estudo técnico independente voltado à engenharia de sistemas, compilação cruzada **WebAssembly (Wasm)**, renderização **WebGL 2.0** e isolamento de múltiplos processos de clientes legados baseados em *CryEngine 1.x (`bin64`)*.
2. **Ausência de Vínculo Corporativo:** Este projeto **não é oficial** e não possui qualquer vínculo societário, comercial, contratual ou de endosso com a **NCSoft Corporation**, **Gameforge 4D GmbH**, **Crytek GmbH** ou quaisquer de suas subsidiárias.
3. **Referência ao Portal Demonstrativo do Grupo:** O endereço **[https://aionlostacademy.com/](https://aionlostacademy.com/)** citado na documentação refere-se a um site do grupo contendo uma versão web demonstrativa disponível para execução direta no navegador, não constituindo portal de venda ou comercialização desta ferramenta.

---

## 3. Proibição Absoluta de Uso Comercial

> [!WARNING]
> **É TERMINANTEMENTE PROIBIDO UTILIZAR ESTE PROJETO PARA FINS COMERCIAIS.**  
> Qualquer tentativa de comercialização viola frontalmente a licença de pesquisa deste repositório e sujeita o infrator às medidas legais cabíveis pelos titulares de propriedade intelectual.

| Conduta / Modalidade | Status Jurídico | Descrição |
| :--- | :---: | :--- |
| **Estudo Acadêmico e Pesquisa de Portabilidade Wasm/WebGL2** | ![Permitido](https://img.shields.io/badge/PERMITIDO-10b981?style=flat-square) | Execução em laboratório próprio para análise de desempenho, gráficos e protocolos. |
| **Contribuições Técnicas Abertas via Pull Request Auditado** | ![Permitido](https://img.shields.io/badge/PERMITIDO-10b981?style=flat-square) | Envio de correções documentadas e testadas conforme o [Guia de Contribuição](../../CONTRIBUTING.md). |
| **Venda, Licenciamento, Aluguel ou Assinatura da Engine** | ![Proibido](https://img.shields.io/badge/PROIBIDO-ef4444?style=flat-square) | Cobrança direta ou indireta pelo uso do código, binários `.wasm` ou painel `Aion Cloud Manager`. |
| **Monetização de Servidores (*Cash Shop*, VIP, Doações Vinculadas)** | ![Proibido](https://img.shields.io/badge/PROIBIDO-ef4444?style=flat-square) | Exploração financeira de qualquer infraestrutura que utilize este código-fonte. |
| **Redistribuição Combinada com Arquivos `.pak` ou `.dll` Originais** | ![Proibido](https://img.shields.io/badge/PROIBIDO-ef4444?style=flat-square) | Violação da política *Bring Your Own Client (BYOC)* e das normas de direitos autorais. |

---

## 4. Política *Bring Your Own Client (BYOC)* e Ausência de Ativos Proprietários

Seguindo o padrão consolidado por projetos históricos de código aberto no GitHub (*OpenMW*, *DevilutionX*, *OpenRCT2*, *Ship of Harkinian*):

- Este repositório **não fornece, não hospeda e não distribui** arquivos `.pak`, texturas `.dds` proprietárias soltas, malhas `.cgf`, trilhas sonoras ou binários originais (`Aion.bin`, `Game.dll`, `CrySystem.dll`, `CryPhysics.dll`).
- Para executar ou testar a camada de interoperabilidade localmente, o pesquisador deve possuir uma cópia legítima do cliente original em seu próprio ambiente local.

---

## 5. Governança de Acesso ao Discord e Regra de Desbloqueio por Contribuição

<p align="center">
  <img src="../../assets/svg/discord-gate.svg" alt="Fluxo de Desbloqueio do Discord" width="100%" />
</p>

> [!IMPORTANT]
> **BLOQUEIO PADRÃO DOS CANAIS DE BATE-PAPO NO DISCORD:**  
> Todos os novos integrantes que ingressam no servidor oficial do Discord (**[https://discord.gg/Sjdrsg3gcb](https://discord.gg/Sjdrsg3gcb)**) permanecem com o envio de mensagens **bloqueado por padrão** (modo somente leitura).

Para obter autorização de escrita nos canais técnicos do Discord:
1. O colaborador deve submeter uma **contribuição técnica real, testada e comprovada** via Pull Request no repositório oficial do GitHub, cumprindo todas as regras do **[Guia de Contribuição](../../CONTRIBUTING.md)**.
2. O colaborador **deve obrigatoriamente informar seu usuário do Discord na mensagem do commit e na descrição do Pull Request** (`Discord-User: @seu_usuario`).
3. Somente após a revisão técnica e aprovação (*merge*) do Pull Request pelo mantenedor a permissão de bate-papo será liberada no Discord.

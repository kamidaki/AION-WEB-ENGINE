# Governança e Regras da Comunidade — AION WEB ENGINE

Este documento define as diretrizes de governança, tomada de decisão técnica e regras de convivência da comunidade **AION WEB ENGINE**.

---

## 1. Princípios de Governança

1. **Arquitetura Imutável e 100% Web:** O AION WEB ENGINE é um motor de referência em WebAssembly + WebGPU/WebGL2. Emuladores externos devem se adaptar ao motor, mantendo a integridade arquitetural do projeto. Diretriz absoluta: `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.
2. **Escopo do BYOC e Fases Oficiais:** O modelo BYOC aplica-se **apenas durante o desenvolvimento** (zero ativos proprietários no Git). A evolução institucional segue: `1 - Fazer a portabilidade web funcionar 100%`; `2 - Modificar para que só o HOST precise do CLIENT`; `3 - Garantir que o jogador final só precisará acessar a URL para jogar.`; `4 - Garantir que o web port esteja funcionando normalmente como mmorpg, igual era no cryengine windows, só que 100% no navegador`.
3. **Idioma Padrão em Português e Validação Proporcional:** Todas as interações oficiais são conduzidas em Português do Brasil. Pull Requests simples de documentação (`docs-only`, incluindo correção de uma única palavra) têm via rápida (*Fast-Track*) e aprovação automatizada pelo Bot Revisor, sem burocracia de testes pesados; Pull Requests de código passam pela suíte `npm test`.
4. **Decisão por Evidência Técnica:** Decisões arquiteturais são tomadas com base em dados reproduzíveis, testes automatizados e evidências de engenharia reversa.

---

## 2. Acesso à Comunidade no Discord

O servidor oficial no Discord adota uma política de **Acesso Técnico por Contribuição**:
- Canais de bate-papo técnico permanecem em modo de leitura para novos membros.
- Caso deseje o desbloqueio de escrita após aprovar um Pull Request no repositório oficial, informe opcionalmente o usuário do Discord no commit ou descrição do PR (`Discord-User: @seu_usuario`).

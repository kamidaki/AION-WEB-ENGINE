# Termos Gerais e Conformidade Jurídica — AION WEB ENGINE

<p align="center">
  <a href="./DISCLAIMER.md"><img src="https://img.shields.io/badge/Idioma-Portugu%C3%AAs_Brasil_(Padr%C3%A3o)-10b981?style=for-the-badge&logo=markdown&logoColor=white" alt="PT-BR Padrão" /></a>
  <a href="../en/legal/DISCLAIMER.md"><img src="https://img.shields.io/badge/Language-English_(Optional)-3b82f6?style=for-the-badge&logo=markdown&logoColor=white" alt="EN Optional" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Doutrina-Clean--Room_%26_BYOC-10b981?style=flat-square" alt="Clean-Room BYOC" />
  <img src="https://img.shields.io/badge/Brasil-Lei_n%C2%BA_9.609%2F98_Art._6%C2%BA-0ea5e9?style=flat-square" alt="Lei de Software" />
  <img src="https://img.shields.io/badge/União_Europeia-Diretiva_2009%2F24%2FCE_Art._6%C2%BA-6366f1?style=flat-square" alt="EU Directive" />
  <img src="https://img.shields.io/badge/EUA-17_U.S.C._%C2%A7_1201(f)_DMCA-8b5cf6?style=flat-square" alt="DMCA 1201(f)" />
</p>

> [!IMPORTANT]
> **ENQUADRAMENTO JURÍDICO DE INTEROPERABILIDADE E SALA LIMPA (*CLEAN-ROOM*):**  
> O **AION WEB ENGINE** é uma plataforma experimental de pesquisa em interoperabilidade de sistemas e preservação digital. Este repositório contém exclusivamente código de adaptação multi-plataforma, ferramentas de inspeção estática somente leitura e gerenciadores de infraestrutura, **sem jamais hospedar ou redistribuir binários ou ativos proprietários de terceiros**.
> - **Diretriz Permanente:** `"NUNCA REALIZAR, NUNCA COGITAR, NUNCA PENSAR EM STREAM DO JOGO"`.
> - **Escopo do BYOC e Fases Oficiais:** O modelo BYOC (*Bring Your Own Client*) aplica-se **apenas durante o desenvolvimento** (mantendo zero arquivos proprietários no repositório Git). O ciclo de evolução do projeto compreende: `1 - Fazer a portabilidade web funcionar 100%`; `2 - Modificar para que só o HOST precise do CLIENT`; `3 - Garantir que o jogador final só precisará acessar a URL para jogar.`; `4 - Garantir que o web port esteja funcionando normalmente como mmorpg, igual era no cryengine windows, só que 100% no navegador` (todos os jogadores abrem apenas a URL para jogar, e o Host Web Port realiza o gerenciamento de sessões para cada navegador remoto).

<p align="center">
  <img src="../../assets/svg/divider.svg" alt="Divider" width="100%" />
</p>

## 1. Base Legal Internacional para Estudo de Interoperabilidade

A pesquisa de interoperabilidade técnica e a criação de camadas de compatibilidade para execução de software legado em novas plataformas (como navegadores modernos via WebAssembly) possuem amparo expresso na legislação brasileira e internacional:

```mermaid
%%{init: {'theme': 'dark', 'themeVariables': { 'primaryColor': '#0f172a', 'primaryTextColor': '#f8fafc', 'primaryBorderColor': '#6366f1', 'lineColor': '#38bdf8'}}}%%
flowchart TD
    Root["Fundamentação Jurídica do AION WEB ENGINE<br/>(Pesquisa de Interoperabilidade Não Comercial)"]
    BR["BRASIL<br/>Lei Federal nº 9.609/1998 (Art. 6º, II e III)<br/>Lei nº 9.610/1998 (Uso Científico/Educacional)"]
    EU["UNIÃO EUROPEIA<br/>Diretiva 2009/24/CE (Art. 5º, nº 3 e Art. 6º)<br/>Exceção Legal para Interoperabilidade"]
    US["ESTADOS UNIDOS<br/>17 U.S.C. § 1201(f) (DMCA Interoperability)<br/>17 U.S.C. § 107 (Fair Use — Sega v. Accolade / Sony v. Connectix)"]
    BYOC["ZERO ATIVOS NO REPOSITÓRIO GIT<br/>BYOC apenas no desenvolvimento; Cliente exclusivo no Host na Fase 2+"]

    Root --> BR
    Root --> EU
    Root --> US
    BR --> BYOC
    EU --> BYOC
    US --> BYOC
```

### 1.1 Legislação Aplicável por Jurisdição

| Jurisdição | Diploma Legal | Dispositivo e Escopo de Proteção |
| :--- | :--- | :--- |
| **Brasil** | **Lei nº 9.609/1998 (Lei do Software)** | **Art. 6º, incisos II e III:** Não constituem ofensa aos direitos do titular de programa de computador a integração de um programa, mantendo-se suas características essenciais, a um sistema aplicativo ou operacional, tecnicamente indispensável às necessidades do usuário, desde que para uso exclusivo de quem a promoveu, bem como a ocorrência de semelhança de programa a outro preexistente quando decorrente das características funcionais de sua aplicação ou de exigências técnicas de interoperabilidade. |
| **União Europeia** | **Diretiva 2009/24/CE do Parlamento Europeu** | **Art. 5º (nº 3) e Art. 6º:** Autoriza a observação, o estudo, o ensaio do funcionamento do programa e a obtenção das informações necessárias à interoperabilidade de um programa de computador criado de forma independente com outros programas. |
| **Estados Unidos** | **17 U.S.C. § 1201(f) (DMCA) e § 107 (Fair Use)** | **§ 1201(f) (*Reverse Engineering for Interoperability*):** Permite identificar e analisar os elementos de um programa necessários para alcançar a interoperabilidade de um programa criado de forma independente, conforme ratificado pela jurisprudência histórica (*Sega Enterprises Ltd. v. Accolade, Inc.*, 977 F.2d 1510; *Sony Computer Entertainment, Inc. v. Connectix Corp.*, 203 F.3d 596). |

---

## 2. Precedentes de Projetos de Portabilidade *Clean-Room* no GitHub

O modelo operacional e jurídico do **AION WEB ENGINE** segue exatamente as mesmas diretrizes adotadas por projetos de código aberto mundialmente reconhecidos e hospedados no GitHub:

| Projeto de Referência | Motor / Jogo Alvo | Modelo Legal Adotado | Paralelo com o AION WEB ENGINE |
| :--- | :--- | :--- | :--- |
| **OpenMW** | *The Elder Scrolls III: Morrowind* | Reimplementação de motor *clean-room* + BYOC | Exige os arquivos de dados originais do usuário; zero ativos no repositório. |
| **DevilutionX** | *Diablo I* | Portabilidade multi-plataforma + BYOC | Fornece apenas o motor portado; exige o arquivo `DIABDAT.MPQ` legítimo do usuário. |
| **OpenRCT2** | *RollerCoaster Tycoon 2* | Camada de interoperabilidade moderna + BYOC | Não distribui texturas nem sons originais; opera somente sobre instalação local. |
| **Ship of Harkinian** | *The Legend of Zelda: Ocarina of Time* | Portabilidade nativa com verificação de hash | Valida o hash criptográfico da ROM/cliente local do usuário sem distribuí-la. |

---

## 3. Auditoria de Exclusão de Ativos Proprietários (`.gitignore`)

> [!CAUTION]
> **GARANTIA DE REPOSITÓRIO LIMPO:**  
> O arquivo [`.gitignore`](../../.gitignore) na raiz do projeto bloqueia tecnicamente a adição acidental de qualquer arquivo protegido por direitos autorais (`*.pak`, `Aion.bin`, `Aion.exe`, `*.dll`, `*.lib`, `*.pdb`, `Data/`, `Levels/`, `Textures/`, `Sounds/`, `Objects/`, `L10N/`).

---

## 4. Diretrizes de Propriedade Intelectual e Contato para Notificações (DMCA)

- Todas as marcas registradas mencionadas de forma meramente nominativa e descritiva (*Aion*, *NCSoft*, *Gameforge*, *CryEngine*, *Crytek*, *WebAssembly*, *WebGL*) pertencem aos seus respectivos titulares.
- Caso qualquer titular de direitos identifique algum arquivo que considere inadequado neste repositório de pesquisa, poderá abrir uma notificação formal diretamente via *Issue* administrativa no GitHub para verificação e remoção imediata.

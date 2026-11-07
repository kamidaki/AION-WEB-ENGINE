# Perfis de Compatibilidade de Clientes e Parâmetros de Localização — AION WEB ENGINE

Este documento orienta operadores e mantenedores sobre como identificar o perfil do cliente Aion Classic utilizado e como configurar os parâmetros de inicialização de acordo com o modelo BYOC (*Bring Your Own Client*).

---

## 1. Identificação do Cliente e Idiomas Suportados

Clientes Aion Classic possuem arquivos de localização armazenados no diretório `L10N/` da instalação do jogo.

### 1.1 Diferença entre Ambiente Interno e Clientes Externos

- **Ambiente Interno:** Nosso ambiente de desenvolvimento utiliza a localização customizada em Português do Brasil:  
  `-lang:BRA` (com a pasta `L10N/BRA` presente no cliente interno).
- **Clientes Externos / Oficiais:** Clientes distribuídos internacionalmente geralmente contêm localizações em Inglês (`ENG` ou `ENU`), Alemão (`DEU`) ou Francês (`FRA`).

> [!IMPORTANT]
> **NÃO OBRIGUE O USO DE `-lang:BRA` EM CLIENTES EXTERNOS.**  
> O AION WEB ENGINE suporta qualquer parâmetro de localização válido suportado pelo binário do seu cliente. Se o seu cliente não possui a pasta `L10N/BRA`, a inicialização com `-lang:BRA` resultará em erro de carregamento de strings ou encerramento do `Aion.bin`.

### 1.2 Como Verificar os Idiomas Disponíveis no Seu Cliente

1. Abra a pasta raiz de instalação do seu cliente Aion Classic.
2. Navegue até a subpasta `L10N/`.
3. Verifique os nomes das subpastas existentes:
   - `L10N\ENG` ou `L10N\ENU` -> Configure `AION_LANG_PARAM=-lang:ENG` (ou `-lang:ENU`).
   - `L10N\BRA` -> Configure `AION_LANG_PARAM=-lang:BRA`.
   - `L10N\DEU` -> Configure `AION_LANG_PARAM=-lang:DEU`.
   - `L10N\FRA` -> Configure `AION_LANG_PARAM=-lang:FRA`.

---

## 2. Linha de Comando de Inicialização (`AION_BIN_START_COMMAND`)

A inicialização do binário do jogo em modo de portabilidade web exige o argumento obrigatório `-webPort`:

```text
bin64\Aion.bin -ip:<IP_DO_SERVIDOR> -port:<PORTA_LOGIN> -lang:<IDIOMA> -cc:2 -dss -dce -probability -multithread -webPort
```

### Exemplos Práticos:

#### Exemplo A — Cliente Internacional Padrão em Inglês:
```ini
AION_LANG_PARAM=-lang:ENG
AION_BIN_START_COMMAND=bin64\Aion.bin -ip:127.0.0.1 -port:2106 -lang:ENG -cc:2 -dss -dce -probability -multithread -webPort
```

#### Exemplo B — Cliente com Localização Brasileira (Ambiente Interno):
```ini
AION_LANG_PARAM=-lang:BRA
AION_BIN_START_COMMAND=bin64\Aion.bin -ip:127.0.0.1 -port:2106 -lang:BRA -cc:2 -dss -dce -probability -multithread -webPort
```

---

## 3. Matriz de Compatibilidade de Clientes

| Versão do Cliente | Arquitetura | Binário Principal | Suporte WebPort |
| :--- | :---: | :---: | :---: |
| **Aion Classic 5.0 (EU / NA)** | 64-bit AMD64 | `bin64\Aion.bin` | Totalmente Compatível |
| **Aion Classic 4.8** | 64-bit AMD64 | `bin64\Aion.bin` | Totalmente Compatível |
| **Aion Classic 2.7** | 32-bit / 64-bit | `bin64\Aion.bin` ou `bin32\Aion.bin` | Compatível via hooks da `version.dll` |

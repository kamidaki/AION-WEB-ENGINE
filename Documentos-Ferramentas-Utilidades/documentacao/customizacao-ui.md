# Pacote de Customização UI WebPort (`z_UI_WebPort.pak`)

Versão em inglês: [English version](./customizacao-ui.en.md)

---

## 1. Propósito e Pipeline

O utilitário [`customize_ui.py`](../ferramentas/customizacao-ui/customize_ui.py) e o pacote compilado [`z_UI_WebPort.pak`](../ferramentas/customizacao-ui/z_UI_WebPort.pak) ajustam telas de seleção de servidor/personagem (`ui_serverselect.xml`, encoding UTF-16 com validação XML estrita) para operar limpo em viewport navegador (container expandido sem scroll interno, remoção de ações de saída Win32 `quit_login`).

## 2. Verificação de Integridade (`SHA-256`)

- **Arquivo:** `Documentos-Ferramentas-Utilidades/ferramentas/customizacao-ui/z_UI_WebPort.pak`
- **SHA-256 Esperado:** `2620E7A845B555F82FC06C32F1B5D48C544D05C357BBF7FFDA5A53A43410C1CC`

```powershell
Get-FileHash -Path ".\Documentos-Ferramentas-Utilidades\ferramentas\customizacao-ui\z_UI_WebPort.pak" -Algorithm SHA256
```

Em execução no Host Web Port, copie este arquivo para `<AION_CLIENT_PATH>\l10n\BRA\Data\z_UI_WebPort.pak` caso utilize o conjunto visual estendido correspondente.

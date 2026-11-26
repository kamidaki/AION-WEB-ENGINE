# Compatibility Profiles (Reoriented)

> [!NOTE]
> The canonical compatibility matrix for AION Classic 5.0 (`.pak`, `.cgf`, `.caf`, `.dds`, `.h32`, XML, PE binaries) is maintained in [aion-client-compatibility.md](../aion-client-compatibility.md).

Previous host-process profile detection (`server/ClientProfileDetector.js` spawning `Aion.bin` or `LostAcademy.bin`) is classified as **`OBSOLETO`** for target browser-native execution. Browser asset loading reads AION Classic 5.0 `.pak` archives directly via CryPak/Web VFS in WebAssembly.

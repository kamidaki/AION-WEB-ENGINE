# engine/cmake/EngineSources.cmake
# Domain-organized C++ source registry and include directories for the AION CryEngine WASM core.

set(AION_ENGINE_SRC_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/src")

set(AION_ENGINE_INCLUDE_DIRS
  "${CMAKE_CURRENT_SOURCE_DIR}/pal"
  "${AION_ENGINE_SRC_ROOT}"
  "${AION_ENGINE_SRC_ROOT}/core"
  "${AION_ENGINE_SRC_ROOT}/graphics"
  "${AION_ENGINE_SRC_ROOT}/animation"
  "${AION_ENGINE_SRC_ROOT}/physics"
  "${AION_ENGINE_SRC_ROOT}/data"
  "${AION_ENGINE_SRC_ROOT}/media"
  "${AION_ENGINE_SRC_ROOT}/net"
  "${AION_ENGINE_SRC_ROOT}/exports"
)

set(CRYENGINE_WASM_SOURCES
  # Native Cry3DEngine CGF/Node/Helper/Light/File base units
  "${CRY3D_DIR}/Geom.cpp"
  "${CRY3D_DIR}/Node.cpp"
  "${CRY3D_DIR}/Helper.cpp"
  "${CRY3D_DIR}/Light.cpp"
  "${CRY3D_DIR}/File.cpp"

  # Domain: core (Web PAL runtime + PAK VFS)
  "${AION_ENGINE_SRC_ROOT}/core/WebSystemPal.cpp"
  "${AION_ENGINE_SRC_ROOT}/core/WebPakVfs.cpp"

  # Domain: graphics (CGF/MTL, DDS BCn, Terrain H32)
  "${AION_ENGINE_SRC_ROOT}/graphics/CryStaticModelAion.cpp"
  "${AION_ENGINE_SRC_ROOT}/graphics/DdsDecoder.cpp"
  "${AION_ENGINE_SRC_ROOT}/graphics/TerrainH32.cpp"

  # Domain: animation (Skeleton, CAF/CAL/CGA, GPU/CPU Skinning)
  "${AION_ENGINE_SRC_ROOT}/animation/CryAnimationMath.cpp"
  "${AION_ENGINE_SRC_ROOT}/animation/CryAnimationLoaders.cpp"
  "${AION_ENGINE_SRC_ROOT}/animation/CryAnimationRuntime.cpp"

  # Domain: physics (CryPhysics world, PE_LIVING, brush.lst / objects.lst)
  "${AION_ENGINE_SRC_ROOT}/physics/CryPhysicsSceneAion.cpp"
  "${AION_ENGINE_SRC_ROOT}/physics/BrushSceneLoader.cpp"

  # Domain: data (Binary XML 0x80, HTML 0x81, ClientCatalogs ACLG v2, Paths & Chains)
  "${AION_ENGINE_SRC_ROOT}/data/AionXmlCodec.cpp"
  "${AION_ENGINE_SRC_ROOT}/data/AionXmlCatalogStream.cpp"
  "${AION_ENGINE_SRC_ROOT}/data/AionXmlHtmlStream.cpp"
  "${AION_ENGINE_SRC_ROOT}/data/ClientCatalogsAion.cpp"
  "${AION_ENGINE_SRC_ROOT}/data/ClientCatalogsBlob.cpp"
  "${AION_ENGINE_SRC_ROOT}/data/PathAndSkillAion.cpp"

  # Domain: media (FreeType Font, Input, ADPCM/Ogg Sound, Lua 4.1 Script, CryMovie)
  "${AION_ENGINE_SRC_ROOT}/media/CryFontAion.cpp"
  "${AION_ENGINE_SRC_ROOT}/media/CryInputAion.cpp"
  "${AION_ENGINE_SRC_ROOT}/media/CrySoundAion.cpp"
  "${AION_ENGINE_SRC_ROOT}/media/CryScriptAion.cpp"
  "${AION_ENGINE_SRC_ROOT}/media/CryMovieAion.cpp"

  # Domain: net (Classic 5.0 Crypto, Login, GameServer RX/TX, ChatServer, Entity Snapshots)
  "${AION_ENGINE_SRC_ROOT}/net/AionNetCrypto.cpp"
  "${AION_ENGINE_SRC_ROOT}/net/AionNetLogin.cpp"
  "${AION_ENGINE_SRC_ROOT}/net/AionNetGameAuthWorld.cpp"
  "${AION_ENGINE_SRC_ROOT}/net/AionNetGameGameplay.cpp"
  "${AION_ENGINE_SRC_ROOT}/net/AionNetGameSocial.cpp"
  "${AION_ENGINE_SRC_ROOT}/net/AionNetGameBuilders.cpp"
  "${AION_ENGINE_SRC_ROOT}/net/AionNetChat.cpp"

  # Domain: exports (374 extern "C" WASM ABI entrypoints by subsystem)
  "${AION_ENGINE_SRC_ROOT}/exports/WasmExportsCoreVfs.cpp"
  "${AION_ENGINE_SRC_ROOT}/exports/WasmExportsGraphics.cpp"
  "${AION_ENGINE_SRC_ROOT}/exports/WasmExportsAnimPhysics.cpp"
  "${AION_ENGINE_SRC_ROOT}/exports/WasmExportsMediaScript.cpp"
  "${AION_ENGINE_SRC_ROOT}/exports/WasmExportsDataCatalog.cpp"
  "${AION_ENGINE_SRC_ROOT}/exports/WasmExportsNet.cpp"
)

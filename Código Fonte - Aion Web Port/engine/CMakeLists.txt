cmake_minimum_required(VERSION 3.20)
project(aion_cryengine_wasm LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 14)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# Authentic CryEngine C/C++ source tree reference
set(CRYENGINE_SRC_ROOT "D:/AION CLASSIC 5.0 - EMULADOR/Ferramentas e Documentos/Códigos bin64" CACHE PATH "Path to reconstructed CryEngine C/C++ modules")
set(CRYSYSTEM_DIR "${CRYENGINE_SRC_ROOT}/Código Fonte - Crysystem.dll")
set(CRY3D_DIR "${CRYENGINE_SRC_ROOT}/Código Fonte - Cry3DEngine.dll")
set(CRYPHYS_DIR "${CRYENGINE_SRC_ROOT}/Código Fonte - CryPhysics.dll")
set(CRYANIM_DIR "${CRYENGINE_SRC_ROOT}/Código Fonte - CryAnimation.dll")
set(CRYENT_DIR "${CRYENGINE_SRC_ROOT}/Código Fonte - CryEntitySystem.dll")
set(CRYFONT_DIR "${CRYENGINE_SRC_ROOT}/Código Fonte - CryFont.dll")
set(CRYSCRIPT_DIR "${CRYENGINE_SRC_ROOT}/Código Fonte - CryScriptSystem.dll")

set(CRY_COMMON_COMPILE_OPTS
  -O3
  -flto
  -msimd128
  -fno-strict-aliasing
  $<$<COMPILE_LANGUAGE:CXX>:-fdelayed-template-parsing>
  -Wno-writable-strings
  -Wno-deprecated-declarations
  -Wno-inconsistent-missing-override
  -Wno-ignored-attributes
  -Wno-pragma-pack
  -Wno-deprecated-non-prototype
  -Wno-nonportable-include-path
  -Wno-macro-redefined
  -Wno-c++11-narrowing
  -Wno-unknown-pragmas
  -Wno-parentheses
  -Wno-dangling-else
  -Wno-switch
  -Wno-address-of-temporary
)

# Modular CMake staging & sub-library definitions
include("${CMAKE_CURRENT_SOURCE_DIR}/cmake/StageCryCommon.cmake")
include("${CMAKE_CURRENT_SOURCE_DIR}/cmake/StageCryPhysics.cmake")
include("${CMAKE_CURRENT_SOURCE_DIR}/cmake/StageCryAnimation.cmake")
include("${CMAKE_CURRENT_SOURCE_DIR}/cmake/StageThirdPartyWasm.cmake")
include("${CMAKE_CURRENT_SOURCE_DIR}/cmake/EngineSources.cmake")

add_executable(aion_cryengine
  ${ZLIB_SOURCES}
  ${CRYENGINE_WASM_SOURCES}
)

target_link_libraries(aion_cryengine PRIVATE
  cryphysics_wasm
  cryanimation_wasm
  cryentity_wasm
  freetype2_wasm
  lua41_wasm
)

# Priority include order: Web PAL & domain headers FIRST so CryCommon / Windows includes map cleanly
target_include_directories(aion_cryengine BEFORE PRIVATE
  ${AION_ENGINE_INCLUDE_DIRS}
)

target_include_directories(aion_cryengine PRIVATE
  "${CRYENT_WASM_DIR}"
  "${CRYCOMMON_WASM_DIR}"
  "${FREETYPE2_WASM_DIR}/include"
  "${CRYSCRIPT_WASM_DIR}"
  "${CRYSCRIPT_WASM_DIR}/LUA"
  "${CRY3D_DIR}"
  "${CRY3D_DIR}/RenderDll/Common/Textures/Image"
  "${CRYSYSTEM_DIR}"
  "${CRYSYSTEM_DIR}/zlib"
)

target_compile_definitions(aion_cryengine PRIVATE
  CRY_WASM_BROWSER=1
  LINUX=1
  _RELEASE=1
  _NOTHREADS=1
  _STLP_NO_THREADS=1
)

if(EMSCRIPTEN)
  target_compile_options(aion_cryengine PRIVATE ${CRY_COMMON_COMPILE_OPTS})
  configure_file(
    "${CMAKE_CURRENT_SOURCE_DIR}/exported_functions.json"
    "${CMAKE_CURRENT_BINARY_DIR}/exported_functions.json"
    COPYONLY
  )

  set(AION_WASM_OUTPUT_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../../Compilação Final/frontend/wasm" CACHE PATH "Compiled WASM output directory")
  set_target_properties(aion_cryengine PROPERTIES
    OUTPUT_NAME "aion_cryengine"
    RUNTIME_OUTPUT_DIRECTORY "${AION_WASM_OUTPUT_DIR}"
    SUFFIX ".js"
    LINK_FLAGS "-O3 -flto -msimd128 \
      -s WASM=1 \
      -s MODULARIZE=1 \
      -s EXPORT_ES6=1 \
      -s EXPORT_NAME=createAionCryEngineWasm \
      -s ALLOW_MEMORY_GROWTH=1 \
      -s INITIAL_MEMORY=33554432 \
      -s MAXIMUM_MEMORY=2147483648 \
      -s STACK_SIZE=2097152 \
      -s ABORTING_MALLOC=0 \
      -s EXPORTED_FUNCTIONS=@exported_functions.json \
      -s EXPORTED_RUNTIME_METHODS=[HEAPU8,HEAPU32,HEAP32,HEAPF32,UTF8ToString,stringToUTF8,lengthBytesUTF8]"
  )
endif()

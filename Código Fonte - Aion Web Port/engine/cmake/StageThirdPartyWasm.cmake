# engine/cmake/StageThirdPartyWasm.cmake
# Stages CryEntitySystem IDGenerator, FreeType 2, Lua 4.1, and zlib static libraries for WASM.

set(CRYENT_WASM_DIR "${CMAKE_CURRENT_BINARY_DIR}/cryentity_wasm")
file(MAKE_DIRECTORY "${CRYENT_WASM_DIR}")
file(COPY "${CRYENT_DIR}/IDGenerator.cpp" "${CRYENT_DIR}/IDGenerator.h" DESTINATION "${CRYENT_WASM_DIR}")

add_library(cryentity_wasm STATIC
  "${CRYENT_WASM_DIR}/IDGenerator.cpp"
)
target_include_directories(cryentity_wasm BEFORE PRIVATE
  "${CMAKE_CURRENT_SOURCE_DIR}/pal"
  "${CRYENT_WASM_DIR}"
  "${CRYCOMMON_WASM_DIR}"
  "${CRY3D_DIR}"
)
target_compile_definitions(cryentity_wasm PRIVATE
  CRY_WASM_BROWSER=1
  LINUX=1
  _RELEASE=1
  _NOTHREADS=1
  _STLP_NO_THREADS=1
)
if(EMSCRIPTEN)
  target_compile_options(cryentity_wasm PRIVATE ${CRY_COMMON_COMPILE_OPTS})
endif()

# Genuine CryFont-bundled FreeType 2 static library
set(FREETYPE2_WASM_DIR "${CMAKE_CURRENT_BINARY_DIR}/freetype2_wasm")
file(MAKE_DIRECTORY "${FREETYPE2_WASM_DIR}")
file(COPY "${CRYFONT_DIR}/FreeType2/" DESTINATION "${FREETYPE2_WASM_DIR}")
foreach(_ft_p src/truetype/ttdriver.c src/winfonts/winfnt.c src/raster/ftraster.c)
  configure_file("${CRYFONT_DIR}/FreeType2/${_ft_p}" "${FREETYPE2_WASM_DIR}/${_ft_p}" COPYONLY)
endforeach()

file(READ "${FREETYPE2_WASM_DIR}/src/truetype/ttdriver.c" _ft_ttdrv_txt)
string(REPLACE "Set_Pixel_Sizes( TT_Size  size )" "Set_Pixel_Sizes( TT_Size  size, FT_UInt  pixel_width, FT_UInt  pixel_height )" _ft_ttdrv_txt "${_ft_ttdrv_txt}")
string(REPLACE "/* many things have been pre-computed by the base layer */" "FT_UNUSED( pixel_width ); FT_UNUSED( pixel_height );" _ft_ttdrv_txt "${_ft_ttdrv_txt}")
file(WRITE "${FREETYPE2_WASM_DIR}/src/truetype/ttdriver.c" "${_ft_ttdrv_txt}")

file(READ "${FREETYPE2_WASM_DIR}/src/winfonts/winfnt.c" _ft_winfnt_txt)
string(REPLACE "FNT_Size_Set_Pixels( FT_Size  size )" "FNT_Size_Set_Pixels( FT_Size  size, FT_UInt  pixel_width, FT_UInt  pixel_height )" _ft_winfnt_txt "${_ft_winfnt_txt}")
string(REPLACE "if ( size->metrics.y_ppem == root->available_sizes->height )" "FT_UNUSED( pixel_width ); FT_UNUSED( pixel_height ); if ( size->metrics.y_ppem == root->available_sizes->height )" _ft_winfnt_txt "${_ft_winfnt_txt}")
string(REPLACE "(FT_Size_ResetPointsFunc) FNT_Size_Set_Pixels," "(FT_Size_ResetPointsFunc) 0," _ft_winfnt_txt "${_ft_winfnt_txt}")
file(WRITE "${FREETYPE2_WASM_DIR}/src/winfonts/winfnt.c" "${_ft_winfnt_txt}")

file(READ "${FREETYPE2_WASM_DIR}/src/raster/ftraster.c" _ft_raster_txt)
string(REGEX REPLACE "static void([ \t\r\n]+ft_black_set_mode)" "static int\\1" _ft_raster_txt "${_ft_raster_txt}")
string(REGEX REPLACE "(#endif[ \t\r\n]+)(\\}[ \t\r\n]+static int[ \t\r\n]+ft_black_render)" "\\1    return 0;\n\\2" _ft_raster_txt "${_ft_raster_txt}")
file(WRITE "${FREETYPE2_WASM_DIR}/src/raster/ftraster.c" "${_ft_raster_txt}")

set(FREETYPE2_SOURCES
  "${FREETYPE2_WASM_DIR}/src/autohint/autohint.c"
  "${FREETYPE2_WASM_DIR}/src/base/ftbase.c"
  "${FREETYPE2_WASM_DIR}/src/base/ftbbox.c"
  "${FREETYPE2_WASM_DIR}/src/base/ftdebug.c"
  "${FREETYPE2_WASM_DIR}/src/base/ftglyph.c"
  "${FREETYPE2_WASM_DIR}/src/base/ftinit.c"
  "${FREETYPE2_WASM_DIR}/src/base/ftmm.c"
  "${FREETYPE2_WASM_DIR}/src/base/ftsystem.c"
  "${FREETYPE2_WASM_DIR}/src/base/ftwinfnt.c"
  "${FREETYPE2_WASM_DIR}/src/psaux/psaux.c"
  "${FREETYPE2_WASM_DIR}/src/pshinter/pshinter.c"
  "${FREETYPE2_WASM_DIR}/src/psnames/psnames.c"
  "${FREETYPE2_WASM_DIR}/src/raster/raster.c"
  "${FREETYPE2_WASM_DIR}/src/sfnt/sfnt.c"
  "${FREETYPE2_WASM_DIR}/src/smooth/smooth.c"
  "${FREETYPE2_WASM_DIR}/src/truetype/truetype.c"
  "${FREETYPE2_WASM_DIR}/src/winfonts/winfnt.c"
)
add_library(freetype2_wasm STATIC ${FREETYPE2_SOURCES})
target_include_directories(freetype2_wasm PRIVATE "${FREETYPE2_WASM_DIR}/include")
target_compile_definitions(freetype2_wasm PRIVATE FT2_BUILD_LIBRARY=1)
if(EMSCRIPTEN)
  target_compile_options(freetype2_wasm PRIVATE -O2 -Wno-deprecated-non-prototype -Wno-parentheses -Wno-shift-negative-value -Wno-unused-value)
endif()

# Genuine CryScriptSystem Lua 4.1 (alpha) sources
set(CRYSCRIPT_WASM_DIR "${CMAKE_CURRENT_BINARY_DIR}/cryscript_wasm")
file(MAKE_DIRECTORY "${CRYSCRIPT_WASM_DIR}")
file(COPY "${CRYSCRIPT_DIR}/LUA/" DESTINATION "${CRYSCRIPT_WASM_DIR}/LUA")
file(COPY "${CRYSCRIPT_DIR}/LuaCryPakIO.h" "${CRYSCRIPT_DIR}/vectorlib.c" DESTINATION "${CRYSCRIPT_WASM_DIR}")
foreach(_lua_dbg_src lapi.c ldo.c)
  file(READ "${CRYSCRIPT_WASM_DIR}/LUA/${_lua_dbg_src}" _lua_txt)
  string(REPLACE "DEBUG_BREAK" "((void)0)" _lua_txt "${_lua_txt}")
  file(WRITE "${CRYSCRIPT_WASM_DIR}/LUA/${_lua_dbg_src}" "${_lua_txt}")
endforeach()

set(LUA41_SOURCES
  "${CRYSCRIPT_WASM_DIR}/LUA/lapi.c"
  "${CRYSCRIPT_WASM_DIR}/LUA/lcode.c"
  "${CRYSCRIPT_WASM_DIR}/LUA/ldebug.c"
  "${CRYSCRIPT_WASM_DIR}/LUA/ldo.c"
  "${CRYSCRIPT_WASM_DIR}/LUA/lfunc.c"
  "${CRYSCRIPT_WASM_DIR}/LUA/lgc.c"
  "${CRYSCRIPT_WASM_DIR}/LUA/llex.c"
  "${CRYSCRIPT_WASM_DIR}/LUA/lmem.c"
  "${CRYSCRIPT_WASM_DIR}/LUA/lobject.c"
  "${CRYSCRIPT_WASM_DIR}/LUA/lopcodes.c"
  "${CRYSCRIPT_WASM_DIR}/LUA/lparser.c"
  "${CRYSCRIPT_WASM_DIR}/LUA/lstate.c"
  "${CRYSCRIPT_WASM_DIR}/LUA/lstring.c"
  "${CRYSCRIPT_WASM_DIR}/LUA/ltable.c"
  "${CRYSCRIPT_WASM_DIR}/LUA/ltm.c"
  "${CRYSCRIPT_WASM_DIR}/LUA/lundump.c"
  "${CRYSCRIPT_WASM_DIR}/LUA/lvm.c"
  "${CRYSCRIPT_WASM_DIR}/LUA/lzio.c"
  "${CRYSCRIPT_WASM_DIR}/LUA/lib/lauxlib.c"
  "${CRYSCRIPT_WASM_DIR}/LUA/lib/lbaselib.c"
  "${CRYSCRIPT_WASM_DIR}/LUA/lib/ldblib.c"
  "${CRYSCRIPT_WASM_DIR}/LUA/lib/liolib.c"
  "${CRYSCRIPT_WASM_DIR}/LUA/lib/lmathlib.c"
  "${CRYSCRIPT_WASM_DIR}/LUA/lib/lstrlib.c"
  "${CRYSCRIPT_WASM_DIR}/LUA/lib/lbitlib.c"
  "${CRYSCRIPT_WASM_DIR}/vectorlib.c"
)
add_library(lua41_wasm STATIC ${LUA41_SOURCES})
target_include_directories(lua41_wasm BEFORE PRIVATE
  "${CMAKE_CURRENT_SOURCE_DIR}/pal"
  "${CRYSCRIPT_WASM_DIR}"
  "${CRYSCRIPT_WASM_DIR}/LUA"
  "${CRYCOMMON_WASM_DIR}"
)
target_compile_definitions(lua41_wasm PRIVATE
  CRY_WASM_BROWSER=1
  LINUX=1
  _NOTHREADS=1
)
if(EMSCRIPTEN)
  target_compile_options(lua41_wasm PRIVATE -O2 -Wno-deprecated-non-prototype -Wno-parentheses -Wno-string-plus-int -Wno-implicit-function-declaration -Wno-return-type)
endif()

# Genuine Crytek-bundled zlib C sources (from CrySystem)
set(ZLIB_SOURCES
  "${CRYSYSTEM_DIR}/zlib/adler32.c"
  "${CRYSYSTEM_DIR}/zlib/crc32.c"
  "${CRYSYSTEM_DIR}/zlib/infblock.c"
  "${CRYSYSTEM_DIR}/zlib/infcodes.c"
  "${CRYSYSTEM_DIR}/zlib/inffast.c"
  "${CRYSYSTEM_DIR}/zlib/inflate.c"
  "${CRYSYSTEM_DIR}/zlib/inftrees.c"
  "${CRYSYSTEM_DIR}/zlib/infutil.c"
  "${CRYSYSTEM_DIR}/zlib/zutil.c"
)

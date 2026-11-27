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

set(CRYCOMMON_WASM_DIR "${CMAKE_CURRENT_BINARY_DIR}/crycommon_wasm")
set(CRYPHYS_WASM_DIR "${CMAKE_CURRENT_BINARY_DIR}/cryphysics_wasm")
set(CRYANIM_WASM_DIR "${CMAKE_CURRENT_BINARY_DIR}/cryanimation_wasm")
set(CRYENT_WASM_DIR "${CMAKE_CURRENT_BINARY_DIR}/cryentity_wasm")
set(CRYSCRIPT_WASM_DIR "${CMAKE_CURRENT_BINARY_DIR}/cryscript_wasm")

# Adapt read-only CryCommon headers into build-dir PAL stage (standard C++ conformance without mutating original source tree)
file(MAKE_DIRECTORY "${CRYCOMMON_WASM_DIR}")
file(COPY "${CRY3D_DIR}/CryCommon/" DESTINATION "${CRYCOMMON_WASM_DIR}")
file(REMOVE "${CRYCOMMON_WASM_DIR}/platform.h")

file(READ "${CRYCOMMON_WASM_DIR}/Cry_Vector3.h" _cry_vec3)
string(REPLACE "inline Vec3_tpl<f32>::Vec3_tpl(type_min)" "template<> inline Vec3_tpl<f32>::Vec3_tpl(type_min)" _cry_vec3 "${_cry_vec3}")
string(REPLACE "inline Vec3_tpl<f32>::Vec3_tpl(type_max)" "template<> inline Vec3_tpl<f32>::Vec3_tpl(type_max)" _cry_vec3 "${_cry_vec3}")
string(REPLACE "inline Vec3_tpl<f64>::Vec3_tpl(type_min)" "template<> inline Vec3_tpl<f64>::Vec3_tpl(type_min)" _cry_vec3 "${_cry_vec3}")
string(REPLACE "inline Vec3_tpl<f64>::Vec3_tpl(type_max)" "template<> inline Vec3_tpl<f64>::Vec3_tpl(type_max)" _cry_vec3 "${_cry_vec3}")
string(REPLACE "#endif //vector" "Plane GetPlane( const Vec3 &normal, const Vec3 &point );\nPlane GetPlane( const Vec3 &v0, const Vec3 &v1, const Vec3 &v2 );\n#endif //vector" _cry_vec3 "${_cry_vec3}")
file(WRITE "${CRYCOMMON_WASM_DIR}/Cry_Vector3.h" "${_cry_vec3}")

file(READ "${CRYCOMMON_WASM_DIR}/Cry_Geo.h" _cry_geo)
string(REPLACE "{  m33=m33; h=hlv; c=center;\t}" "{  this->m33=m33; h=hlv; c=center;\t}" _cry_geo "${_cry_geo}")
file(WRITE "${CRYCOMMON_WASM_DIR}/Cry_Geo.h" "${_cry_geo}")

file(READ "${CRYCOMMON_WASM_DIR}/Cry_Matrix.h" _cry_mat)
string(REPLACE "m.SetMatFromVectors34(" "m.SetMatFromVectors(" _cry_mat "${_cry_mat}")
string(REPLACE "m34.SetRotationZ34(" "m34.SetRotationZ(" _cry_mat "${_cry_mat}")
string(REPLACE "ILINE friend\tVec3 operator * (const Matrix44 &m, const Vec3 &v)" "ILINE friend\tVec3 operator * (const Matrix44_tpl<F,SI,SJ> &m, const Vec3 &v)" _cry_mat "${_cry_mat}")
string(REPLACE "ILINE friend Matrix44_tpl<F,4,1> GetInverted44( const Matrix44_tpl<F,4,1> &m ) { return Matrix44::GetInverted44(m); }" "ILINE friend Matrix44_tpl<F,SI,SJ> GetInverted44( const Matrix44_tpl<F,SI,SJ> &m ) { Matrix44_tpl<F,SI,SJ> dst=m; dst.Invert44(); return dst; }" _cry_mat "${_cry_mat}")
string(REGEX REPLACE "ILINE friend Matrix44_tpl<F,4,1> GetTranslationMat\\( const Vec3_tpl<F>& v[ \t]*\\)[ \t]*\\{[^}]+\\}" "/* moved out of Matrix44_tpl */" _cry_mat "${_cry_mat}")
string(REPLACE "#endif //MATRIX_H" "template<class F> ILINE Matrix44_tpl<F,4,1> GetTranslationMat( const Vec3_tpl<F>& v ) { Matrix44_tpl<F,4,1> m; m.SetTranslationMat(v); return m; }\ntemplate<class F, int SI, int SJ> ILINE Matrix44_tpl<F,4,1> GetTransposed44( const Matrix33_tpl<F,SI,SJ>& m ) { Matrix44_tpl<F,4,1> m44(m); Matrix44_tpl<F,4,1> dst; dst.M00=m44.M00; dst.M01=m44.M10; dst.M02=m44.M20; dst.M03=m44.M30; dst.M10=m44.M01; dst.M11=m44.M11; dst.M12=m44.M21; dst.M13=m44.M31; dst.M20=m44.M02; dst.M21=m44.M12; dst.M22=m44.M22; dst.M23=m44.M32; dst.M30=m44.M03; dst.M31=m44.M13; dst.M32=m44.M23; dst.M33=m44.M33; return dst; }\n#endif //MATRIX_H" _cry_mat "${_cry_mat}")
file(WRITE "${CRYCOMMON_WASM_DIR}/Cry_Matrix.h" "${_cry_mat}")

file(READ "${CRYCOMMON_WASM_DIR}/I3DEngine.h" _cry_3d)
string(REPLACE "inline Vec3 SVariationValue<Vec3>::GetVariantValue()" "template<> inline Vec3 SVariationValue<Vec3>::GetVariantValue()" _cry_3d "${_cry_3d}")
file(WRITE "${CRYCOMMON_WASM_DIR}/I3DEngine.h" "${_cry_3d}")

file(READ "${CRYCOMMON_WASM_DIR}/IShader.h" _cry_shd)
string(REPLACE "SSideMaterial::SSideMaterial()" "SSideMaterial()" _cry_shd "${_cry_shd}")
file(WRITE "${CRYCOMMON_WASM_DIR}/IShader.h" "${_cry_shd}")

file(READ "${CRYCOMMON_WASM_DIR}/Stream.h" _cry_stm)
string(REPLACE "void CStream::Debug(" "void Debug(" _cry_stm "${_cry_stm}")
file(WRITE "${CRYCOMMON_WASM_DIR}/Stream.h" "${_cry_stm}")

file(READ "${CRYCOMMON_WASM_DIR}/Cry_Math.h" _cry_math)
string(REPLACE "inline int iszero(int x) {" "inline int iszero(int x) {\n\treturn -(x>>31^(x-1)>>31);\n}\ninline int iszero(long x) {" _cry_math "${_cry_math}")
file(WRITE "${CRYCOMMON_WASM_DIR}/Cry_Math.h" "${_cry_math}")

# Eliminate Clang/LLVM strict subobject provenance UB on &x + i in Vec3_tpl / Vec2_tpl
file(READ "${CRYCOMMON_WASM_DIR}/Cry_Vector3.h" _cry_vec3)
string(REPLACE "ILINE F &operator [] (int index)\t\t  { assert(index>=0 && index<=2); return ((F*)this)[index]; }" "ILINE F &operator [] (int index)\t\t  { assert(index>=0 && index<=2); return index==0 ? x : (index==1 ? y : z); }" _cry_vec3 "${_cry_vec3}")
string(REPLACE "ILINE F operator [] (int index) const { assert(index>=0 && index<=2); return ((F*)this)[index]; }" "ILINE F operator [] (int index) const { assert(index>=0 && index<=2); return index==0 ? x : (index==1 ? y : z); }" _cry_vec3 "${_cry_vec3}")
string(REPLACE "ILINE Vec3_tpl permutated(int new_z) const { return Vec3_tpl(*(&x+inc_mod3[new_z]), *(&x+dec_mod3[new_z]), *(&x+new_z)); }" "ILINE Vec3_tpl permutated(int new_z) const { return Vec3_tpl((*this)[inc_mod3[new_z]], (*this)[dec_mod3[new_z]], (*this)[new_z]); }" _cry_vec3 "${_cry_vec3}")
file(WRITE "${CRYCOMMON_WASM_DIR}/Cry_Vector3.h" "${_cry_vec3}")

file(READ "${CRYCOMMON_WASM_DIR}/Cry_Vector2.h" _cry_vec2)
string(REPLACE "F& operator[](int idx) { return *((F*)&x+idx); }" "F& operator[](int idx) { return idx==0 ? x : y; }" _cry_vec2 "${_cry_vec2}")
string(REPLACE "F operator[](int idx) const { return *((F*)&x+idx); }" "F operator[](int idx) const { return idx==0 ? x : y; }" _cry_vec2 "${_cry_vec2}")
file(WRITE "${CRYCOMMON_WASM_DIR}/Cry_Vector2.h" "${_cry_vec2}")

# Stage CryPhysics into build dir with clean Emscripten PAL guards (no ASM / no Win32 headers)
file(MAKE_DIRECTORY "${CRYPHYS_WASM_DIR}")
file(COPY "${CRYPHYS_DIR}/" DESTINATION "${CRYPHYS_WASM_DIR}" FILES_MATCHING PATTERN "*.cpp" PATTERN "*.h")

file(READ "${CRYPHYS_WASM_DIR}/CryPhysics.cpp" _phys_cpp)
string(REPLACE "_ACCESS_POOL;" "/* _ACCESS_POOL */" _phys_cpp "${_phys_cpp}")
string(REPLACE "ISystem* GetISystem()" "static ISystem* GetPhysLocalSystem()" _phys_cpp "${_phys_cpp}")
file(WRITE "${CRYPHYS_WASM_DIR}/CryPhysics.cpp" "${_phys_cpp}")

file(READ "${CRYPHYS_WASM_DIR}/StdAfx.h" _phys_std)
string(REPLACE "#include <windows.h>" "#if defined(WIN32) && !defined(__EMSCRIPTEN__)\n#include <windows.h>\n#endif" _phys_std "${_phys_std}")
string(REPLACE "#include <float.h>" "#include <float.h>\n#include <cmath>\n#ifndef _isnan\n#define _isnan std::isnan\n#endif\n#ifndef DEBUG_BREAK\n#define DEBUG_BREAK ((void)0)\n#endif" _phys_std "${_phys_std}")
file(WRITE "${CRYPHYS_WASM_DIR}/StdAfx.h" "${_phys_std}")

file(READ "${CRYPHYS_WASM_DIR}/utils.h" _phys_utils)
string(REPLACE "#elif defined(LINUX32)" "#elif defined(LINUX32) || defined(__EMSCRIPTEN__)" _phys_utils "${_phys_utils}")
string(REPLACE "#else //WIN64" "#elif defined(_MSC_VER)" _phys_utils "${_phys_utils}")
file(WRITE "${CRYPHYS_WASM_DIR}/utils.h" "${_phys_utils}")

file(READ "${CRYPHYS_WASM_DIR}/polynomial.h" _phys_poly)
string(REPLACE "inline float tagPolyE<float>::polye()" "template<> inline float tagPolyE<float>::polye()" _phys_poly "${_phys_poly}")
file(WRITE "${CRYPHYS_WASM_DIR}/polynomial.h" "${_phys_poly}")

file(READ "${CRYPHYS_WASM_DIR}/matrixnm.cpp" _phys_mat)
string(REPLACE "#ifdef PIII_SSE" "#if defined(PIII_SSE) && !defined(__EMSCRIPTEN__)" _phys_mat "${_phys_mat}")
string(REPLACE "void ForceCompilerToGenerateCodeForMatrixTemplates()" "template class matrix_tpl<float>;\ntemplate class matrix_tpl<double>;\nvoid ForceCompilerToGenerateCodeForMatrixTemplates()" _phys_mat "${_phys_mat}")
file(WRITE "${CRYPHYS_WASM_DIR}/matrixnm.cpp" "${_phys_mat}")

file(READ "${CRYPHYS_WASM_DIR}/intersectionchecks.cpp" _phys_ic)
string(REPLACE "iStart = idxmax3((const real*)&n.abs());" "Vec3_tpl<real> _nabs = n.abs(); iStart = idxmax3((const real*)&_nabs);" _phys_ic "${_phys_ic}")
file(WRITE "${CRYPHYS_WASM_DIR}/intersectionchecks.cpp" "${_phys_ic}")

file(READ "${CRYPHYS_WASM_DIR}/livingentity.cpp" _phys_le)
string(REPLACE "aray.CreateRay(pos+R*vectorf(0,0,m_hCyl-m_hPivot),R*vectorf(0,0,-m_hCyl-m_size.x),&(R*vectorf(0,0,-1)));" "vectorf _rdirn = R*vectorf(0,0,-1); aray.CreateRay(pos+R*vectorf(0,0,m_hCyl-m_hPivot),R*vectorf(0,0,-m_hCyl-m_size.x),&_rdirn);" _phys_le "${_phys_le}")
file(WRITE "${CRYPHYS_WASM_DIR}/livingentity.cpp" "${_phys_le}")

file(READ "${CRYPHYS_WASM_DIR}/physicalentity.cpp" _phys_pe)
string(REPLACE "new (CPhysicalEntity*[m_nCollidersAlloc+=8])" "new CPhysicalEntity*[m_nCollidersAlloc+=8]" _phys_pe "${_phys_pe}")
file(WRITE "${CRYPHYS_WASM_DIR}/physicalentity.cpp" "${_phys_pe}")

# Stage CryAnimation skinning headers/sources into build dir
file(MAKE_DIRECTORY "${CRYANIM_WASM_DIR}")
file(COPY "${CRYANIM_DIR}/" DESTINATION "${CRYANIM_WASM_DIR}" FILES_MATCHING PATTERN "*.cpp" PATTERN "*.h")

file(READ "${CRYANIM_WASM_DIR}/stdafx.h" _anim_std)
string(REPLACE "#define TRACE __CRYTEKDLL_TRACE" "#define TRACE(str)" _anim_std "${_anim_std}")
file(WRITE "${CRYANIM_WASM_DIR}/stdafx.h" "${_anim_std}")

file(READ "${CRYANIM_WASM_DIR}/CryAnimationBase.h" _anim_base)
string(REPLACE "_vsnprintf (" "vsnprintf (" _anim_base "${_anim_base}")
file(WRITE "${CRYANIM_WASM_DIR}/CryAnimationBase.h" "${_anim_base}")

file(READ "${CRYANIM_WASM_DIR}/CrySkinBuilderBase.cpp" _anim_sb)
string(REPLACE "m_numBones = max(" "m_numBones = std::max(" _anim_sb "${_anim_sb}")
file(WRITE "${CRYANIM_WASM_DIR}/CrySkinBuilderBase.cpp" "${_anim_sb}")

file(READ "${CRYANIM_WASM_DIR}/CryVertexBinding.cpp" _anim_vb)
string(REPLACE "nResult = max(" "nResult = std::max(" _anim_vb "${_anim_vb}")
string(REPLACE "nResult = min(" "nResult = std::min(" _anim_vb "${_anim_vb}")
file(WRITE "${CRYANIM_WASM_DIR}/CryVertexBinding.cpp" "${_anim_vb}")

file(MAKE_DIRECTORY "${CRYENT_WASM_DIR}")
file(COPY "${CRYENT_DIR}/IDGenerator.cpp" "${CRYENT_DIR}/IDGenerator.h" DESTINATION "${CRYENT_WASM_DIR}")

set(CRY_COMMON_COMPILE_OPTS
  -O2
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

# Authentic CryPhysics static library compiled to WASM
set(CRYPHYSICS_SOURCES
  "${CRYPHYS_WASM_DIR}/aabbtree.cpp"
  "${CRYPHYS_WASM_DIR}/articulatedentity.cpp"
  "${CRYPHYS_WASM_DIR}/boolean2d.cpp"
  "${CRYPHYS_WASM_DIR}/boxgeom.cpp"
  "${CRYPHYS_WASM_DIR}/CryPhysics.cpp"
  "${CRYPHYS_WASM_DIR}/cylindergeom.cpp"
  "${CRYPHYS_WASM_DIR}/geoman.cpp"
  "${CRYPHYS_WASM_DIR}/geometry.cpp"
  "${CRYPHYS_WASM_DIR}/heightfieldbv.cpp"
  "${CRYPHYS_WASM_DIR}/heightfieldgeom.cpp"
  "${CRYPHYS_WASM_DIR}/intersectionchecks.cpp"
  "${CRYPHYS_WASM_DIR}/linunprojectionchecks.cpp"
  "${CRYPHYS_WASM_DIR}/livingentity.cpp"
  "${CRYPHYS_WASM_DIR}/matrixnm.cpp"
  "${CRYPHYS_WASM_DIR}/obbtree.cpp"
  "${CRYPHYS_WASM_DIR}/overlapchecks.cpp"
  "${CRYPHYS_WASM_DIR}/particleentity.cpp"
  "${CRYPHYS_WASM_DIR}/physicalentity.cpp"
  "${CRYPHYS_WASM_DIR}/physicalplaceholder.cpp"
  "${CRYPHYS_WASM_DIR}/physicalworld.cpp"
  "${CRYPHYS_WASM_DIR}/qhull.cpp"
  "${CRYPHYS_WASM_DIR}/raybv.cpp"
  "${CRYPHYS_WASM_DIR}/raygeom.cpp"
  "${CRYPHYS_WASM_DIR}/rigidbody.cpp"
  "${CRYPHYS_WASM_DIR}/rigidentity.cpp"
  "${CRYPHYS_WASM_DIR}/ropeentity.cpp"
  "${CRYPHYS_WASM_DIR}/rotunprojectionchecks.cpp"
  "${CRYPHYS_WASM_DIR}/singleboxtree.cpp"
  "${CRYPHYS_WASM_DIR}/softentity.cpp"
  "${CRYPHYS_WASM_DIR}/spheregeom.cpp"
  "${CRYPHYS_WASM_DIR}/trimesh.cpp"
  "${CRYPHYS_WASM_DIR}/utils.cpp"
  "${CRYPHYS_WASM_DIR}/wheeledvehicleentity.cpp"
)
add_library(cryphysics_wasm STATIC ${CRYPHYSICS_SOURCES})
target_include_directories(cryphysics_wasm BEFORE PRIVATE
  "${CRYPHYS_WASM_DIR}"
  "${CMAKE_CURRENT_SOURCE_DIR}/pal"
  "${CRYCOMMON_WASM_DIR}"
)
target_compile_definitions(cryphysics_wasm PRIVATE
  CRY_WASM_BROWSER=1
  LINUX=1
  LINUX32=1
  _RELEASE=1
  _NOTHREADS=1
  _STLP_NO_THREADS=1
)
if(EMSCRIPTEN)
  target_compile_options(cryphysics_wasm PRIVATE ${CRY_COMMON_COMPILE_OPTS} -D__forceinline=inline)
endif()

# Authentic CryAnimation skinning static library (CrySkinFull + CrySkinBuilder + CryVertexBinding + bridge)
set(CRYANIMATION_SOURCES
  "${CRYANIM_WASM_DIR}/CrySkinBase.cpp"
  "${CRYANIM_WASM_DIR}/CrySkinFull.cpp"
  "${CRYANIM_WASM_DIR}/CrySkinBuilder.cpp"
  "${CRYANIM_WASM_DIR}/CrySkinBuilderBase.cpp"
  "${CRYANIM_WASM_DIR}/CryVertexBinding.cpp"
  "${CMAKE_CURRENT_SOURCE_DIR}/src/CryAnimationBridge.cpp"
)
add_library(cryanimation_wasm STATIC ${CRYANIMATION_SOURCES})
target_include_directories(cryanimation_wasm BEFORE PRIVATE
  "${CRYANIM_WASM_DIR}"
  "${CMAKE_CURRENT_SOURCE_DIR}/pal"
  "${CMAKE_CURRENT_SOURCE_DIR}/src"
  "${CRYCOMMON_WASM_DIR}"
)
target_compile_definitions(cryanimation_wasm PRIVATE
  CRY_WASM_BROWSER=1
  LINUX=1
  _RELEASE=1
  _NOTHREADS=1
  _STLP_NO_THREADS=1
)
if(EMSCRIPTEN)
  target_compile_options(cryanimation_wasm PRIVATE ${CRY_COMMON_COMPILE_OPTS} -D__forceinline=inline -D__cdecl=)
endif()

# Authentic CryEntitySystem ID allocator static library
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

# Genuine CryFont-bundled FreeType 2 static library (staged into build dir to normalize K&R/C89 callback signatures for WASM call_indirect without mutating source repo)
set(FREETYPE2_WASM_DIR "${CMAKE_CURRENT_BINARY_DIR}/freetype2_wasm")
file(MAKE_DIRECTORY "${FREETYPE2_WASM_DIR}")
file(COPY "${CRYFONT_DIR}/FreeType2/" DESTINATION "${FREETYPE2_WASM_DIR}")
foreach(_ft_p src/truetype/ttdriver.c src/winfonts/winfnt.c src/raster/ftraster.c)
  configure_file("${CRYFONT_DIR}/FreeType2/${_ft_p}" "${FREETYPE2_WASM_DIR}/${_ft_p}" COPYONLY)
endforeach()
# Patch TrueType Set_Pixel_Sizes to match FT_Size_ResetPixelsFunc (3 args)
file(READ "${FREETYPE2_WASM_DIR}/src/truetype/ttdriver.c" _ft_ttdrv_txt)
string(REPLACE "Set_Pixel_Sizes( TT_Size  size )" "Set_Pixel_Sizes( TT_Size  size, FT_UInt  pixel_width, FT_UInt  pixel_height )" _ft_ttdrv_txt "${_ft_ttdrv_txt}")
string(REPLACE "/* many things have been pre-computed by the base layer */" "FT_UNUSED( pixel_width ); FT_UNUSED( pixel_height );" _ft_ttdrv_txt "${_ft_ttdrv_txt}")
file(WRITE "${FREETYPE2_WASM_DIR}/src/truetype/ttdriver.c" "${_ft_ttdrv_txt}")
# Patch WinFNT FNT_Size_Set_Pixels to match FT_Size_ResetPixelsFunc (3 args) and clear mismatched ResetPoints cast
file(READ "${FREETYPE2_WASM_DIR}/src/winfonts/winfnt.c" _ft_winfnt_txt)
string(REPLACE "FNT_Size_Set_Pixels( FT_Size  size )" "FNT_Size_Set_Pixels( FT_Size  size, FT_UInt  pixel_width, FT_UInt  pixel_height )" _ft_winfnt_txt "${_ft_winfnt_txt}")
string(REPLACE "if ( size->metrics.y_ppem == root->available_sizes->height )" "FT_UNUSED( pixel_width ); FT_UNUSED( pixel_height ); if ( size->metrics.y_ppem == root->available_sizes->height )" _ft_winfnt_txt "${_ft_winfnt_txt}")
string(REPLACE "(FT_Size_ResetPointsFunc) FNT_Size_Set_Pixels," "(FT_Size_ResetPointsFunc) 0," _ft_winfnt_txt "${_ft_winfnt_txt}")
file(WRITE "${FREETYPE2_WASM_DIR}/src/winfonts/winfnt.c" "${_ft_winfnt_txt}")
# Patch ft_black_set_mode return type to int matching FT_Raster_SetModeFunc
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
target_include_directories(freetype2_wasm PRIVATE
  "${FREETYPE2_WASM_DIR}/include"
)
target_compile_definitions(freetype2_wasm PRIVATE
  FT2_BUILD_LIBRARY=1
)
if(EMSCRIPTEN)
  target_compile_options(freetype2_wasm PRIVATE -O2 -Wno-deprecated-non-prototype -Wno-parentheses -Wno-shift-negative-value -Wno-unused-value)
endif()

# Stage genuine CryScriptSystem Lua 4.1 (alpha) sources into build dir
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

# Genuine CryEngine 3DEngine CGF/Mesh/File loader C++ sources + Web PAL runtime
set(CRYENGINE_WASM_SOURCES
  "${CRY3D_DIR}/Geom.cpp"
  "${CRY3D_DIR}/Node.cpp"
  "${CRY3D_DIR}/Helper.cpp"
  "${CRY3D_DIR}/Light.cpp"
  "${CRY3D_DIR}/File.cpp"
  "${CMAKE_CURRENT_SOURCE_DIR}/src/WebSystemPal.cpp"
  "${CMAKE_CURRENT_SOURCE_DIR}/src/CryStaticModelAion.cpp"
  "${CMAKE_CURRENT_SOURCE_DIR}/src/DdsDecoder.cpp"
  "${CMAKE_CURRENT_SOURCE_DIR}/src/TerrainH32.cpp"
  "${CMAKE_CURRENT_SOURCE_DIR}/src/CryAnimationAion.cpp"
  "${CMAKE_CURRENT_SOURCE_DIR}/src/CryPhysicsSceneAion.cpp"
  "${CMAKE_CURRENT_SOURCE_DIR}/src/CryFontAion.cpp"
  "${CMAKE_CURRENT_SOURCE_DIR}/src/CryInputAion.cpp"
  "${CMAKE_CURRENT_SOURCE_DIR}/src/CrySoundAion.cpp"
  "${CMAKE_CURRENT_SOURCE_DIR}/src/CryScriptAion.cpp"
  "${CMAKE_CURRENT_SOURCE_DIR}/src/AionXmlAion.cpp"
  "${CMAKE_CURRENT_SOURCE_DIR}/src/AionNetAion.cpp"
  "${CMAKE_CURRENT_SOURCE_DIR}/src/CryWasmExports.cpp"
)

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

# Priority include order: Web PAL headers FIRST so CryCommon / Windows includes map cleanly without altering Windows sources
target_include_directories(aion_cryengine BEFORE PRIVATE
  "${CMAKE_CURRENT_SOURCE_DIR}/pal"
  "${CMAKE_CURRENT_SOURCE_DIR}/src"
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

  set_target_properties(aion_cryengine PROPERTIES
    OUTPUT_NAME "aion_cryengine"
    RUNTIME_OUTPUT_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}/../public/wasm"
    SUFFIX ".js"
    LINK_FLAGS "-O2 \
      -s WASM=1 \
      -s MODULARIZE=1 \
      -s EXPORT_ES6=1 \
      -s EXPORT_NAME=createAionCryEngineWasm \
      -s ALLOW_MEMORY_GROWTH=1 \
      -s INITIAL_MEMORY=33554432 \
      -s MAXIMUM_MEMORY=2147483648 \
      -s STACK_SIZE=2097152 \
      -s ABORTING_MALLOC=0 \
      -s EXPORTED_FUNCTIONS=[_malloc,_free,_aion_wasm_init,_aion_wasm_version,_aion_wasm_get_logs,_aion_memory_get_stats_json,_aion_pak_set_cache_budget,_aion_pak_mount,_aion_pak_mount_with_root,_aion_pak_probe_eocd,_aion_pak_get_probe_cd_size,_aion_pak_get_probe_magic,_aion_pak_mount_cd,_aion_pak_mount_cd_with_root,_aion_pak_register_loose_file,_aion_pak_is_entry_cached,_aion_pak_get_entry_meta,_aion_pak_get_entry_pak_name,_aion_pak_cache_entry_slice,_aion_pak_evict_entry,_aion_pak_get_entry_layer_count,_aion_pak_get_entry_layer_meta,_aion_pak_get_entry_layer_pak_name,_aion_pak_cache_entry_layer_slice,_aion_pak_clear,_aion_pak_get_entry_count,_aion_pak_get_entry_name,_aion_pak_read_entry,_aion_pak_get_entry_data_ptr,_aion_load_cgf_from_pak,_aion_load_cgf_bytes,_aion_mesh_get_vertex_count,_aion_mesh_get_index_count,_aion_mesh_get_cgf_version,_aion_mesh_get_chunk_count,_aion_mesh_get_vertices_ptr,_aion_mesh_get_indices_ptr,_aion_mesh_get_primary_texture,_aion_mesh_get_mtl_normal_texture,_aion_mesh_get_mtl_specular_texture,_aion_mesh_get_mtl_emissive_texture,_aion_mesh_get_mtl_shader,_aion_mesh_get_mtl_param,_aion_mesh_get_bound,_aion_mesh_get_submesh_count,_aion_mesh_get_submesh_first_index,_aion_mesh_get_submesh_index_count,_aion_mesh_get_submesh_diffuse_tex,_aion_mesh_get_submesh_normal_tex,_aion_mesh_get_submesh_specular_tex,_aion_mesh_get_submesh_emissive_tex,_aion_mesh_get_submesh_shader,_aion_mesh_get_submesh_param,_aion_load_dds_from_pak,_aion_load_dds_bytes,_aion_tex_get_width,_aion_tex_get_height,_aion_tex_get_mip_count,_aion_tex_get_bc_format,_aion_tex_get_bc_bytes_per_row,_aion_tex_get_bc_size,_aion_tex_get_bc_ptr,_aion_tex_get_rgba_size,_aion_tex_get_rgba_ptr,_aion_build_h32_from_pak,_aion_build_h32_region_from_pak,_aion_build_h32_tile_from_pak,_aion_terrain_get_vertex_count,_aion_terrain_get_index_count,_aion_terrain_get_source_dim,_aion_terrain_get_vertices_ptr,_aion_terrain_get_indices_ptr,_aion_terrain_get_surface_ids_ptr,_aion_anim_reset,_aion_anim_load_skeleton_from_pak,_aion_anim_load_caf_from_pak,_aion_anim_load_skinned_slot_from_pak,_aion_anim_update,_aion_anim_get_bone_count,_aion_anim_get_controller_count,_aion_anim_get_duration,_aion_anim_get_bone_name,_aion_anim_get_bone_matrices_ptr,_aion_anim_slot_get_vertex_count,_aion_anim_slot_get_index_count,_aion_anim_slot_get_vertices_ptr,_aion_anim_slot_get_indices_ptr,_aion_anim_slot_get_texture,_aion_anim_slot_get_mtl_param,_aion_anim_slot_get_bound,_aion_phys_reset,_aion_phys_register_last_terrain,_aion_phys_register_box,_aion_phys_update_box,_aion_phys_raycast,_aion_phys_get_hit_entity_id,_aion_phys_get_hit_is_terrain,_aion_phys_get_hit_distance,_aion_phys_get_hit_vec,_aion_phys_get_hit_label,_aion_phys_get_entity_count,_aion_scene_parse_brush_lst_from_pak,_aion_scene_get_brush_geom_count,_aion_scene_get_brush_geom_name,_aion_scene_get_brush_geom_is_collision,_aion_scene_get_brush_instance_count,_aion_scene_get_brush_instance_geom,_aion_scene_get_brush_instance_id,_aion_scene_get_brush_instance_is_collision,_aion_scene_get_brush_instance_event_mask,_aion_scene_get_brush_instance_matrix,_aion_scene_parse_objects_lst_from_pak,_aion_scene_get_object_count,_aion_scene_get_object_data_ptr,_aion_font_load_from_pak,_aion_font_load_bytes,_aion_font_render_text_rgba,_aion_font_get_width,_aion_font_get_height,_aion_font_get_rgba_size,_aion_font_get_rgba_ptr,_aion_font_get_loaded_name,_aion_font_get_family_name,_aion_font_get_glyph_count,_aion_input_key_event,_aion_input_mouse_move,_aion_input_mouse_button,_aion_input_mouse_wheel,_aion_input_gamepad,_aion_input_update,_aion_input_clear,_aion_input_is_key_down,_aion_input_get_action_mask,_aion_input_get_move_axis,_aion_input_get_event_count,_aion_input_get_action_summary,_aion_sound_reset,_aion_sound_inspect_ogg_from_pak,_aion_sound_get_ogg_sample_rate,_aion_sound_get_ogg_channels,_aion_sound_get_ogg_bitrate,_aion_sound_play_2d,_aion_sound_play_3d,_aion_sound_play_music,_aion_sound_stop_music,_aion_sound_set_listener,_aion_sound_set_volumes,_aion_sound_poll_cmd_count,_aion_sound_get_cmd_type,_aion_sound_get_cmd_channel,_aion_sound_get_cmd_loop,_aion_sound_get_cmd_path,_aion_sound_get_cmd_float,_aion_sound_clear_cmds,_aion_sound_get_active_voices,_aion_sound_get_active_music,_aion_script_eval,_aion_script_exec_pak_file,_aion_script_get_output,_aion_script_get_error,_aion_script_get_eval_count,_aion_script_get_cvar,_aion_xml_reset,_aion_xml_decode_bytes,_aion_xml_decode_from_pak,_aion_xml_load_materials_from_pak,_aion_xml_load_strings_from_pak,_aion_xml_lookup_string,_aion_xml_lookup_string_by_id,_aion_xml_index_items_from_pak,_aion_xml_lookup_item_json,_aion_xml_index_npcs_from_pak,_aion_xml_lookup_npc_json,_aion_xml_fixup_text,_aion_xml_get_root_tag,_aion_xml_get_node_count,_aion_xml_get_decoded_count,_aion_xml_get_json,_aion_xml_get_materials_json,_aion_xml_get_material_count,_aion_xml_get_string_count,_aion_net_reset,_aion_net_login_reset,_aion_net_login_decrypt_server,_aion_net_login_build_auth_gg,_aion_net_login_build_login,_aion_net_login_build_server_list,_aion_net_login_build_play,_aion_net_game_reset,_aion_net_game_decrypt_server,_aion_net_game_build_version,_aion_net_game_build_l2auth,_aion_net_game_build_char_list,_aion_net_game_build_enter_world,_aion_net_game_build_level_ready,_aion_net_game_build_create_char,_aion_net_game_build_delete_char,_aion_net_game_build_restore_char,_aion_net_game_build_move,_aion_net_game_build_target_select,_aion_net_game_build_chat,_aion_net_game_build_ping,_aion_net_set_session_keys,_aion_net_get_tx_ptr,_aion_net_get_tx_size,_aion_net_get_last_event_json,_aion_net_get_status_summary,_aion_net_get_account_id,_aion_net_get_login_ok,_aion_net_get_play_ok1,_aion_net_get_play_ok2,_aion_net_get_selected_world_id,_aion_net_get_state_flags,_aion_world_get_entity_count,_aion_world_get_entities_json] \
      -s EXPORTED_RUNTIME_METHODS=[HEAPU8,HEAPU32,HEAPF32,UTF8ToString,stringToUTF8,lengthBytesUTF8]"
  )
endif()

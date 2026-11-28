# engine/cmake/StageCryAnimation.cmake
# Stages authentic CryAnimation skinning & controller sources and builds cryanimation_core_wasm + cryanimation_wasm.

set(CRYANIM_WASM_DIR "${CMAKE_CURRENT_BINARY_DIR}/cryanimation_wasm")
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

file(READ "${CRYANIM_WASM_DIR}/CrySkinMorphBuilder.cpp" _anim_smb)
string(REPLACE "m_nFirstAffectingBone = min (" "m_nFirstAffectingBone = std::min (" _anim_smb "${_anim_smb}")
string(REPLACE "m_numAffectingBones = max(" "m_numAffectingBones = std::max(" _anim_smb "${_anim_smb}")
file(WRITE "${CRYANIM_WASM_DIR}/CrySkinMorphBuilder.cpp" "${_anim_smb}")

file(READ "${CRYANIM_WASM_DIR}/Controller.cpp" _anim_ctrl)
string(REPLACE "#include \"CryBone.h\"" "// #include \"CryBone.h\"" _anim_ctrl "${_anim_ctrl}")
string(REPLACE "#include \"CryModEffector.h\"" "// #include \"CryModEffector.h\"" _anim_ctrl "${_anim_ctrl}")
string(REPLACE "#include \"CryModEffIKSolver.h\"" "// #include \"CryModEffIKSolver.h\"" _anim_ctrl "${_anim_ctrl}")
string(REPLACE "#include \"CryModelState.h\"" "// #include \"CryModelState.h\"" _anim_ctrl "${_anim_ctrl}")
file(WRITE "${CRYANIM_WASM_DIR}/Controller.cpp" "${_anim_ctrl}")

file(READ "${CRYANIM_WASM_DIR}/CryBone.h" _anim_bone_h)
string(REPLACE "class ICryBone;" "class ICryBone;\nclass CryModelState;" _anim_bone_h "${_anim_bone_h}")
file(WRITE "${CRYANIM_WASM_DIR}/CryBone.h" "${_anim_bone_h}")

file(READ "${CRYANIM_WASM_DIR}/TCBSpline.h" _anim_tcb_h)
string(REPLACE "cry_fmod(" "fmodf(" _anim_tcb_h "${_anim_tcb_h}")
file(WRITE "${CRYANIM_WASM_DIR}/TCBSpline.h" "${_anim_tcb_h}")

file(READ "${CRYANIM_WASM_DIR}/ControllerPackedBSpline.h" _anim_pbs_h)
string(REPLACE "min(m_pPos" "std::min(m_pPos" _anim_pbs_h "${_anim_pbs_h}")
string(REPLACE "max(m_pPos" "std::max(m_pPos" _anim_pbs_h "${_anim_pbs_h}")
file(WRITE "${CRYANIM_WASM_DIR}/ControllerPackedBSpline.h" "${_anim_pbs_h}")

file(READ "${CRYANIM_WASM_DIR}/BSplineKnots.cpp" _anim_bsk)
string(REPLACE "max(0.0,fSum)" "std::max(0.0,fSum)" _anim_bsk "${_anim_bsk}")
file(WRITE "${CRYANIM_WASM_DIR}/BSplineKnots.cpp" "${_anim_bsk}")

set(CRYANIMATION_CORE_SOURCES
  "${CRYANIM_WASM_DIR}/BSplineKnots.cpp"
  "${CRYANIM_WASM_DIR}/BSplineOpen.cpp"
  "${CRYANIM_WASM_DIR}/BSplineVec3dPacked.cpp"
  "${CRYANIM_WASM_DIR}/Controller.cpp"
  "${CRYANIM_WASM_DIR}/ControllerCryBone.cpp"
  "${CRYANIM_WASM_DIR}/ControllerPackedBSpline.cpp"
  "${CRYANIM_WASM_DIR}/ControllerTCB.cpp"
  "${CRYANIM_WASM_DIR}/CryKeyInterpolation.cpp"
  "${CRYANIM_WASM_DIR}/CryGeomMorphTarget.cpp"
  "${CRYANIM_WASM_DIR}/CrySkinMorph.cpp"
  "${CRYANIM_WASM_DIR}/CrySkinMorphBuilder.cpp"
)

add_library(cryanimation_core_wasm STATIC ${CRYANIMATION_CORE_SOURCES})
target_include_directories(cryanimation_core_wasm BEFORE PRIVATE
  "${CRYANIM_WASM_DIR}"
  "${CMAKE_CURRENT_SOURCE_DIR}/pal"
  "${CMAKE_CURRENT_SOURCE_DIR}/src"
  "${CMAKE_CURRENT_SOURCE_DIR}/src/animation"
  "${CRYCOMMON_WASM_DIR}"
)
target_compile_definitions(cryanimation_core_wasm PRIVATE
  CRY_WASM_BROWSER=1
  LINUX=1
  _RELEASE=1
  _NOTHREADS=1
  _STLP_NO_THREADS=1
)
if(EMSCRIPTEN)
  target_compile_options(cryanimation_core_wasm PRIVATE ${CRY_COMMON_COMPILE_OPTS} -D__forceinline=inline -D__cdecl=)
endif()

set(CRYANIMATION_SOURCES
  "${CRYANIM_WASM_DIR}/CrySkinBase.cpp"
  "${CRYANIM_WASM_DIR}/CrySkinFull.cpp"
  "${CRYANIM_WASM_DIR}/CrySkinBuilder.cpp"
  "${CRYANIM_WASM_DIR}/CrySkinBuilderBase.cpp"
  "${CRYANIM_WASM_DIR}/CryVertexBinding.cpp"
  "${CMAKE_CURRENT_SOURCE_DIR}/src/animation/CryAnimationBridge.cpp"
)

add_library(cryanimation_wasm STATIC ${CRYANIMATION_SOURCES})
target_link_libraries(cryanimation_wasm PUBLIC cryanimation_core_wasm)
target_include_directories(cryanimation_wasm BEFORE PRIVATE
  "${CRYANIM_WASM_DIR}"
  "${CMAKE_CURRENT_SOURCE_DIR}/pal"
  "${CMAKE_CURRENT_SOURCE_DIR}/src"
  "${CMAKE_CURRENT_SOURCE_DIR}/src/animation"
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

# engine/cmake/StageCryPhysics.cmake
# Stages authentic CryPhysics sources with Emscripten PAL guards and builds static library cryphysics_wasm.

set(CRYPHYS_WASM_DIR "${CMAKE_CURRENT_BINARY_DIR}/cryphysics_wasm")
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

file(READ "${CRYPHYS_WASM_DIR}/trimesh.cpp" _phys_tm)
string(REPLACE "volumes[nTrees++] = (pTrees[nTrees]=pTree)->Build(this);" "pTrees[nTrees]=pTree; volumes[nTrees] = pTree->Build(this); nTrees++;" _phys_tm "${_phys_tm}")
string(REPLACE "volumes[nTrees++] = (pTrees[nTrees]=pTree)->Build(this)*1.01f;" "pTrees[nTrees]=pTree; volumes[nTrees] = pTree->Build(this)*1.01f; nTrees++;" _phys_tm "${_phys_tm}")
string(REPLACE "volumes[nTrees++] = (pTrees[nTrees]=pTree)->Build(this)*favorAABB;" "pTrees[nTrees]=pTree; volumes[nTrees] = pTree->Build(this)*favorAABB; nTrees++;" _phys_tm "${_phys_tm}")
file(WRITE "${CRYPHYS_WASM_DIR}/trimesh.cpp" "${_phys_tm}")

file(READ "${CRYPHYS_WASM_DIR}/cylindergeom.cpp" _phys_cg)
string(REPLACE "com[nPieces++] = axes.z*(z0*0.5f*V[nPieces]);" "com[nPieces] = axes.z*(z0*0.5f*V[nPieces]); nPieces++;" _phys_cg "${_phys_cg}")
string(REPLACE "com[nPieces++] = axes.x*((2.0f/3)*cube(yb)*(h-z0)) + axes.z*((h+z0)*0.5f*V[nPieces]);" "com[nPieces] = axes.x*((2.0f/3)*cube(yb)*(h-z0)) + axes.z*((h+z0)*0.5f*V[nPieces]); nPieces++;" _phys_cg "${_phys_cg}")
file(WRITE "${CRYPHYS_WASM_DIR}/cylindergeom.cpp" "${_phys_cg}")

file(READ "${CRYPHYS_WASM_DIR}/linunprojectionchecks.cpp" _phys_lu)
string(REPLACE "idedgedst[ndst++] = idedgedst[ndst]&-bInside | iedge&~-bInside;" "idedgedst[ndst] = (idedgedst[ndst]&-bInside) | (iedge&~-bInside); ndst++;" _phys_lu "${_phys_lu}")
file(WRITE "${CRYPHYS_WASM_DIR}/linunprojectionchecks.cpp" "${_phys_lu}")

file(READ "${CRYPHYS_WASM_DIR}/physicalworld.cpp" _phys_pw)
string(REPLACE "m_pPhysicsStreamer->GetForeignName(pcurobj->m_pForeignData,pcurobj->m_iForeignData,pcurobj->m_iForeignFlags)" "(m_pPhysicsStreamer ? m_pPhysicsStreamer->GetForeignName(pcurobj->m_pForeignData,pcurobj->m_iForeignData,pcurobj->m_iForeignFlags) : \"Unknown\")" _phys_pw "${_phys_pw}")
file(WRITE "${CRYPHYS_WASM_DIR}/physicalworld.cpp" "${_phys_pw}")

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

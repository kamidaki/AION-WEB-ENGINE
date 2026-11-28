# engine/cmake/StageCryCommon.cmake
# Adapts read-only CryCommon headers into build-dir PAL stage (standard C++ conformance without mutating source tree).

set(CRYCOMMON_WASM_DIR "${CMAKE_CURRENT_BINARY_DIR}/crycommon_wasm")
file(MAKE_DIRECTORY "${CRYCOMMON_WASM_DIR}")
file(COPY "${CRY3D_DIR}/CryCommon/" DESTINATION "${CRYCOMMON_WASM_DIR}")
file(REMOVE "${CRYCOMMON_WASM_DIR}/platform.h")

file(READ "${CRYCOMMON_WASM_DIR}/Cry_Vector3.h" _cry_vec3)
string(REPLACE "inline Vec3_tpl<f32>::Vec3_tpl(type_min)" "template<> inline Vec3_tpl<f32>::Vec3_tpl(type_min)" _cry_vec3 "${_cry_vec3}")
string(REPLACE "inline Vec3_tpl<f32>::Vec3_tpl(type_max)" "template<> inline Vec3_tpl<f32>::Vec3_tpl(type_max)" _cry_vec3 "${_cry_vec3}")
string(REPLACE "inline Vec3_tpl<f64>::Vec3_tpl(type_min)" "template<> inline Vec3_tpl<f64>::Vec3_tpl(type_min)" _cry_vec3 "${_cry_vec3}")
string(REPLACE "inline Vec3_tpl<f64>::Vec3_tpl(type_max)" "template<> inline Vec3_tpl<f64>::Vec3_tpl(type_max)" _cry_vec3 "${_cry_vec3}")
string(REPLACE "#endif //vector" "Plane GetPlane( const Vec3 &normal, const Vec3 &point );\nPlane GetPlane( const Vec3 &v0, const Vec3 &v1, const Vec3 &v2 );\n#endif //vector" _cry_vec3 "${_cry_vec3}")
# Eliminate Clang/LLVM strict subobject provenance UB on &x + i in Vec3_tpl
string(REPLACE "ILINE F &operator [] (int index)\t\t  { assert(index>=0 && index<=2); return ((F*)this)[index]; }" "ILINE F &operator [] (int index)\t\t  { assert(index>=0 && index<=2); return index==0 ? x : (index==1 ? y : z); }" _cry_vec3 "${_cry_vec3}")
string(REPLACE "ILINE F operator [] (int index) const { assert(index>=0 && index<=2); return ((F*)this)[index]; }" "ILINE F operator [] (int index) const { assert(index>=0 && index<=2); return index==0 ? x : (index==1 ? y : z); }" _cry_vec3 "${_cry_vec3}")
string(REPLACE "ILINE Vec3_tpl permutated(int new_z) const { return Vec3_tpl(*(&x+inc_mod3[new_z]), *(&x+dec_mod3[new_z]), *(&x+new_z)); }" "ILINE Vec3_tpl permutated(int new_z) const { return Vec3_tpl((*this)[inc_mod3[new_z]], (*this)[dec_mod3[new_z]], (*this)[new_z]); }" _cry_vec3 "${_cry_vec3}")
file(WRITE "${CRYCOMMON_WASM_DIR}/Cry_Vector3.h" "${_cry_vec3}")

file(READ "${CRYCOMMON_WASM_DIR}/Cry_Vector2.h" _cry_vec2)
string(REPLACE "F& operator[](int idx) { return *((F*)&x+idx); }" "F& operator[](int idx) { return idx==0 ? x : y; }" _cry_vec2 "${_cry_vec2}")
string(REPLACE "F operator[](int idx) const { return *((F*)&x+idx); }" "F operator[](int idx) const { return idx==0 ? x : y; }" _cry_vec2 "${_cry_vec2}")
file(WRITE "${CRYCOMMON_WASM_DIR}/Cry_Vector2.h" "${_cry_vec2}")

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

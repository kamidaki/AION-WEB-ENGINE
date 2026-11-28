// engine-wasm/pal/platform.h
// WebAssembly Platform Abstraction Layer replacing CryCommon platform.h when __EMSCRIPTEN__ is defined.
#ifndef _PLATFORM_H_
#define _PLATFORM_H_

#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#endif

#include <stdint.h>
#include <stddef.h>
#include <stdlib.h>
#include <string.h>
#include <stdio.h>
#include <math.h>
#include <assert.h>
#include "windows.h"

#ifdef __cplusplus
#include <string>
using std::string;
#endif

#ifdef __cplusplus
#if defined(__EMSCRIPTEN__) || defined(__clang__) || defined(__GNUC__)
#define ILINE inline __attribute__((always_inline))
#else
#define ILINE inline
#endif
#else
#define ILINE inline
#endif

// Standard fixed-width CryEngine types (LP32/ILP32 WASM safe)
typedef signed char       int8;
typedef signed short      int16;
typedef signed int        int32;
typedef int64_t           int64;
typedef unsigned char     uint8;
typedef unsigned short    uint16;
typedef unsigned int      uint32;
typedef uint64_t          uint64;

typedef float             f32;
typedef double            f64;

typedef unsigned char     uchar;
typedef unsigned short    ushort;
typedef unsigned int      uint;
typedef unsigned long     ulong;

typedef int8              s8;
typedef int16             s16;
typedef int32             s32;
typedef int64             s64;
typedef uint8             u8;
typedef uint16            u16;
typedef uint32            u32;
typedef uint64            u64;

typedef uint16            vtx_idx;
typedef double            real;
typedef int               index_t;
typedef uint32*           PUINT;

#ifdef _CPU_X86
#undef _CPU_X86
#endif
#ifdef _CPU_AMD64
#undef _CPU_AMD64
#endif

#define CPUF_FPU    1
#define CPUF_MMX    2
#define CPUF_3DNOW  4
#define CPUF_SSE    8
#define CPUF_SSE2   16

#define DEFINE_ALIGNED_DATA(type, name, alignment) type name __attribute__((aligned(alignment)));
#define DEFINE_ALIGNED_DATA_STATIC(type, name, alignment) static type name __attribute__((aligned(alignment)));
#define DEFINE_ALIGNED_DATA_CONST(type, name, alignment) const type name __attribute__((aligned(alignment)));

#ifndef SAFE_DELETE
#define SAFE_DELETE(p) { if (p) { delete (p); (p) = nullptr; } }
#endif
#ifndef SAFE_DELETE_ARRAY
#define SAFE_DELETE_ARRAY(p) { if (p) { delete[] (p); (p) = nullptr; } }
#endif
#ifndef SAFE_RELEASE
#define SAFE_RELEASE(p) { if (p) { (p)->Release(); (p) = nullptr; } }
#endif
#ifndef SAFE_RELEASE_FORCE
#define SAFE_RELEASE_FORCE(p) { if (p) { (p)->Release(1); (p) = nullptr; } }
#endif

#ifndef DEBUG_BREAK
#define DEBUG_BREAK ((void)0)
#endif

#define RC_EXECUTABLE "rc"
#define ZeroStruct(t) { memset(&(t), 0, sizeof(t)); }

#ifndef CRY_MATH_NO_ASM
#define CRY_MATH_NO_ASM 1
#endif

// Portable high-resolution monotonic tick counter for WebAssembly (zero x86 rdtsc assembly)
#ifdef __cplusplus
inline int64 GetTicks() {
#ifdef __EMSCRIPTEN__
  return (int64)(emscripten_get_now() * 1000.0);
#else
  return 0;
#endif
}
inline int IsHeapValid() { return 1; }
#endif

inline int32_t InterlockedIncrement(volatile int32_t* p) { return ++(*p); }
inline int32_t InterlockedDecrement(volatile int32_t* p) { return --(*p); }

#define _strtime(buf) do { strcpy((buf), "00:00:00"); } while(0)
#define _strdate(buf) do { strcpy((buf), "01/01/26"); } while(0)

#ifndef fopen_nocase
#define fopen_nocase fopen
#endif
#ifndef __min
#define __min(a,b) (((a) < (b)) ? (a) : (b))
#endif
#ifndef __max
#define __max(a,b) (((a) > (b)) ? (a) : (b))
#endif

#endif // _PLATFORM_H_

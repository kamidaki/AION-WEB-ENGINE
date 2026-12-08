// engine-wasm/pal/windows.h
// WebAssembly Platform Abstraction Layer — Minimal Windows/POSIX compat types for CryEngine headers.
// Preserves original Win32 headers untouched on Windows builds.
#ifndef _AION_WASM_PAL_WINDOWS_H_
#define _AION_WASM_PAL_WINDOWS_H_

#include <stdint.h>
#include <stddef.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <stdio.h>
#include <ctype.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef uint8_t   BYTE;
typedef uint16_t  WORD;
typedef uint32_t  DWORD;
typedef int32_t   LONG;
typedef LONG      HRESULT;
typedef uint32_t  ULONG;
typedef uint32_t  UINT;
typedef int32_t   INT;
typedef int32_t   BOOL;
typedef intptr_t  INT_PTR;
typedef uintptr_t UINT_PTR;
typedef uintptr_t ULONG_PTR;
typedef uintptr_t DWORD_PTR;
typedef DWORD*    LPDWORD;
typedef void      VOID;
typedef void*     PVOID;
typedef void*     LPVOID;
typedef const void* LPCVOID;
typedef void*     HANDLE;
typedef void*     HWND;
typedef void*     HDC;
typedef void*     HGLRC;
typedef void*     HINSTANCE;
typedef void*     HMODULE;
typedef const char* LPCSTR;
typedef char*     LPSTR;
typedef wchar_t   WCHAR;
typedef WCHAR*    LPWSTR;
typedef const WCHAR* LPCWSTR;

#ifndef TRUE
#define TRUE 1
#endif
#ifndef FALSE
#define FALSE 0
#endif

#ifndef MAX_PATH
#define MAX_PATH 260
#endif

#ifndef WINAPI
#define WINAPI
#endif
#ifndef CALLBACK
#define CALLBACK
#endif
#ifndef APIENTRY
#define APIENTRY
#endif
#ifndef __cdecl
#define __cdecl
#endif
#ifndef __stdcall
#define __stdcall
#endif
#ifndef __fastcall
#define __fastcall
#endif
#ifndef _inline
#define _inline inline
#endif
#ifndef __forceinline
#define __forceinline inline
#endif

#ifndef MAKEFOURCC
#define MAKEFOURCC(ch0, ch1, ch2, ch3) \
  ((DWORD)(BYTE)(ch0) | ((DWORD)(BYTE)(ch1) << 8) | ((DWORD)(BYTE)(ch2) << 16) | ((DWORD)(BYTE)(ch3) << 24))
#endif

#ifndef _FILETIME_DEFINED
#define _FILETIME_DEFINED
typedef struct _FILETIME {
  DWORD dwLowDateTime;
  DWORD dwHighDateTime;
} FILETIME;
#endif

typedef union _LARGE_INTEGER {
  struct {
    DWORD LowPart;
    LONG HighPart;
  };
  struct {
    DWORD LowPart;
    LONG HighPart;
  } u;
  int64_t QuadPart;
} LARGE_INTEGER;

#ifndef _FINDDATA_T_DEFINED
#define _FINDDATA_T_DEFINED
struct _finddata_t {
  unsigned attrib;
  int64_t time_create;
  int64_t time_access;
  int64_t time_write;
  unsigned long size;
  char name[260];
};
#endif

#define _A_NORMAL 0x00
#define _A_RDONLY 0x01
#define _A_HIDDEN 0x02
#define _A_SYSTEM 0x04
#define _A_SUBDIR 0x10
#define _A_ARCH   0x20

#ifndef stricmp
#define stricmp strcasecmp
#endif
#ifndef _stricmp
#define _stricmp strcasecmp
#endif
#ifndef strnicmp
#define strnicmp strncasecmp
#endif
#ifndef _strnicmp
#define _strnicmp strncasecmp
#endif
#ifndef memicmp
inline int memicmp(const void* a, const void* b, size_t n) {
  return strncasecmp((const char*)a, (const char*)b, n);
}
#endif

inline char* _strlwr_web(char* s) {
  if (!s) return s;
  for (char* p = s; *p; ++p) *p = (char)tolower((unsigned char)*p);
  return s;
}
#ifndef _strlwr
#define _strlwr _strlwr_web
#endif
#ifndef strlwr
#define strlwr _strlwr_web
#endif

inline void OutputDebugStringA(const char* s) {
  if (s) fprintf(stderr, "[CryDebug] %s\n", s);
}
#define OutputDebugString OutputDebugStringA

#ifdef __cplusplus
}
#endif

#endif // _AION_WASM_PAL_WINDOWS_H_

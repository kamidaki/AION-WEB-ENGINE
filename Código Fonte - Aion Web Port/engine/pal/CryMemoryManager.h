// engine-wasm/pal/CryMemoryManager.h
// WebAssembly PAL memory hooks mapping CryEngine pool macros to standard WASM heap.
#ifndef _CRY_MEMORY_MANAGER_H_
#define _CRY_MEMORY_MANAGER_H_

#include <stdlib.h>

#ifdef __cplusplus
extern "C" {
#endif

inline void* CryModuleMalloc(size_t size) { return malloc(size); }
inline void* CryModuleCalloc(size_t num, size_t size) { return calloc(num, size); }
inline void* CryModuleRealloc(void* ptr, size_t size) { return realloc(ptr, size); }
inline void  CryModuleFree(void* ptr) { free(ptr); }
inline void* CryModuleReallocSize(void* ptr, size_t, size_t size) { return realloc(ptr, size); }
inline void  CryModuleFreeSize(void* ptr, size_t) { free(ptr); }

#ifdef __cplusplus
}
#endif

#ifndef _ACCESS_POOL
#define _ACCESS_POOL
#endif

#endif // _CRY_MEMORY_MANAGER_H_

// engine-wasm/src/CryScriptAion.h
// Genuine CryScriptSystem Lua 4.1 runtime integrated with CWebCryPak, CryAnimation, CryPhysics, CryFont, CryInput, CrySound.
#pragma once

#include <cstdint>
#include <string>

namespace aion_wasm {

bool ScriptSystemInit();
void ScriptSystemShutdown();
bool ScriptExecuteBuffer(const char* luaCode, size_t byteLen);
bool ScriptExecuteFileFromPak(const char* virtualPath);
const char* ScriptGetLastOutput();
const char* ScriptGetLastError();
uint32_t ScriptGetEvalCount();
const char* ScriptGetCVar(const char* name);
void ScriptSetCVar(const char* name, const char* value);

} // namespace aion_wasm

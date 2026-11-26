@echo off
setlocal enabledelayedexpansion

set "SCRIPT_DIR=%~dp0"
set "ROOT_DIR=%SCRIPT_DIR%.."
set "BUILD_DIR=%ROOT_DIR%\engine-wasm\build-wasm"
set "VS_CMAKE=C:\Program Files\Microsoft Visual Studio\2022\Community\Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin\cmake.exe"
set "VS_NINJA=C:\Program Files\Microsoft Visual Studio\2022\Community\Common7\IDE\CommonExtensions\Microsoft\CMake\Ninja\ninja.exe"

if not exist "C:\tools\emsdk\emsdk_env.bat" (
  echo [WASM BUILD] Emscripten SDK nao encontrado em C:\tools\emsdk
  exit /b 1
)

call "C:\tools\emsdk\emsdk_env.bat" >nul
set "PATH=C:\Program Files\Microsoft Visual Studio\2022\Community\Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin;C:\Program Files\Microsoft Visual Studio\2022\Community\Common7\IDE\CommonExtensions\Microsoft\CMake\Ninja;%PATH%"

if not exist "%ROOT_DIR%\public\wasm" mkdir "%ROOT_DIR%\public\wasm"
if not exist "%BUILD_DIR%" mkdir "%BUILD_DIR%"

echo [WASM BUILD] Configurando CMake com Emscripten + Ninja...
"C:\tools\emsdk\upstream\emscripten\emcmake.exe" "%VS_CMAKE%" ^
  -G Ninja ^
  -S "%ROOT_DIR%\engine-wasm" ^
  -B "%BUILD_DIR%" ^
  -DCMAKE_MAKE_PROGRAM="%VS_NINJA%" ^
  -DCMAKE_BUILD_TYPE=Release
if errorlevel 1 exit /b 1

echo [WASM BUILD] Compilando aion_cryengine.wasm...
"%VS_CMAKE%" --build "%BUILD_DIR%" --parallel
if errorlevel 1 exit /b 1

echo [WASM BUILD] Concluido com sucesso: public\wasm\aion_cryengine.wasm e .js
dir "%ROOT_DIR%\public\wasm"

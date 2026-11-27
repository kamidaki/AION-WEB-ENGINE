@echo off
setlocal enabledelayedexpansion

set "SCRIPT_DIR=%~dp0"
set "ROOT_DIR=%SCRIPT_DIR%.."
set "BUILD_DIR=%ROOT_DIR%\engine-wasm\build-wasm"
set "VS_CMAKE_DIR=C:\Program Files\Microsoft Visual Studio\2022\Community\Common7\IDE\CommonExtensions\Microsoft\CMake"

if not exist "C:\tools\emsdk\emsdk_env.bat" (
  echo [WASM BUILD] Emscripten SDK nao encontrado em C:\tools\emsdk
  exit /b 1
)

call "C:\tools\emsdk\emsdk_env.bat" >nul

rem CMake: Visual Studio embutido, senao o do PATH (ex.: C:\Program Files\CMake)
set "CMAKE_EXE=%VS_CMAKE_DIR%\CMake\bin\cmake.exe"
if not exist "%CMAKE_EXE%" (
  for /f "delims=" %%C in ('where cmake 2^>nul') do if not defined CMAKE_FOUND set "CMAKE_FOUND=%%C"
  set "CMAKE_EXE=!CMAKE_FOUND!"
)
if not defined CMAKE_EXE (
  echo [WASM BUILD] CMake nao encontrado
  exit /b 1
)

rem Ninja: Visual Studio embutido, senao C:\tools\ninja, senao o do PATH
set "NINJA_EXE=%VS_CMAKE_DIR%\Ninja\ninja.exe"
if not exist "%NINJA_EXE%" set "NINJA_EXE=C:\tools\ninja\ninja.exe"
if not exist "%NINJA_EXE%" (
  for /f "delims=" %%N in ('where ninja 2^>nul') do if not defined NINJA_FOUND set "NINJA_FOUND=%%N"
  set "NINJA_EXE=!NINJA_FOUND!"
)
if not defined NINJA_EXE (
  echo [WASM BUILD] Ninja nao encontrado
  exit /b 1
)

rem Fontes da CryEngine reconstruida: defina CRYENGINE_SRC_ROOT para sobrescrever o padrao do CMakeLists
chcp 65001 >nul
set SRC_ROOT_ARG=
if defined CRYENGINE_SRC_ROOT set SRC_ROOT_ARG="-DCRYENGINE_SRC_ROOT=%CRYENGINE_SRC_ROOT%"

if not exist "%ROOT_DIR%\public\wasm" mkdir "%ROOT_DIR%\public\wasm"
if not exist "%BUILD_DIR%" mkdir "%BUILD_DIR%"

echo [WASM BUILD] CMake: %CMAKE_EXE%
echo [WASM BUILD] Ninja: %NINJA_EXE%
echo [WASM BUILD] Configurando CMake com Emscripten + Ninja...
call emcmake "%CMAKE_EXE%" ^
  -G Ninja ^
  -S "%ROOT_DIR%\engine-wasm" ^
  -B "%BUILD_DIR%" ^
  -DCMAKE_MAKE_PROGRAM="%NINJA_EXE%" ^
  -DCMAKE_BUILD_TYPE=Release ^
  %SRC_ROOT_ARG%
if errorlevel 1 exit /b 1

echo [WASM BUILD] Compilando aion_cryengine.wasm...
"%CMAKE_EXE%" --build "%BUILD_DIR%" --parallel
if errorlevel 1 exit /b 1

echo [WASM BUILD] Concluido com sucesso: public\wasm\aion_cryengine.wasm e .js
dir "%ROOT_DIR%\public\wasm"

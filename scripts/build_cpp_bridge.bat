@echo off
rem scripts/build_cpp_bridge.bat
rem Compiles the native C++ Aion Bridge execution core (aion_bridge.exe)
rem Lost Academy Group - Tri-Layer Architecture (C++ Native Core)

setlocal

set "VS_VCVARS=C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat"
if exist "%VS_VCVARS%" (
    call "%VS_VCVARS%"
) else (
    echo [WARNING] vcvars64.bat not found at default location. Ensure cl.exe is in PATH.
)

echo [BUILD_CPP] Compiling server\native\aion_bridge.cpp with MSVC cl.exe...

cl.exe /O2 /EHsc /std:c++17 /W3 /DWIN32_LEAN_AND_MEAN /D_CRT_SECURE_NO_WARNINGS /I launcher\src server\native\aion_bridge.cpp launcher\src\wic_jpeg.cpp /Fe:server\native\aion_bridge.exe /link ole32.lib windowscodecs.lib oleaut32.lib user32.lib gdi32.lib kernel32.lib psapi.lib

if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] C++ compilation failed with error code %ERRORLEVEL%
    exit /b %ERRORLEVEL%
)

copy /y server\native\aion_bridge.exe dist\aion_bridge.exe >nul 2>&1
del aion_bridge.obj wic_jpeg.obj >nul 2>&1

echo [BUILD_CPP] Successfully compiled C++ native bridge: server\native\aion_bridge.exe
endlocal

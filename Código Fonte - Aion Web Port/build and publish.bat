@echo off
chcp 65001 >nul
setlocal EnableExtensions EnableDelayedExpansion

REM ==============================================================================
REM AION WEB ENGINE - Script Oficial de Compilacao, Validacao e Publicacao
REM Compila Frontend, Backend, Engine WASM (C++20) e Launcher Rust, executa testes
REM e publica build standalone em "Compilacao Final" sem residuos de desenvolvimento.
REM ==============================================================================

set "SCRIPT_DIR=%~dp0"
if "%SCRIPT_DIR:~-1%"=="\" set "SCRIPT_DIR=%SCRIPT_DIR:~0,-1%"
for %%I in ("%SCRIPT_DIR%") do set "SRC_ROOT=%%~fI"
for %%I in ("%SRC_ROOT%\..") do set "REPO_ROOT=%%~fI"

set "FINAL_DIR=%REPO_ROOT%\Compilação Final"
set "DOCS_TOOLS_DIR=%REPO_ROOT%\Documentos-Ferramentas-Utilidades"
set "STAGE_DIR=%SRC_ROOT%\.staging-build"
set "BACKUP_DIR=%SRC_ROOT%\.staging-backup"
set "PKG_DIR=%DOCS_TOOLS_DIR%\pacotes"
set "REPORT_DIR=%DOCS_TOOLS_DIR%\relatorios"
set "CALLER_CWD=%CD%"

set "APP_VERSION=1.2.9"
for /f "usebackq delims=" %%V in (`node -e "const fs=require('fs'),p=require('path');try{const j=JSON.parse(fs.readFileSync(p.join(process.argv[1],'package.json'),'utf8'));if(j.version)process.stdout.write(String(j.version));}catch{}" "%SRC_ROOT%"`) do set "APP_VERSION=%%V"

set "REPORT_FILE=%REPORT_DIR%\relatorio-build-v%APP_VERSION%.md"
if not exist "%REPORT_DIR%" mkdir "%REPORT_DIR%"
if not exist "%PKG_DIR%" mkdir "%PKG_DIR%"

echo ============================================================================
echo [BUILD AND PUBLISH] AION WEB ENGINE v%APP_VERSION%
echo [BUILD AND PUBLISH] Diretorio de origem da chamada: %CALLER_CWD%
echo [BUILD AND PUBLISH] Raiz do repositorio detectada : %REPO_ROOT%
echo ============================================================================
echo.

REM ------------------------------------------------------------------------------
echo [ETAPA 1/9] Validando pre-requisitos de compilacao...
REM ------------------------------------------------------------------------------
where node >nul 2>&1 || (
    echo [ERRO] Node.js nao encontrado no PATH.
    goto :fail
)
where npm >nul 2>&1 || (
    echo [ERRO] npm nao encontrado no PATH.
    goto :fail
)
where cargo >nul 2>&1 || (
    echo [ERRO] Rust Cargo nao encontrado no PATH.
    goto :fail
)
where tar >nul 2>&1 || (
    echo [ERRO] Utilitario tar do sistema nao encontrado no PATH.
    goto :fail
)

set "EMSDK_PROBE="
if defined EMSDK if exist "%EMSDK%\emsdk_env.bat" set "EMSDK_PROBE=%EMSDK%"
if not defined EMSDK_PROBE where em++ >nul 2>&1 && set "EMSDK_PROBE=PATH"
if not defined EMSDK_PROBE if exist "%USERPROFILE%\emsdk\emsdk_env.bat" set "EMSDK_PROBE=%USERPROFILE%\emsdk"
if not defined EMSDK_PROBE if exist "%SystemDrive%\tools\emsdk\emsdk_env.bat" set "EMSDK_PROBE=%SystemDrive%\tools\emsdk"
if not defined EMSDK_PROBE if exist "%SystemDrive%\emsdk\emsdk_env.bat" set "EMSDK_PROBE=%SystemDrive%\emsdk"
if not defined EMSDK_PROBE (
    echo [ERRO] Emscripten SDK nao encontrado. Configure a variavel EMSDK no ambiente.
    goto :fail
)

for /f "delims=" %%N in ('node -v') do set "NODE_VER=%%N"
for /f "delims=" %%C in ('cargo --version') do set "CARGO_VER=%%C"
echo [OK] Node: %NODE_VER% ^| Cargo: %CARGO_VER% ^| Emscripten: %EMSDK_PROBE%
echo.

REM ------------------------------------------------------------------------------
echo [ETAPA 2/9] Verificando e preparando dependencias Node.js...
REM ------------------------------------------------------------------------------
pushd "%SRC_ROOT%"
if not exist "%SRC_ROOT%\node_modules\ws\package.json" (
    call npm ci --no-audit --no-fund
    if errorlevel 1 (
        popd
        echo [ERRO] Falha ao instalar dependencias de desenvolvimento ^(npm ci^).
        goto :fail
    )
) else (
    echo [OK] Dependencias Node.js ^(ws^) presentes em node_modules.
)
popd
echo.

REM ------------------------------------------------------------------------------
echo [ETAPA 3/9] Validando sintaxe do Backend e Frontend...
REM ------------------------------------------------------------------------------
node -e "const fs=require('fs'),path=require('path'),cp=require('child_process');const srcRoot=process.argv[1];const dirs=[path.join(srcRoot,'backend'),path.join(srcRoot,'frontend')];const files=[];function walk(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){if(e.name==='node_modules'||(e.name==='wasm'&&path.basename(d)==='frontend'))continue;const f=path.join(d,e.name);if(e.isDirectory())walk(f);else if(e.isFile()&&f.endsWith('.js'))files.push(f);}}dirs.forEach(walk);for(const f of files){cp.execFileSync(process.execPath,['--check',f],{stdio:'inherit'});}console.log('[OK] Sintaxe JS validada em '+files.length+' arquivos.');" "%SRC_ROOT%"
if errorlevel 1 (
    echo [ERRO] Falha de sintaxe JavaScript no backend ou frontend.
    goto :fail
)
if not exist "%SRC_ROOT%\frontend\index.html" (
    echo [ERRO] Frontend index.html ausente.
    goto :fail
)
if not exist "%SRC_ROOT%\frontend\favicon.ico" (
    echo [ERRO] Frontend favicon.ico unificado ausente.
    goto :fail
)
if not exist "%SRC_ROOT%\launcher\app_icon.ico" (
    echo [ERRO] Launcher app_icon.ico unificado ausente.
    goto :fail
)
echo.

REM ------------------------------------------------------------------------------
echo [ETAPA 4/9] Preparando staging isolada e removendo artefatos antigos...
REM ------------------------------------------------------------------------------
if exist "%STAGE_DIR%" rmdir /s /q "%STAGE_DIR%"
if exist "%BACKUP_DIR%" rmdir /s /q "%BACKUP_DIR%"
mkdir "%STAGE_DIR%"
mkdir "%STAGE_DIR%\backend"
mkdir "%STAGE_DIR%\frontend"
mkdir "%STAGE_DIR%\frontend\wasm"
mkdir "%STAGE_DIR%\cloudflare"
echo [OK] Area de staging isolada criada.
echo.

REM ------------------------------------------------------------------------------
echo [ETAPA 5/9] Compilando Engine CryEngine C++20 em WebAssembly...
REM ------------------------------------------------------------------------------
set "WASM_OUTPUT_DIR=%STAGE_DIR%\frontend\wasm"
set "AION_WASM_OUTPUT_DIR=%STAGE_DIR%\frontend\wasm"
call "%SRC_ROOT%\engine\build_wasm.bat"
if errorlevel 1 (
    echo [ERRO] Falha na compilacao C++/WASM em engine/build_wasm.bat.
    goto :fail
)
if not exist "%STAGE_DIR%\frontend\wasm\aion_cryengine.wasm" (
    echo [ERRO] Binario aion_cryengine.wasm nao encontrado apos build WASM.
    goto :fail
)
if not exist "%STAGE_DIR%\frontend\wasm\aion_cryengine.js" (
    echo [ERRO] Wrapper aion_cryengine.js nao encontrado apos build WASM.
    goto :fail
)
echo [OK] Engine WASM compilada na area de staging.
echo.

REM ------------------------------------------------------------------------------
echo [ETAPA 6/9] Compilando Launcher Desktop Rust ^(Aion Web Engine.exe^)...
REM ------------------------------------------------------------------------------
where cl >nul 2>&1
if errorlevel 1 (
    set "VCVARS_BAT="
    if exist "%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe" (
        for /f "usebackq tokens=*" %%i in (`"%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do (
            if exist "%%i\VC\Auxiliary\Build\vcvars64.bat" set "VCVARS_BAT=%%i\VC\Auxiliary\Build\vcvars64.bat"
        )
    )
    if not defined VCVARS_BAT if exist "%ProgramFiles%\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" set "VCVARS_BAT=%ProgramFiles%\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat"
    if not defined VCVARS_BAT if exist "%ProgramFiles%\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" set "VCVARS_BAT=%ProgramFiles%\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat"
    if defined VCVARS_BAT (
        call "!VCVARS_BAT!" >nul
    )
)
cargo build --release --manifest-path "%SRC_ROOT%\launcher\Cargo.toml"
if errorlevel 1 (
    echo [ERRO] Falha na compilacao Rust do Launcher em launcher/Cargo.toml.
    goto :fail
)
if not exist "%SRC_ROOT%\launcher\target\release\aion_web_engine.exe" (
    echo [ERRO] Executavel release aion_web_engine.exe nao gerado.
    goto :fail
)
copy /y "%SRC_ROOT%\launcher\target\release\aion_web_engine.exe" "%STAGE_DIR%\Aion Web Engine.exe" >nul
if errorlevel 1 (
    echo [ERRO] Falha ao copiar Aion Web Engine.exe para staging.
    goto :fail
)
echo [OK] Launcher Rust compilado em staging: Aion Web Engine.exe
echo.

REM ------------------------------------------------------------------------------
echo [ETAPA 7/9] Montando distribuicao standalone em staging ^(sem fontes/ferramentas^)...
REM ------------------------------------------------------------------------------
robocopy "%SRC_ROOT%\backend" "%STAGE_DIR%\backend" /E /NFL /NDL /NJH /NJS /NC /NS /XD "__pycache__" ".git" "logs" >nul
if %ERRORLEVEL% GEQ 8 (
    echo [ERRO] Falha ao copiar backend para staging ^(robocopy %ERRORLEVEL%^).
    goto :fail
)
robocopy "%SRC_ROOT%\frontend" "%STAGE_DIR%\frontend" /E /NFL /NDL /NJH /NJS /NC /NS /XD "%SRC_ROOT%\frontend\wasm" ".git" >nul
if %ERRORLEVEL% GEQ 8 (
    echo [ERRO] Falha ao copiar frontend para staging ^(robocopy %ERRORLEVEL%^).
    goto :fail
)
if not exist "%STAGE_DIR%\frontend\js\wasm\CryEngineWasmClient.js" (
    echo [ERRO] Modulo frontend/js/wasm/CryEngineWasmClient.js ausente no staging.
    goto :fail
)
node -e "const fs=require('fs'),p=require('path'),root=p.resolve(process.argv[1],'frontend'),v=new Set(),bad=[],re=/(?:import\s+(?:[A-Za-z0-9_*{},$\s]+\s+from\s+)?|export\s+[A-Za-z0-9_*{},$\s]+\s+from\s+|import\s*\(\s*)([\x27\x22])([./][A-Za-z0-9_./?=@-]+)\1/g;function walk(r){let c=r.split('?')[0].split('#')[0];while(c.startsWith('/'))c=c.slice(1);const a=p.resolve(root,c);if(v.has(a))return;v.add(a);if(fs.existsSync(a)===false){bad.push(c);return;}const s=fs.readFileSync(a,'utf8'),d=p.dirname(a),rx=new RegExp(re.source,'g');let m;while((m=rx.exec(s))){const sp=m[2],cl=sp.split('?')[0].split('#')[0],nx=cl.startsWith('/')?p.resolve(root,cl.slice(1)):p.resolve(d,cl);if(fs.existsSync(nx)===false)bad.push(c+' requires '+sp);else walk(p.relative(root,nx).split(p.sep).join('/'));}}walk('js/app.js');walk('admin/admin.js');if(bad.length){console.error('[ERRO] Imports ESM ausentes no staging:',bad);process.exit(1);}console.log('[OK] Grafo ESM do frontend validado no staging ('+v.size+' modulos).');" "%STAGE_DIR%"
if errorlevel 1 (
    echo [ERRO] Falha na validacao do grafo de modulos ESM do frontend no staging.
    goto :fail
)
robocopy "%SRC_ROOT%\cloudflare" "%STAGE_DIR%\cloudflare" /E /NFL /NDL /NJH /NJS /NC /NS /XD ".git" >nul
if %ERRORLEVEL% GEQ 8 (
    echo [ERRO] Falha ao copiar cloudflare para staging ^(robocopy %ERRORLEVEL%^).
    goto :fail
)

copy /y "%SRC_ROOT%\package.json" "%STAGE_DIR%\package.json" >nul
copy /y "%SRC_ROOT%\package-lock.json" "%STAGE_DIR%\package-lock.json" >nul
copy /y "%SRC_ROOT%\.htaccess" "%STAGE_DIR%\.htaccess" >nul
if exist "%REPO_ROOT%\.env.example" copy /y "%REPO_ROOT%\.env.example" "%STAGE_DIR%\.env.example" >nul
if exist "%REPO_ROOT%\LICENSE" copy /y "%REPO_ROOT%\LICENSE" "%STAGE_DIR%\LICENSE" >nul

pushd "%STAGE_DIR%"
call npm ci --omit=dev --no-audit --no-fund
if errorlevel 1 (
    popd
    echo [ERRO] Falha ao instalar dependencias de producao ^(npm ci --omit=dev^) no bundle final.
    goto :fail
)
popd
echo [OK] Bundle standalone montado com dependencias exclusivas de producao.
echo.

REM ------------------------------------------------------------------------------
echo [ETAPA 8/9] Promovendo staging transacionalmente e validando todas as suites...
REM ------------------------------------------------------------------------------
set "USED_MIRROR_PROMOTE=0"
if exist "%FINAL_DIR%" (
    move /y "%FINAL_DIR%" "%BACKUP_DIR%" >nul 2>&1
    if errorlevel 1 (
        echo [AVISO] Diretorio Compilacao Final em observacao pelo Explorer/IDE; usando promocao espelhada segura...
        set "USED_MIRROR_PROMOTE=1"
        robocopy "%FINAL_DIR%" "%BACKUP_DIR%" /MIR /NFL /NDL /NJH /NJS /NC /NS >nul
        if !ERRORLEVEL! GEQ 8 (
            echo [ERRO] Nao foi possivel fazer backup espelhado de Compilacao Final ^(verifique arquivos em uso^).
            goto :fail
        )
        robocopy "%STAGE_DIR%" "%FINAL_DIR%" /MIR /NFL /NDL /NJH /NJS /NC /NS >nul
        if !ERRORLEVEL! GEQ 8 (
            echo [ERRO] Falha ao atualizar Compilacao Final via espelhamento ^(verifique Aion Web Engine.exe em uso^).
            robocopy "%BACKUP_DIR%" "%FINAL_DIR%" /MIR /NFL /NDL /NJH /NJS /NC /NS >nul
            goto :fail
        )
        rmdir /s /q "%STAGE_DIR%" >nul 2>&1
    )
)
if "!USED_MIRROR_PROMOTE!"=="0" (
    move /y "%STAGE_DIR%" "%FINAL_DIR%" >nul
    if errorlevel 1 (
        echo [ERRO] Falha ao promover staging para Compilacao Final.
        if exist "%BACKUP_DIR%" move /y "%BACKUP_DIR%" "%FINAL_DIR%" >nul
        goto :fail
    )
)

echo [TESTE] Executando suite Rust ^(cargo test^)...
cargo test --manifest-path "%SRC_ROOT%\launcher\Cargo.toml"
if errorlevel 1 (
    echo [ERRO] Falha nos testes unitarios Rust ^(cargo test^). Revertendo Compilacao Final...
    goto :rollback_final
)

echo [TESTE] Executando suite Node.js + CryEngine WASM + Auditoria ^(npm test^)...
pushd "%SRC_ROOT%"
call npm test
set "TEST_EXIT=!ERRORLEVEL!"
popd
if not "!TEST_EXIT!"=="0" (
    echo [ERRO] Falha na suite Node.js / WASM ^(codigo !TEST_EXIT!^). Revertendo Compilacao Final...
    goto :rollback_final
)

echo [TESTE] Executando auditoria estatica ^(ConfigManager.runAutomatedAudit^)...
node -e "import('node:url').then(async({pathToFileURL})=>{const p=await import('node:path');const u=pathToFileURL(p.default.join(process.argv[1],'backend','ConfigManager.js')).href;const{ConfigManager}=await import(u);const f=ConfigManager.runAutomatedAudit(process.argv[2]);if(f.length){console.error(JSON.stringify(f,null,2));process.exit(1);}console.log('[OK] ConfigManager.runAutomatedAudit: 0 achados.');});" "%FINAL_DIR%" "%REPO_ROOT%"
if errorlevel 1 (
    echo [ERRO] ConfigManager.runAutomatedAudit encontrou violacoes. Revertendo Compilacao Final...
    goto :rollback_final
)
echo.

REM ------------------------------------------------------------------------------
echo [ETAPA 9/9] Gerando manifestos SHA-256, pacote ZIP e relatorio tecnico...
REM ------------------------------------------------------------------------------
if exist "%BACKUP_DIR%" rmdir /s /q "%BACKUP_DIR%"

node "%DOCS_TOOLS_DIR%\scripts\build_release.js" --skip-cargo --write-report "%REPORT_FILE%"
if errorlevel 1 (
    echo [ERRO] Falha ao gerar pacotes ZIP, manifestos, SHA256SUMS e relatorio.
    goto :fail
)

echo.
echo ============================================================================
echo [SUCESSO] Build e publicacao concluida integralmente!
echo [SUCESSO] Aplicacao standalone: %FINAL_DIR%
echo [SUCESSO] Relatorio tecnico   : %REPORT_FILE%
echo ============================================================================
endlocal
exit /b 0

:rollback_final
if "!USED_MIRROR_PROMOTE!"=="1" (
    if exist "%BACKUP_DIR%" robocopy "%BACKUP_DIR%" "%FINAL_DIR%" /MIR /NFL /NDL /NJH /NJS /NC /NS >nul
    if exist "%BACKUP_DIR%" rmdir /s /q "%BACKUP_DIR%" >nul 2>&1
) else (
    if exist "%FINAL_DIR%" rmdir /s /q "%FINAL_DIR%"
    if exist "%BACKUP_DIR%" move /y "%BACKUP_DIR%" "%FINAL_DIR%" >nul
)

:fail
if exist "%STAGE_DIR%" rmdir /s /q "%STAGE_DIR%"
if not exist "%REPORT_DIR%" mkdir "%REPORT_DIR%"
(
echo # Relatorio Tecnico de Build ^(FALHA^) - AION WEB ENGINE v%APP_VERSION%
echo.
echo - **Status:** FALHA - Publicacao abortada e Compilacao Final anterior preservada.
echo - **Origem:** %CALLER_CWD%
) > "%REPORT_FILE%"
echo.
echo [FALHA] Build and publish interrompido com codigo de erro 1.
endlocal
exit /b 1

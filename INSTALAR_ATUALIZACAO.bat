@echo off
setlocal EnableExtensions
chcp 65001 >nul
title Lumen NC Zero - Instalar atualizacao 2.5.1
set "PKG=%~dp0"

echo ==================================================
echo   Lumen NC Zero  - Instalacao da versao 2.5.1
echo ==================================================
echo.
echo  Este instalador:
echo   1. faz uma copia de seguranca COMPLETA da pasta atual (codigo, banco e anexos);
echo   2. copia o novo codigo SEM tocar nas pastas data, uploads e node_modules.
echo  Ao iniciar, o sistema faz outro backup do banco e aplica as correcoes.
echo.

netstat -ano | findstr /R /C:":8765 .*LISTENING" >nul 2>nul
if not errorlevel 1 (
  echo  ATENCAO: o Lumen NC Zero parece estar aberto. Feche a janela do servidor ^(Ctrl+C^) e rode este instalador novamente.
  echo.
  pause
  exit /b 1
)

set "DEST="
set /p "DEST=Arraste para esta janela a pasta ATUAL do Lumen NC Zero e pressione Enter: "
set "DEST=%DEST:"=%"
if "%DEST:~-1%"=="\" set "DEST=%DEST:~0,-1%"
if not exist "%DEST%\server.js" (
  echo.
  echo  Pasta invalida: nao encontrei server.js em "%DEST%".
  pause
  exit /b 1
)
if /I "%DEST%\"=="%PKG%" (
  echo.
  echo  Escolha a pasta do Lumen NC Zero em uso, nao a pasta desta atualizacao.
  pause
  exit /b 1
)

for /f %%i in ('powershell -NoProfile -Command "Get-Date -Format yyyy-MM-dd_HH-mm"') do set "STAMP=%%i"
if "%STAMP%"=="" set "STAMP=backup"
for %%i in ("%DEST%") do set "PARENT=%%~dpi"
set "BK=%PARENT%AUDIT_MED_backup_%STAMP%"

echo.
echo  Criando copia de seguranca em:
echo    "%BK%"
robocopy "%DEST%" "%BK%" /E /XD node_modules /R:1 /W:1 /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 (
  echo  Falha ao criar a copia de seguranca. NADA foi alterado.
  pause
  exit /b 1
)

echo  Copiando a versao 2.5.1...
robocopy "%PKG%src" "%DEST%\src" /MIR /R:1 /W:1 /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 goto falha
robocopy "%PKG%public" "%DEST%\public" /MIR /R:1 /W:1 /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 goto falha
robocopy "%PKG%seed" "%DEST%\seed" /MIR /R:1 /W:1 /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 goto falha
robocopy "%PKG%tests" "%DEST%\tests" /MIR /R:1 /W:1 /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 goto falha
if exist "%PKG%scripts" robocopy "%PKG%scripts" "%DEST%\scripts" /MIR /R:1 /W:1 /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 goto falha
for %%f in (server.js package.json run.bat LEIA-ME.txt CHANGELOG.md ESPECIFICACAO_FUNCIONAL_V1.md) do (
  copy /Y "%PKG%%%f" "%DEST%\%%f" >nul
  if errorlevel 1 goto falha
)
if exist "%DEST%\LEIA-ME_ATUALIZACAO.txt" move /Y "%DEST%\LEIA-ME_ATUALIZACAO.txt" "%BK%\LEIA-ME_ATUALIZACAO_antigo.txt" >nul

echo.
echo ==================================================
echo   Atualizacao instalada com sucesso.
echo ==================================================
echo   - Inicie com run.bat (dentro da pasta do Lumen NC Zero).
echo   - Na primeira inicializacao aparecem as atualizacoes aplicadas ao banco.
echo   - Se for a primeira vez com login, crie o ADMINISTRADOR na tela de primeiro acesso.
echo   - No navegador, pressione Ctrl+F5.
echo   - Copia de seguranca completa: "%BK%"
echo.
pause
exit /b 0

:falha
echo.
echo  Ocorreu um erro ao copiar os arquivos.
echo  Para voltar ao estado anterior, apague a pasta do Lumen NC Zero e renomeie
echo  "%BK%" para o nome original (depois rode npm install se faltar node_modules).
pause
exit /b 1

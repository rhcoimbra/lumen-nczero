@echo off
cd /d "%~dp0"
title AUDIT MED
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js nao encontrado. Instale o Node.js 22.13 ou superior.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Instalando dependencias...
  call npm install
  if errorlevel 1 ( pause & exit /b 1 )
)
echo Iniciando AUDIT MED...
echo (o backup automatico do banco fica em data\backups)
call npm start
pause

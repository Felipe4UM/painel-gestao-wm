@echo off
chcp 65001 >nul
title Painel de Gestao WM
cd /d "%~dp0"
set "PY="
where py >nul 2>nul && set "PY=py"
if not defined PY where python >nul 2>nul && set "PY=python"
if not defined PY (
  echo Python nao encontrado. Instale em https://www.python.org/downloads/ e rode de novo.
  pause
  exit /b 1
)
echo Abrindo o Painel de Gestao WM em http://localhost:8765/
echo Para fechar o painel, feche esta janela.
start "" cmd /c "timeout /t 2 >nul & start http://localhost:8765/"
%PY% -m http.server 8765 --directory site
if errorlevel 1 (
  echo.
  echo Nao foi possivel abrir o painel: a porta 8765 pode estar em uso por outra janela do painel.
  pause
)

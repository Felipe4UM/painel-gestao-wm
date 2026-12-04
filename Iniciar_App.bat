@echo off
chcp 65001 >nul
title Painel de Gestao WM
cd /d "%~dp0"
set "PY="
where py >nul 2>nul && set "PY=py"
if not defined PY where python >nul 2>nul && python --version >nul 2>nul && set "PY=python"
rem Anaconda (fora do PATH)
if not defined PY if exist "%LOCALAPPDATA%\anaconda3\python.exe" set "PY="%LOCALAPPDATA%\anaconda3\python.exe""
if not defined PY if exist "%ProgramData%\anaconda3\python.exe" set "PY="%ProgramData%\anaconda3\python.exe""
if not defined PY (
  echo Python nao encontrado. Instale em https://www.python.org/downloads/ e rode de novo.
  pause
  exit /b 1
)
rem Bibliotecas da atualizacao dos dados (so instala o que faltar)
echo Conferindo as bibliotecas...
%PY% -m pip install -q --disable-pip-version-check -r pipeline\requirements.txt
rem So abre o painel com tudo conectado (internet, plugin 4um-wealth, banco da 4UM e DB_Wealth pela VPN)
:verificar
echo.
echo Conferindo as conexoes...
%PY% verificar_conexao.py
if errorlevel 1 (
  echo.
  echo ==================================================================
  echo  AVISO: o painel so abre com tudo conectado.
  echo  Corrija o que aparece como FALHOU acima ^(em geral, ligar a VPN^).
  echo  Testando de novo em 20 segundos - ou aperte uma tecla para ja.
  echo  Para desistir, feche esta janela.
  echo ==================================================================
  "%SystemRoot%\System32\timeout.exe" /t 20 >nul
  goto verificar
)
echo.
echo Tudo conectado.
echo Abrindo o Painel de Gestao WM em http://localhost:8765/
echo Os dados sao atualizados em segundo plano (aviso no canto da tela); as noticias, a cada 10 minutos.
echo Para fechar o painel, feche esta janela.
start "" cmd /c ""%SystemRoot%\System32\timeout.exe" /t 2 >nul & start http://localhost:8765/"
rem Servidor local: site/ com a versao dos arquivos no endereco (o navegador nunca usa um app.js antigo)
%PY% servidor_local.py
if errorlevel 1 (
  echo.
  echo Nao foi possivel abrir o painel: a porta 8765 pode estar em uso por outra janela do painel.
  pause
)

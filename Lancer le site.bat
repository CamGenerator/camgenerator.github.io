@echo off
rem Cam Generator : lance le site sur ce PC et l'ouvre dans le navigateur.
rem Fermer cette fenetre arrete le site.
cd /d "%~dp0"
title Cam Generator - site local
rem Site deja lance (par exemple par Claude) : on ouvre simplement le navigateur.
curl -s -o nul http://localhost:5173/
if not errorlevel 1 (
  start "" http://localhost:5173/
  exit /b
)
echo.
echo   Cam Generator : le site va s'ouvrir dans votre navigateur.
echo   Laissez cette fenetre ouverte ; fermez-la pour arreter le site.
echo.
if not exist node_modules (
  echo   Premiere fois : installation des fichiers du projet...
  call npm install
)
call npm run dev -- --port 5173 --open
pause

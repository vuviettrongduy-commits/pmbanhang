@echo off
chcp 65001 >nul
title PMBANHANG - Quan ly kho va ban hang
cd /d "C:\Users\Legion\WorkBuddy AI\2026-11-27-21-02-41\pmbanhang"

if not exist "client\dist\index.html" (
  echo Dang build giao dien...
  call npm run build
)

echo Dang khoi dong may chu...
start "PMBANHANG Server" cmd /c "node server\src\index.js"
timeout /t 3 >nul
start "" http://localhost:4000
exit

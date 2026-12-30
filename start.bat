@echo off
chcp 65001 >nul
title 映匣 ArcView
cd /d "%~dp0"

where npm >nul 2>nul
if errorlevel 1 (
    echo [錯誤] 找不到 Node.js 或 npm，請先安裝 Node.js 20 以上版本後再試。
    pause
    exit /b 1
)

if not exist "node_modules" (
    echo 首次啟動，正在安裝相依套件...
    call npm install
    if errorlevel 1 (
        echo [錯誤] 相依套件安裝失敗，請檢查網路連線或錯誤訊息。
        pause
        exit /b 1
    )
)

echo 正在啟動 映匣 ArcView（http://localhost:3000），關閉此視窗即可停止服務...
call npm run dev -- --open
if errorlevel 1 (
    echo [錯誤] 伺服器啟動失敗或非正常結束。
    pause
    exit /b 1
)

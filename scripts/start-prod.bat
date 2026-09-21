@echo off
setlocal

rem 切换到项目根目录（脚本位于 scripts 文件夹内）
cd /d "%~dp0.."

echo.
echo ============================================
echo   青戈技术小栈 - 生产模式启动 (Prod)
echo ============================================
echo.

rem 检查 Node.js
where node >nul 2>nul
if errorlevel 1 (
    echo [错误] 未检测到 Node.js，请先安装 Node.js 20 及以上版本
    pause
    exit /b 1
)

rem 检查依赖
if not exist "node_modules" (
    echo [1/3] 正在安装依赖 npm install ...
    call npm install
    if errorlevel 1 (
        echo [错误] 依赖安装失败
        pause
        exit /b 1
    )
) else (
    echo [1/3] 依赖已安装，跳过
)

echo [2/3] 构建生产版本 npm run build ...
call npm run build
if errorlevel 1 (
    echo [错误] 构建失败
    pause
    exit /b 1
)

echo [3/3] 启动生产服务器：http://localhost:3789
echo 按 Ctrl+C 停止服务
echo.
call npm start

endlocal

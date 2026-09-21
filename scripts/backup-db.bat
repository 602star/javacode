@echo off
setlocal
rem 切换到项目根目录（脚本位于 scripts 文件夹内）
cd /d "%~dp0.."

echo.
echo ============================================
echo  青戈技术小栈 - 数据库备份
echo ============================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 未检测到 Node.js，请先安装 Node.js 18 或更高版本。
  echo        下载地址：https://nodejs.org/
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [提示] 未检测到依赖，正在执行 npm install ...
  call npm install
  if errorlevel 1 (
    echo [错误] 依赖安装失败。
    pause
    exit /b 1
  )
)

node scripts/backup-db.mjs
if errorlevel 1 (
  echo.
  echo [错误] 备份失败，请检查上面的输出。
  pause
  exit /b 1
)

echo.
echo 备份文件位于 data\backups\ 目录。
pause

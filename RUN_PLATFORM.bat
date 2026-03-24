@echo off
echo ========================================
echo Bangladesh Facebook Post Collection Platform
echo ========================================
echo.

echo Step 1: Setting up PostgreSQL database...
echo Note: Make sure PostgreSQL is installed and running
echo.

echo Step 2: Creating database and tables...
echo Run this command in psql or PGAdmin:
echo \i setup_database_simple.sql
echo.

echo Step 3: Starting Simple Backend API...
cd simple-backend
echo Installing dependencies...
call npm install
echo Starting server on http://localhost:3001
start cmd /k "npm start"
cd ..
echo.

echo Step 4: Starting Web Frontend...
cd secure-stack\web-next
echo Copying environment file...
copy .env.local.simple .env.local
echo Installing dependencies...
call npm install
echo Starting Next.js on http://localhost:3000
start cmd /k "npm run dev"
cd ..\..
echo.

echo ========================================
echo Platform is starting!
echo ========================================
echo Web Interface: http://localhost:3000
echo API Backend:   http://localhost:3001
echo.
echo Available endpoints:
echo   - http://localhost:3000 (Main website)
echo   - http://localhost:3000/submit (Submit reports)
echo   - http://localhost:3001/health (API health check)
echo   - http://localhost:3001/api/reports (Get reports)
echo   - http://localhost:3001/api/bulletins (Get bulletins)
echo.
echo Press any key to exit...
pause >nul
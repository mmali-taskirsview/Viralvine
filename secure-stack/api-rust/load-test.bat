@echo off
REM ViralVine Load Testing Script for Windows
REM 
REM Usage: load-test.bat [scenario] [environment]
REM Examples:
REM   load-test.bat basic localhost
REM   load-test.bat normal staging
REM   load-test.bat stress production

setlocal enabledelayedexpansion

set SCENARIO=%1
set ENVIRONMENT=%2

if "%SCENARIO%"=="" set SCENARIO=normal
if "%ENVIRONMENT%"=="" set ENVIRONMENT=localhost

REM Resolve API URL
if "%ENVIRONMENT%"=="localhost" (
  set API_URL=http://localhost:8080
  set WEB_URL=http://localhost:3000
) else if "%ENVIRONMENT%"=="staging" (
  set API_URL=https://api-staging.viralvine.app
  set WEB_URL=https://staging.viralvine.app
) else if "%ENVIRONMENT%"=="production" (
  set API_URL=https://api.viralvine.app
  set WEB_URL=https://viralvine.app
) else (
  echo Unknown environment: %ENVIRONMENT%
  echo Use: localhost, staging, or production
  exit /b 1
)

echo.
echo ╔════════════════════════════════════╗
echo ║  ViralVine Load Testing            ║
echo ╚════════════════════════════════════╝
echo.
echo Scenario:     %SCENARIO%
echo Environment:  %ENVIRONMENT%
echo API URL:      %API_URL%
echo Web URL:      %WEB_URL%
echo.

REM Check if k6 is installed
where k6 >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
  echo Error: k6 is not installed
  echo Install k6: https://k6.io/docs/getting-started/installation/
  exit /b 1
)

echo Checking k6 version:
k6 version
echo.

REM Run test scenario
if "%SCENARIO%"=="basic" (
  echo Running basic load test (10-25 concurrent users)...
  k6 run ^
    --vus 10 ^
    --duration 60s ^
    --out json=results-basic.json ^
    -e API_URL=%API_URL% ^
    -e WEB_URL=%WEB_URL% ^
    load-test.js
) else if "%SCENARIO%"=="normal" (
  echo Running normal load test (50-100 concurrent users)...
  k6 run ^
    --stage 30s:10 ^
    --stage 2m:50 ^
    --stage 1m:100 ^
    --stage 2m:100 ^
    --stage 1m:50 ^
    --stage 30s:0 ^
    --out json=results-normal.json ^
    -e API_URL=%API_URL% ^
    -e WEB_URL=%WEB_URL% ^
    load-test.js
) else if "%SCENARIO%"=="stress" (
  echo Running stress test (100-500 concurrent users)...
  k6 run ^
    --stage 30s:10 ^
    --stage 1m:100 ^
    --stage 2m:200 ^
    --stage 3m:500 ^
    --stage 2m:200 ^
    --stage 1m:0 ^
    --out json=results-stress.json ^
    -e API_URL=%API_URL% ^
    -e WEB_URL=%WEB_URL% ^
    load-test.js
) else if "%SCENARIO%"=="spike" (
  echo Running spike test (100-^>1000 users instantly)...
  k6 run ^
    --stage 30s:100 ^
    --stage 30s:1000 ^
    --stage 2m:1000 ^
    --stage 30s:100 ^
    --stage 30s:0 ^
    --out json=results-spike.json ^
    -e API_URL=%API_URL% ^
    -e WEB_URL=%WEB_URL% ^
    load-test.js
) else if "%SCENARIO%"=="soak" (
  echo Running soak test (50 users, 1 hour)...
  echo This will take about 1 hour...
  k6 run ^
    --vus 50 ^
    --duration 3600s ^
    --out json=results-soak.json ^
    -e API_URL=%API_URL% ^
    -e WEB_URL=%WEB_URL% ^
    load-test.js
) else (
  echo Unknown scenario: %SCENARIO%
  echo.
  echo Available scenarios:
  echo   basic    - Light test ^(10-25 users, 5 min^)
  echo   normal   - Standard test ^(100 peak users, 6.5 min^)
  echo   stress   - Stress test ^(500 peak users, 8.5 min^)
  echo   spike    - Sudden spike ^(100-^>1000 users, 4.5 min^)
  echo   soak     - Long soak ^(50 users, 1 hour^)
  exit /b 1
)

if %ERRORLEVEL% EQU 0 (
  echo.
  echo Success! Load test completed.
  echo Results saved to: results-*.json
) else (
  echo.
  echo Error! Load test failed.
  exit /b 1
)

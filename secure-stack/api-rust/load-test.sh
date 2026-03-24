#!/bin/bash
set -e

# ViralVine Load Testing Script
# Run comprehensive performance benchmarks
# 
# Usage: ./load-test.sh [scenario] [environment]
# Examples:
#   ./load-test.sh basic localhost      # Light test on localhost
#   ./load-test.sh normal staging       # Normal load on staging
#   ./load-test.sh stress production    # Stress test on production

SCENARIO=${1:-normal}
ENVIRONMENT=${2:-localhost}

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Resolve API URL based on environment
case $ENVIRONMENT in
  localhost)
    API_URL="http://localhost:8080"
    WEB_URL="http://localhost:3000"
    ;;
  staging)
    API_URL="https://api-staging.viralvine.app"
    WEB_URL="https://staging.viralvine.app"
    ;;
  production)
    API_URL="https://api.viralvine.app"
    WEB_URL="https://viralvine.app"
    ;;
  *)
    echo -e "${RED}Unknown environment: $ENVIRONMENT${NC}"
    echo "Use: localhost, staging, or production"
    exit 1
    ;;
esac

echo -e "${BLUE}╔════════════════════════════════════╗${NC}"
echo -e "${BLUE}║  ViralVine Load Testing${NC}${BLUE}         ║${NC}"
echo -e "${BLUE}╚════════════════════════════════════╝${NC}"
echo ""
echo -e "${YELLOW}Scenario:${NC}     $SCENARIO"
echo -e "${YELLOW}Environment:${NC}   $ENVIRONMENT"
echo -e "${YELLOW}API URL:${NC}       $API_URL"
echo -e "${YELLOW}Web URL:${NC}       $WEB_URL"
echo ""

# Check if k6 is installed
if ! command -v k6 &> /dev/null; then
  echo -e "${RED}❌ k6 is not installed${NC}"
  echo "Install k6: https://k6.io/docs/getting-started/installation/"
  exit 1
fi

echo -e "${YELLOW}ℹ️ k6 version:${NC}"
k6 version
echo ""

# Load test scenarios
case $SCENARIO in
  basic)
    echo -e "${GREEN}Running basic load test (10-25 concurrent users)...${NC}"
    k6 run \
      --vus 10 \
      --duration 60s \
      --out json=results-basic.json \
      -e API_URL="$API_URL" \
      -e WEB_URL="$WEB_URL" \
      load-test.js
    ;;

  normal)
    echo -e "${GREEN}Running normal load test (50-100 concurrent users)...${NC}"
    k6 run \
      --stage 30s:10 \
      --stage 2m:50 \
      --stage 1m:100 \
      --stage 2m:100 \
      --stage 1m:50 \
      --stage 30s:0 \
      --out json=results-normal.json \
      -e API_URL="$API_URL" \
      -e WEB_URL="$WEB_URL" \
      load-test.js
    ;;

  stress)
    echo -e "${RED}Running stress test (100-500 concurrent users)...${NC}"
    k6 run \
      --stage 30s:10 \
      --stage 1m:100 \
      --stage 2m:200 \
      --stage 3m:500 \
      --stage 2m:200 \
      --stage 1m:0 \
      --out json=results-stress.json \
      -e API_URL="$API_URL" \
      -e WEB_URL="$WEB_URL" \
      load-test.js
    ;;

  spike)
    echo -e "${RED}Running spike test (100->1000 users instantly)...${NC}"
    k6 run \
      --stage 30s:100 \
      --stage 30s:1000 \
      --stage 2m:1000 \
      --stage 30s:100 \
      --stage 30s:0 \
      --out json=results-spike.json \
      -e API_URL="$API_URL" \
      -e WEB_URL="$WEB_URL" \
      load-test.js
    ;;

  soak)
    echo -e "${YELLOW}Running soak test (50 users, 1 hour)...${NC}"
    echo -e "${YELLOW}This will take about 1 hour...${NC}"
    k6 run \
      --vus 50 \
      --duration 3600s \
      --out json=results-soak.json \
      -e API_URL="$API_URL" \
      -e WEB_URL="$WEB_URL" \
      load-test.js
    ;;

  spike-immediate)
    echo -e "${RED}Running immediate spike test (0->1000 users instantly)...${NC}"
    k6 run \
      --stage 5s:1000 \
      --stage 1m:1000 \
      --stage 10s:0 \
      --out json=results-spike-immediate.json \
      -e API_URL="$API_URL" \
      -e WEB_URL="$WEB_URL" \
      load-test.js
    ;;

  *)
    echo -e "${RED}Unknown scenario: $SCENARIO${NC}"
    echo ""
    echo "Available scenarios:"
    echo "  ${GREEN}basic${NC}             - Light test (10-25 users, 5 min)"
    echo "  ${GREEN}normal${NC}            - Standard test (100 peak users, 6.5 min)"
    echo "  ${GREEN}stress${NC}            - Stress test (500 peak users, 8.5 min)"
    echo "  ${GREEN}spike${NC}             - Sudden spike (100->1000 users, 4.5 min)"
    echo "  ${YELLOW}soak${NC}             - Long soak (50 users, 1 hour)"
    echo "  ${RED}spike-immediate${NC}  - Instant spike (0->1000 users, 1.5 min)"
    exit 1
    ;;
esac

# Check if test passed
if [ $? -eq 0 ]; then
  echo ""
  echo -e "${GREEN}✅ Load test completed successfully${NC}"
  echo ""
  echo "Results saved to: results-*.json"
  echo "To view detailed results, run:"
  echo "  k6 stats results-*.json"
else
  echo ""
  echo -e "${RED}❌ Load test failed${NC}"
  exit 1
fi

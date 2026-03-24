#!/bin/sh
# Entrypoint script for ViralVine Operator Controller

set -e

# Log startup
echo "Starting ViralVine Operator Controller..."
echo "Environment:"
echo "  FEDERATION_MODE: ${FEDERATION_MODE:-active-passive}"
echo "  SYNC_INTERVAL: ${SYNC_INTERVAL:-30s}"
echo "  LOG_LEVEL: ${LOG_LEVEL:-info}"

# Execute main command
exec "$@"

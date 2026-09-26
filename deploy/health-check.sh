#!/usr/bin/env bash
set -euo pipefail

api_url="${CORRIDOR_API_URL:-http://127.0.0.1:5000}"
response="$(curl --fail --silent --show-error --max-time 5 "${api_url%/}/api/health")"

case "$response" in
  *'"status":"AVAILABLE"'*)
    printf 'Lime Wheels API available: %s\n' "$response"
    ;;
  *)
    printf 'Unexpected Lime Wheels API response: %s\n' "$response" >&2
    exit 1
    ;;
esac

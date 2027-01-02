#!/bin/bash
set -e
cd "$(dirname "$0")"
export PROFILE_DIR="${DSH_HOME:-$HOME/.dsh}/profiles/web"
export STATE_DIR="$HOME/.lingshu-sync/web/agent"
export SYNC_ROOT="$HOME/.dsh/.dsh-memory/data/mdcg"
node set-all-server-sync.mjs

#!/bin/bash
set -e
cd "$(dirname "$0")"
export PROFILE_DIR="${DSH_HOME:-$HOME/.dsh}/profiles/web"
export STATE_DIR="$HOME/.lingshu-sync/web/agent"
export SYNC_ROOT="$HOME/.dsh/.dsh-memory/data/mdcg"
export MEMORY_ROOT=$SYNC_ROOT
export DEVICE_NAME=''
export PLUGIN_CATEGORIES='{"dsh-subagent-mmx":"no-sync","@xmanrui/dsh-im":"no-sync"}'
node tmp-plugin-categories.mjs

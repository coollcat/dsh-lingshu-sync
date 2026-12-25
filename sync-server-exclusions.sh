#!/bin/bash
set -e
cd /home/ubuntu/dsh-work/dshsync
export PROFILE_DIR=/home/ubuntu/.dsh/profiles/web
export STATE_DIR=/home/ubuntu/.lingshu-sync/web/agent
export SYNC_ROOT=/home/ubuntu/.dsh/.dsh-memory/data/mdcg
export MEMORY_ROOT=$SYNC_ROOT
export DEVICE_NAME=''
export PLUGIN_CATEGORIES='{"dsh-subagent-mmx":"no-sync","@xmanrui/dsh-im":"no-sync"}'
node tmp-plugin-categories.mjs

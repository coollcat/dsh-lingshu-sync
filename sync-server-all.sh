#!/bin/bash
set -e
cd /home/ubuntu/dsh-work/dshsync
export PROFILE_DIR=/home/ubuntu/.dsh/profiles/web
export STATE_DIR=/home/ubuntu/.lingshu-sync/web/agent
export SYNC_ROOT=/home/ubuntu/.dsh/.dsh-memory/data/mdcg
node set-all-server-sync.mjs

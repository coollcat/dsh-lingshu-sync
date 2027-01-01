#!/bin/bash
set -e
cd /home/ubuntu/dsh-work/dshsync
export PROFILE_DIR=/home/ubuntu/.dsh/profiles/web
export STATE_DIR=/home/ubuntu/.lingshu-sync/web/agent
export SYNC_ROOT=/home/ubuntu/.dsh/.dsh-memory/data/mdcg
export MEMORY_ROOT=$SYNC_ROOT
export DEVICE_NAME=''
export PLUGIN_CATEGORIES='{"@furongjun1999/dsh-memory":"sync","dsh-better-sidebar":"sync","dsh-fairy-skin":"no-sync","dsh-free-search":"no-sync","dsh-armory":"no-sync","dsh-phone-panel":"no-sync","dsh-subagent-mmx":"no-sync","@xmanrui/dsh-im":"no-sync","@local/dsh-lazy-browser":"no-sync","lingshu-mute":"sync","@local/dsh-output-spec":"sync","dsh-lingshu-sync":"no-sync"}'
node tmp-plugin-categories.mjs

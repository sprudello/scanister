#!/bin/sh
set -eu

if [ "$(id -u)" = "0" ]; then
  mkdir -p "${DATA_DIR:-/data}"
  chown scanister:scanister "${DATA_DIR:-/data}"
  exec su-exec scanister:scanister "$@"
fi

exec "$@"

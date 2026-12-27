#!/usr/bin/env bash
# Starts a COLBYTE node on a rented Linux machine with an NVIDIA card. It needs only bash, curl, tar and sha256sum.
#   COLBYTE_NODE_TOKEN=... bash start-node.sh
# It gets a pinned Node.js and the node app, checks both against the sums below, and starts the app again if it ever ends.
set -euo pipefail
: "${COLBYTE_NODE_TOKEN:?COLBYTE_NODE_TOKEN is missing}"
SITE="${COLBYTE_SITE:-https://colbyte.xyz}"
export COLBYTE_DATA="${COLBYTE_DATA:-/workspace/colbyte}"
NODE_V="v24.24.0"
NODE_SUM="e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17"
APP_SUM="82a5715bd9e7873ec9fb2e47ad2569bff68383759235137b743d566af527a369"
mkdir -p "$COLBYTE_DATA"; cd "$COLBYTE_DATA"
command -v curl >/dev/null && command -v xz >/dev/null && [ -f /usr/lib/x86_64-linux-gnu/libgomp.so.1 ] || { apt-get update -qq && apt-get install -y -qq curl ca-certificates xz-utils libgomp1; }
if [ ! -x "node-$NODE_V-linux-x64/bin/node" ]; then
  curl -fsSL -o node.tar.xz "https://nodejs.org/dist/$NODE_V/node-$NODE_V-linux-x64.tar.xz"
  echo "$NODE_SUM  node.tar.xz" | sha256sum -c -
  tar xJf node.tar.xz; rm node.tar.xz
fi
curl -fsSL -o app.new "$SITE/node/colbyte-node.mjs"
echo "$APP_SUM  app.new" | sha256sum -c -
mv app.new colbyte-node.mjs
while true; do
  "node-$NODE_V-linux-x64/bin/node" colbyte-node.mjs || true
  sleep 10
done

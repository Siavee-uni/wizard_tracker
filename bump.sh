#!/bin/sh
# Cache-Busting: setzt alle ?v=… in index.html und imposter/index.html auf den aktuellen Unix-Timestamp.
# Nach jeder Änderung an css/, js/ oder imposter/ einmal ausführen.
cd "$(dirname "$0")" || exit 1
v=$(date +%s)
sed -i '' -E "s/\?v=[0-9]+/?v=$v/g" index.html imposter/index.html
echo "Cache-Version -> $v"

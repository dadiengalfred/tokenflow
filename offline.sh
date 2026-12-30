set -eu
node live.ts watch > evidence/offline.log
id=$(awk '/GATEWAY OFFLINE/{print $3}' evidence/offline.log)
test -n "$id"
node watch.ts "$id" > evidence/watcher.log 2>&1 &
pid=$!
until grep -q 'WATCH READY' evidence/watcher.log; do kill -0 "$pid"; sleep 1; done
node live.ts watch "$id" > evidence/funder.log
wait "$pid"

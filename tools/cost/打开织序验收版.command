#!/bin/zsh
# Reopen only the prepared, isolated Mac acceptance workspace.
set -eu
umask 077
cd "${0:A:h}/../.."
export WEAVEOPS_COST_HOME="$HOME/Library/Application Support/WeaveOps Cost"
trial="$WEAVEOPS_COST_HOME/next"
runtime="$PWD/../Weaveops-Next-Local"
base="http://127.0.0.1:3217"
cost_trial_ready() {
  /usr/bin/curl --noproxy '*' -fsS --max-time 1 "$base/__next_ready" 2>/dev/null | /usr/bin/grep -qx 'weaveops-next-cost'
}
open_cost_trial() {
  if [[ "$1" != "--no-open" ]]; then /usr/bin/open "$base/costing"; fi
}
if cost_trial_ready; then
  open_cost_trial "${1:-}"
  exit 0
fi
if [[ ! -f "$trial/data/PG_VERSION" || ! -s "$trial/access.txt" || ! -x "$runtime/pg/bin/pg_ctl" || ! -x "$runtime/node" || ! -s dist/client/costing.html ]]; then
  echo "未找到本机验收库、运行环境或织序页面构建，请检查本机验收目录。"
  exit 1
fi
if ! "$runtime/pg/bin/pg_ctl" -D "$trial/data" status >/dev/null; then
  "$runtime/pg/bin/pg_ctl" -D "$trial/data" -o "-k '$trial/socket' -c listen_addresses='' -p 5432" -l "$trial/pg.log" -w start
fi
(
  for attempt in {1..30}; do
    sleep 0.5
    if cost_trial_ready; then
      open_cost_trial "${1:-}"
      exit 0
    fi
  done
) &
export PGPORT=5432
exec "$runtime/node" --import tsx scripts/next-local/server.cjs --cost-trial

#!/bin/zsh
# Starts only the standalone loopback process. No background registration or install.
set -eu
cd "${0:A:h}/../.."
url="http://127.0.0.1:4321/"
cost_is_running() {
  /usr/bin/curl --noproxy '*' -fsS --max-time 1 "$url" 2>/dev/null | /usr/bin/grep -q '<title>成本核算 · 织序</title>'
}
if cost_is_running; then
  /usr/bin/open "$url"
  exit 0
fi
runtime="$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node"
if [[ ! -x "$runtime" ]]; then
  runtime="$(command -v node || true)"
fi
if [[ ! -x "$runtime" || ! -d node_modules/tsx ]]; then
  echo "缺少 Node 或工作目录依赖，无法启动成本核算。"
  exit 1
fi
(
  for attempt in {1..30}; do
    sleep 0.5
    if cost_is_running; then
      /usr/bin/open "$url"
      exit 0
    fi
  done
) &
exec "$runtime" --import tsx tools/cost/start.ts

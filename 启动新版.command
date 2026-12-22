#!/bin/zsh
set -eu
umask 077
SRC=${0:A:h}
ROOT="$SRC/../Weaveops-Next-Local"
cd "$ROOT"
export PATH="$ROOT:/usr/bin:/bin:/usr/sbin:/sbin"
export TZ=Asia/Shanghai
unset NODE_OPTIONS NODE_PATH DATABASE_URL PGHOST PGPORT PGPASSWORD PGSERVICE
PG="$ROOT/pg/bin"
URL=http://127.0.0.1:3196
ready() { [[ "$(curl --noproxy '*' -fsS --max-time 2 "$URL/__next_ready" 2>/dev/null || true)" == weaveops-next-local ]]; }
show() {
  echo "Weaveops 本地试用版    $URL/workbench"
  echo "用户名 demo    本机密码 $(cat "$ROOT/access.txt")"
  echo "仅使用模拟数据，修改会保存在本机。"
  if [[ "${DEMO_NO_OPEN:-}" != 1 ]]; then /usr/bin/open "$URL/workbench"; fi
}
if ready; then show;echo "当前服务已启动。双击「停止新版.command」可停止服务。"; exit 0;fi
if /usr/sbin/lsof -nP -iTCP:3196 -sTCP:LISTEN >/dev/null 2>&1; then
 echo "本机 3196 端口已占用，未启动试用版。"; exit 1
fi
mkdir -p "$ROOT/socket" "$ROOT/attachments"
chmod 700 "$ROOT/socket"
if [[ ! -f "$ROOT/data/PG_VERSION" ]];then
 "$PG/initdb" -D "$ROOT/data" -A trust -U postgres --no-locale --encoding=UTF8 >> "$ROOT/database.log"
fi
if ! "$PG/pg_ctl" -D "$ROOT/data" status >/dev/null 2>&1;then
 "$PG/pg_ctl" -D "$ROOT/data" -o "-k '$ROOT/socket' -h ''" -l "$ROOT/database.log" -w start
fi
child=''
finish_demo() {
 trap - EXIT INT TERM HUP
 if [[ -n "$child" ]];then kill -TERM "$child" 2>/dev/null || true;wait "$child" 2>/dev/null || true;fi
 "$PG/pg_ctl" -D "$ROOT/data" -m fast -w stop || true
}
trap finish_demo EXIT
trap 'exit 0' INT TERM HUP
cd "$SRC"
"$ROOT/node" --import tsx "$SRC/scripts/next-local/server.cjs" >> "$ROOT/server.log" 2>&1 &
child=$!
for i in {1..120}; do
 if ready;then
  echo "请保留这个窗口，按 Control+C 可停止试用版。"
  show
  wait "$child"
  exit 0
 fi
 if ! kill -0 "$child" 2>/dev/null;then break;fi
 sleep 0.5
done
echo "试用版未启动，请检查 $ROOT/server.log"
tail -12 "$ROOT/server.log"
exit 1

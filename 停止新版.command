#!/bin/zsh
set -eu
src=${0:A:h}
url=http://127.0.0.1:3196/__next_ready
if [[ "$(curl --noproxy '*' -fsS --max-time 2 "$url" 2>/dev/null || true)" != weaveops-next-local ]];then
 echo "本机新版没有在运行。"; exit 0
fi
pid=$(/usr/sbin/lsof -nP -t -iTCP:3196 -sTCP:LISTEN)
if [[ "$pid" != <-> || "$(ps -p "$pid" -o command=)" != *"--import tsx $src/scripts/next-local/server.cjs" ]];then
 echo "进程不属于本机新版，未停止。";exit 1
fi
kill -TERM "$pid"
for i in {1..60};do
 if ! "$src/../Weaveops-Next-Local/pg/bin/pg_ctl" -D "$src/../Weaveops-Next-Local/data" status >/dev/null 2>&1;then
  echo "本机新版已停止，记录保留。";exit 0
 fi
 sleep 0.25
done
echo "正在等待服务停止，请稍后查看启动窗口。"

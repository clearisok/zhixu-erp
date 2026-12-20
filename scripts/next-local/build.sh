#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
export PATH="$(cd ../Weaveops-Next-Local && pwd):$PATH"
export NEXT_PUBLIC_ZHIXU_ORDER_READ=snapshot NEXT_PUBLIC_ZHIXU_MASTER_SETTINGS_AUTHORITY=server NEXT_PUBLIC_ZHIXU_QUOTE_AUTHORITY=server NEXT_PUBLIC_ZHIXU_QUOTE_WRITER_MODE=writable ZHIXU_BUILD_ID=weaveops-next-v1 WEAVEOPS_NEXT=1
./node_modules/.bin/vinext build

#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
test -z "$(git status --porcelain)" || { echo 'A clean release checkout is required.' >&2; exit 1; }
export WEAVEOPS_NEXT=1 ZHIXU_BUILD_ID=weaveops-next-junto-v5 ZHIXU_BUILD_ENV=production
export ZHIXU_GIT_COMMIT="$(git rev-parse --short=8 HEAD)"
export NEXT_PUBLIC_ZHIXU_ORDER_READ=snapshot NEXT_PUBLIC_ZHIXU_MASTER_SETTINGS_AUTHORITY=server
export NEXT_PUBLIC_ZHIXU_QUOTE_AUTHORITY=server NEXT_PUBLIC_ZHIXU_QUOTE_WRITER_MODE=writable
export NEXT_PUBLIC_ZHIXU_IDENTITY_MODE=session NEXT_PUBLIC_SITE_ENV=staging
export NEXT_PUBLIC_SITE_URL=https://next.weaveops.top
./node_modules/.bin/vinext build
npm run server:build
node --input-type=module -e 'import {assertJuntoBuild} from "./dist/server/server/local-edition/junto.js"; import {readFileSync} from "node:fs";assertJuntoBuild(JSON.parse(readFileSync("dist/client/build-info.json")),process.argv[1])' "$(git rev-parse HEAD)"

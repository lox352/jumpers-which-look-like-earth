#!/bin/sh
# share/bake/upload.sh <packed dir>
#
# Puts every shape pack.py packed in the link maker's R2 bucket, under the
# version encode.mjs gave them (data/common.json): earth/<version>/<shape>/
# <map>.card and <map>.rest, for each of its maps. A new version is a new folder, so the
# Worker drawing from the last one is never drawing from half of the next:
# upload, then deploy. Needs CLOUDFLARE_ACCOUNT_ID, and CLOUDFLARE_API_TOKEN
# with R2 write.
set -e
packed=${1:?share/bake/upload.sh <packed dir>}
here=$(cd "$(dirname "$0")" && pwd)
version=$(node -p "require('$here/../data/common.json').version")
bucket=jumpers-share-earth
cd "$packed"
count=$(find . -mindepth 2 \( -name '*.card' -o -name '*.rest' \) | wc -l)
echo "putting $count files in $bucket/earth/$version/"
find . -mindepth 2 \( -name '*.card' -o -name '*.rest' \) | sed 's|^\./||' | xargs -P 8 -I{} curl -sSf --retry 4 --retry-all-errors -o /dev/null -X PUT \
  -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" -H "Content-Type: application/octet-stream" --data-binary @{} \
  "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/r2/buckets/$bucket/objects/earth/$version/{}"
echo "done"

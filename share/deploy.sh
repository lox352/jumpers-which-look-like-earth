#!/bin/sh
# share/deploy.sh
#
# Deploys the link maker (npx wrangler deploy), then sets its routes in front
# of the site to fail open: were the Worker ever past the free plan's requests
# for a day, a design's address would go on to the site as if the Worker were
# not there - the page, without the design's preview - and not to
# Cloudflare's error page. wrangler.toml cannot say so, and each deploy sets
# the routes afresh, failing closed. Needs CLOUDFLARE_ACCOUNT_ID, and
# CLOUDFLARE_API_TOKEN with Workers Routes edit on the zone.
set -e
cd "$(dirname "$0")"
npx wrangler deploy
api=https://api.cloudflare.com/client/v4
auth="Authorization: Bearer ${CLOUDFLARE_API_TOKEN:?share/deploy.sh needs CLOUDFLARE_API_TOKEN}"
# The Worker (the first name, before any [section]'s) and its routes' zone, as wrangler.toml names them.
script=$(grep -m1 '^name = ' wrangler.toml | sed 's/^name = "\(.*\)"$/\1/')
zone_name=$(sed -n 's/.*zone_name = "\([^"]*\)".*/\1/p' wrangler.toml | head -1)
json='const r = JSON.parse(require("fs").readFileSync(0, "utf8")); if (!r.success) throw new Error(JSON.stringify(r.errors));'
zone=$(curl -sSf -H "$auth" "$api/zones?name=$zone_name" | node -e "$json console.log(r.result[0].id)")
routes=$(curl -sSf -H "$auth" "$api/zones/$zone/workers/routes" |
  node -e "$json for (const route of r.result) if (route.script === process.argv[1]) console.log(route.id, route.pattern)" "$script")
[ -n "$routes" ] || { echo "share/deploy.sh: no routes of $script in $zone_name to set" >&2; exit 1; }
echo "$routes" | while read -r id pattern; do
  curl -sSf -o /dev/null -X PUT -H "$auth" -H "Content-Type: application/json" \
    --data "{\"pattern\":\"$pattern\",\"script\":\"$script\",\"request_limit_fail_open\":true}" "$api/zones/$zone/workers/routes/$id"
  echo "$pattern: fails open"
done

#!/bin/bash
# shoot-all.sh: every construction settled, in every projection, from four sides, as JPEGs for the comparison page.
set -e
cd "$(dirname "$0")/../.."
OUT=experiments/settle/page/img; mkdir -p $OUT; TMP=/tmp/claude-0/s/446854119624/scratchpad/shots/all; mkdir -p $TMP
WHICH=${WHICH:-round,fitted,raglan}
WHICH=$WHICH STATES=settled npx vitest run --config experiments/settle/vitest.config.ts scenes > /dev/null
for c in ${WHICH//,/ }; do
  for p in ${PROJ:-knitted radial hybrid}; do
    DPR=1.5 node experiments/settle/shoot.mjs $TMP/$c-$p experiments/settle/out/scene-settled-$c-$p.bin experiments/settle/out/body-m 0:6,35:8,90:4,180:6
    for y in 0 35 90 180; do python3 -c "from PIL import Image; Image.open('$TMP/$c-$p-$y.png').convert('RGB').save('$OUT/$c-$p-$y.jpg', quality=80, optimize=True)"; done
  done
done
ls $OUT | wc -l; du -sh $OUT

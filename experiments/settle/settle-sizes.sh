#!/bin/bash
# settle-sizes.sh: a body for every size, and every construction settled on it (size M's are made by hand: see README).
set -e
cd "$(dirname "$0")/../.."
PY=${PY:-/tmp/claude-0/s/446854119624/scratchpad/anny-env/bin/python}
OUT=experiments/settle/out
# The size's chest to fit, from src/design/grade.ts.
declare -A CHEST=([xs]=76 [s]=86 [m]=96 [l]=106 [xl]=116 [2xl]=126 [3xl]=136 [4xl]=146)
for size in ${SIZES:-xs s l xl 2xl 3xl 4xl}; do
  [ -f $OUT/body-$size/sdf.f32 ] || $PY experiments/settle/body.py $OUT/body-$size ${CHEST[$size]} 175.5 0 9
  SIZE=$size WHICH=${WHICH:-round,fitted,raglan} SECONDS=6 npx vitest run --config experiments/settle/vitest.config.ts settle.run
done

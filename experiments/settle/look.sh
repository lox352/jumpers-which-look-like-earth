#!/bin/bash
# look.sh <construction> <state> <name>: front and side, knitted projection, start and given state side by side.
S=/tmp/claude-0/s/446854119624/scratchpad/shots; mkdir -p $S
c=$1; st=$2; name=$3
WHICH=$c STATES=start,$st npx vitest run --config experiments/settle/vitest.config.ts scenes > /dev/null 2>&1
for s in start $st; do node experiments/settle/shoot.mjs $S/$s-$c experiments/settle/out/scene-$s-$c-knitted.bin experiments/settle/out/body-m 0:8,90:5,180:8 >/dev/null; done
python3 -c "
from PIL import Image
fs=['$S/start-$c-0.png','$S/start-$c-90.png','$S/$st-$c-0.png','$S/$st-$c-90.png','$S/$st-$c-180.png']
ims=[Image.open(f) for f in fs]; w=sum(i.width for i in ims); out=Image.new('RGB',(w,ims[0].height)); x=0
for i in ims: out.paste(i,(x,0)); x+=i.width
out.resize((w//2,ims[0].height//2)).save('$S/$name.png')"

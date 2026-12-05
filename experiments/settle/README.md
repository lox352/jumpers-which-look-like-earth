# Experiment: settle the jumper on a body, then project

A question for the site: should the Earth be laid on the jumper as it is
knitted (the site's projection, `src/earth/fabric.ts`), or on the jumper as
it hangs on a body? This folder settles each construction on a body with
physics and colours it several ways, for a side-by-side look. The answer was
the conformal map measured as worn: `hang.run.ts` turns every settled
jumper into `src/earth/hangs.json`, which the site uses. Nothing else here is
shipped.

## The body

`body.py` makes a body with Anny (NAVER Labs' parametric body model; code
Apache 2.0, shapes from MakeHuman under CC0), as Sweat Shop's
`scripts/bodies/anny_body.py` does: fitted to the size's chest (96cm for M)
and a stature of 175.5cm, the arms let down to hang 9 degrees from upright
or as much further out as they must be to clear her sides by the 5cm M's do
(14 to 16 degrees from L up), the elbows eased to a relaxed 12 degree bend, the head left off, and filled
in as a 5cm ball rolled over it would leave it. It writes three signed
distance fields on a 5mm grid - the whole body, the trunk alone and the arms
alone, split by which bones move each part of the skin - and the whole mesh
to draw her by.

Anny is only so big round the chest: about 110cm at this stature, and no
smaller than about 84cm. XL to 4XL (116 to 146cm) and XS (76cm) are the
nearest she can be, made wider and deeper to the chest from the armpits down,
less of it towards the neck and none at the neck, as Sweat Shop's bodies are -
but not her arms, which are carried out with her shoulders whole: a bigger
chest has no bigger wrists, and a cuff would not pass a forearm made a third
bigger (4XL's sleeves caught at the elbow).
Fitted to the 110cm chest she could reach, the big sizes' jumpers had hung
loose on a body too small for them, her arms pressed to her sides, and come
out boxy and creased.

    python3 -m venv env && env/bin/pip install torch --index-url https://download.pytorch.org/whl/cpu
    env/bin/pip install numpy scipy anny
    env/bin/python experiments/settle/body.py experiments/settle/out/body-m 96 175.5 0 9

## Settling

`dress.ts`: the blocked pose (Sweat Shop's), scaled to centimetres, each
round moved to sit round the part of the body it is for - a sleeve's rounds
down the arm by their knitted length - and anything still inside the body
carried straight out from the middle of its trunk or arm.
Then position-based dynamics: Sweat Shop's ropes (a link may stretch 5%),
real gravity, each stitch tethered up its column to the neck by the yarn
between them, the yoke kept out of the whole body, the jumper's body out of
the trunk and each sleeve out of its arm (so the underarm seam can sit where
they meet), and friction where it touches. Nothing is pinned: it hangs on
the shoulders. Knitting bunches only so far - a rope pushed shorter than 0.7
of a stitch along a round, or 0.85 of a round down a column, pushes back -
and each round and each column is bent back a little towards its curve as
knitted, every substep. Six simulated seconds, 40 substeps of 8 passes a frame, about
fifteen minutes a construction.

It took 10 substeps until the plain neck showed they were not enough: the
ropes were left well past their 5%, a medium's plain neck 62cm round and
its ribbed one 55. Stepping finer brought them to 49 and 42.5, but the hem
drew in further every time (94cm at 40 substeps, 86 at 80, 83 at 160): two
things in the solver depended on the step. The damping was 0.985 a
substep, so finer steps damped far harder; it is now the same each second.
And the rib's pull was a fixed share of the way each pass, so a rib grew
stronger the longer it was solved; it is now an XPBD compliance
(`RIB_COMPLIANCE`, 2e-6), a spring whose strength does not depend on how
finely it is solved. Since, 40 and 80 substeps agree within a centimetre
(`stretch.run.ts` and `rings.run.ts` measure them); 20 does not. Two more
were shares taken each substep: the bending back of each round, and the
friction where it touches. Both are now the same each second, as they were
at 40 substeps of 8 passes.

Converged, the 4XL's sleeves folded up at the elbows: a round yoke's both,
a fitted yoke's right, short sleeves with the cuff at the elbow. Sweat
Shop's pose has its sleeves bunched (34cm of a medium's 45), and the rounds
were put onto the arm by where the pose had them, so every sleeve began with
its cuff just below the elbow and the settle had to drag it down over the
forearm; a cuff narrower than the forearm's widest got there or not by
chance (a 3XL's did, on the same arm). Now each round goes down the arm by
its knitted length from the top of the sleeve, the cuff starts at the wrist,
and nothing has to go over the forearm. `SLEEVE_TRACE=1` prints how far
each sleeve's lower part reaches as it settles: near 1, hanging; near 0,
folded.

It used to settle lopsided, its hem 1 to 2.6cm higher on the wearer's left,
though the body and the jumper are as good as symmetric. Two things in the
solver did it, between them. The ropes were put right one at a time in the
order the stitches are knitted, so each correction was handed on round its
round, always the same way, and the neck turned round the body. And the
tethers moved only their lower ends, as if the neck were held: nothing
pulled back on the neck, so once it had turned they dragged the yoke and
the body round after it - the neck 45 degrees round by the end - and with
the sleeves held by the arms the turn came out as a tilt. Now the ropes
along the rounds go in sets, no two at the same stitch, so nothing is handed
on round a round (the ropes up the columns stay in knitting order: in sets
they let the small sizes' sleeves tear under the arms); and a taut tether
moves its stitch half way and pulls its anchors back the other half. The hem is level to about half a centimetre (`hem.run.ts`
measures it). At XS the neck rib still turns 20 degrees on the body by
itself, the yoke below it hardly at all. From L up, where the arms hang
further out, the tops of the sleeves are still pulled apart under the arms,
where they are caught between arm and side (`torn.run.ts` finds them) - less
than they were, but not gone.

It also used to crease down the back. The ropes stop a round stretching
and nothing else, so a round could fold as it liked; wherever it had more
room than the body - most of all a round yoke's back - it lay in pleats
three or four centimetres apart, the rounds sagging between them, and they
ran on down the body to a wavy hem. The space jumpers' settle
(jumpers.whichlooklike.space) has two things for it: ropes that push back
when pushed shorter than most of their length, and soft ties between
stitches two apart, along the round and down the column. The first changed
nothing here (the rounds folded, they were not squashed); the second made
the stitch-to-stitch crumpling less but the pleats fewer and deeper, as a
tie two stitches long resists a round taking up its slack by shortening as
much as by folding. What did it is a bending constraint that only bends:
each stitch moved towards where it lay between the stitches 1, 2 and 4
either side of it on its round as knitted, and they the other way, all at
once, so the round keeps its length and takes up its slack by its stitches
bunching. `creases.run.ts` measures how far the back's stitches stand off
the line of the stitches four either side: on the back of the body, from
1.7 to 4.6mm before to 0.8 to 1.2mm, in every construction and size; on the
back of the yoke, about halved on the round yoke and a third less on the
fitted. The hems move by a centimetre at most and stay level, and there are
fewer ropes stretched past twice their length under the arms at every size
(M's fitted 66 to 38, 4XL's 750 to 579). Stronger (1.0 a substep, not 0.3) it overshoots, and every round
zigzags from stitch to stitch. `laid.run.ts` lays a jumper off its packed
surfaces, as the page does, to measure the same.

That bent the rounds only, so a fold along a round still cost nothing, and
at the front of the neck the rib folded up on itself: a medium's top six
rounds, 1.6cm deep as knitted, lay within half a centimetre of each other
and out of order, the cast-on turned out, and the page showed the inside of
the fold as a grey band round the edge of the collar. Each column is now
bent back the same way, towards where each stitch lay between the stitches
1 and 2 above and below it as knitted, as strongly (`COLUMN_SMOOTH`,
`COLUMN_SPANS`). At the front of the neck the rounds now step down evenly,
0.26cm each (0.31 as knitted), the cast-on at the top. On a medium fitted
jumper nothing else moves much: the hem, the cuffs and the neck stay within
a centimetre round, the ropes are stretched as before, and at the back of
the yoke the stitches bent by more than 30 degrees down their columns go
from 3.1% to 0.6% (`creases.run.ts`).

Rib draws in, as the space jumpers' does: a rope along a rib's round, both
its stitches in the rib, pulls gently (a soft spring: see above) towards
three quarters of its knitted length, and the round's bending rest is drawn
in as much; it can still stretch to its full length, as a rib does over
a wrist. `rings.run.ts` measures it: in a medium's cuffs, from 21cm round in
the middle of the rib to 18; the hem and the neck rib hardly move, held out
by the hips and the base of the neck. (`RIB_PULL=1` turns it off.)

    WHICH=round,fitted,raglan SECONDS=6 npx vitest run --config experiments/settle/vitest.config.ts settle.run

`NECK=plain` settles the plain-necked jumper, written with `-plain` after
the size; `worn.run` packs it as `<construction>-<size>-plain.bin`, and the
site lays a plain neck on its own surfaces.

Every other size, body and all (about an hour): `settle-sizes.sh`. Then the
site's table:

    npx vitest run --config experiments/settle/vitest.config.ts hang.run

## The maps, and the pictures

`project.ts` has them: as knitted (the site's first), radial from inside the
worn jumper, radial with a cylinder below, conformal on the fabric,
conformal as worn (chosen), even latitudes, and `hung` - the site's own,
from hangs.json, to check it against the one measured directly. `scenes.run.ts` writes a
scene for each, `render.html` draws one with three.js and `shoot.mjs` takes
pictures of it in headless Chromium; `shoot-all.sh` does all of it for the
comparison page in `page/`.

## For the site

Once every size is settled, two runs put it in the site:

    npx vitest run --config experiments/settle/vitest.config.ts hang.run   # src/earth/hangs.json: how each hangs, for the map
    npx vitest run --config experiments/settle/vitest.config.ts worn.run   # public/worn/*.bin: each as worn, for the 3D jumper
    npx vitest run --config experiments/settle/vitest.config.ts bodies.run # public/bodies/*.bin: each size's body, drawn under it

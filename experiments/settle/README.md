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
round moved to sit round the part of the body it is for, and anything still
inside the body carried straight out from the middle of its trunk or arm.
Then position-based dynamics: Sweat Shop's ropes (a link may stretch 5%),
real gravity, each stitch tethered up its column to the neck by the yarn
between them, the yoke kept out of the whole body, the jumper's body out of
the trunk and each sleeve out of its arm (so the underarm seam can sit where
they meet), and friction where it touches. Nothing is pinned: it hangs on
the shoulders. Six simulated seconds, 10 substeps of 8 passes a frame, about
two and a half minutes a construction. It settles a little lopsided, its hem
lower on the wearer's right - about 1cm at M, 2 to 2.5cm from L up - which
is not yet accounted for (`hem.run.ts` measures it). Not the tethers: made
stitches tethered from both sides hang the same. Passing over the ropes back
and forth takes some of it away, but tears some sizes' sleeves apart.

    WHICH=round,fitted,raglan SECONDS=6 npx vitest run --config experiments/settle/vitest.config.ts settle.run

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

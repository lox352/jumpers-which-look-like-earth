# Experiment: settle the jumper on a body, then project

A question for the site: should the Earth be laid on the jumper as it is
knitted (the site's projection, `src/earth/fabric.ts`), or on the jumper as
it hangs on a body? This folder settles each construction on a body with
physics and colours it three ways, for a side-by-side look. Nothing here is
used by the site.

## The body

`body.py` makes a body with Anny (NAVER Labs' parametric body model; code
Apache 2.0, shapes from MakeHuman under CC0), as Sweat Shop's
`scripts/bodies/anny_body.py` does: fitted to the size's chest (96cm for M)
and a stature of 175.5cm, the arms let down to hang 9 degrees from upright,
the elbows eased to a relaxed 12 degree bend, the head left off, and filled
in as a 5cm ball rolled over it would leave it. It writes three signed
distance fields on a 5mm grid - the whole body, the trunk alone and the arms
alone, split by which bones move each part of the skin - and the whole mesh
to draw her by.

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
two and a half minutes a construction.

    WHICH=round,fitted,raglan SECONDS=6 npx vitest run --config experiments/settle/vitest.config.ts settle.run

## The three maps, and the pictures

`project.ts` has them: as knitted, radial from inside the worn jumper, and
radial above the underarms with a cylinder below. `scenes.run.ts` writes a
scene for each, `render.html` draws one with three.js and `shoot.mjs` takes
pictures of it in headless Chromium; `shoot-all.sh` does all of it for the
comparison page in `page/`.

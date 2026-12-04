# What the space site could take from the earth site

The earth site (this repository) took four things from the space site
(jumpers.whichlooklike.space): the stitches drawn as Vs, the backing behind
them, the body shown under the jumper, and ribs that pull in. This is the
other direction: what the earth site worked out that would help the space
site. The most useful come first. Paths starting `src/` or `experiments/`
are in this repository; `space:` paths are in the space site's.

## 1. A back neck raised by short rows

**What.** A few short rows across the back, straight after the neck rib,
so that the back of the neck sits higher than the front, as it does on a
neck. The earth site's are Sweat Shop's German short rows, worked by its
engine (`src/knitting`, `src/design/grade.ts`).

**Why.** The space site's yoke goes straight from the rib to the underarms
(`space:src/garment/garment.ts`), so its neck sits level all round. On a
body, the front then rides up against the throat or the back gapes. The
back of the neck carries the sky at the zenith, so this is where it shows
most.

**What it took here.** Three things had to be got right before short rows
looked right:

- **Where they lie.** A short row is counted between the two whole rounds
  either side of it, and spread evenly up each column, not counted as a
  row of its own (`placesOf` in `src/design/worn.ts`). Counted as rows, the
  back's short rows pushed the front's next round down by as many rows, and
  left a gap at the front.
- **Which way they face.** A short row worked back, wrong side facing,
  runs the other way round. Its stitch frame has to be turned to run as the
  round below does (`knit.worker.ts`), or every other short row faces into
  the jumper and is drawn as dark as the inside.
- **The surface needs a row per round.** Where the short rows rise two or
  three centimetres in a few rounds, a coarse surface smooths the rise
  away. The neck rib then stood off the back of the yoke.

**Cost.** Large: the space site's own garment generator would need short
rows, its chart and pattern would need to say how to work them, and every
jumper would need resettling.

## 2. Carrying a settled shape to other tensions, part by part and by lineage

**What.** The space site lays a jumper at another tension on its settled
one by fraction down each piece and fraction round each round
(`space:src/garment/transfer.ts`). The earth site does two things
differently (`src/design/worn.ts`):

- **Part by part down a piece.** The neck, the short rows and the rest of
  the yoke are read separately; so are the body above its rib and the rib.
  A rib is a fixed number of centimetres deep, so its share of a piece's
  rounds changes with the tension. Read as one, a loose tension's neck rib
  stood a couple of centimetres off its yoke.
- **Round a round, where the parent was.** A stitch is placed where the
  stitch it is worked into was. It drifts back to its even share of the
  round over the next twelfth or so of the piece's rounds, and stitches
  made by an increase go between their neighbours. Placed by fraction round
  instead, each increase shifted every stitch after it. At a loose tension,
  a fitted yoke's stitches landed five or six stitches round from the ones
  they were worked into, and the yoke showed slits.

**Why.** On the space site, a constellation's shape is the point. A
stitch that drifts round from its parent bends straight lines of stars at
every increase round.

**How to check first.** `src/design/worn.test.ts` has the test that found
it here: at 16 and 36 stitches to 10cm, no stitch more than about two
stitch widths from its neighbours along a round or from the stitch it is
worked into. The space site's latest commit tests the fitted yoke's
increases at other tensions, so this may already be handled; the test
would say.

**Cost.** Medium: the space site's own transfer, and a true lineage. The
space site's garment says what each stitch is worked into by the nearest
fraction round the round before (`byFraction` in
`space:src/garment/garment.ts`), not by where its increases are, so it
would first need to know which stitch each increase was made beside.

## 3. Settling: four things that made the earth site's jumpers hang better

From `experiments/settle/dress.ts`, each one found against a fault seen on
the body:

- **Bending each round back towards its knitted curve, not towards
  straight.** The space site's ties two stitches apart rest at twice a
  stitch's width, which is straight. A round of a yoke is knitted curved.
  The earth site pulls each stitch towards where its neighbours at one,
  two and four stitches either side would put it on the round's knitted
  curve. Without this, the rounds folded wherever they had room to spare,
  in pleats down the back.
- **Tethers to the cast-on, pulling both ways.** Each stitch is tied to
  the top of its column by the length of yarn up the column (the long-range
  attachment of cloth simulations). A long column then cannot stretch like
  rubber in a few passes. The space site gets the same stiffness from many
  short steps (2,000 in 2.1 seconds); tethers would let it take fewer steps,
  or hang for longer. The pull must be shared. Tethered one way, with
  nothing pulling back on the neck, the neck turned 45 degrees and the hem
  tilted 1 to 2.5cm.
- **Ropes in sets, no two in a set at the same stitch.** Relaxing ropes in
  a fixed order pulls a jumper towards one side. The space site runs them
  forwards, then backwards, which mostly cancels this. The earth site puts
  them in graph-coloured sets instead, so that within a pass the order does
  not matter at all. Worth trying only if a space jumper is seen to lean.
- **Sleeves on the arms alone.** The space site's sleeves rest on the
  whole skin, its body and hem on the torso. The earth site also gives the
  sleeves a field of the arms alone (`fieldOf` in `dress.ts`). A sleeve's
  underside then cannot catch on the side of the trunk, where the arm hangs
  close.

**Cost.** Small to medium each: all of them are in the settle script, and
each means resettling.

## 4. Tools for judging a settle

The earth site measures what it changes, and the space site could reuse
these as they are (`experiments/settle`):

- `creases.run.ts`: how much each round folds, so a change to the settle
  can be scored rather than eyeballed.
- `rings.run.ts`: how far round the neck, hem and cuffs hang, edge and
  middle of the rib.
- `facing.run.ts`: how many stitches face into the jumper.
- `neckring.run.ts`: the neck edge's length, and its height at the front
  and the back.
- `hem.run.ts`: the hem's height in four quarters, which catches a lean.
- The gap test in `src/design/worn.test.ts` (see 2).

## 5. The stage

From `src/ui/Stage.tsx`:

- **Front, Side and Back buttons**, which turn the view and bring the
  jumper back to the middle. After a pan or a zoom, there is no easy way
  back on a phone otherwise.
- **Two fingers to move the jumper** when walking round it, and the right
  or middle mouse button in either mode. On a phone, a pinch to come close
  is no use if the part you wanted to look at has gone off the screen.
- **Spin about the poles by default.** One finger turns the sky about its
  own axis only, so the poles stay put. Alt-drag turns it any way. With
  free turning by default, it is easy to tip the sky over and hard to set
  it straight again.

**Cost.** Small.

## 6. Smaller things

- **Eight sizes.** The earth site runs from a 76 to a 146cm chest (XS to
  4XL), the space site from 86 to 136cm. Its bodies' three widened sizes
  show the way to make the two ends.
- **The body drawn half a centimetre inside its skin**
  (`bodyMesh` in `src/ui/knitting3d.ts`). The settle keeps the stitches'
  middles off the skin, but the Vs are drawn with thickness, and where a
  jumper is tight the skin showed through in pale patches. The space
  site's settle keeps stitches 0.35cm out, so it may not need this. If it
  does, fade it out above the neck: moved in, the face's lips and eyelids
  pinched.

## Not worth bringing over

- **The even projection.** The earth site's is the space site's, ported.
- **The conformal projection.** The earth site's suits the Earth (a conic
  yoke, Mercator below, each piece scaled to reach 65S by its edge), and it
  needs the poles at the neck and the edges. The space site's
  Angenent–Haker solve lets the sky sit any way round, which the sky needs.
- **Plain necks settled as their own jumpers.** Tried here, with the short
  rows straight after the cast-on: the front sank onto the chest, and the
  edge stretched to 62cm round against the rib's 55cm. Its stitches were
  drawn out to twice their width over the collarbones. A plain neck is laid
  on the ribbed jumper's settle instead.

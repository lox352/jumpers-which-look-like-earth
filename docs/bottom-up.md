# Knitting the jumper bottom up

Every jumper here is designed top down, from the neck. Any top-down jumper can
also be knitted the other way: the same fabric, row for row, worked from the
hem and the cuffs up to the neck. This note describes how the site does that:
what is knitted, in what order, what the knitting engine had to learn, how a
bottom-up jumper is laid out in space and on the Earth, and how its charts and
instructions read.

## What is knitted, and in what order

Bottom-up is top-down in reverse. Top-down knits the yoke, then the body, then
the right sleeve, then the left. Bottom-up knits the left sleeve, then the
right, then the body, then the yoke, and grafts the underarms last:

1. **Each sleeve**, from the cuff. Cast on the cuff on the rib needles and join
   in the round at the middle of the underarm. Rib the cuff, change to the main
   needles, and knit up the arm, increasing two stitches in a round
   (`k2, m1, knit to the last 2, m1, k2`). In the last round the sleeve has the
   stitches the top-down sleeve picked up. Then set the sleeve aside:
   - the underarm's stitches (half of them either side of the start of the
     round) go on one holder, to be grafted;
   - the rest go on another, to be knitted into the yoke.
2. **The body**, from the hem. Cast on and join at the middle of the back, rib
   the hem, and knit up to the underarms.
3. **The yoke**, starting with the **joining round**, the top-down dividing
   round turned round. From the middle of the back:
   - knit half the back;
   - put the body's underarm stitches on hold;
   - knit across the left sleeve's held stitches;
   - knit the front;
   - put the other underarm on hold;
   - knit across the right sleeve;
   - knit the other half of the back.

   Bottom-up rounds run the other way round the jumper from top-down ones, so
   from the middle of the back the joining round meets the **left** sleeve
   first. Tin Can Knits' and Kate Davies' bottom-up yokes do the same. After
   the joining round:
   - The yoke decreases where the top-down yoke increased.
   - The back of the neck is raised with German short rows. Each row turns
     short of the one before, so the widest pair is knitted first and the
     narrowest is next to the neck.
   - The neck is ribbed, or left plain, and bound off loosely so it goes over
     the head.
4. **The underarms**, grafted with Kitchener stitch: each body underarm to the
   sleeve's underarm stitches facing it. Close any hole at the corners with
   the tail.

The stitch counts are the top-down jumper's in reverse. Row for row from the
neck, the two have the same number of stitches, with one exception explained
below for the raglan. So both are the same jumper, and the knitter's
measurements, ease and yarn are unchanged.

### The mirrored shaping

- **The yoke's decreases.** A top-down increase round goes from `c` stitches
  to `c'`, its make-ones at chosen places. The bottom-up decrease round takes
  the same `c'` back down to `c`, one decrease at each make-one's place, taking
  the make-one's mirror with its plain neighbour:
  - an `ssk` where the plain neighbour comes after it;
  - a `k2tog` where the plain neighbour comes before it.

  Either way the decrease stands on the plain stitch's column. So the yoke's
  columns end where the top-down's began, column for column, and the raglan's
  `k1, m1, …, m1, k1` becomes `k1, ssk, …, k2tog, k1`, the decreases just
  inside the bar each side of each raglan line.
- **The sleeve's increases.** The top-down sleeve decreases
  `k1, k2tog, …, ssk, k1`. Its mirror increases `k2, m1, …, m1, k2`, each new
  column starting where a top-down column ended.
- **The short rows.** The top-down short rows lengthen: the first pair
  reaches `first` stitches either side of the middle of the back, and each pair
  after reaches `extend` further. The bottom-up ones shorten: the widest pair
  first, each pair turning `extend` short of the last, and the round after them
  works all six double stitches. Every stitch place round the back is covered
  by exactly as many rows either way (checked in the tests). So the extra
  height at the back has the same profile, and the two can be matched stitch
  for stitch.
- **The raglan's neck.** A top-down raglan increases in the round straight
  after its short rows, so its first yoke round has more stitches than the
  neck. Mirrored, that decrease would fall in the short rows, which cannot
  make it, because they do not go all the way round. So the bottom-up raglan
  works its short rows on the wider ring and makes the last raglan decreases in
  the round after them, taking the raglan markers off. That is a plain round
  where the top-down raglan has its marker round. With a ribbed neck it takes
  the place of the first round of rib, so the rib is a round shorter and every
  round still has the same number of stitches as its top-down twin.

## The knitting engine: new vocabulary

The engine's moves are unchanged; it gained these:

- **Later cast-ons.** `castOn` may come after other knitting:
  - on empty needles, with new yarn;
  - with no phantom stitch, which only the first cast-on has.

  `join` joins the latest cast-on, so each sleeve and the body begin as their
  own rings.
- **Setting a piece aside** (`setAside`). Every stitch on the needles goes on
  hold, under as many holders as the pattern names. A block may straddle the
  start of the round, as a sleeve's underarm does. Nothing is knitted, so no
  round is recorded, and the needles are left empty for the next cast-on.
- **Taking held stitches up into a round** (new step kind `takeUp`). Part way
  through a round, a holder's stitches go back on the needle where the round
  has got to, to be knitted next. It is the joining round's "knit across the
  held sleeve stitches". The holder's record is marked taken up at that step,
  as `resume` marks it for a piece begun from held stitches.
- **The joining round** (`joinRound`), the inverse of `divide`. Its segments:
  - knit some;
  - put some on hold, with nothing cast on in their place;
  - take up a holder and knit across it;
  - place or take off a marker.
- **Grafting** (`graft`, a new kind of stitch, family `graft`, Kitchener
  stitch: `take(2) make finish`):
  - Both holders are taken up, a `takeUp` step each.
  - A row of new stitches is drawn through them, in new yarn: one for each
    pair, each worked into one stitch from the front needle and one from the
    back, leaving nothing on the needles.
  - The graft is recorded as a row from the right side, open at its ends.
  - The pairs face each other, the two rows running opposite ways along the
    edge they share: the body's underarm from back to front, the sleeve's from
    front to back. So the body's first stitch is grafted to the sleeve's last.
- **Shortening short rows.** `shortRows` accepts a negative `extend`: each pair
  turns that many stitches short of the one before. It is the same German
  method: turn, make a double stitch, and work it as one later.

Kinds are only ever added: `takeUp` and `graft` are new, and nothing existing
changes meaning.

## The script

`grade.ts` writes the bottom-up script from the same counts as the top-down
one, with a `direction` on the choice (`"top-down"` if not said). The pieces,
in order:

- `sleeve-left`;
- `sleeve-right`;
- `body`;
- `yoke`;
- one piece per graft, `underarm-left` and `underarm-right`.

The tests check that:
- every whole round has as many stitches as its top-down twin;
- the stitch counts the pattern names come out;
- every held stitch is taken up or grafted.

## Laid out in space and on the Earth: the top-down twin

A bottom-up jumper is the same fabric as its top-down twin. Everything about
where its stitches are, and what the Earth puts on them, is borrowed from the
twin rather than worked out again:
- where each stitch hangs as worn: the settled surfaces were settled for
  top-down knitting;
- the pose with its arms out;
- each stitch's latitude, longitude and direction;
- the fitted maps.

Rounds are paired by piece, counting from the edge the two share:
- the sleeves from the cuff (the top-down bind-off with the bottom-up cast-on);
- the body from the hem;
- the yoke from the neck (the top-down cast-on with the bottom-up bind-off).

So:
- The body's last round pairs with the top-down dividing round, its underarm
  stitches with the underarm cast on there.
- A sleeve's last round pairs with the top-down pick-up round.
- The joining round pairs with the top-down yoke's last round.

Paired whole rounds have the same number of stitches, `n`. The two directions
run opposite ways round from the same place, so bottom-up stitch `k` pairs with
top-down stitch `n − 1 − k`.

Short-row stitches pair by place and by rank:
- place `p` (from the middle of the back) pairs with place `−1 − p`;
- the stitch in the `r`-th row from the neck to cover a place pairs with the
  `r`-th row from the neck to cover its twin.

The two cover every place equally often, so this pairs every stitch with
exactly one.

A graft stitch has no twin. It sits halfway between the twins of the two
stitches it joins, a body underarm stitch and the sleeve stitch facing it,
and takes its Earth from the body's.

What is read off the knitting itself is the bottom-up knitting's own:
- which way each stitch runs round its round;
- what it is worked into;
- its neighbours;
- its rounds, for Fair Isle's two yarns a round;
- its purls and ribs.

So the twin gives each stitch a place, and the bottom-up knitting says what
the stitch is there.

## Which way up the stitches are drawn

A knitted stitch's two legs come together where they pass through the stitch
it was knitted into. Knitted bottom up, that is below it, so worn the right way
up it is a **V**. A top-down jumper's stitches are knitted into the stitch
above. Worn, they are upside down, a **Λ**. Its stockinette still reads as V's,
because the legs of neighbouring stitches make V's between the columns, half a
stitch over.

The site drew every stitch with its legs meeting away from the stitch it was
knitted into. That is a V for top-down knitting, which is the wrong way up.
Each stitch is now drawn with its legs meeting at the stitch it was knitted
into, so both are true:
- bottom-up stitches are V's;
- top-down stitches are Λ's, with V's between them.

## Charts

A bottom-up chart is read as it is knitted, from the bottom:
- the sleeves and the body side by side, each from its cast-on;
- above them, the yoke from the joining round to the neck.

The pieces below the yoke end together, in the row under the joining round,
each of their last stitches under the yoke stitch knitted into it. The body's
and the sleeves' underarm stitches are knitted into no yoke stitch. They are let
into columns of their own, as top-down's underarm cast-on and pick-ups are. The
graft is drawn in the joining round's row, over the body's underarm, the row
the yoke leaves empty there.

Rows are counted from the bottom of the longest piece, the sleeves. A round is
numbered by its row of the chart, as top-down ones are: "Body, round 27"
starts the body as "Body, round 75" does top down. That keeps the chart's
margin and the knitting panel saying the same thing.

Which rows each piece takes is worked out from the knitting, not from which
piece comes first:
- A piece begun from stitches it is knitted into starts in the row above them,
  as top-down's body and sleeves start above the yoke.
- A piece knitted into by a later round ends in the row below that round, as
  bottom-up's sleeves and body end below the joining round.

The chart being knitted only ever shows what is on the needles, everything
it was knitted out of and everything to be knitted out of it (see
`reading/views.ts`), both ways round. Stitches put on hold leave it, and held
stitches come onto it only once they are taken up again. So it changes with
each change of the needles, not only with each piece.

The views, a tab each, in the order they are knitted:
- **Left sleeve**, **Right sleeve** and **Body**: each piece from its cast-on,
  with the yoke above it that it is knitted on into.
  - A sleeve set aside goes off the chart a holder at a time: first the
    underarm stitches before the start of the round, then the 80 for the
    yoke, leaving the last of the underarm until they too are held. With
    nothing left on the needles, the chart is the next piece's.
  - The body's chart goes on into the joining round, until its first underarm
    goes on hold.
- **Yoke and neck**: from the joining round. Its four changes of the needles
  each give a stage, as the dividing round's holds do from the neck down:
  - the body's underarm goes on hold, and its columns leave the chart;
  - the sleeve is taken up, and comes onto it with the yoke to be knitted
    from it;
  - the same again on the other side.

  The last is the whole jumper but the underarms - the stitches to be
  grafted, the columns under them and the grafts - as "From the neck" is the
  whole top-down jumper but its underarms. A sleeve's join is at its
  underarm, so only the body's is on it.
- **Left underarm** and **Right underarm**: the graft, and the two sets of
  stitches it fastens off, on the needles again, with everything each was
  knitted out of.
  - Below the graft is the body's underarm, from the hem up.
  - Over it is the sleeve's, turned round to face it head to head as the two
    are grafted, from the cuff, at the top of the chart, down. Each of its
    stitches the graft fastens off is in the row over the graft, over the
    stitch it is grafted to; its columns go the other way about.
  - Its rows keep their rounds' numbers, counting down the chart. Its holds'
    brackets, torn edges and changes of needles are turned with it; its
    marker lines are not drawn.
  - The sleeve's join, at its cuff, is on it.
  - The narrowing above the graft is the sleeve's increases, each column
    beginning at its make-one.

The crosshatch is over what is to be knitted from stitches on hold, not the
held stitches: they are knitted, and only wait. It shows on the tabs looked
through:
- the yoke over a sleeve set aside;
- each underarm's graft.

On the chart being knitted it only shows where a round or fitted yoke's
decreases take a sleeve's stitches in with the body's. Those yoke stitches
can no more be knitted than the rest until the sleeve is taken up: up to 71
of them on a medium's Body chart.

## Instructions

The knitting panel says what is next in a bottom-up jumper's own words:
- Cast on the cuff, or the hem, on the rib needles: for the second sleeve and
  the body, change back to them first, once the piece before is set aside.
- Join at the middle of the underarm, or of the back.
- Set the sleeve aside: the underarm stitches either side of the start of the
  round on one piece of waste yarn, the rest on another, and break the yarn.
- In the joining round:
  - put the body's underarm on hold, casting nothing on in its place;
  - knit across the sleeve's held stitches, placing the raglan markers either
    side of them on a raglan.
- Bind off the neck loosely.
- Graft each underarm: the body's held stitches onto one needle, the
  sleeve's onto another, then a row of Kitchener stitch, the second underarm
  as the first.

The yarn is new at each cast-on and at each graft.

The key has the graft as Kitchener stitch, step by step, with a three-needle
bind-off as the alternative; the cast-on as a cuff's or a hem's, not the
neck's; and the bind-off loose enough for the rib it finishes. A cast-on is
marked as an underarm's, cast on part way round, only where a stitch of its own
piece comes before it with nothing between but more cast on, held stitches and
markers: so a sleeve or a body begun with new yarn is not.

On the chart:
- each piece's join is drawn where it is cast on;
- the body's underarm going on hold is a bar in the joining round, and the key
  says nothing is cast on in its place;
- the needles a later piece is cast on with draw no rule across the chart:
  there are no rounds of that piece before them;
- the short rows each turn short of the last, and the key says so;
- the graft's mark is the two stitches' heads, one from below and one from
  above, meeting in the cell.

## The choice

On the design page, two cards under the constructions: **From the neck** or
**From the hem**, each saying how it is knitted. The knitting's counts follow
it, in the order knitted. It travels in the link, after the neck: `rib` or
`plain` for top-down, as every link before had it, and `rib.up` or `plain.up`
for bottom-up. A knit kept on the device keeps its direction with the rest of
its design, and the cast-on page says which way it goes.

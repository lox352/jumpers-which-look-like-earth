# Jumpers which look like Earth

A designer for Fair Isle jumpers with the whole Earth knitted round them, at
[jumpers.whichlooklike.earth](https://jumpers.whichlooklike.earth). Choose a
round yoke, a fitted yoke or a raglan, a size and a tension; turn the Earth
inside the jumper by dragging it; and knit it from the charts. Walking
round it, two fingers (or the right mouse button) move it across the view,
and a pinch zooms; Front, Side and Back, along the top of the view, bring
it back to the middle, and the Body box beside them shows or hides the body
it is worn on.

    npm install
    npm run dev       # the site, at http://localhost:5173
    npm test          # the knitting, the map and the globe
    npm run lint
    npm run build     # into dist/

The design is kept in the link and nowhere else - the yarns' names too,
where they are not their colours' own - so a visit by a link opens that
design, and any other starts fresh, as anyone's first does: nothing of an
earlier visit is remembered (`src/ui/state.ts`; what earlier versions kept
on the device is cleared). Reset to defaults, at the foot of the panel,
starts afresh without leaving; it asks for a second tap, since the design
is kept nowhere to get it back from. Only your knitting (below) and the
chart's own settings are kept on the device.

**Casting on** is when a design stops changing. The design page is for
designing, and its charts are to look through; "Cast on this jumper" (top
of the panel, and under the charts) opens a page of its own first: a name,
your tension from a swatch (the jumper is knitted afresh at it), how much of
each wool - each yarn's stitches, a loop each by Munden's loop length from
the tension, and the floats behind the other yarns' stitches in its rounds,
a tenth over (`src/ui/wool.ts`) - and that from here it is fixed
(`src/ui/CastOn.tsx`). Cast on, it is one of **your knits**, kept on the
device (`src/ui/projects.ts`): the design as it was and every stitch's yarn
pinned, so that a correction to the map never moves a stitch part way
through - one that would change stitches not yet knitted is offered, never
taken. A knit opens at the needles, the chart and the knitting panel and no
design controls (`src/ui/KnitPage.tsx`); the jumper icon shows the jumper
so far, worn, what is knitted in its yarns and the rest faded, to look
round and not to change, with its link, renaming it and changing a yarn's
colour (the same chart in other wool), a copy to change the design, and
deleting it. The address at a knit is always its link
(`#knit/id/progress/cast on/name/design`), so a bookmark, a tab or a message
holds it: opened where the knit is not kept, it is made again from the
link and kept from then. "Your knitting · n" in the header, there only once
something is cast on, leads to them all (`src/ui/Shelf.tsx`); a fresh visit
still opens on the design. The browser is asked to keep the site's storage
(`navigator.storage.persist`) when something is cast on. Progress kept by
earlier versions - by construction, size and tension, not the Earth - is
offered as a knit when its design is opened.

**From the neck or from the hem.** Any of the jumpers can be knitted either
way: two cards under the constructions choose, and the link says `.up` after
the neck for the second. From the hem up, each sleeve is knitted from its
cuff and set aside on waste yarn, then the body from its hem; a joining
round puts all three on one needle, the body's underarms held; the yoke goes
up to the neck, its decreases where the top-down one increased and its short
rows each turning short of the last, and is bound off; and each underarm is
grafted last, with Kitchener stitch. It is the same jumper, round for round:
every stitch is paired with its twin in the jumper knitted from the neck,
and hangs and takes its Earth where the twin does (`src/design/twin.ts`,
`src/earth/twin.ts`). Its chart is the top-down chart turned round, with a
tab for each piece in the order knitted and one for each underarm's graft,
and the knitting panel says each new step in a knitter's words: set the
sleeve aside, knit across it in the joining round, graft the underarm.
Stitches are drawn with their legs meeting at the stitch they were knitted
into, so a bottom-up jumper shows V's, and a top-down one upside-down V's,
as each is knitted. The engine's new words for all this - a later cast-on,
setting a piece aside, taking held stitches up part way round, a graft - and
why each is as it is are in `docs/bottom-up.md`.

The locate button, at the foot of the view as a map app has it, turns the
Earth to put where you are in the middle of the chest. Only a tap on it asks
the browser, and the button says why when hovered. The place is rounded to
the nearest degree, and turned down or not given, the Earth stays as it was;
where the browser has refused, the button is not shown
(`src/ui/whereYouAre.ts`).

## How the Earth goes on the jumper

Every stitch looks in a direction of its own in the jumper's frame, worked
out once a jumper is knitted; turning the Earth is one rotation, so the
colours follow a drag at once (`src/earth/dye.ts`, its rules in the kernel,
below). There are three ways to
lay it, the space site's (jumpers.whichlooklike.space), whose maps are
ported here as they are:

- **Conformal**: the knitting laid onto the Earth keeping its shapes as it
  hangs (least-squares conformal maps, Lévy 2002, solved by conjugate
  gradients in the kernel), so countries keep their shapes, only larger or smaller. Each
  round is pulled towards a line of latitude: the north pole at the neck, the
  equator halfway down, Mercator's latitudes down from there to Antarctica
  round the hem (`src/earth/conformal.ts`).
- **Evenly spread**: equal areas of knitting, as it hangs, hold equal areas
  of the Earth as nearly as they can while each patch keeps its shape
  (as-rigid-as-possible, Liu 2008, in Lambert's equal-area plane):
  countries nearer their true sizes (`src/earth/even.ts`).
- **From the chest**: each stitch shows the place in its direction from the
  middle of the trunk, level with the underarms - the hat's way. The sleeves
  hang beside the body, so each repeats the places on the side under it.

In the first two each sleeve shows the Earth beside it, carried on from the
side of the body, and is either **folded** under the arm - the Earth runs
round the outside of the arm and back, mirrored, with no edge anywhere - or
has a **seam** there, where its rounds begin (`src/earth/fold.ts`). Both
are worked out on the jumper as it hangs on the body (`experiments/settle`),
at a coarse tension and carried back stitch by stitch, in the worker, a
second or so the first time each is asked for (`src/earth/maps.ts`). The
space site's maps read a jumper its own way, as rounds of stitches each
numbered on from the round's first; `src/earth/garment.ts` lays this site's
knitting out so. The ribs are left out of the maps, as the space site knits
them plain; here each rib takes the direction of the nearest mapped stitch
up or down its column, and is then one yarn.

The conformal map has a third way under the arms, and a fresh design starts
with it: the site's first map, worked out from the knitting round by round,
not fitted to it. Longitude is
where a stitch's column comes from round the neck, the middle of the front
at 0, the sleeves taking the longitudes over the shoulders and the body the
rest (`src/earth/fabric.ts`) - so the Earth is cut down each side of the
body and under each sleeve. Latitude is conformal: the yoke the northern
hemisphere (a Lambert conformal conic, the neck at about 70N), the dividing
round the equator, the body and sleeves the southern (Mercator), each piece
scaled to reach 65S a few centimetres above its hem or cuff and the rib on
to the pole (`src/earth/meridians.ts`). It is measured as worn: each
construction and size was settled on a body (`experiments/settle`), and
`src/earth/hangs.json` keeps how much longer or shorter than knitted it
hung, up its columns and round its rounds, at sixteen places down each
piece; the map uses the fabric's own lengths times those, so it works at
any tension.

Whatever the map, Antarctica is knitted in at the foot of every piece
(`src/earth/tail.ts`). Left alone the maps end their pieces anywhere from
the Southern Ocean (evenly spread, about 56S) to the ice shelves (the
fitted conformal map's cuffs, 78S). So each piece below the yoke - the body
and each sleeve - is left as its map has it down to 15 cm above its last
plain round, and from there stretched south so that round reaches 80S, the
rib past it squeezed into the rest of the way to the pole. The stretch
grows steadily, from none at 15 cm to the most at the hem (each latitude
pushed south by the square of how far it is through the stretch), so the
latitude runs on down the piece with no kink where it begins. A piece
already that far south is left alone. It reads only the latitudes the map
gives and moves each stitch by its own latitude, so it is one rule for
every map, and a round that does not lie along a line of latitude bends
rather than tears. It stops short of the pole so that Antarctica is a band
a few centimetres deep, not the whole foot of the jumper.

The projection is in the link, left off for the conformal one; a seam under
the arms is an s with the ice caps' i, the first map's seams down the sides a d. A **test
sphere** can stand in for the Earth, every place its own colour - hue round
with longitude, lighter to the north, a grid every 30 degrees - to see how a
projection lays it (`src/earth/testSphere.ts`).

## The jumper as worn

The jumper on the page is the one settled on a body with physics
(`experiments/settle`), arms down, as it hangs when worn - for every
construction and size. Knitting is springy, so the settle bends each round
back towards its knitted curve: without it the rounds folded wherever they
had room to spare, in pleats down the back. And k1, p1 rib draws in, as the
space site's does: a rib's stitches pull gently towards three quarters of a
stitch's width apart, so the cuffs hug the wrists (about 18cm round in the
middle of a medium's cuff, from 21) where the hips and the neck leave the
hem and the neck rib no room to. Each settled jumper is kept as a surface a piece,
its place in space by how far down the piece and round it, packed to about 100KB
in `public/worn/` (`src/design/worn.ts`; `experiments/settle/worn.run.ts`
makes them). The page fetches only the one it shows, and lays every
stitch on it, so a jumper at any tension hangs as the settled one did. A
place down a piece is counted in whole rounds, the short rows between the
whole rounds either side of them, evenly up each column: counted in rows,
the short rows at the back pushed the front's next round as far down as
they are, a gap at the front between it and the round it is worked into.
As the short rows rise two or three centimetres at the back between two
whole rounds, the yoke's surface has a row for every whole round; with
fewer, the rise was smoothed over the rounds either side, and the neck rib
stood off the yoke at the back with the short rows bunched between. Each
piece is read part by part - the neck, the short rows and the rest of the
yoke; the body and sleeves above their ribs, and the ribs - since a rib's
share of the rounds changes with the tension: read as one, a loose
tension's neck rib stood a couple of centimetres off its yoke. A neck with
no rib is as deep a yoke - the rib's rounds are the yoke's - so its cast-on
is laid where the top of the rib was, and every stitch as far down its
column from there, counted in rows, as on the ribbed yoke: its short rows,
straight after the cast-on, come at the top of the back, where the ribbed
one's rib was. (Laid round for round from the foot of the rib, as it was,
the neck hole came out nine centimetres longer round, and lower.)

Round a piece, a stitch is placed where the stitch it is worked into was, drifting back to its even share of the round over
the next twelfth or so of the piece's rounds (stitches made by an increase
go between their neighbours): placed by its index, each increase shifted
every stitch after it, and a fitted yoke's stitches at a loose tension
landed five or six stitches round from the ones they were worked into.
Each stitch is drawn as the space site draws its stitches: a little V of two
legs in its yarn, as wide as it is from its neighbours and as tall as it is
from what it is worked into, over a backing of the same colour a shade
darker that fills the gaps between them, so that where the stitches pull
apart there is knitting between them, not a slit (`src/ui/knitting3d.ts`).
A stitch made by an increase is worked into nothing, so the backing under it
goes down to what the stitch before it is worked into - else there was a
pale fleck at every increase. A short row worked back, wrong side facing,
runs the other way, so its stitches are turned to run as the round below
does - else every other short row faced into the jumper and was drawn as
dark as its inside. The rib's purl stitches are drawn a little narrower,
and its knit stitches stand out from them.

The body the jumper was settled on is drawn under it (`public/bodies/`,
packed from the settle's by `experiments/settle/bodies.run.ts`; the Body
button hides it), half a centimetre inside its skin: the settle kept the
stitches' middles off the skin, but the stitches are drawn with thickness,
and where the jumper is tight the skin showed through.

## The knitting

- **Ribs.** The neck, the hem and the cuffs are k1, p1 rib, each knitted in
  one yarn: for a cuff, the one the Earth puts under most of it; for the
  neck, the commonest within the jumper's own Arctic circle - the cap of the
  globe within 23.44 degrees of the top, whatever of it the yoke covers -
  the colour of its pole; for the hem, the commonest over the rib and the
  hole below it, each counting for half, so that with the ice caps the hem
  is ice (`src/earth/ribs.ts`, `oneYarnARib` in `src/earth/dye.ts`).
- **A plain neck**, if chosen: no rib - from the cast-on, on the main
  needles, straight into the short rows (a raglan knits one round first, to
  place its markers), the rib's rounds given to the yoke so it is as deep,
  the Earth right up to the edge, which rolls over a little as plain
  knitting does (`neck` in `src/design/grade.ts`). It is settled as its own
  jumper (`public/worn/*-plain.bin`); the roll is not shown. It was once laid
  on the ribbed one instead, as settled it had stretched to 62cm round - but
  that was the solver stopping short, not the neck (see
  `experiments/settle/README.md`).
- **A raglan is the default**, with the Earth's seams down the sides, though
  the fitted yoke fits best: of the three, its rounds come nearest
  the room a body needs at each depth of the yoke - the root mean square of
  the log of each sector's room over its stitches (`Shaper.unevenness` in
  `src/knitting/fitted/body.ts`) at 28 x 32, the mean over the yoke's
  rounds:

  | Size | Round | Fitted | Raglan |
  | ---- | ----- | ------ | ------ |
  | XS   | 0.159 | 0.050  | 0.348  |
  | M    | 0.141 | 0.046  | 0.452  |
  | 4XL  | 0.142 | 0.062  | 0.796  |

  It takes the columns as running straight down from the neck, which is
  hardest on the raglan, whose columns turn at its lines.
- **Two yarns a round**, if chosen, knits the desert as land and each round
  in the sea and one other: with the desert among them, the sand took the
  desert belts' rounds from the green and broke up the continents. The sea
  stays the sea and the land the land; only the ice changes. Ice that shares
  no round with land stays ice - Antarctica round the hem, in rounds of its
  own - and ice that does is knitted as land, as Antarctica is where a
  continent is level with it. It changes a sheet at a time: choosing round
  by round striped whatever crossed rounds that chose differently, the Cape
  knitted white where Antarctica shared its rounds round the back. So rounds
  are taken together where ice runs from one into the next, stitch into
  stitch, and a group's ice is knitted as land if any of its rounds has
  land. The ribs keep their own yarn (`twoARound` in `kernel/src/two.rs`).
  An island level with the ice is land, and takes the ice with it: a rule a
  patch at a time, each run of one yarn found stitch by stitch, turned such
  a scrap to ice instead, and a lake to land, but cost seven times as much
  to work out at every turn of the Earth.
- **Raglan lines.** Each is a bar of two plain stitches with its marker down
  the middle, the increases worked just outside it (`src/design/grade.ts`).
- **Desert one side of 54 degrees, ice the other.** The line crosses
  England just north of York, and Tierra del Fuego just south of the Strait
  of Magellan. The hat site's map, which this one is built from, has any bare
  ground as desert, and beyond the line that is ice and snow: in Scotland's
  mountains, across northern Canada and Siberia, on South Georgia - knitted
  as ice. The map's own deserts end at the line in the north, the Kazakh
  steppe's edge, and in the south Patagonia's runs down to the Strait. On
  the equator's side there is no ice: the map's odd cells of it there (salt
  flats in the Sahara and Utah, the glaciers of Tibet and the Caucasus,
  Patagonia's ice fields) are knitted in what is round them. South of 60S
  is nothing but ice and sea: Antarctica's bare rock is ice too (`polar` in
  `src/earth/globe.ts`).
- **The map's choices.** The polar sea ice, roughly where it lies at the end
  of summer (on unless taken off), and New Zealand, which can be left off as so many maps do
  (`globeWith` in `src/earth/globe.ts`).
- **The charts** are Sweat Shop's, ported whole (`src/ui/chart`,
  `src/knitting/reading`): a view from the neck and one each for the body
  and sleeves (from the hem up, one for each piece as it is knitted and one
  for each underarm's graft, the sleeve's side turned round over it to face
  the body's, the two held rounds numbered where they meet), the knitting panel that says what the next stitches are, and
  the chart following the needle - at a knit; on the design page the charts
  are only looked through (`src/ui/ChartPage.tsx`). The chart being knitted
  only ever shows what is on the needles, what it was knitted out of and
  what is to be knitted out of it: stitches put on hold leave it, and held
  stitches come onto it as they are taken up (`src/knitting/reading/views.ts`).
  What is to be knitted from stitches on hold is crosshatched on the tabs
  looked through. The markers are traced through short rows by where each
  stitch is round the ring (`src/knitting/reading/marker-routes.ts`).

## How the code is laid out

Each layer reaches only into those below it (`eslint.config.js` holds it to
that):

- `src/knitting`: Sweat Shop's knitting engine - every stitch and what it is
  worked into - and the physics that blocks a jumper out in 3D.
- `src/design`: the three constructions, graded across eight sizes.
- `src/earth`: the globe in four yarns, the map onto the jumper, the turn.
- `src/ui`: the page. Knitting runs in a worker (`knit.worker.ts`).
- `kernel/`: the slow loops - each stitch's yarn, the ribs, two yarns a
  round, the fitted maps' solvers - in Rust, compiled to WebAssembly
  (`src/kernel`): written once for the page, its worker, the tests and the
  link maker's cards, which it also codes as JPEGs. The WebAssembly is kept
  in the repository, so the site builds without Rust; `kernel/build.sh`
  remakes it after a change (`kernel/README.md`).
- `share/`: the link maker, a Cloudflare Worker of its own, apart from the
  site (see "Links, and notes from those who use it").

`experiments/settle` is the offline work behind the map: the body, the
settling, the comparisons. Its own README says how to run it; nothing in it
is shipped.

## Links, and notes from those who use it

A link to the site, posted in a chat or a feed, shows `public/card.jpg`
(the tags in `index.html`): the default design, from the front. The site
draws it itself: with `npm run dev`, `window.__card()` on the design page
gives the card of the design on screen, as a data URL.

A link to a design shows that design. The design page's address is the
design, after the site's own - `/raglan/m/28x32/0,15,0/…` - kept as the
design changes, and Copy link gives it (`src/ui/address.ts`). The site's
other pages are after a `#` at the site's own path: casting on
(`#cast-on/` and the design), a knit (`#knit/…`) and your knitting
(`#yours`). A link from before, the design after a `#`, still opens it,
and is written as its path; a link made at `share.whichlooklike.earth` is
sent on to it.

Cloudflare stands in front of GitHub Pages for the site, and sends a
design's address to the link maker, a Cloudflare Worker of its own
(`share/`): it answers with the site's own page, the design's name, a line
about it and its card in place of the site's own preview, for whatever
reads the link for one. The card is drawn from the link as it is asked
for - the site's own card (`src/ui/card.ts`), coloured by the site's own
kernel on every jumper's shape, drawn ahead of time by the site's own
code - so nothing is sent anywhere to make a link, and nothing is kept for
one: the link is the design. Without the link maker, GitHub Pages answers
a design's address with the page all the same (`404.html`, a copy of it),
which a person's browser opens as ever; but under a 404, which whatever
reads the link for a preview may take for no page at all. How the link maker draws a card in a
few milliseconds, and how to bake its shapes again and deploy it after a
change to how a jumper is knitted, laid out or drawn, are in
`share/README.md`.

"Send a note", on the design page and a knit's page, opens a short form
(`src/ui/SendNote.tsx`) whose note Web3Forms sends on by email to the
address its access key was made for, with the link to the design or the
knit if the box is left ticked. The address is never in the site, only the
key (`src/ui/note.ts`), which is no secret: it sends to that one inbox and
nowhere else. It is the same key as Jumpers which look like space's, so
both sites' notes come to one inbox, each with its site's name in its
subject ("A note about Jumpers which look like Earth"), and share the
number of notes Web3Forms sends in a month. While the site is worked on,
`VITE_NOTE_KEY` sends its notes with another key instead; with no key at
all there is no form.

## Deploying

`.github/workflows/deploy.yml` builds and publishes to GitHub Pages on every
push to `main`, the default branch, with the repository's Pages source set
to "GitHub Actions". The build is for the root of its own domain: a
design's address is a path, so the page finds what it fetches from the
root (`vite.config.ts`), and `https://lox352.github.io/jumpers-which-look-like-earth/`
sends a visit on to the domain. For the domain: a DNS CNAME from
`jumpers.whichlooklike.earth` to `lox352.github.io`, proxied by
Cloudflare, so that the link maker can answer a design's address (its
routes are in `share/wrangler.toml`), then the domain entered under
Settings, Pages, "Custom domain" (a workflow-published site takes it from
there, not from a CNAME file). Cloudflare's SSL is "Full", which takes
GitHub's certificate as it is, renewed or not: GitHub may not renew it for
a domain that no longer points at GitHub itself. The shapes in `public/` are asked for
with a hash of them all (`shapeAt` in `src/ui/address.ts`), so Cloudflare
and a browser can keep them as long as they like and a new settle still
reaches the page the moment it is deployed. The link maker is deployed on
its own (`share/README.md`).

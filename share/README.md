# The link maker

Links to designs that show the design wherever they are posted. A
Cloudflare Worker of its own, apart from the site, and in front of it at
each design's address.

A design's address on the site is the design, after the site's own -
`https://jumpers.whichlooklike.earth/raglan/m/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/4/i/rib`
(`src/ui/address.ts` at the top) - and Copy link gives it. Cloudflare
stands in front of GitHub Pages for the site, and sends each such address
here, and nothing else of the site's (`routes` in `wrangler.toml`):

- At a design's address on the site: the site's own page, fetched from it
  as it is asked for, with the design's name, a line about it, its card and
  its address in place of the site's own preview - from `<!-- preview -->`
  to its end, in the page's head (`withPreview` in `src/parts.ts`) - for
  WhatsApp, iMessage, Slack, a feed, whatever reads the link for a preview.
  A person is given the same page, and the site opens on the design. A
  design it cannot read is given the site's own preview. Should the site's
  page not come, or anything else go wrong here, GitHub Pages answers the
  address itself: the same page (its `404.html`), which a person's browser
  opens as ever, but under a 404, which whatever reads the link for a
  preview may take for no page at all.
- `share.whichlooklike.earth/card/<the design>.jpg`: its card, 1200 × 630,
  drawn from the address as it is asked for. One card for each jumper
  (`cardOf` in `src/design.ts`): the address leaves out the yarns' names
  and the tension, which the card does not show.
- `share.whichlooklike.earth/<design>`, a link made here before the site's
  own address was the design's: sent on to it.

Nothing is stored for a link: the link is the design.

## How a card is drawn

The card is the site's own (`src/ui/card.ts`): the jumper from the front on
the site's paper, under a stripe of its yarns. The site draws it with
three.js; here it is coloured instead, in a few milliseconds:

1. **Baked** (`bake/bake.mjs`, `bake/bake.ts`): each of the 96 shapes - three
   constructions, eight sizes, two necks, two directions, at the site's own
   tension - knitted, laid on the Earth by each of its six maps as the site
   lays it (`src/earth/mapped.ts`: each piece's foot on Antarctica), and drawn
   by the site's own code in a browser: three times, its stitches white,
   black and numbered, so that each pixel says which stitch it shows and
   how that stitch is lit there. A jumper at another tension is drawn
   on the shape at the site's tension: the same jumper, its stitches a little
   larger or smaller, which a card cannot show.
2. **Packed** (`bake/pack.py`): each pixel's light kept as one of 51 shades
   (the same for every shape), so that a card's palette - the paper's, the
   stripe's, and each yarn in every shade and at the jumper's edge - fits
   256 colours, and each pixel is its stitch and a shade. Two files a shape
   and map. `<shape>/<map>.card`, 1 to 1.4 MB, is all a card in four yarns
   reads: the direction on the Earth of each stitch the card shows or that
   is in a rib - about half of them - the ribs, and the pixels of each
   16 × 16 block the jumper is in, each a place in the block's own table of
   stitches and a shade. `<shape>/<map>.rest`, 0.35 to 0.9 MB, is what only
   two yarns a round reads, its rule going through every stitch: the other
   stitches' directions, the rounds, and the stitch each is worked into.
3. **Encoded** (`bake/encode.mjs`): the card's ground, the same on every
   card, coded as JPEG ahead of time, block by block, by the kernel itself,
   into `data/`, with the palette's makings and the globe's four maps, each
   also on a cube's faces for the shortcut below. Its version, a hash of all
   of it, names the folder in R2 the shapes are kept under, so a card is
   never drawn from shapes packed for another palette.
4. **Drawn** (`src/card.ts`, `kernel.wasm`): each stitch's yarn worked out
   by the site's own rules - the Earth turned by the design's turn, read
   off the globe's map, each rib one yarn, two yarns a round if asked - and
   each block of the card the jumper or the stripe is in coded from its
   pixels' yarns and shades, straight to JPEG; the rest of the card is the
   ground, copied. `kernel.wasm` is the site's kernel (`kernel/` at the
   top, in Rust), built for the link maker with the card's JPEG and with
   SIMD (`kernel/build.sh`): a rule changed there is changed for the site
   and its cards alike, with nothing to bake again.

   Most stitches are far from a coast, so the kernel takes a shortcut: the
   globe on a cube's six faces, 256 texels along each edge, each texel the
   yarn of every cell any of its points could be looked up in, or none
   where it has more than one (`cube_of` in `bake/pack.py`). Four stitches
   at a time, it finds each one's texel and takes its yarn from there, and
   works out the stitch's cell as the site does only where the texel has no
   one yarn: about a fifth of them, near a coast. The yarns are the same -
   on 643 million stitches, every shape and map turned many ways, and in
   `card.test.ts` wherever the yarn could change - and a card is drawn
   about 15 percent sooner.

The card it draws is the site's own to within the JPEG's own losses: on
20 designs of every kind, drawn by the site and by the link maker, 1.5
levels in 255 apart on average, 3 over the jumper, the edges between
colours a little sharper - and not a stitch of another yarn. At another
tension a card is 2.3 apart: the same jumper and Earth, the stitches finer
or coarser. `design.test.ts` holds the Worker to the site: every kind of
link read as the site reads it, with the same words and the same map; and
`card.test.ts` the shortcut to the site's own rule.

The card shows the jumper from the front only, as the site's own does:
half the pixels to code, and, in four yarns, half the stitches to read, and
a card that a chat cropping it square still shows the whole jumper on.

What it bakes must stay the site's card: the camera is Stage's snapshot's,
the lights the stage's and the layout drawCard's. The bake lays each map by
the site's own step (`mapped` in `src/earth/mapped.ts`), so a change there
reaches the cards without a change here. Change any of them, or how a jumper
is knitted, laid out or mapped, and bake again:

```sh
node share/bake/bake.mjs /tmp/bake                  # six minutes or so; a shape already baked is kept
python3 share/bake/pack.py /tmp/bake /tmp/packed    # a minute
node share/bake/encode.mjs /tmp/packed              # into share/data
share/bake/upload.sh /tmp/packed                    # into R2, under the new version; a minute
node share/deploy.mjs                               # the Worker, and its routes failing open
```

`upload.sh` and `deploy.mjs` need `CLOUDFLARE_ACCOUNT_ID` and
`CLOUDFLARE_API_TOKEN`. Upload before deploying: the Worker draws from its
own version's folder only. The last version's folder can go once the new
one is live (`npx wrangler r2 object delete`, or from the dashboard).

Deploy with `deploy.mjs`, after any change here, not with `npx wrangler
deploy` alone: each deploy sets the routes in front of the site afresh,
failing closed - past the free plan's 100,000 requests in a day, a
design's address would be Cloudflare's error page - and `wrangler.toml`
cannot say otherwise, so `deploy.mjs` sets them to fail open after it: a
design's address then goes on to the site, as if the Worker were not
there.

## How long it takes

The free plan gives a Worker 10 ms of CPU time a request. A card takes 1.6
ms of a laptop's in four yarns - each stitch's yarn 0.6 ms, coding the JPEG
1 - and 2.4 in two yarns a round. On Cloudflare, whose CPUs take two or
three times as long, a card's request takes about 6 ms at the median in
four yarns and 8 in two, where it took 12 to 14 with both views, one file,
and no shortcut. Measured part by part on a copy of the Worker:

- reading the shape from R2 and copying it in, about 0.3 ms a file and 1
  ms a MB: 1.3 ms in four yarns, which read one file, and 2.2 in two, which
  read both;
- drawing the card, about 3.7 ms in four yarns and 5 in two;
- the edge's cache, looking the card up first and keeping it after, about
  0.8 ms: the price of a card asked for again costing next to nothing.

Over 10 ms are a sixth of the cards in two yarns a round on the largest
shapes, and the first card a new copy of the Worker draws, 11 to 13 ms:
most of that is Cloudflare setting up the copy's R2 and cache the first
time they are used, which nothing can do ahead. A copy draws many cards,
and keeps the last six shapes it read in memory, and the last three rests:
a card on one of those reads nothing. Their room is taken and written as
the copy starts, as memory the kernel has only just been given is slow to
write the first time.

The kernel was C until it became the site's own (`../kernel`). On the same
150 designs, from two Workers alike but for it, the Rust one's cards then took
13.2 ms of CPU on average and the C one's 13.9, give or take 0.5. On a
laptop Rust's dye and JPEG are a little slower - 2 or 3 percent - and its
two yarns a round much quicker: 0.04 to 0.06 ms, to the 0.16 to 0.31 of
the C's older rule, a round at a time.

V8 compiles WebAssembly at first to run soon and only later, once it has
run a while, to run fast. So the Worker draws a made-up card as it starts
(`warmUp` in `src/card.ts`): by the time the first card's shape has come
from R2, the fast code is there. That took a copy's first card from about
25 ms of CPU to about 17, and the rest of the above to 11 to 13.

Each card is kept at Cloudflare's edge after it is drawn, under the
version, and for a week wherever it is fetched. No more than 60 cards a
minute are drawn for any one visitor (`wrangler.toml`); past that, and if
anything goes wrong, a card's address sends the site's own card instead.

Each request is logged with the CPU time it took (Workers Logs, on in
`wrangler.toml`): in the dashboard, or through the API's
`workers/observability/telemetry/query`.

## Working on it

```sh
cd share
npx wrangler r2 object put jumpers-share-earth/earth/<version>/<shape>/<map>.card --file <packed>/<shape>/<map>.card --local
npx wrangler r2 object put jumpers-share-earth/earth/<version>/<shape>/<map>.rest --file <packed>/<shape>/<map>.rest --local
npx wrangler dev --local        # a shape missing locally is drawn on the default shape
npx tsc -p .                    # types, against types.d.ts
```

In front of the site, as on Cloudflare: build it and run `npm run preview`
at the top (port 4173), then here

```sh
npx wrangler dev --local --var SITE:http://localhost:4173 --local-upstream localhost:4173
```

and open a design's address at port 8787: anything else of the site's
passes through to it.

The tests (`design.test.ts`, `card.test.ts`, `parts.test.ts`) run with the
site's own: `npm test` at the top.

# The link maker

`share.whichlooklike.earth`: links to designs that show the design wherever
they are posted. A Cloudflare Worker of its own, apart from the site.

The site keeps a design after the `#` in its address, which nothing reading
a link for its preview ever sees, so every link to the site looks the same.
Copy link gives this instead: the same design after a `/`, which it can read.

- `/<design>` (for instance `/raglan/m/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/4/i/rib`):
  a page with the design's name, a line about it and its card, for the
  preview, and a script that sends a person straight on to the design on the
  site. A program reading the page for a preview - WhatsApp, iMessage,
  Slack, a feed (`isReader` in `src/parts.ts`) - is given the page without
  the script, so that whatever it runs, it stays on the page and its card,
  and does not follow the link through to the site's own picture.
- `/card/<the design>.jpg`: its card, 1200 × 630, drawn from the address as
  it is asked for. One card for each jumper (`cardOf` in `src/design.ts`):
  the address leaves out the yarns' names and the tension, which the card
  does not show.

Nothing is stored for a link: the link is the design, as the site's own
address is.

## How a card is drawn

The card is the site's own (`src/ui/card.ts`): the jumper from the front and
the back on the site's paper, under a stripe of its yarns. The site draws
it with three.js; here it is coloured instead, in a few milliseconds:

1. **Baked** (`bake/bake.mjs`, `bake/bake.ts`): each of the 96 shapes - three
   constructions, eight sizes, two necks, two directions, at the site's own
   tension - knitted, laid on the Earth by each of its six maps as the site
   lays it (`src/earth/mapped.ts`: each piece's foot on Antarctica), and drawn
   by the site's own code in a browser: each view three times, its stitches
   white, black and numbered, so that each pixel says which stitch it shows
   and how that stitch is lit there. A jumper at another tension is drawn
   on the shape at the site's tension: the same jumper, its stitches a little
   larger or smaller, which a card cannot show.
2. **Packed** (`bake/pack.py`): each pixel's light kept as one of 51 shades
   (the same for every shape), so that a card's palette - the paper's, the
   stripe's, and each yarn in every shade and at the jumper's edge - fits
   256 colours, and each pixel is its stitch and a shade. One file a shape
   and map, `<shape>/<map>.card`, 2 to 3 MB: each stitch's direction on the
   Earth, the ribs and rounds and the stitch each is worked into, and the
   pixels of each 16 × 16 block the jumper is in, each a place in the
   block's own table of stitches and a shade.
3. **Encoded** (`bake/encode.mjs`): the card's ground, the same on every
   card, coded as JPEG ahead of time, block by block, by the kernel itself,
   into `data/`, with the palette's makings and the globe's four maps. Its
   version, a hash of all of it, names the folder in R2 the shapes are kept
   under, so a card is never drawn from shapes packed for another palette.
4. **Drawn** (`src/card.ts`, `kernel.wasm`): each stitch's yarn worked out
   by the site's own rules - the Earth turned by the design's turn, read
   off the globe's map, each rib one yarn, two yarns a round if asked - and
   each block of the card the jumper or the stripe is in coded from its
   pixels' yarns and shades, straight to JPEG; the rest of the card is the
   ground, copied. `kernel.wasm` is the site's kernel (`kernel/` at the
   top, in Rust), built for the link maker with the card's JPEG and with
   SIMD (`kernel/build.sh`): a rule changed there is changed for the site
   and its cards alike, with nothing to bake again.

The card it draws is the site's own to within the JPEG's own losses: on
average 2.2 levels in 255 apart, only the edges between colours a little
sharper. `design.test.ts` holds the Worker to the site: every kind of link
read as the site reads it, with the same words and the same map.

What it bakes must stay the site's card: the camera is Stage's snapshot's,
the lights the stage's and the layout drawCard's. The bake lays each map by
the site's own step (`mapped` in `src/earth/mapped.ts`), so a change there
reaches the cards without a change here. Change any of them, or how a jumper
is knitted, laid out or mapped, and bake again:

```sh
node share/bake/bake.mjs /tmp/bake                  # an hour or so; a shape already baked is kept
python3 share/bake/pack.py /tmp/bake /tmp/packed    # a minute
node share/bake/encode.mjs /tmp/packed              # into share/data
share/bake/upload.sh /tmp/packed                    # into R2, under the new version; a minute
cd share && npx wrangler deploy
```

`upload.sh` and `wrangler` need `CLOUDFLARE_ACCOUNT_ID` and
`CLOUDFLARE_API_TOKEN`. Upload before deploying: the Worker draws from its
own version's folder only. The last version's folder can go once the new
one is live (`npx wrangler r2 object delete`, or from the dashboard).

## How long it takes

The free plan gives a Worker 10 ms of CPU time a request. A card takes 3
to 3.7 ms of a laptop's, by its size: each stitch's yarn 1 to 1.7 ms, the
ribs' 0.05, two yarns a round, if chosen, another 0.04 to 0.06, and coding
the JPEG 1.7 to 1.9 ms. On Cloudflare a card's request takes 12 to 14 ms at
the median, reading its shape from R2 (one file, 2 to 3 MB) and copying it
in included - more than the 10, which Cloudflare has so far let it take. A
copy of the Worker draws many cards, and keeps the last six shapes it read
in memory: a card on one of those took 6 to 10 ms. But most links are on
shapes a copy has not read lately.

The kernel was C until it became the site's own (`../kernel`). On the same
150 designs, from two Workers alike but for it, the Rust one's cards took
13.2 ms of CPU on average and the C one's 13.9, give or take 0.5. On a
laptop Rust's dye and JPEG are a little slower - 2 or 3 percent - and its
two yarns a round much quicker: 0.04 to 0.06 ms, to the 0.16 to 0.31 of
the C's older rule, a round at a time.

V8 compiles WebAssembly at first to run soon and only later, once it has
run a while, to run fast. So the Worker draws a made-up card as it starts
(`warmUp` in `src/card.ts`): by the time the first card's shape has come
from R2, the fast code is there. That took a copy's first card from about
25 ms of CPU to about 17.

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
npx wrangler dev --local        # a shape missing locally is drawn on the default shape
npx tsc -p .                    # types, against types.d.ts
```

The tests (`design.test.ts`, `parts.test.ts`) run with the site's own:
`npm test` at the top.

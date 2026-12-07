# The kernel

The site's slow loops, in Rust, compiled to WebAssembly: each stitch's yarn
for an Earth (`src/dye.rs`), each rib in one yarn (`src/ribs.rs`), two yarns
a round (`src/two.rs`), and the fitted maps' solvers (`src/solve.rs`); and
for the page, a frame of a drag all at once - its yarns, the counts and the
colours drawn (`src/paint.rs`) - and the knitting's mesh (`src/mesh.rs`).
The page, its knitting worker, the tests
and the link maker's cards all run these, so each rule is written once,
here; the TypeScript that calls it
(`src/kernel/kernel.ts`, `src/earth/dye.ts`, `share/src/card.ts`) only lays
out what it reads in the module's memory and reads back what it writes.

It is built twice, from the same source:

- for the site, `src/kernel/kernel.wasm`: with the solvers, the painter
  and the mesh (the `maps` feature), without SIMD;
- for the link maker, `share/kernel.wasm`: with what only its cards need
  (the `card` feature) - their JPEG (`src/jpeg.rs`); a way into each rule
  from the runs its shapes' files keep their stitches as (`dyeRuns`,
  `oneYarnARibRuns`, `twoARoundRuns`); and a shortcut for each stitch's
  yarn, by the globe on a cube's faces, four stitches at a time
  (`dyeCube`, `dyeRunsCube`) - and with SIMD, which the shortcut and the
  JPEG's DCT use and every Worker has; without the solvers.

## Changing it

```sh
kernel/build.sh
```

rebuilds both: `src/kernel/kernel.wasm`, which the page and its worker
fetch as they load (`src/kernel/site.ts`), and `share/kernel.wasm`, which
the link maker is deployed with. Both are kept in
the repository, so the site and the link maker build without Rust: run the
script after any change here and commit what it writes, then deploy the
link maker too (`share/README.md`), so its cards keep to the site's rules.
It needs rustup: `rust-toolchain.toml` names the Rust it is built with,
which rustup fetches, with the WebAssembly target, the first time, and the
same Rust gives the same bytes.

The module imports nothing and, for the site, uses only what every browser
the site runs in has: no SIMD, which Safari has only from 16.4.

The site's is one file, named for its bytes as the site is built, so it is
downloaded once, and again only when it changes: the worker fetches it
from the cache the page's fetch left it in, rather than each having it
built into its script. `index.html` preloads it (`vite.config.ts`), so the
page fetches it alongside its script, not once the script has run; the
page waits for it before anything on it runs, the worker as each message
comes, and the tests read it from the repository.

## The same as the TypeScript

Each function but two yarns a round was ported from the TypeScript it
replaced with the same sums in the same order, and gives the same bytes: the
same yarn for every stitch of every baked shape and map, and, as ported, the
same fitted maps to the last bit, the solvers' steps included. Rust neither fuses a
multiply and an add nor reorders floating point, so a change that keeps the
order keeps that; summing in another order - in parallel, say - changes the
maps' last bits. The even map's solver was then made quicker so - a step
went over the matrix once for both its systems, the longitude's and the
height's, each sum as it was - and then replaced, a map two to three times
quicker: its systems, the same matrix in every round of its fit, are solved
exactly, by the matrix's Cholesky factor (L D L^T), made once, in place of
sixty steps of conjugate gradients a round, which stopped short. The
factor's unknowns are eliminated in an order nested dissection finds from
where the stitches hang, which keeps it to a few dozen entries a stitch.
That changes the map to where the old one was heading: the old one, its
steps taken on to a thousand a round, is the new one. On most jumpers under
3% of the stitches take another yarn, half of them under 1.2%; on five with
a ribbed neck, where the old steps stopped furthest short, 4-10%, near the
neck, where the map comes out a little less even and a little more
stretched than the old one (`src/kernel/solve.test.ts` checks the solver
against the same systems solved densely).
The conformal map's was replaced, a map three to four times
quicker: conjugate gradients on the normal equations, preconditioned by
SSOR, in place of conjugate gradients on A itself. It stops where that
did, the gradient a millionth of where it started, at the same fit to
within that, but by other sums, so not to the last bit: a direction moves
a ten-thousandth of a degree or so, a hundredth at the most, which tips a
few stitches of a jumper, out of tens of thousands, onto the yarn next to
the one they had. On most jumpers the map is nearer than it was to the fit
itself, solved as far as it goes (`src/kernel/solve.test.ts` checks the
solver against the old way, taken as far as it goes). Two yarns a round
was ported so too, then made simpler and
quicker (see its notes, and the README's); it now reads the stitches a
round at a time, and eight yarns at a time, and gives the same yarns as it
did a stitch at a time, for every baked shape, on Earths turned every way
and on made-up yarns and links. The card's JPEG was ported so
from the C the link maker had before, and codes every card to the same
bytes. The shortcut gives dye's yarns: its cube map has each cell's yarn in
every texel the cell could be looked up in, and a stitch whose texel has
more than one is worked out as dye works it out. On 643 million stitches,
every baked shape and map turned many ways, not one differed;
`share/card.test.ts` checks it wherever the yarn could change.

The page's painter and mesh were ported so too, from the TypeScript
and three.js they replaced: the same yarns, counts and colours, the same
stitch matrices, backing and normals (three.js's `computeVertexNormals`,
sum for sum, and V8's `Math.hypot`), to the last bit, on every construction
checked (`src/kernel/page.test.ts`). The backing's colour is the one thing
worked out elsewhere: its stitch's, darker, by its shader on the GPU, in
single precision, so it can be a last bit off the double sum it was.

## Where the line is

The kernel takes the loops over every stitch that run on numbers fixed by
a knit and are slow in TypeScript for its objects rather than its sums: the
rules that colour it, the solvers, the mesh - three.js's vectors, one made
for every sum - and a frame's colours. What the GPU can do is left to it: the
backing behind each stitch is an instance of a quad drawn in its stitch's
colour, read from the same buffer as the stitches' own, so a frame works out
and sends three numbers a stitch, not three for each of a quad's six corners
as well.
A plain loop over typed arrays is not: V8 compiles it about as well, and the
pose's ropes, ported, were no quicker (about 110 ms a 4XL either way), so
they stay in TypeScript, with the engine - worked out now only for a jumper
without settled surfaces to lay it by: where they fail to load, or leave a
stitch without a place, which none of the site's do. The knitting itself -
the engine, the pattern, the charts, how a jumper is laid out and mapped -
stays in TypeScript, where it is worked on: it is a graph of stitches and
rules that changes often, and runs once a knit, not once a frame. What a
frame reads is copied into the kernel's memory once, when the knit or its
map changes (`yarnPainter`, `colourPainter`), so that a frame hands over
only the Earth's turn and the yarns' colours.

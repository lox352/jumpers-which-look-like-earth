# The kernel

The site's slow loops, in Rust, compiled to WebAssembly: each stitch's yarn
for an Earth (`src/dye.rs`), each rib in one yarn (`src/ribs.rs`), two yarns
a round (`src/two.rs`), and the fitted maps' solvers (`src/solve.rs`). The
page, its knitting worker, the tests and the link maker's cards all run
these, so each rule is written once, here; the TypeScript that calls it
(`src/kernel/kernel.ts`, `src/earth/dye.ts`, `share/src/card.ts`) only lays
out what it reads in the module's memory and reads back what it writes.

It is built twice, from the same source:

- for the site, `src/kernel/wasm.ts`: with the solvers (the `maps`
  feature), without SIMD;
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

rebuilds both: `src/kernel/wasm.ts`, the module's bytes in base64, which
the page compiles as it loads (`src/kernel/site.ts`), and
`share/kernel.wasm`, which the link maker is deployed with. Both are kept in
the repository, so the site and the link maker build without Rust: run the
script after any change here and commit what it writes, then deploy the
link maker too (`share/README.md`), so its cards keep to the site's rules.
It needs rustup: `rust-toolchain.toml` names the Rust it is built with,
which rustup fetches, with the WebAssembly target, the first time, and the
same Rust gives the same bytes.

The module imports nothing and, for the site, uses only what every browser
the site runs in has: no SIMD, which Safari has only from 16.4.

## The same as the TypeScript

Each function but two yarns a round was ported from the TypeScript it
replaced with the same sums in the same order, and gives the same bytes: the
same yarn for every stitch of every baked shape and map, and the same fitted
maps to the last bit, the solvers' steps included. Rust neither fuses a
multiply and an add nor reorders floating point, so a change that keeps the
order keeps that; summing in another order - in parallel, say - changes the
maps' last bits. Two yarns a round was ported so too, then made simpler and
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

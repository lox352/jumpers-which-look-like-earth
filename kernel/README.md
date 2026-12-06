# The kernel

The site's slow loops, in Rust, compiled to WebAssembly: each stitch's yarn
for an Earth (`src/dye.rs`), each rib in one yarn (`src/ribs.rs`), two yarns
a round (`src/two.rs`), and the fitted maps' solvers (`src/solve.rs`). The
page, its knitting worker and the tests all run the same module, so each
rule is written once, here; the TypeScript that calls it
(`src/kernel/kernel.ts`, `src/earth/dye.ts`) only lays out what it reads in
the module's memory and reads back what it writes.

## Changing it

```sh
kernel/build.sh
```

rebuilds `src/kernel/wasm.ts`, the module's bytes in base64, which the page
compiles as it loads (`src/kernel/site.ts`). It is kept in the repository, so
the site and its deploy build without Rust: run the script after any change
here and commit what it writes. It needs rustup: `rust-toolchain.toml` names
the Rust it is built with, which rustup fetches, with the WebAssembly target,
the first time, and the same Rust gives the same bytes.

The module imports nothing and uses only what every browser the site runs in
has: no SIMD, which Safari has only from 16.4.

## The same as the TypeScript

Each function but two yarns a round was ported from the TypeScript it
replaced with the same sums in the same order, and gives the same bytes: the
same yarn for every stitch of every baked shape and map, and the same fitted
maps to the last bit, the solvers' steps included. Rust neither fuses a
multiply and an add nor reorders floating point, so a change that keeps the
order keeps that; summing in another order - in parallel, say - changes the
maps' last bits. Two yarns a round was ported so too, then made simpler and
quicker (see its notes, and the README's).

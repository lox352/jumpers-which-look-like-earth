#!/bin/sh
# Builds the kernel (kernel/src, Rust) to WebAssembly, twice:
#   - for the site: src/kernel/wasm.ts, its bytes in base64, for the page, its workers and the tests to compile as they
#     load; without SIMD, which Safari has only from 16.4;
#   - for the link maker: share/kernel.wasm, with the `card` feature - the card's JPEG, and its shapes' compact parts
#     unpacked - and SIMD, which every Worker has; without the fitted maps' solvers.
# Both are kept in the repository, so the site and the link maker build without Rust: run this after changing
# kernel/src, and commit what it writes. rust-toolchain.toml names the Rust it is built with, which rustup fetches,
# with the target, the first time; the same Rust gives the same bytes.
set -e
cd "$(dirname "$0")"
cargo build --release --quiet
# Its own flags, in place of .cargo/config.toml's, and its own target directory, so neither build undoes the other's.
RUSTFLAGS="-C target-feature=+bulk-memory,+nontrapping-fptoint,+simd128" \
  cargo build --release --quiet --no-default-features --features card --target-dir target/card
cp target/card/wasm32-unknown-unknown/release/kernel.wasm ../share/kernel.wasm
node -e '
const fs = require("fs");
const bytes = fs.readFileSync("target/wasm32-unknown-unknown/release/kernel.wasm");
fs.writeFileSync("../src/kernel/wasm.ts", "// Built by kernel/build.sh from kernel/src: the kernel, as WebAssembly, in base64. Not to be edited.\nexport default \"" + bytes.toString("base64") + "\";\n");
// The link maker keeps the cards it draws under this, with the shapes'"'"' version: a card drawn by other rules is another card.
const card = fs.readFileSync("../share/kernel.wasm");
const version = require("crypto").createHash("sha256").update(card).digest("hex").slice(0, 12);
fs.writeFileSync("../share/kernel.json", JSON.stringify({ version }) + "\n");
console.log("kernel", bytes.length, "bytes; the link maker'"'"'s", card.length, "bytes, version", version);
'

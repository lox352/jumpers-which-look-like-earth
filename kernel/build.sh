#!/bin/sh
# Builds the kernel (kernel/src, Rust) to WebAssembly: src/kernel/wasm.ts, its bytes in base64, for the page, its
# workers and the tests to compile as they load. Kept in the repository, so the site builds without Rust: run this
# after changing kernel/src, and commit what it writes. rust-toolchain.toml names the Rust it is built with, which
# rustup fetches, with the target, the first time; the same Rust gives the same bytes.
set -e
cd "$(dirname "$0")"
cargo build --release --quiet
node -e '
const fs = require("fs");
const bytes = fs.readFileSync("target/wasm32-unknown-unknown/release/kernel.wasm");
fs.writeFileSync("../src/kernel/wasm.ts", "// Built by kernel/build.sh from kernel/src: the kernel, as WebAssembly, in base64. Not to be edited.\nexport default \"" + bytes.toString("base64") + "\";\n");
console.log("kernel", bytes.length, "bytes");
'

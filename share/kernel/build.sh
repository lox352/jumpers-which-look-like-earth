#!/bin/sh
# Builds card.wasm, the link maker's kernel, from card.c (with jpeg.c and tables.h): clang with the wasm32 target, no libc.
cd "$(dirname "$0")" && clang --target=wasm32 -O3 -nostdlib -fno-builtin -mbulk-memory -mnontrapping-fptoint -msimd128 \
  -Wl,--no-entry $(for f in init dye cellOf ribs twoARound jpegInit ycc encodeMcu encodeCard header heapBase; do printf -- "-Wl,--export=%s " $f; done) \
  -Wl,--initial-memory=16777216 -Wl,--max-memory=134217728 -o card.wasm card.c

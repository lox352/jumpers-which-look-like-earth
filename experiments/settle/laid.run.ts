import { it } from "vitest";
import { readFileSync, writeFileSync } from "fs";
import { defaultTension, knit, type Construction } from "../../src/design/grade";
import { unpackWorn, wornPositions } from "../../src/design/worn";

// Each jumper as the page lays it, off its packed surfaces: to measure as the settled ones are (creases.run).
it("lays each jumper as the page does", () => {
  const cm = 10 / defaultTension.stitchesPer10cm / 2;
  for (const spec of (process.env.LIST ?? "public/worn:fitted:laid-now").split(",")) {
    const [dir, construction, name] = spec.split(":");
    const k = knit({ construction: construction as Construction, size: "m", tension: defaultTension }).knitted.knitting;
    const b = readFileSync(`${dir}/${construction}-m.bin`);
    const worn = unpackWorn(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    const laid = wornPositions(k, worn, cm, new Float32Array(k.stitches.length * 3));
    writeFileSync(`experiments/settle/out/${name}-${construction}.f32`, Float32Array.from(laid, (v) => v * cm));
  }
});

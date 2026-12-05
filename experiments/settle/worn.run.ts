import { it } from "vitest";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { constructions, defaultTension, knit, sizes, type Construction } from "../../src/design/grade";
import { packWorn, unpackWorn, wornPositions } from "../../src/design/worn";
import { isFabric } from "../../src/knitting/pattern/Stitch";

const out = "experiments/settle/out";
// From the settled jumpers, for the site - or, trying something, from others, to look at.
const as = process.env.AS ?? "settled";
const site = process.env.SITE ?? "public/worn";

/** Each settled jumper as the site shows it: its pieces' surfaces, packed (see src/design/worn). */
it("packs every settled jumper for the site", () => {
  mkdirSync(site, { recursive: true });
  for (const { id: construction } of constructions) {
    for (const [{ id: size }, neck] of sizes.flatMap((s) => [[s, "rib"], [s, "plain"]] as const)) {
      const necked = neck === "plain" ? "-plain" : "";
      const path = `${out}/${as}-${construction}${size === "m" ? "" : `-${size}`}${necked}.f32`;
      if (!existsSync(path)) continue;
      const b = readFileSync(path);
      const cm = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
      const { knitted } = knit({ construction: construction as Construction, size, tension: defaultTension, neck });
      const k = knitted.knitting;
      if (cm.length !== k.stitches.length * 3) throw new Error(`${path} is for another knitting: ${cm.length / 3} stitches, not ${k.stitches.length}`);
      const packed = packWorn(k, cm);
      writeFileSync(`${site}/${construction}-${size}${necked}.bin`, new Uint8Array(packed));
      // How far each stitch comes out from where it settled, read back off the surfaces.
      const back = wornPositions(k, unpackWorn(packed), 1, new Float32Array(cm.length));
      const errs: number[] = [];
      k.stitches.forEach((s, id) => {
        if (isFabric(s)) errs.push(Math.hypot(back[id * 3] - cm[id * 3], back[id * 3 + 1] - cm[id * 3 + 1], back[id * 3 + 2] - cm[id * 3 + 2]));
      });
      errs.sort((a, c) => a - c);
      const q = (f: number) => errs[Math.floor(f * (errs.length - 1))].toFixed(2);
      console.log(`${construction} ${size}${necked}: ${(packed.byteLength / 1024).toFixed(0)}KB, off by ${q(0.5)}cm median, ${q(0.95)}cm at 95%, ${q(1)}cm at most`);
    }
  }
});

import { it } from "vitest";
import { readFileSync, existsSync } from "fs";
import { defaultTension, knit, type Construction } from "../../src/design/grade";
import { placesOf } from "../../src/design/worn";
import { ribsOf } from "../../src/earth/ribs";

/**
 * How far round the neck, the hem and the cuffs hang, in cm, for settled
 * jumpers side by side: the edge, the middle of the rib, and the round above
 * the rib - to see what pulling the ribs in does.
 *
 *     LIST=fitted:m:settled,fitted:m:trial npx vitest run --config experiments/settle/vitest.config.ts rings.run
 */
it("rings", () => {
  const list = (process.env.LIST ?? "fitted:m:settled,fitted:m:trial").split(",").map((one) => one.split(":"));
  for (const [c0, size, as, neck0] of list) {
    const c = c0 as Construction;
    const neck = (neck0 ?? "rib") as "rib" | "plain";
    const file = `experiments/settle/out/${as}-${c}${size === "m" ? "" : "-" + size}${neck === "plain" ? "-plain" : ""}.f32`;
    if (!existsSync(file)) { console.log("no", file); continue; }
    const b = readFileSync(file);
    const x = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    const k = knit({ construction: c, size, tension: defaultTension, neck }).knitted.knitting;
    const { fab, whole } = placesOf(k);
    const n = k.stitches.length;
    const { rib } = ribsOf(k, Int32Array.from({ length: n }, (_, i) => i), n);
    const round = (r: number) => {
      const ids = fab[r];
      let l = 0;
      for (let i = 0; i < ids.length; i++) {
        const [a, q] = [ids[i], ids[(i + 1) % ids.length]];
        l += Math.hypot(x[a * 3] - x[q * 3], x[a * 3 + 1] - x[q * 3 + 1], x[a * 3 + 2] - x[q * 3 + 2]);
      }
      return l;
    };
    const parts: string[] = [];
    for (const piece of [...new Set(k.roundPieces)]) {
      const rs = fab.map((_, r) => r).filter((r) => k.roundPieces[r] === piece && whole[r] && fab[r].length > 2);
      const ribbed = rs.filter((r) => fab[r].every((id) => rib[id] >= 0));
      const edge = piece === "yoke" ? rs[0] : rs[rs.length - 1];
      const mid = ribbed[Math.floor(ribbed.length / 2)];
      const above = piece === "yoke" ? ribbed[ribbed.length - 1] + 1 : ribbed[0] - 1;
      const f = (r: number | undefined) => (r === undefined || !fab[r] ? "-" : round(r).toFixed(1));
      parts.push(`${piece} edge ${f(edge)} midrib ${f(ribbed.length ? mid : undefined)} above ${f(ribbed.length ? above : undefined)}`);
    }
    console.log(`${as} ${c} ${size} ${neck}: ${parts.join(" | ")}`);
  }
});

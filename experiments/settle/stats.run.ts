import { it } from "vitest";
import { readFileSync } from "fs";
import { knit, defaultTension, type Construction } from "../../src/design/grade";
import { isFabric } from "../../src/knitting/pattern/Stitch";
import { directions, type Projection } from "./project";

it("reports each projection's latitudes at the neck, the divide, the hem and the cuffs", () => {
  for (const c of ["round", "fitted", "raglan"] as Construction[]) {
    const { knitted } = knit({ construction: c, size: "m", tension: defaultTension });
    const k = knitted.knitting;
    const b = readFileSync(`experiments/settle/out/settled-${c}.f32`);
    const worn = new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4);
    for (const how of ["conformal-worn", "hung"] as Projection[]) {
      process.env.CONSTRUCTION = c;
      const d = directions(k, worn, how);
      const latOf = (r: number) => {
        const ids = k.rounds[r].filter((id) => isFabric(k.stitches[id]));
        const ls = ids.map((id) => (Math.asin(Math.max(-1, Math.min(1, d[id * 3 + 2]))) * 180) / Math.PI);
        return `${Math.min(...ls).toFixed(0)}..${Math.max(...ls).toFixed(0)}`;
      };
      const P = k.roundPieces;
      console.log(c, how.padEnd(15), "neck", latOf(0), "last yoke", latOf(P.lastIndexOf("yoke")), "body first", latOf(P.indexOf("body")), "hem", latOf(P.lastIndexOf("body")), "cuff", latOf(P.lastIndexOf("sleeve-left")),
        "body mid", latOf(Math.round((P.indexOf("body") + P.lastIndexOf("body")) / 2)));
    }
  }
});

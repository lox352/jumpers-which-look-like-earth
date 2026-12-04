import { it } from "vitest";
import { readFileSync, existsSync } from "fs";
import { defaultTension, knit, type Construction } from "../../src/design/grade";
import { isFabric } from "../../src/knitting/pattern/Stitch";
import { ropesOf } from "../../src/knitting/physics/ropes";

/**
 * How far past its length each rope of a settled jumper is stretched - the
 * settle allows 5 per cent - by kind and by where it is: the cast-on, the
 * rest of the top of the yoke, the yoke, the body, the sleeves.
 *
 *     LIST=fitted:m:settled,fitted:m:trial:plain npx vitest run --config experiments/settle/vitest.config.ts stretch.run
 */
it("stretch", () => {
  const list = (process.env.LIST ?? "fitted:m:settled").split(",").map((one) => one.split(":"));
  for (const [c0, size, as, neck0] of list) {
    const neck = (neck0 ?? "rib") as "rib" | "plain";
    const file = `experiments/settle/out/${as}-${c0}${size === "m" ? "" : "-" + size}${neck === "plain" ? "-plain" : ""}.f32`;
    if (!existsSync(file)) { console.log("no", file); continue; }
    const b = readFileSync(file);
    const x = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    const k = knit({ construction: c0 as Construction, size, tension: defaultTension, neck }).knitted.knitting;
    const cm = 10 / defaultTension.stitchesPer10cm / 2;
    const ropes = ropesOf(k.stitches, k.roundHeight).filter((r) => isFabric(k.stitches[r.a]) && isFabric(k.stitches[r.b]));
    const roundOf = new Int32Array(k.stitches.length);
    k.rounds.forEach((round, r) => round.forEach((id) => (roundOf[id] = r)));
    const groups: Record<string, number[]> = {};
    for (const r of ropes) {
      const l = Math.hypot(x[r.a * 3] - x[r.b * 3], x[r.a * 3 + 1] - x[r.b * 3 + 1], x[r.a * 3 + 2] - x[r.b * 3 + 2]) / (r.length * cm);
      const ra = roundOf[r.a];
      const piece = k.roundPieces[ra];
      const where = ra === 0 ? "cast-on" : piece === "yoke" && ra < 30 ? "top" : piece.startsWith("sleeve") ? "sleeves" : piece;
      (groups[`${where} ${r.kind}`] ??= []).push(l);
    }
    const line = Object.entries(groups).map(([key, v]) => {
      v.sort((p, q) => p - q);
      const pc = (f: number) => v[Math.floor(f * (v.length - 1))].toFixed(2);
      return `${key.padEnd(18)} n ${String(v.length).padStart(5)}  50% ${pc(0.5)}  90% ${pc(0.9)}  99% ${pc(0.99)}  max ${pc(1)}  over 1.1: ${v.filter((q) => q > 1.1).length}`;
    });
    console.log(`${as} ${c0} ${size} ${neck}\n  ${line.join("\n  ")}`);
  }
});

import { it } from "vitest";
import { readFileSync } from "fs";
import { defaultTension, knit, type Construction } from "../../src/design/grade";
import { ropesOf } from "../../src/knitting/physics/ropes";
import { isFabric } from "../../src/knitting/pattern/Stitch";

// The ropes most stretched in each settled jumper, and of what kind and piece.
it("torn", () => {
  for (const [c, size] of (process.env.LIST ?? "fitted:s,fitted:m").split(",").map((s) => s.split(":"))) {
    const b = readFileSync(process.env.FILE ?? `experiments/settle/out/settled-${c}${size === "m" ? "" : "-" + size}.f32`);
    const x = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    const k = knit({ construction: c as Construction, size, tension: defaultTension }).knitted.knitting;
    const piece: string[] = [];
    k.rounds.forEach((round, r) => round.forEach((id) => (piece[id] = k.roundPieces[r])));
    const cm = 10 / 28 / 2;
    const ropes = ropesOf(k.stitches, k.roundHeight).filter((r) => isFabric(k.stitches[r.a]) && isFabric(k.stitches[r.b]));
    const s = ropes.map((r) => ({ r, s: Math.hypot(x[r.a * 3] - x[r.b * 3], x[r.a * 3 + 1] - x[r.b * 3 + 1], x[r.a * 3 + 2] - x[r.b * 3 + 2]) / (r.length * cm) }));
    s.sort((p, q) => q.s - p.s);
    const over = s.filter((o) => o.s > 2).length;
    console.log(c, size, "ropes over twice their length:", over, s.slice(0, 4).map((o) => `${o.r.kind} ${piece[o.r.a]}-${piece[o.r.b]} x${o.s.toFixed(1)}`).join("; "));
    // The stretched ones, by kind and pieces.
    const by: Record<string, number> = {};
    for (const o of s) if (o.s > 2) by[`${o.r.kind} ${piece[o.r.a]}-${piece[o.r.b]}`] = (by[`${o.r.kind} ${piece[o.r.a]}-${piece[o.r.b]}`] ?? 0) + 1;
    console.log("  ", JSON.stringify(by));
  }
});

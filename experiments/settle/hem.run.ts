import { it } from "vitest";
import { readFileSync, statSync } from "fs";
import { defaultTension, knit, type Construction } from "../../src/design/grade";
import { placesOf } from "../../src/design/worn";

it("hem", () => {
  const list = (process.env.LIST ?? "raglan:m,raglan:l,raglan:xl,fitted:l,round:l,fitted:m,round:m").split(",").map((one) => one.split(":"));
  for (const [c0, size, given] of list) {
    const c = c0 as Construction;
    const file = given ?? `experiments/settle/out/settled-${c}${size === "m" ? "" : "-" + size}.f32`;
    const b = readFileSync(file);
    const cm = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    const k = knit({ construction: c, size, tension: defaultTension }).knitted.knitting;
    const { fab, whole } = placesOf(k);
    const body = fab.map((_, r) => r).filter((r) => k.roundPieces[r] === "body" && whole[r] && fab[r].length > 2);
    const ids = fab[body[body.length - 3]];
    // The hem's height by quarter: front, wearer's left, back, wearer's right.
    const q: Record<string, number[]> = { front: [], left: [], back: [], right: [] };
    for (const id of ids) {
      const [x, y, z] = [cm[id * 3], cm[id * 3 + 1], cm[id * 3 + 2]];
      const a = Math.atan2(x, z) * 180 / Math.PI;
      const key = Math.abs(a) < 45 ? "front" : Math.abs(a) > 135 ? "back" : a > 0 ? "left" : "right";
      q[key].push(y);
    }
    const mean = (v: number[]) => (v.reduce((s, x) => s + x, 0) / v.length).toFixed(1);
    console.log(c, size, statSync(file).mtime.toISOString().slice(11, 16), Object.entries(q).map(([key, v]) => `${key} ${mean(v)}`).join("  "));
  }
});

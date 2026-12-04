import { it } from "vitest";
import { existsSync, readFileSync, writeFileSync } from "fs";
import { knit, defaultTension, sizes, constructions, type Construction } from "../../src/design/grade";
import { isFabric, worksInto } from "../../src/knitting/pattern/Stitch";
import { adjacentStitchDistance } from "../../src/knitting/constants";
import { fabricOf } from "../../src/earth/fabric";
import type { Hang } from "../../src/earth/meridians";

/**
 * How each settled jumper hangs, as the site needs it (src/earth/hangs.json):
 * at evenly spaced places down each piece, how much longer or shorter than
 * as knitted it came out up its columns and round its rounds.
 */
const out = "experiments/settle/out";
const N = 16;

/** Samples averaged at the nearest of N evenly spaced places, gaps filled from either side, then smoothed a little. */
const profile = (samples: [number, number][]): number[] => {
  const sum = new Float64Array(N);
  const count = new Float64Array(N);
  for (const [t, v] of samples) {
    const j = Math.round(Math.max(0, Math.min(1, t)) * (N - 1));
    sum[j] += v;
    count[j]++;
  }
  const v = Array.from(sum, (s, j) => (count[j] ? s / count[j] : NaN));
  fillGaps(v);
  return smooth(v, false);
};
const fillGaps = (v: number[]) => {
  const known = v.map((x, i) => (Number.isFinite(x) ? i : -1)).filter((i) => i >= 0);
  if (!known.length) return v.fill(1);
  for (let i = 0; i < v.length; i++) {
    if (Number.isFinite(v[i])) continue;
    const lo = [...known].reverse().find((j) => j < i);
    const hi = known.find((j) => j > i);
    v[i] = lo === undefined ? v[hi!] : hi === undefined ? v[lo] : v[lo] + ((v[hi] - v[lo]) * (i - lo)) / (hi - lo);
  }
};
const smooth = (v: number[], round: boolean): number[] =>
  v.map((x, i) => {
    const a = round ? v[(i - 1 + v.length) % v.length] : v[Math.max(0, i - 1)];
    const b = round ? v[(i + 1) % v.length] : v[Math.min(v.length - 1, i + 1)];
    return (a + 2 * x + b) / 4;
  });
const r3 = (x: number) => Math.round(x * 1000) / 1000;

it("measures how each jumper hangs", () => {
  const all: Record<string, Record<string, Hang>> = {};
  for (const { id: construction } of constructions) {
    for (const { id: size } of sizes) {
      const path = `${out}/settled-${construction}${size === "m" ? "" : `-${size}`}.f32`;
      if (!existsSync(path)) continue;
      const b = readFileSync(path);
      const worn = new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4);
      const { knitted } = knit({ construction: construction as Construction, size, tension: defaultTension });
      const k = knitted.knitting;
      const { stitches, rounds, roundPieces, roundKinds, roundHeight } = k;
      const cm = 10 / defaultTension.stitchesPer10cm / adjacentStitchDistance;
      const f = fabricOf(k);
      const at = (id: number) => [worn[id * 3], worn[id * 3 + 1], worn[id * 3 + 2]];
      const dist = (a: number, c: number) => Math.hypot(...at(a).map((v, i) => v - at(c)[i]));
      const fab = rounds.map((round) => round.filter((id) => isFabric(stitches[id])));
      const place = new Float64Array(rounds.length);
      const byPiece = new Map<string, number[]>();
      rounds.forEach((_, r) => fab[r].length && byPiece.set(roundPieces[r], [...(byPiece.get(roundPieces[r]) ?? []), r]));
      byPiece.forEach((list) => list.forEach((r, i) => (place[r] = i / (list.length - 1))));
      const kind = (r: number) => (roundPieces[r] === "yoke" ? "yoke" : roundPieces[r] === "body" ? "body" : "sleeve");

      const rise: Record<string, [number, number][]> = { yoke: [], body: [], sleeve: [] };
      const yokeRise: [number, number][][] = Array.from({ length: N }, () => []);
      const round: Record<string, [number, number][]> = { yoke: [], body: [], sleeve: [] };
      rounds.forEach((_, r) => {
        if (!fab[r].length) return;
        const which = kind(r);
        for (const id of fab[r]) {
          const parents = worksInto(stitches[id]).filter((p) => isFabric(stitches[p]));
          if (!parents.length) continue;
          const ratio = parents.reduce((a, p) => a + dist(id, p), 0) / parents.length / ((stitches[id].rise ?? roundHeight) * cm);
          if (!(ratio > 0.2 && ratio < 5)) continue;
          if (which === "yoke") {
            const lon = f.lon[f.index[id]];
            const col = Math.floor(((lon + 180) / 360) * N) % N;
            yokeRise[col].push([place[r], ratio]);
          } else rise[which].push([place[r], ratio]);
        }
        if ((roundKinds[r] ?? "round") !== "round") return;
        const c = [0, 0, 0];
        for (const id of fab[r]) at(id).forEach((v, a) => (c[a] += v / fab[r].length));
        const wornLength = (2 * Math.PI * fab[r].reduce((a, id) => a + Math.hypot(...at(id).map((v, i) => v - c[i])), 0)) / fab[r].length;
        const knittedLength = fab[r].reduce((a, id) => a + (stitches[id].width ?? adjacentStitchDistance), 0) * cm;
        round[which].push([place[r], wornLength / knittedLength]);
      });
      // The yoke's rise: each longitude's profile, then smoothed round the yoke too.
      const cols = yokeRise.map(profile);
      const rows = Array.from({ length: N }, (_, t) => smooth(cols.map((col) => col[t]), true).map(r3));
      const hang: Hang = {
        yokeRise: rows,
        yokeRound: profile(round.yoke).map(r3),
        bodyRise: profile(rise.body).map(r3),
        bodyRound: profile(round.body).map(r3),
        sleeveRise: profile(rise.sleeve).map(r3),
        sleeveRound: profile(round.sleeve).map(r3),
      };
      (all[construction] ??= {})[size] = hang;
      const mean = (v: number[]) => (v.reduce((a, b) => a + b, 0) / v.length).toFixed(2);
      console.log(construction, size, "yoke rise", mean(rows.flat()), "round", mean(hang.yokeRound), "body rise", mean(hang.bodyRise), "round", mean(hang.bodyRound), "sleeve rise", mean(hang.sleeveRise), "round", mean(hang.sleeveRound));
    }
  }
  writeFileSync("src/earth/hangs.json", JSON.stringify(all));
});

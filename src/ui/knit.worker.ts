/// <reference lib="webworker" />
import { knit, type Choice } from "../design/grade";
import { fabricOf } from "../earth/fabric";
import { hangFor } from "../earth/meridians";
import { adjacentStitchDistance } from "../knitting/constants";
import { pose } from "../knitting/physics/pose";
import { unpackWorn, wornPositions, type Worn } from "../design/worn";
import { isFabric, worksInto } from "../knitting/pattern/Stitch";
import { ribsOf } from "../earth/ribs";
import { fromPoint } from "../earth/even";
import { garmentOf, type Garment } from "../earth/garment";
import { fittedMap, type Fitted } from "../earth/maps";
import type { Knitted, SpreadReply } from "./knitted";

/**
 * Knits a choice and lays it out, off the page's thread: the knitting
 * (Sweat Shop's engine), where each stitch is on the globe (earth/fabric),
 * and the jumper blocked out in space with its arms held out (the pose). Half
 * a second for a medium; done again only when the counts change.
 */
/** The surfaces of each jumper as worn, fetched once each. */
const worns = new Map<string, Promise<Worn | undefined>>();
const fetchWorn = (base: string, name: string) => {
  let one = worns.get(name);
  if (!one) {
    one = fetch(new URL(`worn/${name}.bin`, base))
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then(unpackWorn)
      .catch(() => undefined);
    worns.set(name, one);
  }
  return one;
};
/** The last jumper knitted and laid out, kept for laying the Earth on it when asked. */
let last: { key: string; laid: ReturnType<typeof knit> & { fabric: ReturnType<typeof fabricOf>; positions: Float32Array; worn: boolean; cmPerUnit: number } } | undefined;
const laidOut = async (choice: Choice, base: string) => {
  const key = JSON.stringify(choice);
  if (last?.key === key) return last.laid;
  // A plain neck settled as its own jumper; the ribbed one's surfaces if not.
  const name = `${choice.construction}-${choice.size}`;
  const worn = (choice.neck === "plain" && (await fetchWorn(base, `${name}-plain`))) || (await fetchWorn(base, name));
  const made = knit(choice);
  const { knitting } = made.knitted;
  // Each stitch's place on the globe by the site's first conformal map, laid as the jumper hangs when worn: see earth/fabric and earth/meridians.
  const cmPerUnit = 10 / choice.tension.stitchesPer10cm / adjacentStitchDistance;
  const fabric = fabricOf(knitting, cmPerUnit, hangFor(choice.construction, choice.size));
  // As it hangs on a body, where the jumper has been settled on one: else blocked flat, its arms out.
  const posed = pose(knitting, { armAngle: 8 }).positions;
  const positions = worn ? wornPositions(knitting, worn, cmPerUnit, posed) : posed;
  const laid = { ...made, fabric, positions, worn: !!worn, cmPerUnit };
  last = { key, laid };
  return laid;
};

/** Where each fabric stitch is, three numbers a stitch, and the middle of the trunk level with the underarms. */
const placesOf = (laid: Awaited<ReturnType<typeof laidOut>>) => {
  const { fabric, positions } = laid;
  const { stitches, rounds, roundPieces } = laid.knitted.knitting;
  const at = new Float32Array(fabric.ids.length * 3);
  fabric.ids.forEach((id, i) => at.set(positions.subarray(id * 3, id * 3 + 3), i * 3));
  const divide = rounds[roundPieces.indexOf("body")].filter((id) => isFabric(stitches[id]));
  const centre: [number, number, number] = [0, 0, 0];
  for (const id of divide) for (let a = 0; a < 3; a++) centre[a] += positions[id * 3 + a] / divide.length;
  return { at, centre };
};

const post = (message: Knitted | SpreadReply | { id: number; error: string }, transfer: Transferable[] = []) =>
  (self as unknown as Worker).postMessage(message, transfer);

/** A tension coarse enough to work a fitted map out on quickly, and carry back: see earth/maps. */
const COARSE = { stitchesPer10cm: 16, roundsPer10cm: 18 };

/** A jumper laid out as the space site's maps read it: see earth/garment. */
const garmentOfLaid = (laid: Awaited<ReturnType<typeof laidOut>>, choice: Choice): Garment => {
  const { knitting } = laid.knitted;
  const { rib } = ribsOf(knitting, laid.fabric.index, laid.fabric.ids.length);
  return garmentOf(knitting, laid.fabric.index, rib, laid.fabric.lon, laid.positions, 10 / choice.tension.stitchesPer10cm, 10 / choice.tension.roundsPer10cm);
};

/** The last fitted maps worked out, by choice and kind: changing back and forth is then instant. */
const maps = new Map<string, { seam: Float32Array; folded: Float32Array }>();

/** A fitted projection, for a choice: see earth/maps. A second or two, so it reports how far it has got. */
const spread = async (id: number, choice: Choice, base: string, kind: Fitted) => {
  try {
    const key = `${kind} ${JSON.stringify(choice)}`;
    let found = maps.get(key);
    if (!found) {
      const laid = await laidOut(choice, base);
      const g = garmentOfLaid(laid, choice);
      const coarseChoice = { ...choice, tension: COARSE };
      const coarse = garmentOfLaid(await laidOut(coarseChoice, base), coarseChoice);
      // The fine one again, the last laid out, for the next ask.
      await laidOut(choice, base);
      found = fittedMap(kind, g, coarse, laid.fabric.ids.length, (progress) => post({ id, spread: true, progress }));
      if (maps.size > 6) maps.clear();
      maps.set(key, found);
    }
    const seam = found.seam.slice(), folded = found.folded.slice();
    post({ id, spread: true, seam, folded }, [seam.buffer, folded.buffer]);
  } catch (error) {
    post({ id, spread: true, error: String(error) });
  }
};

self.onmessage = async (event: MessageEvent<{ id: number; choice: Choice; base: string; spread?: Fitted }>) => {
  const { id, choice, base } = event.data;
  if (event.data.spread) return spread(id, choice, base, event.data.spread);
  try {
    const laid = await laidOut(choice, base);
    const { knitted, counts, fabric, positions, worn } = laid;
    const { knitting } = knitted;
    const n = fabric.ids.length;
    const { stitches, rounds, roundPieces, roundKinds } = knitting;

    // Each stitch's place and its way round and up the fabric, for drawing it as a stitch.
    const at = new Float32Array(n * 3);
    const across = new Float32Array(n * 3);
    const up = new Float32Array(n * 3);
    // Each stitch's row and column in its piece's chart: rounds from the seam, stitches from the seam.
    const row = new Int32Array(n);
    const column = new Int32Array(n);
    // Each stitch's place round its round, from 0 at the start to 1 at the end: a short row's, over the stitches it is worked into.
    const place = new Float32Array(n);
    // Each stitch's next along its round (-1 at a short row's end), and what it is worked into (-1 for none): the backing between the stitches.
    const next = new Int32Array(n).fill(-1);
    const below = new Int32Array(n).fill(-1);
    const roundWidth: number[] = [];
    let whole = 0;
    const roundLength: number[] = [];
    const roundRow: number[] = [];
    const rowsOf: Record<string, number> = {};
    rounds.forEach((round, r) => {
      const fab = round.filter((s) => isFabric(stitches[s]));
      roundLength.push(fab.length);
      const piece = roundPieces[r];
      roundRow.push(fab.length ? (rowsOf[piece] = (rowsOf[piece] ?? 0) + 1) - 1 : -1);
      const isWhole = (roundKinds[r] ?? "round") === "round";
      if (isWhole && fab.length) whole = fab.length;
      roundWidth.push(isWhole ? fab.length : whole);
      fab.forEach((s, c) => {
        const i = fabric.index[s];
        row[i] = roundRow[r];
        const parentBelow = worksInto(stitches[s]).find((p) => fabric.index[p] >= 0);
        if (parentBelow !== undefined) below[i] = fabric.index[parentBelow];
        if (isWhole ? fab.length > 2 : c + 1 < fab.length) next[i] = fabric.index[fab[(c + 1) % fab.length]];
        column[i] = isWhole || parentBelow === undefined ? c : column[fabric.index[parentBelow]];
        place[i] = (column[i] + 0.5) / (isWhole ? fab.length : whole);
        const prev = fab[(c - 1 + fab.length) % fab.length];
        const after = fab[(c + 1) % fab.length];
        // Along the round: from the stitch before to the one after - or, where a short row turns, to the nearer of them alone.
        const gap = (q: number) => Math.hypot(...[0, 1, 2].map((k) => positions[q * 3 + k] - positions[s * 3 + k]));
        const [gp, gn] = [gap(prev), gap(after)];
        const near = Math.min(gp, gn) * 2.5;
        for (let k = 0; k < 3; k++) {
          at[i * 3 + k] = positions[s * 3 + k];
          const p = positions[s * 3 + k];
          across[i * 3 + k] =
            fab.length <= 2 ? 0 : gp < near && gn < near ? positions[after * 3 + k] - positions[prev * 3 + k] : 2 * (gn <= gp ? positions[after * 3 + k] - p : p - positions[prev * 3 + k]);
        }
        // A short row worked back, wrong side facing, runs the other way round: turned to run as the round below does, so
        // that the stitch faces out of the jumper, not into it, and is not drawn dark as the inside is.
        const j = below[i];
        if (!isWhole && j >= 0) {
          let dot = 0;
          for (let k = 0; k < 3; k++) dot += across[i * 3 + k] * across[j * 3 + k];
          if (dot < 0) for (let k = 0; k < 3; k++) across[i * 3 + k] = -across[i * 3 + k];
        }
        // Up the fabric: from this stitch to what it is worked into. A stitch worked into nothing - cast on, or made
        // between two - is given its up below, not the way to the stitch it links to, which is its neighbour round
        // the round: a V stood along its round, spiking out of the fabric with its backing.
        if (parentBelow !== undefined) for (let k = 0; k < 3; k++) up[i * 3 + k] = positions[parentBelow * 3 + k] - positions[s * 3 + k];
      });
      // A stitch made between two stands as the nearest stitch round its round that is worked into one.
      if (r > 0)
        fab.forEach((s, c) => {
          const i = fabric.index[s];
          if (up[i * 3] || up[i * 3 + 1] || up[i * 3 + 2]) return;
          for (let d = 1; d < fab.length; d++) {
            const j = [fab[(c - d + fab.length) % fab.length], fab[(c + d) % fab.length]].map((q) => fabric.index[q]).find((q) => up[q * 3] || up[q * 3 + 1] || up[q * 3 + 2]);
            if (j === undefined) continue;
            for (let k = 0; k < 3; k++) up[i * 3 + k] = up[j * 3 + k];
            break;
          }
        });
      // A stitch made by an increase is worked into nothing: the backing under it goes down to what the stitch before it is
      // worked into (or after, at the start of a round), else it has a hole, a pale fleck of the body at every increase.
      if (r > 0)
        fab.forEach((s, c) => {
          const i = fabric.index[s];
          for (let d = 1; d < fab.length && below[i] < 0; d++) {
            const q = below[fabric.index[fab[(c - d + fab.length) % fab.length]]];
            const w = below[fabric.index[fab[(c + d) % fab.length]]];
            below[i] = q >= 0 ? q : w;
          }
        });
    });
    // The cast-on, worked into nothing and with nothing round its round that is: up, away from what is worked into it.
    for (let i = 0; i < n; i++) {
      const p = below[i];
      if (p < 0 || up[p * 3] || up[p * 3 + 1] || up[p * 3 + 2]) continue;
      for (let k = 0; k < 3; k++) up[p * 3 + k] = at[p * 3 + k] - at[i * 3 + k];
    }
    const { purl, rib } = ribsOf(knitting, fabric.index, n);
    // From the chest: see earth/even.
    const radial = fromPoint(at, placesOf(laid).centre);
    const result: Knitted = {
      id,
      choice,
      counts,
      roundHeight: knitting.roundHeight,
      radial,
      next,
      below,
      cmPerUnit: laid.cmPerUnit,
      worn,
      fabric: { ids: fabric.ids, dir: fabric.dir, lat: fabric.lat, lon: fabric.lon, round: fabric.round, piece: fabric.piece, rounds: fabric.rounds },
      at,
      across,
      up,
      row,
      column,
      place,
      roundLength,
      roundWidth,
      roundRow,
      roundPieces,
      rows: rowsOf,
      stitchCount: n,
      purl,
      rib,
      built: knitted,
    };
    // Not the fabric's own arrays: the worker keeps the last one, to spread it evenly when asked.
    post(result, [at.buffer, across.buffer, up.buffer, row.buffer, column.buffer, place.buffer, purl.buffer, rib.buffer, radial.buffer, next.buffer, below.buffer]);
  } catch (error) {
    post({ id, error: String(error) });
  }
};

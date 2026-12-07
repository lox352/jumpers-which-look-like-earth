/// <reference lib="webworker" />
import { knit, type Choice } from "../design/grade";
import { fabricOf, type Fabric } from "../earth/fabric";
import { hangFor } from "../earth/meridians";
import { adjacentStitchDistance } from "../knitting/constants";
import { pose } from "../knitting/physics/pose";
import { unpackWorn, wornPositions, type Worn } from "../design/worn";
import { isFabric, worksInto } from "../knitting/pattern/Stitch";
import { ribsOf } from "../earth/ribs";
import { fromPoint } from "../earth/even";
import { garmentOf, type Garment } from "../earth/garment";
import { fittedMap, type Fitted } from "../earth/maps";
import { twinsOf } from "../design/twin";
import { fromTwin } from "../earth/twin";
import type { Knitting } from "../knitting/pattern/knitting";
import type { GraphReply, Knitted, SpreadReply } from "./knitted";

/**
 * Knits a choice and lays it out, off the page's thread: the knitting
 * (Sweat Shop's engine), where each stitch is on the globe (earth/fabric),
 * and the jumper as it hangs when worn, by the surfaces it settled to on a
 * body (design/worn) - blocked out in space with its arms held out (the
 * pose) only where it has none. A quarter of a second for a medium; done
 * again only when the counts change.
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
/** What decides a choice's knitting, as one string. */
const keyOf = (c: Choice) => [c.construction, c.size, `${c.tension.stitchesPer10cm}x${c.tension.roundsPer10cm}`, c.neck ?? "rib", c.direction ?? "top-down"].join("/");

/** A jumper knitted and laid out: where each stitch is, and its place on the globe. */
type Laid = ReturnType<typeof knit> & {
  fabric: Fabric;
  positions: Float32Array;
  worn: boolean;
  cmPerUnit: number;
  /** The middle of the trunk, level with the underarms. */
  centre: [number, number, number];
  /** A bottom-up jumper's twin, knitted top down, and by place in this fabric the place in the twin's whose Earth it takes: see design/twin. */
  twin?: { choice: Choice; fabric: Int32Array };
};

/** The last few jumpers knitted and laid out - a bottom-up one's twin with it - kept for laying the Earth on them when asked. */
const kept = new Map<string, Laid>();
const keep = (key: string, laid: Laid) => {
  kept.delete(key);
  kept.set(key, laid);
  while (kept.size > 3) kept.delete(kept.keys().next().value!);
  return laid;
};

/** The middle of the trunk level with the underarms: of a top-down jumper's dividing round, the body's first. */
const centreOf = (knitting: Knitting, positions: Float32Array): [number, number, number] => {
  const { stitches, rounds, roundPieces } = knitting;
  const divide = rounds[roundPieces.indexOf("body")].filter((id) => isFabric(stitches[id]));
  const centre: [number, number, number] = [0, 0, 0];
  for (const id of divide) for (let a = 0; a < 3; a++) centre[a] += positions[id * 3 + a] / divide.length;
  return centre;
};

/**
 * Where each stitch is as worn: its piece's surface where the stitch is on it (see design/worn). The pose only if the
 * surfaces leave a fabric stitch without a place - for none of the jumpers, at any tension tried - and so not worked
 * out for nothing, two or three tenths of a second a jumper. Nothing reads a step's place but to pass it on: it is
 * where the stitch before it is, as earth/twin puts a step.
 */
const wornOrPosed = (knitting: Knitting, worn: Worn, cmPerUnit: number): Float32Array => {
  const at = wornPositions(knitting, worn, cmPerUnit, new Float32Array(knitting.stitches.length * 3).fill(NaN));
  const placed = (id: number) => Number.isFinite(at[id * 3]) && Number.isFinite(at[id * 3 + 1]) && Number.isFinite(at[id * 3 + 2]);
  if (knitting.stitches.some((stitch, id) => isFabric(stitch) && !placed(id))) return wornPositions(knitting, worn, cmPerUnit, pose(knitting, { armAngle: 8 }).positions);
  for (let id = 0; id < knitting.stitches.length; id++) if (!placed(id)) for (let k = 0; k < 3; k++) at[id * 3 + k] = id > 0 ? at[(id - 1) * 3 + k] : 0;
  return at;
};

const laidOut = async (choice: Choice, base: string): Promise<Laid> => {
  const key = keyOf(choice);
  const found = kept.get(key);
  if (found) return keep(key, found);
  if (choice.direction === "bottom-up") {
    // Where its twin is, with its twin's Earth: the same jumper, knitted top down.
    const twinChoice: Choice = { ...choice, direction: "top-down" };
    const down = await laidOut(twinChoice, base);
    const made = knit(choice);
    const { fabric, positions, twinOf } = fromTwin(twinsOf(made.knitted, down.knitted), made.knitted.knitting, down);
    return keep(key, { ...made, fabric, positions, worn: down.worn, cmPerUnit: down.cmPerUnit, centre: down.centre, twin: { choice: twinChoice, fabric: twinOf } });
  }
  // A plain neck settled as its own jumper; the ribbed one's surfaces if not.
  const name = `${choice.construction}-${choice.size}`;
  const worn = (choice.neck === "plain" && (await fetchWorn(base, `${name}-plain`))) || (await fetchWorn(base, name));
  const made = knit(choice);
  const { knitting } = made.knitted;
  // Each stitch's place on the globe by the site's first conformal map, laid as the jumper hangs when worn: see earth/fabric and earth/meridians.
  const cmPerUnit = 10 / choice.tension.stitchesPer10cm / adjacentStitchDistance;
  const fabric = fabricOf(knitting, cmPerUnit, hangFor(choice.construction, choice.size));
  // As it hangs on a body, where the jumper has been settled on one: else blocked flat, its arms out.
  const positions = worn ? wornOrPosed(knitting, worn, cmPerUnit) : pose(knitting, { armAngle: 8 }).positions;
  return keep(key, { ...made, fabric, positions, worn: !!worn, cmPerUnit, centre: centreOf(knitting, positions) });
};

/** What went wrong, in its own words: an Error's message, without "Error: " before it, which the page wraps again. */
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const post = (message: Knitted | SpreadReply | GraphReply | { id: number; error: string }, transfer: Transferable[] = []) =>
  (self as unknown as Worker).postMessage(message, transfer);

/** A tension coarse enough to work a fitted map out on quickly, and carry back: see earth/maps. */
const COARSE = { stitchesPer10cm: 16, roundsPer10cm: 18 };

/** A jumper laid out as the space site's maps read it: see earth/garment. */
const garmentOfLaid = (laid: Laid, choice: Choice): Garment => {
  const { knitting } = laid.knitted;
  const { rib } = ribsOf(knitting, laid.fabric.index, laid.fabric.ids.length);
  return garmentOf(knitting, laid.fabric.index, rib, laid.fabric.lon, laid.positions, 10 / choice.tension.stitchesPer10cm, 10 / choice.tension.roundsPer10cm);
};

/** The last fitted maps worked out, by choice and kind: changing back and forth is then instant. */
const maps = new Map<string, { seam: Float32Array; folded: Float32Array }>();

/**
 * A fitted map of a choice, cut or folded under the arms: worked out on the
 * jumper as it hangs, or, for one knitted bottom up, its twin's, each
 * stitch's direction its twin's.
 */
const mapOf = async (choice: Choice, base: string, kind: Fitted, onProgress: (fraction: number) => void): Promise<{ seam: Float32Array; folded: Float32Array }> => {
  const key = `${kind} ${keyOf(choice)}`;
  const found = maps.get(key);
  if (found) return found;
  const laid = await laidOut(choice, base);
  let made: { seam: Float32Array; folded: Float32Array };
  if (laid.twin) {
    const { fabric } = laid.twin;
    const twin = await mapOf(laid.twin.choice, base, kind, onProgress);
    const take = (dirs: Float32Array) => {
      const out = new Float32Array(fabric.length * 3);
      fabric.forEach((j, i) => out.set(dirs.subarray(j * 3, j * 3 + 3), i * 3));
      return out;
    };
    made = { seam: take(twin.seam), folded: take(twin.folded) };
  } else {
    const g = garmentOfLaid(laid, choice);
    const coarseChoice = { ...choice, tension: COARSE };
    const coarse = garmentOfLaid(await laidOut(coarseChoice, base), coarseChoice);
    made = fittedMap(kind, g, coarse, laid.fabric.ids.length, onProgress);
  }
  if (maps.size > 6) maps.clear();
  maps.set(key, made);
  return made;
};

/** A fitted projection, for a choice: see earth/maps. A second or two, so it reports how far it has got. */
const spread = async (id: number, choice: Choice, base: string, kind: Fitted) => {
  try {
    const found = await mapOf(choice, base, kind, (progress) => post({ id, spread: true, progress }));
    const seam = found.seam.slice(), folded = found.folded.slice();
    post({ id, spread: true, seam, folded }, [seam.buffer, folded.buffer]);
  } catch (error) {
    post({ id, spread: true, error: messageOf(error) });
  }
};

/**
 * A jumper's knitting itself, every stitch and step, for the charts: asked for by the pages that chart it, not sent with
 * every knit. The one laid out with it, if it is still kept; else knitted afresh, which is all the charts need of it,
 * and not kept - it is not to push out a jumper laid out.
 */
const graph = (id: number, choice: Choice) => {
  try {
    post({ id, graph: true, built: kept.get(keyOf(choice))?.knitted ?? knit(choice).knitted });
  } catch (error) {
    post({ id, graph: true, error: messageOf(error) });
  }
};

self.onmessage = async (event: MessageEvent<{ id: number; choice: Choice; base: string; spread?: Fitted; graph?: true }>) => {
  const { id, choice, base } = event.data;
  if (event.data.spread) return spread(id, choice, base, event.data.spread);
  if (event.data.graph) return graph(id, choice);
  try {
    const laid = await laidOut(choice, base);
    const { knitted, counts, fabric, positions, worn, centre } = laid;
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
    const radial = fromPoint(at, centre);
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
      total: knitted.stitches.length - 1,
    };
    // Not the fabric's own arrays: the worker keeps the last one, to spread it evenly when asked.
    post(result, [at.buffer, across.buffer, up.buffer, row.buffer, column.buffer, place.buffer, purl.buffer, rib.buffer, radial.buffer, next.buffer, below.buffer]);
  } catch (error) {
    post({ id, error: messageOf(error) });
  }
};

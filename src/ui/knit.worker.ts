/// <reference lib="webworker" />
import { knit, type Choice } from "../design/grade";
import { fabricOf } from "../earth/fabric";
import { hangFor } from "../earth/meridians";
import { adjacentStitchDistance } from "../knitting/constants";
import { pose } from "../knitting/physics/pose";
import { unpackWorn, wornPositions, type Worn } from "../design/worn";
import { isFabric, worksInto } from "../knitting/pattern/Stitch";
import { ribsOf } from "../earth/ribs";
import { even, fromPoint, netOf } from "../earth/even";
import type { Knitted, SpreadReply } from "./knitted";

/**
 * Knits a choice and lays it out, off the page's thread: the knitting
 * (Sweat Shop's engine), where each stitch is on the globe (earth/fabric),
 * and the jumper blocked out in space with its arms held out (the pose). Half
 * a second for a medium; done again only when the counts change.
 */
/** The surfaces of each jumper as worn, fetched once each. */
const worns = new Map<string, Promise<Worn | undefined>>();
const wornFor = (base: string, choice: Choice) => {
  const name = `${choice.construction}-${choice.size}`;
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

/** The last jumper knitted and laid out, kept for spreading it evenly when asked. */
let last: { key: string; laid: ReturnType<typeof knit> & { fabric: ReturnType<typeof fabricOf>; positions: Float32Array } } | undefined;
const laidOut = async (choice: Choice, base: string) => {
  const key = JSON.stringify(choice);
  if (last?.key === key) return last.laid;
  const worn = await wornFor(base, choice);
  const made = knit(choice);
  const { knitting } = made.knitted;
  // Laid on the globe as the jumper hangs when worn: see earth/meridians.
  const cmPerUnit = 10 / choice.tension.stitchesPer10cm / adjacentStitchDistance;
  const fabric = fabricOf(knitting, cmPerUnit, hangFor(choice.construction, choice.size));
  // As it hangs on a body, where the jumper has been settled on one: else blocked flat, its arms out.
  const posed = pose(knitting, { armAngle: 8 }).positions;
  const positions = worn ? wornPositions(knitting, worn, cmPerUnit, posed) : posed;
  const laid = { ...made, fabric, positions };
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

/** The even projection, for a choice: see earth/even. A second or two, so it reports how far it has got. */
const spread = async (id: number, choice: Choice, base: string) => {
  try {
    const laid = await laidOut(choice, base);
    const { at, centre } = placesOf(laid);
    const net = netOf(laid.knitted.knitting, laid.fabric.index, laid.fabric.ids.length, 10 / choice.tension.stitchesPer10cm, 10 / choice.tension.roundsPer10cm);
    const dir = even(net, fromPoint(at, centre), { onProgress: (progress) => post({ id, spread: true, progress }) });
    post({ id, spread: true, dir }, [dir.buffer]);
  } catch (error) {
    post({ id, spread: true, error: String(error) });
  }
};

self.onmessage = async (event: MessageEvent<{ id: number; choice: Choice; base: string; spread?: boolean }>) => {
  const { id, choice, base } = event.data;
  if (event.data.spread) return spread(id, choice, base);
  try {
    const laid = await laidOut(choice, base);
    const { knitted, counts, fabric, positions } = laid;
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
        const below = worksInto(stitches[s]).find((p) => fabric.index[p] >= 0);
        column[i] = isWhole || below === undefined ? c : column[fabric.index[below]];
        place[i] = (column[i] + 0.5) / (isWhole ? fab.length : whole);
        const prev = fab[(c - 1 + fab.length) % fab.length];
        const next = fab[(c + 1) % fab.length];
        // Along the round: from the stitch before to the one after - or, where a short row turns, to the nearer of them alone.
        const gap = (q: number) => Math.hypot(...[0, 1, 2].map((k) => positions[q * 3 + k] - positions[s * 3 + k]));
        const [gp, gn] = [gap(prev), gap(next)];
        const near = Math.min(gp, gn) * 2.5;
        for (let k = 0; k < 3; k++) {
          at[i * 3 + k] = positions[s * 3 + k];
          const p = positions[s * 3 + k];
          across[i * 3 + k] =
            fab.length <= 2 ? 0 : gp < near && gn < near ? positions[next * 3 + k] - positions[prev * 3 + k] : 2 * (gn <= gp ? positions[next * 3 + k] - p : p - positions[prev * 3 + k]);
        }
        // A short row worked back, wrong side facing, runs the other way round: turned to run as the round below does, so
        // that the stitch faces out of the jumper, not into it, and is not drawn dark as the inside is.
        const j = below === undefined ? -1 : fabric.index[below];
        if (!isWhole && j >= 0) {
          let dot = 0;
          for (let k = 0; k < 3; k++) dot += across[i * 3 + k] * across[j * 3 + k];
          if (dot < 0) for (let k = 0; k < 3; k++) across[i * 3 + k] = -across[i * 3 + k];
        }
        // Up the fabric: from this stitch to what it is worked into, or the stitch before it.
        const parent = stitches[s].links.find((l) => fabric.index[l] >= 0);
        if (parent !== undefined) for (let k = 0; k < 3; k++) up[i * 3 + k] = positions[parent * 3 + k] - positions[s * 3 + k];
      });
    });
    const { purl, rib } = ribsOf(knitting, fabric.index, n);
    // From the chest: see earth/even.
    const radial = fromPoint(at, placesOf(laid).centre);
    const result: Knitted = {
      id,
      choice,
      counts,
      roundHeight: knitting.roundHeight,
      radial,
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
    post(result, [at.buffer, across.buffer, up.buffer, row.buffer, column.buffer, place.buffer, purl.buffer, rib.buffer, radial.buffer]);
  } catch (error) {
    post({ id, error: String(error) });
  }
};

import type { Choice, Counts } from "../design/grade";
import type { Fabric } from "../earth/fabric";
import type { Fitted } from "../earth/maps";
import type { SweaterStitches } from "../knitting/pattern/knitted";

/**
 * What the page says when a jumper is not knitted: in the grading's own words
 * where the choice is one it cannot knit - at some tensions, a raglan - and as
 * something gone wrong otherwise.
 */
export const notKnitted = (error: string): string =>
  error.startsWith("can't be knitted") ? `This jumper ${error}` : `Something went wrong knitting this: ${error}`;

/** A jumper knitted and laid out, as the worker sends it back. */
export interface Knitted {
  id: number;
  choice: Choice;
  counts: Counts;
  roundHeight: number;
  fabric: Omit<Fabric, "index">;
  /** Each fabric stitch's direction from the middle of the trunk as it hangs, three numbers a stitch: the projection from the chest. */
  radial: Float32Array;
  /** Per fabric stitch: the next along its round (-1 at the end of a short row), and the one it is worked into (-1 for none), by place in the fabric. */
  next: Int32Array;
  below: Int32Array;
  /** Centimetres in one of the knitting's units, which `at` is in. */
  cmPerUnit: number;
  /** Whether it is laid as it hangs on a body (else blocked out, its arms held out). */
  worn: boolean;
  /** Per fabric stitch, three numbers each: where it is, and its way across and up the fabric. */
  at: Float32Array;
  across: Float32Array;
  up: Float32Array;
  /** Per fabric stitch: its row in its piece's chart, and its place in its round from the start - a short row's stitch, the place of what it is worked into. */
  row: Int32Array;
  column: Int32Array;
  /** The same as a fraction of the round, at the middle of the stitch. */
  place: Float32Array;
  /** Per round of the knitting: how many stitches it has, how many the whole round it is part of has, and its row in its piece's chart. */
  roundLength: number[];
  roundWidth: number[];
  roundRow: number[];
  roundPieces: string[];
  /** How many chart rows each piece has. */
  rows: Record<string, number>;
  stitchCount: number;
  /** Per fabric stitch: 1 for a purl, as seen from outside. */
  purl: Uint8Array;
  /** Per fabric stitch: which rib it is in - the neck's, the hem's, a cuff's - or -1. */
  rib: Int32Array;
  /**
   * The knitting's last stitch or step, every one counted from 0: as far as a knit goes. The knitting itself, every
   * stitch and step, is for the charts, and asked for by them alone: see builtInWorker.
   */
  total: number;
}

let worker: Worker | undefined;
let asked = 0;
/**
 * The last knitting the charts asked for, every stitch and step, and once it has come, the knitting itself: so that
 * charts shown again - back at the needles from the jumper so far - are there at once, not asked for again. Let go
 * when another jumper is knitted.
 */
let lastGraph: { key: string; coming: Promise<SweaterStitches>; built?: SweaterStitches } | undefined;

/** Knit a choice in the worker; the latest ask wins. */
export const knitInWorker = (choice: Choice): Promise<Knitted> => {
  worker ??= new Worker(new URL("./knit.worker.ts", import.meta.url), { type: "module" });
  if (lastGraph?.key !== JSON.stringify(choice)) lastGraph = undefined;
  const id = ++asked;
  return new Promise((resolve, reject) => {
    const listen = (event: MessageEvent<Knitted | SpreadReply | GraphReply | { id: number; error: string }>) => {
      if ("spread" in event.data || "graph" in event.data || event.data.id !== id) return;
      worker!.removeEventListener("message", listen);
      if ("error" in event.data) reject(new Error(event.data.error));
      else resolve(event.data);
    };
    worker!.addEventListener("message", listen);
    worker!.postMessage({ id, choice, base: new URL("./", document.baseURI).href });
  });
};

export const isLatest = (k: Knitted) => k.id === asked;

/** What the worker says, laying the Earth on a jumper by a fitted map: how far it has got, then the directions, cut or folded under each arm. */
export type SpreadReply = { id: number; spread: true } & ({ progress: number } | { seam: Float32Array; folded: Float32Array } | { error: string });

let spreads = 0;
/** A fitted projection of a choice, worked out in the worker (see earth/maps); the latest ask wins, and an earlier one never settles. */
export const spreadInWorker = (choice: Choice, kind: Fitted, onProgress: (fraction: number) => void): Promise<{ seam: Float32Array; folded: Float32Array }> => {
  worker ??= new Worker(new URL("./knit.worker.ts", import.meta.url), { type: "module" });
  const id = ++spreads;
  return new Promise((resolve, reject) => {
    const listen = (event: MessageEvent<Knitted | SpreadReply | GraphReply>) => {
      if (!("spread" in event.data) || event.data.id !== id) return;
      if (id !== spreads) return worker!.removeEventListener("message", listen);
      if ("progress" in event.data) return onProgress(event.data.progress);
      worker!.removeEventListener("message", listen);
      if ("error" in event.data) reject(new Error(event.data.error));
      else resolve({ seam: event.data.seam, folded: event.data.folded });
    };
    worker!.addEventListener("message", listen);
    worker!.postMessage({ id, choice, base: new URL("./", document.baseURI).href, spread: kind });
  });
};

/** What the worker says, asked for a jumper's knitting itself: every stitch and step, for the charts. */
export type GraphReply = { id: number; graph: true } & ({ built: SweaterStitches } | { error: string });

let graphs = 0;

/**
 * A choice's knitting itself, every stitch and step, for the charts: an object each, 125,000 for a 4XL, a tenth of a
 * second or more to copy from the worker - so not sent with every knit, but asked for by the pages that chart it.
 */
export const builtInWorker = (choice: Choice): Promise<SweaterStitches> => {
  const key = JSON.stringify(choice);
  if (lastGraph?.key === key) return lastGraph.coming;
  worker ??= new Worker(new URL("./knit.worker.ts", import.meta.url), { type: "module" });
  const id = ++graphs;
  const coming = new Promise<SweaterStitches>((resolve, reject) => {
    const listen = (event: MessageEvent<Knitted | SpreadReply | GraphReply>) => {
      if (!("graph" in event.data) || event.data.id !== id) return;
      worker!.removeEventListener("message", listen);
      if ("error" in event.data) reject(new Error(event.data.error));
      else resolve(event.data.built);
    };
    worker!.addEventListener("message", listen);
    worker!.postMessage({ id, choice, base: new URL("./", document.baseURI).href, graph: true });
  });
  const asked: NonNullable<typeof lastGraph> = { key, coming };
  lastGraph = asked;
  coming.then(
    (built) => (asked.built = built),
    () => lastGraph === asked && (lastGraph = undefined),
  );
  return coming;
};

/** A choice's knitting itself, if it is the last asked for and has come: see builtInWorker. */
export const builtKept = (choice: Choice): SweaterStitches | undefined => (lastGraph?.key === JSON.stringify(choice) ? lastGraph.built : undefined);

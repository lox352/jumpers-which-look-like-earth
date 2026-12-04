import type { Choice, Counts } from "../design/grade";
import type { Fabric } from "../earth/fabric";

/** A jumper knitted and laid out, as the worker sends it back. */
export interface Knitted {
  id: number;
  choice: Choice;
  counts: Counts;
  roundHeight: number;
  fabric: Omit<Fabric, "index">;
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
}

let worker: Worker | undefined;
let asked = 0;

/** Knit a choice in the worker; the latest ask wins. */
export const knitInWorker = (choice: Choice): Promise<Knitted> => {
  worker ??= new Worker(new URL("./knit.worker.ts", import.meta.url), { type: "module" });
  const id = ++asked;
  return new Promise((resolve, reject) => {
    const listen = (event: MessageEvent<Knitted | { id: number; error: string }>) => {
      if (event.data.id !== id) return;
      worker!.removeEventListener("message", listen);
      if ("error" in event.data) reject(new Error(event.data.error));
      else resolve(event.data);
    };
    worker!.addEventListener("message", listen);
    worker!.postMessage({ id, choice });
  });
};

export const isLatest = (k: Knitted) => k.id === asked;

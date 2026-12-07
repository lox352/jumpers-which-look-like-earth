import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it, vi } from "vitest";
import { knit, type Choice } from "../design/grade";
import type { GraphReply, Knitted } from "./knitted";

// The worker, run here as a module: its replies caught as it posts them, and the site's files read from public/.
const replies: ((message: unknown) => void)[] = [];
vi.stubGlobal("self", globalThis);
vi.stubGlobal("postMessage", (message: unknown) => replies.shift()?.(message));
vi.stubGlobal("fetch", async (url: URL | string) => {
  const bytes = readFileSync(fileURLToPath(new URL(String(url).replace(/^site:\/\//, "../../public/"), import.meta.url)));
  return { ok: true, status: 200, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
});
await import("./knit.worker");
afterAll(() => vi.unstubAllGlobals());
const ask = <T,>(data: object) =>
  new Promise<T>((resolve) => {
    replies.push(resolve as (message: unknown) => void);
    (globalThis as unknown as { onmessage: (event: { data: object }) => void }).onmessage({ data });
  });

describe("the knitting worker", () => {
  it("sends a knit without the knitting itself, and the knitting itself when the charts ask for it", async () => {
    const choice: Choice = { construction: "round", size: "xs", neck: "rib", direction: "top-down", tension: { stitchesPer10cm: 28, roundsPer10cm: 32 } };
    const knitted = await ask<Knitted>({ id: 1, choice, base: "site://" });
    expect(knitted.stitchCount).toBeGreaterThan(1000);
    expect(knitted.worn).toBe(true);
    // Small enough to send with every knit: typed arrays and a few lists, not the stitches as objects.
    expect(knitted).not.toHaveProperty("built");
    const graph = await ask<GraphReply>({ id: 2, choice, base: "site://", graph: true });
    expect(graph).toMatchObject({ id: 2, graph: true });
    if (!("built" in graph)) throw new Error(graph.error);
    expect(graph.built.stitches.length - 1).toBe(knitted.total);
    expect(graph.built.roundPieces).toEqual(knitted.roundPieces);
    // One not laid out: knitted for the charts alone, as it knits.
    const other: Choice = { ...choice, size: "s", direction: "bottom-up" };
    const alone = await ask<GraphReply>({ id: 3, choice: other, base: "site://", graph: true });
    if (!("built" in alone)) throw new Error(alone.error);
    expect(alone.built.stitches.length).toBe(knit(other).knitted.stitches.length);
  }, 60000);
});

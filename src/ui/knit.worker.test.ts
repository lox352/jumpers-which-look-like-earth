import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it, vi } from "vitest";
import { knit, type Choice } from "../design/grade";
import { unpackWorn, wornPositions } from "../design/worn";
import { pose } from "../knitting/physics/pose";
import type { GraphReply, Knitted } from "./knitted";

// The pose, watched: a jumper laid by the surfaces it settled to is not to work it out.
vi.mock("../knitting/physics/pose", async (original) => {
  const real = await original<typeof import("../knitting/physics/pose")>();
  return { ...real, pose: vi.fn(real.pose) };
});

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

  it("lays a jumper by the surfaces it settled to, without the pose, each stitch where it was laid over the pose", async () => {
    const choice: Choice = { construction: "round", size: "xs", neck: "rib", direction: "top-down", tension: { stitchesPer10cm: 20, roundsPer10cm: 26 } };
    vi.mocked(pose).mockClear();
    const knitted = await ask<Knitted>({ id: 4, choice, base: "site://" });
    expect(knitted.worn).toBe(true);
    expect(pose).not.toHaveBeenCalled();
    // As it was when the pose was worked out first and the surfaces laid over it: the same to the last bit.
    const { knitting } = knit(choice).knitted;
    const bytes = readFileSync(fileURLToPath(new URL("../../public/worn/round-xs.bin", import.meta.url)));
    const worn = unpackWorn(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    const over = wornPositions(knitting, worn, knitted.cmPerUnit, pose(knitting, { armAngle: 8 }).positions);
    const want = new Float32Array(knitted.fabric.ids.length * 3);
    knitted.fabric.ids.forEach((id, i) => want.set(over.subarray(id * 3, id * 3 + 3), i * 3));
    expect(knitted.at).toEqual(want);
  }, 60000);
});

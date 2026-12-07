import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { Choice } from "../design/grade";

// The worker, run here as a module, as in knit.worker.test.ts: its replies caught as it posts them.
const replies: unknown[] = [];
vi.stubGlobal("self", globalThis);
vi.stubGlobal("postMessage", (message: unknown) => replies.push(message));
vi.stubGlobal("fetch", async (url: URL | string) => {
  const bytes = readFileSync(fileURLToPath(new URL(String(url).replace(/^site:\/\//, "../../public/"), import.meta.url)));
  return { ok: true, status: 200, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
});
afterAll(() => vi.unstubAllGlobals());

/**
 * A worker afresh, its kernel as it finds it in a browser: still being fetched as the first messages come, and not
 * there to be called until it has come (src/kernel/site.ts).
 */
const worker = async () => {
  const kernel: { loaded?: () => void; failed?: (error: Error) => void } = {};
  vi.resetModules();
  vi.doMock("../kernel/site", async (original) => {
    const real = await original<typeof import("../kernel/site")>();
    const coming = new Promise<void>((resolve, reject) => Object.assign(kernel, { loaded: resolve, failed: reject }));
    let come = false;
    coming.then(() => (come = true), () => undefined);
    return {
      get kernel() {
        if (!come) throw new Error("the kernel was called before it came");
        return real.kernel;
      },
      ready: () => coming,
    };
  });
  await import("./knit.worker");
  replies.length = 0;
  const send = (data: object) => (globalThis as unknown as { onmessage: (event: { data: object }) => Promise<void> }).onmessage({ data });
  return { send, kernel };
};
const choice: Choice = { construction: "round", size: "xs", neck: "rib", direction: "top-down", tension: { stitchesPer10cm: 28, roundsPer10cm: 32 } };

describe("the knitting worker, its kernel still loading", () => {
  it("answers a knit asked for before the kernel came, once it has", async () => {
    const { send, kernel } = await worker();
    const answered = send({ id: 1, choice, base: "site://" });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(replies).toEqual([]);
    kernel.loaded!();
    await answered;
    expect(replies).toHaveLength(1);
    expect(replies[0]).toMatchObject({ id: 1, stitchCount: expect.any(Number) });
  }, 60000);

  it("says so, rather than never answering, where the kernel did not come", async () => {
    const { send, kernel } = await worker();
    const knitted = send({ id: 2, choice, base: "site://" });
    const spread = send({ id: 3, choice, base: "site://", spread: "even" });
    kernel.failed!(new Error("the kernel's file did not load: 404"));
    await Promise.all([knitted, spread]);
    expect(replies).toEqual([
      { id: 2, error: "the kernel's file did not load: 404" },
      { id: 3, spread: true, error: "the kernel's file did not load: 404" },
    ]);
  });
});

import { kernelOf, type Kernel } from "./kernel";

/**
 * The kernel's module, built by kernel/build.sh: one file, which the page and
 * its worker each fetch, the worker from the cache the page's fetch left it
 * in, so it is downloaded once, not built into the page's script and the
 * worker's both. index.html is given a preload for it as the site is built
 * (vite.config.ts), so the page fetches it alongside its script rather than
 * once the script has run.
 */
const file = new URL("./kernel.wasm", import.meta.url);

type Process = { versions?: { node?: string }; getBuiltinModule?: (id: string) => unknown };
const node = (globalThis as { process?: Process }).process;
if (node?.versions?.node && !node.getBuiltinModule) throw new Error(`the kernel is read in Node 22.3 or later, not ${node.versions.node}`);
/** Node's file system, where this runs in Node - the tests - to read the file in place of fetching it. */
const fs = node?.getBuiltinModule?.("node:fs") as { readFileSync(file: URL): Uint8Array } | undefined;

/** The module, fetched: tried three times, a moment apart, before it is given up. */
const fetched = async (): Promise<WebAssembly.Instance> => {
  for (let attempt = 1; ; attempt++) {
    try {
      const reply = await fetch(file);
      if (!reply.ok) throw new Error(`the kernel's file did not load: ${reply.status}`);
      return (await WebAssembly.instantiate(await reply.arrayBuffer(), {})).instance;
    } catch (error) {
      if (attempt === 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
    }
  }
};

/**
 * The kernel, for the page, its worker and the tests, made as each loads,
 * so that what uses it can call it at once, as it called the TypeScript it
 * replaces: in the tests, at once; on the page, waited for before anything
 * on it runs. In the worker it is not waited for as it loads, as a message
 * sent to it meanwhile could come before it listens for one: the worker
 * waits for `ready()` as each message comes instead.
 */
export let kernel!: Kernel;
if (fs) kernel = kernelOf(new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(file)), {}));

let loading: Promise<void> | undefined;
/** Once `kernel` can be called: fetched as this loads, and fetched again when asked for after that failed. */
export const ready = (): Promise<void> =>
  kernel
    ? Promise.resolve()
    : (loading ??= fetched().then(
        (instance) => {
          kernel = kernelOf(instance);
        },
        (error: unknown) => {
          loading = undefined;
          throw error;
        },
      ));

if (typeof document !== "undefined")
  await ready().catch((error: unknown) => {
    // Nothing on the page runs without it: said so, rather than left blank.
    document.getElementById("root")?.replaceChildren(Object.assign(document.createElement("p"), { textContent: "The page didn't finish loading. Reload it to try again." }));
    throw error;
  });
// In the worker, fetched now, its failure kept for the first message to meet.
else void ready().catch(() => undefined);

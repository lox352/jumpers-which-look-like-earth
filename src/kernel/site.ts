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

/** Node's file system, where this runs in Node - the tests - to read the file in place of fetching it. */
const fs = (globalThis as { process?: { getBuiltinModule?: (id: string) => unknown } }).process?.getBuiltinModule?.("node:fs") as
  | { readFileSync(file: URL): Uint8Array }
  | undefined;

const fetched = async (): Promise<WebAssembly.Instance> => {
  const reply = await fetch(file);
  if (!reply.ok) throw new Error(`the kernel's file did not load: ${reply.status}`);
  return (await WebAssembly.instantiate(await reply.arrayBuffer(), {})).instance;
};

const made: WebAssembly.Instance | Promise<WebAssembly.Instance> = fs
  ? new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(file)), {})
  : fetched();

/**
 * The kernel, for the page, its worker and the tests, made as each loads,
 * so that what uses it can call it at once, as it called the TypeScript it
 * replaces: in the tests, at once; on the page, waited for before anything
 * on it runs. In the worker it is not waited for as it loads, as a message
 * sent to it meanwhile could come before it listens for one: the worker
 * waits for `ready` as each message comes instead.
 */
export let kernel!: Kernel;

if (made instanceof WebAssembly.Instance) kernel = kernelOf(made);

/** Once `kernel` can be called. */
export const ready: Promise<void> =
  made instanceof WebAssembly.Instance
    ? Promise.resolve()
    : made.then((instance) => {
        kernel = kernelOf(instance);
      });

if (typeof document !== "undefined") await ready;

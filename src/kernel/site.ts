import { kernelOf } from "./kernel";
import base64 from "./wasm";

const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

/**
 * The kernel, for the page, its workers and the tests: compiled and made
 * as each loads, from its bytes built into the page - about 50 kB, a
 * millisecond or so - before anything that uses it runs, so that everything
 * can call it at once, as it called the TypeScript it replaces. In a worker
 * or the tests, at once; on the page itself, waited for, as a browser may
 * refuse to compile it there at once (Chrome did, for more than 4 kB, until
 * 2023). Never waited for in a worker: a message sent to it meanwhile could
 * come before it listens for one.
 */
export const kernel = kernelOf(
  typeof document === "undefined" ? new WebAssembly.Instance(new WebAssembly.Module(bytes), {}) : (await WebAssembly.instantiate(bytes, {})).instance,
);

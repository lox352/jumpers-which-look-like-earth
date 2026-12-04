import { it } from "vitest";
import { mkdirSync, readFileSync, writeFileSync } from "fs";
import { sizes } from "../../src/design/grade";

/**
 * The bodies the jumpers were settled on, small enough for the site to show
 * under them (src/ui/body.ts reads them), as the space site's mannequins are:
 * public/bodies/<size>.bin - the counts of vertices and triangles (uint32),
 * each vertex in whole millimetres (int16, x the wearer's left, y up, z the
 * front, the body's frame), padded to four bytes, then the triangles
 * (uint16). Only down to mid-thigh, below any hem.
 *
 *     npx vitest run --config experiments/settle/vitest.config.ts bodies.run
 */
const LOWEST_CM = -85;
it("packs the bodies for the site", () => {
  mkdirSync("public/bodies", { recursive: true });
  for (const { id: size } of sizes) {
    const dir = `experiments/settle/out/body-${size}`;
    const read = (name: string) => readFileSync(`${dir}/${name}`);
    const vb = read("vertices.f32");
    const fb = read("faces.u32");
    const v = new Float32Array(vb.buffer.slice(vb.byteOffset, vb.byteOffset + vb.byteLength));
    const f = new Uint32Array(fb.buffer.slice(fb.byteOffset, fb.byteOffset + fb.byteLength));
    const kept: number[] = [];
    for (let t = 0; t < f.length; t += 3) if ([0, 1, 2].every((c) => v[f[t + c] * 3 + 1] > LOWEST_CM)) kept.push(f[t], f[t + 1], f[t + 2]);
    const index = new Map<number, number>();
    const order: number[] = [];
    const tris = kept.map((old) => {
      if (!index.has(old)) {
        index.set(old, order.length);
        order.push(old);
      }
      return index.get(old)!;
    });
    const nv = order.length;
    const nt = tris.length / 3;
    if (nv > 65535) throw new Error(`${size}: too many vertices for uint16 triangles`);
    const positionBytes = Math.ceil((nv * 6) / 4) * 4;
    const out = new ArrayBuffer(8 + positionBytes + nt * 6);
    new Uint32Array(out, 0, 2).set([nv, nt]);
    new Int16Array(out, 8, nv * 3).set(order.flatMap((o) => [0, 1, 2].map((c) => Math.round(v[o * 3 + c] * 10))));
    new Uint16Array(out, 8 + positionBytes, nt * 3).set(tris);
    writeFileSync(`public/bodies/${size}.bin`, new Uint8Array(out));
    console.log(size, nv, "vertices", nt, "triangles", `${(out.byteLength / 1024).toFixed(0)}KB`);
  }
});

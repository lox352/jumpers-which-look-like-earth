import { it } from "vitest";
import { existsSync, readFileSync } from "fs";
import { knit, defaultTension, type Construction } from "../../src/design/grade";
import { globe, yarnAt } from "../../src/earth/globe";
import { apply, facing, toLatLon, type Vec3 } from "../../src/earth/rotation";
import { writeScene } from "./scene";
import { directions, projections } from "./project";

const which = (process.env.WHICH ?? "round,fitted,raglan").split(",") as Construction[];
const states = (process.env.STATES ?? "settled").split(",");
const out = "experiments/settle/out";
const palette: [number, number, number][] = [[0x52, 0x6b, 0x9b], [0x51, 0x5e, 0x36], [0xf1, 0xf1, 0xe7], [0xbb, 0xa0, 0x80]];
const earth = facing(Number(process.env.LAT ?? 0), Number(process.env.LON ?? 15));

it("writes the scenes", () => {
  const cells = globe();
  for (const construction of which) {
    const { knitted } = knit({ construction, size: "m", tension: defaultTension });
    const k = knitted.knitting;
    process.env.CONSTRUCTION = construction;
    for (const state of states) {
      const path = `${out}/${state}-${construction}.f32`;
      if (!existsSync(path)) continue;
      const b = readFileSync(path);
      const worn = new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4);
      for (const how of projections) {
        const d = directions(k, worn, how);
        writeScene(`${out}/scene-${state}-${construction}-${how}.bin`, k, worn, (id) => {
          const e = apply(earth, [d[id * 3], d[id * 3 + 1], d[id * 3 + 2]] as Vec3);
          const { lat, lon } = toLatLon(e);
          return palette[yarnAt(cells, lat, lon)];
        });
      }
    }
  }
});

import { it } from "vitest";
import { writeFileSync } from "fs";
import { knit, defaultTension, type Construction } from "../../src/design/grade";
import { loadBody, settleOnBody, dressed } from "./dress";

const which = (process.env.WHICH ?? "round,fitted,raglan").split(",") as Construction[];
const seconds = Number(process.env.SECONDS ?? 6);
const out = "experiments/settle/out";

it("settles each jumper on the body", () => {
  const body = loadBody(`${out}/body-m`);
  const cm = 10 / defaultTension.stitchesPer10cm / 2;
  for (const construction of which) {
    const { knitted } = knit({ construction, size: "m", tension: defaultTension });
    const k = knitted.knitting;
    writeFileSync(`${out}/start-${construction}.f32`, dressed(k, body, cm));
    const t0 = Date.now();
    const x = settleOnBody(k, body, cm, {
      seconds,
      onFrame: (f, moved) => {
        if (f % 30 === 29) console.log(`${construction} ${((f + 1) / 60).toFixed(1)}s moved ${(moved * 10).toFixed(3)}mm/frame (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
      },
    });
    writeFileSync(`${out}/settled-${construction}.f32`, x);
  }
});

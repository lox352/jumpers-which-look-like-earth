import { it } from "vitest";
import { writeFileSync } from "fs";
import { knit, defaultTension, type Construction } from "../../src/design/grade";
import { loadBody, settleOnBody, dressed } from "./dress";

const which = (process.env.WHICH ?? "round,fitted,raglan").split(",") as Construction[];
const seconds = Number(process.env.SECONDS ?? 6);
const out = "experiments/settle/out";
const size = process.env.SIZE ?? "m";
// Size M's files have no suffix, as they were first made.
const tag = size === "m" ? "" : `-${size}`;
// What to call the settled jumpers: "settled", the ones the site is made from, unless trying something.
const as = process.env.AS ?? "settled";
// The neck: ribbed, or plain (settled as its own jumper, its short rows straight after the cast-on), written with -plain after the size.
// Not used by the site: settled, a plain neck's front sank onto the chest and its edge stretched to 62cm round from the rib's 55,
// its stitches drawn out to twice their width over the collarbones; the site lays a plain neck on the ribbed jumper instead (design/worn).
const neck = (process.env.NECK ?? "rib") as "rib" | "plain";
const necked = neck === "plain" ? "-plain" : "";

it("settles each jumper on the body", () => {
  const body = loadBody(`${out}/body-${size}`);
  const cm = 10 / defaultTension.stitchesPer10cm / 2;
  for (const construction of which) {
    const { knitted } = knit({ construction, size, tension: defaultTension, neck });
    const k = knitted.knitting;
    writeFileSync(`${out}/start-${construction}${tag}${necked}.f32`, dressed(k, body, cm));
    const t0 = Date.now();
    const x = settleOnBody(k, body, cm, {
      seconds,
      onFrame: (f, moved) => {
        if (f % 30 === 29) console.log(`${construction} ${size}${necked} ${((f + 1) / 60).toFixed(1)}s moved ${(moved * 10).toFixed(3)}mm/frame (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
      },
    });
    writeFileSync(`${out}/${as}-${construction}${tag}${necked}.f32`, x);
  }
});

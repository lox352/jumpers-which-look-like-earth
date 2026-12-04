import { it } from "vitest";
import { writeFileSync } from "fs";
import { defaultTension, knit, type Construction } from "../../src/design/grade";
import { loadBody, dressed } from "./dress";

/**
 * Only puts the jumpers on, without settling them, to look at how they start
 * (stretch.run measures them): written as AS (default "start2").
 *
 *     SIZE=m WHICH=fitted NECK=plain npx vitest run --config experiments/settle/vitest.config.ts dressonly.run
 */
it("dresses", () => {
  const size = process.env.SIZE ?? "m";
  const neck = (process.env.NECK ?? "rib") as "rib" | "plain";
  const body = loadBody(`experiments/settle/out/body-${size}`);
  const cm = 10 / defaultTension.stitchesPer10cm / 2;
  for (const construction of (process.env.WHICH ?? "round,fitted,raglan").split(",") as Construction[]) {
    const k = knit({ construction, size, tension: defaultTension, neck }).knitted.knitting;
    writeFileSync(`experiments/settle/out/${process.env.AS ?? "start2"}-${construction}${size === "m" ? "" : "-" + size}${neck === "plain" ? "-plain" : ""}.f32`, dressed(k, body, cm));
  }
});

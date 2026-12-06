import { useEffect, useMemo, useState } from "react";
import type { Choice } from "../design/grade";
import { dye, oneYarnARib, twoARound, yarnStats } from "../earth/dye";
import { globe, globeWith } from "../earth/globe";
import { ribHoles } from "../earth/ribs";
import { polarTail } from "../earth/tail";
const PROTOTYPE_TAIL: false | { cm: number; smooth: boolean; to?: number } = false;
import { isLatest, knitInWorker, type Knitted, spreadInWorker } from "./knitted";
import { type Design, sleevesOf } from "./state";

/**
 * A design knitted, in the worker, and each stitch given its yarn: the Earth
 * as the design lays it, each rib in one yarn, and kept to two a round if
 * asked. Knitted again only when what is knitted changes - the Earth and the
 * yarns only recolour it. The design page's, and a knit's, where its yarns
 * were not pinned.
 */
export const useKnit = (design: Design) => {
  const [knitted, setKnitted] = useState<Knitted>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string>();
  const { iceCaps, newZealand } = design;
  const cells = useMemo(() => globeWith(globe(), { iceCaps, newZealand }), [iceCaps, newZealand]);

  // Knit again only when what is knitted changes: the Earth and the yarns only recolour it.
  const { construction, neck, direction, size, stitchesPer10cm, roundsPer10cm } = design;
  const choice: Choice = useMemo(
    () => ({ construction, neck, direction, size, tension: { stitchesPer10cm, roundsPer10cm } }),
    [construction, neck, direction, size, stitchesPer10cm, roundsPer10cm],
  );
  useEffect(() => {
    setBusy(true);
    knitInWorker(choice)
      .then((k) => {
        if (!isLatest(k)) return;
        setKnitted(k);
        setError(undefined);
        setBusy(false);
      })
      .catch((e: unknown) => {
        setError(e instanceof Error ? e.message : String(e));
        setBusy(false);
      });
  }, [choice]);

  // A fitted map, when asked: worked out in the worker, a second or two a jumper and map, then kept.
  const [fitted, setFitted] = useState<{ key: string; seam: Float32Array; folded: Float32Array }>();
  const [spreading, setSpreading] = useState<number>();
  const sleeves = sleevesOf(design);
  // The first conformal map is laid with the knitting, at once; the fitted ones are worked out when asked.
  const first = design.projection === "conformal" && sleeves === "sides";
  const kind = design.projection === "radial" || first ? undefined : design.projection;
  const fittedKey = knitted && kind ? `${kind} ${JSON.stringify(knitted.choice)}` : "";
  const fittedReady = !!kind && fitted?.key === fittedKey;
  // Whether the yarns are the design's own - its map laid, not the chest's stand-in while a fitted one is worked out - and so fit to keep.
  const laid = !!knitted && (!kind || fittedReady);
  useEffect(() => {
    if (!kind || !knitted || fittedReady) return;
    let live = true;
    setSpreading(0);
    spreadInWorker(knitted.choice, kind, (f) => live && setSpreading(f))
      .then((map) => live && setFitted({ key: fittedKey, ...map }))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)))
      .finally(() => live && setSpreading(undefined));
    return () => {
      live = false;
    };
  }, [kind, knitted, fittedKey, fittedReady]);

  // Which way each stitch looks, as the projection has it: while a fitted map is worked out, from the chest.
  const mapped = useMemo(() => {
    if (!knitted) return undefined;
    const mapDir = first ? knitted.fabric.dir : fittedReady ? (sleeves === "seam" ? fitted!.seam : fitted!.folded) : knitted.radial;
    const dir = PROTOTYPE_TAIL ? polarTail({ dir: mapDir, piece: knitted.fabric.piece, round: knitted.fabric.round }, knitted.rib, 10 / knitted.choice.tension.roundsPer10cm, PROTOTYPE_TAIL) : mapDir;
    const lat = Float32Array.from({ length: dir.length / 3 }, (_, i) => (Math.asin(Math.max(-1, Math.min(1, dir[i * 3 + 2]))) * 180) / Math.PI);
    return { ...knitted.fabric, dir, lat };
  }, [knitted, first, fittedReady, fitted, sleeves]);

  // Each stitch's yarn: the Earth under it, the neck in the yarn commonest within the Arctic circle (and the evenly spread map's hem within the Antarctic), each other rib in the yarn under most of it and of the hole it goes round, and kept to two a round if asked.
  // The evenly spread map's hem, which stops short of Antarctica, in the yarn commonest within the Antarctic circle, as the neck is within the Arctic's.
  const hemAlone = design.projection === "even";
  const holes = useMemo(() => (knitted && mapped ? ribHoles(mapped, knitted.rib, { hemAlone }) : undefined), [knitted, mapped, hemAlone]);
  const raw = useMemo(
    () =>
      knitted && mapped && holes
        ? oneYarnARib(dye(mapped, design.earth, cells), knitted.rib, undefined, { yarns: dye(holes, design.earth, cells), groups: holes.group, alone: holes.alone })
        : undefined,
    [knitted, mapped, holes, design.earth, cells],
  );
  const yarnOf = useMemo(() => (knitted && raw && design.twoARound ? twoARound(knitted.fabric, raw, knitted) : raw), [knitted, raw, design.twoARound]);
  const stats = useMemo(() => (knitted && raw ? yarnStats(knitted.fabric, raw, yarnOf) : undefined), [knitted, raw, yarnOf]);
  const yarnCounts = useMemo(() => {
    const counts = [0, 0, 0, 0];
    if (yarnOf) for (let i = 0; i < yarnOf.length; i++) counts[yarnOf[i]]++;
    return counts;
  }, [yarnOf]);
  // The neck's latitude and the underarms', in the jumper's frame, for the globe's lines: the first round's and the yoke's last.
  const [neckLat, divideLat] = useMemo(() => {
    if (!knitted || !mapped) return [70, 0];
    const meanOf = (r: number, fallback: number) => {
      let sum = 0;
      let n = 0;
      for (let i = 0; i < mapped.round.length; i++) if (mapped.round[i] === r) [sum, n] = [sum + mapped.lat[i], n + 1];
      return n ? sum / n : fallback;
    };
    return [meanOf(mapped.round[0], 70), meanOf(knitted.roundPieces.lastIndexOf("yoke"), 0)];
  }, [knitted, mapped]);


  return { knitted, busy, error, setError, spreading, laid, mapped, cells, raw, yarnOf, stats, yarnCounts, neckLat, divideLat };
};

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Choice } from "../design/grade";
import { dye, oneYarnARib, twoARound, yarnStats } from "../earth/dye";
import { globe, globeWith } from "../earth/globe";
import { ribHoles } from "../earth/ribs";
import { type Mat3, facing as facingPlace, turned } from "../earth/rotation";
import { testColours } from "../earth/testSphere";
import { ChartPage } from "./ChartPage";
import { Globe } from "./Globe";
import { Panel } from "./Panel";
import { type DragMode, Stage, type View } from "./Stage";
import { type BodyMesh, loadBody } from "./knitting3d";
import { isLatest, knitInWorker, type Knitted, spreadInWorker } from "./knitted";
import { type Design, defaultDesign, fromHash, save, saved, toHash } from "./state";
import { answered, offerOnLoad, permission, whereYouAre } from "./whereYouAre";

type Tab = "jumper" | "charts";

const FRONT_VIEW: View = { right: [0, 1, 0], up: [0, 0, 1], toward: [1, 0, 0] };
const DEG = Math.PI / 180;
const sides = [
  { label: "Front", yaw: 0 },
  { label: "Side", yaw: 90 * DEG },
  { label: "Back", yaw: 180 * DEG },
];

const firstDesign = (): Design => {
  const kept = saved() ?? defaultDesign();
  return location.hash.length > 1 ? fromHash(location.hash, kept) : kept;
};

// Whether to offer to start with where you are: worked out before the page puts its design in the link.
const offerWhere = (() => {
  const kept = saved();
  const link = location.hash.length > 1;
  return offerOnLoad(!link && !kept, !link || (kept !== undefined && location.hash === toHash(kept)));
})();

export function App() {
  const [design, setDesign] = useState<Design>(firstDesign);
  const [tab, setTab] = useState<Tab>("jumper");
  const [mode, setMode] = useState<DragMode>("earth");
  // A touch screen: two fingers to turn the Earth any way, where a mouse has alt-drag.
  const touch = useMemo(() => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches, []);
  const [view, setView] = useState<View>(FRONT_VIEW);
  const [facing, setFacing] = useState({ yaw: 0, pitch: 6 * DEG, at: 0 });
  const [knitted, setKnitted] = useState<Knitted>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string>();
  const [copied, setCopied] = useState(false);
  // The test sphere in the Earth's place: a way of seeing how the map is laid, not part of the design.
  const [testSphere, setTestSphere] = useState(false);
  // The body the jumper was settled on, shown under it unless asked not to.
  const [showBody, setShowBody] = useState(true);
  const [body, setBody] = useState<BodyMesh>();
  useEffect(() => {
    let live = true;
    void loadBody(design.size).then((b) => live && setBody(b));
    return () => {
      live = false;
    };
  }, [design.size]);

  // Where you are, in the middle of the chest, if you say so.
  const [offer, setOffer] = useState(offerWhere);
  const [finding, setFinding] = useState(false);
  const startWhere = useCallback(() => {
    setFinding(true);
    whereYouAre()
      .then(({ lat, lon }) => setDesign((d) => ({ ...d, earth: facingPlace(lat, lon) })))
      .catch(() => {})
      .finally(() => {
        answered();
        setOffer(false);
        setFinding(false);
      });
  }, []);
  const notNow = useCallback(() => {
    answered();
    setOffer(false);
  }, []);
  // Already allowed, there is nothing to ask; refused, nothing to offer.
  useEffect(() => {
    if (!offerWhere) return;
    void permission().then((state) => {
      if (state === "granted") startWhere();
      else if (state === "denied") notNow();
    });
  }, [startWhere, notNow]);
  // The Earth as the design asks for it: with the sea ice at the poles, and with or without New Zealand.
  const { iceCaps, newZealand } = design;
  const cells = useMemo(() => globeWith(globe(), { iceCaps, newZealand }), [iceCaps, newZealand]);

  const change = useCallback((next: Partial<Design>) => setDesign((d) => ({ ...d, ...next })), []);
  const onTurn = useCallback((turn: Mat3) => setDesign((d) => ({ ...d, earth: turned(d.earth, turn) })), []);

  // Knit again only when what is knitted changes: the Earth and the yarns only recolour it.
  const { construction, neck, size, stitchesPer10cm, roundsPer10cm } = design;
  const choice: Choice = useMemo(
    () => ({ construction, neck, size, tension: { stitchesPer10cm, roundsPer10cm } }),
    [construction, neck, size, stitchesPer10cm, roundsPer10cm],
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
        setError(String(e));
        setBusy(false);
      });
  }, [choice]);

  // Spread evenly over the globe, when asked: worked out in the worker, a second or two, once a jumper.
  const [spread, setSpread] = useState<{ key: string; dir: Float32Array }>();
  const [spreading, setSpreading] = useState<number>();
  const knittedKey = knitted ? JSON.stringify(knitted.choice) : "";
  const spreadReady = spread?.key === knittedKey;
  useEffect(() => {
    if (design.projection !== "even" || !knitted || spreadReady) return;
    let live = true;
    setSpreading(0);
    spreadInWorker(knitted.choice, (f) => live && setSpreading(f))
      .then((dir) => live && setSpread({ key: knittedKey, dir }))
      .catch((e: unknown) => live && setError(String(e)))
      .finally(() => live && setSpreading(undefined));
    return () => {
      live = false;
    };
  }, [design.projection, knitted, knittedKey, spreadReady]);

  // Which way each stitch looks, as the projection has it: while the even spread is worked out, from the chest, which it starts from.
  const mapped = useMemo(() => {
    if (!knitted) return undefined;
    const dir = design.projection === "conformal" ? knitted.fabric.dir : design.projection === "even" && spreadReady ? spread!.dir : knitted.radial;
    const lat = Float32Array.from({ length: dir.length / 3 }, (_, i) => (Math.asin(Math.max(-1, Math.min(1, dir[i * 3 + 2]))) * 180) / Math.PI);
    return { ...knitted.fabric, dir, lat };
  }, [knitted, design.projection, spreadReady, spread]);

  // Each stitch's yarn: the Earth under it, each rib in the yarn under most of it and of the hole it goes round, and kept to two a round if asked.
  const holes = useMemo(() => (knitted && mapped ? ribHoles(mapped, knitted.rib) : undefined), [knitted, mapped]);
  const raw = useMemo(
    () =>
      knitted && mapped && holes
        ? oneYarnARib(dye(mapped, design.earth, cells), knitted.rib, undefined, { yarns: dye(holes, design.earth, cells), groups: holes.group })
        : undefined,
    [knitted, mapped, holes, design.earth, cells],
  );
  const colours = useMemo(() => (testSphere && mapped ? testColours(mapped.dir, design.earth) : undefined), [testSphere, mapped, design.earth]);
  const yarnOf = useMemo(() => (knitted && raw && design.twoARound ? twoARound(knitted.fabric, raw) : raw), [knitted, raw, design.twoARound]);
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

  // The design in the link and on the device, a moment after it settles.
  const timer = useRef<number>();
  useEffect(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const hash = toHash(design);
      if (location.hash !== hash) history.replaceState(null, "", hash);
      save(design);
    }, 350);
  }, [design]);
  useEffect(() => {
    const follow = () => setDesign((d) => fromHash(location.hash, d));
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);

  const copyLink = async () => {
    const url = `${location.origin}${location.pathname}${toHash(design)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt("Copy this link", url);
    }
  };

  return (
    <div className="app">
      <div className="stripe" aria-hidden="true">
        {[0, 1, 3, 2].map((i) => (
          <i key={i} style={{ background: design.yarns[i] }} />
        ))}
      </div>
      <header className="top">
        <a className="mark" href="./">
          Jumpers <em>which look like</em> Earth
        </a>
        <nav className="tabs" aria-label="View">
          <button type="button" aria-pressed={tab === "jumper"} onClick={() => setTab("jumper")}>
            Jumper
          </button>
          <button type="button" aria-pressed={tab === "charts"} onClick={() => setTab("charts")}>
            Charts
          </button>
        </nav>
        <button type="button" className="link" onClick={copyLink}>
          {copied ? "Link copied" : "Copy link"}
        </button>
      </header>

      <main className="main">
        <section className="work" aria-label={tab === "jumper" ? "The jumper" : "The charts"}>
          <div className="stage" hidden={tab !== "jumper"}>
            <Stage
              knitted={knitted}
              yarnOf={yarnOf}
              colours={colours}
              palette={design.yarns}
              mode={mode}
              earth={design.earth}
              onTurn={onTurn}
              onView={setView}
              facing={facing}
              body={knitted?.choice.size === design.size ? body : undefined}
              showBody={showBody}
            />
            <p className="hint">
              {mode === "earth"
                ? `Drag the jumper to spin the Earth about its poles${touch ? "; two fingers turn it any way" : ""}`
                : `Drag to walk round the jumper${touch ? "; two fingers move it and pinch to zoom" : ""}`}
              <span>
                {" "}
                · {mode === "earth" ? "alt-drag to turn it any way · shift-drag to walk round" : "shift-drag to spin the Earth"} · right-drag to move it · scroll to
                zoom
              </span>
            </p>
            {offer && (
              <div className="where" role="dialog" aria-labelledby="where-title" aria-describedby="where-why">
                <p id="where-title">
                  <strong>Start with where you are?</strong>
                </p>
                <p id="where-why">
                  Your browser will ask if this page may know where you are. It is used only to turn the Earth so that your place is in the middle of the
                  chest, to the nearest degree, and goes nowhere but into this page - and its link, if you copy it.
                </p>
                <div className="where-buttons">
                  <button type="button" className="primary" onClick={startWhere} disabled={finding}>
                    {finding ? "Finding you…" : "Use where I am"}
                  </button>
                  <button type="button" onClick={notNow} disabled={finding}>
                    Not now
                  </button>
                </div>
              </div>
            )}
            <div className="globe-card">
              <Globe
                cells={cells}
                earth={design.earth}
                view={view}
                palette={design.yarns}
                neckLat={neckLat}
                divideLat={divideLat}
                test={testSphere}
                onTurn={onTurn}
                size={132}
              />
              <p>
                {testSphere ? "The test sphere" : "The Earth"} inside it, from where you are looking. <span className="dash">- -</span> underarms, <span className="ring">—</span> neck,{" "}
                <span className="dot" /> middle of the front.
              </p>
            </div>
            <div className="controls">
              <div className="seg" role="group" aria-label="Look from">
                {sides.map((s) => (
                  <button key={s.label} type="button" onClick={() => setFacing({ yaw: s.yaw, pitch: 6 * DEG, at: Date.now() })}>
                    {s.label}
                  </button>
                ))}
              </div>
              <div className="seg" role="group" aria-label="Dragging">
                <button type="button" aria-pressed={mode === "earth"} onClick={() => setMode("earth")}>
                  Turn Earth
                </button>
                <button type="button" aria-pressed={mode === "jumper"} onClick={() => setMode("jumper")}>
                  Walk round
                </button>
              </div>
              {knitted?.worn && body && (
                <div className="seg" role="group" aria-label="The body">
                  <button type="button" aria-pressed={showBody} onClick={() => setShowBody(!showBody)}>
                    Body
                  </button>
                </div>
              )}
            </div>
            {(busy || error || spreading !== undefined) && (
              <p className={error ? "status error" : "status"}>
                {error
                  ? `Something went wrong knitting this: ${error}`
                  : busy
                    ? "Knitting…"
                    : `Spreading the Earth evenly… ${Math.round((spreading ?? 0) * 100)}%`}
              </p>
            )}
          </div>
          {tab === "charts" && knitted && yarnOf && (
            <ChartPage key={`${knitted.id}`} knitted={knitted} yarnOf={yarnOf} yarns={design.yarns} names={design.yarnNames} />
          )}
          {tab === "charts" && !knitted && <p className="status">{error ? `Something went wrong knitting this: ${error}` : "Knitting…"}</p>}
        </section>
        <Panel design={design} change={change} knitted={knitted} yarnCounts={yarnCounts} stats={stats} testSphere={testSphere} setTestSphere={setTestSphere} />
      </main>
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type Mat3, facing as facingPlace, turned } from "../earth/rotation";
import { testColours } from "../earth/testSphere";
import { ChartPage } from "./ChartPage";
import { Globe } from "./Globe";
import { Panel } from "./Panel";
import { type DragMode, type Snapshot, Stage, type View } from "./Stage";
import { cardWords, drawCard } from "./card";
import { copyWhenMade, linkWithCard } from "./share";
import { type BodyMesh, loadBody } from "./knitting3d";
import { useKnit } from "./useKnit";
import { notKnitted } from "./knitted";
import { CastOn } from "./CastOn";
import { forgetLegacyProgress, legacyProgress } from "./projects";
import { useProjects } from "./useProjects";
import { type Design, defaultDesign, forgetKept, fromHash, toHash } from "./state";
import { permission, whereYouAre } from "./whereYouAre";

type Tab = "jumper" | "charts";

const FRONT_VIEW: View = { right: [0, 1, 0], up: [0, 0, 1], toward: [1, 0, 0] };
const DEG = Math.PI / 180;
const sides = [
  { label: "Front", yaw: 0 },
  { label: "Side", yaw: 90 * DEG },
  { label: "Back", yaw: 180 * DEG },
];

// A visit starts from its link, or from the defaults: nothing of an earlier visit is kept but your knitting (see projects).
forgetKept();
/** The design in a design page's hash: the design's own, or its own after #cast-on/ while it is being cast on. */
const designIn = (hash: string) => hash.replace(/^#cast-on\/?/, "#");
const castingOnIn = (hash: string) => hash.startsWith("#cast-on");
const firstDesign = (): Design => (location.hash.length > 1 ? fromHash(designIn(location.hash)) : defaultDesign());

/**
 * Designing a jumper: the jumper, its charts, and the panel to change it -
 * then, cast on, it is one of your knits (see KnitPage), and no longer
 * changes. Casting on is a page of its own, before the needles (see CastOn).
 */
export function DesignPage() {
  const [design, setDesign] = useState<Design>(firstDesign);
  const [castingOn, setCastingOn] = useState(() => castingOnIn(location.hash));
  const knits = useProjects();
  // A jumper knitted here before the page kept knits: offered as one, if it is this design.
  const [carried, setCarried] = useState(0);
  const { construction: c0, neck: n0, direction: w0, size: s0, stitchesPer10cm: st0, roundsPer10cm: rd0 } = design;
  useEffect(() => {
    setCarried(legacyProgress({ construction: c0, neck: n0, direction: w0, size: s0, stitchesPer10cm: st0, roundsPer10cm: rd0 }));
  }, [c0, n0, w0, s0, st0, rd0]);
  const { knitted, busy, error, spreading, laid, mapped, cells, yarnOf, stats, yarnCounts, neckLat, divideLat } = useKnit(design);
  const [tab, setTab] = useState<Tab>("jumper");
  const [mode, setMode] = useState<DragMode>("earth");
  // A touch screen: two fingers to turn the Earth any way, where a mouse has alt-drag.
  const touch = useMemo(() => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches, []);
  const [view, setView] = useState<View>(FRONT_VIEW);
  const [facing, setFacing] = useState({ yaw: 0, pitch: 6 * DEG, at: 0 });
  const [copied, setCopied] = useState<"no" | "making" | "yes">("no");
  // The test sphere in the Earth's place: a way of seeing how the map is laid, not part of the design.
  const [testSphere, setTestSphere] = useState(false);
  // The body the jumper was settled on, shown under it unless asked not to.
  const [showBody, setShowBody] = useState(true);
  // The body, with the size it is for: a size changed, the last one's is not drawn under the new jumper while its own comes.
  const [body, setBody] = useState<{ size: string; mesh?: BodyMesh }>();
  useEffect(() => {
    let live = true;
    const size = design.size;
    void loadBody(size).then((mesh) => live && setBody({ size, mesh }));
    return () => {
      live = false;
    };
  }, [design.size]);

  // Where you are, in the middle of the chest, at the tap of the locate button: hidden where the browser has said no.
  const [canLocate, setCanLocate] = useState(true);
  const [finding, setFinding] = useState(false);
  const startWhere = useCallback(() => {
    setFinding(true);
    whereYouAre()
      .then(({ lat, lon }) => setDesign((d) => ({ ...d, earth: facingPlace(lat, lon) })))
      .catch(() => void permission().then((state) => state === "denied" && setCanLocate(false)))
      .finally(() => setFinding(false));
  }, []);
  useEffect(() => {
    void permission().then((state) => state === "denied" && setCanLocate(false));
  }, []);
  // The Earth as the design asks for it: with the sea ice at the poles, and with or without New Zealand.

  const change = useCallback((next: Partial<Design>) => setDesign((d) => ({ ...d, ...next })), []);
  // Everything as a fresh visit has it: the design, the view and what is shown.
  const reset = useCallback(() => {
    setDesign(defaultDesign());
    setTestSphere(false);
    setShowBody(true);
    setMode("earth");
    setFacing({ yaw: 0, pitch: 6 * DEG, at: Date.now() });
  }, []);
  const onTurn = useCallback((turn: Mat3) => setDesign((d) => ({ ...d, earth: turned(d.earth, turn) })), []);

  const colours = useMemo(() => (testSphere && mapped ? testColours(mapped.dir, design.earth) : undefined), [testSphere, mapped, design.earth]);
  // The design in the link, a moment after it settles: the only place it is kept.
  const timer = useRef<number>();
  useEffect(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const hash = (castingOn ? "#cast-on/" : "#") + toHash(design).slice(1);
      if (location.hash !== hash) history.replaceState(null, "", hash);
    }, 350);
  }, [design, castingOn]);
  useEffect(() => {
    const follow = () => {
      if (location.hash.startsWith("#knit/") || location.hash === "#yours") return;
      setCastingOn(castingOnIn(location.hash));
      if (location.hash.length > 1) setDesign((d) => fromHash(designIn(location.hash), d));
    };
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);

  // Casting on: its own page, a step back from which is the design as it was.
  const castOn = useCallback(() => {
    window.clearTimeout(timer.current);
    location.hash = `#cast-on/${toHash(design).slice(1)}`;
    window.scrollTo(0, 0);
  }, [design]);
  const notCastingOn = useCallback(() => {
    window.clearTimeout(timer.current);
    location.hash = toHash(design);
  }, [design]);

  // The way to draw the jumper for a design's card, while it is on screen: see card.
  const snapshot = useRef<Snapshot | undefined>(undefined);
  const yarns = useRef(design.yarns);
  yarns.current = design.yarns;
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    // For the scripts that draw the site's own card: the design on screen's, as a data URL.
    const hooks = window as unknown as { __card?: () => Promise<string | undefined> };
    hooks.__card = async () => {
      const blob = await drawCard(snapshot.current, yarns.current);
      if (!blob) return undefined;
      return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.readAsDataURL(blob);
      });
    };
    return () => {
      delete hooks.__card;
    };
  }, []);

  // A link whose preview, where it is posted, is the design's card: see share.
  const copyLink = () => {
    if (copied === "making") return;
    const hash = toHash(design);
    const plain = `${location.origin}${location.pathname}${hash}`;
    const link = linkWithCard(plain, hash.slice(1), cardWords(design), drawCard(snapshot.current, design.yarns));
    setCopied("making");
    copyWhenMade(link)
      .then(() => {
        setCopied("yes");
        window.setTimeout(() => setCopied("no"), 1800);
      })
      .catch(async () => {
        setCopied("no");
        window.prompt("Copy this link", await link);
      });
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
        <nav className="tabs" aria-label="View" hidden={castingOn}>
          <button type="button" aria-pressed={tab === "jumper"} onClick={() => setTab("jumper")}>
            Jumper
          </button>
          <button type="button" aria-pressed={tab === "charts"} onClick={() => setTab("charts")}>
            Charts
          </button>
        </nav>
        {knits.length > 0 && (
          <a className="door" href="#yours">
            Your knitting · {knits.length}
          </a>
        )}
        {!castingOn && (
          <button type="button" className="link" onClick={copyLink} aria-busy={copied === "making"}>
            {copied === "making" ? "Making link…" : copied === "yes" ? "Link copied" : "Copy link"}
          </button>
        )}
      </header>
      {castingOn && (
        <CastOn design={design} change={change} knitted={knitted} yarnOf={yarnOf} busy={busy} laid={laid} spreading={spreading} error={error} carried={carried} onBack={notCastingOn} />
      )}

      <main className="main" hidden={castingOn}>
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
              body={body && knitted?.choice.size === body.size ? body.mesh : undefined}
              showBody={showBody}
              snapshot={snapshot}
            />
            <div className="stage-top">
              <div className="seg" role="group" aria-label="Look from">
                {sides.map((s) => (
                  <button key={s.label} type="button" onClick={() => setFacing({ yaw: s.yaw, pitch: 6 * DEG, at: Date.now() })}>
                    {s.label}
                  </button>
                ))}
              </div>
              {knitted?.worn && body?.mesh && knitted.choice.size === body.size && (
                <label className="check">
                  <input type="checkbox" checked={showBody} onChange={(e) => setShowBody(e.target.checked)} />
                  Body
                </label>
              )}
            </div>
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
            {carried > 0 && (
              <div className="where" role="dialog" aria-labelledby="carried-title">
                <p id="carried-title">
                  <strong>Were you knitting this one?</strong>
                </p>
                <p>
                  A {design.size.toUpperCase()} at {design.stitchesPer10cm} × {design.roundsPer10cm} was being knitted on this device before the page kept
                  your knitting. If it was this design, cast it on to keep it, where you had got to and all.
                </p>
                <div className="where-buttons">
                  <button type="button" className="primary" onClick={castOn}>
                    Cast it on, where I'd got to
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      forgetLegacyProgress(design);
                      setCarried(0);
                    }}
                  >
                    It wasn't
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
              {canLocate && (
                <button
                  type="button"
                  className={finding ? "locate finding" : "locate"}
                  onClick={startWhere}
                  disabled={finding}
                  aria-label="Where you are, in the middle of the chest"
                  title="Turn the Earth to put where you are in the middle of the chest. Your browser will ask first; the place, to the nearest degree, goes nowhere but into this page and its link."
                >
                  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                    <path d="M21 3 3 10.5l7.5 3 3 7.5z" fill="currentColor" />
                  </svg>
                </button>
              )}
              <div className="seg" role="group" aria-label="Dragging">
                <button type="button" aria-pressed={mode === "earth"} onClick={() => setMode("earth")}>
                  Turn Earth
                </button>
                <button type="button" aria-pressed={mode === "jumper"} onClick={() => setMode("jumper")}>
                  Walk round
                </button>
              </div>
            </div>
            {(busy || error || spreading !== undefined) && (
              <p className={error ? "status error" : "status"}>
                {error
                  ? notKnitted(error)
                  : busy
                    ? "Knitting…"
                    : `Fitting the Earth to the jumper… ${Math.round((spreading ?? 0) * 100)}%`}
              </p>
            )}
          </div>
          {tab === "charts" && knitted && yarnOf && (
            <ChartPage key={`${knitted.id}`} knitted={knitted} yarnOf={yarnOf} yarns={design.yarns} names={design.yarnNames} onCastOn={castOn} />
          )}
          {tab === "charts" && !knitted && <p className="status">{error ? notKnitted(error) : "Knitting…"}</p>}
        </section>
        <Panel design={design} change={change} knitted={knitted} yarnCounts={yarnCounts} stats={stats} testSphere={testSphere} setTestSphere={setTestSphere} reset={reset} castOn={castOn} />
      </main>
    </div>
  );
}

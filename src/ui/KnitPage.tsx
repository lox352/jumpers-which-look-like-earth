import { useCallback, useEffect, useMemo, useState } from "react";
import { ChartPage } from "./ChartPage";
import { Stage } from "./Stage";
import { type BodyMesh, loadBody } from "./knitting3d";
import { askToKeep, deleteProject, fromLink, getProject, linkOf, pin, type Project, saveProject, summary, unpin } from "./projects";
import { type Design, toHash } from "./state";
import { useKnit } from "./useKnit";
import { SendNote } from "./SendNote";
import { canSendNotes } from "./note";
import { notKnitted } from "./knitted";

const DEG = Math.PI / 180;
const noop = () => {};

const Back = ({ label, onClick, href }: { label: string; onClick?: () => void; href?: string }) => {
  const arrow = (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M12.5 4 6.5 10l6 6" />
    </svg>
  );
  return href ? (
    <a className="back" href={href} aria-label={label}>
      {arrow}
    </a>
  ) : (
    <button type="button" className="back" aria-label={label} onClick={onClick}>
      {arrow}
    </button>
  );
};

/**
 * One of your knits, by its id: kept on this device, or - opened from its
 * link where it is not kept - made again from the link, and kept from then.
 */
export function KnitPage({ hash }: { hash: string }) {
  const [project] = useState<Project | undefined>(() => {
    const linked = fromLink(hash);
    if (!linked) return undefined;
    const kept = getProject(linked.id);
    if (kept) return kept;
    // Not kept here: from its link, kept from now, its yarns pinned once they are made again.
    saveProject(linked);
    askToKeep();
    return linked;
  });
  if (!project)
    return (
      <div className="app knit">
        <div className="stripe" aria-hidden="true" />
        <main className="screen">
          <h1>That knit isn't here</h1>
          <p>Its link has been cut short somewhere on the way. Open the whole of it, or see your knitting.</p>
          <a className="go" href="#yours">
            Your knitting
          </a>
        </main>
      </div>
    );
  return <Knit first={project} />;
}

function Knit({ first }: { first: Project }) {
  const [p, setP] = useState(first);
  const [view, setView] = useState<"needles" | "so-far">("needles");
  const { knitted, busy, error, yarnOf: fresh, laid, spreading } = useKnit(p.design);

  // The address is always its link: a backup wherever the address goes.
  const update = useCallback((next: Partial<Project>) => {
    setP((old) => {
      const merged = { ...old, ...next };
      saveProject(merged);
      history.replaceState(null, "", linkOf(merged));
      return merged;
    });
  }, []);
  useEffect(() => {
    if (location.hash !== linkOf(p)) history.replaceState(null, "", linkOf(p));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Its yarns as pinned when it was cast on; pinned now, where they were not (opened from its link) or no longer fit its knitting - once its map is laid, not the stand-in while it is worked out.
  const pinned = useMemo(() => (knitted ? unpin(p.pinned, knitted.stitchCount) : undefined), [knitted, p.pinned]);
  const total = knitted ? knitted.built.stitches.length - 1 : undefined;
  const made = laid && fresh && knitted && fresh.length === knitted.stitchCount ? fresh : undefined;
  useEffect(() => {
    if (!made) return;
    if (!pinned) update({ pinned: pin(made), total });
    else if (p.total !== total) update({ total });
  }, [made, pinned, total, p.total, update]);
  const yarnOf = pinned ?? made;

  // The map corrected since it was cast on: what would change of what is not yet knitted, offered, never taken for you.
  const corrections = useMemo(() => {
    if (!knitted || !pinned || !made || made.length !== pinned.length) return 0;
    let n = 0;
    for (let i = 0; i < pinned.length; i++) if (pinned[i] !== made[i] && knitted.fabric.ids[i] > p.progress) n++;
    return n;
  }, [knitted, pinned, made, p.progress]);
  const takeCorrections = () => {
    if (!knitted || !pinned || !made) return;
    const merged = pinned.slice();
    for (let i = 0; i < merged.length; i++) if (knitted.fabric.ids[i] > p.progress) merged[i] = made[i];
    update({ pinned: pin(merged) });
  };

  const onProgress = useCallback((progress: number) => update({ progress, knitted: Date.now() }), [update]);
  const knit = useMemo(() => ({ progress: p.progress, onProgress }), [p.progress, onProgress]);

  return (
    <div className="app knit">
      <div className="stripe" aria-hidden="true">
        {[0, 1, 3, 2].map((i) => (
          <i key={i} style={{ background: p.design.yarns[i] }} />
        ))}
      </div>
      <header className="knit-head">
        {view === "needles" ? <Back label="Your knitting" href="#yours" /> : <Back label="Back to the needles" onClick={() => setView("needles")} />}
        <div className="knit-title">
          <h1>{p.name}</h1>
          <p>{summary(p.design)}</p>
        </div>
        {view === "needles" && (
          <button type="button" className="icon" aria-label="The jumper so far" title="The jumper so far" onClick={() => setView("so-far")}>
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <path d="M8 3.5 4 6l-2 6 3 1 1-3v10.5h12V10l1 3 3-1-2-6-4-2.5c-.6 1.6-2.2 2.5-4 2.5s-3.4-.9-4-2.5Z" />
            </svg>
          </button>
        )}
      </header>
      <main className="knit-work">
        {!knitted || !yarnOf ? (
          <p className="status">
            {error ? notKnitted(error) : busy ? "Knitting…" : spreading !== undefined ? `Fitting the Earth to it… ${Math.round(spreading * 100)}%` : "Laying the Earth on it…"}
          </p>
        ) : view === "needles" ? (
          <ChartPage key={knitted.id} knitted={knitted} yarnOf={yarnOf} yarns={p.design.yarns} names={p.design.yarnNames} knit={knit} />
        ) : (
          <SoFar project={p} update={update} knitted={knitted} yarnOf={yarnOf} corrections={corrections} takeCorrections={takeCorrections} onNeedles={() => setView("needles")} />
        )}
      </main>
    </div>
  );
}

const date = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });

interface SoFarProps {
  project: Project;
  update: (next: Partial<Project>) => void;
  knitted: NonNullable<ReturnType<typeof useKnit>["knitted"]>;
  yarnOf: Uint8Array;
  corrections: number;
  takeCorrections: () => void;
  onNeedles: () => void;
}

/** Hex to three numbers from 0 to 1. */
const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const PAPER = rgbOf("#f3efe7");

/**
 * The jumper so far: as it will be worn, what is knitted in its yarns and the
 * rest faded - to look round, not to change. And all a knit has besides the
 * needles: its link, its name and its yarns' colours, a copy to change, and
 * deleting it.
 */
function SoFar({ project: p, update, knitted, yarnOf, corrections, takeCorrections, onNeedles }: SoFarProps) {
  // The body, with the size it is for: a size changed, the last one's is not drawn under the new jumper while its own comes.
  const [body, setBody] = useState<{ size: string; mesh?: BodyMesh }>();
  useEffect(() => {
    let live = true;
    const size = p.design.size;
    void loadBody(size).then((mesh) => live && setBody({ size, mesh }));
    return () => {
      live = false;
    };
  }, [p.design.size]);
  const [facing, setFacing] = useState({ yaw: 0, pitch: 6 * DEG, at: 0 });
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [sure, setSure] = useState(false);
  useEffect(() => {
    if (!sure) return;
    const t = window.setTimeout(() => setSure(false), 4000);
    return () => window.clearTimeout(t);
  }, [sure]);

  // Knitted in its yarns; the rest faded towards the paper.
  const { ids } = knitted.fabric;
  const colours = useMemo(() => {
    const rgb = p.design.yarns.map(rgbOf);
    const out = new Float32Array(yarnOf.length * 3);
    for (let i = 0; i < yarnOf.length; i++) {
      const c = rgb[yarnOf[i]];
      const fade = ids[i] <= p.progress && p.progress > 0 ? 0 : 0.78;
      for (let a = 0; a < 3; a++) out[i * 3 + a] = c[a] * (1 - fade) + PAPER[a] * fade;
    }
    return out;
  }, [p.design.yarns, yarnOf, ids, p.progress]);
  const share = p.total ? p.progress / p.total : 0;

  const copyLink = async () => {
    const url = `${location.origin}${location.pathname}${linkOf(p)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt("Copy this link", url);
    }
  };
  const setYarn = (i: number, change: { hex?: string; name?: string }) => {
    const yarns = [...p.design.yarns] as Design["yarns"];
    const yarnNames = [...p.design.yarnNames] as Design["yarnNames"];
    if (change.hex) yarns[i] = change.hex;
    if (change.name !== undefined) yarnNames[i] = change.name;
    update({ design: { ...p.design, yarns, yarnNames } });
  };

  return (
    <div className="so-far">
      <div className="so-far-jumper">
        <Stage
          knitted={knitted}
          yarnOf={yarnOf}
          colours={colours}
          palette={p.design.yarns}
          mode="jumper"
          earth={p.design.earth}
          onTurn={noop}
          onView={noop}
          facing={facing}
          body={body && knitted.choice.size === body.size ? body.mesh : undefined}
          showBody
        />
        <div className="stage-top">
          <div className="seg" role="group" aria-label="Look from">
            {[
              ["Front", 0],
              ["Side", 90],
              ["Back", 180],
            ].map(([label, yaw]) => (
              <button key={label} type="button" onClick={() => setFacing({ yaw: (yaw as number) * DEG, pitch: 6 * DEG, at: Date.now() })}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <p className="hint">Drag to look round it</p>
      </div>
      <div className="so-far-side">
        <div className="so-far-facts">
          <div className="bar" aria-hidden="true">
            <i style={{ width: `${Math.max(share > 0 ? 1 : 0, Math.round(share * 100))}%` }} />
          </div>
          <p>
            <strong>{p.progress === 0 ? "Not started" : share >= 1 ? "Finished" : `${share < 0.01 ? "Under 1" : Math.floor(share * 100)}% knitted`}</strong>
          </p>
          <p className="quiet">
            Cast on {date(p.castOn)}
            {p.knitted ? ` · last knitted ${date(p.knitted)}` : ""}
          </p>
        </div>
        {corrections > 0 && (
          <div className="said-card">
            <p>
              The map has been corrected since you cast on: {corrections.toLocaleString()} stitches you haven't knitted yet would change. What you have
              knitted stays as it is.
            </p>
            <button type="button" onClick={takeCorrections}>
              Take the corrections
            </button>
          </div>
        )}
        <button type="button" className="go" onClick={onNeedles}>
          Back to the needles
        </button>
        <ul className="actions">
          <li>
            <button type="button" onClick={copyLink}>
              {copied ? "Link copied" : "Copy its link: your backup"}
            </button>
            <small>Everything about it, and where you've got to. Keep it somewhere safe: opened anywhere, it brings this knit back.</small>
          </li>
          <li>
            <button type="button" aria-expanded={editing} onClick={() => setEditing(!editing)}>
              Rename, or change a yarn's colour
            </button>
            {editing && (
              <div className="edit">
                <label className="field">
                  <span>Its name</span>
                  <input value={p.name} maxLength={80} onChange={(e) => update({ name: e.target.value })} onBlur={(e) => !e.target.value.trim() && update({ name: "My Earth jumper" })} />
                </label>
                <ul className="yarns">
                  {p.design.yarns.map((hex, i) => (
                    <li key={i}>
                      <label className="swatch" style={{ background: hex }}>
                        <input type="color" value={hex} aria-label={`${p.design.yarnNames[i]}'s colour`} onChange={(e) => setYarn(i, { hex: e.target.value })} />
                      </label>
                      <input className="name" value={p.design.yarnNames[i]} aria-label="Yarn name" onChange={(e) => setYarn(i, { name: e.target.value })} />
                    </li>
                  ))}
                </ul>
                <small>The same chart, in other wool: which stitch is which yarn doesn't change.</small>
              </div>
            )}
          </li>
          <li>
            <a href={`./${toHash(p.design)}`}>Make a copy to change the design</a>
            <small>Opens the design as it was cast on, to change and cast on as a new knit. This one stays as it is.</small>
          </li>
          {canSendNotes() && (
            <li>
              <SendNote about="this knit" link={() => location.href} />
              <small>Something wrong in its charts, or an idea: it goes to the site's maker, with this knit's link if you like, which shows how far it has got.</small>
            </li>
          )}
          <li>
            <button
              type="button"
              className="danger"
              onClick={() => {
                if (!sure) return setSure(true);
                deleteProject(p.id);
                location.hash = "#yours";
              }}
            >
              {sure ? "Tap again to delete it" : "Delete this knit"}
            </button>
            <small>From this device. Its link, if you kept it, still brings it back.</small>
          </li>
        </ul>
      </div>
    </div>
  );
}

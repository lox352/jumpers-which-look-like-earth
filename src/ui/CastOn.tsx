import { useMemo, useState } from "react";
import { constructions } from "../design/grade";
import { type Knitted, notKnitted } from "./knitted";
import { askToKeep, defaultName, forgetLegacyProgress, linkOf, newId, pin, type Project, saveProject } from "./projects";
import type { Design } from "./state";
import { METRES_A_BALL, woolFor } from "./wool";

interface Props {
  design: Design;
  change: (next: Partial<Design>) => void;
  knitted?: Knitted;
  yarnOf?: Uint8Array;
  busy: boolean;
  /** Whether the yarns are the design's own map's, and not a stand-in while it is worked out: see useKnit. */
  laid: boolean;
  /** How far a fitted map has got, while it is worked out. */
  spreading?: number;
  error?: string;
  /** Where a knitter had got to on this jumper before the page kept knits: carried into it. */
  carried: number;
  onBack: () => void;
}

/** A tension in range, as the design's link takes it. */
const inRange = (v: number, lo: number, hi: number) => Number.isFinite(v) && v >= lo && v <= hi;

/**
 * Before you cast on: the moment a design becomes one of your knits. Its
 * name; your tension, which the jumper is knitted afresh at, so it comes out
 * the size chosen; how much of each wool; and that from here it is fixed.
 */
export function CastOn({ design, change, knitted, yarnOf, busy, laid, spreading, error, carried, onBack }: Props) {
  const [name, setName] = useState(() => defaultName(design));
  const [st, setSt] = useState(String(design.stitchesPer10cm));
  const [rd, setRd] = useState(String(design.roundsPer10cm));
  const [kept, setKept] = useState<boolean>();
  // Its yarns are kept as they are when it is cast on: only once the Earth is laid on it as the design has it.
  const ready =
    !!knitted && !!yarnOf && !busy && laid && knitted.choice.tension.stitchesPer10cm === design.stitchesPer10cm && knitted.choice.tension.roundsPer10cm === design.roundsPer10cm;
  const wool = useMemo(() => (ready ? woolFor(knitted!, yarnOf!) : undefined), [ready, knitted, yarnOf]);
  // The cast-on: the first round's stitches, all in one yarn - the neck's, or from the hem up the left cuff's.
  const first = useMemo(() => {
    if (!ready) return undefined;
    const r = knitted!.fabric.round[0];
    let n = 0;
    for (let i = 0; i < knitted!.fabric.round.length && knitted!.fabric.round[i] === r; i++) n++;
    return { count: n, yarn: yarnOf![0] };
  }, [ready, knitted, yarnOf]);

  const setTension = (s: string, r: string) => {
    setSt(s);
    setRd(r);
    const [a, b] = [Number(s), Number(r)];
    if (inRange(a, 14, 40) && inRange(b, 14, 50)) change({ stitchesPer10cm: a, roundsPer10cm: b });
  };
  const tensionOk = inRange(Number(st), 14, 40) && inRange(Number(rd), 14, 50);
  const atPattern = Number(st) === 28 && Number(rd) === 32;

  const castOn = () => {
    if (!ready) return;
    const p: Project = {
      id: newId(),
      name: name.trim() || defaultName(design),
      design,
      progress: Math.min(carried, knitted!.built.stitches.length - 1),
      total: knitted!.built.stitches.length - 1,
      pinned: pin(yarnOf!),
      castOn: Date.now(),
    };
    askToKeep();
    const saved = saveProject(p);
    if (carried) forgetLegacyProgress(design);
    if (!saved) {
      // Not kept: its link is all there is of it. Said, and then to the needles all the same.
      setKept(false);
      window.setTimeout(() => (location.hash = linkOf(p)), 4000);
      return;
    }
    location.hash = linkOf(p);
    window.scrollTo(0, 0);
  };

  return (
    <main className="screen cast-on" aria-labelledby="cast-on-title">
      <div className="screen-head">
        <button type="button" className="back" aria-label="Back to the design" onClick={onBack}>
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <path d="M12.5 4 6.5 10l6 6" />
          </svg>
        </button>
        <h1 id="cast-on-title">Before you cast on</h1>
      </div>
      <p className="lede">
        {constructions.find((c) => c.id === design.construction)?.label}, size {design.size.toUpperCase()}
        {design.neck === "plain" ? ", plain neck" : ""}
        {design.direction === "bottom-up" ? ", from the hem up: the sleeves first, then the body, joined at the yoke" : ""}.
      </p>

      <label className="field">
        <span>What shall we call it?</span>
        <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      </label>

      <section className="step">
        <h2>1 · Your tension</h2>
        <p>
          Knit a swatch in the round and measure it after blocking. The jumper is knitted afresh at your tension, so it comes out the size you chose.
        </p>
        <div className="pair">
          <label>
            <span>Stitches to 10cm</span>
            <input inputMode="decimal" value={st} onChange={(e) => setTension(e.target.value, rd)} aria-invalid={!inRange(Number(st), 14, 40)} />
          </label>
          <label>
            <span>Rounds to 10cm</span>
            <input inputMode="decimal" value={rd} onChange={(e) => setTension(st, e.target.value)} aria-invalid={!inRange(Number(rd), 14, 50)} />
          </label>
        </div>
        <p className={tensionOk ? "said" : "said error"}>
          {!tensionOk
            ? "From 14 to 40 stitches and 14 to 50 rounds to 10cm."
            : atPattern
              ? "The pattern's own tension: nothing changes."
              : "Every count is worked out again at your tension."}
        </p>
      </section>

      <section className="step">
        <h2>2 · Your wool</h2>
        {wool ? (
          <ul className="wool">
            {design.yarns.map((hex, i) =>
              wool[i] > 0.5 ? (
                <li key={i}>
                  <i style={{ background: hex }} />
                  <span>{design.yarnNames[i]}</span>
                  <span className="amount">
                    {Math.ceil(wool[i] / 10) * 10}m · {Math.ceil(wool[i] / METRES_A_BALL)} {Math.ceil(wool[i] / METRES_A_BALL) === 1 ? "ball" : "balls"}
                  </span>
                </li>
              ) : null,
            )}
          </ul>
        ) : (
          <p className="said">
            {error ? notKnitted(error) : busy || !knitted ? "Knitting it at your tension…" : `Fitting the Earth to it… ${Math.round((spreading ?? 0) * 100)}%`}
          </p>
        )}
        <p className="said quiet">
          From every stitch the Earth gives each yarn and the floats behind it, a tenth over. Balls of {METRES_A_BALL}m, as Jamieson's Spindrift's 25g.
        </p>
      </section>

      <section className="step fixed">
        <h2>3 · From here, it's fixed</h2>
        <p>
          Your knitting keeps every stitch as it is now, on this device and in its own link. You can rename it and change a yarn's colour. To change anything
          else, make a copy.
          {carried > 0 ? " It starts where you had got to." : ""}
        </p>
      </section>

      {kept === false && (
        <p className="said error" role="alert">
          This browser won't keep it. Keep its link - it's in the address on the next page - and it opens just as it was.
        </p>
      )}
      <button type="button" className="go" onClick={castOn} disabled={!ready || !tensionOk}>
        {first ? `Cast on ${first.count} in ${design.yarnNames[first.yarn]}` : busy || !knitted ? "Knitting…" : "Fitting the Earth…"}
      </button>
    </main>
  );
}

import { useEffect, useMemo, useState } from "react";
import { constructions, directions, sizes, type Construction } from "../design/grade";
import { describe, facing } from "../earth/rotation";
import type { Knitted } from "./knitted";
import { type Design, defaultDesign, defaultYarnNames, defaultYarns, places, projections, sleevesOf, sleeveWays, toHash } from "./state";
import { SendNote } from "./SendNote";
import { canSendNotes } from "./note";

interface Props {
  design: Design;
  change: (next: Partial<Design>) => void;
  knitted?: Knitted;
  /** Stitches of each yarn, in the design's order. */
  yarnCounts: number[];
  stats?: { rounds: number; manyYarnRounds: number; changed: number };
  testSphere: boolean;
  setTestSphere: (on: boolean) => void;
  /** Back to the design, view and showing a fresh visit has. */
  reset: () => void;
  /** To the cast-on page, where the design becomes one of your knits. */
  castOn: () => void;
}

/** What each yarn knits, in the design's order. */
const ROLES = ["Ocean", "Land", "Ice", "Desert"];

/** Which way the knitting goes: an arrow down the jumper from the neck, or up it from the hem. */
const Way = ({ direction }: { direction: "top-down" | "bottom-up" }) => (
  <svg viewBox="0 0 16 16" aria-hidden="true" className="way">
    {direction === "top-down" ? <path d="M8 2.5v10M4 8.5l4 4 4-4" fill="none" /> : <path d="M8 13.5v-10M4 7.5l4-4 4 4" fill="none" />}
  </svg>
);

/** A little drawing of each construction's yoke, seen flat from above the neck. */
const Diagram = ({ construction }: { construction: Construction }) => (
  <svg viewBox="0 0 64 44" aria-hidden="true" className="diagram">
    <path d="M10 40 L14 14 Q32 4 50 14 L54 40" fill="none" />
    <ellipse cx="32" cy="12" rx="9" ry="3.2" fill="none" />
    {construction === "round" && [20, 26, 32].map((y, i) => <path key={y} d={`M${16 - i * 1.3} ${y} Q32 ${y - 7 + i} ${48 + i * 1.3} ${y}`} fill="none" className="detail" />)}
    {construction === "fitted" && (
      <>
        <path d="M15 22 Q24 15 32 15 Q40 15 49 22" fill="none" className="detail" />
        <path d="M14.5 28 Q20 26 26 22 M38 22 Q44 26 49.5 28" fill="none" className="detail" />
      </>
    )}
    {construction === "raglan" && <path d="M24 13 L13 34 M40 13 L51 34" fill="none" className="detail" />}
  </svg>
);

const fmt = (n: number, unit: string) => `${Math.round(Math.abs(n))}°${unit}`;
const placeName = (lat: number, lon: number) => `${fmt(lat, lat >= 0 ? "N" : "S")} ${fmt(lon, lon >= 0 ? "E" : "W")}`;

export function Panel({ design, change, knitted, yarnCounts, stats, testSphere, setTestSphere, reset, castOn }: Props) {
  // A second tap, within a few seconds, to be sure: the design is kept nowhere but the link, so it is not got back.
  const [sure, setSure] = useState(false);
  useEffect(() => {
    if (!sure) return;
    const t = window.setTimeout(() => setSure(false), 4000);
    return () => window.clearTimeout(t);
  }, [sure]);
  const fresh = toHash(design) === toHash(defaultDesign()) && !testSphere;
  const front = useMemo(() => describe(design.earth), [design.earth]);
  const total = yarnCounts.reduce((a, b) => a + b, 0) || 1;
  const spec = sizes.find((s) => s.id === design.size)!;
  const turnTo = (lat: number, lon: number, tilt: number) => change({ earth: facing(lat, lon, tilt) });

  return (
    <aside className="panel" aria-label="Design">
      <section className="cast">
        <button type="button" className="go" onClick={castOn} disabled={!knitted}>
          Cast on this jumper
        </button>
        <p className="note">When it's as you want it: a last check of your tension and wool, then the charts to knit along, kept on this device.</p>
      </section>
      <section>
        <h2>Construction</h2>
        <div className="cards" role="radiogroup" aria-label="Construction">
          {constructions.map((c) => (
            <button key={c.id} type="button" role="radio" aria-checked={design.construction === c.id} className="card" onClick={() => change({ construction: c.id })}>
              <Diagram construction={c.id} />
              <strong>{c.label}</strong>
              <small>{c.about}</small>
            </button>
          ))}
        </div>
        <div className="cards ways" role="radiogroup" aria-label="Which way it is knitted">
          {directions.map((d) => (
            <button key={d.id} type="button" role="radio" aria-checked={design.direction === d.id} className="card" onClick={() => change({ direction: d.id })}>
              <strong>
                <Way direction={d.id} />
                {d.label}
              </strong>
              <small>{d.about}</small>
            </button>
          ))}
        </div>
        <label className="toggle">
          <input type="checkbox" checked={design.neck === "plain"} onChange={(e) => change({ neck: e.target.checked ? "plain" : "rib" })} />
          <span>
            <strong>Plain neck</strong>
            <small>
              {design.direction === "bottom-up"
                ? "No rib: from the short rows straight to the bind-off, the Earth right up to the edge, which rolls over a little as plain knitting does."
                : "No rib: from the cast-on straight into the short rows, the Earth right up to the edge, which rolls over a little as plain knitting does."}
            </small>
          </span>
        </label>
      </section>

      <section>
        <h2>
          Size <span className="aside">to fit a {spec.toFitChestCm}cm chest, {spec.finished.chestCm}cm round</span>
        </h2>
        <div className="chips sizes" role="radiogroup" aria-label="Size">
          {sizes.map((s) => (
            <button key={s.id} type="button" role="radio" aria-checked={design.size === s.id} onClick={() => change({ size: s.id })}>
              {s.label}
            </button>
          ))}
        </div>
        <div className="tension">
          <label>
            <input
              type="number"
              min={14}
              max={40}
              step={0.5}
              value={design.stitchesPer10cm}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (v >= 14 && v <= 40) change({ stitchesPer10cm: v });
              }}
            />
            stitches
          </label>
          <span>and</span>
          <label>
            <input
              type="number"
              min={14}
              max={50}
              step={0.5}
              value={design.roundsPer10cm}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (v >= 14 && v <= 50) change({ roundsPer10cm: v });
              }}
            />
            rounds
          </label>
          <span>to 10cm</span>
        </div>
      </section>

      <section>
        <h2>
          The Earth <span className="aside">{placeName(front.lat, front.lon)} at the front</span>
        </h2>
        <div className="chips places">
          {places.map((p) => (
            <button key={p.label} type="button" onClick={() => turnTo(p.lat, p.lon, 0)}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="sliders">
          <label>
            <span>Latitude at the front</span>
            <input type="range" min={-90} max={90} step={1} value={Math.round(front.lat)} onChange={(e) => turnTo(Number(e.target.value), front.lon, front.tilt)} />
            <output>{fmt(front.lat, front.lat >= 0 ? "N" : "S")}</output>
          </label>
          <label>
            <span>Longitude at the front</span>
            <input type="range" min={-180} max={180} step={1} value={Math.round(front.lon)} onChange={(e) => turnTo(front.lat, Number(e.target.value), front.tilt)} />
            <output>{fmt(front.lon, front.lon >= 0 ? "E" : "W")}</output>
          </label>
          <label>
            <span>Tilt</span>
            <input type="range" min={-180} max={180} step={1} value={Math.round(front.tilt)} onChange={(e) => turnTo(front.lat, front.lon, Number(e.target.value))} />
            <output>{Math.round(front.tilt)}°</output>
          </label>
        </div>
        <p className="note">Off the equator or tilted, the poles leave the neck and the hem: Antarctica goes round onto one side.</p>
        <label className="toggle">
          <input type="checkbox" checked={design.iceCaps} onChange={(e) => change({ iceCaps: e.target.checked })} />
          <span>
            <strong>Ice caps</strong>
            <small>The sea ice at the poles, where it lies at the end of summer, knitted in the ice yarn as Greenland and Antarctica are.</small>
          </span>
        </label>
        <label className="toggle">
          <input type="checkbox" checked={!design.newZealand} onChange={(e) => change({ newZealand: !e.target.checked })} />
          <span>
            <strong>Leave out New Zealand</strong>
            <small>As so many maps do. Knitted as the sea around it.</small>
          </span>
        </label>
      </section>

      <section>
        <h2>Projection</h2>
        <div className="chips" role="radiogroup" aria-label="Projection">
          {projections.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={design.projection === p.id} onClick={() => change({ projection: p.id })}>
              {p.label}
            </button>
          ))}
        </div>
        <p className="note">{projections.find((p) => p.id === design.projection)!.about}</p>
        {design.projection !== "radial" && (
          <>
            <div className="chips" role="radiogroup" aria-label="Under the arms">
              {sleeveWays
                .filter((w) => !w.conformalOnly || design.projection === "conformal")
                .map((w) => (
                  <button key={w.id} type="button" role="radio" aria-checked={sleevesOf(design) === w.id} onClick={() => change({ sleeves: w.id })}>
                    {w.label}
                  </button>
                ))}
            </div>
            <p className="note">{sleeveWays.find((w) => w.id === sleevesOf(design))!.about}</p>
          </>
        )}
        <label className="toggle">
          <input type="checkbox" checked={testSphere} onChange={(e) => setTestSphere(e.target.checked)} />
          <span>
            <strong>Test sphere</strong>
            <small>
              In the Earth's place, a globe with every place its own colour, to see how the map is laid: the colour goes round with longitude, red at Greenwich,
              green at 120°E, blue at 120°W; it lightens to the north. White lines at the equator and Greenwich, a dashed one at 90°E, and a grid every
              30°. The charts keep the Earth.
            </small>
          </span>
        </label>
      </section>

      <section>
        <h2>Yarns</h2>
        <ul className="yarns">
          {ROLES.map((role, i) => (
            <li key={role}>
              <label className="swatch" style={{ background: design.yarns[i] }}>
                <input
                  type="color"
                  value={design.yarns[i]}
                  aria-label={`${role} colour`}
                  onChange={(e) => {
                    const yarns = [...design.yarns] as Design["yarns"];
                    const yarnNames = [...design.yarnNames] as Design["yarnNames"];
                    yarns[i] = e.target.value;
                    yarnNames[i] = e.target.value === defaultYarns[i] ? defaultYarnNames[i] : e.target.value;
                    change({ yarns, yarnNames });
                  }}
                />
              </label>
              <div>
                <input
                  className="name"
                  value={design.yarnNames[i]}
                  aria-label={`${role} yarn's name`}
                  onChange={(e) => {
                    const yarnNames = [...design.yarnNames] as Design["yarnNames"];
                    yarnNames[i] = e.target.value;
                    change({ yarnNames });
                  }}
                />
                <small>{role}</small>
              </div>
              <span className="share">{knitted ? `${Math.round((100 * yarnCounts[i]) / total)}%` : ""}</span>
            </li>
          ))}
        </ul>
        <label className="toggle">
          <input type="checkbox" checked={design.twoARound} onChange={(e) => change({ twoARound: e.target.checked })} />
          <span>
            <strong>Two yarns a round</strong>
            <small>
              {stats
                ? design.twoARound
                  ? `As Fair Isle is knitted, the desert as land: ${stats.changed.toLocaleString()} stitches change to keep ${stats.manyYarnRounds} rounds to two yarns.`
                  : `${stats.manyYarnRounds} of ${stats.rounds} rounds use three or four yarns. Keep them to two, as Fair Isle is knitted.`
                : "As Fair Isle is knitted."}
            </small>
          </span>
        </label>
      </section>

      {knitted && (
        <section className="counts">
          <h2>The knitting</h2>
          {knitted.choice.direction === "bottom-up" ? (
            // In the order knitted: the sleeves and the body from their cast-ons, joined for the yoke, bound off at the neck.
            <dl>
              <dt>Sleeves</dt>
              <dd>
                Cast on {knitted.counts.cuff}, up to {knitted.counts.top} in {knitted.counts.sleeveRounds} rounds, {knitted.counts.cuffRib} of them rib
              </dd>
              <dt>Body</dt>
              <dd>
                Cast on {knitted.counts.body}, {knitted.counts.bodyRounds} rounds and {knitted.counts.hemRib} of rib
              </dd>
              <dt>Yoke</dt>
              <dd>Joined in one round of {knitted.counts.yoke} stitches, then the short rows at the back</dd>
              <dt>Neck</dt>
              <dd>
                {knitted.counts.neck} stitches,{" "}
                {knitted.choice.neck !== "plain"
                  ? `rib ${knitted.choice.construction === "raglan" ? knitted.counts.neckRib - 1 : knitted.counts.neckRib} rounds and bind off in rib`
                  : "bound off"}
              </dd>
              <dt>Underarms</dt>
              <dd>{knitted.counts.underarm} stitches each, grafted</dd>
              <dt>All</dt>
              <dd>{knitted.stitchCount.toLocaleString()} stitches</dd>
            </dl>
          ) : (
            <dl>
              <dt>Neck</dt>
              <dd>
                Cast on {knitted.counts.neck},{" "}
                {knitted.choice.neck !== "plain" ? `rib ${knitted.counts.neckRib} rounds` : knitted.counts.neckRib ? "knit a round, then the short rows" : "then the short rows"}
              </dd>
              <dt>Yoke</dt>
              <dd>Short rows at the back, then up to {knitted.counts.yoke} stitches</dd>
              <dt>Body</dt>
              <dd>
                {knitted.counts.body} stitches, {knitted.counts.bodyRounds} rounds and {knitted.counts.hemRib} of rib
              </dd>
              <dt>Sleeves</dt>
              <dd>
                {knitted.counts.top} down to {knitted.counts.cuff}, {knitted.counts.sleeveRounds} rounds and {knitted.counts.cuffRib} of rib
              </dd>
              <dt>All</dt>
              <dd>{knitted.stitchCount.toLocaleString()} stitches</dd>
            </dl>
          )}
        </section>
      )}

      <section className="reset">
        <button
          type="button"
          className="link"
          disabled={fresh}
          onClick={() => {
            if (!sure) return setSure(true);
            setSure(false);
            reset();
          }}
        >
          {sure ? "Tap again to reset" : "Reset to defaults"}
        </button>
        <p className="note">Nothing is kept between visits but the link: copy it to come back to this design.</p>
      </section>

      {canSendNotes() && (
        <section className="say">
          <SendNote className="link" about="this design" link={() => location.href} />
          <p className="note">Something not right, an idea, or a jumper you've knitted: it goes to the site's maker.</p>
        </section>
      )}
    </aside>
  );
}

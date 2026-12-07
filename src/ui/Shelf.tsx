import { useEffect } from "react";
import { BASE, hashAddress, isAt } from "./address";
import { linkOf, summary } from "./projects";
import { useProjects } from "./useProjects";

const when = (ms: number) => {
  const days = Math.floor((Date.now() - ms) / 86_400_000);
  return days < 1 ? "today" : days < 2 ? "yesterday" : days < 14 ? `${days} days ago` : new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "long" });
};

/**
 * Your knitting: each jumper cast on here, the one knitted last first. Only
 * reached once there is one - the design page's header shows the way - so
 * the site, opened afresh, is always the design.
 */
export function Shelf() {
  const knits = useProjects();
  // At the site's own path, reached from a design's: its address is the shelf's, not the design's.
  useEffect(() => {
    if (!isAt(hashAddress("#yours"))) history.replaceState(null, "", hashAddress("#yours"));
  }, []);
  return (
    <div className="app knit">
      <div className="stripe" aria-hidden="true">
        {["#526b9b", "#515e36", "#f1f1e7", "#bba080"].map((c) => (
          <i key={c} style={{ background: c }} />
        ))}
      </div>
      <header className="top">
        <a className="mark" href={BASE}>
          Jumpers <em>which look like</em> Earth
        </a>
      </header>
      <main className="screen shelf" aria-labelledby="shelf-title">
        <h1 id="shelf-title">Your knitting</h1>
        {knits.length === 0 && <p className="lede">Nothing cast on here yet. Design a jumper and cast it on, and it waits for you here.</p>}
        <ul className="knits">
          {knits.map((p) => {
            const share = p.total ? Math.min(1, p.progress / p.total) : 0;
            return (
              <li key={p.id}>
                <a href={linkOf(p)}>
                  <span className="knit-swatch" aria-hidden="true">
                    {[0, 1, 3, 2].map((i) => (
                      <i key={i} style={{ background: p.design.yarns[i] }} />
                    ))}
                  </span>
                  <span className="knit-about">
                    <strong>{p.name}</strong>
                    <span>{summary(p.design)}</span>
                    <span className="quiet">
                      {p.progress === 0 ? "Not started" : share >= 1 ? "Finished" : `${share < 0.01 ? "Under 1" : Math.floor(share * 100)}% knitted`}
                      {p.knitted ? ` · last knitted ${when(p.knitted)}` : ` · cast on ${when(p.castOn)}`}
                    </span>
                  </span>
                  <span className="bar" aria-hidden="true">
                    <i style={{ width: `${Math.round(share * 100)}%` }} />
                  </span>
                  <span className="knit-go">{p.progress === 0 ? "Start knitting" : share >= 1 ? "Look at it" : "Back to the needles"}</span>
                </a>
              </li>
            );
          })}
        </ul>
        {knits.length > 0 && (
          <p className="note">
            Kept on this device. A browser can clear what it keeps, so copy each one's link somewhere safe (from the jumper, at the needles): opened anywhere, it
            brings the knit back just as it was.
          </p>
        )}
        <a className="go quiet-go" href={BASE}>
          Design {knits.length ? "another" : "one"}
        </a>
      </main>
    </div>
  );
}

import { useEffect, useState } from "react";
import { DesignPage } from "./DesignPage";
import { KnitPage } from "./KnitPage";
import { Shelf } from "./Shelf";

type Route = "design" | "knit" | "yours";
const routeOf = (hash: string): Route => (hash.startsWith("#knit/") ? "knit" : hash === "#yours" ? "yours" : "design");

/**
 * Which page, by the address: a design (the site's own, and everything a
 * fresh visit sees), your knitting, or one of your knits - #knit/ and its
 * link. Each from its address, so a link to any of them opens it.
 */
export function App() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const follow = () => setHash(location.hash);
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);
  const route = routeOf(hash);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [route]);
  if (route === "yours") return <Shelf />;
  // A knit's page is its own for each knit: another's link opens it afresh.
  if (route === "knit") return <KnitPage key={hash.split("/")[1]} hash={hash} />;
  return <DesignPage />;
}

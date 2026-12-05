import { constructions, sizes } from "../design/grade";
import { type Design, fromHash, toHash } from "./state";

/**
 * Your knitting: each jumper cast on, kept on this device.
 *
 * Casting on turns a design into a knit of its own. What it knits is fixed
 * from then: the design as it was, and every stitch's yarn as the Earth gave
 * it that day, pinned - a correction to the map, or a change to how the
 * Earth is laid, never moves a stitch of a jumper part way through. Its name
 * may change, and the colour of a yarn (the chart is the same, the wool
 * different); anything else is a new design, from a copy.
 *
 * A browser may clear what a site keeps, so each knit has a link of its own
 * with everything in it but the pinned yarns, which it makes again (see
 * linkOf). The design page keeps nothing: this is the only thing the site
 * keeps on the device, with the chart's settings.
 */
export interface Project {
  /** Its own, made when it was cast on; the same in its link, so opening the link where it is kept opens it. */
  id: string;
  name: string;
  design: Design;
  /** The id of the last stitch worked: 0, nothing yet. */
  progress: number;
  /** The id of its last stitch, for how far it has got without knitting it again (see the shelf). */
  total?: number;
  /** Each fabric stitch's yarn as it was cast on, in the fabric's order, packed: see pin. Missing, made again from the design. */
  pinned?: string;
  /** When it was cast on, and last knitted: milliseconds. */
  castOn: number;
  knitted?: number;
}

const prefix = "jwle-knit:";

const read = (key: string): Project | undefined => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return undefined;
    const p = JSON.parse(raw) as Partial<Project> & { design?: string };
    if (typeof p.id !== "string" || typeof p.design !== "string") return undefined;
    return {
      id: p.id,
      name: typeof p.name === "string" && p.name.trim() ? p.name : "My Earth jumper",
      design: fromHash(p.design),
      progress: Math.max(0, Number(p.progress) || 0),
      total: Number(p.total) || undefined,
      pinned: typeof p.pinned === "string" ? p.pinned : undefined,
      castOn: Number(p.castOn) || Date.now(),
      knitted: Number(p.knitted) || undefined,
    };
  } catch {
    return undefined;
  }
};

const changed = "jwle-knits-changed";

/** Every knit kept here, the one knitted last first. */
export const listProjects = (): Project[] => {
  const out: Project[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(prefix)) continue;
      const p = read(key);
      if (p) out.push(p);
    }
  } catch {
    // Nothing kept, or nowhere to keep it.
  }
  return out.sort((a, b) => (b.knitted ?? b.castOn) - (a.knitted ?? a.castOn));
};

export const getProject = (id: string): Project | undefined => read(prefix + id);

/** Kept, or as kept as the browser lets it be: false where it would not. */
export const saveProject = (p: Project): boolean => {
  try {
    localStorage.setItem(prefix + p.id, JSON.stringify({ ...p, design: toHash(p.design) }));
    window.dispatchEvent(new Event(changed));
    return true;
  } catch {
    return false;
  }
};

export const deleteProject = (id: string) => {
  try {
    localStorage.removeItem(prefix + id);
  } catch {
    // Not there to delete.
  }
  window.dispatchEvent(new Event(changed));
};

/** Called whenever the knits kept here change, in this tab or another; returns how to stop. */
export const onProjectsChange = (notify: () => void) => {
  const other = (e: StorageEvent) => (e.key === null || e.key.startsWith(prefix)) && notify();
  window.addEventListener(changed, notify);
  window.addEventListener("storage", other);
  return () => {
    window.removeEventListener(changed, notify);
    window.removeEventListener("storage", other);
  };
};

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/** A name to start from: the construction and size. */
export const defaultName = (d: Design) =>
  `${constructions.find((c) => c.id === d.construction)?.label ?? "Jumper"}, ${sizes.find((s) => s.id === d.size)?.label ?? d.size.toUpperCase()}`;

/** What it is, in a line: construction, size, neck, which way it is knitted, and tension. */
export const summary = (d: Design) =>
  `${constructions.find((c) => c.id === d.construction)?.label ?? ""} · ${d.size.toUpperCase()}${d.neck === "plain" ? " · plain neck" : ""}${d.direction === "bottom-up" ? " · from the hem" : ""} · ${d.stitchesPer10cm} × ${d.roundsPer10cm}`;

/** Four yarns fit two bits a stitch: packed, and written as base64. */
export const pin = (yarnOf: Uint8Array): string => {
  const bytes = new Uint8Array(Math.ceil(yarnOf.length / 4));
  for (let i = 0; i < yarnOf.length; i++) bytes[i >> 2] |= (yarnOf[i] & 3) << ((i & 3) * 2);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `${yarnOf.length}:${btoa(s)}`;
};

/** The pinned yarns, if they are for a knitting of `count` fabric stitches: a jumper knitted another way since has none. */
export const unpin = (pinned: string | undefined, count: number): Uint8Array | undefined => {
  if (!pinned) return undefined;
  const [n, data] = pinned.split(":");
  if (Number(n) !== count || !data) return undefined;
  try {
    const s = atob(data);
    const out = new Uint8Array(count);
    for (let i = 0; i < count; i++) out[i] = (s.charCodeAt(i >> 2) >> ((i & 3) * 2)) & 3;
    return out;
  } catch {
    return undefined;
  }
};

/**
 * A knit as a link: #knit/id/progress/cast on, in seconds/name/the design's
 * own hash. Everything but the pinned yarns, which are made again from the
 * design where it is opened and not kept.
 */
export const linkOf = (p: Project) =>
  `#knit/${p.id}/${p.progress}/${Math.round(p.castOn / 1000)}/${encodeURIComponent(p.name).replace(/\//g, "%2F")}/${toHash(p.design).slice(1)}`;

/** A knit from its link, or nothing where the link is not one. */
export const fromLink = (hash: string): Project | undefined => {
  const parts = hash.replace(/^#/, "").split("/");
  if (parts[0] !== "knit" || !/^[0-9a-z]{4,20}$/.test(parts[1] ?? "")) return undefined;
  let name = "My Earth jumper";
  try {
    name = decodeURIComponent(parts[4] ?? "").trim().slice(0, 80) || name;
  } catch {
    // A name mangled on the way: the default.
  }
  return {
    id: parts[1],
    progress: Math.max(0, Math.floor(Number(parts[2]) || 0)),
    castOn: (Number(parts[3]) || Date.now() / 1000) * 1000,
    name,
    design: fromHash(parts.slice(5).join("/")),
  };
};

/**
 * Asking the browser to keep what the site keeps (Sweat Shop's askToKeep): a
 * browser may clear a site's storage for room, or - Safari - after a week
 * unused. Asked once a visit, when there is a knit to keep.
 */
let asked = false;
export const askToKeep = () => {
  if (asked) return;
  asked = true;
  try {
    void navigator.storage?.persist?.().catch(() => undefined);
  } catch {
    // A browser that can't be asked keeps what it keeps.
  }
};

/** Where an earlier version of the page kept the knitting's progress: by construction, neck, size and tension, not the Earth. */
export const legacyProgressKey = (d: Pick<Design, "construction" | "neck" | "size" | "stitchesPer10cm" | "roundsPer10cm">) =>
  `jwle-progress:${d.construction}${d.neck === "plain" ? "-plain" : ""}:${d.size}:${d.stitchesPer10cm}:${d.roundsPer10cm}`;

/** Knitting kept by an earlier version of the page: always from the neck down, as every jumper was then. */
export const legacyProgress = (d: Parameters<typeof legacyProgressKey>[0] & Pick<Design, "direction">): number => {
  if (d.direction === "bottom-up") return 0;
  try {
    return Math.max(0, Number(localStorage.getItem(legacyProgressKey(d))) || 0);
  } catch {
    return 0;
  }
};

export const forgetLegacyProgress = (d: Parameters<typeof legacyProgressKey>[0]) => {
  try {
    localStorage.removeItem(legacyProgressKey(d));
  } catch {
    // Not there.
  }
};

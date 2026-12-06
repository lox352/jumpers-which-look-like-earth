import { describe, expect, it } from "vitest";
import { knit, defaultTension, constructions } from "../design/grade";
import { type Fabric, fabricOf, PIECES } from "./fabric";
import { hangFor } from "./meridians";
import { isFabric, worksInto } from "../knitting/pattern/Stitch";
import type { Knitting } from "../knitting/pattern/knitting";
import { dye, type Links, oneYarnARib, twoARound, yarnStats } from "./dye";
import { ribHoles, ribsOf } from "./ribs";
import { ANTARCTICA, ARCTIC_CIRCLE, decodeGlobe, DESERT_EDGE, globe, globeWith, HEIGHT, WIDTH, yarnAt, Yarn } from "./globe";
import raw from "./globe.txt?raw";
import { aboutPoles, describe as describeM, decode, encode, facing, identity, apply, axisAngle, toLatLon, turned } from "./rotation";

const close = (a: number, b: number, tol = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(tol);

/** Which stitches touch which, as the worker gives them: the next along each round, the one each is worked into, and each rib. */
const linksOf = (knitting: Knitting, f: Fabric): Links => {
  const n = f.ids.length;
  const next = new Int32Array(n).fill(-1);
  const below = new Int32Array(n).fill(-1);
  knitting.rounds.forEach((round, r) => {
    const fab = round.filter((s) => isFabric(knitting.stitches[s]));
    const whole = (knitting.roundKinds[r] ?? "round") === "round";
    fab.forEach((s, c) => {
      const i = f.index[s];
      const p = worksInto(knitting.stitches[s]).find((q) => f.index[q] >= 0);
      if (p !== undefined) below[i] = f.index[p];
      if (whole ? fab.length > 2 : c + 1 < fab.length) next[i] = f.index[fab[(c + 1) % fab.length]];
    });
  });
  return { next, below, rib: ribsOf(knitting, f.index, n).rib };
};

describe("the globe", () => {
  it("has its continents where they are", () => {
    const g = globe();
    expect(yarnAt(g, 0, -30)).toBe(Yarn.Ocean); // mid-Atlantic
    expect(yarnAt(g, 23, 10)).toBe(Yarn.Desert); // Sahara
    expect(yarnAt(g, -80, 0)).toBe(Yarn.Ice); // Antarctica
    expect(yarnAt(g, 50, 10)).toBe(Yarn.Land); // Germany
  });
  it("has desert only on the equator's side of 54 degrees, and beyond it what the raster has as desert as ice", () => {
    const g = globe();
    for (const [lat, lon, where] of [[23, 10, "the Sahara"], [20, 50, "the Empty Quarter"], [-25, 132, "inner Australia"], [-24, -69.5, "the Atacama"], [40, 83, "the Taklamakan"], [-50.5, -69.5, "Patagonia"]] as const)
      expect(yarnAt(g, lat, lon), where).toBe(Yarn.Desert);
    expect(yarnAt(g, 72, 100), "the Taymyr").toBe(Yarn.Ice);
    expect(yarnAt(g, -54.3, -36.7), "South Georgia").toBe(Yarn.Ice);
    const bare = decodeGlobe(raw);
    let turned = 0;
    for (let y = 0; y < HEIGHT; y++) {
      const lat = 90 - ((y + 0.5) * 180) / HEIGHT;
      for (let x = 0; x < WIDTH; x++) {
        if (Math.abs(lat) < DESERT_EDGE) continue;
        expect(g[y * WIDTH + x], `at ${lat.toFixed(2)}`).not.toBe(Yarn.Desert);
        if (bare[y * WIDTH + x] === Yarn.Desert) {
          turned++;
          expect(g[y * WIDTH + x]).toBe(Yarn.Ice);
        }
      }
    }
    expect(turned).toBeGreaterThan(1000);
  });
});

describe("turning the Earth", () => {
  it("puts the place asked for at the front, north up", () => {
    for (const [lat, lon, tilt] of [[10, 15, 0], [-33, 151, 0], [51.5, -0.1, 30], [0, 180, -45]]) {
      const d = describeM(facing(lat, lon, tilt));
      close(d.lat, lat, 1e-9);
      close(((d.lon - lon + 540) % 360) - 180, 0, 1e-9);
      close(d.tilt, tilt, 1e-9);
      const front = apply(facing(lat, lon, tilt), [1, 0, 0]);
      close(Math.asin(front[2]) * 180 / Math.PI, lat, 1e-9);
    }
  });
  it("survives a link", () => {
    const m = turned(facing(20, 30), axisAngle([0, 0, 1], 0.3));
    const back = decode(encode(m))!;
    m.forEach((v, i) => close(v, back[i], 1e-3));
  });
});

describe("each construction on the globe", () => {
  for (const { id: construction } of constructions) {
    const { knitted } = knit({ construction, size: "m", tension: defaultTension });
    const f = fabricOf(knitted.knitting, 10 / 28 / 2, hangFor(construction, "m"));
    const of = (piece: string) => [...f.ids.keys()].filter((i) => f.piece[i] === PIECES.indexOf(piece as never));

    it(`${construction}: the yoke is the north, its divide the equator, the hem and cuffs the south pole`, () => {
      const yoke = of("yoke").map((i) => f.lat[i]);
      expect(Math.min(...yoke)).toBeGreaterThan(-3);
      expect(Math.max(...yoke)).toBeLessThan(85);
      expect(Math.max(...yoke)).toBeGreaterThan(60);
      for (const piece of ["body", "sleeve-right", "sleeve-left"]) {
        const lats = of(piece).map((i) => f.lat[i]);
        expect(Math.max(...lats)).toBeLessThan(0);
        expect(Math.min(...lats)).toBeLessThan(-88);
      }
    });

    it(`${construction}: each column of the yoke is in step with the next`, () => {
      const { stitches, rounds, roundPieces } = knitted.knitting;
      let worst = 0;
      rounds.forEach((round, r) => {
        if (roundPieces[r] !== "yoke") return;
        const lats = round.filter((id) => isFabric(stitches[id])).map((id) => f.lat[f.index[id]]);
        for (let i = 1; i < lats.length; i++) worst = Math.max(worst, Math.abs(lats[i] - lats[i - 1]));
      });
      expect(worst).toBeLessThan(2);
    });

    it(`${construction}: Antarctica is round the hem and the cuffs`, () => {
      const { stitches, rounds, roundPieces } = knitted.knitting;
      const sea = dye(f, facing(0, 15), globe());
      for (const piece of ["body", "sleeve-right", "sleeve-left"]) {
        const last = rounds[roundPieces.lastIndexOf(piece)].filter((id) => isFabric(stitches[id]));
        expect(last.every((id) => sea[f.index[id]] === Yarn.Ice)).toBe(true);
      }
    });

    it(`${construction}: the middle of the front is longitude 0, and the sleeves are over the shoulders`, () => {
      const body = of("body");
      const front = body.filter((i) => Math.abs(f.lon[i]) < 3);
      expect(front.length).toBeGreaterThan(0);
      const meanLon = (piece: string) => {
        const is = of(piece);
        const x = is.reduce((a, i) => a + Math.cos((f.lon[i] * Math.PI) / 180), 0);
        const y = is.reduce((a, i) => a + Math.sin((f.lon[i] * Math.PI) / 180), 0);
        return (Math.atan2(y, x) * 180) / Math.PI;
      };
      // The wearer's right is reached first from the middle of the back: west of the front.
      expect(meanLon("sleeve-right")).toBeLessThan(-60);
      expect(meanLon("sleeve-right")).toBeGreaterThan(-120);
      expect(meanLon("sleeve-left")).toBeGreaterThan(60);
      expect(meanLon("sleeve-left")).toBeLessThan(120);
    });

    it(`${construction}: two a round keeps every round to two yarns`, () => {
      const links = linksOf(knitted.knitting, f);
      const raw = oneYarnARib(dye(f, facing(10, 15), globe()), links.rib);
      const kept = twoARound(f, raw, links);
      expect(yarnStats(f, raw).manyYarnRounds).toBeGreaterThan(0);
      expect(yarnStats(f, kept).manyYarnRounds).toBe(0);
      // No desert: the Sahara's sand knitted as land.
      expect(raw.includes(Yarn.Desert)).toBe(true);
      expect(kept.includes(Yarn.Desert)).toBe(false);
      // At the identity the front of the divide is the Gulf of Guinea.
      const atDivide = of("body").filter((i) => Math.abs(f.lon[i]) < 2 && f.lat[i] > -3);
      const sea = dye(f, identity(), globe());
      expect(atDivide.every((i) => sea[i] === Yarn.Ocean)).toBe(true);
    });

    it(`${construction}: two a round changes a patch of the Earth whole or not at all, Antarctica turning green for a continent level with it`, () => {
      const links = linksOf(knitted.knitting, f);
      const as = (y: number) => (y === Yarn.Desert ? Yarn.Land : y);
      for (const earth of [facing(10, 15), facing(30, 15), facing(20, 150, 30), facing(-20, -60, -30)]) {
        const raw = oneYarnARib(dye(f, earth, globe()), links.rib);
        const kept = twoARound(f, raw, links);
        expect(yarnStats(f, kept).manyYarnRounds).toBe(0);
        // Stitches of one yarn side by side, along the round or up it, stay one yarn: no stripes across a continent.
        for (let i = 0; i < raw.length; i++)
          for (const j of [links.next[i], links.below[i]])
            if (j >= 0 && as(raw[i]) === as(raw[j]) && links.rib[i] === links.rib[j]) expect(kept[i], `${i} and ${j}`).toBe(kept[j]);
      }
      // Turned up by 30 degrees, Antarctica comes up the back level with the Cape: the Cape stays land, and Antarctica is knitted as land.
      const raw = dye(f, facing(30, 15), globe());
      const kept = twoARound(f, oneYarnARib(raw, links.rib), links);
      let land = 0;
      let landKept = 0;
      for (let i = 0; i < raw.length; i++)
        if (links.rib[i] < 0 && as(raw[i]) === Yarn.Land) [land, landKept] = [land + 1, landKept + (kept[i] === Yarn.Land ? 1 : 0)];
      expect(landKept / land).toBeGreaterThan(0.99);
      const karoo = [...f.ids.keys()].filter((i) => {
        const { lat, lon } = toLatLon(apply(facing(30, 15), [f.dir[i * 3], f.dir[i * 3 + 1], f.dir[i * 3 + 2]]));
        return Math.abs(lat + 31) < 2 && Math.abs(lon - 22) < 2;
      });
      expect(karoo.length).toBeGreaterThan(0);
      expect(karoo.every((i) => kept[i] === Yarn.Land)).toBe(true);
    });
  }
});

describe("at another tension", () => {
  it("still has the neck in the far north and Antarctica round every edge", () => {
    const tension = { stitchesPer10cm: 22, roundsPer10cm: 30 };
    const { knitted } = knit({ construction: "fitted", size: "l", tension });
    const k = knitted.knitting;
    const f = fabricOf(k, 10 / tension.stitchesPer10cm / 2, hangFor("fitted", "l"));
    const neck = k.rounds[0].filter((id) => isFabric(k.stitches[id])).map((id) => f.lat[f.index[id]]);
    expect(Math.min(...neck)).toBeGreaterThan(60);
    const sea = dye(f, facing(0, 15), globe());
    for (const piece of ["body", "sleeve-right", "sleeve-left"]) {
      const last = k.rounds[k.roundPieces.lastIndexOf(piece)].filter((id) => isFabric(k.stitches[id]));
      expect(last.every((id) => sea[f.index[id]] === Yarn.Ice)).toBe(true);
    }
  });
});


describe("the ribs", () => {
  it.each(constructions.map((c) => c.id))("finds the %s jumper's neck, hem and two cuffs, each in one yarn", (construction) => {
    const { knitted } = knit({ construction, size: "m", tension: defaultTension });
    const fabric = fabricOf(knitted.knitting);
    const { purl, rib } = ribsOf(knitted.knitting, fabric.index, fabric.ids.length);
    const groups = new Set(rib.filter((g) => g >= 0));
    expect(groups.size).toBe(4);
    // Each rib: about half purls, and its stitches on one piece; the neck's is the first round, cast on.
    for (const g of groups) {
      const at = [...rib.keys()].filter((i) => rib[i] === g);
      const purls = at.filter((i) => purl[i]).length;
      expect(purls / at.length).toBeGreaterThan(0.3);
      expect(new Set(at.map((i) => fabric.piece[i])).size).toBe(1);
    }
    expect(rib[0]).toBe(0);
    // Nothing but the ribs is purled.
    for (let i = 0; i < purl.length; i++) if (purl[i]) expect(rib[i]).toBeGreaterThanOrEqual(0);
    const raw = dye(fabric, facing(20, 0, 0), globe());
    const one = oneYarnARib(raw, rib);
    for (const g of groups) {
      const yarns = [...rib.keys()].filter((i) => rib[i] === g).map((i) => one[i]);
      expect(new Set(yarns).size).toBe(1);
      const counts = [0, 1, 2, 3].map((y) => [...rib.keys()].filter((i) => rib[i] === g && raw[i] === y).length);
      expect(counts[yarns[0]]).toBe(Math.max(...counts));
    }
    for (let i = 0; i < raw.length; i++) if (rib[i] < 0) expect(one[i]).toBe(raw[i]);
  });
});

describe("the neck's and the hem's holes", () => {
  it.each(constructions.map((c) => c.id))("make the %s jumper's neck and hem ice, with the ice caps, the Earth upright", (construction) => {
    const { knitted } = knit({ construction, size: "m", tension: defaultTension });
    const fabric = fabricOf(knitted.knitting, 10 / 28 / 2, hangFor(construction, "m"));
    const { rib } = ribsOf(knitted.knitting, fabric.index, fabric.ids.length);
    const holes = ribHoles(fabric, rib);
    const neck = rib[0];
    const hem = rib[[...rib.keys()].find((i) => fabric.piece[i] === PIECES.indexOf("body") && rib[i] >= 0)!];
    // Points for the neck and the hem only: the neck's within the Arctic circle, the hem's below it.
    expect(new Set(holes.group)).toEqual(new Set([neck, hem]));
    for (let k = 0; k < holes.group.length; k++) {
      const z = holes.dir[k * 3 + 2];
      if (holes.group[k] === neck) expect(z).toBeGreaterThanOrEqual(Math.sin((ARCTIC_CIRCLE * Math.PI) / 180) - 1e-6);
      else expect(z).toBeLessThan(0);
    }
    const cells = globeWith(globe(), { iceCaps: true, newZealand: true });
    const earth = facing(0, 15);
    const raw = dye(fabric, earth, cells);
    const one = oneYarnARib(raw, rib, undefined, { yarns: dye(holes, earth, cells), groups: holes.group, alone: holes.alone });
    expect(one[0]).toBe(Yarn.Ice);
    expect(one[[...rib.keys()].find((i) => rib[i] === hem)!]).toBe(Yarn.Ice);
  });

  it.each(constructions.map((c) => c.id))("make the %s jumper's neck the yarn commonest within its Arctic circle, whatever is under the rib", (construction) => {
    const { knitted } = knit({ construction, size: "m", tension: defaultTension });
    const fabric = fabricOf(knitted.knitting, 10 / 28 / 2, hangFor(construction, "m"));
    const { rib } = ribsOf(knitted.knitting, fabric.index, fabric.ids.length);
    const holes = ribHoles(fabric, rib);
    const cells = globe();
    // The Earth turned, so that the neck's cap is somewhere other than a pole.
    for (const earth of [facing(-30, 20), facing(10, 100), facing(-60, -60)]) {
      const caps = dye(holes, earth, cells);
      const counts = [0, 0, 0, 0];
      for (let k = 0; k < caps.length; k++) if (holes.group[k] === rib[0]) counts[caps[k]]++;
      const one = oneYarnARib(dye(fabric, earth, cells), rib, undefined, { yarns: caps, groups: holes.group, alone: holes.alone });
      expect(counts[one[0]]).toBe(Math.max(...counts));
    }
  });

  it("make the hem, asked to, the yarn commonest within its Antarctic circle alone, as the neck is", () => {
    const { knitted } = knit({ construction: "raglan", size: "m", tension: defaultTension });
    const fabric = fabricOf(knitted.knitting, 10 / 28 / 2, hangFor("raglan", "m"));
    const { rib } = ribsOf(knitted.knitting, fabric.index, fabric.ids.length);
    const hem = rib[[...rib.keys()].find((i) => fabric.piece[i] === PIECES.indexOf("body") && rib[i] >= 0)!];
    // A hem stopping in the Southern Ocean, as the evenly spread map's does: 53 to 62 degrees south.
    const lat = Float32Array.from(fabric.lat, (l, i) => (rib[i] === hem ? -55 : l));
    const holes = ribHoles({ ...fabric, lat }, rib, { hemAlone: true });
    const south = Math.sin((ARCTIC_CIRCLE * Math.PI) / 180);
    for (let k = 0; k < holes.group.length; k++) if (holes.group[k] === hem) expect(holes.dir[k * 3 + 2]).toBeLessThanOrEqual(-south + 1e-6);
    expect(holes.alone[hem]).toBe(1);
    const cells = globeWith(globe(), { iceCaps: true, newZealand: true });
    for (const earth of [facing(0, 15), facing(20, 15), facing(-30, 20), facing(10, 100, 40)]) {
      const caps = dye(holes, earth, cells);
      const counts = [0, 0, 0, 0];
      for (let k = 0; k < caps.length; k++) if (holes.group[k] === hem) counts[caps[k]]++;
      const one = oneYarnARib(dye(fabric, earth, cells), rib, undefined, { yarns: caps, groups: holes.group, alone: holes.alone });
      expect(counts[one[[...rib.keys()].find((i) => rib[i] === hem)!]]).toBe(Math.max(...counts));
    }
    // Upright, that is Antarctica's ice.
    const upright = oneYarnARib(dye(fabric, facing(0, 15), cells), rib, undefined, { yarns: dye(holes, facing(0, 15), cells), groups: holes.group, alone: holes.alone });
    expect(upright[[...rib.keys()].find((i) => rib[i] === hem)!]).toBe(Yarn.Ice);
  });
});

describe("the map's choices", () => {
  const plain = globe();

  it("is the globe itself when nothing is asked", () => {
    expect(globeWith(plain, { iceCaps: false, newZealand: true })).toBe(plain);
  });

  it("puts sea ice over the North Pole and round Antarctica, and nowhere on land", () => {
    const iced = globeWith(plain, { iceCaps: true, newZealand: true });
    expect(yarnAt(plain, 89, 0)).toBe(Yarn.Ocean);
    expect(yarnAt(iced, 89, 0)).toBe(Yarn.Ice);
    expect(yarnAt(iced, 85, 120)).toBe(Yarn.Ice);
    // The Weddell Sea's pack, and the open sea north of it.
    expect(yarnAt(iced, -68, -45)).toBe(Yarn.Ice);
    expect(yarnAt(iced, -60, -45)).toBe(Yarn.Ocean);
    // The Norwegian Sea stays open, and Europe is as it was.
    expect(yarnAt(iced, 70, 5)).toBe(Yarn.Ocean);
    for (let i = 0; i < plain.length; i++) if (plain[i] !== Yarn.Ocean) expect(iced[i]).toBe(plain[i]);
  });

  it("has ice only beyond 54 degrees, and Antarctica all ice, with the sea ice or without", () => {
    for (const iceCaps of [false, true]) {
      const cells = globeWith(plain, { iceCaps, newZealand: true });
      let lowIce = 0;
      let bare = 0;
      for (let y = 0; y < HEIGHT; y++) {
        const lat = 90 - ((y + 0.5) * 180) / HEIGHT;
        for (let x = 0; x < WIDTH; x++) {
          const c = cells[y * WIDTH + x];
          if (Math.abs(lat) < DESERT_EDGE && c === Yarn.Ice) lowIce++;
          if (lat < -ANTARCTICA && (c === Yarn.Land || c === Yarn.Desert)) bare++;
        }
      }
      expect([lowIce, bare]).toEqual([0, 0]);
    }
    // A speck of the raster's ice in the Sahara, in Niger, is the desert round it.
    expect(yarnAt(decodeGlobe(raw), 17.5, 11.2)).toBe(Yarn.Ice);
    expect(yarnAt(plain, 17.5, 11.2)).toBe(Yarn.Desert);
    // Greenland and Svalbard still ice; Tierra del Fuego still land.
    expect(yarnAt(plain, 72, -40)).toBe(Yarn.Ice);
    expect(yarnAt(plain, -54.5, -68)).toBe(Yarn.Land);
  });

  it("leaves New Zealand out as sea, and nowhere else", () => {
    const without = globeWith(plain, { iceCaps: false, newZealand: false });
    expect(yarnAt(plain, -43, 171)).toBe(Yarn.Land);
    expect(yarnAt(without, -43, 171)).toBe(Yarn.Ocean);
    expect(yarnAt(without, -38, 176)).toBe(Yarn.Ocean);
    expect(yarnAt(without, -33, 151)).toBe(yarnAt(plain, -33, 151));
    let changed = 0;
    for (let i = 0; i < plain.length; i++) if (without[i] !== plain[i]) changed++;
    expect(changed).toBeGreaterThan(100);
    expect(changed).toBeLessThan(2000);
  });
});

describe("one finger's turn", () => {
  // Looking at the front: right is the wearer's right (-y), up the jumper (z), towards us the front (x).
  const view = { right: [0, -1, 0] as [number, number, number], up: [0, 0, 1] as [number, number, number], toward: [1, 0, 0] as [number, number, number] };
  const pole = (m: number[]) => [m[6], m[7], m[8]];

  it("spins the Earth about its poles, the poles kept where they are, whichever way it is dragged", () => {
    for (const start of [facing(0, 15), facing(20, 40, 30)]) {
      for (const [dx, dy] of [[80, 0], [0, 80], [50, -30]]) {
        const after = turned(start, aboutPoles(start, view, dx, dy, 0.006, 0));
        pole(after).forEach((v, k) => expect(v).toBeCloseTo(pole(start)[k], 9));
      }
    }
  });

  it("with the poles up the jumper, takes a drag across to a turn of longitude, the face following the finger", () => {
    const start = facing(0, 15);
    const after = describeM(turned(start, aboutPoles(start, view, 100, 0, 0.006, 0)));
    expect(after.lat).toBeCloseTo(0, 6);
    expect(after.tilt).toBeCloseTo(0, 6);
    // Dragged right, the front carried off to the right: what comes to the front is from further west.
    expect(after.lon).toBeCloseTo(15 - (100 * 0.006 * 180) / Math.PI, 6);
  });

  it("with a pole facing us, turns it by the drag's turn round the middle", () => {
    const start = facing(90, 0);
    const turn = aboutPoles(start, view, 0, 0, 0.006, 0.3);
    const after = turned(start, turn);
    pole(after).forEach((v, k) => expect(v).toBeCloseTo(pole(start)[k], 9));
    // A real turn, of the drag's own angle.
    const cos = (turn[0] + turn[4] + turn[8] - 1) / 2;
    expect(Math.acos(Math.min(1, cos))).toBeCloseTo(0.3, 6);
  });
});

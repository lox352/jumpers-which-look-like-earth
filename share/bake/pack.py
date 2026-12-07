#!/usr/bin/env python3
"""python3 share/bake/pack.py <bake dir> <out dir>

Packs what bake.mjs baked into what the link maker reads (see share/README.md).

A card is coloured, not drawn: each pixel of a jumper on it is a stitch's yarn
lit as the stitch is lit there. From the bake's three passes - the stitches
white, black, and numbered - each pixel gets the light on it (W, from white
less black, the yarn's own colour standing in for white's) and its stitch; a
yarn of linear colour A looks there as srgb(A * W + K), K the little the
black pass still reflects. W is kept as one of a few dozen shades, the same
for every shape, so a card's palette - the ground's, the yarns' for the
stripe, and each yarn in every shade and at each of three coverages of the
jumper's edge - fits 256 colours, and every pixel is a palette index: a
stitch and a code, or the ground's own index.

Out of it come:
  common.json          the palette's makings, the same for every card
  ground-mcu.idx       the card's ground as palette indices, 1200 x 640
  cells-*.bin          the globe's four maps, as the bake drew them
  cube-*.bin           each on a cube's faces, coarsely, for the kernel's
                       shortcut (cube_of)
  <shape>/<map>.card   all a card in four yarns needs of a shape for one of its
                       maps, read in one go: the direction on the Earth of
                       each stitch the card shows or that is in a rib, as runs
                       of stitches, and the ribs' holes' (src/earth/ribs); the
                       ribs, as runs of stitches; and each pixel of the card
                       the jumper or the stripe is in, by MCU (16 x 16
                       pixels), as its place in the MCU's own short table of
                       stitches and its code
  <shape>/<map>.rest   the rest, for a card in two yarns a round, whose rule
                       reads every stitch: the other stitches' directions,
                       where each round starts, and the stitch each is worked
                       into, as runs of one step
Each laid out as src/card.ts reads it (readShape, readRest), for the kernel
(kernel/src) to read. A card shows the jumper from the front, so a card in
four yarns reads about half of what one of the whole jumper would.
"""
import json
import os
import shutil
import sys

import numpy as np

WIDTH, HEIGHT = 1200, 630
VW, VH, TOP, LEFT = 600, 580, 30, 300  # the view from the front, and where it sits on the card (src/ui/card's CARD_VIEW)
MW, MH = WIDTH // 16, (HEIGHT + 15) // 16
L, E = 51, 3  # shades, and coverages of the jumper's edge
EDGE_ALPHA = [0.25, 0.5, 0.75]
TAIL, SPLIT = 12, 137.0  # the darkest shades spread evenly below SPLIT (the white pass's encoded green), the rest fitted
MARKERS = [(255, 0, 0), (0, 255, 0), (0, 0, 255), (255, 0, 255)]  # the stripe's yarns, as bake.ts draws the ground
MAPS = ["sides", "radial", "conformal-folded", "conformal-seam", "even-folded", "even-seam"]
CUBE = 256  # each cube map face's texels along an edge: as kernel/src/dye.rs reads them
CARD, REST = 0x33445243, 0x33545352  # "CRD3", "RST3": the files' magic numbers, and which way they are laid out


def lin(c):
    c = c / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def srgb(l):
    l = np.clip(l, 0, 1)
    return np.where(l <= 0.0031308, l * 12.92, 1.055 * l ** (1 / 2.4) - 0.055) * 255


def hexrgb(h):
    return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], float)


def views(shape_dir):
    """The view's coverage, light and stitch per pixel."""
    out = {}
    for v in ["front"]:
        white = np.fromfile(f"{shape_dir}/{v}.white.rgba", np.uint8).reshape(VH, VW, 4).astype(float)
        black = np.fromfile(f"{shape_dir}/{v}.black.rgba", np.uint8).reshape(VH, VW, 4).astype(float)
        ids = np.fromfile(f"{shape_dir}/{v}.ids.u32", np.uint32).reshape(VH, 2, VW, 2).transpose(0, 2, 1, 3).reshape(VH, VW, 4)
        # The pixel's stitch: the commonest of the four numbered points in it.
        counts = np.stack([(ids == ids[..., k:k + 1]).sum(-1) * (ids[..., k] > 0) for k in range(4)], -1)
        pick = np.take_along_axis(ids, counts.argmax(-1)[..., None], -1)[..., 0]
        stitch = pick.astype(np.int64) - 1
        a = white[..., 3] / 255.0
        # A pixel at the edge with no stitch of its own takes its neighbours' commonest.
        for y, x in np.argwhere((a >= 0.125) & (stitch < 0)):
            near = stitch[max(0, y - 1):y + 2, max(0, x - 1):x + 2].ravel()
            near = near[near >= 0]
            if len(near):
                vals, c = np.unique(near, return_counts=True)
                stitch[y, x] = vals[c.argmax()]
        out[v] = dict(a=a, W=(lin(white[..., :3]) - lin(black[..., :3])) / 0.5, K=lin(black[..., :3]), stitch=stitch)
    return out


def cube_of(cells):
    """The globe, a map of 1080 x 540 cells, on a cube's six faces of CUBE x CUBE texels: each texel the yarn of every
    cell under it, or 0xFF where there is more than one. The kernel's shortcut (kernel/src/dye.rs, dyeRunsCube) takes a
    stitch's yarn from its texel where the texel has one, and works out its cell only where it has not - near a coast.
    A face is the points whose largest component, x, y or z, is that one and of that sign; u and v the other two, in
    that order, over it, from -1 to 1 across the face's texels. So that the shortcut is never wrong, each cell's yarn
    is in every texel any point of it could be looked up in: on every face all of its corners are well within (the
    lookup's face's component is at least 1/sqrt(3) at every point it looks up, the cell's corners within a cell's
    size of that), over its corners' bounding box there - the cell's own edges bulge from it by far less than a texel
    - and a texel more all round, for the lookup's rounding, which is far less again."""
    rows, cols = cells.shape
    th = np.arange(rows + 1) * np.pi / rows
    ph = -np.pi + np.arange(cols + 1) * np.pi / rows
    T, P = np.meshgrid(th, ph, indexing="ij")
    C = np.stack([np.sin(T) * np.cos(P), np.sin(T) * np.sin(P), np.cos(T)], -1)
    bits = (1 << cells).astype(np.uint8)
    mask = np.zeros((6, CUBE, CUBE), np.uint8)
    for face in range(6):
        axis, sign = face // 2, 1 - 2 * (face % 2)
        a, b = [i for i in range(3) if i != axis]
        m = C[..., axis] * sign
        ok = m > 0.5
        with np.errstate(divide="ignore", invalid="ignore"):
            u = np.where(ok, (C[..., a] / m + 1) / 2 * CUBE, 0)
            v = np.where(ok, (C[..., b] / m + 1) / 2 * CUBE, 0)
        corners = lambda g: np.stack([g[:-1, :-1], g[1:, :-1], g[:-1, 1:], g[1:, 1:]], -1)
        inside = corners(ok).all(-1)
        cu, cv = corners(u), corners(v)
        lo_u, hi_u = np.floor(cu.min(-1)).astype(int) - 1, np.floor(cu.max(-1)).astype(int) + 1
        lo_v, hi_v = np.floor(cv.min(-1)).astype(int) - 1, np.floor(cv.max(-1)).astype(int) + 1
        r, c = np.nonzero(inside & (hi_u >= 0) & (lo_u < CUBE) & (hi_v >= 0) & (lo_v < CUBE))
        lo_u, hi_u, lo_v, hi_v, b8 = lo_u[r, c], hi_u[r, c], lo_v[r, c], hi_v[r, c], bits[r, c]
        for du in range((hi_u - lo_u).max() + 1):
            for dv in range((hi_v - lo_v).max() + 1):
                iu, iv = lo_u + du, lo_v + dv
                k = (iu <= hi_u) & (iv <= hi_v) & (iu >= 0) & (iu < CUBE) & (iv >= 0) & (iv < CUBE)
                np.bitwise_or.at(mask[face], (iu[k], iv[k]), b8[k])
    out = np.full(mask.shape, 0xFF, np.uint8)
    for y in range(4):
        out[mask == 1 << y] = y
    assert (mask != 0).all(), "a texel with no cell"
    return out


def runs_of(mask):
    """The runs of stitches a mask is true for: each one's first stitch and how many."""
    d = np.diff(np.concatenate([[0], mask.astype(np.int8), [0]]))
    starts, ends = np.flatnonzero(d == 1), np.flatnonzero(d == -1)
    return np.stack([starts, ends - starts], 1).astype(np.uint32).reshape(-1, 2)


def fit_shades(samples):
    """The shades: TAIL spread evenly over the dark tail, the rest fitted (1-D k-means) where most pixels are.
    Returns the edges between them (in the white pass's encoded green) and each one's mean light (linear RGB)."""
    allW = np.concatenate(samples).astype(float)
    enc = srgb(allW[:, 1] * 0.5)
    lo = enc.min()
    tail = lo + (np.arange(TAIL) + 0.5) * (SPLIT - lo) / TAIL
    body = enc[enc >= SPLIT]
    c = np.quantile(body, (np.arange(L - TAIL) + 0.5) / (L - TAIL))
    for _ in range(40):
        k = np.searchsorted((c[1:] + c[:-1]) / 2, body)
        sums = np.bincount(k, body, len(c))
        counts = np.bincount(k, None, len(c))
        c = np.where(counts > 0, sums / np.maximum(counts, 1), c)
    centres = np.concatenate([tail, c])
    edges = (centres[1:] + centres[:-1]) / 2
    k = np.searchsorted(edges, enc)
    counts = np.bincount(k, None, L)
    means = np.stack([np.bincount(k, allW[:, ch], L) for ch in range(3)], 1) / np.maximum(counts, 1)[:, None]
    fallback = np.repeat(((centres / 255) ** 2.2 * 2)[:, None], 3, 1)
    return edges, np.where(counts[:, None] > 0, means, fallback)


def main(bake, out):
    os.makedirs(out, exist_ok=True)
    shapes = sorted(d for d in os.listdir(bake) if os.path.exists(f"{bake}/{d}/meta.json"))
    print(len(shapes), "shapes")

    # The ground, as palette indices: the glow's ramp and each ink's over the paper, the stripe by its markers.
    light, paper = hexrgb("#fbf9f4"), hexrgb("#f3efe7")
    palette = [light + (paper - light) * k / 11 for k in range(12)]
    for ink in ["#1c1b18", "#4c4a44", "#7a766c"]:
        palette += [paper + (hexrgb(ink) - paper) * k / 7 for k in range(1, 8)]
    palette = np.array(palette).round().clip(0, 255)
    B = len(palette)
    STRIPE, LEVEL = B, B + 4
    assert LEVEL + 4 * (L + E) <= 256
    g = np.fromfile(f"{bake}/shared/ground.rgba", np.uint8).reshape(HEIGHT, WIDTH, 4)[..., :3].astype(float)
    idx = np.zeros((HEIGHT, WIDTH), np.uint8)
    marked = np.zeros((HEIGHT, WIDTH), bool)
    for k, m in enumerate(MARKERS):
        s = np.all(g == m, -1)
        idx[s] = STRIPE + k
        marked |= s
    px = g[~marked]
    idx[~marked] = ((px[:, None, :] - palette[None]) ** 2).sum(-1).argmin(1)
    padded = np.zeros((MH * 16, WIDTH), np.uint8)
    padded[:HEIGHT] = idx
    padded[HEIGHT:] = idx[HEIGHT - 1]
    padded.tofile(f"{out}/ground-mcu.idx")
    for f in os.listdir(f"{bake}/shared"):
        if f.startswith("cells-"):
            shutil.copy(f"{bake}/shared/{f}", f"{out}/{f}")
            cube_of(np.fromfile(f"{bake}/shared/{f}", np.uint8).reshape(540, 1080)).tofile(f"{out}/{f.replace('cells-', 'cube-')}")

    # The shades, the black pass's light and the edges', from every shape alike.
    samples, Ks, edge_w, edge_g = [], [], [], []
    for key in shapes:
        V = views(f"{bake}/{key}")
        for v, x0 in [("front", LEFT)]:
            d = V[v]
            solid = (d["a"] >= 0.875) & (d["stitch"] >= 0)
            samples.append(d["W"][solid][::8].astype(np.float32))
            Ks.append(d["K"][solid].mean(0))
            e = (d["a"] >= 0.125) & (d["a"] < 0.875) & (d["stitch"] >= 0)
            edge_w.append(d["W"][e])
            edge_g.append(g[TOP:TOP + VH, x0:x0 + VW][e])
    edges, shades = fit_shades(samples)
    K = np.mean(Ks, 0)
    common = {
        "width": WIDTH, "height": HEIGHT, "mcuWide": MW, "mcuHigh": MH,
        "B": B, "L": L, "E": E, "stripe": STRIPE, "level": LEVEL,
        "ground": palette.astype(int).ravel().tolist(), "shades": shades.ravel().tolist(), "K": K.tolist(),
        "edgeLight": np.concatenate(edge_w).mean(0).tolist(), "edgeGround": np.concatenate(edge_g).mean(0).tolist(), "edgeAlpha": EDGE_ALPHA,
    }
    json.dump(common, open(f"{out}/common.json", "w"))

    def pad16(b):
        return b + bytes(-len(b) % 16)

    for key in shapes:
        S, O = f"{bake}/{key}", f"{out}/{key}"
        os.makedirs(O, exist_ok=True)
        meta = json.load(open(f"{S}/meta.json"))
        n = meta["n"]
        R = meta["rounds"]
        V = views(S)
        # Each pixel of the card (out to whole MCUs) a stitch and a code, or the stitch past the last and the ground's index.
        st = np.full((MH * 16, WIDTH), n, np.uint32)
        code = padded.astype(np.uint32)
        for v, x0 in [("front", meta["view"].get("left", LEFT))]:
            d = V[v]
            keep = (d["a"] >= 0.125) & (d["stitch"] >= 0)
            shade = np.searchsorted(edges, srgb(d["W"][..., 1] * 0.5))
            c = np.where(d["a"] >= 0.875, shade, L + np.clip(np.round(d["a"] * 4) - 1, 0, E - 1))
            ys, xs = np.nonzero(keep)
            st[TOP + ys, x0 + xs] = d["stitch"][ys, xs]
            code[TOP + ys, x0 + xs] = c[ys, xs]
        # The MCUs the jumper or the stripe is in: each its table of the stitches in it, and each pixel its place there and its code.
        mcus, sizes, tables, pix = [], [], [], []
        for my in range(MH):
            for mx in range(MW):
                s = st[my * 16:my * 16 + 16, mx * 16:mx * 16 + 16].ravel()
                c = code[my * 16:my * 16 + 16, mx * 16:mx * 16 + 16].ravel()
                if (s != n).any() or ((c >= STRIPE) & (c < STRIPE + 4)).any():
                    table, place = np.unique(s, return_inverse=True)
                    assert len(table) <= 256 and c.max() < 256
                    mcus.append(my * MW + mx)
                    sizes.append(len(table))
                    tables.append(table)
                    pix.append(place | (c << 8))
        assert n < 1 << 24
        tables = np.concatenate(tables).astype(np.uint32)
        # The rounds, knitted one after another: where each starts.
        rounds = np.fromfile(f"{S}/round.i32", np.int32)
        assert (np.diff(rounds) >= 0).all() and rounds.min() >= 0 and rounds.max() < R, "rounds out of order"
        first = np.searchsorted(rounds, np.arange(R + 1)).astype(np.uint32)
        # The ribs, as runs of stitches: the first, how many, which rib.
        rib = np.fromfile(f"{S}/rib.i32", np.int32)
        assert rib.max() < 64, "the kernel counts at most 64 ribs"
        edges_at = np.flatnonzero(np.diff(np.concatenate([[-1], rib, [-1]])) != 0)
        runs = [(a, b - a, rib[a]) for a, b in zip(edges_at[:-1], edges_at[1:]) if rib[a] >= 0]
        runs = np.array(runs, np.uint32).reshape(-1, 3)
        # The stitch each is worked into, as runs of one step: each run's first stitch, and the step back to the stitch
        # below, 0 for none (a stitch is never worked into itself).
        below = np.fromfile(f"{S}/below.i32", np.int32)
        assert len(below) == n and below.max() < n, "a stitch worked into one that is not there"
        step = np.where(below >= 0, np.arange(n) - below, 0)
        assert (step[below >= 0] != 0).all(), "a stitch worked into itself"
        starts = np.concatenate([[0], np.flatnonzero(np.diff(step)) + 1])
        steps = np.stack([starts, step[starts]], 1).astype(np.int32)
        # The stitches a card in four yarns reads: those it shows, and the ribs' - a rib is in the yarn under most of it.
        # Every other stitch is read only by the rule for two yarns a round.
        need = np.zeros(n, bool)
        need[tables[tables < n]] = True
        need[rib >= 0] = True
        want, gaps = runs_of(need), runs_of(~need)
        common_part = (
            pad16(want.tobytes()),
            pad16(runs.tobytes()),
            pad16(np.array(mcus, np.uint16).tobytes()) + pad16(np.array(sizes, np.uint16).tobytes()) + pad16(tables.tobytes())
            + np.concatenate(pix).astype(np.uint16).tobytes(),
            pad16(first.tobytes()) + pad16(steps.tobytes()) + pad16(gaps.tobytes()),
        )
        sizes_of = (len(runs), len(mcus), sum(sizes))
        holes, size, rest_size = {}, 0, 0
        for name in MAPS:
            dir = np.fromfile(f"{S}/dir-{name}.f32", np.float32).reshape(-1, 3)
            hdir = np.fromfile(f"{S}/holes-{name}.dir.f32", np.float32).reshape(-1, 3)
            group = np.fromfile(f"{S}/holes-{name}.group.i32", np.int32)
            alone = np.fromfile(f"{S}/holes-{name}.alone.u8", np.uint8)
            assert len(dir) == n and len(group) == len(hdir) and (len(group) == 0 or group.max() < 64)
            head = np.array([CARD, n, len(group), R, *sizes_of, len(alone), len(steps), len(want), need.sum(), len(gaps), n - need.sum(), 0, 0, 0],
                            np.uint32).tobytes()
            body = (head + common_part[0] + pad16(dir[need].tobytes()) + pad16(hdir.tobytes()) + common_part[1]
                    + pad16(group.astype(np.uint8).tobytes()) + pad16(alone.tobytes()) + common_part[2])
            rest = np.array([REST, n, R, len(steps), len(gaps), n - need.sum()] + [0] * 10, np.uint32).tobytes() + common_part[3] + dir[~need].tobytes()
            open(f"{O}/{name}.card", "wb").write(body)
            open(f"{O}/{name}.rest", "wb").write(rest)
            holes[name] = len(group)
            size, rest_size = max(size, len(body)), max(rest_size, len(rest))
        json.dump({"n": n, "rounds": R, "mcus": len(mcus), "holes": holes, "runs": len(runs), "steps": len(steps), "want": len(want),
                   "need": int(need.sum())}, open(f"{O}/meta.json", "w"))
        print(key, "n", n, "MCUs", len(mcus), "table", sum(sizes), "runs", len(runs), "steps", len(steps), "read", f"{need.mean():.0%}",
              "in", len(want), "runs; MB a card", round(size / 1e6, 2), "and the rest", round(rest_size / 1e6, 2))

if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])

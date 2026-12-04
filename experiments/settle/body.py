# A body for a jumper to settle on: Anny (NAVER Labs' parametric body model; code Apache 2.0, shapes from MakeHuman under CC0), fitted to a
# size's chest and a stature as Sweat Shop's scripts/bodies/anny_body.py does (made wider, or narrower, where Anny cannot reach the chest),
# her arms let down to hang ARM degrees from upright or further out, as far as they must to clear her sides, and written out twice: as a
# signed distance field of the body filled in as a 5cm ball rolled over it would leave it (what knitting lies on), and as a mesh, whole, to
# draw her by.
# usage: python3 body.py <out dir> [chest cm] [stature cm] [gender 0 man .. 1 woman] [arm degrees]
import sys, json, math, os
import numpy as np, torch, anny
from scipy import ndimage

out = sys.argv[1]
CHEST = float(sys.argv[2]) if len(sys.argv) > 2 else 96.0
STATURE = float(sys.argv[3]) if len(sys.argv) > 3 else 175.5
GENDER = float(sys.argv[4]) if len(sys.argv) > 4 else 0.0
ARM = float(sys.argv[5]) if len(sys.argv) > 5 else 9.0
AGE, FILL = 0.78, 5.0
os.makedirs(out, exist_ok=True)

model = anny.Anny().to(dtype=torch.float32)
labels = list(model.bone_labels)
F = model.faces.numpy()
if F.shape[1] == 4:  # quads to triangles
    F = np.concatenate([F[:, [0, 1, 2]], F[:, [0, 2, 3]]])

def body(height, weight, pose=None):
    return model(phenotype_kwargs=dict(gender=GENDER, age=AGE, muscle=weight, weight=weight, height=height, proportions=0.5), pose_parameters=pose)

# Anny: x to her left, y to her back, z up, metres. Here: x to the wearer's left, y up, z to the front, centimetres.
def mine(a):
    a = np.asarray(a, dtype=np.float64) * 100
    return np.stack([a[..., 0], a[..., 2], -a[..., 1]], axis=-1)

def section(V, y):
    d = V[:, 1] - y; tri = d[F]; pts = []
    for a, b in ((0, 1), (1, 2), (2, 0)):
        da, db = tri[:, a], tri[:, b]; c = da * db < 0; t = da[c] / (da[c] - db[c])
        pa, pb = V[F[c, a]], V[F[c, b]]; pts.append(pa + (pb - pa) * t[:, None])
    return np.concatenate(pts)[:, [0, 2]]

def hull(points):
    pts = sorted(set(map(tuple, np.round(points, 4))))
    def half(seq):
        h = []
        for p in seq:
            while len(h) >= 2 and (h[-1][0] - h[-2][0]) * (p[1] - h[-2][1]) - (h[-1][1] - h[-2][1]) * (p[0] - h[-2][0]) <= 0: h.pop()
            h.append(p)
        return h
    return np.array(half(pts)[:-1] + half(pts[::-1])[:-1])

def girth(poly): return float(np.sum(np.linalg.norm(poly - np.roll(poly, -1, axis=0), axis=1)))

def measures(height, weight):
    o = body(height, weight)
    V = mine(o["rest_vertices"][0].numpy()); heads = mine(o["rest_bone_heads"][0].numpy())
    stature = V[:, 1].max() - V[:, 1].min(); notch = heads[labels.index("clavicle.L")][1]
    best = 0
    for dy in np.arange(13.0, 21.1, 1.0):
        pts = section(V, notch - dy * stature / 175.5)
        xs = np.sort(np.abs(pts[:, 0])); jump = np.diff(xs) > 1.5
        if not np.any(jump): continue
        gap = np.argmax(jump); best = max(best, girth(hull(pts[np.abs(pts[:, 0]) <= xs[gap] + 1e-6])))
    return dict(stature=stature, chest=best)

hgt, wgt = 0.37, 0.5
def solve(f, x, target):
    for _ in range(8):
        y = f(x)
        if abs(y - target) < 0.1: break
        d = 0.03 if x + 0.03 <= 0.95 else -0.03
        slope = (f(x + d) - y) / d
        if abs(slope) < 1e-6: break
        nx = float(np.clip(x + (target - y) / slope, 0.02, 0.95))
        if nx == x: break
        x = nx
    return x
for _ in range(4):
    hgt = solve(lambda h: measures(h, wgt)["stature"], hgt, STATURE)
    wgt = solve(lambda w: measures(hgt, w)["chest"], wgt, CHEST)
m = measures(hgt, wgt)
print(f"fitted: stature {m['stature']:.1f} chest {m['chest']:.1f}")

def arm_angle(o, side):
    hs = mine(o["bone_poses"][0][:, :3, 3].numpy())
    a, b = hs[labels.index(f"upperarm01.{side}")], hs[labels.index(f"lowerarm01.{side}")]
    return math.degrees(math.atan2(abs(b[0] - a[0]), a[1] - b[1]))
def posed(turn, bend=0.0):
    P = torch.eye(4)[None, None].repeat(1, model.bone_count, 1, 1)
    for side, sign in (("L", 1.0), ("R", -1.0)):
        th = math.radians(turn) * sign
        P[0, labels.index(f"upperarm01.{side}"), :3, :3] = torch.tensor([[math.cos(th), 0, math.sin(th)], [0, 1, 0], [-math.sin(th), 0, math.cos(th)]])
        b = math.radians(bend)
        P[0, labels.index(f"lowerarm01.{side}"), :3, :3] = torch.tensor([[1, 0, 0], [0, math.cos(b), -math.sin(b)], [0, math.sin(b), math.cos(b)]])
    return body(hgt, wgt, P)
def elbow(o):
    """How far the forearm bends forward from the upper arm's line, in degrees."""
    hs = mine(o["bone_poses"][0][:, :3, 3].numpy())
    a, b, c = (hs[labels.index(n)] for n in ("upperarm01.L", "lowerarm01.L", "wrist.L"))
    u, v = b - a, c - b
    angle = math.degrees(math.acos(np.clip(np.dot(u, v) / np.linalg.norm(u) / np.linalg.norm(v), -1, 1)))
    return angle if c[2] > b[2] + u[2] / np.linalg.norm(u) * np.linalg.norm(v) else -angle  # forward is positive
start = arm_angle(posed(0.0), "L")
sgn = 1 if arm_angle(posed(10.0), "L") < start else -1
# Straighten the elbows to a relaxed stand's bend (a turn of the forearm on its own, whatever the upper arm's).
BEND = 12.0
bends = np.arange(-80, 81, 2.0); got = [elbow(posed(sgn * (start - ARM), b)) for b in bends]
bend = float(bends[int(np.argmin(np.abs(np.array(got) - BEND)))])

# Which of her skin each arm moves, by its bones' weights: 1 the left arm, 2 the right, 0 the rest.
parents = list(model.bone_parents)
def in_arm(i, side):
    while i is not None and i >= 0:
        if labels[i] == f"upperarm01.{side}": return True
        i = parents[i]
    return False
idx = model.vertex_bone_indices.numpy(); wts = model.vertex_bone_weights.numpy()
label = np.zeros(idx.shape[0], dtype=np.int8)
arm_weight, arm_bone = {}, {}
for k, side in ((1, "L"), (2, "R")):
    arm_bone[side] = np.array([in_arm(i, side) for i in range(model.bone_count)])
    arm_weight[side] = (wts * arm_bone[side][idx]).sum(axis=1)
    label[arm_weight[side] > 0.5] = k

# Anny is only so big round the chest - about 110cm at this stature - and only so small. Where she cannot be made the size's chest, the nearest
# she can be is made wider and deeper (not taller) to it, as Sweat Shop's bodies are: all of her from the armpits down, none of her at the neck,
# and between them part - a bigger chest does not have as much bigger a neck. Her arms are not made bigger, where she is widened - a bigger chest has no bigger wrists,
# and a cuff knitted to fit a wrist would not go over a forearm made a third bigger - but carried out with her shoulders, whole: each part of
# her skin as much as its arm moves it, by its bones' weights, so that arm and shoulder still meet.
WIDEN = CHEST / m["chest"]
def scaled(P, about, mid_z):
    t = np.clip((about - P[:, 1]) / 12.0, 0.0, 1.0); f = 1 + (WIDEN - 1) * (t * t * (3 - 2 * t))
    Q = P.copy(); Q[:, 0] *= f; Q[:, 2] = mid_z + (P[:, 2] - mid_z) * f
    return Q
def widened(P, about, mid_z, hs, arm_of):
    if abs(WIDEN - 1) <= 0.004: return
    Q = scaled(P, about, mid_z)
    if WIDEN < 1:  # made narrower, her arms too: a thinner body has thinner arms, and carried in whole they crowd her shoulders
        P[:] = Q; return
    for side in "LR":
        joint = hs[labels.index(f"upperarm01.{side}")][None]
        carry = scaled(joint, about, mid_z)[0] - joint[0]
        w = arm_of[side][:, None]
        Q = Q * (1 - w) + (P + carry) * w
    P[:] = Q
def made(arm):
    o = posed(sgn * (start - arm), bend)
    V = mine(o["vertices"][0].numpy()); hs = mine(o["bone_poses"][0][:, :3, 3].numpy())
    about = hs[labels.index("clavicle.L")][1] + 6.5  # a little above the notch at the top of the breastbone
    band = V[(label == 0) & (np.abs(V[:, 1] - (about - 25)) < 3) & (np.abs(V[:, 0]) < 10)]
    mid_z = float((band[:, 2].max() + band[:, 2].min()) / 2)  # widened about the middle of her chest, front to back
    joints = hs.copy()
    widened(V, about, mid_z, joints, arm_weight); widened(hs, about, mid_z, joints, {side: arm_bone[side].astype(float) for side in "LR"})
    return o, V, hs
# Bigger, her arms rest against her sides, and a sleeve and the body beside it have no room between them. They are let down further out,
# a degree at a time, until the upper arm, below the armpit, clears her side as size M's does at the usual angle. (In the armpit itself arm and
# side meet whatever the angle: that is where the sleeve's seam is.)
from scipy.spatial import cKDTree
def clearance(V, hs):
    top = hs[labels.index("upperarm01.L")][1]; wrist = hs[labels.index("wrist.L")][1]
    trunk = cKDTree(V[(label == 0) & (V[:, 1] > top - 75)])
    def gap(lo, hi): return min(float(trunk.query(V[(label == k) & (V[:, 1] > lo) & (V[:, 1] < hi)])[0].min()) for k in (1, 2))
    return gap(top - 25, top - 10), gap(top - 40, top - 25), gap(wrist, top - 40)
CLEAR = 4.9
arm = ARM
o, V, hs = made(arm)
while arm < ARM + 20:
    gaps = clearance(V, hs); print(f"  at {arm:.0f} degrees: {gaps[0]:.1f}, {gaps[1]:.1f}, {gaps[2]:.1f}")
    if gaps[1] >= CLEAR: break
    arm += 1.0; o, V, hs = made(arm)
gaps = clearance(V, hs)
if abs(WIDEN - 1) > 0.004: print(f"widened by {WIDEN:.3f}: Anny reaches {m['chest']:.1f} at this stature")
print(f"elbows {elbow(posed(sgn * (start - ARM))):.1f} -> {elbow(o):.1f} degrees bent (local turn {bend})")
print(f"arms {start:.1f} -> {arm:.0f} degrees from upright; clear of her sides by {gaps[0]:.1f}, {gaps[1]:.1f}, {gaps[2]:.1f}cm")
ARM = arm

# The notch at the top of the breastbone at y = 0, the neck's middle on the upright axis.
joint = hs[labels.index("clavicle.L")][1]
def front_at(y):
    p = section(V, y); p = p[np.abs(p[:, 0]) < 1.0]
    return p[:, 1].max() if len(p) else np.nan
ys = np.arange(joint - 2, joint + 9, 0.1); notch = float(ys[np.nanargmin([front_at(y) for y in ys])])
V[:, 1] -= notch; hs[:, 1] -= notch
neck = section(V, 6.0); neck = neck[np.abs(neck[:, 0]) < 9]
cx, cz = float(neck[:, 0].mean()), float((neck[:, 1].max() + neck[:, 1].min()) / 2)
V[:, 0] -= cx; V[:, 2] -= cz; hs[:, 0] -= cx; hs[:, 2] -= cz
lean0 = math.atan2(hs[labels.index("head")][2] - hs[labels.index("neck01")][2], hs[labels.index("head")][1] - hs[labels.index("neck01")][1])
throat = front_at(0.0)
p15 = section(V, 1.5); neck_half = min(7.5, float(np.abs(p15[:, 0][np.abs(p15[:, 1] - front_at(1.5)) < 5.0]).max()))

# Solid, level by level (inside between odd and even crossings), then filled as a 5cm ball would leave it.
VOX = 0.5
reach = float(np.abs(V[V[:, 1] > -95, 0]).max()) + 10; low, high = float(V[:, 2].min()) - 10, float(V[:, 2].max()) + 10
X0, X1, Y0, Y1, Z0, Z1 = -max(48.0, math.ceil(reach)), max(48.0, math.ceil(reach)), -95.0, 22.0, min(-26.0, math.floor(low)), max(28.0, math.ceil(high))
nx, ny, nz = [int(round((b - a) / VOX)) + 1 for a, b in ((X0, X1), (Y0, Y1), (Z0, Z1))]
xs, zs = X0 + VOX * np.arange(nx), Z0 + VOX * np.arange(nz)
def segments(y):
    d = V[:, 1] - (y + 1e-5); tri = d[F]; sign = tri > 0; mixed = sign.any(axis=1) & ~sign.all(axis=1)
    T = F[mixed]; dd = tri[mixed]; pts = np.zeros((len(T), 3, 2)); hit = np.zeros((len(T), 3), dtype=bool)
    for e, (i, k) in enumerate(((0, 1), (1, 2), (2, 0))):
        da, db = dd[:, i], dd[:, k]; c = (da > 0) != (db > 0); hit[:, e] = c
        t = np.where(c, da / np.where(c, da - db, 1.0), 0.0)
        pts[:, e] = (V[T[:, i]] + (V[T[:, k]] - V[T[:, i]]) * t[:, None])[:, [0, 2]]
    order = np.argsort(~hit, axis=1, kind="stable")[:, :2]; r = np.arange(len(T))
    return pts[r, order[:, 0]], pts[r, order[:, 1]]
def raster(y):
    a, b = segments(y)
    za, zb = a[:, 1][:, None], b[:, 1][:, None]; cross = (za > zs[None, :]) != (zb > zs[None, :])
    with np.errstate(divide="ignore", invalid="ignore"): x = a[:, 0][:, None] + (zs[None, :] - za) / (zb - za) * (b[:, 0] - a[:, 0])[:, None]
    si, zi = np.nonzero(cross); col = np.clip(np.ceil((x[si, zi] - X0) / VOX).astype(int), 0, nx)
    tog = np.zeros((nz, nx + 1), dtype=np.int32); np.add.at(tog, (zi, col), 1)
    return (np.cumsum(tog, axis=1)[:, :nx] % 2).astype(bool)
# The highest the shoulders go, beside the neck and out to the arms: everything up to there is kept, and only above it is the head taken off.
side = (np.abs(V[:, 0]) > 10) & (np.abs(V[:, 0]) < 24) & (V[:, 1] < 20)
SHOULDER_TOP = float(V[side, 1].max())
print(f"shoulders rise to {SHOULDER_TOP:.1f} above the notch")
solid = np.zeros((ny, nz, nx), dtype=bool)
for iy in range(ny):
    y = Y0 + VOX * iy; mask = raster(y)
    throat_at = throat + y * math.tan(lean0) + 0.6
    if y > 9.0:  # the head: only the neck is kept, for the collar to rest on
        axis = hs[labels.index("neck01")][2] + (y - hs[labels.index("neck01")][1]) * math.tan(lean0)
        keep = (zs[:, None] <= throat_at) & ((zs[:, None] < axis) | (np.abs(xs)[None, :] < neck_half + 0.4)) & (np.abs(xs)[None, :] < 24)
        mask &= keep
    elif y > SHOULDER_TOP + 0.5:  # above the shoulders, below the ears: the jaw off, in front of the throat; the neck and the shoulders' slope to it kept
        mask &= ~((zs[:, None] > throat_at) & (np.abs(xs)[None, :] < 9.0))
    solid[iy] = mask
def filled_of(mask, radius=FILL):
    grown = mask | (ndimage.distance_transform_edt(~mask, sampling=VOX) <= radius)
    return mask | (ndimage.distance_transform_edt(grown, sampling=VOX) > radius)
def write_sdf(mask, name):
    sdf = ndimage.distance_transform_edt(~mask, sampling=VOX) - ndimage.distance_transform_edt(mask, sampling=VOX)
    ndimage.gaussian_filter(sdf, 0.8).astype(np.float32).tofile(f"{out}/{name}.f32")  # outside positive, in cm

# The whole body, filled: what the yoke lies on.
write_sdf(filled_of(solid), "sdf")

# And split, the arms from the trunk, by which bones move each part of her skin: so that the jumper's body can lie against her trunk and each
# sleeve round its arm, and the seam under each arm sit where arm and trunk meet - filled whole, the gap between them is solid.
iy, iz, ix = np.nonzero(solid)
pts = np.stack([X0 + VOX * ix, Y0 + VOX * iy, Z0 + VOX * iz], axis=1)
nearest = label[cKDTree(V).query(pts)[1]]
part = np.zeros(solid.shape, dtype=np.int8); part[iy, iz, ix] = nearest + 1  # 1 trunk, 2 left arm, 3 right arm
write_sdf(filled_of(part == 1), "sdf-trunk")
write_sdf(filled_of(part == 2, 2.0) | filled_of(part == 3, 2.0), "sdf-arms")
print(f"split: trunk {(part == 1).sum()}, arms {(part == 2).sum()} + {(part == 3).sum()} cells")

# Landmarks: each arm's line, shoulder to wrist; the neck's base.
def bone(name): return hs[labels.index(name)].round(2).tolist()
meta = dict(voxel=VOX, origin=[X0, Y0, Z0], size=[nx, ny, nz], order="y,z,x", chest=round(m["chest"] * WIDEN, 1), reached=round(m["chest"], 1), widen=round(WIDEN, 4), stature=round(m["stature"], 1), arm=ARM,
            shoulders={s: bone(f"upperarm01.{s}") for s in "LR"}, elbows={s: bone(f"lowerarm01.{s}") for s in "LR"}, wrists={s: bone(f"wrist.{s}") for s in "LR"},
            neck=bone("neck01"), head=bone("head"))
json.dump(meta, open(f"{out}/body.json", "w"), indent=1)
V.astype(np.float32).tofile(f"{out}/vertices.f32"); F.astype(np.uint32).tofile(f"{out}/faces.u32")
print(json.dumps({k: meta[k] for k in ("shoulders", "elbows", "wrists", "neck")}))
print(f"sdf {nx}x{ny}x{nz}, vertices {len(V)}, faces {len(F)}")

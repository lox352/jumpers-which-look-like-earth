//! The knitting drawn in 3D (src/ui/knitting3d.ts): each stitch's frame and
//! the matrix that sets its V there, and the backing behind the stitches, a
//! quad from each stitch to the next along its round, up to the stitches
//! they were worked into, with each corner's normal and the stitch it takes
//! its colour from. The same sums as three.js's Vector3 and
//! computeVertexNormals do them, in the same order, so the mesh is the same
//! to the last bit.

use crate::{part, part_mut};

type V = [f64; 3];

fn len(v: V) -> f64 {
    (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt()
}
fn len_sq(v: V) -> f64 {
    v[0] * v[0] + v[1] * v[1] + v[2] * v[2]
}
/// Vector3.normalize: divided by its length, or by one if that is nothing - divideScalar multiplies by one over it.
fn normalize(v: V) -> V {
    let l = len(v);
    let s = 1.0 / if l == 0.0 || l.is_nan() { 1.0 } else { l };
    [v[0] * s, v[1] * s, v[2] * s]
}
fn cross(a: V, b: V) -> V {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
fn at(p: &[f32], i: usize) -> V {
    [p[3 * i] as f64, p[3 * i + 1] as f64, p[3 * i + 2] as f64]
}

/// Math.hypot as V8 works it out: each over the largest, their squares summed with Kahan's compensation.
fn hypot3(a: f64, b: f64, c: f64) -> f64 {
    let v = [a.abs(), b.abs(), c.abs()];
    let max = v[0].max(v[1]).max(v[2]);
    if max.is_infinite() {
        return f64::INFINITY;
    }
    if v.iter().any(|x| x.is_nan()) {
        return f64::NAN;
    }
    if max == 0.0 {
        return 0.0;
    }
    let (mut sum, mut compensation) = (0.0f64, 0.0f64);
    for x in v {
        let n = x / max;
        let summand = n * n - compensation;
        let preliminary = sum + summand;
        compensation = (preliminary - sum) - summand;
        sum = preliminary;
    }
    sum.sqrt() * max
}

/// meshBuild: n stitches' places, ways across and up (three f32 each), the next along each one's round and the one
/// it is worked into (-1 for none), and its purls. Writes each stitch's matrix (sixteen f32, by columns, as three's
/// InstancedMesh keeps them), and the backing: each quad's six corners' places and normals (three f32 each) and
/// their stitch, room for n quads. Returns how many quads there are.
#[no_mangle]
pub unsafe extern "C" fn meshBuild(
    n: usize,
    p: *const f32,
    across: *const f32,
    up: *const f32,
    next: *const i32,
    below: *const i32,
    purl: *const u8,
    round_height: f64,
    cm_per_unit: f64,
    matrices: *mut f32,
    back_at: *mut f32,
    back_normal: *mut f32,
    back_owner: *mut i32,
) -> usize {
    let (p, across, up) = (part(p, 3 * n), part(across, 3 * n), part(up, 3 * n));
    let (next, below, purl) = (part(next, n), part(below, n), part(purl, n));
    let matrices = part_mut(matrices, 16 * n);
    let (back_at, back_normal, back_owner) = (part_mut(back_at, 18 * n), part_mut(back_normal, 18 * n), part_mut(back_owner, 6 * n));

    // Each stitch's frame: along its round, up to what it is worked into squared to the round, and out of the fabric.
    let mut along = vec![0f32; 3 * n];
    let mut upright = vec![0f32; 3 * n];
    let mut out = vec![0f32; 3 * n];
    let mut width = vec![0f32; n];
    let mut height = vec![0f32; n];
    let mut last_up: V = [0.0, round_height, 0.0];
    for i in 0..n {
        let mut a = at(across, i);
        a = [a[0] * 0.5, a[1] * 0.5, a[2] * 0.5];
        let mut u = at(up, i);
        if len_sq(u) < 1e-8 {
            u = last_up;
        } else {
            last_up = u;
        }
        if len_sq(a) < 1e-8 {
            a = [round_height, 0.0, 0.0];
        }
        width[i] = len(a) as f32;
        height[i] = len(u).min(round_height * 1.8) as f32;
        let o = normalize(cross(a, u));
        let a = normalize(a);
        let u = normalize(cross(o, a));
        for c in 0..3 {
            along[3 * i + c] = a[c] as f32;
            upright[3 * i + c] = u[c] as f32;
            out[3 * i + c] = o[c] as f32;
        }
    }

    // The backing: a quad from each stitch to the next along its round, up to the stitches they were worked into, just
    // behind the stitches, so they stand proud of it.
    let inset = 0.06 / cm_per_unit;
    let mut quads = 0;
    for i in 0..n {
        let j = next[i];
        if j < 0 {
            continue;
        }
        let j = j as usize;
        let (bi, bj) = (below[i], below[j]);
        if bi < 0 || bj < 0 {
            continue;
        }
        let (bi, bj) = (bi as usize, bj as usize);
        let span = hypot3(
            p[bi * 3] as f64 - p[bj * 3] as f64,
            p[bi * 3 + 1] as f64 - p[bj * 3 + 1] as f64,
            p[bi * 3 + 2] as f64 - p[bj * 3 + 2] as f64,
        );
        if span > 4.0 * (width[i] as f64).max(width[j] as f64) {
            continue;
        }
        let v = 6 * quads;
        for (k, s) in [i, j, bj, i, bj, bi].into_iter().enumerate() {
            for c in 0..3 {
                back_at[(v + k) * 3 + c] = (p[s * 3 + c] as f64 - out[s * 3 + c] as f64 * inset) as f32;
            }
            back_owner[v + k] = i as i32;
        }
        // Each triangle's normal, as computeVertexNormals works it out for corners not shared: (c - b) x (a - b), kept as
        // f32, then made one long from that.
        for t in 0..2 {
            let c0 = v + 3 * t;
            let [pa, pb, pc] = [at(back_at, c0), at(back_at, c0 + 1), at(back_at, c0 + 2)];
            let cb = cross([pc[0] - pb[0], pc[1] - pb[1], pc[2] - pb[2]], [pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]]);
            let kept = [cb[0] as f32 as f64, cb[1] as f32 as f64, cb[2] as f32 as f64];
            let normal = normalize(kept);
            for k in 0..3 {
                for c in 0..3 {
                    back_normal[(c0 + k) * 3 + c] = normal[c] as f32;
                }
            }
        }
        quads += 1;
    }

    // The stitches' matrices: a V each, as wide as the stitch is from its neighbours and as tall as it is from what it is
    // worked into; a purl, in the ribs, a little narrower.
    for i in 0..n {
        let w = width[i] as f64 * if purl[i] != 0 { 0.8 } else { 1.0 };
        let h = height[i] as f64;
        let t = (width[i] as f64).min(height[i] as f64);
        let m = &mut matrices[16 * i..16 * i + 16];
        for r in 0..3 {
            m[r] = (along[3 * i + r] as f64 * w) as f32;
            m[4 + r] = (upright[3 * i + r] as f64 * h) as f32;
            m[8 + r] = (out[3 * i + r] as f64 * t) as f32;
            m[12 + r] = p[3 * i + r];
        }
        m[3] = 0.0;
        m[7] = 0.0;
        m[11] = 0.0;
        m[15] = 1.0;
    }
    quads
}

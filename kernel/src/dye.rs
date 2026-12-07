//! Each stitch's yarn for the Earth turned by a matrix: the point of the Earth
//! under each stitch's direction, looked up in the globe, a map of 1080 by 540
//! cells, longitude across and latitude down, from the north pole.
//!
//! Row r holds the points whose height ez is in (cos((r+1)pi/540), cos(r pi/540)],
//! column c those whose longitude, from -pi, is in [c pi/540, (c+1)pi/540). Found
//! without asin or atan2: each by a table of where the boundaries fall, then the
//! boundary itself compared. Built once, by series accurate to the last bit.

use crate::{part, part_mut};
use std::sync::OnceLock;

pub const WIDTH: usize = 1080;
pub const HEIGHT: usize = 540;
const ROW_BINS: usize = 65536;
const TAN_BINS: usize = 4096;
const PI: f64 = 3.141592653589793;

struct Tables {
    /// cos(r pi / 540): row r is ez in (cos_row[r+1], cos_row[r]].
    cos_row: [f64; HEIGHT + 1],
    /// The least row in each bin of ez over [-1, 1].
    row_lut: Box<[u16; ROW_BINS]>,
    /// tan(k pi / 540), k = 0..135: within an octant, the columns' boundaries.
    tan_col: [f64; 136],
    /// The least k in each bin of t over [0, 1].
    tan_lut: Box<[u8; TAN_BINS]>,
}

fn sin_(x: f64) -> f64 {
    let x2 = x * x;
    let (mut term, mut sum) = (x, x);
    for k in 1..30 {
        term *= -x2 / (((2 * k) * (2 * k + 1)) as f64);
        sum += term;
    }
    sum
}

fn cos_(x: f64) -> f64 {
    let x2 = x * x;
    let (mut term, mut sum) = (1.0, 1.0);
    for k in 1..30 {
        term *= -x2 / (((2 * k - 1) * (2 * k)) as f64);
        sum += term;
    }
    sum
}

fn tables() -> &'static Tables {
    static TABLES: OnceLock<Tables> = OnceLock::new();
    TABLES.get_or_init(|| {
        let mut cos_row = [0.0; HEIGHT + 1];
        for (r, c) in cos_row.iter_mut().enumerate() {
            let a = r as f64 * PI / HEIGHT as f64;
            // Reduced about pi/2 for accuracy: cos(a) = sin(pi/2 - a).
            *c = sin_(PI / 2.0 - a);
        }
        cos_row[0] = 1.0;
        cos_row[HEIGHT] = -1.0;
        // From the top bin (ez near 1, row 0) down, the row only grows.
        let mut row_lut: Box<[u16; ROW_BINS]> = vec![0u16; ROW_BINS].into_boxed_slice().try_into().unwrap();
        let mut r = 0;
        for b in (0..ROW_BINS).rev() {
            let hi = -1.0 + (b + 1) as f64 * 2.0 / ROW_BINS as f64;
            while r < HEIGHT - 1 && hi <= cos_row[r + 1] {
                r += 1;
            }
            row_lut[b] = r as u16;
        }
        let mut tan_col = [0.0; 136];
        for (k, t) in tan_col.iter_mut().enumerate() {
            let a = k as f64 * PI / HEIGHT as f64;
            *t = sin_(a) / cos_(a);
        }
        let mut tan_lut: Box<[u8; TAN_BINS]> = vec![0u8; TAN_BINS].into_boxed_slice().try_into().unwrap();
        let mut k = 0;
        for (b, slot) in tan_lut.iter_mut().enumerate() {
            let lo = b as f64 / TAN_BINS as f64;
            while k < 135 && lo >= tan_col[k + 1] {
                k += 1;
            }
            *slot = k as u8;
        }
        Tables { cos_row, row_lut, tan_col, tan_lut }
    })
}

#[inline(always)]
fn row_of(t: &Tables, ez: f64) -> usize {
    let ez = if ez > 1.0 { 1.0 } else if ez < -1.0 { -1.0 } else { ez };
    let mut b = ((ez + 1.0) * (ROW_BINS / 2) as f64) as usize;
    if b >= ROW_BINS {
        b = ROW_BINS - 1;
    }
    let mut r = t.row_lut[b] as usize;
    while r < HEIGHT - 1 && ez <= t.cos_row[r + 1] {
        r += 1;
    }
    r
}

/// floor(atan(t) * 540 / pi) for t in [0, 1].
#[inline(always)]
fn octant(tb: &Tables, t: f64) -> usize {
    let mut b = (t * TAN_BINS as f64) as usize;
    if b >= TAN_BINS {
        b = TAN_BINS - 1;
    }
    let mut k = tb.tan_lut[b] as usize;
    while k < 135 && t >= tb.tan_col[k + 1] {
        k += 1;
    }
    k
}

/// floor((atan2(ey, ex) + pi) * 540 / pi), wrapped into [0, 1080).
#[inline(always)]
fn col_of(tb: &Tables, ex: f64, ey: f64) -> usize {
    let (ax, ay) = (ex.abs(), ey.abs());
    if ax == 0.0 && ay == 0.0 {
        return 540;
    }
    let t = if ax >= ay { ay / ax } else { ax / ay };
    let j = octant(tb, t);
    let col = if ax >= ay {
        // The ceiling of atan(t) * 540 / pi: one more than its floor, but where it is a whole number - 0, or 135 on the diagonal.
        let c = if t == 0.0 || t == 1.0 { j } else { j + 1 };
        if ex > 0.0 {
            if ey >= 0.0 { 540 + j } else { 540 - c }
        } else if ey > 0.0 {
            1080 - c
        } else if ey < 0.0 {
            j
        } else if t == 0.0 {
            0
        } else {
            j
        }
    } else {
        let c = if t == 0.0 { j } else { j + 1 };
        if ey > 0.0 {
            if ex >= 0.0 { 810 - c } else { 810 + j }
        } else if ex > 0.0 {
            270 + j
        } else {
            270 - c
        }
    };
    if col >= WIDTH { col - WIDTH } else { col }
}

/// The cell of the globe under a point: row times 1080, plus column.
pub fn cell_of(ex: f64, ey: f64, ez: f64) -> usize {
    let t = tables();
    row_of(t, ez) * WIDTH + col_of(t, ex, ey)
}

/// Each direction's yarn, x, y and z each, turned by m, looked up in cells.
#[inline(always)]
fn dye_each(t: &Tables, dir: &[f32], m: &[f64], cells: &[u8], out: &mut [u8]) {
    let (m0, m1, m2, m3, m4, m5, m6, m7, m8) = (m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8]);
    for (o, d) in out.iter_mut().zip(dir.chunks_exact(3)) {
        let (x, y, z) = (d[0] as f64, d[1] as f64, d[2] as f64);
        let ex = m0 * x + m1 * y + m2 * z;
        let ey = m3 * x + m4 * y + m5 * z;
        let ez = m6 * x + m7 * y + m8 * z;
        *o = unsafe { *cells.get_unchecked(row_of(t, ez) * WIDTH + col_of(t, ex, ey)) };
    }
}

/// dye: n points' directions, x, y and z each (f32), turned by m (nine f64, by rows), looked up in cells (1080 x 540).
#[no_mangle]
pub unsafe extern "C" fn dye(dir: *const f32, n: usize, m: *const f64, cells: *const u8, out: *mut u8) {
    dye_each(tables(), part(dir, 3 * n), part(m, 9), part(cells, WIDTH * HEIGHT), part_mut(out, n));
}

#[cfg(feature = "card")]
/// dyeRuns: the same for some of a shape's stitches, `nruns` runs of them, each its first stitch and how many, as the
/// link maker's shapes keep them: their directions one run after another, each stitch's yarn at its own place in out.
#[no_mangle]
pub unsafe extern "C" fn dyeRuns(dir: *const f32, runs: *const u32, nruns: usize, m: *const f64, cells: *const u8, out: *mut u8) {
    let (t, m, cells) = (tables(), part(m, 9), part(cells, WIDTH * HEIGHT));
    let mut at = dir;
    for r in part(runs, 2 * nruns).chunks_exact(2) {
        let (first, count) = (r[0] as usize, r[1] as usize);
        dye_each(t, part(at, 3 * count), m, cells, part_mut(out.add(first), count));
        at = at.add(3 * count);
    }
}

#[cfg(feature = "card")]
/// The globe on a cube's faces, for the link maker's shortcut: texels along each face's edge (share/bake/pack.py's
/// cube_of).
const CUBE: usize = 256;

#[cfg(feature = "card")]
/// The same as dye_each, four directions at a time, with a shortcut: each one's texel on the globe's cube map (see
/// pack.py's cube_of), found in f32 lanes, gives its yarn where the texel has one - most of the time, away from the
/// coasts - and only the others are worked out as dye_each works each one out. The map has each cell's yarn in every
/// texel any of the cell's points could be looked up in, so the yarns are dye_each's.
#[inline(always)]
fn dye_each_cube(t: &Tables, dir: &[f32], m: &[f64], cells: &[u8], cube: &[u8], out: &mut [u8]) {
    use core::arch::wasm32::*;
    let count = out.len();
    let s = |i: usize| f32x4_splat(m[i] as f32);
    let (m0, m1, m2, m3, m4, m5, m6, m7, m8) = (s(0), s(1), s(2), s(3), s(4), s(5), s(6), s(7), s(8));
    let half = f32x4_splat(0.5 * CUBE as f32);
    let (top, zero, side) = (i32x4_splat(CUBE as i32 - 1), i32x4_splat(0), i32x4_splat(CUBE as i32));
    let mut i = 0;
    while i + 4 <= count {
        // Four directions, x, y and z each, as x, y and z of four.
        let p = dir[3 * i..3 * i + 12].as_ptr() as *const v128;
        let (a, b, c) = unsafe { (v128_load(p), v128_load(p.add(1)), v128_load(p.add(2))) };
        let x = i32x4_shuffle::<0, 1, 2, 5>(i32x4_shuffle::<0, 3, 6, 6>(a, b), c);
        let y = i32x4_shuffle::<0, 1, 2, 6>(i32x4_shuffle::<1, 4, 7, 7>(a, b), c);
        let z = i32x4_shuffle::<0, 1, 4, 7>(i32x4_shuffle::<2, 5, 5, 5>(a, b), c);
        let ex = f32x4_add(f32x4_add(f32x4_mul(m0, x), f32x4_mul(m1, y)), f32x4_mul(m2, z));
        let ey = f32x4_add(f32x4_add(f32x4_mul(m3, x), f32x4_mul(m4, y)), f32x4_mul(m5, z));
        let ez = f32x4_add(f32x4_add(f32x4_mul(m6, x), f32x4_mul(m7, y)), f32x4_mul(m8, z));
        // The face: the largest component, x before y before z; u and v the other two.
        let (ax, ay, az) = (f32x4_abs(ex), f32x4_abs(ey), f32x4_abs(ez));
        let xs = v128_and(f32x4_ge(ax, ay), f32x4_ge(ax, az));
        let ys = v128_andnot(f32x4_ge(ay, az), xs);
        let zs = v128_not(v128_or(xs, ys));
        let big = v128_bitselect(ax, v128_bitselect(ay, az, ys), xs);
        let signed = v128_bitselect(ex, v128_bitselect(ey, ez, ys), xs);
        let u = v128_bitselect(ey, ex, xs);
        let v = v128_bitselect(ey, ez, zs);
        let face = i32x4_sub(v128_bitselect(zero, v128_bitselect(i32x4_splat(2), i32x4_splat(4), ys), xs), f32x4_lt(signed, f32x4_splat(0.0)));
        let k = f32x4_div(half, big);
        let iu = i32x4_max(zero, i32x4_min(top, i32x4_trunc_sat_f32x4(f32x4_add(f32x4_mul(u, k), half))));
        let iv = i32x4_max(zero, i32x4_min(top, i32x4_trunc_sat_f32x4(f32x4_add(f32x4_mul(v, k), half))));
        let at = i32x4_add(i32x4_mul(i32x4_add(i32x4_mul(face, side), iu), side), iv);
        let texels = [i32x4_extract_lane::<0>(at), i32x4_extract_lane::<1>(at), i32x4_extract_lane::<2>(at), i32x4_extract_lane::<3>(at)];
        for (l, &texel) in texels.iter().enumerate() {
            let one = unsafe { *cube.get_unchecked(texel as usize) };
            out[i + l] = if one != 0xFF { one } else { exact(t, &dir[3 * (i + l)..3 * (i + l) + 3], m, cells) };
        }
        i += 4;
    }
    dye_each(t, &dir[3 * i..], m, cells, &mut out[i..]);
}

#[cfg(feature = "card")]
#[inline(always)]
fn exact(t: &Tables, d: &[f32], m: &[f64], cells: &[u8]) -> u8 {
    let (x, y, z) = (d[0] as f64, d[1] as f64, d[2] as f64);
    let ex = m[0] * x + m[1] * y + m[2] * z;
    let ey = m[3] * x + m[4] * y + m[5] * z;
    let ez = m[6] * x + m[7] * y + m[8] * z;
    unsafe { *cells.get_unchecked(row_of(t, ez) * WIDTH + col_of(t, ex, ey)) }
}

#[cfg(feature = "card")]
/// dyeCube: dye, by the cube map's shortcut (dye_each_cube): the same yarns, sooner.
#[no_mangle]
pub unsafe extern "C" fn dyeCube(dir: *const f32, n: usize, m: *const f64, cells: *const u8, cube: *const u8, out: *mut u8) {
    dye_each_cube(tables(), part(dir, 3 * n), part(m, 9), part(cells, WIDTH * HEIGHT), part(cube, 6 * CUBE * CUBE), part_mut(out, n));
}

#[cfg(feature = "card")]
/// dyeRunsCube: dyeRuns, by the cube map's shortcut: the same yarns, sooner.
#[no_mangle]
pub unsafe extern "C" fn dyeRunsCube(dir: *const f32, runs: *const u32, nruns: usize, m: *const f64, cells: *const u8, cube: *const u8, out: *mut u8) {
    let (t, m, cells, cube) = (tables(), part(m, 9), part(cells, WIDTH * HEIGHT), part(cube, 6 * CUBE * CUBE));
    let mut at = dir;
    for r in part(runs, 2 * nruns).chunks_exact(2) {
        let (first, count) = (r[0] as usize, r[1] as usize);
        dye_each_cube(t, part(at, 3 * count), m, cells, cube, part_mut(out.add(first), count));
        at = at.add(3 * count);
    }
}

/// For checking against the site's own formula: the cell under one point.
#[no_mangle]
pub extern "C" fn cellOf(ex: f64, ey: f64, ez: f64) -> u32 {
    cell_of(ex, ey, ez) as u32
}

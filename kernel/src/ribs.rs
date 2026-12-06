//! Each rib - the neck's, the hem's, each cuff's - in one yarn: the one the
//! Earth puts under most of it. `groups` gives each stitch's rib, or -1 for a
//! stitch in none, which keeps its own. Holes, if given, are what the ribs
//! take their yarn from besides (see src/earth/ribs.ts's ribHoles), each
//! point's yarn and rib: a rib with a hole takes the yarn commonest over the
//! two, each counting for half - so the hem of an Earth with its ice cap is
//! the ice's, though the ice only just reaches the rib round it - and a rib
//! `alone` the yarn commonest over its points alone: the neck, from the Arctic
//! circle's cap.

use crate::part;

/// oneYarnARib: n stitches' yarns and ribs; h holes' yarns and ribs (h = 0 for none, which is not the same as holes
/// given and empty: see `has_holes`); `alone` per rib, `alone_n` of them. Into out, which may be `yarns`.
#[no_mangle]
pub unsafe extern "C" fn oneYarnARib(
    yarns: *const u8,
    groups: *const i32,
    n: usize,
    out: *mut u8,
    has_holes: u32,
    hole_yarns: *const u8,
    hole_groups: *const i32,
    h: usize,
    alone: *const u8,
    alone_n: usize,
) {
    let groups = part(groups, n);
    let mut ribs: i32 = 0;
    for &g in groups {
        ribs = ribs.max(g + 1);
    }
    let ribs = ribs as usize;
    let mut counts = vec![0f64; ribs * 4];
    {
        let yarns = part(yarns, n);
        for i in 0..n {
            if groups[i] >= 0 {
                counts[groups[i] as usize * 4 + yarns[i] as usize] += 1.0;
            }
        }
    }
    if has_holes != 0 {
        let (hy, hg, alone) = (part(hole_yarns, h), part(hole_groups, h), part(alone, alone_n));
        let mut hole = vec![0f64; ribs * 4];
        for i in 0..h {
            if hg[i] >= 0 && (hg[i] as usize) < ribs {
                hole[hg[i] as usize * 4 + hy[i] as usize] += 1.0;
            }
        }
        for g in 0..ribs {
            let r = counts[g * 4] + counts[g * 4 + 1] + counts[g * 4 + 2] + counts[g * 4 + 3];
            let hh = hole[g * 4] + hole[g * 4 + 1] + hole[g * 4 + 2] + hole[g * 4 + 3];
            if hh > 0.0 && g < alone.len() && alone[g] != 0 {
                for y in 0..4 {
                    counts[g * 4 + y] = hole[g * 4 + y];
                }
            } else if r > 0.0 && hh > 0.0 {
                for y in 0..4 {
                    counts[g * 4 + y] = counts[g * 4 + y] / r + hole[g * 4 + y] / hh;
                }
            }
        }
    }
    let mut modal = vec![0u8; ribs];
    for (g, m) in modal.iter_mut().enumerate() {
        let mut best = 0;
        for y in 1..4 {
            if counts[g * 4 + y] > counts[g * 4 + best] {
                best = y;
            }
        }
        *m = best as u8;
    }
    // Read and written a stitch at a time, so out may be yarns itself.
    for i in 0..n {
        let g = groups[i];
        let y = *yarns.add(i);
        *out.add(i) = if g >= 0 { modal[g as usize] } else { y };
    }
}

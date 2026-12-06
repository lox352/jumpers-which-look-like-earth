//! Each rib - the neck's, the hem's, each cuff's - in one yarn: the one the
//! Earth puts under most of it. `groups` gives each stitch's rib, or -1 for a
//! stitch in none, which keeps its own. Holes, if given, are what the ribs
//! take their yarn from besides (see src/earth/ribs.ts's ribHoles), each
//! point's yarn and rib: a rib with a hole takes the yarn commonest over the
//! two, each counting for half - so the hem of an Earth with its ice cap is
//! the ice's, though the ice only just reaches the rib round it - and a rib
//! `alone` the yarn commonest over its points alone: the neck, from the Arctic
//! circle's cap.
//!
//! The rule works on the ribs as runs of stitches, the only ones it changes:
//! the site's are found from each stitch's rib (oneYarnARib), and the link
//! maker's cards keep theirs as runs (oneYarnARibRuns).

use crate::part;

/// A run of stitches in one rib: its first stitch, the stitch past its last, and its rib.
type Run = (usize, usize, usize);

/// The holes: each one's yarn and rib, and for each rib whether its hole alone says its yarn.
type Holes<'a> = (&'a [u8], &'a [i32], &'a [u8]);

/// The rule: n stitches' yarns, the ribs as runs, and the holes if any. Into out, which may be `yarns`.
unsafe fn rule(yarns: *const u8, n: usize, runs: &[Run], holes: Option<Holes>, out: *mut u8) {
    let ribs = runs.iter().map(|r| r.2 + 1).max().unwrap_or(0);
    // Each rib's count of each yarn, in whole numbers, which is quicker and comes to the same.
    let mut whole = vec![0u32; 4 * ribs];
    {
        let yarns = part(yarns, n);
        for &(first, end, g) in runs {
            let count: &mut [u32; 4] = (&mut whole[4 * g..4 * g + 4]).try_into().unwrap();
            for &y in &yarns[first..end] {
                count[y as usize] += 1;
            }
        }
    }
    let mut counts: Vec<f64> = whole.into_iter().map(|w| w as f64).collect();
    if let Some((hy, hg, alone)) = holes {
        let mut hole = vec![0f64; ribs * 4];
        for i in 0..hy.len() {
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
    // Each stitch its own yarn, but in a rib its rib's. Through the pointers, so out may be yarns itself.
    if out as *const u8 != yarns {
        core::ptr::copy(yarns, out, n);
    }
    for &(first, end, g) in runs {
        core::ptr::write_bytes(out.add(first), modal[g], end - first);
    }
}

unsafe fn holes_of<'a>(has_holes: u32, hole_yarns: *const u8, hole_groups: *const i32, h: usize, alone: *const u8, alone_n: usize) -> Option<Holes<'a>> {
    (has_holes != 0).then(|| (part(hole_yarns, h), part(hole_groups, h), part(alone, alone_n)))
}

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
    let mut runs = Vec::new();
    let mut i = 0;
    loop {
        while i < n && groups[i] < 0 {
            i += 1;
        }
        if i >= n {
            break;
        }
        let (first, g) = (i, groups[i]);
        while i < n && groups[i] == g {
            i += 1;
        }
        runs.push((first, i, g as usize));
    }
    rule(yarns, n, &runs, holes_of(has_holes, hole_yarns, hole_groups, h, alone, alone_n), out);
}

#[cfg(feature = "card")]
/// oneYarnARibRuns: the same as the link maker's cards keep it, the ribs as `nruns` runs of stitches, each its first
/// stitch, how many, and its rib, and the holes' ribs a byte each; with holes.
#[no_mangle]
pub unsafe extern "C" fn oneYarnARibRuns(
    yarns: *const u8,
    n: usize,
    runs: *const u32,
    nruns: usize,
    out: *mut u8,
    hole_yarns: *const u8,
    hole_groups: *const u8,
    h: usize,
    alone: *const u8,
    alone_n: usize,
) {
    let runs: Vec<Run> = part(runs, 3 * nruns).chunks_exact(3).map(|r| (r[0] as usize, (r[0] + r[1]) as usize, r[2] as usize)).collect();
    let groups: Vec<i32> = part(hole_groups, h).iter().map(|&g| g as i32).collect();
    rule(yarns, n, &runs, Some((part(hole_yarns, h), &groups, part(alone, alone_n))), out);
}

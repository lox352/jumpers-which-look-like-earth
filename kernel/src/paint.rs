//! A jumper's colours, every frame of a drag, in one call: each stitch's
//! yarn (dye.rs), each rib in one yarn (ribs.rs), kept to two a round if
//! asked (two.rs), the counts the page shows, and the colours drawn - each
//! stitch's, shaded where it is a purl, and the backing's behind it.
//!
//! What a knit and its map fix - each stitch's direction, rib, round and the
//! stitch below, the holes' directions and ribs, which stitches are purls and
//! which stitch owns each corner of the backing - is copied into a painter
//! once, where it stays: a frame hands over only the Earth's turn and the
//! yarns' colours. The same sums as the page's TypeScript did them, in the
//! same order, so the colours are the same to the last bit.

use crate::dye::dye;
use crate::ribs::oneYarnARib;
use crate::two::twoARound;

pub struct Painter {
    n: usize,
    h: usize,
    rounds: usize,
    corners: usize,
    // Fixed by the knit and its map: written by the caller through the pointers below.
    dir: Vec<f32>,
    rib: Vec<i32>,
    round: Vec<i32>,
    below: Vec<i32>,
    purl: Vec<u8>,
    hole_dir: Vec<f32>,
    hole_group: Vec<i32>,
    alone: Vec<u8>,
    owner: Vec<i32>,
    // Written by each frame.
    hole_yarns: Vec<u8>,
    raw: Vec<u8>,
    kept: Vec<u8>,
    stats: [u32; 8],
    colours: Vec<f32>,
    backing: Vec<f32>,
}

/// paintNew: a painter for n stitches in `rounds` rounds, h holes' points over `ribs` ribs, and `corners` corners
/// of backing. Its parts are laid out by the caller through paintPart, then left alone.
#[no_mangle]
pub extern "C" fn paintNew(n: usize, rounds: usize, h: usize, ribs: usize, corners: usize) -> *mut Painter {
    Box::into_raw(Box::new(Painter {
        n,
        h,
        rounds,
        corners,
        dir: vec![0.0; 3 * n],
        rib: vec![-1; n],
        round: vec![0; n],
        below: vec![-1; n],
        purl: vec![0; n],
        hole_dir: vec![0.0; 3 * h],
        hole_group: vec![-1; h],
        alone: vec![0; ribs],
        owner: vec![0; corners],
        hole_yarns: vec![0; h],
        raw: vec![0; n],
        kept: vec![0; n],
        stats: [0; 8],
        colours: vec![0.0; 3 * n],
        backing: vec![0.0; 3 * corners],
    }))
}

/// paintPart: where a painter's part is, to write its fixed parts or read what a frame wrote: 0 the directions,
/// 1 ribs, 2 rounds, 3 stitches below, 4 purls, 5 the holes' directions, 6 their ribs, 7 which ribs go by their
/// holes alone, 8 the backing's corners' stitches; 9 the yarns before two a round, 10 after, 11 the counts (see
/// paint), 12 the stitches' colours, 13 the backing's.
#[no_mangle]
pub unsafe extern "C" fn paintPart(p: *mut Painter, which: u32) -> *mut u8 {
    let p = &mut *p;
    match which {
        0 => p.dir.as_mut_ptr() as *mut u8,
        1 => p.rib.as_mut_ptr() as *mut u8,
        2 => p.round.as_mut_ptr() as *mut u8,
        3 => p.below.as_mut_ptr() as *mut u8,
        4 => p.purl.as_mut_ptr(),
        5 => p.hole_dir.as_mut_ptr() as *mut u8,
        6 => p.hole_group.as_mut_ptr() as *mut u8,
        7 => p.alone.as_mut_ptr(),
        8 => p.owner.as_mut_ptr() as *mut u8,
        9 => p.raw.as_mut_ptr(),
        10 => p.kept.as_mut_ptr(),
        11 => p.stats.as_mut_ptr() as *mut u8,
        12 => p.colours.as_mut_ptr() as *mut u8,
        _ => p.backing.as_mut_ptr() as *mut u8,
    }
}

#[no_mangle]
pub unsafe extern "C" fn paintFree(p: *mut Painter) {
    drop(Box::from_raw(p));
}

/// How much darker a purl is - the back of a stitch, its bump in shadow - and the backing than its stitch.
const PURL: f64 = 0.5;
const BACKING: f64 = 0.62;

/// paint: a frame's yarns. The yarns for the Earth turned by m (nine f64, by rows) on the globe `cells`, each rib in
/// one, and kept to two a round if `two`; and the counts: rounds, rounds wanting more than two yarns, stitches two a
/// round changed, and how many stitches have each yarn.
#[no_mangle]
pub unsafe extern "C" fn paint(p: *mut Painter, m: *const f64, cells: *const u8, two: u32) {
    let p = &mut *p;
    let n = p.n;
    dye(p.dir.as_ptr(), n, m, cells, p.raw.as_mut_ptr());
    dye(p.hole_dir.as_ptr(), p.h, m, cells, p.hole_yarns.as_mut_ptr());
    let raw = p.raw.as_mut_ptr();
    oneYarnARib(raw, p.rib.as_ptr(), n, raw, 1, p.hole_yarns.as_ptr(), p.hole_group.as_ptr(), p.h, p.alone.as_ptr(), p.alone.len());
    if two != 0 {
        twoARound(raw, n, p.round.as_ptr(), p.rounds, p.below.as_ptr(), p.rib.as_ptr(), p.kept.as_mut_ptr());
    } else {
        p.kept.copy_from_slice(&p.raw);
    }
    // The counts, as yarnStats and the page count them.
    let mut seen = vec![0u8; p.rounds];
    let mut has = vec![false; p.rounds];
    let mut changed = 0u32;
    let mut each = [0u32; 4];
    for i in 0..n {
        let r = p.round[i] as usize;
        seen[r] |= 1 << p.raw[i];
        has[r] = true;
        changed += (p.kept[i] != p.raw[i]) as u32;
        each[p.kept[i] as usize] += 1;
    }
    let total = has.iter().filter(|&&h| h).count() as u32;
    let many = (0..p.rounds).filter(|&r| has[r] && seen[r].count_ones() > 2).count() as u32;
    p.stats = [total, many, changed, each[0], each[1], each[2], each[3], 0];
}

/// paintColours: a frame's colours, each stitch's shaded where it is a purl, as f32, and each corner of the backing's
/// from its stitch's: from the kept yarns' part - as the last paint left it, or as the caller wrote it - and `palette`,
/// four yarns' linear red, green and blue as f64; or, if palette is null, from the colours' part as the caller wrote
/// it, a linear colour a stitch.
#[no_mangle]
pub unsafe extern "C" fn paintColours(p: *mut Painter, palette: *const f64) {
    let p = &mut *p;
    let n = p.n;
    let shade = |purl: u8| if purl != 0 { PURL } else { 1.0 };
    if palette.is_null() {
        for i in 0..n {
            for c in 0..3 {
                p.colours[3 * i + c] = (p.colours[3 * i + c] as f64 * shade(p.purl[i])) as f32;
            }
        }
    } else {
        let pal = crate::part(palette, 12);
        for i in 0..n {
            let y = p.kept[i] as usize;
            for c in 0..3 {
                p.colours[3 * i + c] = (pal[3 * y + c] * shade(p.purl[i])) as f32;
            }
        }
    }
    for q in 0..p.corners {
        let s = p.owner[q] as usize;
        for c in 0..3 {
            p.backing[3 * q + c] = (p.colours[3 * s + c] as f64 * BACKING) as f32;
        }
    }
}

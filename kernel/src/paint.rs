//! A frame of a drag, for the page: each stitch's yarn (dye.rs), each rib in
//! one yarn (ribs.rs), kept to two a round if asked (two.rs), and the counts
//! the page shows, in one call (`Yarns`); and the colours drawn - each
//! stitch's, shaded where it is a purl, and the backing's behind it - in
//! another (`Colours`).
//!
//! What a knit and its map fix - each stitch's direction, rib, round and the
//! stitch below, the holes' directions and ribs; which stitches are purls and
//! which stitch each corner of the backing takes its colour from - is copied
//! into them once, where it stays: a frame hands over only the Earth's turn
//! and the yarns' colours. The same sums as the page's TypeScript did them,
//! in the same order, so the colours are the same to the last bit.

use crate::dye::dye;
use crate::ribs::oneYarnARib;
use crate::two::twoARound;
use crate::{part, part_mut};

/// A knit and its map, for each frame's yarns.
pub struct Yarns {
    n: usize,
    h: usize,
    rounds: usize,
    // Fixed by the knit and its map: written by the caller through yarnsPart.
    dir: Vec<f32>,
    rib: Vec<i32>,
    round: Vec<i32>,
    below: Vec<i32>,
    hole_dir: Vec<f32>,
    hole_group: Vec<i32>,
    alone: Vec<u8>,
    // Written by each frame.
    hole_yarns: Vec<u8>,
    raw: Vec<u8>,
    kept: Vec<u8>,
    stats: [u32; 8],
}

/// yarnsNew: for n stitches in `rounds` rounds, and h holes' points over `ribs` ribs. Its fixed parts are laid out by
/// the caller through yarnsPart, then left alone.
#[no_mangle]
pub extern "C" fn yarnsNew(n: usize, rounds: usize, h: usize, ribs: usize) -> *mut Yarns {
    Box::into_raw(Box::new(Yarns {
        n,
        h,
        rounds,
        dir: vec![0.0; 3 * n],
        rib: vec![-1; n],
        round: vec![0; n],
        below: vec![-1; n],
        hole_dir: vec![0.0; 3 * h],
        hole_group: vec![-1; h],
        alone: vec![0; ribs],
        hole_yarns: vec![0; h],
        raw: vec![0; n],
        kept: vec![0; n],
        stats: [0; 8],
    }))
}

/// yarnsPart: where a part is, to write the fixed ones or read what a frame wrote: 0 the stitches' directions (three
/// f32 each), 1 their ribs, 2 rounds and 3 the stitches below (i32 each, -1 for none), 4 the holes' directions, 5 their
/// ribs, 6 which ribs go by their holes alone (a byte each); 7 the yarns before two a round, 8 after, 9 the counts
/// (see yarnStats).
#[no_mangle]
pub unsafe extern "C" fn yarnsPart(p: *mut Yarns, which: u32) -> *mut u8 {
    let p = &mut *p;
    match which {
        0 => p.dir.as_mut_ptr() as *mut u8,
        1 => p.rib.as_mut_ptr() as *mut u8,
        2 => p.round.as_mut_ptr() as *mut u8,
        3 => p.below.as_mut_ptr() as *mut u8,
        4 => p.hole_dir.as_mut_ptr() as *mut u8,
        5 => p.hole_group.as_mut_ptr() as *mut u8,
        6 => p.alone.as_mut_ptr(),
        7 => p.raw.as_mut_ptr(),
        8 => p.kept.as_mut_ptr(),
        _ => p.stats.as_mut_ptr() as *mut u8,
    }
}

#[no_mangle]
pub unsafe extern "C" fn yarnsFree(p: *mut Yarns) {
    drop(Box::from_raw(p));
}

/// yarnsPaint: a frame's yarns, for the Earth turned by m (nine f64, by rows) on the globe `cells`: each stitch's, each
/// rib in one, and kept to two a round if `two`; and the counts.
#[no_mangle]
pub unsafe extern "C" fn yarnsPaint(p: *mut Yarns, m: *const f64, cells: *const u8, two: u32) {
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
    let counts = count(&p.raw, &p.kept, &p.round, p.rounds);
    p.stats[..7].copy_from_slice(&counts);
}

/// The counts the page shows: how many rounds there are, how many want more than two yarns (by `raw`), how many
/// stitches keeping to two changes (`kept` against `raw`), and how many stitches have each yarn (by `kept`).
fn count(raw: &[u8], kept: &[u8], round: &[i32], rounds: usize) -> [u32; 7] {
    let mut seen = vec![0u8; rounds];
    let mut has = vec![false; rounds];
    let mut changed = 0u32;
    let mut each = [0u32; 4];
    for i in 0..raw.len() {
        // A stitch in no round the counts know of counts for its yarn, but for no round.
        let r = round[i];
        if r >= 0 && (r as usize) < rounds {
            seen[r as usize] |= 1 << raw[i];
            has[r as usize] = true;
        }
        changed += (kept[i] != raw[i]) as u32;
        each[kept[i] as usize] += 1;
    }
    let total = has.iter().filter(|&&h| h).count() as u32;
    let many = (0..rounds).filter(|&r| has[r] && seen[r].count_ones() > 2).count() as u32;
    [total, many, changed, each[0], each[1], each[2], each[3]]
}

/// yarnStats: the counts for n stitches' yarns, `raw` and `kept` (which may be the same), in `rounds` rounds: seven
/// u32 into out - rounds, rounds wanting more than two yarns, stitches changed, and the stitches of each yarn.
#[no_mangle]
pub unsafe extern "C" fn yarnStats(raw: *const u8, kept: *const u8, n: usize, round: *const i32, rounds: usize, out: *mut u32) {
    part_mut(out, 7).copy_from_slice(&count(part(raw, n), part(kept, n), part(round, n), rounds));
}

/// A knit's mesh, for each frame's colours.
pub struct Colours {
    n: usize,
    corners: usize,
    // Fixed by the mesh.
    purl: Vec<u8>,
    owner: Vec<i32>,
    // Written for each frame, by the caller or by coloursPaint.
    yarns: Vec<u8>,
    colours: Vec<f32>,
    backing: Vec<f32>,
}

/// coloursNew: for n stitches and `corners` corners of backing. Its fixed parts are laid out by the caller through
/// coloursPart, then left alone.
#[no_mangle]
pub extern "C" fn coloursNew(n: usize, corners: usize) -> *mut Colours {
    Box::into_raw(Box::new(Colours {
        n,
        corners,
        purl: vec![0; n],
        owner: vec![0; corners],
        yarns: vec![0; n],
        colours: vec![0.0; 3 * n],
        backing: vec![0.0; 3 * corners],
    }))
}

/// coloursPart: where a part is: 0 which stitches are purls (a byte each), 1 each corner of the backing's stitch (i32);
/// 2 each stitch's yarn (a byte), 3 its colour (three f32), 4 each corner of the backing's (three f32).
#[no_mangle]
pub unsafe extern "C" fn coloursPart(p: *mut Colours, which: u32) -> *mut u8 {
    let p = &mut *p;
    match which {
        0 => p.purl.as_mut_ptr(),
        1 => p.owner.as_mut_ptr() as *mut u8,
        2 => p.yarns.as_mut_ptr(),
        3 => p.colours.as_mut_ptr() as *mut u8,
        _ => p.backing.as_mut_ptr() as *mut u8,
    }
}

#[no_mangle]
pub unsafe extern "C" fn coloursFree(p: *mut Colours) {
    drop(Box::from_raw(p));
}

/// How much darker a purl is - the back of a stitch, its bump in shadow - and the backing than its stitch.
const PURL: f64 = 0.5;
const BACKING: f64 = 0.62;

/// coloursPaint: a frame's colours, each stitch's shaded where it is a purl, as f32, and each corner of the backing's
/// from its stitch's, darker: from the yarns' part and `palette`, four yarns' linear red, green and blue as f64; or, if
/// palette is null, from the colours' part as the caller wrote it, a linear colour a stitch. If `lit` is 0, those
/// colours as they are, and each corner of the backing its stitch's exactly: for reading stitches back from a picture.
#[no_mangle]
pub unsafe extern "C" fn coloursPaint(p: *mut Colours, palette: *const f64, lit: u32) {
    let p = &mut *p;
    let shade = |purl: u8| if purl != 0 { PURL } else { 1.0 };
    if lit == 0 {
        for q in 0..p.corners {
            let s = p.owner[q] as usize;
            p.backing[3 * q..3 * q + 3].copy_from_slice(&p.colours[3 * s..3 * s + 3]);
        }
        return;
    }
    if palette.is_null() {
        for i in 0..p.n {
            for c in 0..3 {
                p.colours[3 * i + c] = (p.colours[3 * i + c] as f64 * shade(p.purl[i])) as f32;
            }
        }
    } else {
        let pal = part(palette, 12);
        for i in 0..p.n {
            let y = p.yarns[i] as usize;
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

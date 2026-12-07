//! The same, kept to Fair Isle's two yarns a round: the sea and one other.
//!
//! The desert is knitted as land: with four yarns to choose two from, the
//! sand took the desert belts' rounds from the green and broke up the
//! continents, so it is left out, and the choice is the land's or the ice's.
//! The sea stays the sea and the land the land; only the ice changes. Ice
//! that shares no round with land stays ice - Antarctica round the hem, in
//! rounds of its own - and ice that does is knitted as land, as Antarctica
//! is where a continent is level with it. It changes a sheet at a time, never
//! a round at a time, which would stripe it: rounds are taken together where
//! ice runs from one into the next, stitch into stitch, so a sheet of ice is
//! all in one group of rounds, and the group's ice is knitted as land if any
//! of its rounds has land. Each rib keeps its yarn.
//!
//! The site once had this a patch at a time - each run of one yarn, found
//! stitch by stitch - which let an island in the ice turn to ice and a lake
//! to land rather than the ice to land; rounds at a time it is a few hundred
//! things to join, not a hundred thousand, and the same but for those.
//!
//! It goes a stretch of stitches at a time - of one round, all in one rib
//! or none: a few hundred - through each one's yarns eight at a time; and
//! only where a stretch has ice, through what its stitches are worked into,
//! a run of stitches worked into the stitch the same number back at a time.
//! The site's stretches are found from each stitch's round and rib, and its
//! steps back from the stitch each is worked into (twoARound); the link
//! maker's shapes keep their rounds, ribs and steps as runs, so its cards
//! need nothing a stitch at a time but the yarns (twoARoundRuns).

use crate::{part, part_mut};

const LAND: u8 = 1;
const ICE: u8 = 2;
const DESERT: u8 = 3;

/// Stitches `start..end`: of one round, and all in one rib or none.
struct Stretch {
    start: usize,
    end: usize,
    round: usize,
    rib: bool,
}

/// How far back the stitch each stitch is worked into is, 0 for none: among stitches `start..end`, each run of one
/// step - its first stitch, the stitch past its last, and its step - in order.
trait Steps {
    fn each(&self, start: usize, end: usize, f: impl FnMut(usize, usize, isize));
}

/// The site's: from each stitch's stitch below, -1 for none.
struct Below<'a>(&'a [i32]);

impl Steps for Below<'_> {
    fn each(&self, start: usize, end: usize, mut f: impl FnMut(usize, usize, isize)) {
        let step = |i: usize| if self.0[i] >= 0 { i as isize - self.0[i] as isize } else { 0 };
        let mut a = start;
        while a < end {
            let s = step(a);
            let mut b = a + 1;
            while b < end && step(b) == s {
                b += 1;
            }
            f(a, b, s);
            a = b;
        }
    }
}

/// The link maker's: its shape's runs of one step, each one's first stitch, from 0, and its step; the last to the
/// last of n stitches.
#[cfg(feature = "card")]
struct Runs<'a> {
    runs: &'a [i32],
    n: usize,
}

#[cfg(feature = "card")]
impl Steps for Runs<'_> {
    fn each(&self, start: usize, end: usize, mut f: impl FnMut(usize, usize, isize)) {
        let count = self.runs.len() / 2;
        let first = |k: usize| self.runs[2 * k] as usize;
        // The runs that start at `start` or before it; the last of them is the one it is in.
        let (mut lo, mut hi) = (0, count);
        while lo < hi {
            let mid = (lo + hi) / 2;
            if first(mid) <= start { lo = mid + 1 } else { hi = mid }
        }
        let mut a = start;
        let mut k = if lo == 0 {
            // Before the first run, none.
            let b = if count > 0 { first(0).min(end) } else { end };
            if a < b {
                f(a, b, 0);
                a = b;
            }
            0
        } else {
            lo - 1
        };
        while a < end && k < count {
            let b = if k + 1 < count { first(k + 1) } else { self.n }.min(end);
            if b > a {
                f(a, b, self.runs[2 * k + 1] as isize);
                a = b;
            }
            k += 1;
        }
    }
}

// Eight yarns at a time, in a word. Each of these also takes one yarn, with 0 above it: the sea, which none of them
// looks for.

/// Eight yarns in a word, the first in its lowest byte.
#[inline(always)]
fn word(bytes: &[u8]) -> u64 {
    u64::from_le_bytes(bytes.try_into().unwrap())
}

/// A word of eight of one yarn.
const fn all(y: u8) -> u64 {
    y as u64 * 0x0101_0101_0101_0101
}

/// 0x80 in each byte of x that is 0, and 0 in every other: exactly, as no byte carries into the next.
#[inline(always)]
fn zeros(x: u64) -> u64 {
    const LOWS: u64 = all(0x7f);
    !(((x & LOWS) + LOWS) | x | LOWS)
}

/// 0x80 in each byte that is land or desert: with ice's bit set, desert.
#[inline(always)]
fn land_of(x: u64) -> u64 {
    zeros((x | all(ICE)) ^ all(DESERT))
}

/// 0x80 in each byte that is ice.
#[inline(always)]
fn ice_of(x: u64) -> u64 {
    zeros(x ^ all(ICE))
}

/// Desert knitted as land, and ice too if `ice`: ice's bit cleared and land's set.
#[inline(always)]
fn changed(x: u64, ice: bool) -> u64 {
    // Each byte to change, 1 in it: if ice too, those with land's bit set desert.
    let m = if ice { zeros((x | all(LAND)) ^ all(DESERT)) } else { zeros(x ^ all(DESERT)) } >> 7;
    (x & !(m * ICE as u64)) | m * LAND as u64
}

/// Whether any of the yarns is land or desert, and whether any is ice.
fn kinds(yarns: &[u8]) -> (bool, bool) {
    let (mut land, mut ice) = (0, 0);
    let mut words = yarns.chunks_exact(8);
    for w in &mut words {
        let x = word(w);
        land |= land_of(x);
        ice |= ice_of(x);
    }
    for &y in words.remainder() {
        land |= land_of(y as u64);
        ice |= ice_of(y as u64);
    }
    (land != 0, ice != 0)
}

/// Whether any stitch of `on` is ice worked into ice: the stitch of `into` in the same place.
fn ice_on_ice(on: &[u8], into: &[u8]) -> bool {
    let mut any = 0;
    let (mut a, mut b) = (on.chunks_exact(8), into.chunks_exact(8));
    for (x, y) in (&mut a).zip(&mut b) {
        any |= ice_of(word(x)) & ice_of(word(y));
    }
    for (&x, &y) in a.remainder().iter().zip(b.remainder()) {
        any |= ice_of(x as u64) & ice_of(y as u64);
    }
    any != 0
}

/// Desert knitted as land, and ice too if `ice`.
fn knit_as_land(yarns: &mut [u8], ice: bool) {
    let mut words = yarns.chunks_exact_mut(8);
    for w in &mut words {
        let x = changed(word(w), ice);
        w.copy_from_slice(&x.to_le_bytes());
    }
    for y in words.into_remainder() {
        *y = changed(*y as u64, ice) as u8;
    }
}

#[inline(always)]
fn find(parent: &mut [u32], mut r: usize) -> usize {
    while parent[r] as usize != r {
        parent[r] = parent[parent[r] as usize];
        r = parent[r] as usize;
    }
    r
}

/// The rule, on every stitch's yarn, in place: the stitches as stretches, in order, from the first to the last.
fn rule(yarns: &mut [u8], stretches: &[Stretch], rounds: usize, steps: &impl Steps) {
    let n = yarns.len() as isize;
    let mut parent: Vec<u32> = (0..rounds as u32).collect();
    let mut land = vec![false; rounds];
    for s in stretches.iter().filter(|s| !s.rib) {
        let (has_land, has_ice) = kinds(&yarns[s.start..s.end]);
        land[s.round] |= has_land;
        if !has_ice {
            continue;
        }
        // Ice worked into ice: their rounds one group. What these are worked into, a run of one step at a time, and
        // that a stretch at a time.
        steps.each(s.start, s.end, |start, end, step| {
            if step == 0 {
                return;
            }
            let (from, to) = ((start as isize - step).max(0), (end as isize - step).min(n));
            if from >= to {
                return;
            }
            let mut t = stretches.partition_point(|t| t.end as isize <= from);
            while t < stretches.len() && (stretches[t].start as isize) < to {
                let u = &stretches[t];
                t += 1;
                if u.rib {
                    continue;
                }
                let (a, b) = (find(&mut parent, s.round), find(&mut parent, u.round));
                if a == b {
                    continue;
                }
                let (lo, hi) = (from.max(u.start as isize), to.min(u.end as isize));
                let into = &yarns[lo as usize..hi as usize];
                let on = &yarns[(lo + step) as usize..(hi + step) as usize];
                if ice_on_ice(on, into) {
                    if a < b { parent[b] = a as u32 } else { parent[a] = b as u32 }
                }
            }
        });
    }
    // A group's ice is knitted as land if any of its rounds has land: each round's answer, its group's.
    let mut green = vec![false; rounds];
    for r in 0..rounds {
        if land[r] {
            let g = find(&mut parent, r);
            green[g] = true;
        }
    }
    for r in 0..rounds {
        let g = find(&mut parent, r);
        green[r] = green[g];
    }
    for s in stretches {
        knit_as_land(&mut yarns[s.start..s.end], !s.rib && green[s.round]);
    }
}

/// twoARound: n stitches' yarns, each one's round (of `rounds`), the stitch each is worked into (-1 for none), and its
/// rib (-1 for none). Into out, which may be `yarns`.
#[no_mangle]
pub unsafe extern "C" fn twoARound(yarns: *const u8, n: usize, round: *const i32, rounds: usize, below: *const i32, rib: *const i32, out: *mut u8) {
    let (round, below, rib) = (part(round, n), part(below, n), part(rib, n));
    let mut stretches = Vec::new();
    let mut start = 0;
    while start < n {
        let (r, in_rib) = (round[start], rib[start] >= 0);
        let mut end = start + 1;
        while end < n && round[end] == r && (rib[end] >= 0) == in_rib {
            end += 1;
        }
        stretches.push(Stretch { start, end, round: r as usize, rib: in_rib });
        start = end;
    }
    if out as *const u8 != yarns {
        core::ptr::copy(yarns, out, n);
    }
    rule(part_mut(out, n), &stretches, rounds, &Below(below));
}

/// twoARoundRuns: the same, from a link maker's shape's stitches as its file keeps them (see share/bake/pack.py):
/// where each of `rounds` rounds starts, and where the last ends; the ribs as runs of stitches - each one's first
/// stitch, how many and its rib; and the stitches each is worked into as runs of one step - each one's first stitch,
/// from 0, and how far back the stitch each is worked into is, 0 for none.
#[cfg(feature = "card")]
#[no_mangle]
pub unsafe extern "C" fn twoARoundRuns(
    yarns: *const u8,
    n: usize,
    first: *const u32,
    rounds: usize,
    runs: *const u32,
    nruns: usize,
    steps: *const i32,
    nsteps: usize,
    out: *mut u8,
) {
    let (first, runs, steps) = (part(first, rounds + 1), part(runs, 3 * nruns), part(steps, 2 * nsteps));
    let run_end = |u: usize| (runs[3 * u] + runs[3 * u + 1]) as usize;
    let mut stretches = Vec::with_capacity(rounds + 2 * nruns + 1);
    let (mut r, mut u) = (0, 0);
    let mut start = 0;
    while start < n {
        // The round and rib at `start`, and where the first of them changes.
        while r + 1 < rounds && first[r + 1] as usize <= start {
            r += 1;
        }
        let mut end = if r + 1 < rounds { first[r + 1] as usize } else { n };
        while u < nruns && run_end(u) <= start {
            u += 1;
        }
        let in_run = u < nruns && runs[3 * u] as usize <= start;
        if in_run {
            end = end.min(run_end(u));
        } else if u < nruns {
            end = end.min(runs[3 * u] as usize);
        }
        let rib = in_run && runs[3 * u + 2] as i32 >= 0;
        stretches.push(Stretch { start, end, round: r, rib });
        start = end;
    }
    if out as *const u8 != yarns {
        core::ptr::copy(yarns, out, n);
    }
    rule(part_mut(out, n), &stretches, rounds, &Runs { runs: steps, n });
}

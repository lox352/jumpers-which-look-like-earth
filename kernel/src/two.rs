//! The same, kept to Fair Isle's two yarns a round, and every patch of the
//! Earth in one yarn.
//!
//! The desert is knitted as land: with four yarns to choose two from, the
//! sand took the desert belts' rounds from the green and broke up the
//! continents, so it is left out, and the choice is among sea, land and ice.
//!
//! Choosing each round's two by itself striped whatever crossed a round that
//! chose differently: the Cape knitted white where Antarctica, round the back,
//! shared its rounds. So the jumper is taken a patch at a time - each run of
//! one yarn, stitch touching stitch along the rounds and up them - and a patch
//! changes yarn whole or not at all. Where a round has all three, one of its
//! yarns goes, every patch of it in the round: the ice to land, mostly, as
//! Antarctica turns green where a continent is level with it; the land to ice
//! where that costs less, counting a stitch of land as LAND_AS_ICE of ice - an
//! island in the ice; or a lake, never the open sea, to land. A patch, once
//! changed, is not turned to ice again, so it ends. Each rib is a patch of its
//! own, its yarn as oneYarnARib gave it.

use crate::{part, part_mut};

const OCEAN: u8 = 0;
const LAND: u8 = 1;
const ICE: u8 = 2;
const DESERT: u8 = 3;

/// How much worse it is to knit land as ice than ice as land: Antarctica is given up for a continent on its rounds,
/// and only a scrap of land - an island off it - goes to the ice.
const LAND_AS_ICE: f64 = 8.0;

#[inline(always)]
fn as_(y: u8) -> u8 {
    if y == DESERT { LAND } else { y }
}

#[inline(always)]
fn find(parent: &mut [u32], mut i: usize) -> usize {
    while parent[i] as usize != i {
        parent[i] = parent[parent[i] as usize];
        i = parent[i] as usize;
    }
    i
}

/// twoARound: n stitches' yarns, each one's round (of `rounds`), the next along its round and the one it is worked
/// into (-1 for none), and its rib (-1 for none). Into out.
#[no_mangle]
pub unsafe extern "C" fn twoARound(
    yarns: *const u8,
    n: usize,
    round: *const i32,
    rounds: usize,
    next: *const i32,
    below: *const i32,
    rib: *const i32,
    out: *mut u8,
) {
    let (yarns, round, next, below, rib) = (part(yarns, n), part(round, n), part(next, n), part(below, n), part(rib, n));
    let out = part_mut(out, n);
    let r_n = rounds;

    // The patches: stitches of a yarn touching along the round or up it, a rib never joined to what is not.
    let mut parent: Vec<u32> = (0..n as u32).collect();
    let join = |parent: &mut [u32], i: usize, j: i32| {
        if j < 0 {
            return;
        }
        let j = j as usize;
        if as_(yarns[i]) != as_(yarns[j]) || rib[i] != rib[j] {
            return;
        }
        let a = find(parent, i);
        let b = find(parent, j);
        if a != b {
            if a < b { parent[b] = a as u32 } else { parent[a] = b as u32 }
        }
    };
    for i in 0..n {
        join(&mut parent, i, next[i]);
        join(&mut parent, i, below[i]);
    }
    let mut patch_of = vec![0u32; n];
    let mut of_root = vec![u32::MAX; n];
    let mut p_n = 0usize;
    for i in 0..n {
        let root = find(&mut parent, i);
        if of_root[root] == u32::MAX {
            of_root[root] = p_n as u32;
            p_n += 1;
        }
        patch_of[i] = of_root[root];
    }
    drop(parent);
    drop(of_root);
    let mut colour = vec![0u8; p_n];
    let mut size = vec![0u32; p_n];
    let mut fixed = vec![0u8; p_n];
    for i in 0..n {
        let p = patch_of[i] as usize;
        colour[p] = as_(yarns[i]);
        size[p] += 1;
        if rib[i] >= 0 {
            fixed[p] = 1;
        }
    }
    // The open sea, which never changes: the biggest patch of it.
    let mut sea: usize = usize::MAX;
    for p in 0..p_n {
        if colour[p] == OCEAN && (sea == usize::MAX || size[p] > size[sea]) {
            sea = p;
        }
    }

    // Each patch's rounds and its stitches in each (its pairs, from patch_pairs[p]), and each round's patches.
    let mut by_patch = vec![0u32; p_n + 1];
    for i in 0..n {
        by_patch[patch_of[i] as usize + 1] += 1;
    }
    for p in 0..p_n {
        by_patch[p + 1] += by_patch[p];
    }
    let mut order = vec![0u32; n];
    {
        let mut fill = by_patch[..p_n].to_vec();
        for i in 0..n {
            let p = patch_of[i] as usize;
            order[fill[p] as usize] = i as u32;
            fill[p] += 1;
        }
    }
    let mut seen = vec![-1i32; r_n];
    let mut in_round = vec![0u32; n];
    let mut pair_patch = vec![0u32; n];
    let mut pair_count = vec![0u32; n];
    let mut patch_pairs = vec![0u32; p_n + 1];
    let mut by_round = vec![0u32; r_n + 1];
    let mut pairs = 0usize;
    for p in 0..p_n {
        patch_pairs[p] = pairs as u32;
        let (from, to) = (by_patch[p] as usize, by_patch[p + 1] as usize);
        for &s in &order[from..to] {
            let r = round[s as usize] as usize;
            if seen[r] < 0 {
                seen[r] = pairs as i32;
                pair_patch[pairs] = p as u32;
                in_round[pairs] = r as u32;
                pairs += 1;
                by_round[r + 1] += 1;
            }
            pair_count[seen[r] as usize] += 1;
        }
        for &s in &order[from..to] {
            seen[round[s as usize] as usize] = -1;
        }
    }
    patch_pairs[p_n] = pairs as u32;
    drop(order);
    for r in 0..r_n {
        by_round[r + 1] += by_round[r];
    }
    let mut round_patch = vec![0u32; pairs];
    {
        let mut placed = by_round[..r_n].to_vec();
        for k in 0..pairs {
            let r = in_round[k] as usize;
            round_patch[placed[r] as usize] = pair_patch[k];
            placed[r] += 1;
        }
    }

    let mut counts = vec![0i32; r_n * 3];
    for k in 0..pairs {
        counts[in_round[k] as usize * 3 + colour[pair_patch[k] as usize] as usize] += pair_count[k] as i32;
    }
    let three = |counts: &[i32], r: usize| counts[r * 3] > 0 && counts[r * 3 + 1] > 0 && counts[r * 3 + 2] > 0;

    let mut changed = vec![0u8; p_n];
    // The rounds to look at, first come first seen: each is in it at most once at a time, so R places go round.
    let mut queue = vec![0u32; r_n.max(1)];
    let (mut head, mut len) = (0usize, 0usize);
    let mut queued = vec![0u8; r_n];
    for r in 0..r_n {
        if three(&counts, r) {
            queue[(head + len) % r_n] = r as u32;
            len += 1;
            queued[r] = 1;
        }
    }
    const WAYS: [(u8, u8); 3] = [(ICE, LAND), (LAND, ICE), (OCEAN, LAND)];
    while len > 0 {
        let r = queue[head] as usize;
        head = (head + 1) % r_n;
        len -= 1;
        queued[r] = 0;
        if !three(&counts, r) {
            continue;
        }
        // What it costs to turn every patch of a yarn in the round to another, or infinity where one may not be.
        let (rs, re) = (by_round[r] as usize, by_round[r + 1] as usize);
        let mut best: i32 = -1;
        let mut least = f64::INFINITY;
        for (w, &(from, to)) in WAYS.iter().enumerate() {
            let mut total = 0.0f64;
            for &p in &round_patch[rs..re] {
                let p = p as usize;
                if colour[p] != from {
                    continue;
                }
                if fixed[p] != 0 || p == sea || (to == ICE && changed[p] != 0) {
                    total = f64::INFINITY;
                    break;
                }
                total += size[p] as f64 * if from == LAND && to == ICE { LAND_AS_ICE } else { 1.0 };
            }
            if total < least {
                best = w as i32;
                least = total;
            }
        }
        if best < 0 {
            continue;
        }
        let (from, to) = WAYS[best as usize];
        for k in rs..re {
            let p = round_patch[k] as usize;
            if colour[p] != from {
                continue;
            }
            for q in patch_pairs[p] as usize..patch_pairs[p + 1] as usize {
                let rr = in_round[q] as usize;
                counts[rr * 3 + colour[p] as usize] -= pair_count[q] as i32;
                counts[rr * 3 + to as usize] += pair_count[q] as i32;
                if queued[rr] == 0 && three(&counts, rr) {
                    queue[(head + len) % r_n] = rr as u32;
                    len += 1;
                    queued[rr] = 1;
                }
            }
            colour[p] = to;
            changed[p] = 1;
        }
    }
    for i in 0..n {
        out[i] = colour[patch_of[i] as usize];
    }
}

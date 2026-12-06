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

use crate::part;

const LAND: u8 = 1;
const ICE: u8 = 2;
const DESERT: u8 = 3;

#[inline(always)]
fn find(parent: &mut [u32], mut r: usize) -> usize {
    while parent[r] as usize != r {
        parent[r] = parent[parent[r] as usize];
        r = parent[r] as usize;
    }
    r
}

/// twoARound: n stitches' yarns, each one's round (of `rounds`), the stitch each is worked into (-1 for none), and its
/// rib (-1 for none). Into out, which may be `yarns`.
#[no_mangle]
pub unsafe extern "C" fn twoARound(yarns: *const u8, n: usize, round: *const i32, rounds: usize, below: *const i32, rib: *const i32, out: *mut u8) {
    let (round, below, rib) = (part(round, n), part(below, n), part(rib, n));
    let mut parent: Vec<u32> = (0..rounds as u32).collect();
    let mut land = vec![false; rounds];
    {
        let yarns = part(yarns, n);
        for i in 0..n {
            if rib[i] >= 0 {
                continue;
            }
            let y = yarns[i];
            if y == LAND || y == DESERT {
                land[round[i] as usize] = true;
            } else if y == ICE {
                // Ice worked into ice: their rounds are one group.
                let j = below[i];
                if j >= 0 && rib[j as usize] < 0 && yarns[j as usize] == ICE {
                    let a = find(&mut parent, round[i] as usize);
                    let b = find(&mut parent, round[j as usize] as usize);
                    if a != b {
                        if a < b { parent[b] = a as u32 } else { parent[a] = b as u32 }
                    }
                }
            }
        }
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
    // Read and written a stitch at a time, through the pointers, so out may be yarns itself.
    for i in 0..n {
        let y = *yarns.add(i);
        *out.add(i) = if y == DESERT || (y == ICE && rib[i] < 0 && green[round[i] as usize]) { LAND } else { y };
    }
}

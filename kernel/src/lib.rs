//! The site's slow loops, in Rust: each stitch's yarn for an Earth (dye.rs,
//! ribs.rs, two.rs), and the fitted maps' solvers (solve.rs). Compiled to
//! WebAssembly with no imports, so the page, its knitting worker, the tests
//! and the link maker's Worker all load the same module; src/kernel/kernel.ts
//! lays out what each function reads in its memory.
//!
//! The rules are written here, once: the TypeScript that calls them only
//! gathers what they read and hands it over.

mod dye;
mod ribs;
mod solve;
mod two;

use std::alloc::{alloc as take, dealloc as give, Layout};

/// Room in the kernel's memory for the caller to lay something out: `size` bytes, 16-aligned.
#[no_mangle]
pub extern "C" fn alloc(size: usize) -> *mut u8 {
    unsafe { take(Layout::from_size_align_unchecked(size.max(1), 16)) }
}

/// Gives back room alloc gave, of the size it was asked for.
#[no_mangle]
pub extern "C" fn free(at: *mut u8, size: usize) {
    unsafe { give(at, Layout::from_size_align_unchecked(size.max(1), 16)) }
}

/// A slice of the kernel's memory the caller laid out.
pub(crate) unsafe fn part<'a, T>(at: *const T, n: usize) -> &'a [T] {
    if n == 0 {
        &[]
    } else {
        std::slice::from_raw_parts(at, n)
    }
}

pub(crate) unsafe fn part_mut<'a, T>(at: *mut T, n: usize) -> &'a mut [T] {
    if n == 0 {
        &mut []
    } else {
        std::slice::from_raw_parts_mut(at, n)
    }
}

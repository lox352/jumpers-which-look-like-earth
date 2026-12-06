//! The link maker's card as a JPEG (see share/README.md): baseline, 4:2:0,
//! quality 88 as the site's own, with a restart marker after every 16 x 16
//! block of pixels (MCU) so each is coded on its own. The card's ground, the
//! same on every card, is coded once ahead of time (encodeMcu), and only the
//! blocks with the jumper or the yarns' stripe in them are coded for each
//! card (encodeCard), straight from each pixel's stitch and shade.
//!
//! Only in the link maker's kernel, built with SIMD (the `card` feature): the
//! DCT runs four columns at a time, each lane with the same arithmetic as one
//! alone, and quantises four coefficients at a time.

use crate::part;
use crate::tables::*;
use core::arch::wasm32::*;
use std::sync::OnceLock;

struct Coder {
    /// 1 / (q * aan[r] * aan[c] * 8), in natural order: Y's, then Cb's and Cr's.
    divisors: [[f32; 64]; 2],
    /// Each Huffman table's code and its length, by symbol: DC and AC for Y, then for Cb and Cr.
    hcode: [[u16; 256]; 4],
    hsize: [[u8; 256]; 4],
    /// Each natural index's place in zigzag order.
    zigzag_of: [u8; 64],
}

fn coder() -> &'static Coder {
    static CODER: OnceLock<Coder> = OnceLock::new();
    CODER.get_or_init(|| {
        const AAN: [f64; 8] = [1.0, 1.387039845, 1.306562965, 1.175875602, 1.0, 0.785694958, 0.541196100, 0.275899379];
        let mut c = Coder { divisors: [[0.0; 64]; 2], hcode: [[0; 256]; 4], hsize: [[0; 256]; 4], zigzag_of: [0; 64] };
        for t in 0..2 {
            let qz = if t == 1 { &QZ1 } else { &QZ0 };
            for z in 0..64 {
                let nat = ZIGZAG[z] as usize;
                c.divisors[t][nat] = (1.0 / (qz[z] as f64 * AAN[nat >> 3] * AAN[nat & 7] * 8.0)) as f32;
            }
        }
        for z in 0..64 {
            c.zigzag_of[ZIGZAG[z] as usize] = z as u8;
        }
        for (t, (bits, vals)) in [(&DC0_BITS, &DC0_VALS[..]), (&AC0_BITS, &AC0_VALS[..]), (&DC1_BITS, &DC1_VALS[..]), (&AC1_BITS, &AC1_VALS[..])].into_iter().enumerate() {
            let (mut k, mut code) = (0, 0u32);
            for l in 1..=16 {
                for _ in 0..bits[l - 1] {
                    let v = vals[k] as usize;
                    k += 1;
                    c.hcode[t][v] = code as u16;
                    c.hsize[t][v] = l as u8;
                    code += 1;
                }
                code <<= 1;
            }
        }
        c
    })
}

/// The coded bits, gathered 64 at a time and written out 32 at a time, each 0xFF byte followed by a 0 as JPEG has it.
struct Bits {
    out: *mut u8,
    /// The last n bits not yet written, at its bottom.
    acc: u64,
    n: u32,
}

impl Bits {
    #[inline(always)]
    unsafe fn byte(&mut self, byte: u8) {
        *self.out = byte;
        self.out = self.out.add(1);
        if byte == 0xFF {
            *self.out = 0;
            self.out = self.out.add(1);
        }
    }

    #[inline(always)]
    unsafe fn emit32(&mut self, w: u32) {
        // No 0xFF byte in w (no zero byte in !w): all four at once, most significant first.
        if ((!w).wrapping_sub(0x01010101) & w & 0x80808080) == 0 {
            core::ptr::copy_nonoverlapping(w.to_be_bytes().as_ptr(), self.out, 4);
            self.out = self.out.add(4);
            return;
        }
        for s in [24, 16, 8, 0] {
            self.byte((w >> s) as u8);
        }
    }

    /// size bits, at most 27 (a Huffman code of up to 16 and up to 11 bits of value), already masked.
    #[inline(always)]
    unsafe fn put(&mut self, bits: u32, size: u32) {
        self.acc = (self.acc << size) | bits as u64;
        self.n += size;
        if self.n >= 32 {
            self.n -= 32;
            self.emit32((self.acc >> self.n) as u32);
        }
    }

    /// Padded out to a whole byte with ones, and every byte written.
    #[inline(always)]
    unsafe fn finish(&mut self) {
        let pad = (8 - (self.n & 7)) & 7;
        self.acc = (self.acc << pad) | ((1u64 << pad) - 1);
        self.n += pad;
        while self.n >= 8 {
            self.n -= 8;
            self.byte((self.acc >> self.n) as u8);
        }
        self.acc = 0;
    }
}

#[inline(always)]
fn bits_of(a: u32) -> u32 {
    32 - a.leading_zeros()
}

/// A value's size in bits, and its bits as JPEG codes them: a negative one less one, in as many bits.
#[inline(always)]
fn magnitude(v: i32) -> (u32, u32) {
    let nb = bits_of(v.unsigned_abs());
    (nb, (if v < 0 { v - 1 } else { v }) as u32 & ((1u32 << nb) - 1))
}

/// A coefficient's Huffman code and then its value's bits, as one.
#[inline(always)]
unsafe fn code(b: &mut Bits, c: &Coder, table: usize, run: u32, v: i32) {
    let (nb, extra) = magnitude(v);
    let sym = ((run << 4) | nb) as usize;
    b.put(((c.hcode[table][sym] as u32) << nb) | extra, c.hsize[table][sym] as u32 + nb);
}

/// The AAN floating-point forward DCT (libjpeg's jfdctflt) of eight rows of four at once, down the rows: each lane one
/// column's, with each the same arithmetic as one alone. Its scaling is in the divisors.
#[inline(always)]
fn dct8(v: &mut [v128; 8]) {
    let c0 = f32x4_splat(0.707106781);
    let c1 = f32x4_splat(0.382683433);
    let c2 = f32x4_splat(0.541196100);
    let c3 = f32x4_splat(1.306562965);
    let (t0, t7) = (f32x4_add(v[0], v[7]), f32x4_sub(v[0], v[7]));
    let (t1, t6) = (f32x4_add(v[1], v[6]), f32x4_sub(v[1], v[6]));
    let (t2, t5) = (f32x4_add(v[2], v[5]), f32x4_sub(v[2], v[5]));
    let (t3, t4) = (f32x4_add(v[3], v[4]), f32x4_sub(v[3], v[4]));
    let (t10, t13, t11, t12) = (f32x4_add(t0, t3), f32x4_sub(t0, t3), f32x4_add(t1, t2), f32x4_sub(t1, t2));
    v[0] = f32x4_add(t10, t11);
    v[4] = f32x4_sub(t10, t11);
    let z1 = f32x4_mul(f32x4_add(t12, t13), c0);
    v[2] = f32x4_add(t13, z1);
    v[6] = f32x4_sub(t13, z1);
    let t10 = f32x4_add(t4, t5);
    let t11 = f32x4_add(t5, t6);
    let t12 = f32x4_add(t6, t7);
    let z5 = f32x4_mul(f32x4_sub(t10, t12), c1);
    let z2 = f32x4_add(f32x4_mul(c2, t10), z5);
    let z4 = f32x4_add(f32x4_mul(c3, t12), z5);
    let z3 = f32x4_mul(t11, c0);
    let (z11, z13) = (f32x4_add(t7, z3), f32x4_sub(t7, z3));
    v[5] = f32x4_add(z13, z2);
    v[3] = f32x4_sub(z13, z2);
    v[1] = f32x4_add(z11, z4);
    v[7] = f32x4_sub(z11, z4);
}

/// Four rows of four, transposed.
#[inline(always)]
fn transpose4(a: &mut v128, b: &mut v128, c: &mut v128, d: &mut v128) {
    let ab0 = i32x4_shuffle::<0, 4, 1, 5>(*a, *b);
    let ab1 = i32x4_shuffle::<2, 6, 3, 7>(*a, *b);
    let cd0 = i32x4_shuffle::<0, 4, 1, 5>(*c, *d);
    let cd1 = i32x4_shuffle::<2, 6, 3, 7>(*c, *d);
    *a = i32x4_shuffle::<0, 1, 4, 5>(ab0, cd0);
    *b = i32x4_shuffle::<2, 3, 6, 7>(ab0, cd0);
    *c = i32x4_shuffle::<0, 1, 4, 5>(ab1, cd1);
    *d = i32x4_shuffle::<2, 3, 6, 7>(ab1, cd1);
}

/// 64 floats, 16-aligned.
#[derive(Clone, Copy)]
#[repr(C, align(16))]
struct Block([f32; 64]);

/// The block's DCT, in place: given transposed (each of its columns a row of d), each row's DCT and then each column's,
/// as jfdctflt takes them, the result the right way round.
#[inline(always)]
unsafe fn fdct(d: &mut Block) {
    let p = d.0.as_mut_ptr() as *mut v128;
    let mut lo = [f32x4_splat(0.0); 8];
    let mut hi = [f32x4_splat(0.0); 8];
    // Each of the block's rows, four at a time: here a column of four lanes.
    for k in 0..8 {
        lo[k] = v128_load(p.add(k * 2));
        hi[k] = v128_load(p.add(k * 2 + 1));
    }
    dct8(&mut lo);
    dct8(&mut hi);
    // Turned the right way round: lo held rows 0-3 of the block across its 8 columns' (k) ...
    for k in [0, 4] {
        let [a, b, c, d] = &mut lo[k..k + 4] else { unreachable!() };
        transpose4(a, b, c, d);
        let [a, b, c, d] = &mut hi[k..k + 4] else { unreachable!() };
        transpose4(a, b, c, d);
    }
    // ... so now lo[k] is row (k & 3) of columns 0-3 (k < 4) or 4-7 (k >= 4), and hi the same for rows 4-7.
    let mut left = [lo[0], lo[1], lo[2], lo[3], hi[0], hi[1], hi[2], hi[3]];
    let mut right = [lo[4], lo[5], lo[6], lo[7], hi[4], hi[5], hi[6], hi[7]];
    dct8(&mut left);
    dct8(&mut right);
    for r in 0..8 {
        v128_store(p.add(r * 2), left[r]);
        v128_store(p.add(r * 2 + 1), right[r]);
    }
}

/// 64 ints, 16-aligned.
#[repr(C, align(16))]
struct Coefficients([i32; 64]);

#[inline(always)]
unsafe fn block(b: &mut Bits, c: &Coder, d: &mut Block, t: usize, pred: &mut i32) {
    fdct(d);
    // Quantised four at a time, in natural order, noting which are not zero.
    let mut q = Coefficients([0; 64]);
    let dv = c.divisors[t].as_ptr() as *const v128;
    let (dp, qp) = (d.0.as_ptr() as *const v128, q.0.as_mut_ptr() as *mut v128);
    let half = f32x4_splat(16384.5);
    let off = i32x4_splat(16384);
    let zero = i32x4_splat(0);
    let mut natural = 0u64;
    for i in 0..16 {
        let x = f32x4_add(f32x4_mul(v128_load(dp.add(i)), v128_load(dv.add(i))), half);
        let v = i32x4_sub(i32x4_trunc_sat_f32x4(x), off);
        v128_store(qp.add(i), v);
        natural |= (i32x4_bitmask(i32x4_ne(v, zero)) as u64) << (4 * i);
    }
    // Which are not zero, in zigzag order.
    let mut rest = 0u64;
    let mut m = natural & !1;
    while m != 0 {
        rest |= 1u64 << c.zigzag_of[m.trailing_zeros() as usize];
        m &= m - 1;
    }
    let (tdc, tac) = if t == 1 { (2, 3) } else { (0, 1) };
    let diff = q.0[0] - *pred;
    *pred = q.0[0];
    {
        let (nb, extra) = magnitude(diff);
        b.put(((c.hcode[tdc][nb as usize] as u32) << nb) | extra, c.hsize[tdc][nb as usize] as u32 + nb);
    }
    // From one that is not zero to the next, the run of zeros between them counted at once.
    let mut z = 0u32;
    while rest != 0 {
        let next = rest.trailing_zeros();
        let mut run = next - z - 1;
        while run > 15 {
            b.put(c.hcode[tac][0xF0] as u32, c.hsize[tac][0xF0] as u32);
            run -= 16;
        }
        code(b, c, tac, run, q.0[ZIGZAG[next as usize] as usize]);
        z = next;
        rest &= rest - 1;
    }
    if z < 63 {
        b.put(c.hcode[tac][0] as u32, c.hsize[tac][0] as u32);
    }
}

/// One MCU from its six blocks (four of Y, then Cb and Cr), each less 128; padded out to a whole byte.
#[inline(always)]
unsafe fn blocks(b: &mut Bits, c: &Coder, y: &mut [Block; 4], cb: &mut Block, cr: &mut Block) {
    let (mut pred_y, mut pred_cb, mut pred_cr) = (0, 0, 0);
    for k in 0..4 {
        block(b, c, &mut y[k], 0, &mut pred_y);
    }
    block(b, c, cb, 1, &mut pred_cb);
    block(b, c, cr, 1, &mut pred_cr);
    b.finish();
}

/// One MCU from its 256 palette indices (16 x 16, row by row), the palette as Y, Cb, Cr; each block transposed, as fdct
/// takes it.
unsafe fn mcu(b: &mut Bits, c: &Coder, idx: &[u8], pal: &[f32]) {
    let mut y = [Block([0.0; 64]); 4];
    let (mut cb, mut cr) = (Block([0.0; 64]), Block([0.0; 64]));
    for by in 0..2 {
        for bx in 0..2 {
            for r in 0..8 {
                for x in 0..8 {
                    y[by * 2 + bx].0[x * 8 + r] = pal[idx[(by * 8 + r) * 16 + bx * 8 + x] as usize * 3] - 128.0;
                }
            }
        }
    }
    for r in 0..8 {
        for x in 0..8 {
            let p = r * 32 + x * 2;
            let (i0, i1, i2, i3) = (idx[p] as usize * 3, idx[p + 1] as usize * 3, idx[p + 16] as usize * 3, idx[p + 17] as usize * 3);
            cb.0[x * 8 + r] = (pal[i0 + 1] + pal[i1 + 1] + pal[i2 + 1] + pal[i3 + 1]) * 0.25 - 128.0;
            cr.0[x * 8 + r] = (pal[i0 + 2] + pal[i1 + 2] + pal[i2 + 2] + pal[i3 + 2]) * 0.25 - 128.0;
        }
    }
    blocks(b, c, &mut y, &mut cb, &mut cr);
}

/// One MCU straight from its pixels: each the place in the MCU's own table of its stitch (its low 8 bits) and a code
/// (its high 8), the palette index its stitch's yarn's first entry (first[place]) and the code past it; the ground's
/// pixels a stitch past the last, whose yarn's first entry is the palette's own first, so their code is their index.
/// Each 2 x 2 of pixels looked up once, its Y to its block and its Cb and Cr averaged.
#[inline(always)]
unsafe fn mcu_of_pixels(b: &mut Bits, c: &Coder, pix: *const u16, first: &[u8; 256], pal: *const f32) {
    let mut y = [Block([0.0; 64]); 4];
    let (mut cb, mut cr) = (Block([0.0; 64]), Block([0.0; 64]));
    let colour = |v: u16| pal.add(3 * (first[(v & 255) as usize] as usize + (v >> 8) as usize));
    for r in (0..16).step_by(2) {
        for x in (0..16).step_by(2) {
            let p = r * 16 + x;
            let p0 = colour(*pix.add(p));
            let p1 = colour(*pix.add(p + 1));
            let p2 = colour(*pix.add(p + 16));
            let p3 = colour(*pix.add(p + 17));
            // Each block transposed, as fdct takes it.
            let yy = &mut y[(r >> 3) * 2 + (x >> 3)].0;
            let at = (x & 7) * 8 + (r & 7);
            yy[at] = *p0 - 128.0;
            yy[at + 8] = *p1 - 128.0;
            yy[at + 1] = *p2 - 128.0;
            yy[at + 9] = *p3 - 128.0;
            let q = (x >> 1) * 8 + (r >> 1);
            cb.0[q] = (*p0.add(1) + *p1.add(1) + *p2.add(1) + *p3.add(1)) * 0.25 - 128.0;
            cr.0[q] = (*p0.add(2) + *p1.add(2) + *p2.add(2) + *p3.add(2)) * 0.25 - 128.0;
        }
    }
    blocks(b, c, &mut y, &mut cb, &mut cr);
}

/// ycc: a palette's n colours, RGB, as Y, Cb, Cr (f32 each).
#[no_mangle]
pub unsafe extern "C" fn ycc(rgb: *const u8, n: usize, pal: *mut f32) {
    let rgb = part(rgb, 3 * n);
    for i in 0..n {
        let (r, g, bl) = (rgb[i * 3] as f32, rgb[i * 3 + 1] as f32, rgb[i * 3 + 2] as f32);
        *pal.add(i * 3) = 0.299 * r + 0.587 * g + 0.114 * bl;
        *pal.add(i * 3 + 1) = -0.168735892 * r - 0.331264108 * g + 0.5 * bl + 128.0;
        *pal.add(i * 3 + 2) = 0.5 * r - 0.418687589 * g - 0.081312411 * bl + 128.0;
    }
}

/// encodeMcu: one MCU on its own, from its 256 palette indices, for coding the ground ahead of time. Its length in bytes.
#[no_mangle]
pub unsafe extern "C" fn encodeMcu(idx: *const u8, pal: *const f32, out: *mut u8) -> u32 {
    let mut b = Bits { out, acc: 0, n: 0 };
    mcu(&mut b, coder(), part(idx, 256), part(pal, 256 * 3));
    b.out.offset_from(out) as u32
}

/// encodeCard: the card's whole scan, every MCU in turn: those listed in `mcus` coded from their pixels (see
/// mcu_of_pixels), each with its table of stitches (`sizes[j]` of them, one after another in `tables`), each stitch's
/// yarn's first colour `base[yarn]`; the rest copied from the ground's, coded ahead of time (MCU m's from groundAt[m]
/// to groundAt[m + 1]); each but the last followed by its restart marker. Its length in bytes.
#[no_mangle]
pub unsafe extern "C" fn encodeCard(
    mcus: *const u16,
    nmcus: usize,
    total: usize,
    sizes: *const u16,
    mut tables: *const u32,
    pix: *const u16,
    yarns: *const u8,
    base: *const u8,
    pal: *const f32,
    ground: *const u8,
    ground_at: *const u32,
    out: *mut u8,
) -> u32 {
    let c = coder();
    let (mcus, sizes, ground_at) = (part(mcus, nmcus), part(sizes, nmcus), part(ground_at, total + 1));
    let mut b = Bits { out, acc: 0, n: 0 };
    let mut first = [0u8; 256];
    let mut j = 0;
    for m in 0..total {
        if j < nmcus && mcus[j] as usize == m {
            for k in 0..sizes[j] as usize {
                first[k] = *base.add(*yarns.add(*tables.add(k) as usize) as usize);
            }
            tables = tables.add(sizes[j] as usize);
            mcu_of_pixels(&mut b, c, pix.add(j * 256), &first, pal);
            j += 1;
        } else {
            let (from, to) = (ground_at[m] as usize, ground_at[m + 1] as usize);
            core::ptr::copy_nonoverlapping(ground.add(from), b.out, to - from);
            b.out = b.out.add(to - from);
        }
        if m + 1 < total {
            *b.out = 0xFF;
            *b.out.add(1) = 0xD0 + (m & 7) as u8;
            b.out = b.out.add(2);
        }
    }
    b.out.offset_from(out) as u32
}

/// Bytes written one after another.
struct Writer(*mut u8);

impl Writer {
    unsafe fn put(&mut self, bytes: &[u8]) {
        core::ptr::copy_nonoverlapping(bytes.as_ptr(), self.0, bytes.len());
        self.0 = self.0.add(bytes.len());
    }
    unsafe fn marker(&mut self, m: u8, length: usize) {
        self.put(&[0xFF, m, (length >> 8) as u8, length as u8]);
    }
    unsafe fn huff_table(&mut self, id: u8, bits: &[u8; 16], vals: &[u8]) {
        let count: usize = bits.iter().map(|&b| b as usize).sum();
        self.marker(0xC4, 2 + 1 + 16 + count);
        self.put(&[id]);
        self.put(bits);
        self.put(&vals[..count]);
    }
}

/// header: the card's JPEG header, for a card `width` by `height`: SOI, JFIF, the two quantisation tables, the frame (Y
/// at 2 x 2 to each of Cb and Cr), the four Huffman tables, a restart after every MCU, and the scan's start. Its length
/// in bytes.
#[no_mangle]
pub unsafe extern "C" fn header(out: *mut u8, width: u32, height: u32) -> u32 {
    let mut p = Writer(out);
    p.put(&[0xFF, 0xD8]);
    p.marker(0xE0, 16);
    p.put(b"JFIF\0\x01\x01\0\0\x01\0\x01\0\0");
    for (t, qz) in [&QZ0, &QZ1].into_iter().enumerate() {
        p.marker(0xDB, 67);
        p.put(&[t as u8]);
        p.put(qz);
    }
    p.marker(0xC0, 17);
    p.put(&[8, (height >> 8) as u8, height as u8, (width >> 8) as u8, width as u8, 3]);
    p.put(&[1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
    p.huff_table(0x00, &DC0_BITS, &DC0_VALS);
    p.huff_table(0x10, &AC0_BITS, &AC0_VALS);
    p.huff_table(0x01, &DC1_BITS, &DC1_VALS);
    p.huff_table(0x11, &AC1_BITS, &AC1_VALS);
    p.marker(0xDD, 4);
    p.put(&[0, 1]);
    p.marker(0xDA, 12);
    p.put(&[3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0]);
    p.0.offset_from(out) as u32
}

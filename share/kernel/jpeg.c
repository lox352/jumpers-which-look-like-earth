// A baseline JPEG encoder for the card, 4:2:0, with a restart marker after every 16 x 16 block of pixels (MCU) so each
// is coded on its own: the card's ground, the same on every card, is coded once ahead of time (encodeMcu), and only the
// blocks with the jumper or the yarns' stripe in them are coded for each card (encodeCard). Quality 88, as the site's own.
#include "tables.h"

static float divisors[2][64];  // 1 / (q * aan[r] * aan[c] * 8), natural order
static unsigned short hcode[4][256];
static unsigned char hsize[4][256];
static unsigned char ZIGZAG_OF[64];  // each natural index's place in zigzag order

static void buildHuff(int t, const unsigned char *bits, const unsigned char *vals) {
  int k = 0;
  unsigned code = 0;
  for (int l = 1; l <= 16; l++) {
    for (int i = 0; i < bits[l - 1]; i++) {
      unsigned char v = vals[k++];
      hcode[t][v] = (unsigned short)code;
      hsize[t][v] = (unsigned char)l;
      code++;
    }
    code <<= 1;
  }
}

void jpegInit(void) {
  static const double aan[8] = {1.0, 1.387039845, 1.306562965, 1.175875602, 1.0, 0.785694958, 0.541196100, 0.275899379};
  for (int t = 0; t < 2; t++) {
    const unsigned char *qz = t ? QZ1 : QZ0;
    for (int z = 0; z < 64; z++) {
      int nat = ZIGZAG[z];
      divisors[t][nat] = (float)(1.0 / (qz[z] * aan[nat >> 3] * aan[nat & 7] * 8.0));
    }
  }
  for (int z = 0; z < 64; z++) ZIGZAG_OF[ZIGZAG[z]] = (unsigned char)z;
  buildHuff(0, DC0_BITS, DC0_VALS);
  buildHuff(1, AC0_BITS, AC0_VALS);
  buildHuff(2, DC1_BITS, DC1_VALS);
  buildHuff(3, AC1_BITS, AC1_VALS);
}

// The coded bits, gathered 64 at a time and written out 32 at a time, each 0xFF byte followed by a 0 as JPEG has it.
typedef struct {
  unsigned char *out;
  unsigned long long acc;  // the last n bits not yet written, at its bottom
  int n;
} Bits;

static inline void emit32(Bits *b, unsigned w) {
  // No 0xFF byte in w (no zero byte in ~w): all four at once, most significant first.
  if ((((~w) - 0x01010101u) & w & 0x80808080u) == 0) {
    unsigned be = __builtin_bswap32(w);
    __builtin_memcpy(b->out, &be, 4);
    b->out += 4;
    return;
  }
  for (int s = 24; s >= 0; s -= 8) {
    unsigned char byte = (unsigned char)(w >> s);
    *b->out++ = byte;
    if (byte == 0xFF) *b->out++ = 0;
  }
}

// size bits, at most 27 (a Huffman code of up to 16 and up to 11 bits of value), already masked.
static inline void put(Bits *b, unsigned bits, int size) {
  b->acc = (b->acc << size) | bits;
  b->n += size;
  if (b->n >= 32) {
    b->n -= 32;
    emit32(b, (unsigned)(b->acc >> b->n));
  }
}

// Padded out to a whole byte with ones, and every byte written.
static inline void finish(Bits *b) {
  int pad = (8 - (b->n & 7)) & 7;
  b->acc = (b->acc << pad) | ((1u << pad) - 1);
  b->n += pad;
  while (b->n >= 8) {
    b->n -= 8;
    unsigned char byte = (unsigned char)(b->acc >> b->n);
    *b->out++ = byte;
    if (byte == 0xFF) *b->out++ = 0;
  }
  b->acc = 0;
}

static inline int bitsOf(int a) { return a ? 32 - __builtin_clz((unsigned)a) : 0; }

// A coefficient's Huffman code and then its value's bits, as one.
static inline void code(Bits *b, int table, int run, int v) {
  int a = v < 0 ? -v : v, nb = bitsOf(a);
  int sym = (run << 4) | nb;
  unsigned extra = (unsigned)(v < 0 ? v - 1 : v) & ((1u << nb) - 1);
  put(b, ((unsigned)hcode[table][sym] << nb) | extra, hsize[table][sym] + nb);
}

// The AAN floating-point forward DCT (libjpeg's jfdctflt) of eight rows of four at once, down the rows: each lane one
// column's, with each the same arithmetic as one alone. Its scaling is in the divisors.
static inline void dct8(v128_t *v) {
  const v128_t c0 = wasm_f32x4_splat(0.707106781f), c1 = wasm_f32x4_splat(0.382683433f);
  const v128_t c2 = wasm_f32x4_splat(0.541196100f), c3 = wasm_f32x4_splat(1.306562965f);
  v128_t t0 = wasm_f32x4_add(v[0], v[7]), t7 = wasm_f32x4_sub(v[0], v[7]);
  v128_t t1 = wasm_f32x4_add(v[1], v[6]), t6 = wasm_f32x4_sub(v[1], v[6]);
  v128_t t2 = wasm_f32x4_add(v[2], v[5]), t5 = wasm_f32x4_sub(v[2], v[5]);
  v128_t t3 = wasm_f32x4_add(v[3], v[4]), t4 = wasm_f32x4_sub(v[3], v[4]);
  v128_t t10 = wasm_f32x4_add(t0, t3), t13 = wasm_f32x4_sub(t0, t3), t11 = wasm_f32x4_add(t1, t2), t12 = wasm_f32x4_sub(t1, t2);
  v[0] = wasm_f32x4_add(t10, t11);
  v[4] = wasm_f32x4_sub(t10, t11);
  v128_t z1 = wasm_f32x4_mul(wasm_f32x4_add(t12, t13), c0);
  v[2] = wasm_f32x4_add(t13, z1);
  v[6] = wasm_f32x4_sub(t13, z1);
  t10 = wasm_f32x4_add(t4, t5);
  t11 = wasm_f32x4_add(t5, t6);
  t12 = wasm_f32x4_add(t6, t7);
  v128_t z5 = wasm_f32x4_mul(wasm_f32x4_sub(t10, t12), c1);
  v128_t z2 = wasm_f32x4_add(wasm_f32x4_mul(c2, t10), z5);
  v128_t z4 = wasm_f32x4_add(wasm_f32x4_mul(c3, t12), z5);
  v128_t z3 = wasm_f32x4_mul(t11, c0);
  v128_t z11 = wasm_f32x4_add(t7, z3), z13 = wasm_f32x4_sub(t7, z3);
  v[5] = wasm_f32x4_add(z13, z2);
  v[3] = wasm_f32x4_sub(z13, z2);
  v[1] = wasm_f32x4_add(z11, z4);
  v[7] = wasm_f32x4_sub(z11, z4);
}

// Four rows of four, transposed.
static inline void transpose4(v128_t *a, v128_t *b, v128_t *c, v128_t *d) {
  v128_t ab0 = wasm_i32x4_shuffle(*a, *b, 0, 4, 1, 5), ab1 = wasm_i32x4_shuffle(*a, *b, 2, 6, 3, 7);
  v128_t cd0 = wasm_i32x4_shuffle(*c, *d, 0, 4, 1, 5), cd1 = wasm_i32x4_shuffle(*c, *d, 2, 6, 3, 7);
  *a = wasm_i32x4_shuffle(ab0, cd0, 0, 1, 4, 5);
  *b = wasm_i32x4_shuffle(ab0, cd0, 2, 3, 6, 7);
  *c = wasm_i32x4_shuffle(ab1, cd1, 0, 1, 4, 5);
  *d = wasm_i32x4_shuffle(ab1, cd1, 2, 3, 6, 7);
}

// The block's DCT, in place: given transposed (each of its columns a row of d), each row's DCT and then each
// column's, as jfdctflt takes them, the result the right way round.
static void fdct(float *d) {
  v128_t lo[8], hi[8];
  // Each of the block's rows, four at a time: here a column of four lanes.
  for (int k = 0; k < 8; k++) {
    lo[k] = wasm_v128_load(d + k * 8);
    hi[k] = wasm_v128_load(d + k * 8 + 4);
  }
  dct8(lo);
  dct8(hi);
  // Turned the right way round: lo held rows 0-3 of the block across its 8 columns' (k) ...
  for (int k = 0; k < 8; k += 4) {
    transpose4(&lo[k], &lo[k + 1], &lo[k + 2], &lo[k + 3]);
    transpose4(&hi[k], &hi[k + 1], &hi[k + 2], &hi[k + 3]);
  }
  // ... so now lo[k] is row (k & 3) of columns 0-3 (k < 4) or 4-7 (k >= 4), and hi the same for rows 4-7.
  v128_t left[8] = {lo[0], lo[1], lo[2], lo[3], hi[0], hi[1], hi[2], hi[3]};
  v128_t right[8] = {lo[4], lo[5], lo[6], lo[7], hi[4], hi[5], hi[6], hi[7]};
  dct8(left);
  dct8(right);
  for (int r = 0; r < 8; r++) {
    wasm_v128_store(d + r * 8, left[r]);
    wasm_v128_store(d + r * 8 + 4, right[r]);
  }
}

static void block(Bits *b, float *d, int t, int *pred) {
  fdct(d);
  // Quantised four at a time, in natural order, noting which are not zero.
  int q[64] __attribute__((aligned(16)));
  const float *dv = divisors[t];
  const v128_t half = wasm_f32x4_splat(16384.5f), off = wasm_i32x4_splat(16384), zero = wasm_i32x4_splat(0);
  unsigned long long natural = 0;
  for (int i = 0; i < 16; i++) {
    v128_t x = wasm_f32x4_add(wasm_f32x4_mul(wasm_v128_load(d + 4 * i), wasm_v128_load(dv + 4 * i)), half);
    v128_t v = wasm_i32x4_sub(wasm_i32x4_trunc_sat_f32x4(x), off);
    wasm_v128_store(q + 4 * i, v);
    natural |= (unsigned long long)wasm_i32x4_bitmask(wasm_i32x4_ne(v, zero)) << (4 * i);
  }
  // Which are not zero, in zigzag order.
  unsigned long long rest = 0;
  for (unsigned long long m = natural & ~1ull; m; m &= m - 1) rest |= 1ull << ZIGZAG_OF[__builtin_ctzll(m)];
  const int tdc = t ? 2 : 0, tac = t ? 3 : 1;
  int diff = q[0] - *pred;
  *pred = q[0];
  {
    int a = diff < 0 ? -diff : diff, nb = bitsOf(a);
    unsigned extra = (unsigned)(diff < 0 ? diff - 1 : diff) & ((1u << nb) - 1);
    put(b, ((unsigned)hcode[tdc][nb] << nb) | extra, hsize[tdc][nb] + nb);
  }
  // From one that is not zero to the next, the run of zeros between them counted at once.
  int z = 0;
  for (; rest; rest &= rest - 1) {
    int next = __builtin_ctzll(rest);
    int run = next - z - 1;
    for (; run > 15; run -= 16) put(b, hcode[tac][0xF0], hsize[tac][0xF0]);
    code(b, tac, run, q[ZIGZAG[next]]);
    z = next;
  }
  if (z < 63) put(b, hcode[tac][0], hsize[tac][0]);
}

// One MCU from its six blocks (four of Y, then Cb and Cr), each less 128; padded out to a whole byte.
static void blocks(Bits *b, float (*y)[64], float *cb, float *cr) {
  int predY = 0, predCb = 0, predCr = 0;
  for (int k = 0; k < 4; k++) block(b, y[k], 0, &predY);
  block(b, cb, 1, &predCb);
  block(b, cr, 1, &predCr);
  finish(b);
}

// One MCU from its 256 palette indices (16 x 16, row by row), the palette as Y, Cb, Cr; each block transposed, as fdct
// takes it.
static void mcu(Bits *b, const unsigned char *idx, const float *pal) {
  float y[4][64] __attribute__((aligned(16))), cb[64] __attribute__((aligned(16))), cr[64] __attribute__((aligned(16)));
  for (int by = 0; by < 2; by++)
    for (int bx = 0; bx < 2; bx++)
      for (int r = 0; r < 8; r++)
        for (int x = 0; x < 8; x++) y[by * 2 + bx][x * 8 + r] = pal[idx[(by * 8 + r) * 16 + bx * 8 + x] * 3] - 128.f;
  for (int r = 0; r < 8; r++)
    for (int x = 0; x < 8; x++) {
      int p = r * 32 + x * 2;
      cb[x * 8 + r] = (pal[idx[p] * 3 + 1] + pal[idx[p + 1] * 3 + 1] + pal[idx[p + 16] * 3 + 1] + pal[idx[p + 17] * 3 + 1]) * 0.25f - 128.f;
      cr[x * 8 + r] = (pal[idx[p] * 3 + 2] + pal[idx[p + 1] * 3 + 2] + pal[idx[p + 16] * 3 + 2] + pal[idx[p + 17] * 3 + 2]) * 0.25f - 128.f;
    }
  blocks(b, y, cb, cr);
}

// One MCU straight from its pixels: each the place in the MCU's own table of its stitch (its low 8 bits) and a code
// (its high 8), the palette index its stitch's yarn's first entry (first[place]) and the code past it; the ground's
// pixels a stitch past the last, whose yarn's first entry is the palette's own first, so their code is their index.
// Each 2 x 2 of pixels looked up once, its Y to its block and its Cb and Cr averaged.
static void mcuOfPixels(Bits *b, const unsigned short *pix, const unsigned char *first, const float *pal) {
  float y[4][64] __attribute__((aligned(16))), cb[64] __attribute__((aligned(16))), cr[64] __attribute__((aligned(16)));
  for (int r = 0; r < 16; r += 2)
    for (int x = 0; x < 16; x += 2) {
      int p = r * 16 + x;
      unsigned v0 = pix[p], v1 = pix[p + 1], v2 = pix[p + 16], v3 = pix[p + 17];
      const float *p0 = pal + 3 * (first[v0 & 255] + (v0 >> 8));
      const float *p1 = pal + 3 * (first[v1 & 255] + (v1 >> 8));
      const float *p2 = pal + 3 * (first[v2 & 255] + (v2 >> 8));
      const float *p3 = pal + 3 * (first[v3 & 255] + (v3 >> 8));
      // Each block transposed, as fdct takes it.
      float *yy = y[(r >> 3) * 2 + (x >> 3)] + (x & 7) * 8 + (r & 7);
      yy[0] = p0[0] - 128.f;
      yy[8] = p1[0] - 128.f;
      yy[1] = p2[0] - 128.f;
      yy[9] = p3[0] - 128.f;
      int q = (x >> 1) * 8 + (r >> 1);
      cb[q] = (p0[1] + p1[1] + p2[1] + p3[1]) * 0.25f - 128.f;
      cr[q] = (p0[2] + p1[2] + p2[2] + p3[2]) * 0.25f - 128.f;
    }
  blocks(b, y, cb, cr);
}

// A palette's RGB as Y, Cb, Cr.
void ycc(const unsigned char *rgb, int n, float *pal) {
  for (int i = 0; i < n; i++) {
    float r = rgb[i * 3], g = rgb[i * 3 + 1], bl = rgb[i * 3 + 2];
    pal[i * 3] = 0.299f * r + 0.587f * g + 0.114f * bl;
    pal[i * 3 + 1] = -0.168735892f * r - 0.331264108f * g + 0.5f * bl + 128.f;
    pal[i * 3 + 2] = 0.5f * r - 0.418687589f * g - 0.081312411f * bl + 128.f;
  }
}

// One MCU on its own, for coding the ground ahead of time: its length in bytes.
unsigned encodeMcu(const unsigned char *idx, const float *pal, unsigned char *out) {
  Bits b = {out, 0, 0};
  mcu(&b, idx, pal);
  return (unsigned)(b.out - out);
}

// The card's whole scan: every MCU in turn, those listed in `mcus` coded from their pixels (see mcuOfPixels), each
// with its table of stitches (`sizes[j]` of them, one after another in `tables`), the rest copied from the ground's,
// coded ahead of time, each but the last followed by its restart marker. Its length in bytes.
unsigned encodeCard(const unsigned short *mcus, int nmcus, int total, const unsigned short *sizes, const unsigned *tables, const unsigned short *pix,
                    const unsigned char *yarns, const unsigned char *base, const float *pal, const unsigned char *ground, const unsigned *groundAt,
                    unsigned char *out) {
  Bits b = {out, 0, 0};
  unsigned char first[256];
  int j = 0;
  for (int m = 0; m < total; m++) {
    if (j < nmcus && mcus[j] == m) {
      for (int k = 0; k < sizes[j]; k++) first[k] = base[yarns[tables[k]]];
      tables += sizes[j];
      mcuOfPixels(&b, pix + j * 256, first, pal);
      j++;
    } else {
      unsigned len = groundAt[m + 1] - groundAt[m];
      __builtin_memcpy(b.out, ground + groundAt[m], len);
      b.out += len;
    }
    if (m + 1 < total) {
      *b.out++ = 0xFF;
      *b.out++ = (unsigned char)(0xD0 + (m & 7));
    }
  }
  return (unsigned)(b.out - out);
}

// The card's JPEG header: SOI, JFIF, the two quantisation tables, the frame (Y at 2 x 2 to each of Cb and Cr), the four
// Huffman tables, a restart after every MCU, and the scan's start. Its length in bytes.
static unsigned char *marker(unsigned char *p, int m, int length) {
  *p++ = 0xFF;
  *p++ = (unsigned char)m;
  *p++ = (unsigned char)(length >> 8);
  *p++ = (unsigned char)length;
  return p;
}

static unsigned char *huffTable(unsigned char *p, int id, const unsigned char *bits, const unsigned char *vals) {
  int count = 0;
  for (int l = 0; l < 16; l++) count += bits[l];
  p = marker(p, 0xC4, 2 + 1 + 16 + count);
  *p++ = (unsigned char)id;
  for (int l = 0; l < 16; l++) *p++ = bits[l];
  for (int k = 0; k < count; k++) *p++ = vals[k];
  return p;
}

unsigned header(unsigned char *out, int width, int height) {
  static const unsigned char jfif[14] = {'J', 'F', 'I', 'F', 0, 1, 1, 0, 0, 1, 0, 1, 0, 0};
  unsigned char *p = out;
  *p++ = 0xFF;
  *p++ = 0xD8;
  p = marker(p, 0xE0, 16);
  for (int k = 0; k < 14; k++) *p++ = jfif[k];
  for (int t = 0; t < 2; t++) {
    p = marker(p, 0xDB, 67);
    *p++ = (unsigned char)t;
    for (int z = 0; z < 64; z++) *p++ = (t ? QZ1 : QZ0)[z];
  }
  p = marker(p, 0xC0, 17);
  *p++ = 8;
  *p++ = (unsigned char)(height >> 8);
  *p++ = (unsigned char)height;
  *p++ = (unsigned char)(width >> 8);
  *p++ = (unsigned char)width;
  *p++ = 3;
  static const unsigned char frame[9] = {1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1};
  for (int k = 0; k < 9; k++) *p++ = frame[k];
  p = huffTable(p, 0x00, DC0_BITS, DC0_VALS);
  p = huffTable(p, 0x10, AC0_BITS, AC0_VALS);
  p = huffTable(p, 0x01, DC1_BITS, DC1_VALS);
  p = huffTable(p, 0x11, AC1_BITS, AC1_VALS);
  p = marker(p, 0xDD, 4);
  *p++ = 0;
  *p++ = 1;
  p = marker(p, 0xDA, 12);
  static const unsigned char scan[10] = {3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0};
  for (int k = 0; k < 10; k++) *p++ = scan[k];
  return (unsigned)(p - out);
}

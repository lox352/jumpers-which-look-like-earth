// The link maker's card, as WebAssembly (see share/README.md): each stitch's
// yarn for an Earth - the site's dye, oneYarnARib and twoARound
// (src/earth/dye.ts), exactly - and the card's JPEG from them (jpeg.c). No
// libc: the Worker lays everything out in memory. Built by build.sh.
#include <wasm_simd128.h>
typedef unsigned char u8;
typedef unsigned short u16;
typedef unsigned int u32;
typedef int i32;

#define WIDTH 1080
#define HEIGHT 540
#define ROW_BINS 65536
#define TAN_BINS 4096

// Tables, made once by init().
static double cosRow[HEIGHT + 1];   // cos(r pi / 540): row r is ez in (cosRow[r+1], cosRow[r]]
static u16 rowLut[ROW_BINS];        // the least row in each bin of ez over [-1, 1]
static double tanCol[136];          // tan(k pi / 540), k = 0..135: within an octant, the column boundaries
static u8 tanLut[TAN_BINS];         // the least k in each bin of t over [0, 1]

static double sin_(double x) {
  // Only for building the tables, from a Taylor series after reducing to [-pi/4, pi/4] would be overkill:
  // the tables are built from cos and tan by their own series, accurate to the last bit or so.
  double x2 = x * x, term = x, sum = x;
  for (int k = 1; k < 30; k++) {
    term *= -x2 / ((2 * k) * (2 * k + 1));
    sum += term;
  }
  return sum;
}
static double cos_(double x) {
  double x2 = x * x, term = 1, sum = 1;
  for (int k = 1; k < 30; k++) {
    term *= -x2 / ((2 * k - 1) * (2 * k));
    sum += term;
  }
  return sum;
}

#define PI 3.141592653589793

void init(void) {
  for (int r = 0; r <= HEIGHT; r++) {
    double a = r * PI / HEIGHT;
    // Reduced about pi/2 for accuracy: cos(a) = sin(pi/2 - a).
    cosRow[r] = sin_(PI / 2 - a);
  }
  cosRow[0] = 1;
  cosRow[HEIGHT] = -1;
  // From the top bin (ez near 1, row 0) down, the row only grows: one pass.
  {
    int r = 0;
    for (int b = ROW_BINS - 1; b >= 0; b--) {
      double hi = -1 + (double)(b + 1) * 2 / ROW_BINS;
      while (r < HEIGHT - 1 && hi <= cosRow[r + 1]) r++;
      rowLut[b] = (u16)r;
    }
  }
  for (int k = 0; k <= 135; k++) {
    double a = k * PI / HEIGHT;
    tanCol[k] = sin_(a) / cos_(a);
  }
  {
    int k = 0;
    for (int b = 0; b < TAN_BINS; b++) {
      double lo = (double)b / TAN_BINS;
      while (k < 135 && lo >= tanCol[k + 1]) k++;
      tanLut[b] = (u8)k;
    }
  }
}

static inline int rowOf(double ez) {
  if (ez > 1) ez = 1;
  if (ez < -1) ez = -1;
  int b = (int)((ez + 1) * (ROW_BINS / 2));
  if (b >= ROW_BINS) b = ROW_BINS - 1;
  int r = rowLut[b];
  while (r < HEIGHT - 1 && ez <= cosRow[r + 1]) r++;
  return r;
}

// floor(atan(t) * 540 / pi) for t in [0, 1].
static inline int octant(double t) {
  int b = (int)(t * TAN_BINS);
  if (b >= TAN_BINS) b = TAN_BINS - 1;
  int k = tanLut[b];
  while (k < 135 && t >= tanCol[k + 1]) k++;
  return k;
}

// floor((atan2(ey, ex) + pi) * 540 / pi), wrapped into [0, 1080), from ex and ey, their sizes ax and ay, and t, the
// lesser of those over the greater.
static inline int colFrom(double ex, double ey, double ax, double ay, double t) {
  if (ax == 0 && ay == 0) return 540;
  int col;
  int j = octant(t);
  if (ax >= ay) {
    // The ceiling of atan(t) * 540 / pi: one more than its floor, but where it is a whole number - 0, or 135 on the diagonal.
    int c = t == 0 || t == 1 ? j : j + 1;
    if (ex > 0) col = ey >= 0 ? 540 + j : 540 - c;
    else col = ey > 0 ? 1080 - c : (ey < 0 ? j : (t == 0 ? 0 : j));
  } else {
    int c = t == 0 ? j : j + 1;
    if (ey > 0) col = ex >= 0 ? 810 - c : 810 + j;
    else col = ex > 0 ? 270 + j : 270 - c;
  }
  if (col >= WIDTH) col -= WIDTH;
  return col;
}

static inline int colOf(double ex, double ey) {
  double ax = ex < 0 ? -ex : ex, ay = ey < 0 ? -ey : ey;
  return colFrom(ex, ey, ax, ay, ax >= ay ? ay / ax : ax / ay);
}

// dye: each point's yarn, the Earth turned by m. The points' x, then their y, then their z (n of each); two at a time,
// with each the same arithmetic as one alone.
void dye(const float *dir, i32 n, const double *m, const u8 *cells, u8 *out) {
  const float *xs = dir, *ys = dir + n, *zs = dir + 2 * n;
  const v128_t m0 = wasm_f64x2_splat(m[0]), m1 = wasm_f64x2_splat(m[1]), m2 = wasm_f64x2_splat(m[2]);
  const v128_t m3 = wasm_f64x2_splat(m[3]), m4 = wasm_f64x2_splat(m[4]), m5 = wasm_f64x2_splat(m[5]);
  const v128_t m6 = wasm_f64x2_splat(m[6]), m7 = wasm_f64x2_splat(m[7]), m8 = wasm_f64x2_splat(m[8]);
  i32 i = 0;
  for (; i + 2 <= n; i += 2) {
    v128_t x = wasm_f64x2_promote_low_f32x4(wasm_v128_load64_zero(xs + i));
    v128_t y = wasm_f64x2_promote_low_f32x4(wasm_v128_load64_zero(ys + i));
    v128_t z = wasm_f64x2_promote_low_f32x4(wasm_v128_load64_zero(zs + i));
    v128_t ex = wasm_f64x2_add(wasm_f64x2_add(wasm_f64x2_mul(m0, x), wasm_f64x2_mul(m1, y)), wasm_f64x2_mul(m2, z));
    v128_t ey = wasm_f64x2_add(wasm_f64x2_add(wasm_f64x2_mul(m3, x), wasm_f64x2_mul(m4, y)), wasm_f64x2_mul(m5, z));
    v128_t ez = wasm_f64x2_add(wasm_f64x2_add(wasm_f64x2_mul(m6, x), wasm_f64x2_mul(m7, y)), wasm_f64x2_mul(m8, z));
    v128_t ax = wasm_f64x2_abs(ex), ay = wasm_f64x2_abs(ey);
    v128_t t = wasm_f64x2_div(wasm_f64x2_min(ax, ay), wasm_f64x2_max(ax, ay));
    out[i] = cells[rowOf(wasm_f64x2_extract_lane(ez, 0)) * WIDTH +
                   colFrom(wasm_f64x2_extract_lane(ex, 0), wasm_f64x2_extract_lane(ey, 0), wasm_f64x2_extract_lane(ax, 0), wasm_f64x2_extract_lane(ay, 0), wasm_f64x2_extract_lane(t, 0))];
    out[i + 1] = cells[rowOf(wasm_f64x2_extract_lane(ez, 1)) * WIDTH +
                       colFrom(wasm_f64x2_extract_lane(ex, 1), wasm_f64x2_extract_lane(ey, 1), wasm_f64x2_extract_lane(ax, 1), wasm_f64x2_extract_lane(ay, 1), wasm_f64x2_extract_lane(t, 1))];
  }
  for (; i < n; i++) {
    double x = xs[i], y = ys[i], z = zs[i];
    double ex = m[0] * x + m[1] * y + m[2] * z;
    double ey = m[3] * x + m[4] * y + m[5] * z;
    double ez = m[6] * x + m[7] * y + m[8] * z;
    out[i] = cells[rowOf(ez) * WIDTH + colOf(ex, ey)];
  }
}

// For checking against the site's: the row and column alone.
i32 cellOf(double ex, double ey, double ez) { return rowOf(ez) * WIDTH + colOf(ex, ey); }

// oneYarnARib: each rib's stitches, as runs of them (first stitch, how many, which rib); the holes' yarns and ribs;
// and for each rib whether its hole alone says its yarn.
void ribs(u8 *yarns, const u32 *runs, i32 nruns, const u8 *holeYarns, const u8 *holeGroups, i32 h, const u8 *alone, double *counts /* 64*4 */, double *hole /* 64*4 */) {
  i32 g = 0;
  for (i32 k = 0; k < nruns; k++)
    if ((i32)runs[k * 3 + 2] + 1 > g) g = (i32)runs[k * 3 + 2] + 1;
  for (i32 k = 0; k < g * 4; k++) counts[k] = hole[k] = 0;
  for (i32 k = 0; k < nruns; k++) {
    const u8 *y = yarns + runs[k * 3];
    double *c = counts + runs[k * 3 + 2] * 4;
    for (u32 i = 0; i < runs[k * 3 + 1]; i++) c[y[i]] += 1;
  }
  if (h > 0) {
    for (i32 i = 0; i < h; i++)
      if (holeGroups[i] < g) hole[holeGroups[i] * 4 + holeYarns[i]] += 1;
    for (i32 q = 0; q < g; q++) {
      double r = counts[q * 4] + counts[q * 4 + 1] + counts[q * 4 + 2] + counts[q * 4 + 3];
      double hh = hole[q * 4] + hole[q * 4 + 1] + hole[q * 4 + 2] + hole[q * 4 + 3];
      if (hh > 0 && alone[q])
        for (int y = 0; y < 4; y++) counts[q * 4 + y] = hole[q * 4 + y];
      else if (r > 0 && hh > 0)
        for (int y = 0; y < 4; y++) counts[q * 4 + y] = counts[q * 4 + y] / r + hole[q * 4 + y] / hh;
    }
  }
  u8 modal[64];
  for (i32 q = 0; q < g; q++) {
    int best = 0;
    for (int y = 1; y < 4; y++)
      if (counts[q * 4 + y] > counts[q * 4 + best]) best = y;
    modal[q] = (u8)best;
  }
  for (i32 k = 0; k < nruns; k++) __builtin_memset(yarns + runs[k * 3], modal[runs[k * 3 + 2]], runs[k * 3 + 1]);
}

#define OCEAN 0
#define LAND 1
#define DESERT 3

// twoARound, in place: the stitches are knitted round by round, round r from stitch first[r] to first[r + 1]; counts is
// R*4 ints of scratch; ground and figure R bytes each.
void twoARound(u8 *yarns, const u32 *first, i32 R, i32 *counts, signed char *ground, signed char *figure) {
  for (i32 k = 0; k < R * 4; k++) counts[k] = 0;
  for (i32 r = 0; r < R; r++)
    for (u32 i = first[r]; i < first[r + 1]; i++) counts[r * 4 + (yarns[i] == DESERT ? LAND : yarns[i])]++;
  for (i32 r = 0; r < R; r++) {
    int best = -1;
    for (int c = 0; c < 4; c++)
      if (counts[r * 4 + c] > 0 && (best < 0 || counts[r * 4 + c] > counts[r * 4 + best])) best = c;
    ground[r] = (signed char)best;
  }
  for (i32 r = 0; r < R; r++) {
    figure[r] = -1;
    if (ground[r] < 0) continue;
    i32 near[4] = {0, 0, 0, 0};
    i32 lo = r - 3 < 0 ? 0 : r - 3, hi = r + 3 > R - 1 ? R - 1 : r + 3;
    for (i32 q = lo; q <= hi; q++)
      for (int c = 0; c < 4; c++) near[c] += counts[q * 4 + c] * (q == r ? 4 : 1);
    int best = -1;
    for (int c = 0; c < 4; c++)
      if (c != ground[r] && counts[r * 4 + c] > 0 && (best < 0 || near[c] > near[best])) best = c;
    figure[r] = (signed char)best;
  }
  for (i32 r = 0; r < R; r++) {
    int g = ground[r], f = figure[r];
    for (u32 i = first[r]; i < first[r + 1]; i++) {
      int y = yarns[i] == DESERT ? LAND : yarns[i];
      yarns[i] = (u8)(y == g || y == f ? y : (f >= 0 && (y != OCEAN) == (f != OCEAN) ? f : g));
    }
  }
}

#include "jpeg.c"

// The end of the static data: where the caller may lay out its own.
extern unsigned char __heap_base;
u32 heapBase(void) { return (u32)&__heap_base; }

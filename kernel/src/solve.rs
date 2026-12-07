//! The fitted maps' solvers (src/earth/conformal.ts and even.ts): conjugate
//! gradients, the same sums in the same order as the TypeScript that set them
//! up had them, so a map comes out the same to the last bit. The systems are
//! laid out by the caller in memory this module gives it; a solve runs in
//! batches of steps, so the page can say how far it has got between them.
//!
//! A step goes over the matrix and its vectors as few times as its sums let
//! it: a dot product is summed as the vector it is of is worked out, and what
//! nothing reads until later is worked out later, alongside something else.
//! The rows are summed two at a time, so that neither row's sum waits on the
//! other's, and read without checking each entry is in range, once the
//! matrix has been checked as a whole (see `Rows::check`). A least-squares
//! system is kept transposed as well, so that A^T r is summed a column at a
//! time rather than scattered a row at a time - each column's terms in the
//! order of their rows, the order they were scattered in. Every sum's terms
//! are added in the same order as before, so the maps are the same to the
//! last bit, a third quicker or more.

use crate::{part, part_mut};

/// A sparse matrix by rows: row i's entries from start[i] to start[i + 1].
struct Rows {
    start: Vec<u32>,
    column: Vec<u32>,
    value: Vec<f64>,
    /// The length of vector the rows were checked against (see `check`), since they were last handed out to be laid out.
    checked: Option<usize>,
}

impl Rows {
    fn new(rows: usize, entries: usize) -> Rows {
        Rows { start: vec![0; rows + 1], column: vec![0; entries], value: vec![0.0; entries], checked: None }
    }

    /// Where the starts or the columns are, to be laid out: they are to be checked again before they are read.
    fn lay_out(&mut self, columns: bool) -> *mut u32 {
        self.checked = None;
        if columns {
            self.column.as_mut_ptr()
        } else {
            self.start.as_mut_ptr()
        }
    }

    /// Checks that the rows can be read against a vector of n without checking each entry: every row's entries in
    /// order, among the entries, and every column one of n. Stops the kernel if not, as an index out of range would.
    fn check(&mut self, n: usize) {
        let rows = self.start.len() - 1;
        let end = self.start[rows] as usize;
        assert!(self.start.windows(2).all(|w| w[0] <= w[1]) && end <= self.column.len() && end <= self.value.len());
        assert!(self.column[self.start[0] as usize..end].iter().all(|&c| (c as usize) < n));
        self.checked = Some(n);
    }

    /// Each row's sum with x, from `from(i)`, each term added in the order of the row's entries: handed to `each`, in
    /// the order of the rows. Two rows at a time, their terms side by side, so that neither's sum waits on the other's.
    #[inline(always)]
    fn each_row(&self, x: &[f64], from: impl Fn(usize) -> f64, mut each: impl FnMut(usize, f64)) {
        assert!(self.checked == Some(x.len()));
        let rows = self.start.len() - 1;
        // Safety: checked, above - every start is one of the starts, every row's entries are among the entries, and
        // every column is one of x's.
        let start = |i: usize| unsafe { *self.start.get_unchecked(i) as usize };
        let term = |k: usize| unsafe { *self.value.get_unchecked(k) * *x.get_unchecked(*self.column.get_unchecked(k) as usize) };
        let mut i = 0;
        while i + 1 < rows {
            let (a, b, c) = (start(i), start(i + 1), start(i + 2));
            let both = (b - a).min(c - b);
            let (mut s, mut t) = (from(i), from(i + 1));
            for k in 0..both {
                s += term(a + k);
                t += term(b + k);
            }
            for k in a + both..b {
                s += term(k);
            }
            for k in b + both..c {
                t += term(k);
            }
            each(i, s);
            each(i + 1, t);
            i += 2;
        }
        if i < rows {
            let mut s = from(i);
            for k in start(i)..start(i + 1) {
                s += term(k);
            }
            each(i, s);
        }
    }

    /// out = these rows times x; and |out|^2.
    #[inline(never)]
    fn product(&self, x: &[f64], out: &mut [f64]) -> f64 {
        let out = &mut out[..self.start.len() - 1];
        let mut squares = 0.0;
        self.each_row(x, |_| 0.0, |i, v| {
            out[i] = v;
            squares += v * v;
        });
        squares
    }

    /// The rows' transpose, checked against how many rows there are: a row of it for each column, its entries in the
    /// order of the rows they are in here - the order their terms were added in, scattered a row at a time.
    fn transposed(&self, columns: usize) -> Rows {
        let rows = self.start.len() - 1;
        let entries = self.start[rows] as usize - self.start[0] as usize;
        let mut t = Rows::new(columns, entries);
        for &c in &self.column[self.start[0] as usize..self.start[rows] as usize] {
            t.start[c as usize + 1] += 1;
        }
        for j in 0..columns {
            t.start[j + 1] += t.start[j];
        }
        let mut next = t.start.clone();
        for i in 0..rows {
            for k in self.start[i] as usize..self.start[i + 1] as usize {
                let c = self.column[k] as usize;
                t.column[next[c] as usize] = i as u32;
                t.value[next[c] as usize] = self.value[k];
                next[c] += 1;
            }
        }
        t.check(rows);
        t
    }
}

/// Least squares, min |A x - rhs|, by conjugate gradients on the normal equations (CGLS): the conformal map's fit.
pub struct LeastSquares {
    rows: Rows,
    /// A transposed, from lsBegin.
    columns: Option<Rows>,
    rhs: Vec<f64>,
    x: Vec<f64>,
    r: Vec<f64>,
    q: Vec<f64>,
    s: Vec<f64>,
    dir: Vec<f64>,
    gamma: f64,
    gamma0: f64,
    iterations: u32,
}

/// A least-squares system of m rows, n unknowns and `entries` entries, for the caller to lay out (see the getters).
#[no_mangle]
pub extern "C" fn lsNew(m: usize, n: usize, entries: usize) -> *mut LeastSquares {
    Box::into_raw(Box::new(LeastSquares {
        rows: Rows::new(m, entries),
        columns: None,
        rhs: vec![0.0; m],
        x: vec![0.0; n],
        r: vec![0.0; m],
        q: vec![0.0; m],
        s: vec![0.0; n],
        dir: vec![0.0; n],
        gamma: 0.0,
        gamma0: 0.0,
        iterations: 0,
    }))
}

#[no_mangle]
pub unsafe extern "C" fn lsStart(ls: *mut LeastSquares) -> *mut u32 { (*ls).rows.lay_out(false) }
#[no_mangle]
pub unsafe extern "C" fn lsColumn(ls: *mut LeastSquares) -> *mut u32 { (*ls).rows.lay_out(true) }
#[no_mangle]
pub unsafe extern "C" fn lsValue(ls: *mut LeastSquares) -> *mut f64 { (*ls).rows.value.as_mut_ptr() }
#[no_mangle]
pub unsafe extern "C" fn lsRhs(ls: *mut LeastSquares) -> *mut f64 { (*ls).rhs.as_mut_ptr() }
/// Where the solve starts, laid out by the caller, and where it ends.
#[no_mangle]
pub unsafe extern "C" fn lsX(ls: *mut LeastSquares) -> *mut f64 { (*ls).x.as_mut_ptr() }
#[no_mangle]
pub unsafe extern "C" fn lsGamma(ls: *mut LeastSquares) -> f64 { (*ls).gamma }
#[no_mangle]
pub unsafe extern "C" fn lsGamma0(ls: *mut LeastSquares) -> f64 { (*ls).gamma0 }
#[no_mangle]
pub unsafe extern "C" fn lsIterations(ls: *mut LeastSquares) -> u32 { (*ls).iterations }

/// Once laid out, and before the system is changed again: the matrix checked and transposed, the residual and the
/// first direction.
#[no_mangle]
pub unsafe extern "C" fn lsBegin(ls: *mut LeastSquares) {
    let LeastSquares { rows, columns, rhs, x, r, s, dir, gamma, gamma0, iterations, .. } = &mut *ls;
    rows.check(x.len());
    let columns = columns.insert(rows.transposed(x.len()));
    rows.product(x, r);
    for (r, b) in r.iter_mut().zip(rhs.iter()) {
        *r = b - *r;
    }
    let g = columns.product(r, s);
    dir.copy_from_slice(s);
    *gamma = g;
    *gamma0 = g;
    *iterations = 0;
}

/// Steps until the gradient, squared, is `tolerance` of where it started, or `most` steps in all; stopping early
/// after each step whose count before it was a multiple of `every`, for the caller to say how far it has got.
/// Whether it has finished.
#[no_mangle]
pub unsafe extern "C" fn lsRun(ls: *mut LeastSquares, tolerance: f64, most: u32, every: u32) -> u32 {
    let LeastSquares { rows, columns, x, r, q, s, dir, gamma, gamma0, iterations, .. } = &mut *ls;
    let columns = columns.as_ref().expect("lsBegin first");
    while *iterations < most && *gamma > tolerance * *gamma0 {
        // q = A dir, and |q|^2.
        let qq = rows.product(dir, q);
        let alpha = *gamma / qq;
        for (r, &q) in r.iter_mut().zip(q.iter()) {
            *r -= alpha * q;
        }
        // s = A^T r, and |s|^2.
        let next = columns.product(r, s);
        let beta = next / *gamma;
        *gamma = next;
        // x moved along the direction - read by nothing in between, so moved here, with the direction itself.
        for ((x, d), &s) in x.iter_mut().zip(dir.iter_mut()).zip(s.iter()) {
            *x += alpha * *d;
            *d = s + beta * *d;
        }
        let done = *iterations;
        *iterations += 1;
        if every > 0 && done % every == 0 {
            return 0;
        }
    }
    1
}

#[no_mangle]
pub unsafe extern "C" fn lsFree(ls: *mut LeastSquares) {
    drop(Box::from_raw(ls));
}

/// A symmetric system, its diagonal apart, solved by conjugate gradients preconditioned by the diagonal, over the
/// unknowns marked active: the even map's, the same matrix for the longitude and the height.
pub struct Symmetric {
    diag: Vec<f64>,
    rows: Rows,
    active: Vec<u8>,
    r: Vec<f64>,
    z: Vec<f64>,
    q: Vec<f64>,
    d: Vec<f64>,
}

#[no_mangle]
pub extern "C" fn symNew(n: usize, entries: usize) -> *mut Symmetric {
    Box::into_raw(Box::new(Symmetric {
        diag: vec![0.0; n],
        rows: Rows::new(n, entries),
        active: vec![0; n],
        r: vec![0.0; n],
        z: vec![0.0; n],
        q: vec![0.0; n],
        d: vec![0.0; n],
    }))
}

#[no_mangle]
pub unsafe extern "C" fn symDiag(s: *mut Symmetric) -> *mut f64 { (*s).diag.as_mut_ptr() }
#[no_mangle]
pub unsafe extern "C" fn symStart(s: *mut Symmetric) -> *mut u32 { (*s).rows.lay_out(false) }
#[no_mangle]
pub unsafe extern "C" fn symColumn(s: *mut Symmetric) -> *mut u32 { (*s).rows.lay_out(true) }
#[no_mangle]
pub unsafe extern "C" fn symValue(s: *mut Symmetric) -> *mut f64 { (*s).rows.value.as_mut_ptr() }
#[no_mangle]
pub unsafe extern "C" fn symActive(s: *mut Symmetric) -> *mut u8 { (*s).active.as_mut_ptr() }

/// Solves for x (n f64, where it starts, then where it ends) against b (n f64), in at most `steps` steps.
#[no_mangle]
pub unsafe extern "C" fn symSolve(s: *mut Symmetric, b: *const f64, x: *mut f64, steps: u32) {
    let Symmetric { diag, rows, active, r, z, q, d } = &mut *s;
    let n = diag.len();
    if rows.checked != Some(n) {
        rows.check(n);
    }
    // Every vector the system's length, so that an index into one needs no checking against the others.
    let (active, r, z, q, d) = (&active[..n], &mut r[..n], &mut z[..n], &mut q[..n], &mut d[..n]);
    let (b, x) = (part(b, n), part_mut(x, n));
    sym_product(diag, rows, active, x, q);
    let mut rz = 0.0;
    for i in 0..n {
        r[i] = if active[i] != 0 { b[i] - q[i] } else { 0.0 };
        z[i] = if active[i] != 0 { r[i] / diag[i] } else { 0.0 };
        d[i] = z[i];
        rz += r[i] * z[i];
    }
    let mut it = 0;
    while it < steps && rz > 0.0 {
        // q = M d, and d.q over the active unknowns.
        let dq = sym_product(diag, rows, active, d, q);
        if dq <= 0.0 {
            break;
        }
        let a = rz / dq;
        let mut next = 0.0;
        for i in 0..n {
            if active[i] == 0 {
                continue;
            }
            x[i] += a * d[i];
            r[i] -= a * q[i];
            z[i] = r[i] / diag[i];
            next += r[i] * z[i];
        }
        let beta = next / rz;
        rz = next;
        for (d, &z) in d.iter_mut().zip(z.iter()) {
            *d = z + beta * *d;
        }
        it += 1;
    }
}

/// out = M x, M the system's matrix - its diagonal and its rows; and x.out over the active unknowns.
#[inline(never)]
fn sym_product(diag: &[f64], rows: &Rows, active: &[u8], x: &[f64], out: &mut [f64]) -> f64 {
    // All the system's length, and as many rows, so that a row's index needs no checking against them.
    let n = diag.len();
    assert!(rows.start.len() == n + 1 && active.len() == n && x.len() == n && out.len() == n);
    let mut dot = 0.0;
    rows.each_row(x, |i| diag[i] * x[i], |i, v| {
        out[i] = v;
        if active[i] != 0 {
            dot += x[i] * v;
        }
    });
    dot
}

#[no_mangle]
pub unsafe extern "C" fn symFree(s: *mut Symmetric) {
    drop(Box::from_raw(s));
}

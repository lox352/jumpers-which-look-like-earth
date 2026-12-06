//! The fitted maps' solvers (src/earth/conformal.ts and even.ts): conjugate
//! gradients, the same sums in the same order as the TypeScript that set them
//! up had them, so a map comes out the same to the last bit. The systems are
//! laid out by the caller in memory this module gives it; a solve runs in
//! batches of steps, so the page can say how far it has got between them.

use crate::{part, part_mut};

/// A sparse matrix by rows: row i's entries from start[i] to start[i + 1].
struct Rows {
    start: Vec<u32>,
    column: Vec<u32>,
    value: Vec<f64>,
}

impl Rows {
    fn multiply(&self, x: &[f64], out: &mut [f64]) {
        for (i, o) in out.iter_mut().enumerate() {
            let (a, b) = (self.start[i] as usize, self.start[i + 1] as usize);
            let mut s = 0.0;
            for k in a..b {
                s += self.value[k] * x[self.column[k] as usize];
            }
            *o = s;
        }
    }
    fn multiply_transposed(&self, y: &[f64], out: &mut [f64]) {
        out.fill(0.0);
        for (i, &yi) in y.iter().enumerate() {
            let (a, b) = (self.start[i] as usize, self.start[i + 1] as usize);
            for k in a..b {
                out[self.column[k] as usize] += self.value[k] * yi;
            }
        }
    }
}

/// Least squares, min |A x - rhs|, by conjugate gradients on the normal equations (CGLS): the conformal map's fit.
pub struct LeastSquares {
    rows: Rows,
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
        rows: Rows { start: vec![0; m + 1], column: vec![0; entries], value: vec![0.0; entries] },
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
pub unsafe extern "C" fn lsStart(ls: *mut LeastSquares) -> *mut u32 { (*ls).rows.start.as_mut_ptr() }
#[no_mangle]
pub unsafe extern "C" fn lsColumn(ls: *mut LeastSquares) -> *mut u32 { (*ls).rows.column.as_mut_ptr() }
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

/// Once laid out: the residual and the first direction.
#[no_mangle]
pub unsafe extern "C" fn lsBegin(ls: *mut LeastSquares) {
    let ls = &mut *ls;
    ls.rows.multiply(&ls.x, &mut ls.r);
    for (r, b) in ls.r.iter_mut().zip(&ls.rhs) {
        *r = b - *r;
    }
    ls.rows.multiply_transposed(&ls.r, &mut ls.s);
    ls.dir.copy_from_slice(&ls.s);
    let mut gamma = 0.0;
    for &v in &ls.s {
        gamma += v * v;
    }
    ls.gamma = gamma;
    ls.gamma0 = gamma;
    ls.iterations = 0;
}

/// Steps until the gradient, squared, is `tolerance` of where it started, or `most` steps in all; stopping early
/// after each step whose count before it was a multiple of `every`, for the caller to say how far it has got.
/// Whether it has finished.
#[no_mangle]
pub unsafe extern "C" fn lsRun(ls: *mut LeastSquares, tolerance: f64, most: u32, every: u32) -> u32 {
    let ls = &mut *ls;
    let (n, m) = (ls.x.len(), ls.r.len());
    while ls.iterations < most && ls.gamma > tolerance * ls.gamma0 {
        ls.rows.multiply(&ls.dir, &mut ls.q);
        let mut qq = 0.0;
        for &v in &ls.q[..m] {
            qq += v * v;
        }
        let alpha = ls.gamma / qq;
        for i in 0..n {
            ls.x[i] += alpha * ls.dir[i];
        }
        for i in 0..m {
            ls.r[i] -= alpha * ls.q[i];
        }
        ls.rows.multiply_transposed(&ls.r, &mut ls.s);
        let mut next = 0.0;
        for &v in &ls.s[..n] {
            next += v * v;
        }
        let beta = next / ls.gamma;
        ls.gamma = next;
        for i in 0..n {
            ls.dir[i] = ls.s[i] + beta * ls.dir[i];
        }
        let done = ls.iterations;
        ls.iterations += 1;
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
    start: Vec<u32>,
    column: Vec<u32>,
    value: Vec<f64>,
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
        start: vec![0; n + 1],
        column: vec![0; entries],
        value: vec![0.0; entries],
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
pub unsafe extern "C" fn symStart(s: *mut Symmetric) -> *mut u32 { (*s).start.as_mut_ptr() }
#[no_mangle]
pub unsafe extern "C" fn symColumn(s: *mut Symmetric) -> *mut u32 { (*s).column.as_mut_ptr() }
#[no_mangle]
pub unsafe extern "C" fn symValue(s: *mut Symmetric) -> *mut f64 { (*s).value.as_mut_ptr() }
#[no_mangle]
pub unsafe extern "C" fn symActive(s: *mut Symmetric) -> *mut u8 { (*s).active.as_mut_ptr() }

/// Solves for x (n f64, where it starts, then where it ends) against b (n f64), in at most `steps` steps.
#[no_mangle]
pub unsafe extern "C" fn symSolve(s: *mut Symmetric, b: *const f64, x: *mut f64, steps: u32) {
    let s = &mut *s;
    let n = s.diag.len();
    let (b, x) = (part(b, n), part_mut(x, n));
    let Symmetric { diag, active, r, z, q, d, .. } = s;
    // Split off the matrix's own parts from the scratch, so the multiply can read the one and write the other.
    let mat = Mat { diag, start: &s.start, column: &s.column, value: &s.value };
    mat.multiply(x, q);
    let mut rz = 0.0;
    for i in 0..n {
        r[i] = if active[i] != 0 { b[i] - q[i] } else { 0.0 };
        z[i] = if active[i] != 0 { r[i] / diag[i] } else { 0.0 };
        d[i] = z[i];
        rz += r[i] * z[i];
    }
    let mut it = 0;
    while it < steps && rz > 0.0 {
        mat.multiply(d, q);
        let mut dq = 0.0;
        for i in 0..n {
            if active[i] != 0 {
                dq += d[i] * q[i];
            }
        }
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
        for i in 0..n {
            d[i] = z[i] + beta * d[i];
        }
        it += 1;
    }
}

struct Mat<'a> {
    diag: &'a [f64],
    start: &'a [u32],
    column: &'a [u32],
    value: &'a [f64],
}

impl Mat<'_> {
    fn multiply(&self, x: &[f64], out: &mut [f64]) {
        for (i, o) in out.iter_mut().enumerate() {
            let mut s = self.diag[i] * x[i];
            for k in self.start[i] as usize..self.start[i + 1] as usize {
                s += self.value[k] * x[self.column[k] as usize];
            }
            *o = s;
        }
    }
}

#[no_mangle]
pub unsafe extern "C" fn symFree(s: *mut Symmetric) {
    drop(Box::from_raw(s));
}

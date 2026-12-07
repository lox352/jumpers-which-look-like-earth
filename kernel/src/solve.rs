//! The fitted maps' solvers (src/earth/conformal.ts and even.ts). The systems are laid out by the caller in memory this
//! module gives it.
//!
//! The conformal map's fit is a least-squares problem, solved by conjugate gradients on its normal equations,
//! A^T A x = A^T b, preconditioned by symmetric successive over-relaxation (SSOR) - a sweep down the unknowns and a
//! sweep back up - and stepped by Eisenstat's trick, so that each step is the two sweeps and no more: a pass over
//! A^T A, where conjugate gradients on A itself (CGLS), as it was solved before, took a pass over A and one over A^T,
//! each as large, and took three or four times the steps. It runs in batches of steps, so the page can say how far it
//! has got between them, and stops where the gradient, squared, has fallen to the share of where it started that it
//! is asked for, as it did: it finds the same fit, to within that. Where it stops, the gradient is measured again,
//! from the fit itself.
//!
//! The even map's are the same matrix's systems, one for the longitude and one for the height, in every round of its
//! fit. The matrix is factored once, by Cholesky's method (as L D L^T), and each round's two systems are solved
//! exactly with it, side by side, so the factor is read once for both. Its unknowns are eliminated in an order nested
//! dissection finds from where they are, which keeps the factor to a few dozen entries an unknown.
//!
//! The rows are read without checking each entry is in range: a matrix the caller lays out is checked as a whole as
//! each call that reads it begins (see `Rows::check`), and what is made here and never handed out - A^T A, and the
//! even map's factor - as it is made.

use crate::{part, part_mut};

/// A sparse matrix by rows: row i's entries from start[i] to start[i + 1].
struct Rows {
    start: Vec<u32>,
    column: Vec<u32>,
    value: Vec<f64>,
}

impl Rows {
    fn new(rows: usize, entries: usize) -> Rows {
        Rows { start: vec![0; rows + 1], column: vec![0; entries], value: vec![0.0; entries] }
    }

    /// The rows, checked for reading against a vector of n without checking each entry: every row's entries among the
    /// entries, and every column one of n - else stopping the kernel, as an index out of range did - and the rows in
    /// order, which a read unchecked would otherwise run past the matrix on (read checked, a row whose start was past
    /// the next one's was read as having no entries). Checked as each call that reads them begins, and good for that
    /// call alone: the caller can write to them between calls, not during one.
    fn check(&self, n: usize) -> Checked<'_> {
        let rows = self.start.len() - 1;
        let end = self.start[rows] as usize;
        assert!(self.start.windows(2).all(|w| w[0] <= w[1]) && end <= self.column.len() && end <= self.value.len());
        assert!(self.column[self.start[0] as usize..end].iter().all(|&c| (c as usize) < n));
        Checked { rows: self, n }
    }
}

/// Rows checked against vectors of n (see Rows::check), borrowed for as long as they are read.
struct Checked<'a> {
    rows: &'a Rows,
    n: usize,
}

impl Checked<'_> {
    /// Each row's sum with x, each term added in the order of the row's entries: handed to `each`, in the order of the
    /// rows. Two rows at a time, their terms side by side, so that neither's sum waits on the other's.
    #[inline(always)]
    fn each_row(&self, x: &[f64], mut each: impl FnMut(usize, f64)) {
        assert!(x.len() == self.n);
        let Rows { start, column, value } = self.rows;
        let rows = start.len() - 1;
        // Safety: checked - every start is one of the starts, every row's entries are among the entries, and every
        // column is one of x's.
        let start = |i: usize| unsafe { *start.get_unchecked(i) as usize };
        let term = |k: usize| unsafe { *value.get_unchecked(k) * *x.get_unchecked(*column.get_unchecked(k) as usize) };
        let mut i = 0;
        while i + 1 < rows {
            let (a, b, c) = (start(i), start(i + 1), start(i + 2));
            let both = (b - a).min(c - b);
            let (mut s, mut t) = (0.0, 0.0);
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
            let mut s = 0.0;
            for k in start(i)..start(i + 1) {
                s += term(k);
            }
            each(i, s);
        }
    }

    /// out = these rows times x; and |out|^2.
    #[inline(never)]
    fn product(&self, x: &[f64], out: &mut [f64]) -> f64 {
        let out = &mut out[..self.rows.start.len() - 1];
        let mut squares = 0.0;
        self.each_row(x, |i, v| {
            out[i] = v;
            squares += v * v;
        });
        squares
    }

    /// The rows' transpose: a row of it for each column, its entries in the order of the rows they are in here - the
    /// order their terms were added in, scattered a row at a time.
    fn transposed(&self) -> Rows {
        let Rows { start, column, value } = self.rows;
        let rows = start.len() - 1;
        let (first, end) = (start[0] as usize, start[rows] as usize);
        let mut t = Rows::new(self.n, end - first);
        for &c in &column[first..end] {
            t.start[c as usize + 1] += 1;
        }
        for j in 0..self.n {
            t.start[j + 1] += t.start[j];
        }
        let mut next = t.start.clone();
        for i in 0..rows {
            for k in start[i] as usize..start[i + 1] as usize {
                let c = column[k] as usize;
                t.column[next[c] as usize] = i as u32;
                t.value[next[c] as usize] = value[k];
                next[c] += 1;
            }
        }
        t
    }
}

/// The relaxation factor of the conformal fit's sweeps: between 1, Gauss-Seidel's, and 2. Every map's fit takes
/// fewest steps near 1.5.
const OMEGA: f64 = 1.5;

/// A^T A, made from A as a solve begins: its diagonal, and the rest by rows, each row's columns in order, split at
/// its own into those before it, its lower triangle, and those after, its upper. With what the sweeps read of the
/// diagonal: D/omega, its inverse, and D less twice it, which Eisenstat's trick adds back. An unknown no row reads
/// has nothing on its diagonal to sweep by, and is swept by 1 in its place: its gradient is always 0, so it stays
/// where it starts, as conjugate gradients on A leave it.
///
/// Read without checking each entry, as it is made so - every row's entries among the entries, its lower triangle's
/// columns before its own and its upper's after, every column one of n - and never handed out, so never written but
/// here.
struct Normal {
    n: usize,
    diag: Vec<f64>,
    sweep: Vec<f64>,
    inverse: Vec<f64>,
    extra: Vec<f64>,
    /// Row i's entries from start[i] to start[i + 1], its upper triangle's from split[i].
    start: Vec<u32>,
    split: Vec<u32>,
    column: Vec<u32>,
    value: Vec<f64>,
}

impl Normal {
    /// A^T A from A, read by its rows, and transposed, by its columns: a row of A^T A for each column of A, summed
    /// over the rows of A that column has an entry in.
    fn new(a: &Checked, at: &Checked) -> Normal {
        let n = a.n;
        let (rows, columns) = (a.rows, at.rows);
        assert!(columns.start.len() == n + 1);
        let mut diag = vec![0.0; n];
        let (mut start, mut split) = (vec![0u32; n + 1], vec![0u32; n]);
        let (mut column, mut value) = (Vec::new(), Vec::new());
        // The row's sums by column, and the columns it has, as they come.
        let (mut sum, mut seen, mut has) = (vec![0.0; n], vec![u32::MAX; n], Vec::new());
        for i in 0..n {
            has.clear();
            for k in columns.start[i] as usize..columns.start[i + 1] as usize {
                let (row, a_ki) = (columns.column[k] as usize, columns.value[k]);
                for e in rows.start[row] as usize..rows.start[row + 1] as usize {
                    let j = rows.column[e] as usize;
                    if seen[j] != i as u32 {
                        seen[j] = i as u32;
                        sum[j] = 0.0;
                        has.push(j as u32);
                    }
                    sum[j] += a_ki * rows.value[e];
                }
            }
            // In order: a row has a handful of columns, a few more than the stitches round one.
            for k in 1..has.len() {
                let (c, mut to) = (has[k], k);
                while to > 0 && has[to - 1] > c {
                    has[to] = has[to - 1];
                    to -= 1;
                }
                has[to] = c;
            }
            let mut upper = None;
            for &j in &has {
                let j = j as usize;
                if j == i {
                    diag[i] = sum[j];
                    continue;
                }
                if j > i && upper.is_none() {
                    upper = Some(column.len());
                }
                column.push(j as u32);
                value.push(sum[j]);
            }
            split[i] = upper.unwrap_or(column.len()) as u32;
            start[i + 1] = column.len() as u32;
        }
        let sweep: Vec<f64> = diag.iter().map(|&d| if d > 0.0 { d / OMEGA } else { 1.0 }).collect();
        let inverse = sweep.iter().map(|&d| 1.0 / d).collect();
        let extra = diag.iter().zip(&sweep).map(|(&d, &s)| d - 2.0 * s).collect();
        Normal { n, diag, sweep, inverse, extra, start, split, column, value }
    }

    /// out = A^T A x.
    fn times(&self, x: &[f64], out: &mut [f64]) {
        let n = self.n;
        let (x, out) = (&x[..n], &mut out[..n]);
        for i in 0..n {
            let mut s = self.diag[i] * x[i];
            for k in self.start[i] as usize..self.start[i + 1] as usize {
                s += self.value[k] * x[self.column[k] as usize];
            }
            out[i] = s;
        }
    }

    /// out = c - A^T A x, the gradient where x is, from x itself; and its square.
    fn residual(&self, c: &[f64], x: &[f64], out: &mut [f64]) -> f64 {
        self.times(x, out);
        let mut squares = 0.0;
        for (out, &c) in out[..self.n].iter_mut().zip(&c[..self.n]) {
            *out = c - *out;
            squares += *out * *out;
        }
        squares
    }

    /// r.(D/omega)r: r's square in SSOR's measure.
    fn measure(&self, r: &[f64]) -> f64 {
        r[..self.n].iter().zip(&self.sweep).map(|(&r, &d)| r * d * r).sum()
    }

    /// y = (D/omega + U) x.
    fn upper_times(&self, x: &[f64], y: &mut [f64]) {
        let n = self.n;
        let (x, y) = (&x[..n], &mut y[..n]);
        for i in 0..n {
            let mut s = self.sweep[i] * x[i];
            for k in self.split[i] as usize..self.start[i + 1] as usize {
                s += self.value[k] * x[self.column[k] as usize];
            }
            y[i] = s;
        }
    }

    /// x = (D/omega + U)^-1 y: a sweep back up.
    fn upper_solve(&self, y: &[f64], x: &mut [f64]) {
        let n = self.n;
        let (y, x) = (&y[..n], &mut x[..n]);
        for i in (0..n).rev() {
            let mut s = y[i];
            for k in self.split[i] as usize..self.start[i + 1] as usize {
                s -= self.value[k] * x[self.column[k] as usize];
            }
            x[i] = s * self.inverse[i];
        }
    }

    /// r = (D/omega + L)^-1 r, in place: a sweep down.
    fn lower_solve(&self, r: &mut [f64]) {
        let n = self.n;
        let r = &mut r[..n];
        for i in 0..n {
            let mut s = r[i];
            for k in self.start[i] as usize..self.split[i] as usize {
                s -= self.value[k] * r[self.column[k] as usize];
            }
            r[i] = s * self.inverse[i];
        }
    }

    /// |(D/omega + L) r|^2: the gradient, squared - |A^T b - A^T A x|^2 - where the transformed residual is r.
    fn gradient(&self, r: &[f64]) -> f64 {
        let n = self.n;
        let r = &r[..n];
        let mut squares = 0.0;
        for i in 0..n {
            let mut s = self.sweep[i] * r[i];
            for k in self.start[i] as usize..self.split[i] as usize {
                s += self.value[k] * r[self.column[k] as usize];
            }
            squares += s * s;
        }
        squares
    }

    /// A step's sweep back up the unknowns, its direction made as it goes, p = (D/omega) r + beta p, and from it
    /// t = (D/omega + U)^-1 p.
    #[inline(never)]
    fn up(&self, r: &[f64], beta: f64, p: &mut [f64], t: &mut [f64]) {
        let n = self.n;
        let (r, p, t) = (&r[..n], &mut p[..n], &mut t[..n]);
        let (sweep, inverse) = (&self.sweep[..n], &self.inverse[..n]);
        let (start, split, column, value) = (&self.start[..n + 1], &self.split[..n], &self.column[..], &self.value[..]);
        for i in (0..n).rev() {
            let d = sweep[i] * r[i] + beta * p[i];
            p[i] = d;
            let mut s = d;
            // From the furthest column back, so that the nearest - the one just found - is waited for last.
            let mut k = start[i + 1] as usize;
            let first = split[i] as usize;
            while k > first {
                k -= 1;
                // Safety: made so (see Normal) - row i's upper triangle among the entries, every column one of n.
                s -= unsafe { *value.get_unchecked(k) * *t.get_unchecked(*column.get_unchecked(k) as usize) };
            }
            t[i] = s * inverse[i];
        }
    }

    /// A step's sweep down: v = (D/omega + L)^-1 (p + (D - 2 D/omega) t), and A^T A's product with p, as Eisenstat's
    /// trick finds it, q = t + v, written over t; and p.q.
    #[inline(never)]
    fn down(&self, p: &[f64], t: &mut [f64], v: &mut [f64]) -> f64 {
        let n = self.n;
        let (p, t, v) = (&p[..n], &mut t[..n], &mut v[..n]);
        let (extra, inverse) = (&self.extra[..n], &self.inverse[..n]);
        let (start, split, column, value) = (&self.start[..n + 1], &self.split[..n], &self.column[..], &self.value[..]);
        let mut pq = 0.0;
        for i in 0..n {
            let mut s = p[i] + extra[i] * t[i];
            for k in start[i] as usize..split[i] as usize {
                // Safety: made so (see Normal) - row i's lower triangle among the entries, every column one of n.
                s -= unsafe { *value.get_unchecked(k) * *v.get_unchecked(*column.get_unchecked(k) as usize) };
            }
            let w = s * inverse[i];
            v[i] = w;
            let q = t[i] + w;
            t[i] = q;
            pq += p[i] * q;
        }
        pq
    }
}

/// Least squares, min |A x - rhs|, by conjugate gradients on the normal equations, preconditioned by SSOR and stepped
/// by Eisenstat's trick (see above): the conformal map's fit.
///
/// The steps are taken on the system transformed by the sweeps, (D/omega + L)^-1 A^T A (D/omega + U)^-1, in which
/// SSOR is the diagonal, D/omega: y, where x = (D/omega + U)^-1 y, its residual r, (D/omega + L)^-1 of the normal
/// equations' own, and its direction p.
pub struct LeastSquares {
    rows: Rows,
    rhs: Vec<f64>,
    x: Vec<f64>,
    /// A^T A and A^T rhs, made by lsBegin: A^T A let go when A is handed out to be laid out again, to be made afresh.
    normal: Option<Normal>,
    c: Vec<f64>,
    y: Vec<f64>,
    r: Vec<f64>,
    p: Vec<f64>,
    t: Vec<f64>,
    v: Vec<f64>,
    /// r's square in SSOR's measure, r.(D/omega)r; and how much of the last direction the next keeps.
    rho: f64,
    beta: f64,
    /// The gradient, squared, as it was measured last and where it started.
    gamma: f64,
    gamma0: f64,
    iterations: u32,
}

/// A least-squares system of m rows, n unknowns and `entries` entries, for the caller to lay out (see the getters).
#[no_mangle]
pub extern "C" fn lsNew(m: usize, n: usize, entries: usize) -> *mut LeastSquares {
    Box::into_raw(Box::new(LeastSquares {
        rows: Rows::new(m, entries),
        rhs: vec![0.0; m],
        x: vec![0.0; n],
        normal: None,
        c: vec![0.0; n],
        y: vec![0.0; n],
        r: vec![0.0; n],
        p: vec![0.0; n],
        t: vec![0.0; n],
        v: vec![0.0; n],
        rho: 0.0,
        beta: 0.0,
        gamma: 0.0,
        gamma0: 0.0,
        iterations: 0,
    }))
}

/// Where A's parts are, to be laid out: begun again (see lsBegin) before the next step.
#[no_mangle]
pub unsafe extern "C" fn lsStart(ls: *mut LeastSquares) -> *mut u32 {
    (*ls).normal = None;
    (*ls).rows.start.as_mut_ptr()
}
#[no_mangle]
pub unsafe extern "C" fn lsColumn(ls: *mut LeastSquares) -> *mut u32 {
    (*ls).normal = None;
    (*ls).rows.column.as_mut_ptr()
}
#[no_mangle]
pub unsafe extern "C" fn lsValue(ls: *mut LeastSquares) -> *mut f64 {
    (*ls).normal = None;
    (*ls).rows.value.as_mut_ptr()
}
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

/// Once laid out: A^T A and A^T rhs, the gradient where x starts, and the transformed system's start.
#[no_mangle]
pub unsafe extern "C" fn lsBegin(ls: *mut LeastSquares) {
    let LeastSquares { rows, normal, rhs, c, x, y, r, p, rho, beta, gamma, gamma0, iterations, .. } = &mut *ls;
    let n = x.len();
    let a = rows.check(n);
    let transposed = a.transposed();
    let at = transposed.check(rhs.len());
    let made = Normal::new(&a, &at);
    // The gradient where x starts: A^T rhs - A^T A x, A^T rhs summed a column at a time.
    at.product(rhs, c);
    let g = made.residual(c, x, r);
    // The transformed system: y = (D/omega + U) x, r = (D/omega + L)^-1 r; its first direction, (D/omega) r, made
    // as the first step begins, from no direction before it.
    made.upper_times(x, y);
    made.lower_solve(r);
    *rho = made.measure(r);
    p.fill(0.0);
    *beta = 0.0;
    *normal = Some(made);
    *gamma = g;
    *gamma0 = g;
    *iterations = 0;
}

/// Steps until the gradient, squared, is `tolerance` of where it started, or `most` steps in all, measuring it every
/// `every` steps and handing back then, for the caller to say how far it has got; for 0, measuring it every step and
/// handing back once it has finished. Whether it has finished: then x is where the solve ended, and the gradient is
/// measured there afresh, from x. Run again, with more steps or a finer tolerance, it carries on from there.
#[no_mangle]
pub unsafe extern "C" fn lsRun(ls: *mut LeastSquares, tolerance: f64, most: u32, every: u32) -> u32 {
    let LeastSquares { normal, c, x, y, r, p, t, v, rho, beta, gamma, gamma0, iterations, .. } = &mut *ls;
    let normal = normal.as_ref().expect("lsBegin first");
    let n = normal.n;
    let (y, r, p) = (&mut y[..n], &mut r[..n], &mut p[..n]);
    loop {
        let stuck = !(*rho > 0.0);
        if stuck || *iterations >= most || *gamma <= tolerance * *gamma0 {
            // Close enough, or as far as it can go: x from y, and the gradient there worked out from x itself, which
            // the residual carried from step to step drifts from as its sums round. It stops all the same, rather
            // than begin again from x's own: on a system near singular, where the drift is largest, that gradient's
            // own rounding is as large, and a solve begun again from it goes further off, not nearer.
            normal.upper_solve(y, x);
            *gamma = normal.residual(c, x, t);
            return 1;
        }
        normal.up(r, *beta, p, t);
        let pq = normal.down(p, t, v);
        if !(pq > 0.0) {
            *rho = 0.0;
            continue;
        }
        let alpha = *rho / pq;
        let q = &t[..n];
        let sweep = &normal.sweep[..n];
        let mut next = 0.0;
        for i in 0..n {
            y[i] += alpha * p[i];
            r[i] -= alpha * q[i];
            next += r[i] * sweep[i] * r[i];
        }
        *beta = next / *rho;
        *rho = next;
        *iterations += 1;
        if every == 0 || *iterations % every == 0 {
            *gamma = normal.gradient(r);
            if every != 0 {
                return 0;
            }
        }
    }
}

#[no_mangle]
pub unsafe extern "C" fn lsFree(ls: *mut LeastSquares) {
    drop(Box::from_raw(ls));
}

/// The even map's system: symmetric, and positive definite over the unknowns marked active - its diagonal, and the
/// rest by rows - the same matrix for the longitude and the height in every round of its fit. Factored once, as
/// P M P^T = L D L^T over the active unknowns, and solved exactly against one pair of right-hand sides after another.
/// An unknown not active stays where it is, and the rows that read it read it there. Among the active unknowns, the
/// factor reads only each row's entries on the unknowns eliminated before it, and takes the rest to be their mirrors:
/// the rows must be symmetric, each entry as its mirror is, or it is another matrix's factor.
pub struct Symmetric {
    diag: Vec<f64>,
    rows: Rows,
    active: Vec<u8>,
    /// Where each unknown is, three to one, which orders them (see `dissect`).
    position: Vec<f32>,
    /// Made by symFactor.
    factor: Option<Factor>,
}

/// The factor of a symmetric system over its active unknowns, in the order they are eliminated in.
struct Factor {
    /// The unknown eliminated k-th.
    order: Vec<u32>,
    /// L, below its diagonal of ones, by columns: column k's entries from start[k] to start[k + 1], each in a row after
    /// k, in order.
    start: Vec<u32>,
    row: Vec<u32>,
    value: Vec<f64>,
    /// D.
    pivot: Vec<f64>,
    /// An active row's entries on unknowns not active: the row, by when it is eliminated; the unknown; the entry.
    outside: Vec<(u32, u32, f64)>,
    /// The two right-hand sides side by side, in the order of elimination, as a solve works on them.
    work: Vec<f64>,
}

/// No unknown: a root of the elimination tree, or one not active.
const NONE: u32 = u32::MAX;

/// Below this many unknowns, a part is eliminated in the order it comes in: cutting it again saves less than it costs.
const LEAF: usize = 48;

impl Factor {
    /// The system's factor over its active unknowns; None where it is not positive definite there.
    fn new(diag: &[f64], rows: &Checked, active: &[u8], position: &[f32]) -> Option<Factor> {
        let n = diag.len();
        assert!(rows.n == n && rows.rows.start.len() == n + 1 && active.len() == n && position.len() == 3 * n);
        let Rows { start: from, column, value: entry } = rows.rows;
        let mut order: Vec<u32> = (0..n as u32).filter(|&u| active[u as usize] != 0).collect();
        let m = order.len();
        dissect(&mut order, rows, position, &mut vec![0; n], &mut Vec::with_capacity(m));
        // When each unknown is eliminated; NONE for one not active.
        let mut when = vec![NONE; n];
        for (k, &u) in order.iter().enumerate() {
            when[u as usize] = k as u32;
        }
        // Row k's entries before it, in the order of elimination: an iterator over them, each read once a pass.
        let before = |k: usize| {
            let u = order[k] as usize;
            (from[u] as usize..from[u + 1] as usize).map(|e| (when[column[e] as usize], e)).filter(move |&(i, _)| i < k as u32)
        };

        // The elimination tree, and how many entries each column of L has: row k of L has an entry in each column on
        // the paths up the tree from the columns of row k's own entries before it, as far as k.
        let (mut parent, mut seen, mut count) = (vec![NONE; m], vec![NONE; m], vec![0u32; m]);
        for k in 0..m {
            seen[k] = k as u32;
            for (i, _) in before(k) {
                let mut i = i as usize;
                while seen[i] != k as u32 {
                    if parent[i] == NONE {
                        parent[i] = k as u32;
                    }
                    count[i] += 1;
                    seen[i] = k as u32;
                    i = parent[i] as usize;
                }
            }
        }
        let mut start = vec![0u32; m + 1];
        for k in 0..m {
            start[k + 1] = start[k] + count[k];
        }
        let filled = start[m] as usize;
        let (mut row, mut value, mut pivot) = (vec![0u32; filled], vec![0.0; filled], vec![0.0; m]);
        let mut outside = Vec::new();

        // Row by row, each row's entries of L from the rows above it: its own entries scattered into y, then each
        // column it has an entry in, in an order that takes every column before the columns below it in the tree.
        let (mut y, mut path, mut stack, mut made) = (vec![0.0; m], vec![0u32; m], vec![0u32; m], vec![0u32; m]);
        seen.fill(NONE);
        for k in 0..m {
            let u = order[k] as usize;
            seen[k] = k as u32;
            let mut d = diag[u];
            let mut top = m;
            for e in from[u] as usize..from[u + 1] as usize {
                let (c, v) = (column[e] as usize, entry[e]);
                let i = when[c];
                if i == NONE {
                    outside.push((k as u32, c as u32, v));
                    continue;
                }
                let i = i as usize;
                if i == k {
                    d += v;
                    continue;
                }
                if i > k {
                    continue;
                }
                y[i] += v;
                let (mut i, mut len) = (i, 0);
                while seen[i] != k as u32 {
                    path[len] = i as u32;
                    len += 1;
                    seen[i] = k as u32;
                    i = parent[i] as usize;
                }
                while len > 0 {
                    len -= 1;
                    top -= 1;
                    stack[top] = path[len];
                }
            }
            for &i in &stack[top..m] {
                let i = i as usize;
                let yi = y[i];
                y[i] = 0.0;
                let (first, end) = (start[i] as usize, (start[i] + made[i]) as usize);
                // Safety: made so - column i's entries so far are among L's, each in a row of the m.
                unsafe {
                    for p in first..end {
                        *y.get_unchecked_mut(*row.get_unchecked(p) as usize) -= *value.get_unchecked(p) * yi;
                    }
                }
                let l = yi / pivot[i];
                d -= l * yi;
                row[end] = k as u32;
                value[end] = l;
                made[i] += 1;
            }
            if !(d > 0.0) {
                return None;
            }
            pivot[k] = d;
        }
        Some(Factor { order, start, row, value, pivot, outside, work: vec![0.0; 2 * m] })
    }

    /// x against b and x2 against b2, exactly, over the active unknowns; the rest as they are.
    fn solve(&mut self, b: &[f64], x: &mut [f64], b2: &[f64], x2: &mut [f64]) {
        let Factor { order, start, row, value, pivot, outside, work } = self;
        let m = order.len();
        let w = &mut work[..2 * m];
        for (k, &u) in order.iter().enumerate() {
            w[2 * k] = b[u as usize];
            w[2 * k + 1] = b2[u as usize];
        }
        for &(k, c, v) in outside.iter() {
            w[2 * k as usize] -= v * x[c as usize];
            w[2 * k as usize + 1] -= v * x2[c as usize];
        }
        assert!(start.len() == m + 1 && pivot.len() == m && start[m] as usize <= row.len().min(value.len()));
        // L z = w, down the columns; then D, and L^T back up them. Safety: made so - every column's entries among L's,
        // each in a row of the m.
        unsafe {
            for k in 0..m {
                let (a, a2) = (w[2 * k], w[2 * k + 1]);
                for p in *start.get_unchecked(k) as usize..*start.get_unchecked(k + 1) as usize {
                    let (r, l) = (*row.get_unchecked(p) as usize, *value.get_unchecked(p));
                    *w.get_unchecked_mut(2 * r) -= l * a;
                    *w.get_unchecked_mut(2 * r + 1) -= l * a2;
                }
            }
            for k in (0..m).rev() {
                let (mut a, mut a2) = (w[2 * k] / pivot[k], w[2 * k + 1] / pivot[k]);
                for p in *start.get_unchecked(k) as usize..*start.get_unchecked(k + 1) as usize {
                    let (r, l) = (*row.get_unchecked(p) as usize, *value.get_unchecked(p));
                    a -= l * *w.get_unchecked(2 * r);
                    a2 -= l * *w.get_unchecked(2 * r + 1);
                }
                w[2 * k] = a;
                w[2 * k + 1] = a2;
            }
        }
        for (k, &u) in order.iter().enumerate() {
            x[u as usize] = w[2 * k];
            x2[u as usize] = w[2 * k + 1];
        }
    }
}

/// Whether unknown u is next to one on `side`: one its row has an entry on.
fn next_to(rows: &Checked, sides: &[u8], u: u32, side: u8) -> bool {
    let Rows { start, column, .. } = rows.rows;
    let u = u as usize;
    column[start[u] as usize..start[u + 1] as usize].iter().any(|&c| sides[c as usize] == side)
}

/// Rearranges `nodes` into the order to eliminate them in, by nested dissection (George, 1973) from where they are:
/// cut in two across the longest side of the box around them, at the middle one along it; of each side's unknowns
/// next to the other side, whichever are fewer set apart, last, so that none left on one side is next to one on the
/// other; and each side ordered the same way, first. Eliminating one side's then fills nothing in on the other's,
/// and the fill-in is kept to the set-apart ones' rows, which are few.
fn dissect(nodes: &mut [u32], rows: &Checked, position: &[f32], sides: &mut [u8], scratch: &mut Vec<u32>) {
    if nodes.len() <= LEAF {
        return;
    }
    let at = |u: u32, axis: usize| position[3 * u as usize + axis];
    let (mut low, mut high) = ([f32::INFINITY; 3], [f32::NEG_INFINITY; 3]);
    for &u in nodes.iter() {
        for a in 0..3 {
            low[a] = low[a].min(at(u, a));
            high[a] = high[a].max(at(u, a));
        }
    }
    let mut axis = 0;
    for a in 1..3 {
        if high[a] - low[a] > high[axis] - low[axis] {
            axis = a;
        }
    }
    let half = nodes.len() / 2;
    nodes.select_nth_unstable_by(half, |&u, &v| at(u, axis).total_cmp(&at(v, axis)).then(u.cmp(&v)));
    for (k, &u) in nodes.iter().enumerate() {
        sides[u as usize] = if k < half { 1 } else { 2 };
    }
    let edge = |side: u8, other: u8, sides: &[u8]| nodes.iter().filter(|&&u| sides[u as usize] == side && next_to(rows, sides, u, other)).count();
    let (cut, other) = if edge(1, 2, sides) <= edge(2, 1, sides) { (1, 2) } else { (2, 1) };
    // Each side's own first, in the order they came; then those set apart, marked 3 as they are found.
    scratch.clear();
    let mut left = 0;
    for &u in nodes.iter() {
        let side = sides[u as usize];
        if side == cut && next_to(rows, sides, u, other) {
            sides[u as usize] = 3;
            continue;
        }
        scratch.push(u);
        left += (side == 1) as usize;
    }
    let right = scratch.len() - left;
    scratch.extend(nodes.iter().filter(|&&u| sides[u as usize] == 3));
    for &u in nodes.iter() {
        sides[u as usize] = 0;
    }
    nodes.copy_from_slice(scratch);
    let (first, rest) = nodes.split_at_mut(left);
    dissect(first, rows, position, sides, scratch);
    dissect(&mut rest[..right], rows, position, sides, scratch);
}

#[no_mangle]
pub extern "C" fn symNew(n: usize, entries: usize) -> *mut Symmetric {
    Box::into_raw(Box::new(Symmetric { diag: vec![0.0; n], rows: Rows::new(n, entries), active: vec![0; n], position: vec![0.0; 3 * n], factor: None }))
}

#[no_mangle]
pub unsafe extern "C" fn symDiag(s: *mut Symmetric) -> *mut f64 { (*s).diag.as_mut_ptr() }
#[no_mangle]
pub unsafe extern "C" fn symStart(s: *mut Symmetric) -> *mut u32 { (*s).rows.start.as_mut_ptr() }
#[no_mangle]
pub unsafe extern "C" fn symColumn(s: *mut Symmetric) -> *mut u32 { (*s).rows.column.as_mut_ptr() }
#[no_mangle]
pub unsafe extern "C" fn symValue(s: *mut Symmetric) -> *mut f64 { (*s).rows.value.as_mut_ptr() }
#[no_mangle]
pub unsafe extern "C" fn symActive(s: *mut Symmetric) -> *mut u8 { (*s).active.as_mut_ptr() }
#[no_mangle]
pub unsafe extern "C" fn symPosition(s: *mut Symmetric) -> *mut f32 { (*s).position.as_mut_ptr() }

/// Factors the system as it is laid out: 1 if it is positive definite over the active unknowns, 0 if not, when it
/// cannot be solved. Factored again, it is the system as it is laid out then.
#[no_mangle]
pub unsafe extern "C" fn symFactor(s: *mut Symmetric) -> u32 {
    let Symmetric { diag, rows, active, position, factor } = &mut *s;
    *factor = None;
    *factor = Factor::new(diag, &rows.check(diag.len()), active, position);
    factor.is_some() as u32
}

/// L's entries below its diagonal, as the system was last factored: how much its order saved.
#[no_mangle]
pub unsafe extern "C" fn symFill(s: *mut Symmetric) -> u32 {
    (*s).factor.as_ref().map_or(0, |f| f.start[f.order.len()])
}

/// x against b and x2 against b2, each n f64, exactly, as the system was last factored: its active unknowns; the rest
/// stay where they are, as the rows that read them read them. 1 once solved; 0, x and x2 as they were, where the
/// system has no factor - never factored, or its last factoring refused.
#[no_mangle]
pub unsafe extern "C" fn symSolve2(s: *mut Symmetric, b: *const f64, x: *mut f64, b2: *const f64, x2: *mut f64) -> u32 {
    let n = (*s).diag.len();
    let Some(factor) = (*s).factor.as_mut() else { return 0 };
    factor.solve(part(b, n), part_mut(x, n), part(b2, n), part_mut(x2, n));
    1
}

#[no_mangle]
pub unsafe extern "C" fn symFree(s: *mut Symmetric) {
    drop(Box::from_raw(s));
}

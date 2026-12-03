/*
 * simplex.js
 * A two phase simplex solver written from scratch (no libraries).
 *
 * Solves:  maximize  c · x
 *          subject to  a_i · x  (<=, >=, =)  b_i   for every constraint i
 *                      x >= 0
 *
 * Phase 1 finds a feasible starting point using artificial variables.
 * Phase 2 optimizes the real objective. Bland's rule is used for choosing
 * the entering and leaving variables, which prevents cycling.
 */
(function (root) {
  'use strict';

  const EPS = 1e-9;
  const MAX_PIVOTS = 1000;

  // Gauss-Jordan pivot on tableau T at row r, column c.
  function pivot(T, basis, r, c) {
    const width = T[0].length;
    const p = T[r][c];
    for (let j = 0; j < width; j++) T[r][j] /= p;
    for (let i = 0; i < T.length; i++) {
      if (i === r) continue;
      const factor = T[i][c];
      if (Math.abs(factor) > EPS) {
        for (let j = 0; j < width; j++) T[i][j] -= factor * T[r][j];
      }
    }
    basis[r] = c;
  }

  // Reduced cost of column j for a maximization objective `obj`.
  function reducedCost(T, basis, obj, j) {
    let value = obj[j];
    for (let i = 0; i < T.length; i++) value -= obj[basis[i]] * T[i][j];
    return value;
  }

  function objectiveValue(T, basis, obj, rhs) {
    let value = 0;
    for (let i = 0; i < T.length; i++) value += obj[basis[i]] * T[i][rhs];
    return value;
  }

  // Runs simplex iterations until optimal or unbounded.
  function iterate(T, basis, obj, numCols, canEnter) {
    const rhs = numCols;
    let pivots = 0;
    while (pivots < MAX_PIVOTS) {
      // Entering column: smallest index with positive reduced cost (Bland).
      let enter = -1;
      for (let j = 0; j < numCols; j++) {
        if (!canEnter(j) || basis.indexOf(j) !== -1) continue;
        if (reducedCost(T, basis, obj, j) > EPS) { enter = j; break; }
      }
      if (enter === -1) return { status: 'optimal', pivots };

      // Leaving row: minimum ratio test, ties broken by smallest basis index.
      let leave = -1;
      let best = Infinity;
      for (let i = 0; i < T.length; i++) {
        const a = T[i][enter];
        if (a > EPS) {
          const ratio = T[i][rhs] / a;
          if (ratio < best - EPS || (Math.abs(ratio - best) <= EPS && basis[i] < basis[leave])) {
            best = ratio;
            leave = i;
          }
        }
      }
      if (leave === -1) return { status: 'unbounded', pivots };

      pivot(T, basis, leave, enter);
      pivots++;
    }
    return { status: 'limit', pivots };
  }

  /**
   * @param {number[]} c  objective coefficients (maximize)
   * @param {{a:number[], op:'<='|'>='|'=', b:number}[]} constraints
   * @returns {{status:string, x?:number[], z?:number, pivots:number}}
   */
  function solve(c, constraints) {
    const n = c.length;

    // Make every right hand side non negative (flip the row if needed).
    const rows = constraints.map(con => {
      let a = con.a.slice();
      let b = con.b;
      let op = con.op;
      if (b < 0) {
        a = a.map(v => -v);
        b = -b;
        op = op === '<=' ? '>=' : op === '>=' ? '<=' : '=';
      }
      return { a, b, op };
    });

    const m = rows.length;
    const numSlack = rows.filter(r => r.op !== '=').length;
    const numArtificial = rows.filter(r => r.op !== '<=').length;
    const cols = n + numSlack + numArtificial;
    const rhs = cols;

    const T = [];
    const basis = [];
    const artificial = new Set();
    let slackCol = n;
    let artCol = n + numSlack;

    rows.forEach(r => {
      const row = new Array(cols + 1).fill(0);
      for (let j = 0; j < n; j++) row[j] = r.a[j] || 0;
      row[rhs] = r.b;
      if (r.op === '<=') {
        row[slackCol] = 1;          // slack variable starts in the basis
        basis.push(slackCol++);
      } else {
        if (r.op === '>=') row[slackCol++] = -1; // surplus variable
        row[artCol] = 1;            // artificial variable starts in the basis
        artificial.add(artCol);
        basis.push(artCol++);
      }
      T.push(row);
    });

    let pivots = 0;

    // Phase 1: maximize  -(sum of artificial variables).
    if (artificial.size > 0) {
      const phase1 = new Array(cols).fill(0);
      artificial.forEach(j => { phase1[j] = -1; });
      const result = iterate(T, basis, phase1, cols, () => true);
      pivots += result.pivots;
      if (objectiveValue(T, basis, phase1, rhs) < -1e-7) {
        return { status: 'infeasible', pivots };
      }
      // Push any artificial variable still in the basis (at value 0) out of it.
      for (let i = 0; i < m; i++) {
        if (!artificial.has(basis[i])) continue;
        for (let j = 0; j < n + numSlack; j++) {
          if (Math.abs(T[i][j]) > EPS && basis.indexOf(j) === -1) {
            pivot(T, basis, i, j);
            pivots++;
            break;
          }
        }
      }
    }

    // Phase 2: maximize the real objective, artificial columns may not re-enter.
    const phase2 = new Array(cols).fill(0);
    for (let j = 0; j < n; j++) phase2[j] = c[j];
    const result = iterate(T, basis, phase2, cols, j => !artificial.has(j));
    pivots += result.pivots;
    if (result.status === 'unbounded') return { status: 'unbounded', pivots };
    if (result.status !== 'optimal') return { status: 'error', pivots };

    const x = new Array(n).fill(0);
    basis.forEach((col, i) => { if (col < n) x[col] = T[i][rhs]; });
    for (let j = 0; j < n; j++) {
      if (Math.abs(x[j]) < EPS) x[j] = 0;
      const r = Math.round(x[j]);
      if (Math.abs(x[j] - r) < 1e-9) x[j] = r;
    }
    const z = c.reduce((sum, cj, j) => sum + cj * x[j], 0);
    return { status: 'optimal', x, z, pivots };
  }

  root.Simplex = { solve };
})(typeof window !== 'undefined' ? window : globalThis);

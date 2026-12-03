/*
 * branchAndBound.js
 * The Branch and Bound algorithm, written to run one node at a time.
 *
 * Every node is a subproblem: the original constraints plus the bounds
 * added by the branches on the way down from the root. For each node we
 *   1. solve its LP relaxation with the simplex method (simplex.js)
 *   2. prune it if the LP is infeasible
 *   3. prune it by bound if its LP value cannot beat the incumbent
 *   4. accept it as the new incumbent if the LP answer is all integers
 *   5. otherwise branch on a fractional variable into two children
 *
 * Internally the objective is always maximized. A minimization problem is
 * handled by maximizing  -z  and flipping the sign back for display.
 */
(function (root) {
  'use strict';

  const INT_TOL = 1e-6;
  const BOUND_TOL = 1e-9;
  const MAX_NODES = 2000;

  function isInteger(v) {
    return Math.abs(v - Math.round(v)) < INT_TOL;
  }

  function unitVector(n, j) {
    const a = new Array(n).fill(0);
    a[j] = 1;
    return a;
  }

  class BranchAndBound {
    /**
     * @param {{sense:'max'|'min', c:number[], constraints:{a:number[],op:string,b:number}[], names:string[]}} problem
     * @param {{strategy:'dfs'|'bfs'|'best', branching:'most'|'first', firstBranch:'down'|'up'}} options
     */
    constructor(problem, options) {
      this.problem = problem;
      this.options = Object.assign({ strategy: 'dfs', branching: 'most', firstBranch: 'down' }, options || {});
      this.n = problem.c.length;
      this.sign = problem.sense === 'min' ? -1 : 1;
      this.cInternal = problem.c.map(v => v * this.sign);

      this.nodes = [];      // every node ever created, in creation order
      this.active = [];     // open nodes waiting to be explored
      this.log = [];        // one entry per explored node
      this.incumbent = null;
      this.explored = 0;
      this.current = null;  // node explored in the latest step
      this.done = false;
      this.endReason = null;

      const rootNode = this._createNode(null, new Array(this.n).fill(0), new Array(this.n).fill(Infinity), null);
      this.active.push(rootNode);
    }

    _createNode(parent, lower, upper, branch) {
      const node = {
        id: this.nodes.length + 1,
        parent,
        children: [],
        depth: parent ? parent.depth + 1 : 0,
        lower,
        upper,
        branch,                                   // {variable, dir, value, label} or null for the root
        parentBound: parent ? parent.lp.z : Infinity,
        status: 'pending',
        lp: null,
        integral: false,
        order: null,
        message: '',
        optimal: false,
        branchVar: null
      };
      this.nodes.push(node);
      if (parent) parent.children.push(node);
      return node;
    }

    // Objective value in the user's sense (undo the internal sign flip).
    display(zInternal) {
      return zInternal * this.sign;
    }

    // Constraints of the LP at a node: original rows plus the branching bounds.
    constraintsFor(node) {
      const rows = this.problem.constraints.map(c => ({ a: c.a.slice(), op: c.op, b: c.b }));
      for (let j = 0; j < this.n; j++) {
        if (node.upper[j] !== Infinity) rows.push({ a: unitVector(this.n, j), op: '<=', b: node.upper[j] });
        if (node.lower[j] > 0) rows.push({ a: unitVector(this.n, j), op: '>=', b: node.lower[j] });
      }
      return rows;
    }

    // Branch labels from the root down to this node, e.g. ['x₁ ≤ 4', 'x₂ ≥ 3'].
    pathLabels(node) {
      const labels = [];
      for (let p = node; p && p.branch; p = p.parent) labels.unshift(p.branch.label);
      return labels;
    }

    // The tightest bound on each variable at this node, e.g. ['x₁ ≤ 2', 'x₂ ≥ 5'].
    boundLabels(node) {
      const names = this.problem.names;
      const labels = [];
      for (let j = 0; j < this.n; j++) {
        const lo = node.lower[j];
        const hi = node.upper[j];
        if (lo > 0 && hi !== Infinity) labels.push(lo === hi ? names[j] + ' = ' + lo : lo + ' ≤ ' + names[j] + ' ≤ ' + hi);
        else if (lo > 0) labels.push(names[j] + ' ≥ ' + lo);
        else if (hi !== Infinity) labels.push(names[j] + ' ≤ ' + hi);
      }
      return labels;
    }

    // Index in this.active of the node that will be explored next.
    _pickIndex() {
      const strategy = this.options.strategy;
      if (strategy === 'dfs') return this.active.length - 1;   // stack: last in, first out
      if (strategy === 'bfs') return 0;                        // queue: first in, first out
      let best = 0;                                            // best bound: highest parent LP value
      for (let i = 1; i < this.active.length; i++) {
        const a = this.active[i];
        const b = this.active[best];
        if (a.parentBound > b.parentBound + BOUND_TOL ||
            (Math.abs(a.parentBound - b.parentBound) <= BOUND_TOL && a.id < b.id)) {
          best = i;
        }
      }
      return best;
    }

    peek() {
      if (this.done || this.active.length === 0) return null;
      return this.active[this._pickIndex()];
    }

    _chooseBranchVariable(x) {
      const fractional = [];
      for (let j = 0; j < x.length; j++) if (!isInteger(x[j])) fractional.push(j);
      if (this.options.branching === 'first') return fractional[0];
      // Most fractional: fractional part closest to 0.5.
      let best = fractional[0];
      let bestScore = -1;
      fractional.forEach(j => {
        const f = x[j] - Math.floor(x[j]);
        const score = Math.min(f, 1 - f);
        if (score > bestScore + 1e-12) { best = j; bestScore = score; }
      });
      return best;
    }

    // Explore exactly one node. Returns that node, or null if the search is over.
    step() {
      if (this.done) return null;

      const node = this.active.splice(this._pickIndex(), 1)[0];
      this.explored++;
      node.order = this.explored;
      this.current = node;

      const names = this.problem.names;
      const F = root.Fmt;
      const lp = root.Simplex.solve(this.cInternal, this.constraintsFor(node));
      node.lp = lp;

      if (lp.status === 'infeasible') {
        node.status = 'infeasible';
        node.message = node.branch
          ? 'No point satisfies the original constraints together with ' + this.boundLabels(node).join(' and ') + '. The branch is closed (pruned by infeasibility).'
          : 'The LP relaxation has no feasible point, so the integer problem has no solution either.';
      } else if (lp.status !== 'optimal') {
        node.status = 'unbounded';
        node.message = 'The LP at this node is unbounded, so it gives no finite bound. Add constraints that keep the variables limited.';
        this.endReason = 'unbounded';
        this.active = [];
      } else {
        node.integral = lp.x.every(isInteger);
        const z = this.display(lp.z);
        const inc = this.incumbent;

        if (inc && lp.z <= inc.lp.z + BOUND_TOL) {
          node.status = 'pruned';
          const incZ = F.num(this.display(inc.lp.z));
          node.message = node.integral
            ? 'The LP answer is all integers with z = ' + F.num(z) + ', but that does not beat the incumbent (z = ' + incZ + '). Pruned.'
            : 'The LP bound z = ' + F.num(z) + ' does not beat the incumbent (z = ' + incZ + '). Nothing inside this branch can do better, so it is pruned by bound.';
        } else if (node.integral) {
          if (inc) inc.status = 'integer';
          node.status = 'incumbent';
          this.incumbent = node;
          node.message = inc
            ? 'The LP answer is all integers and z = ' + F.num(z) + ' beats the old incumbent (z = ' + F.num(this.display(inc.lp.z)) + '). This is the new incumbent.'
            : 'The LP answer is all integers. This is the first integer solution found, so it becomes the incumbent (best so far) with z = ' + F.num(z) + '.';
        } else {
          const j = this._chooseBranchVariable(lp.x);
          const v = lp.x[j];
          const down = Math.floor(v);
          const up = Math.ceil(v);
          node.status = 'branched';
          node.branchVar = j;

          const downUpper = node.upper.slice(); downUpper[j] = down;
          const upLower = node.lower.slice(); upLower[j] = up;
          const downSpec = [node.lower.slice(), downUpper, { variable: j, dir: '<=', value: down, label: names[j] + ' ≤ ' + down }];
          const upSpec = [upLower, node.upper.slice(), { variable: j, dir: '>=', value: up, label: names[j] + ' ≥ ' + up }];
          const ordered = this.options.firstBranch === 'up' ? [upSpec, downSpec] : [downSpec, upSpec];

          const first = this._createNode(node, ordered[0][0], ordered[0][1], ordered[0][2]);
          const second = this._createNode(node, ordered[1][0], ordered[1][1], ordered[1][2]);
          if (this.options.strategy === 'dfs') {
            this.active.push(second, first);   // `first` ends on top of the stack
          } else {
            this.active.push(first, second);
          }

          const reason = this.options.branching === 'first' ? 'the first fractional variable' : 'the most fractional variable';
          node.message = names[j] + ' = ' + F.num(v) + ' is not an integer (' + reason + '). '
            + 'Split into ' + names[j] + ' ≤ ' + down + ' (Node ' + (downSpec === ordered[0] ? first.id : second.id) + ') and '
            + names[j] + ' ≥ ' + up + ' (Node ' + (upSpec === ordered[0] ? first.id : second.id) + '). '
            + 'Every integer point is in one of the two, only the fractional strip between them is removed.';
        }
      }

      this.log.push({
        step: this.explored,
        node,
        incumbentZ: this.incumbent ? this.display(this.incumbent.lp.z) : null
      });

      if (this.active.length === 0) this._finish();
      else if (this.explored >= MAX_NODES) { this.endReason = 'limit'; this._finish(); }
      return node;
    }

    run() {
      while (!this.done) this.step();
      return this.incumbent;
    }

    _finish() {
      this.done = true;
      if (!this.endReason) this.endReason = this.incumbent ? 'optimal' : 'infeasible';
      if (this.incumbent && this.endReason === 'optimal') this.incumbent.optimal = true;
    }

    counts() {
      const c = { created: this.nodes.length, explored: this.explored, open: this.active.length,
        branched: 0, pruned: 0, infeasible: 0, integerFound: 0 };
      this.nodes.forEach(n => {
        if (n.status === 'branched') c.branched++;
        else if (n.status === 'pruned') c.pruned++;
        else if (n.status === 'infeasible') c.infeasible++;
        if (n.integral) c.integerFound++;
      });
      return c;
    }

    // Best value any open node could still reach (for showing the gap while running).
    bestOpenBound() {
      if (this.active.length === 0) return null;
      return this.display(Math.max.apply(null, this.active.map(n => n.parentBound)));
    }
  }

  root.BranchAndBound = BranchAndBound;
})(typeof window !== 'undefined' ? window : globalThis);

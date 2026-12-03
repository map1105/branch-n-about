/*
 * plotView.js
 * Draws the 2D feasible region for the selected node: the original LP
 * region, the smaller region left after branching, the integer points,
 * the node's LP optimum and the current incumbent.
 */
(function (root) {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const VW = 460;
  const VH = 380;
  const M = { left: 46, right: 18, top: 32, bottom: 44 };
  const BIG = 1e4;

  function make(tag, attrs, parent, text) {
    const el = document.createElementNS(NS, tag);
    if (attrs) Object.keys(attrs).forEach(k => el.setAttribute(k, attrs[k]));
    if (text !== undefined) el.textContent = text;
    if (parent) parent.appendChild(el);
    return el;
  }

  // Constraint rows as half planes  a·p <= b.
  function halfPlanes(constraints) {
    const out = [];
    constraints.forEach(c => {
      if (c.op === '<=' || c.op === '=') out.push({ a: c.a, b: c.b });
      if (c.op === '>=' || c.op === '=') out.push({ a: [-c.a[0], -c.a[1]], b: -c.b });
    });
    return out;
  }

  // Sutherland-Hodgman: clip a convex polygon by one half plane.
  function clip(poly, hp) {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const P = poly[i];
      const Q = poly[(i + 1) % poly.length];
      const fp = hp.a[0] * P[0] + hp.a[1] * P[1] - hp.b;
      const fq = hp.a[0] * Q[0] + hp.a[1] * Q[1] - hp.b;
      const pIn = fp <= 1e-9;
      const qIn = fq <= 1e-9;
      if (pIn) out.push(P);
      if (pIn !== qIn) {
        const t = fp / (fp - fq);
        out.push([P[0] + t * (Q[0] - P[0]), P[1] + t * (Q[1] - P[1])]);
      }
    }
    return out;
  }

  function clipAll(poly, planes) {
    return planes.reduce((acc, hp) => (acc.length ? clip(acc, hp) : acc), poly);
  }

  function satisfies(planes, x, y) {
    return planes.every(hp => hp.a[0] * x + hp.a[1] * y <= hp.b + 1e-9);
  }

  function niceStep(range) {
    const raw = range / 8;
    const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000];
    return steps.find(s => s >= raw) || 1000;
  }

  // Segment of the line a·p = b inside the box [0,xMax] x [0,yMax].
  function lineInBox(a, b, xMax, yMax) {
    const pts = [];
    const add = (x, y) => {
      if (x >= -1e-9 && x <= xMax + 1e-9 && y >= -1e-9 && y <= yMax + 1e-9 &&
          !pts.some(p => Math.abs(p[0] - x) < 1e-7 && Math.abs(p[1] - y) < 1e-7)) pts.push([x, y]);
    };
    if (Math.abs(a[1]) > 1e-12) { add(0, b / a[1]); add(xMax, (b - a[0] * xMax) / a[1]); }
    if (Math.abs(a[0]) > 1e-12) { add(b / a[0], 0); add((b - a[1] * yMax) / a[0], yMax); }
    if (pts.length < 2) return null;
    let best = [pts[0], pts[1]];
    let bestD = -1;
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
      const d = Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]);
      if (d > bestD) { bestD = d; best = [pts[i], pts[j]]; }
    }
    return best;
  }

  function boundPlanes(node) {
    const out = [];
    node.upper.forEach((u, j) => { if (u !== Infinity) out.push({ a: j === 0 ? [1, 0] : [0, 1], b: u }); });
    node.lower.forEach((l, j) => { if (l > 0) out.push({ a: j === 0 ? [-1, 0] : [0, -1], b: -l }); });
    return out;
  }

  class PlotView {
    constructor(container, caption) {
      this.container = container;
      this.caption = caption;
      this.range = null;
    }

    // Work out the axis range once per problem.
    setProblem(problem) {
      const planes = halfPlanes(problem.constraints);
      const region = clipAll([[0, 0], [BIG, 0], [BIG, BIG], [0, BIG]], planes);
      let maxX = 10;
      let maxY = 10;
      if (region.length) {
        maxX = Math.max.apply(null, region.map(p => p[0]));
        maxY = Math.max.apply(null, region.map(p => p[1]));
        const finiteX = maxX < BIG * 0.99;
        const finiteY = maxY < BIG * 0.99;
        if (!finiteX) maxX = finiteY ? Math.max(10, maxY * 2) : 20;
        if (!finiteY) maxY = finiteX ? Math.max(10, maxX * 2) : 20;
      }
      this.range = {
        xMax: Math.max(2, Math.ceil(maxX * 1.12 + 0.4)),
        yMax: Math.max(2, Math.ceil(maxY * 1.12 + 0.4))
      };
    }

    render(engine, node) {
      const problem = engine.problem;
      const F = root.Fmt;
      const names = problem.names;
      if (!this.range) this.setProblem(problem);
      const { xMax, yMax } = this.range;
      const pw = VW - M.left - M.right;
      const ph = VH - M.top - M.bottom;
      const sx = x => M.left + (x / xMax) * pw;
      const sy = y => M.top + ph - (y / yMax) * ph;
      const toPoints = poly => poly.map(p => sx(p[0]).toFixed(2) + ',' + sy(p[1]).toFixed(2)).join(' ');

      const base = halfPlanes(problem.constraints).concat([{ a: [-1, 0], b: 0 }, { a: [0, -1], b: 0 }]);
      const nodePlanes = base.concat(boundPlanes(node));
      const box = [[0, 0], [xMax, 0], [xMax, yMax], [0, yMax]];
      const original = clipAll(box, base);
      const sub = clipAll(box, nodePlanes);

      const svg = make('svg', {
        viewBox: '0 0 ' + VW + ' ' + VH,
        class: 'plot-svg',
        role: 'img',
        'aria-label': 'Feasible region for node ' + node.id
      });
      make('defs', null, svg).innerHTML =
        '<clipPath id="plot-clip"><rect x="' + M.left + '" y="' + M.top + '" width="' + pw + '" height="' + ph + '"/></clipPath>';

      // Grid and axes
      const grid = make('g', { class: 'plot-grid' }, svg);
      const stepX = niceStep(xMax);
      const stepY = niceStep(yMax);
      for (let x = 0; x <= xMax; x += stepX) {
        make('line', { x1: sx(x), x2: sx(x), y1: sy(0), y2: sy(yMax) }, grid);
        make('text', { class: 'tick', x: sx(x), y: sy(0) + 18, 'text-anchor': 'middle' }, svg, String(x));
      }
      for (let y = 0; y <= yMax; y += stepY) {
        make('line', { x1: sx(0), x2: sx(xMax), y1: sy(y), y2: sy(y) }, grid);
        make('text', { class: 'tick', x: sx(0) - 10, y: sy(y) + 4, 'text-anchor': 'end' }, svg, String(y));
      }
      make('line', { class: 'axis', x1: sx(0), x2: sx(xMax), y1: sy(0), y2: sy(0) }, svg);
      make('line', { class: 'axis', x1: sx(0), x2: sx(0), y1: sy(0), y2: sy(yMax) }, svg);
      make('text', { class: 'axis-title', x: sx(xMax), y: sy(0) + 36, 'text-anchor': 'end' }, svg, names[0]);
      make('text', { class: 'axis-title', x: sx(0), y: M.top - 14, 'text-anchor': 'middle' }, svg, names[1]);

      const clipped = make('g', { 'clip-path': 'url(#plot-clip)' }, svg);

      // Regions
      if (original.length >= 3) make('polygon', { class: 'region-original', points: toPoints(original) }, clipped);
      if (sub.length >= 3) make('polygon', { class: 'region-node', points: toPoints(sub) }, clipped);
      else if (sub.length === 2) make('polyline', { class: 'region-node-line', points: toPoints(sub) }, clipped);

      // Constraint lines with numbers
      problem.constraints.forEach((c, i) => {
        const seg = lineInBox(c.a, c.b, xMax, yMax);
        if (!seg) return;
        make('line', { class: 'cline', x1: sx(seg[0][0]), y1: sy(seg[0][1]), x2: sx(seg[1][0]), y2: sy(seg[1][1]) }, clipped);
        // Number tag near the lower end of the line, away from the busy optimum area.
        const top = seg[0][1] >= seg[1][1] ? seg[0] : seg[1];
        const low = top === seg[0] ? seg[1] : seg[0];
        const lx = sx(top[0] + (low[0] - top[0]) * 0.88);
        const ly = sy(top[1] + (low[1] - top[1]) * 0.88);
        const tag = make('g', { class: 'cline-tag', transform: 'translate(' + (lx + 13) + ',' + (ly - 6) + ')' }, clipped);
        make('circle', { r: 9 }, tag);
        make('text', { y: 4, 'text-anchor': 'middle' }, tag, String(i + 1));
      });

      // Branching bounds of this node as dashed lines
      boundPlanes(node).forEach(hp => {
        const isX = hp.a[0] !== 0;
        const v = Math.abs(hp.b);
        const opText = hp.b >= 0 && (hp.a[0] > 0 || hp.a[1] > 0) ? ' ≤ ' : ' ≥ ';
        const label = (isX ? names[0] : names[1]) + opText + v;
        if (isX) {
          make('line', { class: 'bline', x1: sx(v), x2: sx(v), y1: sy(0), y2: sy(yMax) }, clipped);
          make('text', { class: 'bline-label', x: sx(v) + 5, y: M.top + 14 }, clipped, label);
        } else {
          make('line', { class: 'bline', x1: sx(0), x2: sx(xMax), y1: sy(v), y2: sy(v) }, clipped);
          make('text', { class: 'bline-label', x: sx(xMax) - 5, y: sy(v) - 6, 'text-anchor': 'end' }, clipped, label);
        }
      });

      // Objective line through the node's LP optimum
      if (node.lp && node.lp.status === 'optimal') {
        const zVal = problem.c[0] * node.lp.x[0] + problem.c[1] * node.lp.x[1];
        const seg = lineInBox(problem.c, zVal, xMax, yMax);
        if (seg) make('line', { class: 'objline', x1: sx(seg[0][0]), y1: sy(seg[0][1]), x2: sx(seg[1][0]), y2: sy(seg[1][1]) }, clipped);
      }

      // Integer points
      if ((xMax + 1) * (yMax + 1) <= 4000) {
        const pts = make('g', { class: 'lattice' }, svg);
        for (let i = 0; i <= xMax; i++) {
          for (let j = 0; j <= yMax; j++) {
            let cls = 'pt-out';
            if (satisfies(nodePlanes, i, j)) cls = 'pt-node';
            else if (satisfies(base, i, j)) cls = 'pt-feasible';
            make('circle', { class: cls, cx: sx(i), cy: sy(j), r: cls === 'pt-out' ? 1.6 : 3 }, pts);
          }
        }
      }

      // Incumbent
      const inc = engine.incumbent;
      if (inc) {
        const ix = sx(inc.lp.x[0]);
        const iy = sy(inc.lp.x[1]);
        make('circle', { class: 'mark-incumbent', cx: ix, cy: iy, r: 8 }, svg);
      }

      // LP optimum of the node
      if (node.lp && node.lp.status === 'optimal') {
        const x = sx(node.lp.x[0]);
        const y = sy(node.lp.x[1]);
        const key = node.optimal ? 'optimal' : node.status;
        make('path', { class: 'mark-lp mark-lp--' + key, d: 'M' + x + ',' + (y - 8) + ' L' + (x + 8) + ',' + y + ' L' + x + ',' + (y + 8) + ' L' + (x - 8) + ',' + y + ' Z' }, svg);
        const text = F.vec(node.lp.x);
        const right = x < M.left + pw * 0.7;
        make('text', {
          class: 'mark-label',
          x: right ? x + 13 : x - 13,
          y: y - 10,
          'text-anchor': right ? 'start' : 'end'
        }, svg, text);
      }

      this.container.replaceChildren(svg);

      // Caption
      const bounds = engine.boundLabels(node);
      let caption = 'Node ' + node.id + ': ' + (bounds.length
        ? 'original region plus ' + bounds.join(' and ') + '.'
        : 'the full LP relaxation region.');
      if (sub.length === 0 || (node.lp && node.lp.status === 'infeasible')) caption += ' Nothing is left, so this subproblem is infeasible.';
      else if (node.status === 'pending') caption += ' Not solved yet.';
      else if (node.lp && node.lp.status === 'optimal') caption += ' The LP optimum ' + F.vec(node.lp.x) + ' sits where the objective line last touches the region.';
      this.caption.textContent = caption;
    }
  }

  root.PlotView = PlotView;
})(window);

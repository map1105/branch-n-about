/*
 * treeView.js
 * Draws the Branch and Bound search tree as SVG. The layout is computed
 * from the nodes the algorithm has created so far, so the tree grows as
 * the algorithm runs (nothing is hardcoded).
 */
(function (root) {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const W = 164;     // node width
  const H = 82;      // node height
  const GAP_X = 26;  // horizontal space between leaves
  const GAP_Y = 62;  // vertical space between levels (room for edge labels)
  const PAD = 30;

  const STATE_TEXT = {
    pending: 'Waiting',
    branched: 'Branched',
    incumbent: 'Incumbent',
    integer: 'Beaten later',
    optimal: 'Optimal',
    pruned: 'Pruned',
    infeasible: 'Infeasible',
    unbounded: 'Unbounded'
  };

  function make(tag, attrs, parent, text) {
    const el = document.createElementNS(NS, tag);
    if (attrs) Object.keys(attrs).forEach(k => el.setAttribute(k, attrs[k]));
    if (text !== undefined) el.textContent = text;
    if (parent) parent.appendChild(el);
    return el;
  }

  function statusKey(node) {
    return node.optimal ? 'optimal' : node.status;
  }

  // Always draw the "≤" child on the left and the "≥" child on the right.
  function orderedChildren(node) {
    return node.children.slice().sort((a, b) => (a.branch.dir === '<=' ? 0 : 1) - (b.branch.dir === '<=' ? 0 : 1));
  }

  /*
   * Compact tree layout (a simplified Reingold-Tilford algorithm).
   * Each subtree is laid out on its own, then sibling subtrees are pushed
   * together as close as their outlines (contours) allow at every depth.
   * Positions are in "slots"; one slot is one node width plus a gap.
   */
  function layout(rootNode) {
    function lay(node) {
      const kids = orderedChildren(node);
      if (kids.length === 0) {
        return { pos: new Map([[node.id, 0]]), left: [0], right: [0] };
      }
      const subs = kids.map(lay);
      const offsets = [0];
      const left = subs[0].left.slice();
      const right = subs[0].right.slice();
      for (let i = 1; i < subs.length; i++) {
        const s = subs[i];
        let offset = 1;
        const shared = Math.min(right.length, s.left.length);
        for (let d = 0; d < shared; d++) offset = Math.max(offset, right[d] - s.left[d] + 1);
        offsets.push(offset);
        for (let d = 0; d < s.left.length; d++) {
          if (d < right.length) right[d] = s.right[d] + offset;
          else { left.push(s.left[d] + offset); right.push(s.right[d] + offset); }
        }
      }
      const mid = offsets[offsets.length - 1] / 2;   // parent sits centered over its children
      const pos = new Map([[node.id, 0]]);
      subs.forEach((s, i) => s.pos.forEach((x, id) => pos.set(id, x + offsets[i] - mid)));
      return { pos, left: [0].concat(left.map(v => v - mid)), right: [0].concat(right.map(v => v - mid)) };
    }

    const result = lay(rootNode);
    const min = Math.min.apply(null, result.left);
    const max = Math.max.apply(null, result.right);
    const pos = new Map();
    result.pos.forEach((x, id) => pos.set(id, x - min));
    return { pos, width: max - min + 1, maxDepth: result.left.length - 1 };
  }

  class TreeView {
    constructor(container, onSelect) {
      this.container = container;
      this.onSelect = onSelect;
      this.scale = 1;
      this.fit = true;
      this.size = { w: 0, h: 0 };
      this.positions = new Map();
      this.svg = null;

      container.addEventListener('click', e => {
        const g = e.target.closest('.tn');
        if (g) this.onSelect(Number(g.dataset.id));
      });
      container.addEventListener('keydown', e => {
        const g = e.target.closest('.tn');
        if (g && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          this.onSelect(Number(g.dataset.id));
        }
      });
      window.addEventListener('resize', () => { if (this.fit) this._applyScale(); });
    }

    zoomBy(factor) {
      this.fit = false;
      this.scale = Math.min(1.8, Math.max(0.3, this.scale * factor));
      this._applyScale();
    }

    fitToView() {
      this.fit = true;
      this._applyScale();
    }

    _applyScale() {
      if (!this.svg) return;
      if (this.fit) {
        // Shrink to fit, but never so small that the text stops being readable.
        const availableW = this.container.clientWidth - 4;
        const maxH = parseFloat(getComputedStyle(this.container).maxHeight) || Infinity;
        this.scale = Math.max(0.62, Math.min(1, availableW / this.size.w, (maxH - 4) / this.size.h));
      }
      this.svg.setAttribute('width', Math.round(this.size.w * this.scale));
      this.svg.setAttribute('height', Math.round(this.size.h * this.scale));
    }

    render(engine, selectedId, animate) {
      const rootNode = engine.nodes[0];
      const F = root.Fmt;
      const laid = layout(rootNode);
      const pos = laid.pos;
      const maxDepth = laid.maxDepth;
      const slots = laid.width;

      const w = Math.max(slots * (W + GAP_X) - GAP_X, W) + PAD * 2;
      const h = (maxDepth + 1) * (H + GAP_Y) - GAP_Y + PAD * 2;
      this.size = { w, h };
      const X = id => PAD + pos.get(id) * (W + GAP_X);
      const Y = depth => PAD + depth * (H + GAP_Y);
      this.positions = new Map(engine.nodes.map(n => [n.id, { x: X(n.id), y: Y(n.depth) }]));

      const svg = make('svg', {
        viewBox: '0 0 ' + w + ' ' + h,
        class: 'tree-svg',
        role: 'group',
        'aria-label': 'Search tree with ' + engine.nodes.length + ' nodes'
      });
      const edgeLayer = make('g', { class: 'edges' }, svg);
      const labelLayer = make('g', { class: 'edge-labels' }, svg);
      const nodeLayer = make('g', { class: 'nodes' }, svg);
      const next = engine.peek();

      engine.nodes.forEach(node => {
        const x = X(node.id);
        const y = Y(node.depth);

        if (node.parent) {
          const px = X(node.parent.id) + W / 2;
          const py = Y(node.parent.depth) + H;
          const cx = x + W / 2;
          const midY = (py + y) / 2;
          make('path', {
            d: 'M' + px + ',' + py + ' C' + px + ',' + midY + ' ' + cx + ',' + midY + ' ' + cx + ',' + y,
            class: 'edge' + (node.status === 'pending' ? ' edge-pending' : '')
          }, edgeLayer);
          const label = make('g', { class: 'edge-label', transform: 'translate(' + (px + cx) / 2 + ',' + midY + ')' }, labelLayer);
          const text = node.branch.label;
          const tw = text.length * 7 + 16;
          make('rect', { x: -tw / 2, y: -12, width: tw, height: 24, rx: 12 }, label);
          make('text', { x: 0, y: 5, 'text-anchor': 'middle' }, label, text);
        }

        const key = statusKey(node);
        const classes = ['tn', 'tn--' + key];
        if (node.id === selectedId) classes.push('is-selected');
        if (next && node.id === next.id) classes.push('is-next');
        if (engine.current && node.id === engine.current.id) {
          classes.push('is-current');
          if (animate) classes.push('just-solved');
        }

        let zText = '';
        let xText = '';
        if (node.status === 'pending') {
          zText = 'Not solved yet';
          xText = node.parent ? 'Parent bound ' + F.num(engine.display(node.parentBound)) : 'LP relaxation';
        } else if (node.lp.status === 'optimal') {
          zText = 'z = ' + F.num(engine.display(node.lp.z));
          xText = 'x = ' + F.vec(node.lp.x);
        } else if (node.lp.status === 'infeasible') {
          zText = 'No feasible point';
          xText = 'LP is infeasible';
        } else {
          zText = 'LP is unbounded';
        }

        const g = make('g', {
          class: classes.join(' '),
          transform: 'translate(' + x + ',' + y + ')',
          tabindex: '0',
          role: 'button',
          'data-id': node.id,
          'aria-label': 'Node ' + node.id + ', ' + STATE_TEXT[key] + ', ' + zText
        }, nodeLayer);


        const body = make('g', { class: 'tn-body' }, g);
        make('rect', { class: 'tn-ring', x: -5, y: -5, width: W + 10, height: H + 10, rx: 14 }, body);
        make('rect', { class: 'tn-box', width: W, height: H, rx: 10 }, body);
        make('text', { class: 'tn-title', x: 12, y: 22 }, body, 'Node ' + node.id);
        make('text', { class: 'tn-state', x: W - 12, y: 22 }, body, STATE_TEXT[key]);
        make('text', { class: 'tn-z', x: 12, y: 47 }, body, zText);
        make('text', { class: 'tn-x', x: 12, y: 68 }, body, xText);
        if (next && node.id === next.id) {
          const tag = make('g', { class: 'tn-next-tag', transform: 'translate(' + (W - 30) + ',0)' }, g);
          make('rect', { x: -22, y: -10, width: 44, height: 20, rx: 10 }, tag);
          make('text', { x: 0, y: 4, 'text-anchor': 'middle' }, tag, 'Next');
        }
      });

      this.container.replaceChildren(svg);
      this.svg = svg;
      this._applyScale();
      this.reveal(selectedId);
    }

    // Update only the selection outline (no re-layout, no animation).
    highlight(selectedId) {
      if (!this.svg) return;
      this.svg.querySelectorAll('.tn.is-selected').forEach(el => el.classList.remove('is-selected'));
      const el = this.svg.querySelector('.tn[data-id="' + selectedId + '"]');
      if (el) el.classList.add('is-selected');
      this.reveal(selectedId);
    }

    // Scroll the tree so a node is visible.
    reveal(id) {
      const p = this.positions.get(id);
      if (!p) return;
      const c = this.container;
      const cx = (p.x + W / 2) * this.scale;
      const cy = (p.y + H / 2) * this.scale;
      if (cx < c.scrollLeft + 40 || cx > c.scrollLeft + c.clientWidth - 40) c.scrollLeft = cx - c.clientWidth / 2;
      if (cy < c.scrollTop + 40 || cy > c.scrollTop + c.clientHeight - 40) c.scrollTop = cy - c.clientHeight / 2;
    }
  }

  TreeView.STATE_TEXT = STATE_TEXT;
  root.TreeView = TreeView;
})(window);

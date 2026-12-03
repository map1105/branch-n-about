/*
 * app.js
 * Connects the Branch and Bound engine to the page: controls, panels,
 * the problem editor, the step log and the final result.
 */
(function () {
  'use strict';

  const F = window.Fmt;
  const $ = sel => document.querySelector(sel);
  const NAMES = ['x₁', 'x₂'];
  const OP_SYMBOL = { '<=': '≤', '>=': '≥', '=': '=' };
  const SPEEDS = [1500, 1050, 700, 420, 220];
  const MAX_CONSTRAINTS = 8;

  const assignmentProblem = () => ({
    sense: 'max',
    c: [8, 11],
    constraints: [
      { a: [5, 7], op: '<=', b: 40 },
      { a: [4, 2], op: '<=', b: 24 }
    ],
    names: NAMES.slice()
  });

  const state = {
    problem: assignmentProblem(),
    engine: null,
    selectedId: 1,
    timer: null
  };

  const tree = new TreeView($('#tree'), id => select(id));
  const plot = new PlotView($('#plot'), $('#plot-caption'));

  /* ---------- Text helpers ---------- */

  function escapeHTML(s) {
    return String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  function varHTML(j) {
    return '<var>x</var><sub>' + (j + 1) + '</sub>';
  }

  function exprHTML(a) {
    let out = '';
    a.forEach((coef, j) => {
      if (coef === 0) return;
      const abs = Math.abs(coef);
      const term = (abs === 1 ? '' : F.num(abs)) + varHTML(j);
      if (out === '') out = (coef < 0 ? '−' : '') + term;
      else out += (coef < 0 ? ' − ' : ' + ') + term;
    });
    return out || '0';
  }

  function exprText(a) {
    let out = '';
    a.forEach((coef, j) => {
      if (coef === 0) return;
      const abs = Math.abs(coef);
      const term = (abs === 1 ? '' : F.num(abs)) + NAMES[j];
      if (out === '') out = (coef < 0 ? '−' : '') + term;
      else out += (coef < 0 ? ' − ' : ' + ') + term;
    });
    return out || '0';
  }

  function valueWithFraction(v) {
    const fr = F.fraction(v);
    return '<span class="val">' + F.num(v) + '</span>' + (fr ? '<span class="frac">= ' + fr.text + '</span>' : '');
  }

  function isFeasiblePoint(problem, x) {
    if (x.some(v => v < -1e-9)) return false;
    return problem.constraints.every(c => {
      const lhs = c.a[0] * x[0] + c.a[1] * x[1];
      if (c.op === '<=') return lhs <= c.b + 1e-9;
      if (c.op === '>=') return lhs >= c.b - 1e-9;
      return Math.abs(lhs - c.b) <= 1e-9;
    });
  }

  function objective(problem, x) {
    return problem.c[0] * x[0] + problem.c[1] * x[1];
  }

  /* ---------- Problem formulation ---------- */

  function renderFormulation() {
    const p = state.problem;
    let rows = '<tr><th scope="row">' + (p.sense === 'max' ? 'Maximize' : 'Minimize') + '</th>'
      + '<td class="lhs"><var>z</var></td><td class="op">=</td><td class="rhs">' + exprHTML(p.c) + '</td></tr>';
    p.constraints.forEach((c, i) => {
      rows += '<tr' + (i === 0 ? ' class="first-con"' : '') + '><th scope="row">' + (i === 0 ? 'Subject to' : '') + '</th>'
        + '<td class="lhs">' + exprHTML(c.a) + '</td><td class="op">' + OP_SYMBOL[c.op] + '</td><td class="rhs">' + F.num(c.b)
        + ' <span class="con-num">(' + (i + 1) + ')</span></td></tr>';
    });
    rows += '<tr><th scope="row"></th><td class="lhs">' + varHTML(0) + ', ' + varHTML(1) + '</td><td class="op">≥</td><td class="rhs">0</td></tr>';
    rows += '<tr><th scope="row"></th><td class="lhs" colspan="3">' + varHTML(0) + ', ' + varHTML(1) + ' ∈ ℤ <span class="muted-inline">(integers)</span></td></tr>';
    $('#formulation').innerHTML = '<table class="math">' + rows + '</table>';
  }

  /* ---------- LP relaxation ---------- */

  function renderRelaxation() {
    const p = state.problem;
    const sign = p.sense === 'min' ? -1 : 1;
    const lp = Simplex.solve(p.c.map(v => v * sign), p.constraints);
    const box = $('#relaxation');

    if (lp.status === 'infeasible') {
      box.innerHTML = '<p class="note">The LP relaxation has no feasible point. If the continuous version has no solution, the integer version has none either.</p>';
      return;
    }
    if (lp.status !== 'optimal') {
      box.innerHTML = '<p class="note">The LP relaxation is unbounded, so it can’t give a bound to work with. Add a constraint that limits the variables.</p>';
      return;
    }

    const z = lp.z * sign;
    const rounded = lp.x.map(v => Math.round(v));
    const allInteger = lp.x.every(v => Number.isInteger(F.clean(v)));
    let roundingNote;
    if (allInteger) {
      roundingNote = 'The relaxation already lands on integers, so it is also the integer optimum.';
    } else if (isFeasiblePoint(p, rounded)) {
      roundingNote = 'Rounding to ' + F.vec(rounded) + ' gives a feasible point with <var>z</var> = ' + F.num(objective(p, rounded))
        + '. Is that the best integer answer? Branch and Bound checks it for sure.';
    } else {
      roundingNote = 'Rounding to ' + F.vec(rounded) + ' breaks a constraint, so simple rounding doesn’t work here.';
    }

    box.innerHTML =
      '<dl class="relax">'
      + '<div><dt>' + varHTML(0) + '</dt><dd>' + valueWithFraction(lp.x[0]) + '</dd></div>'
      + '<div><dt>' + varHTML(1) + '</dt><dd>' + valueWithFraction(lp.x[1]) + '</dd></div>'
      + '<div class="relax-z"><dt><var>z</var></dt><dd>' + valueWithFraction(z) + '</dd></div>'
      + '</dl>'
      + '<p class="note">Solved with the simplex method in ' + lp.pivots + ' pivot' + (lp.pivots === 1 ? '' : 's') + ', ignoring the integer rule. '
      + (p.sense === 'max'
        ? 'Since we maximize, no integer solution can score higher than ' + F.num(z) + '.'
        : 'Since we minimize, no integer solution can score lower than ' + F.num(z) + '.')
      + '</p>'
      + '<p class="note">' + roundingNote + '</p>';
  }

  /* ---------- Final result ---------- */

  function renderResults() {
    const e = state.engine;
    const box = $('#results');
    const counts = e.counts();
    const inc = e.incumbent;

    if (!e.done) {
      const openBound = e.bestOpenBound();
      box.innerHTML =
        '<p class="note">' + (e.explored === 0
          ? 'Nothing explored yet. Press Step to go node by node, or Run to end to jump to the answer.'
          : 'Still searching. Here is where things stand.') + '</p>'
        + '<dl class="stats">'
        + '<div><dt>Nodes explored</dt><dd>' + counts.explored + '</dd></div>'
        + '<div><dt>Open nodes</dt><dd>' + counts.open + '</dd></div>'
        + '<div><dt>Best integer so far</dt><dd>' + (inc ? '<var>z</var> = ' + F.num(e.display(inc.lp.z)) : 'None yet') + '</dd></div>'
        + '<div><dt>Best open bound</dt><dd>' + (openBound === null || !Number.isFinite(openBound) ? 'Not known yet' : F.num(openBound)) + '</dd></div>'
        + '</dl>';
      return;
    }

    if (e.endReason === 'infeasible' || e.endReason === 'unbounded' || !inc) {
      box.innerHTML = '<p class="note">' + (e.endReason === 'unbounded'
        ? 'The search stopped because the LP is unbounded.'
        : 'The search is finished and no integer point satisfies all the constraints. The problem is infeasible.') + '</p>'
        + '<dl class="stats"><div><dt>Nodes explored</dt><dd>' + counts.explored + '</dd></div></dl>';
      return;
    }

    const z = e.display(inc.lp.z);
    const rootLP = e.nodes[0].lp;
    const lpZ = e.display(rootLP.z);
    const gap = Math.abs(lpZ - z);
    box.innerHTML =
      '<div class="answer">'
      + '<p class="answer-x">' + varHTML(0) + ' = ' + F.num(inc.lp.x[0]) + ', &nbsp;' + varHTML(1) + ' = ' + F.num(inc.lp.x[1]) + '</p>'
      + '<p class="answer-z"><var>z</var> = ' + F.num(z) + '</p>'
      + '</div>'
      + '<dl class="stats">'
      + '<div><dt>Nodes explored</dt><dd>' + counts.explored + '</dd></div>'
      + '<div><dt>Found at</dt><dd><button class="link" type="button" data-goto="' + inc.id + '">Node ' + inc.id + '</button></dd></div>'
      + '<div><dt>Pruned by bound</dt><dd>' + counts.pruned + '</dd></div>'
      + '<div><dt>Infeasible nodes</dt><dd>' + counts.infeasible + '</dd></div>'
      + '</dl>'
      + (e.endReason === 'limit' ? '<p class="note">The node limit was reached, so this is the best answer found, not a proven optimum.</p>' : '')
      + '<p class="note">' + (gap > 1e-9
        ? 'The LP relaxation promised ' + F.num(lpZ) + ', the best integer answer is ' + F.num(z) + '. That difference of ' + F.num(gap) + ' is the integrality gap.'
        : 'The integer optimum matches the LP relaxation value, so there is no integrality gap.') + '</p>';
  }

  /* ---------- Node inspector ---------- */

  function renderInspector() {
    const e = state.engine;
    const node = e.nodes[state.selectedId - 1];
    if (!node) return;
    const key = node.optimal ? 'optimal' : node.status;
    const bounds = e.boundLabels(node);
    let lpRows = '';
    if (node.lp && node.lp.status === 'optimal') {
      lpRows = '<dt>LP solution</dt><dd>' + varHTML(0) + ' = ' + valueWithFraction(node.lp.x[0]) + '<br>' + varHTML(1) + ' = ' + valueWithFraction(node.lp.x[1]) + '</dd>'
        + '<dt>Objective</dt><dd><var>z</var> = ' + valueWithFraction(e.display(node.lp.z)) + '</dd>'
        + '<dt>Simplex pivots</dt><dd>' + node.lp.pivots + '</dd>';
    } else if (node.lp) {
      lpRows = '<dt>LP solution</dt><dd>' + (node.lp.status === 'infeasible' ? 'None, the LP is infeasible' : 'Unbounded') + '</dd>';
    } else if (node.parent) {
      lpRows = '<dt>Inherited bound</dt><dd><var>z</var> ' + (e.sign > 0 ? '≤ ' : '≥ ') + F.num(e.display(node.parentBound)) + ' (from its parent)</dd>';
    }

    let message = node.message;
    if (node.status === 'pending') {
      message = node.parent
        ? 'This node is waiting in the list of open nodes. Its LP hasn’t been solved yet, but it can’t do better than its parent’s LP value.'
        : 'This is the starting point: the original problem without the integer rule. Press Step to solve its LP.';
    }

    const kids = node.children.slice().sort((a, b) => (a.branch.dir === '<=' ? 0 : 1) - (b.branch.dir === '<=' ? 0 : 1));

    $('#inspector').innerHTML =
      '<div class="insp-head"><h3>Node ' + node.id + '</h3><span class="chip chip--' + key + '">' + TreeView.STATE_TEXT[key] + '</span></div>'
      + '<p class="insp-msg">' + escapeHTML(message) + '</p>'
      + '<dl class="insp">'
      + '<dt>Bounds added</dt><dd>' + (bounds.length ? escapeHTML(bounds.join(', ')) : 'None. This is the LP relaxation.') + '</dd>'
      + lpRows
      + '<dt>Explored</dt><dd>' + (node.order ? F.ordinal(node.order) + ' node explored' : 'Not yet') + '</dd>'
      + '<dt>Parent</dt><dd>' + (node.parent ? '<button class="link" type="button" data-goto="' + node.parent.id + '">Node ' + node.parent.id + '</button>' : 'None (root)') + '</dd>'
      + '<dt>Children</dt><dd>' + (kids.length
        ? kids.map(k => '<button class="link" type="button" data-goto="' + k.id + '">Node ' + k.id + '</button> <span class="muted-inline">(' + escapeHTML(k.branch.label) + ')</span>').join('<br>')
        : 'None') + '</dd>'
      + '</dl>';
  }

  /* ---------- Step log ---------- */

  const DECISION = {
    branched: node => 'Branch on ' + NAMES[node.branchVar],
    incumbent: () => 'New incumbent',
    integer: () => 'New incumbent',
    pruned: node => node.integral ? 'Integer, not better' : 'Pruned by bound',
    infeasible: () => 'Infeasible',
    unbounded: () => 'Unbounded'
  };

  function renderLog() {
    const e = state.engine;
    const body = $('#log-body');
    if (e.log.length === 0) {
      body.innerHTML = '<tr class="log-empty"><td colspan="7">No steps yet. Press Step to solve the first node.</td></tr>';
      return;
    }
    body.innerHTML = e.log.map(entry => {
      const n = entry.node;
      const key = n.optimal ? 'optimal' : n.status;
      const bounds = e.boundLabels(n);
      const lpOk = n.lp && n.lp.status === 'optimal';
      return '<tr data-goto="' + n.id + '" tabindex="0"' + (n.id === state.selectedId ? ' class="is-selected"' : '') + '>'
        + '<td>' + entry.step + '</td>'
        + '<td>Node ' + n.id + '</td>'
        + '<td>' + (bounds.length ? escapeHTML(bounds.join(', ')) : 'Root') + '</td>'
        + '<td>' + (lpOk ? F.vec(n.lp.x) : '–') + '</td>'
        + '<td>' + (lpOk ? F.num(e.display(n.lp.z)) : '–') + '</td>'
        + '<td><span class="chip chip--' + key + '" title="' + escapeHTML(n.message) + '">' + DECISION[n.status](n) + '</span></td>'
        + '<td>' + (entry.incumbentZ === null ? '–' : F.num(entry.incumbentZ)) + '</td>'
        + '</tr>';
    }).join('');
  }

  function markLogSelection() {
    document.querySelectorAll('#log-body tr').forEach(tr => {
      tr.classList.toggle('is-selected', Number(tr.dataset.goto) === state.selectedId);
    });
  }

  /* ---------- Status and buttons ---------- */

  function renderStatus() {
    const e = state.engine;
    const next = e.peek();
    let text;
    if (e.done) {
      text = 'Finished. ' + e.explored + ' node' + (e.explored === 1 ? '' : 's') + ' explored.';
    } else if (e.explored === 0) {
      text = 'Ready. Next up is Node 1, the LP relaxation.';
    } else {
      const label = next.branch ? ' (' + next.branch.label + ')' : '';
      text = e.explored + ' node' + (e.explored === 1 ? '' : 's') + ' explored, ' + e.active.length + ' open. Next up is Node ' + next.id + label + '.';
    }
    $('#status').textContent = text;
  }

  function updateButtons() {
    const e = state.engine;
    const playing = state.timer !== null;
    $('#btn-back').disabled = e.explored === 0;
    $('#btn-step').disabled = e.done;
    $('#btn-run').disabled = e.done;
    $('#btn-play').disabled = e.done && !playing;
    $('#btn-play').textContent = playing ? 'Pause' : 'Play';
    $('#btn-play').setAttribute('aria-pressed', String(playing));
  }

  function renderPlot() {
    const node = state.engine.nodes[state.selectedId - 1];
    if (node) plot.render(state.engine, node);
  }

  function renderAll(animate) {
    tree.render(state.engine, state.selectedId, animate);
    renderInspector();
    renderPlot();
    renderLog();
    renderResults();
    renderStatus();
    updateButtons();
  }

  /* ---------- Actions ---------- */

  function options() {
    return {
      strategy: $('#opt-strategy').value,
      branching: $('#opt-branching').value,
      firstBranch: $('#opt-first').value
    };
  }

  function freshEngine() {
    return new BranchAndBound(state.problem, options());
  }

  function select(id) {
    if (!state.engine.nodes[id - 1]) return;
    state.selectedId = id;
    tree.highlight(id);
    renderInspector();
    renderPlot();
    markLogSelection();
  }

  function reset() {
    stop();
    state.engine = freshEngine();
    state.selectedId = 1;
    renderAll(false);
  }

  function step() {
    const e = state.engine;
    if (e.done) return;
    const node = e.step();
    state.selectedId = node.id;
    renderAll(true);
  }

  function back() {
    stop();
    const target = state.engine.explored - 1;
    if (target < 0) return;
    const e = freshEngine();
    for (let i = 0; i < target; i++) e.step();   // the algorithm is deterministic, so replaying is exact
    state.engine = e;
    state.selectedId = e.current ? e.current.id : 1;
    renderAll(false);
  }

  function runToEnd() {
    stop();
    const e = state.engine;
    e.run();
    state.selectedId = e.incumbent ? e.incumbent.id : (e.current ? e.current.id : 1);
    renderAll(false);
  }

  function tick() {
    step();
    if (state.engine.done) stop();
    else state.timer = setTimeout(tick, SPEEDS[Number($('#opt-speed').value) - 1]);
  }

  function togglePlay() {
    if (state.timer !== null) { stop(); return; }
    if (state.engine.done) return;
    state.timer = setTimeout(tick, 0);
    updateButtons();
  }

  function stop() {
    if (state.timer !== null) clearTimeout(state.timer);
    state.timer = null;
    if (state.engine) updateButtons();
  }

  /* ---------- Problem editor ---------- */

  function constraintRowHTML(c) {
    const op = c ? c.op : '<=';
    return '<div class="editor-row con-row">'
      + '<input type="number" step="any" class="ed-a1" aria-label="Coefficient of x1" value="' + (c ? c.a[0] : '') + '">'
      + '<span class="ed-math"><var>x</var><sub>1</sub> +</span>'
      + '<input type="number" step="any" class="ed-a2" aria-label="Coefficient of x2" value="' + (c ? c.a[1] : '') + '">'
      + '<span class="ed-math"><var>x</var><sub>2</sub></span>'
      + '<select class="ed-op" aria-label="Constraint type">'
      + ['<=', '>=', '='].map(o => '<option value="' + o + '"' + (o === op ? ' selected' : '') + '>' + OP_SYMBOL[o] + '</option>').join('')
      + '</select>'
      + '<input type="number" step="any" class="ed-b" aria-label="Right hand side" value="' + (c ? c.b : '') + '">'
      + '<button type="button" class="btn btn-icon ed-remove" aria-label="Remove this constraint">×</button>'
      + '</div>';
  }

  function fillEditor(problem) {
    $('#ed-sense').value = problem.sense;
    $('#ed-c1').value = problem.c[0];
    $('#ed-c2').value = problem.c[1];
    $('#ed-constraints').innerHTML = problem.constraints.map(constraintRowHTML).join('');
    $('#ed-error').hidden = true;
  }

  function openEditor(open) {
    $('#editor').hidden = !open;
    $('#formulation').hidden = open;
    $('#edit-btn').hidden = open;
    $('#edit-btn').setAttribute('aria-expanded', String(open));
    if (open) {
      fillEditor(state.problem);
      $('#ed-c1').focus();
    }
  }

  function readEditor() {
    const toNum = el => (el.value.trim() === '' ? NaN : Number(el.value));
    const c = [toNum($('#ed-c1')), toNum($('#ed-c2'))];
    const constraints = Array.from(document.querySelectorAll('.con-row')).map(row => ({
      a: [toNum(row.querySelector('.ed-a1')), toNum(row.querySelector('.ed-a2'))],
      op: row.querySelector('.ed-op').value,
      b: toNum(row.querySelector('.ed-b'))
    }));
    if (c.some(v => !Number.isFinite(v))) return { error: 'Fill in both objective coefficients with numbers.' };
    if (c[0] === 0 && c[1] === 0) return { error: 'At least one objective coefficient has to be different from 0.' };
    if (constraints.length === 0) return { error: 'Add at least one constraint.' };
    for (let i = 0; i < constraints.length; i++) {
      const con = constraints[i];
      if (con.a.some(v => !Number.isFinite(v)) || !Number.isFinite(con.b)) return { error: 'Constraint ' + (i + 1) + ' has an empty or invalid number.' };
      if (con.a[0] === 0 && con.a[1] === 0) return { error: 'Constraint ' + (i + 1) + ' needs at least one coefficient different from 0.' };
    }
    return { problem: { sense: $('#ed-sense').value, c, constraints, names: NAMES.slice() } };
  }

  function loadProblem(problem) {
    state.problem = problem;
    plot.setProblem(problem);
    renderFormulation();
    renderRelaxation();
    reset();
  }

  /* ---------- Wiring ---------- */

  $('#btn-step').addEventListener('click', step);
  $('#btn-back').addEventListener('click', back);
  $('#btn-reset').addEventListener('click', reset);
  $('#btn-run').addEventListener('click', runToEnd);
  $('#btn-play').addEventListener('click', togglePlay);
  ['#opt-strategy', '#opt-branching', '#opt-first'].forEach(id => $(id).addEventListener('change', reset));

  $('#zoom-in').addEventListener('click', () => tree.zoomBy(1.2));
  $('#zoom-out').addEventListener('click', () => tree.zoomBy(1 / 1.2));
  $('#zoom-fit').addEventListener('click', () => tree.fitToView());

  // Links to other nodes inside the inspector, results and log
  document.addEventListener('click', ev => {
    const target = ev.target.closest('[data-goto]');
    if (target && !target.closest('#tree')) select(Number(target.dataset.goto));
  });
  $('#log-body').addEventListener('keydown', ev => {
    const row = ev.target.closest('tr[data-goto]');
    if (row && (ev.key === 'Enter' || ev.key === ' ')) {
      ev.preventDefault();
      select(Number(row.dataset.goto));
    }
  });

  document.addEventListener('keydown', ev => {
    const tag = (ev.target.tagName || '').toLowerCase();
    if (['input', 'select', 'textarea'].includes(tag) || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (ev.key === 'ArrowRight') { ev.preventDefault(); step(); }
    else if (ev.key === 'ArrowLeft') { ev.preventDefault(); back(); }
    else if (ev.key === 'p' || ev.key === 'P') togglePlay();
    else if (ev.key === 'r' || ev.key === 'R') reset();
  });

  $('#edit-btn').addEventListener('click', () => openEditor(true));
  $('#ed-cancel').addEventListener('click', () => openEditor(false));
  $('#ed-default').addEventListener('click', () => fillEditor(assignmentProblem()));
  $('#ed-add').addEventListener('click', () => {
    if (document.querySelectorAll('.con-row').length >= MAX_CONSTRAINTS) {
      $('#ed-error').textContent = 'You can use up to ' + MAX_CONSTRAINTS + ' constraints.';
      $('#ed-error').hidden = false;
      return;
    }
    $('#ed-constraints').insertAdjacentHTML('beforeend', constraintRowHTML(null));
    const rows = document.querySelectorAll('.con-row');
    rows[rows.length - 1].querySelector('.ed-a1').focus();
  });
  $('#ed-constraints').addEventListener('click', ev => {
    const btn = ev.target.closest('.ed-remove');
    if (btn) btn.closest('.con-row').remove();
  });
  $('#editor').addEventListener('submit', ev => {
    ev.preventDefault();
    const result = readEditor();
    if (result.error) {
      $('#ed-error').textContent = result.error;
      $('#ed-error').hidden = false;
      return;
    }
    openEditor(false);
    loadProblem(result.problem);
  });

  loadProblem(state.problem);
})();

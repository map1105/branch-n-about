# Branch and Bound Visualizer

An interactive web app that shows, step by step, how the Branch and Bound algorithm solves an integer programming problem.

**Live app:** add your GitHub Pages link here (for example `https://your-username.github.io/branch-and-bound/`)

## The problem

```
Maximize    z = 8x₁ + 11x₂
Subject to  5x₁ + 7x₂ ≤ 40
            4x₁ + 2x₂ ≤ 24
            x₁, x₂ ≥ 0 and integer
```

LP relaxation: x₁ = 44/9 ≈ 4.889, x₂ = 20/9 ≈ 2.222, z = 572/9 ≈ 63.556
Optimal integer solution: **x₁ = 1, x₂ = 5, z = 63** (11 nodes explored with the default settings).

## What the app includes

1. **Problem formulation.** The objective and constraints are displayed, and they can be edited to try other two variable problems.
2. **LP relaxation.** Solved on page load with a simplex solver, shown as decimals and exact fractions, together with what simple rounding would give.
3. **Branch and Bound.** Branching on a fractional variable, bounding with the incumbent, and pruning by infeasibility, by bound and by integrality.
4. **Interactive search tree.** Built live from the nodes the algorithm creates. Each node shows its LP solution and status (branched, incumbent, optimal, pruned by bound, infeasible, waiting). Click any node to inspect it.
5. **Final results.** Optimal integer solution, objective value, number of explored nodes, pruning counts and the integrality gap.

Extra features:

* Step, Back, Play/Pause (with speed control) and Run to end
* Search order: depth first, breadth first or best bound first
* Branching rule: most fractional or first fractional variable
* Choose which branch (≤ or ≥) to explore first
* Feasible region plot for the selected node, with integer points, branching bounds, LP optimum, incumbent and objective line
* Step log table of every decision
* Keyboard shortcuts: Right arrow steps, Left arrow goes back, P plays or pauses, R resets

## How it is built

Plain HTML, CSS and JavaScript, no frameworks and no optimization libraries.

| File | What it does |
| --- | --- |
| `index.html` | Page structure |
| `css/styles.css` | Styling and responsive layout |
| `js/simplex.js` | Two phase simplex method written from scratch (Bland's rule, supports ≤, ≥ and = constraints) |
| `js/branchAndBound.js` | The Branch and Bound engine, one node per step |
| `js/treeView.js` | Draws the search tree as SVG with a compact tree layout |
| `js/plotView.js` | Draws the 2D feasible region of the selected node |
| `js/format.js` | Number formatting and fraction display |
| `js/app.js` | Connects the engine to the page (controls, panels, editor, log) |

### Algorithm summary

For every node taken from the list of open nodes:

1. Solve its LP relaxation (original constraints plus the bounds added by branching).
2. If the LP is infeasible, prune the node.
3. If its LP value is not better than the incumbent, prune it by bound.
4. If all variables are integers, it becomes the new incumbent.
5. Otherwise branch on a fractional variable xⱼ = v into two children: xⱼ ≤ ⌊v⌋ and xⱼ ≥ ⌈v⌉.

The search ends when no open nodes remain, and the incumbent is the optimal integer solution.

## Run it locally

Download the files and open `index.html` in any modern browser. No build step or server is needed.

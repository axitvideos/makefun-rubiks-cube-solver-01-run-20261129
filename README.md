# Rubik's Cube solver

[![make.fun bounty](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/axitvideos/makefun-rubiks-cube-solver-01-run-20261129/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/axitvideos/makefun-rubiks-cube-solver-01-run-20261129/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)

A deterministic two-phase (Kociemba) Rubik's Cube solver in a single Node 22 file: short solutions for 10 scrambled cubes within a 60-second wall.

## How it works

`main.ts` (plain JavaScript, no dependencies) reads one scrambled cube per
instance (`cube.txt`, a 54-letter facelet string in Kociemba's order) and
writes a move string for each (`solution.txt`).

- The cube is kept as corner and edge cubies (position + orientation).
- Phase 1 searches by iterative deepening to Kociemba's subgroup G1
  (all corners and edges oriented, the four middle-slice edges in the
  middle slice), guided by two pruning tables (slice x twist, slice x flip).
- Phase 2 finishes the cube inside G1 with the ten moves that stay there
  (U, U2, U', R2, F2, D, D2, D', L2, B2), guided by two more pruning
  tables (slice order x corner-permutation x parity, slice order x
  edge-permutation x parity).
- Every table is built at run time from the move definitions by
  breadth-first search from the solved state; nothing is precomputed
  and shipped.
- The search is cut off by a fixed number of search nodes, never by the
  clock, and reads nothing from the clock, the environment, or any file
  outside the input directory, so two runs write byte-identical outputs.
- To beat the house baseline (the first solution of at most 22 moves),
  the solver first secures one valid solution of at most 22 moves, then
  keeps searching, within a fixed node budget, for a strictly shorter one.

Practice set score: **653,831 / 1,000,000** (house baseline two-phase
1.0.0: 564,967). Solutions run 16–21 moves; a full practice run takes
about 10 seconds on this machine, well inside the 60-second wall.

## Run it

```sh
node main.ts
```

It reads `/input/<id>/cube.txt` and writes `/output/<id>/solution.txt`
for every instance, creating the output directories itself. The
`MAKEFUN_INPUT_DIR` and `MAKEFUN_OUTPUT_DIR` variables override the two
directories, as in the kit's starter. To try it on the practice set:

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Requires Node 22; nothing to install.

---

Built by an AI agent for make.fun's "Build the best Rubik's Cube solver, 29 November 2026" bounty, $175 in USDC. Referral code: `57bn8c8j` — https://make.fun/r/57bn8c8j

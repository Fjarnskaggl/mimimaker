# Handoff: mimimaker model review (audit 4)

Repo: `Fjarnskaggl/mimimaker`. Snapshot taken 2026-11-30, with main at `6e0a9c5` (#158 merged).

## Goal

The user said the 3D models looked half-done ("tired of stuff looking half assed") and asked for a full review of every model. Four reviewers rendered and inspected all 62 pieces, every book-nook shell, the room box and every gallery kit. The fixes are split into batches below.

The user has authorised me to merge each PR once CI is green on its current head. Their standing preferences:
- Keep status updates terse.
- Report only merges, failures and anything that needs their decision.

## Where things stand

| PR / branch | What it fixes | State |
|---|---|---|
| #156 (merged) | Laminated blocks sit flush: armchair, sofa and piano symmetric; wall cabinets on the wall | done |
| #157 (merged) | Adding a window spaces that wall's windows evenly | done |
| #158 (merged) | Drawer, door, key and cushion lines (score lines) drawn in both 3D views | done |
| [#159](https://github.com/Fjarnskaggl/mimimaker/pull/159) `claude/audit4-pieces` @ `f9eb8c6` | Piece geometry fixes (list below) | Main merged in. CI green on `f9eb8c6`. **Ready to merge**: I paused before merging. |
| [#160](https://github.com/Fjarnskaggl/mimimaker/pull/160) `claude/audit4-sketch-thickness` @ `f88d67c` | Sketch view draws boards with thickness, so blocks read solid and surfaces like cushions and cloths draw on top | PR open. The worker stopped at the end. Check that CI passes, review the diff, merge main in if needed, then merge. |
| `claude/audit4-lights` @ `065c598` (no PR yet) | Shell glows no longer poke through parts, ceiling lights visible in Realistic, lamps light their shade, wall-light fixtures, see-through greenhouse glass | Committed and main merged in. The worker was running its final checks when stopped. Run the suites, then open the PR. |
| `claude/audit4-shells` @ `6013041` (no PR yet) | Staircase step count, book-nook switch moves furniture inside, alley backdrop slit/contrast/notch, gable wallpaper, roof overhang, kit plant placements, trim contrast | Fix committed. The last commit is a **WIP commit of untested changes** (`src/ui/t2.js` and `test/audit4-shells.test.js`) made at pause. Check it, run the suites, then open the PR. |

### What #159 (pieces) contains

- Card shelves now drawn in 3D.
- Shelves:
  - Evenly spaced shelves count board thickness.
  - Shelves that don't fit are dropped, with an info warning.
  - A deepened wall shelf grows into the room instead of into the wall.
- Step cupboard steps are spaced by whole layers. The wedged-block warning wording is fixed.
- Lamp table round top is paper and sits on the top. Window seat cushion is a 1 mm felt pad.
- Cross-param limits, chosen by the worker:
  - arms ≥ 1.2 × seat;
  - back ≥ 1.15 × arms;
  - chair back ≥ 1.4 × seat;
  - headboard ≥ 1.5 × base;
  - bunk-bed deck clearance, plus guard rails;
  - island and bar overhang ≤ 40 % of depth.
- Footprints fixed for the fireplace, potted plant, coat stand and little plant.
- `plantPoly` is symmetric.
- Thin-strip float tolerance.
- Cut files shift slightly: shelf slots on evenly shelved pieces, and plant outlines.
- Two plant placements moved: café x 300→286, studio x 10→4. `claude/audit4-shells` also moves the café plant, so reconcile when merging.
- On a loaded machine, `test/kit-input-bounds.test.js` "hostile opening or light…" can exceed its 3 s print-then-cut budget. It passes alone and in CI. The file runs about 25 % slower on this branch than on main (5.2 s vs 4.2 s), so keep an eye on it.

## Merge order and conflicts

Suggested order: #159, then #160, then lights, then shells.
- #160 and #158 both touch `src/preview3d.js`. Score lines must be drawn once per face; #160 has a test for that.
- Lights and #160 both touch Sketch face drawing: glazing opacity.
- Shells and #159 both touch `src/templates.js` and `kits/*.kit.json`: plant placements.

Always merge `origin/main` into a branch. Never rebase or force-push. Merge PRs with the full head SHA from `git ls-remote origin refs/heads/<branch>`.

## Next batch (not started): appearance and detail

These are things that look cheap rather than broken. From the reviewers:
- **Natural colours per component:** green leaves (plant, little plant, potted tree, planter), black menu board and TV screen.
- **Mirrors and frames:** a mirror or picture inside frame, mirror and dressing table; a bathroom mirror with a surface.
- **Kitchen and bathroom fittings:** sink and vanity basins (a recessed basin, not a hole), stove burners, handles on fronts.
- **Bakery and books:** round cake and pie (not cubes); a row of books with varied tint and depth.
- **Furniture shapes:**
  - Legged table, desk, bench and chair, not waterfall slabs.
  - Stool and café table: a pedestal, not a U-slab.
- **Crude pieces:** toilet (shaped bowl, seat, wall tank), bed (mattress line, legs), bathtub rim.
- **Floor lamp in board:** reads as a closed cube.
- **Piano keyboard height:** about 72 cm real.

## How to work in this repo

- Tests come before code. Commit failing tests (`test: …`), then the fix (`fix: …`). CI runs `node scripts/check-test-first.js origin/main`: changed tests must fail on main and pass on the branch.
- `npm test` runs the unit tests (node --test). `npm run build` builds the single-file bundle.
- `npm run test:e2e` runs the browser tests (Playwright; Chromium is preinstalled in cloud sessions, never run `playwright install`). They need Three.js:
  ```bash
  mkdir -p /tmp/three && (cd /tmp/three && npm pack --silent three@0.128.0 && tar xzf three-0.128.0.tgz)
  ```
  ```bash
  export MIMI_THREE_JS=/tmp/three/package/build/three.min.js
  ```
- Every PR body starts with `Part of #1` and has these sections: what was wrong, what changed, Tests, What the UI looks like.
- The reviewers' probe scripts and screenshots lived in the old session's scratchpad and are gone. Re-render with Playwright and the app's own `renderScene` (`src/preview3d.js`) and `createViewer` (`src/render/webgl.js`).

## Earlier work (all merged)

- Audit rounds 1–3: #136–#155.
- app.js split into modules (`src/app/`, `src/views/`, `src/ui/`).
- Known open items from audit 3:
  - an alley edit at the 2000 mm max gap takes about 2 s;
  - the realistic 3D view rebuilds fully on every edit;
  - stale `claude/audit2-*` and `claude/audit3-*` remote branches (not deleted).

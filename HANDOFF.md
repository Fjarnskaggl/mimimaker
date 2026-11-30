# Handoff: mimimaker

Repo: `Fjarnskaggl/mimimaker`. This snapshot was taken on 2026-11-30, after #162 merged. #163 (README pictures) was open and waiting on CI at the time.

## Where things stand

**Model review (audit 4): every fix is merged.** The user said the 3D models looked half-done, so reviewers rendered every piece, shell, room and gallery kit and checked each one. The fixes:

| PR | Fix |
|---|---|
| #156 | Laminated blocks sit flush. The armchair, sofa and piano come out symmetrical, and wall cabinets sit on the wall. |
| #157 | Adding a window spaces that wall's windows evenly. |
| #158 | Drawer, door, key and cushion lines are drawn in both 3D views. |
| #159 | Piece geometry: card shelves are drawn in 3D; shelf spacing and fit; the step cupboard; the lamp table top; cross-slider limits (arms ≥ seat and so on); footprints; symmetric plants. |
| #160 | The Sketch view draws boards with their thickness, and surfaces draw on top. |
| #161 | Shells and rooms: staircase step count; turning a book nook on or off moves the room's contents with it; alley fixes; gable wallpaper and roof overhang; trim contrast; placements in the kits. |
| #162 | Lights and glass: shell glows stay out of solid parts; ceiling lights show in Realistic 3D; lamps light their shade; wall lights get card shades; greenhouse glass is see-through. |
| #163 | The README pictures, retaken with `npm run readme:art`. Merge it if CI is green. |

Earlier rounds, all merged:
- Audits 1–3: #136–#155.
- The app.js split into `src/app/`, `src/views/` and `src/ui/`.

## Next: appearance and detail (not started)

These look cheap rather than broken. The reviewers found them:
- **Colour per component:** leaves should be green (plant, little plant, potted tree, planter); the menu board and TV screen black. Right now every part takes its sheet material's colour.
- **Mirrors and frames:** a mirror or picture inside the frame, the mirror and the dressing table. The bathroom mirror is an empty ring.
- **Fixtures:** recessed basins in the sink and vanity instead of a bare hole; burners on the stove; handles on the fronts.
- **Bakery items:** the cake and pie should be round, not cubes.
- **Row of books:** vary each book's tint and depth so they don't read as one block.
- **Tables and seats:**
  - Table, desk, bench and chair should have legs, not solid waterfall sides.
  - The stool and café table should stand on a pedestal.
- **Crude pieces:**
  - Toilet: needs a shaped bowl, a seat and a tank on the wall.
  - Bed: needs a mattress line and legs.
  - Bathtub: needs a rim.
- **Floor lamp in board:** it reads as a closed cube.
- **Piano keyboard:** move it to about 72 cm real height.
- **Alley skyline:** it could stand out more in daylight.

Other open items:
- An alley edit at the 2000 mm maximum gap takes about 2 s.
- The realistic 3D view rebuilds fully on every edit.
- Stale remote branches `claude/audit2-*`, `claude/audit3-*` and `claude/audit4-*` have not been deleted.

## How to work in this repo

- **Tests first.** Commit the failing tests (`test: …`), then the fix (`fix: …`). CI runs `node scripts/check-test-first.js origin/main`: changed tests must fail on main and pass on the branch.
- **Unit tests and build:** `npm test` runs the unit tests with node --test. `npm run build` builds the single-file bundle.
- **Browser tests:** `npm run test:e2e` runs them in Playwright. Chromium is preinstalled in cloud sessions; never run `playwright install`. The tests need Three.js:
  ```bash
  mkdir -p /tmp/three && (cd /tmp/three && npm pack --silent three@0.128.0 && tar xzf three-0.128.0.tgz)
  ```
  ```bash
  export MIMI_THREE_JS=/tmp/three/package/build/three.min.js
  ```
- **README pictures:** run `npm start` in one terminal, then `npm run readme:art` with `MIMI_THREE_JS` set.
- **PR bodies** start with `Part of #1`, then these sections: what was wrong, what changed, Tests, What the UI looks like.
- **Branches:**
  - Merge `origin/main` into a branch; never rebase or force-push.
  - When merging a PR, pass the full head SHA.
  - The GitHub MCP tools are retired here; use `gh api` REST, e.g. `gh api -X PUT repos/Fjarnskaggl/mimimaker/pulls/N/merge -f merge_method=merge -f sha=<sha>`.
- **Gallery kits and room types:**
  - `kits/*.kit.json` must stay identical to `src/templates.js`.
  - After a placement change, regenerate the snapshot with `UPDATE_SNAPSHOTS=1 node --test test/catalog-templates.test.js`.
- **Agreed with the user:**
  - Keep status updates terse.
  - Merge each PR once its CI is green on the current head.

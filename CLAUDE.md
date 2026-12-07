# OrderSim

University course project for Simulation of Engineering Systems. Discrete-event simulation of an online ordering system (web, app and database tiers, plus stock with periodic review), written in TypeScript, with an animated web page as GUI, hosted on GitHub Pages. Team of three.

Read `SPEC.md` before changing anything. It has the model, the formulas, the module layout and the test targets. If the code and the spec disagree, stop and say so, do not quietly pick one.

## Commands

```
npm install                                    # typescript only
npm run serve                                  # build, then open http://localhost:8000
npm test                                       # all tests (Node 24 or newer)
node src/cli.ts --config config/defaults.json --seed 43    # headless run, prints measures
```

## Hard rules

- No `Math.random` and no `crypto` randomness anywhere under `src/`. All randomness comes from our own generators in `src/sim/rng.ts`.
- `src/sim/` never imports from `src/web/` and never touches the DOM. A full run must work from a script with no browser.
- Time-averaged measures (queue length, stock level) are weighted by how long each state lasted. Do not average at event times.
- Six separate random streams (interarrival, web, app, db, demand, lead time), each with its own seed derived from one master seed.
- Equal-time events run in creation order (heap with a sequence number).
- Do not add third-party dependencies without asking. The only package is `typescript`; the page is plain HTML, CSS and DOM or canvas.
- Do not use closed-form queue formulas to produce results. They live only in `tests/validation.test.ts`.

## Style

Code: short functions, clear names, type hints on public functions, small docstrings that say what and why, not a restatement of the code. Comments only where the reason is not obvious from the code, for example why a tie-break exists or which lecture a rule comes from ("Q = M - I + B, lec 7").

Prose in docs and the report: plain, specific, first person plural where it fits. Say what we did and what we did not check. Short sentences are fine. No marketing words, no filler openers. Cite the lecture or book where a formula comes from, using the keys in the `SPEC.md` reference list.

Commits: small, one idea each, message in the imperative ("Add Hull-Dobell check"). Follow the commit and PR attribution rules given by the tool or the team.

## Working order

1. Pick the next unchecked item in `SPEC.md` section 12 for whoever is asking.
2. Write the test first when there is a number to hit (section 11).
3. Implement, run the tests, run a headless run, then touch the web page.
4. When a result looks odd (for example an autocorrelation test rejecting), report it with the numbers. Do not tune the generator or the test until it passes.

## Definition of done for a task

Tests pass, `npx tsc` is clean, `node src/cli.ts` works, the relevant `SPEC.md` section still matches the code (update it if the code changed on purpose), and the change is small enough to explain out loud in one minute.

The `sim-project` skill in `.claude/skills/` has checklists for the common tasks.

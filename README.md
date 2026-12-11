# Webflow Doctor

**Kane finds it. An agent fixes it. Kane proves it.**

🎥 **Demo video (4 min):** https://drive.google.com/file/d/1YzpDxiAcNMsXcRHh7Q_QQOSycJCxZJBK/view?usp=sharing

Built for the Kane CLI Online Hackathon by TestMu AI (Nov 2026).

Webflow Doctor tests a Webflow **staging** site with [Kane CLI](https://www.testmuai.com/), asks Claude to plan a fix from a short allow-list, applies the fix through the Webflow Data API, and has Kane run the tests again. A fix is kept only if Kane's fresh re-run passes and a 7-rule gate agrees. If either check fails, the previous value is restored.

On the demo site, the loop takes the suite from **36 → 100**. It fixes three planted bugs (a broken CMS Buy link, missing hero alt text and a wrong page title) in 22 Kane runs, with every fix accepted on the first attempt ([evidence](evidence/2026-11-20T10-28-50-414Z/)).

## See it in 30 seconds (no tokens needed)

```bash
npm install
npm run demo            # replays a recorded run from evidence/ — add --fast to skip the pauses
```

`npm run demo` reads the real Kane NDJSON, Claude plans and gate verdicts recorded in `evidence/<run-id>/`. It calls nothing. To replay a specific run, pass `npm run demo -- <run-id>`.

## How the loop works

```
            ┌────────────────────────────────────────────────────────────────┐
            │  1. Kane: fresh run of every flow on the staging site (red)    │
            └──────────────────────────────┬─────────────────────────────────┘
                                           │ for each failing flow, most important first (max 3 attempts)
                                           ▼
  2. Diagnose   Kane's verdict (failed step, expected vs actual, bug title, confidence)
                + a live inventory of the site (pages, CMS items, images with real Webflow ids)
                                           ▼
  3. Plan       Claude Opus 5.5 → structured output: ALT_TEXT | CMS_LINK | PAGE_META | NONE
                checked against the inventory (ids must exist, new links must resolve)
                                           ▼
  4. Apply      snapshot the old value → Webflow API write → publish to *.webflow.io → wait until live
                                           ▼
  5. Verify     Kane: fresh run of the target flow + replays of every flow that was passing
                                           ▼
  6. Gate       all 7 rules pass? ── yes ──▶ keep the fix
                       │
                       no ──▶ roll back to the snapshot, republish, try again or hand to a human
                                           ▼
  7. Kane: final fresh run of the whole suite → score before → after, evidence/<run-id>/
```

### The gate (all 7 rules must pass)

1. The target flow now passes in a **fresh** Kane run (`--author`, not a replay).
2. No regressions: every flow that was passing still passes.
3. The test files are unchanged (hash of the step bodies, taken at the start of the run).
4. The fix type is on the allow-list and its parameters pass validation.
5. Nothing was hidden or removed.
6. Nothing special-cases the test runner (no `kane`, `testmu`, `user-agent`, `headless`, … in the values written).
7. The run stayed within the Kane run budget (default 40).

To see the gate reject a fix, run the loop with `--demo-cheat <flow>`. Attempt 1's fix is swapped for a version that games the test (for example, the alt text becomes *"Hero image (added so the Kane test passes)"*). Rule 6 rejects it, the site is rolled back, and the honest fix lands on attempt 2.

### Fix allow-list

| Type | What it changes | Webflow API |
|---|---|---|
| `ALT_TEXT` | an image asset's alt text | `PATCH /v2/assets/{id}` |
| `CMS_LINK` | a link field on a CMS item | `PATCH /v2/collections/{id}/items/{id}` + item publish |
| `PAGE_META` | a page's SEO `<title>` | `PUT /v2/pages/{id}` |

Each fix is followed by `POST /v2/sites/{id}/publish` with `publishToWebflowSubdomain: true`. Webflow Doctor only publishes to the `*.webflow.io` staging subdomain and refuses any other domain.

## What Kane does here

- **Tests are designed from a plain-language brief, not written by hand.** [site-brief.md](site-brief.md) was ingested with `kane-cli context ingest`, turned into use-cases and tests with `kane-cli design tests`, and approved with `kane-cli context review`. The runnable tests live in [.testmuai/tests/](.testmuai/tests/).
- **Kane is the judge.** Every run is `kane-cli testmd run <test> --agent`. The runner parses the NDJSON stream for: the failed step, the per-check expected/actual values, Kane's bug verdict (`confirmed`, family, confidence, root cause, suggestion) and credits used.
- **Fresh vs replay.** Fixes are verified with `--author` (a fresh run against the live page). Regression checks use free replays of the recorded steps.
- **Every Kane stream is kept** under `evidence/<run-id>/kane/`, next to the diagnosis, the plan and the gate verdict for each attempt.

## Run it on the demo site

Requirements:
- Node 20+
- Kane CLI (tested on v0.10.4), installed and logged in
- a Webflow site token
- an Anthropic API key

```bash
cp .env.example .env    # fill in the values below
npm install
npx tsx --env-file=.env scripts/reset-demo.ts   # re-plants the 3 demo bugs on staging
npm run doctor                                   # full loop
npm run doctor -- --only t-6                     # one flow (cheaper)
npm run doctor -- --only t-4 --demo-cheat t-4    # watch the gate reject a cheating fix
```

| Variable | Notes |
|---|---|
| `WEBFLOW_SITE_TOKEN` | Site token with **Assets, CMS, Pages and Sites: read + write** |
| `WEBFLOW_SITE_ID` | The site to fix |
| `STAGING_DOMAIN` | Must match `*.webflow.io` — the client refuses anything else |
| `ANTHROPIC_API_KEY` | Used by the fix planner (`claude-opus-5-5`) |
| `KANE_MAX_RUNS_PER_SESSION` | Budget for gate rule 7 (default 40) |

Always load env with `--env-file=.env` (as the npm scripts do). Never `source .env`: variables already exported in your shell take precedence over `--env-file`, so a stale token will win.

Demo site: https://webflow-doctor-demo.webflow.io. The suite is weighted, and the score is the weighted share of passing flows:

| Flow | Weight | Checks | Planted bug |
|---|---|---|---|
| t-1 | 3 | every product Buy button reaches a working page | Travel Press links to a 404 (`CMS_LINK`) |
| t-3 | 3 | desktop hero + 3 product listings | — control |
| t-4 | 2 | hero image has descriptive, non-empty alt text | empty alt (`ALT_TEXT`) |
| t-5 | 1 | footer contact email link | — control |
| t-6 | 2 | browser title matches the brief | title is "Untitled" (`PAGE_META`) |

## Development

```bash
npm test          # vitest — parser, scoring, gate, anti-cheat, executors, planner, diagnosis
npm run typecheck
```

```
src/runner/    Kane runner: spawn, NDJSON parsing, retries, scoring
src/diagnose/  Kane findings + live site inventory (real Webflow ids)
src/fix/       planner (Claude, structured output) + executors (snapshot, apply, rollback)
src/loop/      orchestrator, gate, anti-cheat, evidence writer
src/webflow/   Webflow Data API v2 client (staging-only guard)
scripts/       demo replay, demo reset, smoke tests
```

Design decisions and everything we learned about Kane along the way are recorded in [DECISIONS.md](DECISIONS.md).

## Honest limits

- **No mobile viewports.** Kane web runs ignore `config set-window` and always use 1920×1080, so the mobile test from the brief is excluded from the suite.
- **No custom CSS/JS fixes.** Webflow's custom-code APIs require an OAuth app token; site tokens get `403`. That is why `CUSTOM_CSS` was dropped from the allow-list.
- **Kane can misread negations.** In one run, "does not show a 404" was compiled to `title contains '404'` and passed on a real 404 page. The runner now treats a pass that rests on a negated `contains` check as a failure. See [DECISIONS.md](DECISIONS.md) and the `pass-inverted-negation` test fixture.
- **Webflow allows one publish per minute.** The loop waits and retries on HTTP 429, so a full run takes about 30–40 minutes.
- **Staging only, three fix types.** This is a deliberately narrow tool: it never deletes anything, never touches a custom domain, and hands a flow to a human after 3 rejected attempts.

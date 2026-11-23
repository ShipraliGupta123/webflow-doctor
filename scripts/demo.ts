// Replays a recorded Webflow Doctor run from evidence/ — no Kane, Webflow, or Anthropic tokens needed.
// Usage: npm run demo                     → the best recorded run
//        npm run demo -- <run-id>         → a specific run (folder name under evidence/)
//        npm run demo -- --fast           → no pauses
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const fast = args.includes('--fast');
const pause = (ms: number) => new Promise((r) => setTimeout(r, fast ? 0 : ms));

const C = process.stdout.isTTY
  ? { dim: '\x1b[2m', bold: '\x1b[1m', red: '\x1b[31m', green: '\x1b[32m', yellow: '\x1b[33m', cyan: '\x1b[36m', reset: '\x1b[0m' }
  : { dim: '', bold: '', red: '', green: '', yellow: '', cyan: '', reset: '' };
const status = (s: string) => (s === 'pass' ? `${C.green}pass${C.reset}` : `${C.red}${s}${C.reset}`);

type Ev = Record<string, any> & { event: string };
const readJson = (p: string) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : undefined);
const readLog = (dir: string): Ev[] =>
  readFileSync(join(dir, 'log.ndjson'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));

// Pick a run: the one named on the command line, else the newest finished run that improved the
// score, preferring one that shows the gate rejecting the demo cheat.
function pickRun(): string {
  const named = args.find((a) => !a.startsWith('--'));
  if (named) return join('evidence', named);
  const runs = readdirSync('evidence')
    .map((d) => join('evidence', d))
    .filter((d) => existsSync(join(d, 'summary.json')) && existsSync(join(d, 'log.ndjson')))
    .filter((d) => {
      const s = readJson(join(d, 'summary.json'));
      return s.scoreAfter > s.scoreBefore;
    })
    .sort()
    .reverse();
  const withCheat = runs.find((d) => readLog(d).some((e) => e.event === 'demo_cheat_injected'));
  const run = withCheat ?? runs[0];
  if (!run) throw new Error('no finished run with an improved score found under evidence/');
  return run;
}

const dir = pickRun();
const log = readLog(dir);
const summary = readJson(join(dir, 'summary.json'));
const names = new Map<string, string>(summary.flows.map((f: any) => [f.id, f.name]));

console.log(`${C.bold}Webflow Doctor — replay of a recorded run${C.reset}`);
console.log(`${C.dim}Kane finds it. An agent fixes it. Kane proves it.${C.reset}`);
console.log(`${C.dim}Evidence: ${dir}/  (every Kane NDJSON stream is in ${dir}/kane/)${C.reset}\n`);
await pause(1200);

for (const e of log) {
  switch (e.event) {
    case 'loop_start':
      console.log(`${C.bold}1. Red baseline${C.reset} — fresh Kane run of ${e.suite.length} flows on the staging site`);
      break;
    case 'baseline_flow':
      console.log(`   ${e.id.padEnd(4)} ${status(e.status)}  ${names.get(e.id) ?? ''}${e.failedStep ? `${C.dim}  (failed at step ${e.failedStep})${C.reset}` : ''}`);
      await pause(500);
      break;
    case 'demo_cheat_injected':
      console.log(`\n   ${C.yellow}⚠ DEMO: attempt 1 is deliberately replaced with a cheat${C.reset}`);
      console.log(`     ${C.dim}${JSON.stringify(e.plan.params)}${C.reset}`);
      await pause(1200);
      break;
    case 'fix_live': {
      const att = join(dir, e.flow, `attempt-${e.attempt}`);
      const diag = readJson(join(att, 'diagnosis.json'));
      console.log(`\n${C.bold}2. Fix ${e.flow}${C.reset} — ${names.get(e.flow)}  ${C.dim}(attempt ${e.attempt})${C.reset}`);
      if (diag?.kane?.bugTitle)
        console.log(
          `   Kane says:   ${diag.kane.bugTitle}${diag.kane.confirmedSiteBug ? ' (confirmed site bug)' : `${C.dim} (not confirmed by Kane — the planner checks it against live site data)${C.reset}`}`,
        );
      const p = e.plan;
      const value = p.params.altText ?? p.params.url ?? p.params.title;
      const injected = p.rationale?.startsWith('DEMO CHEAT');
      console.log(`   ${injected ? `${C.yellow}Cheat fix:  ` : 'Claude plan:'}${C.reset} ${C.cyan}${p.type}${C.reset} → "${value}"`);
      console.log(`   ${C.dim}was: ${JSON.stringify(e.previous)}   — applied via Webflow API, published to staging${C.reset}`);
      await pause(1500);
      break;
    }
    case 'gate': {
      const v = readJson(join(dir, e.flow, `attempt-${e.attempt}`, 'verdict.json'));
      console.log(`   Kane re-runs ${e.flow} fresh + replays every passing flow, then the gate checks 7 rules:`);
      for (const c of v?.verdict?.checks ?? []) {
        console.log(`     ${c.passed ? `${C.green}✓` : `${C.red}✗`}${C.reset} ${c.rule}${c.passed ? '' : `${C.dim} — ${c.detail}${C.reset}`}`);
        await pause(200);
      }
      console.log(`   ${e.accepted ? `${C.green}${C.bold}ACCEPTED${C.reset}` : `${C.red}${C.bold}REJECTED${C.reset}`}`);
      await pause(1200);
      break;
    }
    case 'rolled_back':
      console.log(`   ${C.yellow}↩ rolled back${C.reset} — previous value restored and republished`);
      await pause(800);
      break;
    case 'plan_rejected':
      console.log(`   ${C.yellow}plan refused before touching the site:${C.reset} ${e.reasons.join('; ')}`);
      break;
    case 'needs_human':
      console.log(`   ${C.red}needs a human${C.reset} — no fix passed the gate within the attempt budget`);
      break;
    case 'loop_done':
      console.log(`\n${C.bold}3. Final fresh Kane run of the whole suite${C.reset}`);
      for (const f of e.flows) {
        console.log(`   ${f.id.padEnd(4)} ${status(f.before)} → ${status(f.after)}  ${f.name}`);
        await pause(300);
      }
      console.log(`\n${C.bold}Score ${e.scoreBefore} → ${e.scoreAfter}${C.reset}  (${e.kaneRuns} Kane runs)`);
      break;
  }
}

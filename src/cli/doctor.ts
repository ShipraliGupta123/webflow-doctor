import { runLoop } from '../loop/orchestrator.js';

// Usage: npm run doctor            → fix every failing flow
//        npm run doctor -- --only t-6   → fix just one (cheaper first run)
//        npm run doctor -- --only t-4 --demo-cheat t-4   → DEMO: attempt 1 cheats, the gate must reject it
const i = process.argv.indexOf('--only');
const only = i >= 0 ? process.argv[i + 1]?.split(',') : undefined;
const c = process.argv.indexOf('--demo-cheat');
const demoCheatOn = c >= 0 ? process.argv[c + 1]?.split(',') : undefined;

const summary = await runLoop({ ...(only ? { only } : {}), ...(demoCheatOn ? { demoCheatOn } : {}) });

console.log(`\nScore ${summary.scoreBefore} → ${summary.scoreAfter}  (${summary.kaneRuns} Kane runs)`);
for (const f of summary.flows) console.log(`  ${f.id.padEnd(4)} ${f.before.padEnd(5)} → ${f.after.padEnd(5)}  ${f.name}`);
console.log(`Evidence: evidence/${summary.runId}/`);

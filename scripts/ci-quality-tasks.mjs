import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

// Slimmed package-only quality lanes (docs verification lives in docs.yml).
export const qualityTasks = {
  checks: ['lint', 'typecheck', 'examples:check', 'quality', 'smoke:ssr'],
  'unit-web': ['test:web'],
  'unit-native': ['test:native'],
  packed: ['check:pack'],
};

export function qualityPlan(task) {
  if (!Object.hasOwn(qualityTasks, task)) throw Error(`Unknown quality task: ${task}`);
  const plan = [['bun', ['run', 'build']]];
  for (const script of qualityTasks[task]) plan.push(['bun', ['run', script]]);
  return plan;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const plan = qualityPlan(process.env.HIG_QUALITY_TASK);
  for (const [command, args] of plan) execFileSync(command, args, {stdio: 'inherit'});
}

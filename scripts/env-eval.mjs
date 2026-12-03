// Re-run the reference-resolution baselines.
//
//   node scripts/env-eval.mjs           print the results
//   node scripts/env-eval.mjs --write   also update the committed results file
import fs from 'node:fs'

import { evaluate } from '../src/environments/reference-resolution/evaluate.js'

const report = evaluate()
console.table(report.results.map(({ wilson95, ...row }) => ({ ...row, wilson95: wilson95.join(' to ') })))

if (process.argv.includes('--write')) {
  const file = new URL('../src/environments/reference-resolution/baselines.json', import.meta.url)
  fs.writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`)
  console.log('wrote', file.pathname)
}

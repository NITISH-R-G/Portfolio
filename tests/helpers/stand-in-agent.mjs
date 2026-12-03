/**
 * A stand-in for a model process: submits at once and reports whether it could see the held-out
 * secret. It is recorded as a test double, never as a model.
 */
import { createInterface } from 'node:readline'

console.log(JSON.stringify({ model: 'stand-in', sawSecret: 'ENV_EVAL_SECRET' in process.env }))
createInterface({ input: process.stdin }).on('line', (line) => {
  const { id } = JSON.parse(line)
  console.log(JSON.stringify({ id, text: '{"type":"submit"}', usage: { input: 1, output: 1 } }))
})

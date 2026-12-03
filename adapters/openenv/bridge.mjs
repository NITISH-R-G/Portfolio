/**
 * The canonical environment behind a line protocol, so the Python adapter holds no rules of its
 * own. One JSON request per line on stdin, one reply per line on stdout.
 *
 *   {"op":"reset","seed":7,"level":2}   {"op":"step","action":{...}}
 */
import { createInterface } from 'node:readline'

import { createEnv } from '../../src/environments/reference-resolution/env.js'

const env = createEnv({ secret: process.env.ENV_EVAL_SECRET ?? '' })

createInterface({ input: process.stdin }).on('line', (line) => {
  let reply
  try {
    const { op, seed, level, action } = JSON.parse(line)
    if (op === 'reset') reply = { result: env.reset({ seed, level }) }
    else if (op === 'step') reply = { result: env.step(action) }
    else reply = { error: `unknown op ${op}` }
  } catch (error) {
    reply = { error: error.message }
  }
  process.stdout.write(`${JSON.stringify(reply)}\n`)
})

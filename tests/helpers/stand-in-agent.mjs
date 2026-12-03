/**
 * A stand-in for a model process: submits at once and reports whether it could see the held-out
 * secret. It is recorded as a test double, never as a model.
 */
import fs from 'node:fs'
import { createInterface } from 'node:readline'

// With STAND_IN_STALL set to a path, the first process to answer never does, and leaves that file.
let stalls = false

createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, options } = JSON.parse(line)
  if (options) {
    const sawSecret = 'ENV_EVAL_SECRET' in process.env
    console.log(JSON.stringify({ model: 'stand-in', sawSecret, received: options, argv: process.argv.slice(2) }))
    return
  }
  const marker = process.env.STAND_IN_STALL
  if (marker && !fs.existsSync(marker)) {
    fs.writeFileSync(marker, '')
    stalls = true
  }
  if (stalls) return
  console.log(JSON.stringify({ id, text: '{"type":"submit"}', usage: { input: 1, output: 1 } }))
})

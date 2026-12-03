#!/usr/bin/env node
/**
 * Evaluate one agent on a fixed set of tasks.
 *
 *   node scripts/agent-eval.mjs --agent reference --episodes 100
 *   node scripts/agent-eval.mjs --agent openai --base-url http://127.0.0.1:8000/v1 --model NAME
 *   node scripts/agent-eval.mjs --agent local --model NAME [--load-in-4bit]
 *
 * Splits: `dev` uses public seeds from 0. `held-out` uses seeds from 1000000 and requires
 * ENV_EVAL_SECRET, which keys task generation and is never written to disk; a short hash of it is
 * recorded so two runs can be shown to have used the same tasks.
 *
 * Writes trajectories.jsonl (one episode per line) and summary.json to evals/runs/<--name>, which
 * must not exist yet.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { parseArgs } from 'node:util'

import { fromPolicy, openAiCompatible, testDoubles } from '../src/environments/harness/agents.js'
import { runEpisode, summarise } from '../src/environments/harness/run.js'
import { referenceResolutionTask } from '../src/environments/reference-resolution/agent-interface.js'
import { wilson } from '../src/environments/reference-resolution/evaluate.js'
import { policies } from '../src/environments/reference-resolution/policies.js'
import { sha256Hex } from '../src/environments/reference-resolution/rng.js'

const HELD_OUT_FROM = 1_000_000
const TASKS = { 'reference-resolution': referenceResolutionTask }

const { values: args } = parseArgs({
  options: {
    task: { type: 'string', default: 'reference-resolution' },
    agent: { type: 'string' },
    levels: { type: 'string', default: '1,2,3' },
    episodes: { type: 'string', default: '20' },
    split: { type: 'string', default: 'dev' },
    mode: { type: 'string', default: 'interactive' },
    'query-budget': { type: 'string' },
    'base-url': { type: 'string' },
    model: { type: 'string' },
    'load-in-4bit': { type: 'boolean', default: false },
    revision: { type: 'string' },
    'api-key-env': { type: 'string' },
    'allow-network': { type: 'boolean', default: false },
    'max-tokens': { type: 'string', default: '128' },
    temperature: { type: 'string', default: '0' },
    'step-timeout': { type: 'string', default: '120000' },
    'episode-timeout': { type: 'string', default: '900000' },
    name: { type: 'string' },
  },
})

const integer = (name, min = 0) => {
  const value = Number(args[name])
  if (!Number.isInteger(value) || value < min) throw new Error(`--${name} must be an integer of at least ${min}`)
  return value
}

const AGENT_SCRIPTS = Object.freeze({
  local: { runtime: 'python', script: 'scripts/agents/local_transformers.py' },
  'stand-in': { runtime: process.execPath, script: 'tests/helpers/stand-in-agent.mjs' },
})

/** Settings handed to the model process, each checked before it gets there. */
function modelOptions() {
  const checked = (name, pattern) => {
    const value = args[name]
    if (value !== undefined && !pattern.test(value)) throw new Error(`--${name} has unexpected characters`)
    return value ?? null
  }
  return {
    // A cached model id or a local directory, so path characters are allowed.
    model: checked('model', /^[\w./\\~:][\w./\\~: -]*$/),
    revision: checked('revision', /^\w[\w./-]*$/),
    maxNewTokens: integer('max-tokens', 1),
    temperature: Number(args.temperature),
    loadIn4bit: args['load-in-4bit'],
  }
}

/**
 * A model running in a child process. One JSON message per line on stdin, one JSON reply per line
 * on stdout. The first message holds the settings and the rest are requests: the child is sent
 * those and the prompts, nothing else. Only the scripts listed above can be run, and nothing typed
 * on the command line becomes one of their arguments.
 */
function processAgent(kind) {
  const { runtime, script } = AGENT_SCRIPTS[kind]
  const env = { ...process.env, HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1' }
  delete env.ENV_EVAL_SECRET
  const options = modelOptions()
  let running = null

  const start = () => {
    const child = spawn(runtime, [script], { env, stdio: ['pipe', 'pipe', 'inherit'] })
    child.stdin.write(`${JSON.stringify({ options })}\n`)
    const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
    const read = async () => {
      const { value, done } = await lines.next()
      if (done) throw new Error('model process ended')
      return JSON.parse(value)
    }
    const ready = read()
    ready.catch(() => {})
    return { child, read, ready }
  }

  const stop = () => {
    running?.child.kill()
    running = null
  }

  let id = 0
  return {
    kind: kind === 'local' ? 'model' : 'test-double',
    name: kind,
    deterministic: false,
    meta: { script, options },
    /** Starts the process if there is none. Called between episodes, so loading is not timed. */
    async load() {
      running ??= start()
      const hello = await running.ready
      this.name = hello.model
      Object.assign(this.meta, hello)
    },
    async act({ system, prompt, signal }) {
      running ??= start()
      const { child, read, ready } = running
      // A process still busy with an abandoned request would make later episodes time out too.
      signal?.addEventListener('abort', stop, { once: true })
      try {
        await ready
        id += 1
        const sent = id
        child.stdin.write(`${JSON.stringify({ id: sent, system, prompt })}\n`)
        let reply = await read()
        while (reply.id !== sent) reply = await read()
        if (reply.error) throw new Error(reply.error)
        return { text: reply.text, usage: reply.usage }
      } finally {
        signal?.removeEventListener('abort', stop)
      }
    },
    close: stop,
  }
}

function makeAgent() {
  const name = args.agent ?? ''
  if (Object.hasOwn(policies, name)) return fromPolicy(name, policies[name])
  if (name.startsWith('double:') && Object.hasOwn(testDoubles, name.slice(7))) return testDoubles[name.slice(7)]()
  if (name === 'stand-in' || (name === 'local' && args.model)) return processAgent(name)
  if (name === 'openai' && args['base-url'] && args.model) {
    return openAiCompatible({
      baseUrl: args['base-url'],
      model: args.model,
      apiKey: args['api-key-env'] ? (process.env[args['api-key-env']] ?? '') : '',
      allowNetwork: args['allow-network'],
      temperature: Number(args.temperature),
      maxTokens: integer('max-tokens', 1),
    })
  }
  throw new Error(
    `--agent must be one of ${Object.keys(policies).join(', ')}, double:{${Object.keys(testDoubles).join(',')}}, local (with --model), openai (with --base-url and --model)`
  )
}

const task = TASKS[args.task]
if (!task) throw new Error(`unknown task ${args.task}`)
if (!['dev', 'held-out'].includes(args.split)) throw new Error('--split must be dev or held-out')
const secret = args.split === 'held-out' ? (process.env.ENV_EVAL_SECRET ?? '') : ''
if (args.split === 'held-out' && secret.length < 16) {
  throw new Error('held-out evaluation needs ENV_EVAL_SECRET (at least 16 characters)')
}
const apiKey = args['api-key-env'] ? (process.env[args['api-key-env']] ?? '') : ''
const levels = args.levels.split(',').map(Number)
const episodes = integer('episodes', 1)
const queryBudget = args['query-budget'] === undefined ? undefined : integer('query-budget')
const first = args.split === 'held-out' ? HELD_OUT_FROM : 0

// An earlier run's summary must never sit beside this run's trajectories.
const refuseExisting = (dir) => {
  if (fs.existsSync(dir)) throw new Error(`${dir} already exists: choose another --name`)
}
if (args.name) refuseExisting(path.join('evals', 'runs', path.basename(args.name)))

const agent = makeAgent()
await agent.load?.()
const runId = `${new Date().toISOString().replace(/[:.]/g, '-')}-${agent.name.replace(/[^\w.-]+/g, '_')}`
const folder = path.basename(args.name ?? runId)
if (!/^[\w][\w.-]*$/.test(folder)) throw new Error('--name may use letters, digits, dots and dashes')
const out = path.join('evals', 'runs', folder)
refuseExisting(out)
fs.mkdirSync(out, { recursive: true })
const log = path.join(out, 'trajectories.jsonl')
fs.writeFileSync(log, '')

const results = []
try {
  for (const level of levels) {
    for (let i = 0; i < episodes; i += 1) {
      await agent.load?.()
      const episode = await runEpisode({
        task,
        agent,
        seed: first + i,
        level,
        split: args.split,
        mode: args.mode,
        secret,
        secrets: [apiKey],
        queryBudget,
        stepTimeoutMs: integer('step-timeout', 1),
        episodeTimeoutMs: integer('episode-timeout', 1),
      })
      results.push(episode)
      // Written as they finish, so an interrupted run still shows everything it did.
      fs.appendFileSync(log, `${JSON.stringify(episode)}\n`)
      process.stderr.write(
        `L${level} ${i + 1}/${episodes} ${episode.success ? 'success' : episode.failure.category} (${episode.stepCount} steps)\n`
      )
    }
  }
} finally {
  agent.close?.()
}

const summary = {
  runId,
  environment: task.id,
  agent: results[0]?.agent,
  split: args.split,
  seeds: `${first}..${first + episodes - 1}`,
  secretCommitment: secret ? sha256Hex(`commitment ${secret}`).slice(0, 16) : null,
  node: process.version,
  cells: summarise(results, wilson),
}
fs.writeFileSync(path.join(out, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`)
console.table(
  summary.cells.map(({ agent, kind, level, mode, episodes, successRate, wilson95 }) => ({
    agent,
    kind,
    level,
    mode,
    episodes,
    successRate,
    wilson95: wilson95.join(' to '),
  }))
)
console.log(`wrote ${out}`)

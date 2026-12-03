/**
 * Runs an agent through episodes and records exactly what happened.
 *
 * The harness is the trusted host. It owns the session (and so the seed, the secret and the
 * ground truth) and hands the agent only a system prompt, the current observation and the
 * history of its own actions. An agent's reply is parsed into plain data before it reaches the
 * environment.
 *
 * A task plugs in with an interface object:
 *
 *   { id, createSession({secret}), systemPrompt(mode), turnPrompt(start, history, mode),
 *     parseReply(text, mode) -> {actions} | {error}, categorize(episode) -> {category, tags} }
 *
 * An agent is `{ kind: 'policy'|'model'|'test-double', name, deterministic, meta, act(request) }`.
 * `act` resolves to `{ action }` or `{ text, usage }`.
 *
 * @module environments/harness/run
 */

import { sha256Hex } from '../reference-resolution/rng.js'

export const TRAJECTORY_SCHEMA = 1
export const MODES = Object.freeze(['interactive', 'single-shot'])
export const AGENT_KINDS = Object.freeze(['policy', 'model', 'test-double'])
const MAX_RAW = 4000

/** Removes known secrets, and anything shaped like a credential, from text about to be stored. */
export function redact(text, secrets = []) {
  let out = String(text)
  for (const secret of secrets) if (secret) out = out.split(secret).join('[redacted]')
  return out
    .replace(/\bBearer\s+[\w.~+/=-]{8,}/gi, 'Bearer [redacted]')
    .replace(/\b(sk|gsk|hf|ghp|gho|xai)[-_][\w-]{12,}/g, '[redacted]')
}

/** A plain copy for the record, with every string in it, keys included, redacted. */
function redactedCopy(value, secrets) {
  if (typeof value === 'string') return redact(value, secrets)
  if (Array.isArray(value)) return value.map((item) => redactedCopy(item, secrets))
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [redact(key, secrets), redactedCopy(item, secrets)])
  )
}

class Timeout extends Error {}

async function withTimeout(work, ms) {
  const controller = new AbortController()
  let timer
  try {
    return await Promise.race([
      work(controller.signal),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          controller.abort()
          reject(new Timeout(`no reply within ${ms} ms`))
        }, ms)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

/** A JSON round trip rather than `structuredClone`: only plain data may cross the boundary. */
const copy = (value) => (value === undefined ? null : JSON.parse(JSON.stringify(value)))

/** One reply from the agent within the time allowed, or the reason there is none. */
async function ask(agent, request, { stepTimeoutMs, remaining, secrets }) {
  const limit = Math.min(stepTimeoutMs, remaining)
  try {
    return { reply: await withTimeout((signal) => agent.act({ ...request, signal }), limit) }
  } catch (error) {
    if (error instanceof Timeout) return { ended: limit < stepTimeoutMs ? 'episode-timeout' : 'step-timeout' }
    return { ended: 'agent-error', error: redact(error?.message ?? error, secrets).slice(0, 500) }
  }
}

/** Turns a reply into actions for the environment, plus what should be written down about it. */
function interpret(reply, { task, mode, secrets, latencyMs }) {
  const record = { latencyMs, usage: reply?.usage ? copy(reply.usage) : null }
  let actions = [reply?.action ?? null]
  if (typeof reply?.text === 'string') {
    record.reply = redact(reply.text, secrets).slice(0, MAX_RAW)
    const parsed = task.parseReply(reply.text, mode)
    if (parsed.error) record.parseError = redact(parsed.error, secrets)
    actions = parsed.actions ?? [null]
  }
  // A single-shot agent gets exactly one reply, so its episode always ends here.
  if (mode === 'single-shot' && actions.at(-1)?.type !== 'submit') actions = [...actions, { type: 'submit' }]
  return { actions, record }
}

function addUsage(tokens, usage) {
  if (!usage) return tokens
  return { input: (tokens?.input ?? 0) + (usage.input ?? 0), output: (tokens?.output ?? 0) + (usage.output ?? 0) }
}

function reasonFor(ended, steps) {
  if (ended) return ended
  const last = steps.at(-1)?.outcome
  return last?.ok && last.type === 'submit' ? 'submitted' : 'step-limit'
}

export async function runEpisode({
  task,
  agent,
  seed,
  level,
  split = 'dev',
  mode = 'interactive',
  secret = '',
  queryBudget,
  stepTimeoutMs = 120000,
  episodeTimeoutMs = 900000,
  secrets = [],
  now = () => Date.now(),
}) {
  if (!MODES.includes(mode)) throw new RangeError(`unknown mode ${mode}`)
  if (!AGENT_KINDS.includes(agent.kind)) throw new RangeError(`unknown agent kind ${agent.kind}`)

  const session = task.createSession({ secret })
  const start = session.reset({ seed, level, queryBudget })
  const startCopy = copy(start)
  const system = task.systemPrompt(mode)
  const began = now()
  const history = []
  const steps = []
  let current = start
  let ended = null
  let errorMessage = null
  let tokens = null

  /** Applies one action and writes it down. */
  const apply = (action, extra) => {
    current = session.step(action)
    history.push({ action: copy(action), result: copy(current) })
    steps.push({
      index: steps.length + 1,
      action: redactedCopy(copy(action), hidden),
      outcome: redactedCopy(copy(current.observation.last), hidden),
      reward: current.reward,
      comparisonsLeft: current.observation.comparisonsLeft,
      stepsLeft: current.observation.stepsLeft,
      ...extra,
    })
  }

  const hidden = [...secrets, secret]
  while (!current.done) {
    const remaining = episodeTimeoutMs - (now() - began)
    if (remaining <= 0) {
      ended = 'episode-timeout'
      break
    }
    const request = {
      system,
      prompt: task.turnPrompt(startCopy, history, mode),
      mode,
      start: copy(startCopy),
      history: copy(history),
    }
    const asked = now()
    const answer = await ask(agent, request, { stepTimeoutMs, remaining, secrets: hidden })
    if (answer.ended) {
      ended = answer.ended
      errorMessage = answer.error ?? null
      break
    }
    tokens = addUsage(tokens, answer.reply?.usage)
    const { actions, record } = interpret(answer.reply, { task, mode, secrets: hidden, latencyMs: now() - asked })
    for (const [i, action] of actions.entries()) {
      if (current.done) break
      apply(action, i === 0 ? record : { latencyMs: 0, usage: null, byHarness: true })
    }
  }

  const verification = copy(current.verification)
  const terminationReason = reasonFor(ended, steps)
  const episode = {
    schema: TRAJECTORY_SCHEMA,
    environment: task.id,
    taskId: `${task.id}/L${level}/${split}-${seed}`,
    taskDigest: sha256Hex(JSON.stringify(startCopy.observation)).slice(0, 16),
    level,
    split,
    mode,
    agent: { kind: agent.kind, name: agent.name, deterministic: Boolean(agent.deterministic), meta: copy(agent.meta ?? {}) },
    promptSha256: sha256Hex(system).slice(0, 16),
    date: new Date(began).toISOString(),
    start: startCopy.observation,
    steps,
    stepCount: steps.length,
    invalidActions: steps.filter((s) => !s.outcome?.ok).length,
    comparisons: session.usage().comparisons,
    totalReward: Math.round(steps.reduce((sum, s) => sum + s.reward, 0) * 1e6) / 1e6,
    terminationReason,
    error: errorMessage,
    verification,
    success: verification?.success === true,
    tokens,
    latencyMs: now() - began,
  }
  return { ...episode, failure: episode.success ? null : task.categorize(episode) }
}

/** One cell per (level, mode, budget): sample size, success rate and the spread of failures. */
export function summarise(episodes, interval) {
  const cells = new Map()
  for (const e of episodes) {
    const key = JSON.stringify([e.agent.name, e.level, e.mode, e.split, e.start.comparisonsLeft])
    cells.set(key, [...(cells.get(key) ?? []), e])
  }
  const count = (items) => items.reduce((all, item) => ({ ...all, [item]: (all[item] ?? 0) + 1 }), {})
  const mean = (items) => Math.round((items.reduce((a, b) => a + b, 0) / items.length) * 100) / 100
  const median = (items) => [...items].sort((a, b) => a - b)[Math.floor(items.length / 2)]
  const round = (x) => Math.round(x * 10000) / 10000

  return [...cells.values()].map((group) => {
    const [first] = group
    const successes = group.filter((e) => e.success).length
    const withTokens = group.filter((e) => e.tokens)
    return {
      agent: first.agent.name,
      kind: first.agent.kind,
      deterministic: first.agent.deterministic,
      level: first.level,
      mode: first.mode,
      split: first.split,
      comparisonBudget: first.start.comparisonsLeft,
      episodes: group.length,
      successes,
      successRate: round(successes / group.length),
      wilson95: interval(successes, group.length).map(round),
      meanSteps: mean(group.map((e) => e.stepCount)),
      meanComparisons: mean(group.map((e) => e.comparisons)),
      invalidActions: group.reduce((sum, e) => sum + e.invalidActions, 0),
      terminations: count(group.map((e) => e.terminationReason)),
      failures: count(group.filter((e) => e.failure).map((e) => e.failure.category)),
      tokens: withTokens.length
        ? {
            input: withTokens.reduce((sum, e) => sum + e.tokens.input, 0),
            output: withTokens.reduce((sum, e) => sum + e.tokens.output, 0),
          }
        : null,
      medianEpisodeLatencyMs: median(group.map((e) => e.latencyMs)),
    }
  })
}

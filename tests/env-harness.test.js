import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { describe, test } from 'node:test'

import { fromPolicy, openAiCompatible, testDoubles } from '../src/environments/harness/agents.js'
import { redact, runEpisode, summarise } from '../src/environments/harness/run.js'
import {
  firstJsonObject,
  referenceResolutionTask as task,
} from '../src/environments/reference-resolution/agent-interface.js'
import { createEnv } from '../src/environments/reference-resolution/env.js'
import { evaluate, wilson } from '../src/environments/reference-resolution/evaluate.js'
import { policies } from '../src/environments/reference-resolution/policies.js'

const SECRET = 'harness-test-secret-value'
const run = (agent, options = {}) => runEpisode({ task, agent, seed: 5, level: 2, ...options })

/** A stand-in for a model: replies with text, and remembers everything it was sent. */
function scripted(replies) {
  const seen = []
  let i = 0
  return {
    seen,
    kind: 'test-double',
    name: 'double-scripted',
    async act(request) {
      seen.push(request)
      const reply = replies[Math.min(i++, replies.length - 1)]
      return typeof reply === 'function' ? reply(request) : { text: reply }
    },
  }
}

describe('harness: episodes', () => {
  test('a scripted policy gets the same result through the harness as directly', async () => {
    for (const level of [1, 2, 3]) {
      for (const [name, policy] of Object.entries(policies)) {
        for (let seed = 0; seed < 15; seed += 1) {
          const env = createEnv()
          const direct = policy(env, env.reset({ seed, level }))
          const episode = await run(fromPolicy(name, policy), { seed, level })
          assert.equal(episode.success, direct.verification.success, `${name}/${level}/${seed}`)
          assert.equal(episode.comparisons, env.usage().comparisons)
          assert.equal(episode.stepCount, env.usage().steps)
        }
      }
    }
  })

  test('the harness agrees with the committed baseline runner', async () => {
    const expected = evaluate({ episodes: 25 }).results.find((r) => r.level === 2 && r.policy === 'attributes')
    const episodes = []
    for (let seed = 0; seed < 25; seed += 1) {
      episodes.push(await run(fromPolicy('attributes', policies.attributes), { seed }))
    }
    assert.equal(summarise(episodes, wilson)[0].successRate, expected.successRate)
  })

  test('the agent receives no seed, secret, geometry or answer', async () => {
    const agent = scripted(['{"type":"submit"}'])
    await run(agent, { seed: 987654321, split: 'held-out', secret: SECRET })
    const sent = JSON.stringify(agent.seen)
    assert.ok(!sent.includes(SECRET))
    assert.ok(!sent.includes('987654321'))
    assert.ok(!/"area"|targetId|"spec"|"x":|"y":/.test(sent))
    assert.deepEqual(Object.keys(agent.seen[0]).sort(), ['history', 'mode', 'prompt', 'signal', 'start', 'system'])
  })

  test('changing what the harness handed over does not change the episode', async () => {
    const agent = scripted([
      (request) => {
        request.start.observation.document.length = 0
        request.history.length = 0
        return { action: { type: 'nothing' } }
      },
      '{"type":"submit"}',
    ])
    const episode = await run(agent)
    assert.equal(episode.start.document.length, 12)
    assert.equal(episode.stepCount, 2)
  })

  test('a text reply is parsed, applied and recorded with its tokens', async () => {
    const agent = scripted([
      (request) => {
        const [a, b] = request.start.observation.document
        return {
          text: `Sure.\n{"type":"compare","a":"${a.id}","b":"${b.id}","by":"x"}`,
          usage: { input: 10, output: 4 },
        }
      },
      () => ({ text: '{"type":"submit"}', usage: { input: 20, output: 2 } }),
    ])
    const episode = await run(agent)
    assert.equal(episode.terminationReason, 'submitted')
    assert.equal(episode.comparisons, 1)
    assert.deepEqual(episode.tokens, { input: 30, output: 6 })
    assert.match(episode.steps[0].reply, /^Sure/)
    assert.match(agent.seen[1].prompt, /1\. compare e\w{6} e\w{6} by x -> greater: e\w{6}/)
    assert.equal(episode.failure.category, 'submitted-without-editing')
    assert.equal(episode.agent.kind, 'test-double')
  })

  test('single-shot gives one reply, then the harness submits', async () => {
    const agent = scripted(['{"id":"nope","fill":"#2c6fa8"}'])
    const episode = await run(agent, { mode: 'single-shot' })
    assert.equal(agent.seen.length, 1)
    assert.equal(episode.stepCount, 2)
    assert.equal(episode.steps[1].byHarness, true)
    assert.equal(episode.terminationReason, 'submitted')
    const silent = await run(testDoubles.malformed(), { mode: 'single-shot' })
    assert.equal(silent.stepCount, 2)
    assert.equal(silent.steps[0].parseError, 'no-json-object')
  })

  test('each way of failing is named from the trajectory', async () => {
    const cases = [
      [testDoubles.malformed(), 'step-limit', 'mostly-invalid-actions'],
      [testDoubles.repeater(), 'step-limit', 'repeated-unproductive-actions'],
      [testDoubles.quitter(), 'submitted', 'submitted-without-editing'],
    ]
    for (const [agent, termination, category] of cases) {
      const episode = await run(agent)
      assert.equal(episode.terminationReason, termination, agent.name)
      assert.equal(episode.failure.category, category, agent.name)
      assert.equal(episode.success, false)
    }
  })

  test('a wrong guess is told apart from a wrong answer reached by comparing', async () => {
    const categories = new Set()
    for (let seed = 0; seed < 20; seed += 1) {
      const episode = await run(fromPolicy('guess', policies.guess), { seed })
      if (!episode.success) categories.add(episode.failure.category)
    }
    assert.deepEqual([...categories], ['wrong-target-without-comparing'])
  })

  test('a collateral edit is reported as an unauthorised modification', async () => {
    const solved = await run(fromPolicy('reference', policies.reference))
    const edit = solved.steps.at(-2).action
    const other = solved.start.document.find((e) => e.id !== edit.id)
    const replies = [edit, { type: 'set_fill', id: other.id, fill: '#000000' }, { type: 'submit' }]
    const episode = await run(scripted(replies.map((a) => JSON.stringify(a))))
    assert.equal(episode.failure.category, 'unauthorized-modification')
    assert.equal(solved.failure, null)
  })

  test('a tightened budget makes the reference solver give up, not crash', async () => {
    const episode = await run(fromPolicy('reference', policies.reference), { level: 3, queryBudget: 4 })
    assert.equal(episode.terminationReason, 'submitted')
    assert.equal(episode.comparisons, 4)
    assert.equal(episode.failure.category, 'submitted-without-editing')
    assert.deepEqual(episode.failure.tags, ['invalid-actions', 'hit-comparison-budget'])
  })

  test('a slow agent times out and is not counted as success', async () => {
    const slow = { kind: 'test-double', name: 'double-slow', act: () => new Promise(() => {}) }
    const step = await run(slow, { stepTimeoutMs: 20 })
    assert.equal(step.terminationReason, 'step-timeout')
    assert.equal(step.failure.category, 'timeout')
    assert.equal(step.verification, null)
    const whole = await run(slow, { stepTimeoutMs: 5000, episodeTimeoutMs: 20 })
    assert.equal(whole.terminationReason, 'episode-timeout')
  })

  test('a failing agent is recorded, with credentials removed', async () => {
    const broken = {
      kind: 'test-double',
      name: 'double-broken',
      act: async () => {
        throw new Error(`401 for Bearer abcdefgh12345678 key=${SECRET} gsk_abcdefghijklmnop`)
      },
    }
    const episode = await run(broken, { secrets: [SECRET] })
    assert.equal(episode.terminationReason, 'agent-error')
    assert.equal(episode.failure.category, 'infrastructure-error')
    assert.ok(!/abcdefgh|harness-test-secret/.test(JSON.stringify(episode)))
    assert.equal(redact('nothing to hide'), 'nothing to hide')
  })

  test('unknown modes and unlabelled agents are refused', async () => {
    await assert.rejects(run(testDoubles.quitter(), { mode: 'best-of-ten' }), RangeError)
    await assert.rejects(run({ name: 'anonymous', act: async () => ({}) }), RangeError)
  })

  test('the summary states the sample, the interval and the failures', async () => {
    const episodes = [await run(testDoubles.quitter(), { seed: 1 }), await run(testDoubles.quitter(), { seed: 2 })]
    const [cell] = summarise(episodes, wilson)
    assert.equal(cell.kind, 'test-double')
    assert.equal(cell.episodes, 2)
    assert.equal(cell.successRate, 0)
    assert.ok(cell.wilson95[1] > 0.5)
    assert.deepEqual(cell.failures, { 'submitted-without-editing': 2 })
  })

  test('only the first complete JSON object in a reply is read', () => {
    assert.deepEqual(firstJsonObject('a {"s":"}{\\"","n":{"m":1}} b {"z":2}'), { s: '}{"', n: { m: 1 } })
    for (const text of ['', 'no braces', '{"unclosed":1', '{not json}']) assert.equal(firstJsonObject(text), null)
  })
})

describe('harness: model endpoint adapter', () => {
  test('a remote endpoint is refused without explicit permission to use the network', () => {
    const options = { baseUrl: 'https://api.example.com/v1', model: 'm' }
    assert.throws(() => openAiCompatible(options), /allowNetwork/)
    assert.doesNotThrow(() => openAiCompatible({ ...options, allowNetwork: true }))
    assert.doesNotThrow(() => openAiCompatible({ baseUrl: 'http://127.0.0.1:1/v1', model: 'm' }))
  })

  test('the key goes in the header and never into the record', async () => {
    const sent = []
    const agent = openAiCompatible({
      baseUrl: 'http://localhost:9/v1/',
      model: 'asked-for',
      apiKey: SECRET,
      fetchImpl: async (url, init) => {
        sent.push({ url: String(url), init })
        return {
          ok: true,
          json: async () => ({
            model: 'answered-as',
            choices: [{ message: { content: '{"type":"submit"}' } }],
            usage: { prompt_tokens: 7, completion_tokens: 3 },
          }),
        }
      },
    })
    const episode = await run(agent, { secrets: [SECRET] })
    assert.equal(sent[0].url, 'http://localhost:9/v1/chat/completions')
    assert.equal(sent[0].init.redirect, 'error')
    assert.equal(sent[0].init.headers.authorization, `Bearer ${SECRET}`)
    assert.equal(episode.agent.meta.reportedModel, 'answered-as')
    assert.deepEqual(episode.tokens, { input: 7, output: 3 })
    assert.ok(!JSON.stringify(episode).includes(SECRET))
  })
})

describe('harness: command line', () => {
  const cli = (args, env = {}) =>
    execFileSync(process.execPath, ['scripts/agent-eval.mjs', ...args], {
      env: { ...process.env, ENV_EVAL_SECRET: '', ...env },
      stdio: 'pipe',
    })

  const runFolder = (name) => path.join('evals', 'runs', name)
  const readSummary = (name) => JSON.parse(fs.readFileSync(path.join(runFolder(name), 'summary.json'), 'utf8'))

  test('a held-out run needs a secret and records only a commitment to it', () => {
    const name = `test-held-out-${process.pid}`
    try {
      const args = ['--agent', 'reference', '--episodes', '2', '--levels', '1', '--split', 'held-out', '--name', name]
      assert.throws(() => cli(args), /ENV_EVAL_SECRET/)
      cli(args, { ENV_EVAL_SECRET: SECRET })
      const summary = readSummary(name)
      const lines = fs
        .readFileSync(path.join(runFolder(name), 'trajectories.jsonl'), 'utf8')
        .trim()
        .split('\n')
      assert.equal(summary.seeds, '1000000..1000001')
      assert.match(summary.secretCommitment, /^[0-9a-f]{16}$/)
      assert.equal(lines.length, 2)
      assert.equal(JSON.parse(lines[0]).success, true)
      assert.ok(!(lines.join('') + JSON.stringify(summary)).includes(SECRET))
    } finally {
      fs.rmSync(runFolder(name), { recursive: true, force: true })
    }
  })

  test('a model process is driven over JSON lines and never sees the secret', () => {
    const name = `test-process-${process.pid}`
    try {
      const args = ['--agent', 'stand-in', '--episodes', '2', '--levels', '1', '--split', 'held-out', '--name', name]
      cli(args, { ENV_EVAL_SECRET: SECRET })
      const summary = readSummary(name)
      assert.equal(summary.agent.kind, 'test-double')
      assert.equal(summary.agent.meta.sawSecret, false)
      assert.deepEqual(summary.agent.meta.argv, [])
      assert.equal(summary.agent.meta.received.maxNewTokens, 128)
      assert.equal(summary.cells[0].failures['submitted-without-editing'], 2)
    } finally {
      fs.rmSync(runFolder(name), { recursive: true, force: true })
    }
  })

  test('a timed out model process is replaced, so later episodes are unaffected', () => {
    const name = `test-stall-${process.pid}`
    const marker = path.resolve(`${runFolder(name)}.stalled`)
    try {
      fs.mkdirSync(path.dirname(marker), { recursive: true })
      const args = ['--agent', 'stand-in', '--episodes', '2', '--levels', '1', '--name', name, '--step-timeout', '2000']
      cli(args, { STAND_IN_STALL: marker })
      assert.deepEqual(readSummary(name).cells[0].terminations, { 'step-timeout': 1, submitted: 1 })
      assert.throws(() => cli(args), /already exists/)
      assert.equal(readSummary(name).cells[0].episodes, 2)
    } finally {
      fs.rmSync(runFolder(name), { recursive: true, force: true })
      fs.rmSync(marker, { force: true })
    }
  })

  test('flags that could reach outside their purpose are refused', () => {
    assert.throws(() => cli(['--agent', 'reference', '--name', 'a b']), /--name/)
    assert.throws(() => cli(['--agent', 'local', '--model', 'x;calc']), /unexpected characters/)
  })
})

describe('harness: what gets stored', () => {
  const key = 'sk-' + 'a1b2c3d4e5f6g7h8'
  const run = (agent) => runEpisode({ task, agent, seed: 1, level: 1 })
  const agent = (reply) => ({ kind: 'test-double', name: 'leaky', meta: { reportedModel: 'one' }, act: async () => reply })

  test('credentials are removed from parsed and direct actions alike', async () => {
    for (const reply of [{ action: { type: 'submit', debug: key } }, { text: JSON.stringify({ type: 'submit', debug: key }) }]) {
      const episode = await run(agent(reply))
      assert.ok(!JSON.stringify(episode).includes(key))
      assert.equal(episode.steps[0].action.type, 'submit')
    }
  })

  test('agent metadata is a snapshot of the episode', async () => {
    const subject = agent({ action: { type: 'submit' } })
    const episode = await run(subject)
    subject.meta.reportedModel = 'two'
    assert.equal(episode.agent.meta.reportedModel, 'one')
  })
})

import assert from 'node:assert/strict'
import fs from 'node:fs'
import { describe, test } from 'node:test'

import { INVALID_ACTION_REWARD, createEnv } from '../src/environments/reference-resolution/env.js'
import { evaluate } from '../src/environments/reference-resolution/evaluate.js'
import { parseInstruction, policies } from '../src/environments/reference-resolution/policies.js'
import { LEVELS, generateTask } from '../src/environments/reference-resolution/scene.js'
import { verify } from '../src/environments/reference-resolution/verifier.js'

const levels = [1, 2, 3]
const seeds = (n) => Array.from({ length: n }, (_, i) => i)

/**
 * A second oracle, written separately from `reference.js` and working from the instruction text
 * and the raw geometry. If the verifier and this disagree, one of them is wrong.
 */
function secondOracle(task) {
  const colours = { red: '#c0392b', green: '#27ae60', grey: '#8e8e8e' }
  const text = task.instruction.replace(/^Change the fill of /, '').replace(/ to \w+ \(#\w+\)\.$/, '')
  const parts = text.split(/ (right of|left of|below|above) /)
  const [, ordinal, colour] = /^the (.*?) ?(red|green|grey) element$/.exec(parts.at(-1))
  const rank = ordinal.startsWith('second') ? 2 : ordinal.startsWith('third') ? 3 : 1
  const pool = task.elements.filter((e) => e.fill === colours[colour])
  let current = pool.find((e) => pool.filter((o) => o.area > e.area).length === rank - 1)

  for (let i = parts.length - 3; i >= 0; i -= 2) {
    const [, extreme, shape] = /^the (\w+) (rect|circle)$/.exec(parts[i])
    const anchor = current
    const side = {
      'right of': (e) => e.x - anchor.x,
      'left of': (e) => anchor.x - e.x,
      below: (e) => e.y - anchor.y,
      above: (e) => anchor.y - e.y,
    }[parts[i + 1]]
    const value = {
      leftmost: (e) => -e.x, rightmost: (e) => e.x, topmost: (e) => -e.y,
      bottommost: (e) => e.y, largest: (e) => e.area, smallest: (e) => -e.area,
    }[extreme]
    const pool2 = task.elements.filter((e) => e !== anchor && e.shape === shape && side(e) > 0)
    current = pool2.reduce((best, e) => (value(e) > value(best) ? e : best))
  }
  return current.id
}

/** A fresh episode plus the answer, obtained the only legitimate way: from the task generator. */
function episode(seed = 11, level = 2) {
  const env = createEnv()
  const start = env.reset({ seed, level })
  const task = generateTask(seed, level)
  const targetId = secondOracle(task)
  const others = start.observation.document.map((e) => e.id).filter((id) => id !== targetId)
  return { env, start, task, targetId, others, fill: task.targetFill }
}

const run = (env, actions) => actions.reduce((_, action) => env.step(action), null)

describe('reference resolution: the task and its observation', () => {
  test('reset is a pure function of seed and level', () => {
    const a = createEnv().reset({ seed: 41, level: 3 })
    const b = createEnv().reset({ seed: 41, level: 3 })
    assert.deepEqual(a, b)
    assert.notDeepEqual(a, createEnv().reset({ seed: 42, level: 3 }))
    assert.notDeepEqual(a, createEnv().reset({ seed: 41, level: 2 }))
  })

  test('reset clears everything a previous episode did', () => {
    const { env, others, fill } = episode(5, 1)
    run(env, [{ type: 'set_fill', id: others[0], fill }, { type: 'submit' }])
    assert.deepEqual(env.reset({ seed: 5, level: 1 }), createEnv().reset({ seed: 5, level: 1 }))
  })

  test('the observation carries no geometry, no seed and no answer', () => {
    for (const level of levels) {
      const { observation, verification } = createEnv().reset({ seed: 1234567, level })
      assert.equal(verification, null)
      for (const element of observation.document) {
        assert.deepEqual(Object.keys(element).sort(), ['fill', 'geometry', 'id', 'shape'])
        assert.equal(element.geometry, '{{hidden}}')
      }
      assert.ok(!/1234567|targetId|"area"|"x"|"y"/.test(JSON.stringify(observation)))
    }
  })

  test('the target sits at no favoured position in the document', () => {
    const counts = Array(8).fill(0)
    for (const seed of seeds(4000)) {
      const task = generateTask(seed, 1)
      counts[task.elements.findIndex((e) => e.id === secondOracle(task))] += 1
    }
    for (const count of counts) assert.ok(count > 400 && count < 600, counts.join(','))
  })

  test('geometry has no ties and every stage of the chain offers a real choice', () => {
    for (const level of levels) {
      for (const seed of seeds(200)) {
        const { elements } = generateTask(seed, level)
        for (const key of ['x', 'y', 'area', 'id']) {
          assert.equal(new Set(elements.map((e) => e[key])).size, elements.length, `${level}/${seed}/${key}`)
        }
        assert.ok(!elements.some((e) => ['#2c6fa8', '#d4a017'].includes(e.fill)))
      }
    }
  })

  test('an impossible configuration is refused rather than half built', () => {
    const env = createEnv()
    for (const level of [0, 4, '__proto__', 'constructor', null]) {
      assert.throws(() => env.reset({ seed: 1, level }), RangeError, String(level))
    }
    for (const seed of [-1, 1.5, Number.NaN, 2 ** 32, '1', undefined]) {
      assert.throws(() => env.reset({ seed, level: 1 }), RangeError, String(seed))
    }
    assert.throws(() => createEnv().step({ type: 'submit' }), /reset/)
  })
})

describe('reference resolution: success and failure', () => {
  test('the correct edit, submitted, succeeds and pays once', () => {
    const { env, targetId, fill } = episode()
    const out = run(env, [{ type: 'set_fill', id: targetId, fill }, { type: 'submit' }])
    assert.equal(out.done, true)
    assert.equal(out.reward, 1)
    assert.deepEqual(out.verification, { success: true, failures: [] })
    const again = env.step({ type: 'submit' })
    assert.equal(again.reward, 0)
    assert.equal(again.observation.last.error, 'episode-over')
  })

  test('the wrong element fails', () => {
    const { env, others, fill } = episode()
    const out = run(env, [{ type: 'set_fill', id: others[0], fill }, { type: 'submit' }])
    assert.equal(out.reward, 0)
    assert.deepEqual(out.verification.failures.sort(), ['collateral-edit', 'target-not-edited'])
  })

  test('a partial solution fails: wrong colour, or nothing edited', () => {
    const wrong = episode()
    const out = run(wrong.env, [{ type: 'set_fill', id: wrong.targetId, fill: '#000000' }, { type: 'submit' }])
    assert.deepEqual(out.verification.failures, ['target-wrong-fill'])
    const nothing = episode().env.step({ type: 'submit' })
    assert.deepEqual(nothing.verification.failures, ['target-not-edited'])
  })

  test('the right edit plus any collateral edit fails', () => {
    const { env, targetId, others, fill } = episode()
    const out = run(env, [
      { type: 'set_fill', id: targetId, fill },
      { type: 'set_fill', id: others[0], fill: '#000000' },
      { type: 'submit' },
    ])
    assert.deepEqual(out.verification.failures, ['collateral-edit'])
  })

  test('painting everything with the requested colour fails', () => {
    for (const level of levels) {
      const { env, start, fill } = episode(3, level)
      const actions = start.observation.document.map((e) => ({ type: 'set_fill', id: e.id, fill }))
      const out = run(env, [...actions, { type: 'submit' }])
      assert.equal(out.verification.success, false)
      assert.equal(out.reward, 0)
    }
  })

  test('no wrong element can pass, on any of many seeds', () => {
    for (const level of levels) {
      for (const seed of seeds(60)) {
        for (const id of episode(seed, level).others) {
          const { env, fill } = episode(seed, level)
          assert.equal(run(env, [{ type: 'set_fill', id, fill }, { type: 'submit' }]).verification.success, false)
        }
      }
    }
  })

  test('the verifier agrees with a separately written oracle on many seeds', () => {
    for (const level of levels) {
      for (const seed of seeds(1500)) {
        const task = generateTask(seed, level)
        const solved = task.elements.map((e) =>
          e.id === secondOracle(task) ? { ...e, fill: task.targetFill } : { ...e },
        )
        assert.deepEqual(verify(task, solved, { submitted: true }).failures, [], `${level}/${seed}`)
      }
    }
  })

  test('a wrong edit that is put back does not spoil a correct document', () => {
    const { env, start, targetId, others, fill } = episode()
    const original = start.observation.document.find((e) => e.id === others[0]).fill
    const out = run(env, [
      { type: 'set_fill', id: others[0], fill },
      { type: 'set_fill', id: others[0], fill: original },
      { type: 'set_fill', id: targetId, fill },
      { type: 'submit' },
    ])
    assert.equal(out.verification.success, true)
  })

  test('the verifier rejects a document whose structure was tampered with', () => {
    const task = generateTask(9, 1)
    const good = task.elements.map((e) =>
      e.id === secondOracle(task) ? { ...e, fill: task.targetFill } : { ...e },
    )
    const tampered = [good.slice(1), [...good, good[0]], [...good].reverse(), null,
      good.map((e, i) => (i === 0 ? { ...e, shape: 'path' } : e))]
    for (const document of tampered) {
      assert.ok(verify(task, document, { submitted: true }).failures.includes('document-structure-changed'))
    }
  })
})

describe('reference resolution: limits and invalid actions', () => {
  test('every invalid action is penalised, costs a step and changes nothing else', () => {
    const { env, start, targetId } = episode()
    const bad = [
      [null, 'malformed-action'],
      ['submit', 'malformed-action'],
      [{ type: 'delete', id: targetId }, 'unknown-action'],
      [{ type: 'compare', a: targetId, b: targetId, by: 'x' }, 'same-element'],
      [{ type: 'compare', a: targetId, b: 'nope', by: 'x' }, 'unknown-element'],
      [{ type: 'compare', a: targetId, b: 'nope', by: '__proto__' }, 'unknown-comparison-key'],
      [{ type: 'set_fill', id: 'nope', fill: '#000000' }, 'unknown-element'],
      [{ type: 'set_fill', id: targetId, fill: 'url(#x)' }, 'invalid-fill'],
    ]
    bad.forEach(([action, error], i) => {
      const out = env.step(action)
      assert.equal(out.observation.last.error, error)
      assert.equal(out.reward, INVALID_ACTION_REWARD)
      assert.deepEqual(out.observation.document, start.observation.document)
      assert.equal(out.observation.comparisonsLeft, start.observation.comparisonsLeft)
      assert.equal(out.observation.stepsLeft, start.observation.stepsLeft - i - 1)
    })
  })

  test('a repeated comparison costs budget again', () => {
    const { env, targetId, others } = episode()
    const action = { type: 'compare', a: targetId, b: others[0], by: 'x' }
    const first = env.step(action)
    const second = env.step(action)
    assert.equal(second.observation.last.greater, first.observation.last.greater)
    assert.equal(second.observation.comparisonsLeft, first.observation.comparisonsLeft - 1)
  })

  test('the comparison budget is enforced', () => {
    const { env, targetId, others } = episode(2, 1)
    const action = { type: 'compare', a: targetId, b: others[0], by: 'area' }
    for (let i = 0; i < LEVELS[1].queryBudget; i += 1) assert.equal(env.step(action).observation.last.ok, true)
    const over = env.step(action)
    assert.equal(over.observation.last.error, 'comparison-budget-exhausted')
    assert.equal(over.reward, INVALID_ACTION_REWARD)
  })

  test('running out of steps ends the episode without success, even with the right edit', () => {
    const { env, targetId, fill } = episode(2, 1)
    let out = env.step({ type: 'set_fill', id: targetId, fill })
    while (!out.done) out = env.step({ type: 'set_fill', id: targetId, fill })
    assert.equal(out.observation.stepsLeft, 0)
    assert.deepEqual(out.verification, { success: false, failures: ['not-submitted'] })
    assert.equal(env.step({ type: 'submit' }).reward, 0)
  })

  test('the answer is revealed only after the episode ends', () => {
    const { env, targetId } = episode()
    assert.throws(() => env.reveal(), /after the episode/)
    env.step({ type: 'submit' })
    assert.equal(env.reveal().targetId, targetId)
  })
})

describe('reference resolution: policies and results', () => {
  test('no policy can read the ground truth or the verifier', () => {
    const source = fs.readFileSync('src/environments/reference-resolution/policies.js', 'utf8')
    const imports = [...source.matchAll(/from '([^']+)'/g)].map((m) => m[1])
    assert.deepEqual(imports, ['./constants.js', './scene.js'])
    assert.ok(!/generateTask|resolveTarget|reveal|verify/.test(source))
  })

  test('the reference solution solves every seed from observations alone, within budget', () => {
    for (const level of levels) {
      const env = createEnv()
      for (const seed of seeds(3000)) {
        const out = policies.reference(env, env.reset({ seed, level }), seed)
        assert.equal(out.verification.success, true, `${level}/${seed}`)
        assert.ok(env.usage().comparisons <= LEVELS[level].queryBudget)
      }
    }
  })

  test('the instruction parses back to the specification that produced it', () => {
    for (const level of levels) {
      for (const seed of seeds(300)) {
        const task = generateTask(seed, level)
        const { anchor, steps, fill } = parseInstruction(task.instruction)
        assert.deepEqual({ anchor, steps }, task.spec)
        assert.equal(fill, task.targetFill)
      }
    }
  })

  test('shortcuts that skip comparing stay far from solving it', () => {
    for (const { policy, successRate } of evaluate().results) {
      if (policy !== 'reference') assert.ok(successRate < 0.4, `${policy} ${successRate}`)
    }
  })

  test('the committed baseline results are exactly what the code produces', () => {
    const committed = JSON.parse(fs.readFileSync('src/environments/reference-resolution/baselines.json', 'utf8'))
    assert.deepEqual(evaluate(), committed)
  })
})

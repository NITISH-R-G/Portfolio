/**
 * Seeded task generation.
 *
 * A scene is a handful of shapes whose geometry the agent never sees. The instruction refers to
 * one of them by what it looks like when rendered ("the second largest red element"), and the
 * source the agent reads says nothing about size or position.
 *
 * Everything here is a pure function of `(seed, level)`. Ties are impossible by construction:
 * areas, x positions and y positions are each drawn without replacement.
 *
 * @module environments/reference-resolution/scene
 */

import { COLOURS, EXTREMES, ORDINALS, RELATIONS, SHAPES, TARGET_COLOURS } from './constants.js'
import { resolveTarget } from './reference.js'

/**
 * `queryBudget` is the reference solver's worst case for `n` elements, so every seed is solvable:
 * `2n` to find the k-th largest anchor (k is at most 3), plus `2n - 3` for each further hop
 * (one side test per element, then one comparison per surviving candidate). It stays well below
 * the roughly `3 * n * log2(n)` comparisons needed to order the whole scene on all three keys.
 */
export const LEVELS = Object.freeze({
  1: Object.freeze({ elements: 8, hops: 1, queryBudget: 16 }),
  2: Object.freeze({ elements: 12, hops: 2, queryBudget: 45 }),
  3: Object.freeze({ elements: 16, hops: 3, queryBudget: 90 }),
})

const MAX_ATTEMPTS = 2000

/** mulberry32: small, seedable, and identical in Node and every browser. */
export function createRng(seed) {
  let state = seed >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  next.int = (n) => Math.floor(next() * n)
  next.pick = (items) => items[next.int(items.length)]
  next.shuffle = (items) => {
    const out = [...items]
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = next.int(i + 1)
      ;[out[i], out[j]] = [out[j], out[i]]
    }
    return out
  }
  return next
}

const distinct = (rng, count, low, step, slots) =>
  rng.shuffle(Array.from({ length: slots }, (_, i) => low + i * step)).slice(0, count)

function drawElements(rng, count) {
  const areas = distinct(rng, count, 400, 120, 60)
  const xs = distinct(rng, count, 40, 20, 46)
  const ys = distinct(rng, count, 40, 20, 31)
  const ids = new Set()
  while (ids.size < count) ids.add(`e${(rng.int(0xffffff) + 0x1000000).toString(16).slice(1)}`)
  const fills = Object.values(COLOURS)
  return [...ids].map((id, i) => ({
    id,
    shape: rng.pick(SHAPES),
    fill: rng.pick(fills),
    area: areas[i],
    x: xs[i],
    y: ys[i],
  }))
}

function drawSpec(rng, hops) {
  const colours = Object.keys(COLOURS)
  const anchor = { rank: rng.int(ORDINALS.length) + 1, colour: rng.pick(colours) }
  const steps = []
  for (let i = 1; i < hops; i += 1) {
    steps.push({
      extreme: rng.pick(Object.keys(EXTREMES)),
      shape: rng.pick(SHAPES),
      relation: rng.pick(Object.keys(RELATIONS)),
    })
  }
  return { anchor, steps }
}

/** The instruction the agent reads. `parseInstruction` in `policies.js` is its inverse. */
export function describe(spec, targetColour) {
  let phrase = `the ${ORDINALS[spec.anchor.rank - 1]} ${spec.anchor.colour} element`
  for (const step of spec.steps) {
    phrase = `the ${step.extreme} ${step.shape} ${step.relation} ${phrase}`
  }
  return `Change the fill of ${phrase} to ${targetColour}.`
}

/**
 * @param {number} seed
 * @param {1|2|3} level
 */
export function generateTask(seed, level) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new RangeError(`seed must be an integer from 0 to 4294967295, got ${seed}`)
  }
  const config = Object.hasOwn(LEVELS, level) ? LEVELS[level] : undefined
  if (!config) throw new RangeError(`unknown level ${level}`)

  const rng = createRng((Math.imul(seed, 2654435761) ^ level) >>> 0)
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const elements = drawElements(rng, config.elements)
    const spec = drawSpec(rng, config.hops)
    // Rejected unless every stage of the chain has a real choice to make: a stage with one
    // candidate could be answered without looking.
    const resolution = resolveTarget(elements, spec)
    if (!resolution || resolution.candidateCounts.some((n, i) => n < (i === 0 ? spec.anchor.rank + 1 : 2))) continue

    const colourName = rng.pick(Object.keys(TARGET_COLOURS))
    return Object.freeze({
      level,
      elements: Object.freeze(rng.shuffle(elements).map((e) => Object.freeze(e))),
      spec,
      targetFill: TARGET_COLOURS[colourName],
      instruction: describe(spec, `${colourName} (${TARGET_COLOURS[colourName]})`),
      queryBudget: config.queryBudget,
      maxSteps: config.queryBudget + 8,
    })
  }
  throw new Error(`no unambiguous task for seed ${seed} at level ${level}`)
}

/**
 * The evaluation harness: run each policy over a fixed range of seeds at every level.
 *
 * The evaluation score is the success rate under the verifier, with a Wilson 95% interval.
 * Comparisons used are reported beside it. Reward is not part of the score.
 *
 * @module environments/reference-resolution/evaluate
 */

import { createEnv } from './env.js'
import { policies } from './policies.js'
import { LEVELS } from './scene.js'

export function wilson(successes, n, z = 1.959963984540054) {
  const p = successes / n
  const denominator = 1 + (z * z) / n
  const centre = (p + (z * z) / (2 * n)) / denominator
  const half = (z / denominator) * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))
  return [Math.max(0, centre - half), Math.min(1, centre + half)]
}

const round = (x) => Math.round(x * 10000) / 10000

export function evaluate({ episodes = 1000 } = {}) {
  const results = []
  for (const level of Object.keys(LEVELS).map(Number)) {
    for (const [name, policy] of Object.entries(policies)) {
      const env = createEnv()
      let successes = 0
      let total = 0
      let most = 0
      for (let seed = 0; seed < episodes; seed += 1) {
        const outcome = policy(env, env.reset({ seed, level }))
        if (outcome.verification.success) successes += 1
        const { comparisons } = env.usage()
        total += comparisons
        most = Math.max(most, comparisons)
      }
      results.push({
        level,
        policy: name,
        successRate: round(successes / episodes),
        wilson95: wilson(successes, episodes).map(round),
        meanComparisons: round(total / episodes),
        maxComparisons: most,
        comparisonBudget: LEVELS[level].queryBudget,
      })
    }
  }
  return {
    environment: 'reference-resolution',
    episodesPerCell: episodes,
    seeds: `0..${episodes - 1}`,
    results,
  }
}

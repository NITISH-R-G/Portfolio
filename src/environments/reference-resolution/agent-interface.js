/**
 * How a text-producing agent meets this environment: what it is told, what it may reply, and how
 * an unsuccessful episode is described. The harness in `../harness/` consumes this.
 *
 * Nothing here can see the task. The prompts are built from observations and the agent's own
 * history, and the failure categories from the recorded trajectory.
 *
 * @module environments/reference-resolution/agent-interface
 */

import { createEnv } from './env.js'

const RULES = `You edit one element of a drawing that you cannot see.
The document lists each element's id, shape and fill. Sizes and positions are hidden.
You can learn about them only by comparing two elements.
x grows to the right and y grows downward. "left of" means a smaller x, "right of" a larger x,
"above" a smaller y, "below" a larger y. "largest" and "smallest" refer to area.
Read a chain of references from the innermost element outward.`

const INTERACTIVE = `${RULES}

Each turn, reply with exactly one JSON object and nothing else. The actions are:
{"type":"compare","a":"<id>","b":"<id>","by":"x"|"y"|"area"}  answers with the id whose value is greater
{"type":"set_fill","id":"<id>","fill":"#rrggbb"}              changes one element
{"type":"submit"}                                             ends the task and checks the drawing

Comparisons and steps are limited. A rejected reply still costs a step.
You succeed only if you submit with the referred element changed to the requested colour and every
other element untouched.`

const SINGLE_SHOT = `${RULES}

You cannot compare anything. Reply with exactly one JSON object and nothing else:
{"id":"<id>","fill":"#rrggbb"}
naming the element the instruction refers to and its new colour.`

/** The first balanced `{...}` in `text`, parsed. */
export function firstJsonObject(text) {
  const start = text.indexOf('{')
  if (start < 0) return null
  let depth = 0
  let quoted = false
  for (let i = start; i < text.length; i += 1) {
    const c = text[i]
    if (quoted) {
      if (c === '\\') i += 1
      else if (c === '"') quoted = false
    } else if (c === '"') quoted = true
    else if (c === '{') depth += 1
    else if (c === '}') {
      depth -= 1
      if (depth === 0) {
        try {
          return JSON.parse(text.slice(start, i + 1))
        } catch {
          return null
        }
      }
    }
  }
  return null
}

function line({ action, result }, i) {
  const last = result.observation.last
  if (!last.ok) return `${i + 1}. ${JSON.stringify(action)} -> rejected: ${last.error}`
  if (last.type === 'compare') return `${i + 1}. compare ${last.a} ${last.b} by ${last.by} -> greater: ${last.greater}`
  return `${i + 1}. set_fill ${last.id} ${last.fill} -> done`
}

function turnPrompt(start, history, mode) {
  const now = history.at(-1)?.result.observation ?? start.observation
  const parts = [
    `Instruction: ${now.instruction}`,
    `Document:\n${now.document.map((e) => `${e.id} ${e.shape} ${e.fill}`).join('\n')}`,
  ]
  if (mode === 'interactive') {
    parts.push(`Comparisons left: ${now.comparisonsLeft}. Steps left: ${now.stepsLeft}.`)
    if (history.length) parts.push(`Your actions so far:\n${history.map(line).join('\n')}`)
    parts.push('Your next action:')
  } else {
    parts.push('Your answer:')
  }
  return parts.join('\n\n')
}

function parseReply(text, mode) {
  const object = firstJsonObject(text)
  if (!object) return { error: 'no-json-object' }
  if (mode === 'interactive') return { actions: [object] }
  return { actions: [{ type: 'set_fill', id: object.id, fill: object.fill }, { type: 'submit' }] }
}

/**
 * A description of an unsuccessful episode, from what was recorded. `category` is the first rule
 * that matches; `tags` note behaviour seen along the way. Neither claims to know why a model
 * did something.
 */
function categorize(episode) {
  const { steps, terminationReason, verification, comparisons, start } = episode
  const asked = steps.filter((s) => s.outcome?.ok && s.outcome.type === 'compare')
  const distinct = new Set(asked.map((s) => [...[s.outcome.a, s.outcome.b].sort(), s.outcome.by].join()))
  const edited = new Set(steps.filter((s) => s.outcome?.ok && s.outcome.type === 'set_fill').map((s) => s.outcome.id))
  const tags = [
    ...(episode.invalidActions ? ['invalid-actions'] : []),
    ...(distinct.size < asked.length ? ['repeated-comparisons'] : []),
    ...(steps.some((s) => s.outcome?.error === 'comparison-budget-exhausted') ? ['hit-comparison-budget'] : []),
  ]
  const as = (category) => ({ category, tags })

  if (terminationReason === 'agent-error') return as('infrastructure-error')
  if (terminationReason.endsWith('timeout')) return as('timeout')
  if (terminationReason === 'step-limit') {
    if (episode.invalidActions > steps.length / 2) return as('mostly-invalid-actions')
    if (asked.length - distinct.size > steps.length / 2) return as('repeated-unproductive-actions')
    if (start.comparisonsLeft > 0 && comparisons >= start.comparisonsLeft) return as('comparison-budget-exhausted')
    return as('never-submitted')
  }
  const failures = verification?.failures ?? []
  if (edited.size === 0) return as('submitted-without-editing')
  if (!failures.includes('target-not-edited')) {
    return as(failures.includes('collateral-edit') ? 'unauthorized-modification' : 'wrong-fill')
  }
  return as(comparisons === 0 ? 'wrong-target-without-comparing' : 'wrong-target-after-comparing')
}

export const referenceResolutionTask = Object.freeze({
  id: 'reference-resolution',
  createSession: createEnv,
  systemPrompt: (mode) => (mode === 'single-shot' ? SINGLE_SHOT : INTERACTIVE),
  turnPrompt,
  parseReply,
  categorize,
})

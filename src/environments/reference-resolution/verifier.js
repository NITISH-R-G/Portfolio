/**
 * The success verifier.
 *
 * It judges one thing, the final document, against one other, the task. It does not read the
 * action history, the reward, or anything the agent said. Success requires all of:
 *
 * 1. the episode ended because the agent submitted (running out of steps never succeeds);
 * 2. the referred element has exactly the requested fill;
 * 3. no other element changed, and none was added, removed, reordered or reshaped.
 *
 * What it deliberately does not judge: the route taken. An agent that edits the wrong element,
 * puts it back, and then edits the right one has produced the requested document.
 *
 * @module environments/reference-resolution/verifier
 */

import { resolveTarget } from './reference.js'

/**
 * @param {ReturnType<import('./scene.js').generateTask>} task
 * @param {{id: string, shape: string, fill: string}[]} finalDocument
 * @param {{submitted: boolean}} outcome
 */
export function verify(task, finalDocument, { submitted }) {
  const { id: targetId } = resolveTarget(task.elements, task.spec)
  const failures = []
  if (!submitted) failures.push('not-submitted')

  if (!Array.isArray(finalDocument) || finalDocument.length !== task.elements.length) {
    failures.push('document-structure-changed')
    return { success: false, targetId, failures }
  }

  task.elements.forEach((original, i) => {
    const final = finalDocument[i]
    if (final?.id !== original.id || final.shape !== original.shape) {
      failures.push('document-structure-changed')
    } else if (original.id === targetId) {
      if (final.fill !== task.targetFill) {
        failures.push(final.fill === original.fill ? 'target-not-edited' : 'target-wrong-fill')
      }
    } else if (final.fill !== original.fill) {
      failures.push('collateral-edit')
    }
  })

  const unique = [...new Set(failures)]
  return { success: unique.length === 0, targetId, failures: unique }
}

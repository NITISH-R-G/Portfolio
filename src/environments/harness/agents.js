/**
 * Agents the harness can drive.
 *
 * Only `openAiCompatible` and a subprocess (see `scripts/agent-eval.mjs`) talk to a model.
 * Everything under `testDoubles` exists to exercise the harness and is labelled `test-double`
 * in every record, so its numbers cannot be mistaken for a model's.
 *
 * @module environments/harness/agents
 */

/**
 * Wraps a synchronous scripted policy `(env, start)` as an agent. The policy is replayed over
 * the history on every turn and stopped at its first step that has no recorded result.
 */
export function fromPolicy(name, policy) {
  return {
    kind: 'policy',
    name,
    deterministic: true,
    meta: {},
    act({ start, history }) {
      const pending = Symbol('pending')
      let replayed = 0
      let next = null
      const env = {
        step(action) {
          if (replayed < history.length) return history[replayed++].result
          next = action
          throw pending
        },
      }
      try {
        policy(env, start)
      } catch (error) {
        if (error !== pending) throw error
      }
      return Promise.resolve({ action: next })
    },
  }
}

const double = (name, act) => ({ kind: 'test-double', name, deterministic: true, meta: {}, act })

export const testDoubles = Object.freeze({
  /** Never produces an action the environment can read. */
  malformed: () => double('double-malformed', async () => ({ text: 'I think the answer is the red one.' })),
  /** Asks the same question until something else stops it. */
  repeater: () =>
    double('double-repeater', async ({ start }) => {
      const [a, b] = start.observation.document
      return { text: JSON.stringify({ type: 'compare', a: a.id, b: b.id, by: 'x' }) }
    }),
  /** Submits at once without touching anything. */
  quitter: () => double('double-quitter', async () => ({ action: { type: 'submit' } })),
})

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])

/**
 * A chat model behind an OpenAI-compatible endpoint. A non-loopback endpoint is refused unless
 * `allowNetwork` is set, because calling one can cost money and sends the prompts off this machine.
 */
export function openAiCompatible({
  baseUrl,
  model,
  apiKey = '',
  allowNetwork = false,
  temperature = 0,
  maxTokens = 128,
  samplingSeed = 0,
  fetchImpl = fetch,
}) {
  let base = baseUrl
  while (base.endsWith('/')) base = base.slice(0, -1)
  const url = new URL(`${base}/chat/completions`)
  if (!LOOPBACK.has(url.hostname) && !allowNetwork) {
    throw new Error(`refusing to call ${url.hostname}: pass allowNetwork to send prompts off this machine`)
  }
  return {
    kind: 'model',
    name: model,
    deterministic: false,
    meta: { endpoint: url.origin, requestedModel: model, temperature, maxTokens, samplingSeed },
    async act({ system, prompt, signal }) {
      const response = await fetchImpl(url, {
        method: 'POST',
        signal,
        // A redirect could send the prompts somewhere the check above never saw.
        redirect: 'error',
        headers: { 'content-type': 'application/json', ...(apiKey && { authorization: `Bearer ${apiKey}` }) },
        body: JSON.stringify({
          model,
          temperature,
          max_tokens: maxTokens,
          seed: samplingSeed,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: prompt },
          ],
        }),
      })
      if (!response.ok) throw new Error(`model endpoint answered ${response.status}`)
      const body = await response.json()
      // The server's own name for what answered, which can differ from what was asked for.
      this.meta.reportedModel = body.model ?? null
      return {
        text: body.choices?.[0]?.message?.content ?? '',
        usage: { input: body.usage?.prompt_tokens ?? 0, output: body.usage?.completion_tokens ?? 0 },
      }
    },
  }
}

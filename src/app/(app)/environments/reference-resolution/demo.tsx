"use client"

/**
 * Drives the real environment in the browser. Every observation, reward and verdict on screen
 * is returned by `createEnv()`; this file only collects actions and draws what comes back.
 */
import { useState } from "react"
import { createEnv } from "@/environments/reference-resolution/env.js"
import { policies } from "@/environments/reference-resolution/policies.js"

import { Button } from "@/components/base/ui/button"

type Element = { id: string; shape: string; fill: string; geometry: string }

type StepResult = {
  observation: {
    instruction: string
    document: Element[]
    comparisonsLeft: number
    stepsLeft: number
    last: {
      ok: boolean
      error?: string
      type?: string
      a?: string
      b?: string
      by?: string
      greater?: string
      id?: string
      fill?: string
    } | null
  }
  reward: number
  done: boolean
  verification: { success: boolean; failures: string[] } | null
}

type Reveal = {
  elements: {
    id: string
    shape: string
    fill: string
    area: number
    x: number
    y: number
  }[]
  targetId: string
}

type Env = {
  reset(options: { seed: number; level: number }): StepResult
  step(action: unknown): StepResult
  reveal(): Reveal
}

type Episode = {
  env: Env
  seed: number
  level: number
  result: StepResult
  log: string[]
  total: number
  reveal: Reveal | null
}

const FILL_NAMES: Record<string, string> = {
  "#c0392b": "red",
  "#27ae60": "green",
  "#8e8e8e": "grey",
  "#2c6fa8": "blue",
  "#d4a017": "gold",
}

const START = { seed: 7, level: 2 }

function begin(seed: number, level: number): Episode {
  const env = createEnv() as unknown as Env
  const result = env.reset({ seed, level })
  return { env, seed, level, result, log: [], total: 0, reveal: null }
}

function describeStep(result: StepResult) {
  const last = result.observation.last
  if (!last) return ""
  if (!last.ok) return `rejected: ${last.error} (reward ${result.reward})`
  if (last.type === "compare")
    return `compare ${last.a} and ${last.b} by ${last.by}: ${last.greater} is greater`
  if (last.type === "set_fill") return `set_fill ${last.id} to ${last.fill}`
  return `submit (reward ${result.reward})`
}

function after(episode: Episode, results: StepResult[]): Episode {
  const result = results.at(-1)
  if (!result) return episode
  return {
    ...episode,
    result,
    log: [...episode.log, ...results.map(describeStep)],
    total: results.reduce((sum, r) => sum + r.reward, episode.total),
    reveal: result.done ? episode.env.reveal() : null,
  }
}

/** The same task, solved by the scripted reference policy, with every step it takes recorded. */
function solve(seed: number, level: number) {
  const episode = begin(seed, level)
  const results: StepResult[] = []
  const recorded: Env = {
    ...episode.env,
    step(action) {
      const result = episode.env.step(action)
      results.push(result)
      return result
    },
  }
  policies.reference(recorded as never, episode.result as never)
  return after(episode, results)
}

const FIELD =
  "h-9 rounded-lg border border-line bg-background px-2 font-mono text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"

function Select({
  label,
  value,
  onChange,
  options,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  options: [string, string][]
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-sm text-muted-foreground">
      {label}
      <select
        className={FIELD}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map(([option, text]) => (
          <option key={option} value={option}>
            {text}
          </option>
        ))}
      </select>
    </label>
  )
}

function Swatch({ fill }: { fill: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        aria-hidden
        className="size-3 rounded-sm border border-line"
        style={{ backgroundColor: fill }}
      />
      {FILL_NAMES[fill] ?? fill}
    </span>
  )
}

function Drawing({ reveal }: { reveal: Reveal }) {
  return (
    <svg
      viewBox="0 0 1000 700"
      className="w-full border border-line bg-white"
      role="img"
      aria-label={`The hidden scene. The referred element is ${reveal.targetId}, outlined.`}
    >
      {reveal.elements.map((e) => {
        const target = e.id === reveal.targetId
        const style = {
          fill: e.fill,
          stroke: target ? "#000" : "none",
          strokeWidth: 6,
          strokeDasharray: "12 8",
        }
        const side = Math.sqrt(e.area)
        const radius = Math.sqrt(e.area / Math.PI)
        return (
          <g key={e.id}>
            {e.shape === "rect" ? (
              <rect
                x={e.x - side / 2}
                y={e.y - side / 2}
                width={side}
                height={side}
                {...style}
              />
            ) : (
              <circle cx={e.x} cy={e.y} r={radius} {...style} />
            )}
            <text
              x={e.x}
              y={e.y + side / 2 + 22}
              textAnchor="middle"
              fontSize={18}
              fill="#333"
            >
              {e.id}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

export function ReferenceResolutionDemo() {
  const [episode, setEpisode] = useState(() => begin(START.seed, START.level))
  const [seed, setSeed] = useState(String(START.seed))
  const [level, setLevel] = useState(String(START.level))
  const [pick, setPick] = useState({ a: "", b: "", target: "", fill: "" })

  const { observation, done, verification } = episode.result
  const ids = observation.document.map((e) => e.id)
  const a = ids.includes(pick.a) ? pick.a : ids[0]
  const b = ids.includes(pick.b) ? pick.b : ids[1]
  const target = ids.includes(pick.target) ? pick.target : ids[0]
  const requested = /\((#[0-9a-f]{6})\)/.exec(observation.instruction)?.[1]
  const fill = pick.fill || requested || "#2c6fa8"

  const elementOptions: [string, string][] = observation.document.map((e) => [
    e.id,
    `${e.id} (${FILL_NAMES[e.fill] ?? e.fill} ${e.shape})`,
  ])

  const seedNumber = Number(seed)
  const seedValid =
    /^\d+$/.test(seed) &&
    Number.isInteger(seedNumber) &&
    seedNumber <= 0xffffffff

  const restart = (nextSeed: number, nextLevel = Number(level)) => {
    setSeed(String(nextSeed))
    setPick({ a: "", b: "", target: "", fill: "" })
    setEpisode(begin(nextSeed, nextLevel))
  }

  // The environment is stateful, so it is stepped here and never inside a state updater, which
  // React may run twice.
  const act = (action: unknown) => {
    const result = episode.env.step(action)
    setEpisode(after(episode, [result]))
  }

  return (
    <div className="space-y-6 p-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm text-muted-foreground">
          Seed
          <input
            className={`${FIELD} w-32`}
            inputMode="numeric"
            value={seed}
            aria-invalid={!seedValid}
            onChange={(event) => setSeed(event.target.value)}
          />
        </label>
        <Select
          label="Level"
          value={level}
          onChange={setLevel}
          options={[
            ["1", "1"],
            ["2", "2"],
            ["3", "3"],
          ]}
        />
        <Button disabled={!seedValid} onClick={() => restart(seedNumber)}>
          Reset
        </Button>
        <Button
          variant="outline"
          onClick={() => restart((episode.seed + 1) >>> 0)}
        >
          Next seed
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            setSeed(String(episode.seed))
            setLevel(String(episode.level))
            setEpisode(solve(episode.seed, episode.level))
          }}
        >
          Run reference solver
        </Button>
      </div>

      <div>
        <p className="text-sm text-muted-foreground">
          Instruction (seed {episode.seed}, level {episode.level})
        </p>
        <p className="font-medium text-balance">{observation.instruction}</p>
        <p className="mt-1 font-mono text-sm text-muted-foreground">
          comparisons left {observation.comparisonsLeft}, steps left{" "}
          {observation.stepsLeft}, total reward{" "}
          {Number(episode.total.toFixed(2))}
        </p>
      </div>

      <div
        className="max-h-72 overflow-auto border border-line"
        tabIndex={0}
        role="region"
        aria-label="Document the agent can see"
      >
        <table className="w-full text-left font-mono text-sm">
          <thead className="sticky top-0 bg-background">
            <tr className="border-b border-line">
              {["id", "shape", "fill", "geometry"].map((heading) => (
                <th key={heading} className="px-3 py-1.5 font-medium">
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {observation.document.map((e) => (
              <tr key={e.id} className="border-b border-dashed border-line">
                <td className="px-3 py-1">{e.id}</td>
                <td className="px-3 py-1">{e.shape}</td>
                <td className="px-3 py-1">
                  <Swatch fill={e.fill} />
                </td>
                <td className="px-3 py-1 text-muted-foreground">hidden</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <fieldset className="space-y-3" disabled={done}>
        <legend className="mb-2 font-medium">Act</legend>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select
            label="First element"
            value={a}
            onChange={(value) => setPick({ ...pick, a: value })}
            options={elementOptions}
          />
          <Select
            label="Second element"
            value={b}
            onChange={(value) => setPick({ ...pick, b: value })}
            options={elementOptions}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["x", "Which is further right?"],
              ["y", "Which is lower?"],
              ["area", "Which is larger?"],
            ] as const
          ).map(([by, text]) => (
            <Button
              key={by}
              variant="outline"
              disabled={done}
              onClick={() => act({ type: "compare", a, b, by })}
            >
              {text}
            </Button>
          ))}
        </div>
        <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[1fr_auto_auto_auto]">
          <Select
            label="Element to edit"
            value={target}
            onChange={(value) => setPick({ ...pick, target: value })}
            options={elementOptions}
          />
          <Select
            label="New fill"
            value={fill}
            onChange={(value) => setPick({ ...pick, fill: value })}
            options={Object.entries(FILL_NAMES)}
          />
          <Button
            variant="outline"
            disabled={done}
            onClick={() => act({ type: "set_fill", id: target, fill })}
          >
            Set fill
          </Button>
          <Button disabled={done} onClick={() => act({ type: "submit" })}>
            Submit
          </Button>
        </div>
      </fieldset>

      <div aria-live="polite">
        {verification && (
          <p className="font-medium">
            {verification.success
              ? "Verifier: success."
              : `Verifier: failed (${verification.failures.join(", ")}).`}
          </p>
        )}
        {!verification && episode.log.length > 0 && (
          <p className="font-mono text-sm">{episode.log.at(-1)}</p>
        )}
      </div>

      {episode.reveal && (
        <figure className="space-y-2">
          <Drawing reveal={episode.reveal} />
          <figcaption className="text-sm text-muted-foreground">
            The hidden values, shown only after the episode ends. The dashed
            outline marks the referred element ({episode.reveal.targetId}).
          </figcaption>
        </figure>
      )}

      {episode.log.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-medium">
            Action log ({episode.log.length})
          </summary>
          <ol
            className="mt-2 max-h-64 list-decimal overflow-auto pl-8 font-mono text-sm break-words text-muted-foreground"
            tabIndex={0}
          >
            {episode.log.map((line, index) => (
              <li key={index}>{line}</li>
            ))}
          </ol>
        </details>
      )}
    </div>
  )
}

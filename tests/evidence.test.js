import assert from 'node:assert/strict'
import fs from 'node:fs'
import { describe, test } from 'node:test'

import { formatEvidenceLinks, parseEvidenceLinks, rejectedEvidenceRows } from '../src/admin/evidence-links.js'
import { buildPortfolio } from '../src/core/generate/build.js'
import { REFERENCE_RESOLUTION_LINKS } from '../src/environments/reference-resolution/links.js'

const read = (file) => fs.readFileSync(file, 'utf8')
const manual = JSON.parse(read('src/data/manual.json'))
const overrides = JSON.parse(read('src/data/overrides.json'))
const evidence = manual.projects.flatMap((p) => p.links ?? [])

describe('evidence links in the admin', () => {
  test('survive a round trip', () => {
    const list = [{ label: 'Tests | unit', url: 'https://example.com/a?x=1' }]
    assert.deepEqual(parseEvidenceLinks(formatEvidenceLinks(list)), list)
  })

  test('keep a pipe inside a URL', () => {
    const list = [{ label: 'Source | tree', url: 'https://example.com/a|b' }]
    assert.deepEqual(parseEvidenceLinks(formatEvidenceLinks(list)), list)
  })

  test('name the rows that will not be saved', () => {
    assert.deepEqual(rejectedEvidenceRows('\nbad | javascript:alert(1)\nok | https://example.com/'), [
      'bad | javascript:alert(1)',
    ])
  })

  test('drop blank lines and unsafe schemes, and name an unlabelled link after its host', () => {
    assert.deepEqual(parseEvidenceLinks('\nbad | javascript:alert(1)\n| https://www.example.com/x\n'), [
      { label: 'example.com', url: 'https://www.example.com/x' },
    ])
    assert.deepEqual(parseEvidenceLinks(''), [])
    assert.equal(formatEvidenceLinks(undefined), '')
  })
})

describe('the admin preview controls', () => {
  const built = (overrides) =>
    buildPortfolio({
      config: { identity: { name: 'Ada' } },
      manual: { projects: [{ id: 'engine', name: 'Engine', liveUrl: 'https://example.com' }] },
      overrides,
    }).profile.projects[0]

  test('reach the built project', () => {
    const project = built({
      records: { projects: { engine: { preview: false, previewUrl: 'https://example.com/embed' } } },
    })
    assert.equal(project.preview, false)
    assert.equal(project.previewUrl, 'https://example.com/embed')
  })

  test('refuse an unsafe preview URL', () => {
    const project = built({ records: { projects: { engine: { previewUrl: 'javascript:alert(1)' } } } })
    assert.equal(project.previewUrl, undefined)
  })
})

describe('the curated content', () => {
  test('files linked in this and other repositories are pinned to a commit', () => {
    for (const { url } of [...evidence, ...REFERENCE_RESOLUTION_LINKS]) {
      assert.ok(url.startsWith('https://'), url)
      if (url.includes('/blob/')) assert.match(url, /\/blob\/[0-9a-f]{40}\//, url)
    }
  })

  test('evidence pointing at this repository names files that exist', () => {
    for (const { url } of [...evidence, ...REFERENCE_RESOLUTION_LINKS]) {
      const own = /NITISH-R-G\/Portfolio\/(?:blob|tree)\/[0-9a-f]{40}\/(.+)$/.exec(url)
      if (own) assert.ok(fs.existsSync(own[1]), own[1])
    }
  })

  test('the demo page and the project card pin the same evidence', () => {
    const card = manual.projects.find((p) => p.id === 'reference-resolution')
    for (const { label, url } of REFERENCE_RESOLUTION_LINKS) {
      assert.equal(card.links.find((link) => link.label === label)?.url, url, label)
    }
  })

  test('baseline results stay on the implementation that produced them', () => {
    const { url } = REFERENCE_RESOLUTION_LINKS.find((link) => link.label === 'Baseline results')
    assert.match(url, /\/blob\/a14fd455c8a1f5d3b752f89c136c0801287a0f4f\//)
  })

  test('withdrawn projects stay hidden and unmentioned', () => {
    assert.doesNotMatch(JSON.stringify(manual), /road\s?sos|intelli[- ]?credit/i)
    for (const id of ['github-roadsos', 'github-intelli-credit', 'github-intelli-credit-v1', 'github-intelli-credit-v2']) {
      assert.ok(overrides.hidden.projects.includes(id), id)
      assert.equal(overrides.records.projects[id], undefined, id)
    }
  })

  test('has no em dashes', () => {
    for (const file of ['src/data/manual.json', 'src/data/overrides.json', 'portfolio.config.js']) {
      const text = JSON.stringify(file.endsWith('.json') ? JSON.parse(read(file)) : read(file).match(/'[^'\n]*'/g))
      assert.ok(!text.includes('—'), file)
    }
  })

  test('every project the order pins is either curated here or imported', () => {
    const curated = new Set(manual.projects.map((p) => p.id))
    for (const id of overrides.order.projects) assert.ok(curated.has(id), id)
  })
})

describe('the stack', () => {
  const sources = [
    { id: 'github', profile: { skills: [{ name: 'Kotlin' }], projects: [{ name: 'App', technologies: ['mcp', 'Rust'] }] } },
  ]
  const names = (config) =>
    buildPortfolio({ config, sources, manual: { skills: [{ name: 'MCP' }] } }).profile.skills.map((s) => s.name)

  test('is the hand-written list when derivation is off, spelled as written', () => {
    assert.deepEqual(names({ skills: { derive: false } }), ['MCP'])
  })

  test('still grows from imported evidence by default', () => {
    assert.deepEqual(names({}).sort(), ['Kotlin', 'MCP', 'Rust'])
  })

  test('on this site is the approved list', () => {
    const approved =
      'Python, TypeScript, JavaScript, SQL, Java, React, Node.js, Tailwind CSS, Flutter, Android, LLM agents, Multi-agent systems, MCP, RAG, Embeddings, Evaluation sets, Claude API, Gemini, pytest, Vitest, GitHub Actions, Git, pandas, matplotlib, PyTorch, TensorFlow'
    assert.deepEqual(manual.skills.map((s) => s.name).sort(), approved.split(', ').sort())
    assert.match(read('portfolio.config.js'), /skills: \{\s*derive: false,/)
  })
})

/**
 * The demo page's summary and evidence links. Pinned to a commit that holds the
 * environment, so each link keeps pointing at the code the summary describes.
 *
 * @module environments/reference-resolution/links
 */

const REPO = 'https://github.com/NITISH-R-G/Portfolio'
const COMMIT = 'b9c116eefe52df02d43b5f55a786e79eec079ea2'
// The committed results stay on the commit that holds the implementation that produced them.
const BASELINE_COMMIT = 'a14fd455c8a1f5d3b752f89c136c0801287a0f4f'
const ENV = 'src/environments/reference-resolution'
const DIR = `${REPO}/blob/${COMMIT}/${ENV}`

export const REFERENCE_RESOLUTION_SUMMARY =
  'An agent gets an instruction that refers to a shape by how it looks, and a document that hides every size and position. It has to buy that information one comparison at a time, edit exactly one element and submit. A deterministic verifier checks the final document.'

export const REFERENCE_RESOLUTION_LINKS = Object.freeze([
  { label: 'Task and limitations', url: `${DIR}/README.md` },
  { label: 'Verifier', url: `${DIR}/verifier.js` },
  { label: 'Tests', url: `${REPO}/blob/${COMMIT}/tests/env-reference-resolution.test.js` },
  { label: 'Baseline results', url: `${REPO}/blob/${BASELINE_COMMIT}/${ENV}/baselines.json` },
])

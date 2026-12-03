/**
 * The demo page's summary and evidence links. Pinned to the commit that introduced the
 * environment, so each link keeps pointing at the code the summary describes.
 *
 * @module environments/reference-resolution/links
 */

const REPO = 'https://github.com/NITISH-R-G/Portfolio'
const COMMIT = '0675844561528a9411338b526d1aa8de18a11de8'
const DIR = `${REPO}/blob/${COMMIT}/src/environments/reference-resolution`

export const REFERENCE_RESOLUTION_SUMMARY =
  'An agent gets an instruction that refers to a shape by how it looks, and a document that hides every size and position. It has to buy that information one comparison at a time, edit exactly one element and submit. A deterministic verifier checks the final document.'

export const REFERENCE_RESOLUTION_LINKS = Object.freeze([
  { label: 'Task and limitations', url: `${DIR}/README.md` },
  { label: 'Verifier', url: `${DIR}/verifier.js` },
  { label: 'Tests', url: `${REPO}/blob/${COMMIT}/tests/env-reference-resolution.test.js` },
  { label: 'Baseline results', url: `${DIR}/baselines.json` },
])

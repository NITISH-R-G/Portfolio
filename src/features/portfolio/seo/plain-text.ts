/**
 * Plain text for the places that print Markdown literally: meta descriptions, social cards and
 * structured data. The page itself keeps rendering the Markdown.
 */

/** Whole sentences up to this length are kept; search and social previews cut longer text. */
export const META_DESCRIPTION_LIMIT = 200

/** A URL in a Markdown link, allowing one level of parentheses, as in Wikipedia addresses. */
const TARGET = String.raw`\((?:[^()\s]|\([^()\s]*\))*(?:\s+(?:"[^"]*"|'[^']*'|\([^()]*\)))?\s*\)`

const IMAGE = new RegExp(String.raw`!\[([^\]]*)\]${TARGET}`, "g")
const LINK = new RegExp(String.raw`\[((?:[^\[\]]|\[[^\[\]]*\])*)\]${TARGET}`, "g")

/** A reference definition line, `[id]: address "title"`. */
const DEFINITION = /^ {0,3}\[([^\]\n]+)\]:[ \t]*\S+(?:[ \t]+(?:["'(].*)?)?$/gm

/** Tags that separate words even when no space surrounds them. */
const BREAKING_TAG = /<\/?(?:br|p|div|li|ul|ol|h[1-6]|tr|td|th|table|blockquote|section|pre|hr)\b[^<>]*>/gi

/** A full stop after one of these does not end a sentence: initials, "U.S.", "Dr.", "e.g.". */
const ABBREVIATION = String.raw`\b(?:[A-Z]|Dr|Mr|Mrs|Ms|Prof|St|vs|e\.g|i\.e)\.`
/** Quotes and brackets that may close after a sentence's punctuation. */
const CLOSERS = String.raw`["'\u201d\u2019\)\]]*`
const SENTENCE_BREAK = new RegExp(
  String.raw`(?<=[.!?]${CLOSERS})(?<!${ABBREVIATION}${CLOSERS})\s+(?=[A-Z0-9"'\u201c\u2018(])`
)

const PLACEHOLDER = /\uE000(\d+)\uE000/g

/**
 * Code span contents are literal, so they sit out the Markdown and HTML replacements. As in
 * CommonMark, a span closes at the next backtick run of the same length, so a longer span may
 * hold shorter runs. A scan, because the equivalent pattern backtracks badly.
 */
function setCodeAside(markdown: string, code: string[]): string {
  // Text at even positions, backtick runs at odd ones.
  const parts = markdown.split(/(`+)/)
  let out = parts[0]
  let open = 1
  while (open < parts.length) {
    let close = open + 2
    while (close < parts.length && parts[close].length !== parts[open].length) close += 2
    if (close >= parts.length) {
      out += parts[open] + parts[open + 1]
      open += 2
      continue
    }
    let contents = parts.slice(open + 1, close).join("")
    // One space of padding lets a span start or end with a backtick.
    if (contents.startsWith(" ") && contents.endsWith(" ") && contents.trim()) {
      contents = contents.slice(1, -1)
    }
    out += `\uE000${code.push(contents) - 1}\uE000${parts[close + 1]}`
    open = close + 2
  }
  return out
}

export function toPlainText(markdown: string): string {
  const code: string[] = []
  const source = setCodeAside(String(markdown ?? ""), code)
  const labels = new Set(
    [...source.matchAll(DEFINITION)].map((match) => match[1].toLowerCase())
  )
  return (
    source
      .replace(DEFINITION, "")
      .replace(IMAGE, "$1")
      .replace(LINK, "$1")
      .replace(/\[([^[\]]+)\]\[[^[\]]*\]/g, "$1")
      // A shortcut reference is only a link when a definition names it; "[sic]" stays.
      .replace(/\[([^[\]]+)\]/g, (whole, label: string) =>
        labels.has(label.toLowerCase()) ? label : whole
      )
      .replace(/<(https?:\/\/[^>\s]+)>/g, "$1")
      .replace(BREAKING_TAG, " ")
      .replace(/<\/?[a-z][^<>]*>/gi, "")
      .replace(/^\s{0,3}(?:#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
      // Backticks left over had no matching run.
      .replaceAll("`", "")
      .replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, "$2")
      // Single markers only at word boundaries, so `snake_case_names` survive.
      .replace(/(?<![\w*])\*(?=\S)([^*\n]+?)(?<=\S)\*(?![\w*])/g, "$1")
      .replace(/(?<!\w)_(?=\S)([^_\n]+?)(?<=\S)_(?!\w)/g, "$1")
      .replace(PLACEHOLDER, (whole, index: string) => code[Number(index)] ?? whole)
      .replace(/\s+/g, " ")
      .trim()
  )
}

/**
 * As many whole sentences as fit. A first sentence longer than the limit is cut between words
 * and marked with an ellipsis.
 */
export function metaDescription(
  markdown: string,
  limit: number = META_DESCRIPTION_LIMIT
): string {
  const text = toPlainText(markdown)
  if (text.length <= limit) return text

  const sentences = text.split(SENTENCE_BREAK)
  let kept = ""
  for (const sentence of sentences) {
    const next = kept ? `${kept} ${sentence}` : sentence
    if (next.length > limit) break
    kept = next
  }
  if (kept) return kept

  const cut = text.slice(0, limit - 1)
  const space = cut.lastIndexOf(" ")
  let end = space > 0 ? space : cut.length
  // A loop, not an anchored pattern, which backtracks badly on long runs.
  while (end > 0 && " ,;:".includes(cut[end - 1])) end -= 1
  return `${cut.slice(0, end)}…`
}

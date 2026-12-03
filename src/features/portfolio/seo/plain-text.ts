/**
 * Plain text for the places that print Markdown literally: meta descriptions, social cards and
 * structured data. The page itself keeps rendering the Markdown.
 */

/** Whole sentences up to this length are kept; search and social previews cut longer text. */
export const META_DESCRIPTION_LIMIT = 200

/** A URL in a Markdown link, allowing one level of parentheses, as in Wikipedia addresses. */
const TARGET = String.raw`\((?:[^()\s]|\([^()\s]*\))*(?:\s+"[^"]*")?\)`

const IMAGE = new RegExp(String.raw`!\[([^\]]*)\]${TARGET}`, "g")
const LINK = new RegExp(String.raw`\[((?:[^\[\]]|\[[^\[\]]*\])*)\]${TARGET}`, "g")

export function toPlainText(markdown: string): string {
  return (
    String(markdown ?? "")
      .replace(IMAGE, "$1")
      .replace(LINK, "$1")
      .replace(/\[([^\]]+)\]\[[^\]]*\]/g, "$1")
      .replace(/<(https?:\/\/[^>\s]+)>/g, "$1")
      .replace(/<\/?[a-z][^<>]*>/gi, "")
      .replace(/^\s{0,3}(?:#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
      .replace(/`+([^`]+)`+/g, "$1")
      .replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, "$2")
      // Single markers only at word boundaries, so `snake_case_names` survive.
      .replace(/(?<![\w*])\*(?=\S)([^*\n]+?)(?<=\S)\*(?![\w*])/g, "$1")
      .replace(/(?<!\w)_(?=\S)([^_\n]+?)(?<=\S)_(?!\w)/g, "$1")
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

  // A full stop after a single capital is an initial or an abbreviation such as "B.S.".
  const sentences = text.split(/(?<=[.!?])(?<!\b[A-Z]\.)\s+(?=[A-Z0-9"(])/)
  let kept = ""
  for (const sentence of sentences) {
    const next = kept ? `${kept} ${sentence}` : sentence
    if (next.length > limit) break
    kept = next
  }
  if (kept) return kept

  const cut = text.slice(0, limit - 1)
  const space = cut.lastIndexOf(" ")
  return `${(space > 0 ? cut.slice(0, space) : cut).replace(/[\s,;:]+$/, "")}…`
}

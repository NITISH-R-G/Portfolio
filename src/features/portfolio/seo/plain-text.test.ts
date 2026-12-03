import { describe, expect, it } from "vitest"

import { metadata as demoMetadata } from "@/app/(app)/environments/reference-resolution/page"
import { personJsonLd } from "@/config/json-ld"
import { SITE_INFO } from "@/config/site"
import { SITE_CONFIG } from "@/features/portfolio/data/adapter"
import { USER } from "@/features/portfolio/data/user"
import {
  META_DESCRIPTION_LIMIT,
  metaDescription,
  toPlainText,
} from "@/features/portfolio/seo/plain-text"

/**
 * Metadata prints Markdown literally. The About summary gained links, and every link preview
 * then showed `[EV Grid Oracle](https://…)`.
 */

const MARKDOWN_SYNTAX = /\]\(|\]\[|\*\*|`|\n/

describe("toPlainText", () => {
  it("keeps the text of a link and drops its address", () => {
    expect(toPlainText("Start with [EV Grid Oracle](https://github.com/a/b) today.")).toBe(
      "Start with EV Grid Oracle today."
    )
    expect(toPlainText('[wiki](https://en.wikipedia.org/wiki/A_(b) "title") page')).toBe("wiki page")
    expect(toPlainText("![a chart](chart.png) and [a ref][1]")).toBe("a chart and a ref")
  })

  it("removes emphasis, code, headings, lists and tags", () => {
    expect(toPlainText("## Title\n\n- **bold** and *soft* and _also_ `code` <br>")).toBe(
      "Title bold and soft and also code"
    )
  })

  it("keeps the contents of code spans literally", () => {
    expect(toPlainText("I use `Array<T>`.")).toBe("I use Array<T>.")
    expect(toPlainText("Run `__init__` and `[a](b)` with <b>care</b>.")).toBe(
      "Run __init__ and [a](b) with care."
    )
    expect(toPlainText("[`code`](https://x.example) and ``two``")).toBe("code and two")
  })

  it("closes a code span only on a backtick run of the same length", () => {
    expect(toPlainText("Use ``a `<T>` b``.")).toBe("Use a `<T>` b.")
    expect(toPlainText("Type `` ` `` or ``` ``x`` ``` here.")).toBe("Type ` or ``x`` here.")
    expect(toPlainText("An unpaired ` mark with <b>tags</b> ``and more")).toBe(
      "An unpaired mark with tags and more"
    )
  })

  it("treats an escaped backtick as text, not as a code span delimiter", () => {
    expect(toPlainText("\\`**bold**\\`")).toBe("`bold`")
    expect(toPlainText("A \\\\`<b>` pair")).toBe("A \\\\<b> pair")
    expect(toPlainText("`a\\` stays")).toBe("a\\ stays")
  })

  it("opens no code span on a backtick inside an HTML tag", () => {
    expect(toPlainText('<span title="`">one</span> and <span title="`">two</span>.')).toBe(
      "one and two."
    )
    expect(toPlainText('`<span title="`"> end')).toBe('<span title=""> end')
  })

  it("reads past angle brackets inside quoted attributes", () => {
    expect(toPlainText('<span title="> `">one</span> and <span title="> `">two</span>.')).toBe(
      "one and two."
    )
    expect(toPlainText("one<br title='<>'>two <a title='>'>three</a>")).toBe("one two three")
  })

  it("accepts every form of link title", () => {
    expect(toPlainText("[a](https://x.example 'one') [b](https://x.example (two))")).toBe("a b")
  })

  it("resolves reference links and drops their definitions", () => {
    const markdown = 'See [the study][s] and [notes].\n\n[s]: https://x.example/s "Study"\n[notes]: <https://x.example/n>'
    expect(toPlainText(markdown)).toBe("See the study and notes.")
    expect(toPlainText(markdown.replace(/\n/g, "\r\n"))).toBe("See the study and notes.")
    expect(toPlainText("Read [a].\n\n[a]: https://x.example/a  ")).toBe("Read a.")
    expect(toPlainText("[Note]: this stays as written")).toBe("[Note]: this stays as written")
  })

  it("keeps words apart across breaking tags", () => {
    expect(toPlainText("one<br>two<p>three</p><p>four</p> <b>fi</b>ve")).toBe("one two three four five")
  })

  it("leaves ordinary punctuation and identifiers alone", () => {
    const text = "snake_case_name, FUTURE_DS_01, 2 * 3 * 4, a < b, #73 globally [sic]."
    expect(toPlainText(text)).toBe(text)
  })
})

describe("metaDescription", () => {
  it("keeps whole sentences up to the limit", () => {
    expect(metaDescription("One is here. Two is here. Three is here.", 26)).toBe(
      "One is here. Two is here."
    )
  })

  it("ends a sentence after a closing quote or bracket", () => {
    expect(metaDescription('A short intro. "Quoted text." Final details continue.', 30)).toBe(
      'A short intro. "Quoted text."'
    )
    expect(metaDescription("See it (here.) Final details continue.", 20)).toBe("See it (here.)")
    expect(metaDescription('Say "e.g." Python today. More follows here.', 26)).toBe(
      'Say "e.g." Python today.'
    )
  })

  it("does not end on an abbreviation", () => {
    expect(metaDescription("I study B.S. Data Science. More follows here.", 30)).toBe(
      "I study B.S. Data Science."
    )
  })

  it.each([
    "Work with Dr. Ada on engines.",
    "Based in the U.S. Midwest region.",
    "Many tools, e.g. Python and Git.",
  ])("keeps the abbreviation inside one sentence: %s", (sentence) => {
    expect(metaDescription(`${sentence} More follows here.`, sentence.length + 3)).toBe(sentence)
  })

  it("cuts an over-long first sentence between words", () => {
    expect(metaDescription("alpha beta gamma delta epsilon", 18)).toBe("alpha beta gamma…")
    expect(metaDescription("alpha beta, : gamma delta", 16)).toBe("alpha beta…")
  })

  it("stays quick on long runs of markup characters", () => {
    const started = Date.now()
    for (const run of ["[", "`", " ,", "[a](", "<a ", '<a "', "<p '"]) {
      metaDescription(`${run.repeat(5000)}x`)
    }
    expect(Date.now() - started).toBeLessThan(2000)
  })
})

describe("this site's metadata", () => {
  // The page description may be overridden in configuration; the Person node is the biography.
  const descriptions = [
    ["page, Open Graph, Twitter and manifest", SITE_INFO.description, SITE_CONFIG.site?.description || USER.bio],
    ["Person JSON-LD", (personJsonLd as unknown as { description: string }).description, USER.bio],
  ]

  it("keeps the demo page description concise", () => {
    expect(demoMetadata.description).toMatch(/hides every size and position\.$/)
    expect(demoMetadata.description!.length).toBeLessThanOrEqual(META_DESCRIPTION_LIMIT)
  })

  it.each(descriptions)("%s description is clean and concise", (_, description, source) => {
    expect(description).not.toMatch(MARKDOWN_SYNTAX)
    expect(description.length).toBeGreaterThan(0)
    expect(description.length).toBeLessThanOrEqual(META_DESCRIPTION_LIMIT)
    expect(toPlainText(source).startsWith(description.replace(/…$/, ""))).toBe(true)
  })

  it("leaves the visible About section as written", () => {
    expect(USER.about).toBe(USER.bio)
    expect(USER.about).toMatch(/\]\(https:/)
  })
})

import { describe, expect, it } from "vitest"

import { metadata as demoMetadata } from "@/app/(app)/environments/reference-resolution/page"
import { personJsonLd } from "@/config/json-ld"
import { SITE_INFO } from "@/config/site"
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
    for (const run of ["[", "`", " ,", "[a]("]) metaDescription(`${run.repeat(5000)}x`)
    expect(Date.now() - started).toBeLessThan(2000)
  })
})

describe("this site's metadata", () => {
  const descriptions = [
    ["page, Open Graph, Twitter and manifest", SITE_INFO.description],
    ["Person JSON-LD", (personJsonLd as unknown as { description: string }).description],
  ]

  it("keeps the demo page description concise", () => {
    expect(demoMetadata.description).toMatch(/hides every size and position\.$/)
    expect(demoMetadata.description!.length).toBeLessThanOrEqual(META_DESCRIPTION_LIMIT)
  })

  it.each(descriptions)("%s description is clean and concise", (_, description) => {
    expect(description).not.toMatch(MARKDOWN_SYNTAX)
    expect(description.length).toBeGreaterThan(0)
    expect(description.length).toBeLessThanOrEqual(META_DESCRIPTION_LIMIT)
    expect(toPlainText(USER.bio).startsWith(description.replace(/…$/, ""))).toBe(true)
  })

  it("leaves the visible About section as written", () => {
    expect(USER.about).toBe(USER.bio)
    expect(USER.about).toMatch(/\]\(https:/)
  })
})

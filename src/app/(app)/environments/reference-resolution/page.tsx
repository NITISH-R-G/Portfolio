import type { Metadata } from "next"
import Link from "next/link"

import {
  Panel,
  PanelContent,
  PanelHeader,
  PanelTitle,
} from "@/features/portfolio/components/panel"
import {
  REFERENCE_RESOLUTION_LINKS,
  REFERENCE_RESOLUTION_SUMMARY,
} from "@/environments/reference-resolution/links.js"
import { metaDescription } from "@/features/portfolio/seo/plain-text"

import { ReferenceResolutionDemo } from "./demo"

const title = "Reference resolution environment"

export const metadata: Metadata = {
  title,
  description: metaDescription(REFERENCE_RESOLUTION_SUMMARY),
  alternates: { canonical: "/environments/reference-resolution/" },
}

export default function ReferenceResolutionPage() {
  return (
    <div className="mx-auto md:max-w-3xl">
      <Panel>
        <PanelHeader>
          <PanelTitle asChild>
            <h1>{title}</h1>
          </PanelTitle>
        </PanelHeader>
        <PanelContent className="space-y-3">
          <p>{REFERENCE_RESOLUTION_SUMMARY}</p>
          <p className="text-muted-foreground">
            The environment below runs in your browser from the same modules the
            tests use. It is an independent project with a thin OpenEnv adapter, not
            a Gymnasium or HackerRank environment, and no language model has
            been evaluated on it yet.
          </p>
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {REFERENCE_RESOLUTION_LINKS.map((link) => (
              <li key={link.url}>
                <a
                  className="link-underline"
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {link.label}
                </a>
              </li>
            ))}
            <li>
              <Link className="link-underline" href="/">
                Back to the portfolio
              </Link>
            </li>
          </ul>
        </PanelContent>
      </Panel>

      <Panel>
        <PanelHeader>
          <PanelTitle>Try it</PanelTitle>
        </PanelHeader>
        <ReferenceResolutionDemo />
      </Panel>
    </div>
  )
}

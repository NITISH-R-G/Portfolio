import Image from "next/image"
import { addQueryParams } from "@/utils/url"
import { BoxIcon, InfinityIcon, LinkIcon } from "lucide-react"

import { UTM_PARAMS } from "@/config/site"
import { IconTile } from "@/components/ui/icon-tile"
import { Tag } from "@/components/ui/tag"
import {
  Collapsible,
  CollapsibleChevronsUpDownIcon,
} from "@/components/base/collapsible-animated"
import {
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/base/ui/collapsible"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/base/ui/tooltip"
import { ProjectPreview } from "./project-preview"

import type { Project } from "../../types/projects"

export function ProjectItem({
  className,
  project,
}: {
  className?: string
  project: Project
}) {
  const { start, end } = project.period
  const isOngoing = !end
  const isSinglePeriod = end === start

  return (
    <Collapsible className={className} defaultOpen={project.isExpanded}>
      <CollapsibleTrigger className="group/project flex w-full items-center text-left hover:bg-accent-muted">
        {project.logo ? (
          <Image
            src={project.logo}
            alt={project.title}
            width={32}
            height={32}
            quality={100}
            className="mx-4 flex size-6 shrink-0 grayscale select-none group-hover/project:grayscale-0"
            unoptimized
            aria-hidden
          />
        ) : (
          <IconTile className="mx-4">{project.icon ?? <BoxIcon />}</IconTile>
        )}

        <div className="flex flex-1 items-center gap-2 border-l border-dashed border-line p-4 pr-2">
          <div className="flex-1">
            <h3 className="mb-1 leading-snug font-medium text-balance">
              {project.title}
            </h3>

            <dl className="text-sm text-muted-foreground">
              <dt className="sr-only">{project.statusLabel ? "Status" : "Period"}</dt>
              <dd className="flex items-center gap-0.5">
                <span>{project.statusLabel ?? start}</span>
                {!project.statusLabel && !isSinglePeriod && (
                  <>
                    <span className="font-mono">–</span>
                    {isOngoing ? (
                      <InfinityIcon
                        className="size-4.5 translate-y-[0.5px]"
                        aria-label="Present"
                      />
                    ) : (
                      <span>{end}</span>
                    )}
                  </>
                )}
              </dd>
            </dl>
          </div>

          {project.link && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <a
                    className="relative flex size-6 shrink-0 items-center justify-center text-muted-foreground after:absolute after:-inset-2 hover:text-foreground"
                    href={addQueryParams(project.link, UTM_PARAMS)}
                    target="_blank"
                    rel="noopener"
                    aria-label="Open project"
                  >
                    <LinkIcon className="pointer-events-none size-4" />
                  </a>
                }
              />
              <TooltipContent>
                <p>Open project</p>
              </TooltipContent>
            </Tooltip>
          )}

          <div className="shrink-0 text-muted-foreground [&_svg]:size-4">
            <CollapsibleChevronsUpDownIcon duration={0.15} />
          </div>
        </div>
      </CollapsibleTrigger>

      <CollapsibleContent className="overflow-hidden">
        <div className="space-y-4 border-t border-line p-4">
          {/* The preview leads, because it is the thing a reader cannot get from a CV. */}
          {project.previewUrl && (
            <ProjectPreview
              url={project.previewUrl}
              title={project.title}
              screenshot={project.screenshot}
              embeddable={project.previewEmbeddable}
              blockedReason={project.previewBlockedReason}
            />
          )}

          {project.description && (
            <p className="text-sm text-pretty text-muted-foreground">
              {project.description}
            </p>
          )}

          {project.links && project.links.length > 0 && (
            <ul
              className="flex flex-wrap gap-x-4 gap-y-1 text-sm"
              aria-label={`Evidence for ${project.title}`}
            >
              {project.links.map((evidence) => (
                <li key={evidence.url}>
                  <a
                    className="link-underline"
                    href={evidence.url}
                    target="_blank"
                    rel="noopener"
                  >
                    {evidence.label}
                  </a>
                </li>
              ))}
            </ul>
          )}

          {project.skills.length > 0 && (
            <ul className="flex flex-wrap gap-1.5">
              {project.skills.map((skill, index) => (
                <li key={index} className="flex">
                  <Tag>{skill}</Tag>
                </li>
              ))}
            </ul>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

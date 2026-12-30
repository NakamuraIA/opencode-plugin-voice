import type { Context } from "@opencode/plugin/gui"
import { insertIntoDraftComposer } from "./draft-composer"

// Where a finished transcript should go. Open sessions keep the official
// composer API. Home and drafts have no session screen, so the visible draft
// composer is next, then a newly opened draft, then the clipboard.

export type TranscriptDestination = "session" | "draft-composer" | "new-draft" | "clipboard"

export interface DraftTarget {
  server: string
  directory: string
}

export function resolveDraftTarget(ctx: Context): DraftTarget | undefined {
  const ids = ctx.servers.list()
  const preferred = ids.includes("sidecar") ? "sidecar" : ids[0]
  if (!preferred) return undefined
  const server = ctx.servers.get(preferred)
  if (!server) return undefined

  try {
    const directory =
      server.data.location.default()?.directory ||
      server.data.project.list()[0]?.canonical ||
      ""
    if (!directory) return undefined
    return { server: preferred, directory }
  } catch {
    return undefined
  }
}

/**
 * Puts transcribed text where the user can review and send it. Never sends
 * the prompt. Open-session behavior stays `composer.insert` + `focus`.
 */
export async function deliverTranscript(ctx: Context, text: string): Promise<TranscriptDestination> {
  const screen = ctx.screen.current()
  if (screen) {
    screen.composer.insert(text)
    screen.composer.focus()
    return "session"
  }

  if (insertIntoDraftComposer(text)) return "draft-composer"

  const target = resolveDraftTarget(ctx)
  if (target) {
    ctx.layout.draft({ server: target.server, directory: target.directory, prompt: text })
    return "new-draft"
  }

  await ctx.system.copy(text)
  ctx.toast.show({ title: "Transcript copied — paste it into the composer" })
  return "clipboard"
}

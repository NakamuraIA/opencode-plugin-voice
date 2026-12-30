// Dictation delivery: open sessions keep composer.insert; Home/drafts write
// the visible draft editor, then fall back to a new draft or the clipboard.
import { JSDOM } from "jsdom"

const dom = new JSDOM("<!doctype html><html><body></body></html>", { pretendToBeVisual: true })
const { window } = dom

for (const key of ["window", "document", "HTMLElement", "InputEvent", "Node", "getComputedStyle"]) {
  globalThis[key] = window[key]
}
globalThis.getComputedStyle = window.getComputedStyle.bind(window)

const { deliverTranscript, resolveDraftTarget } = await import("../src/gui/dictation-delivery.ts")
const { findDraftComposerEditor, insertIntoDraftComposer } = await import("../src/gui/draft-composer.ts")

let fail = 0
const check = (name, cond, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`)
  if (!cond) fail++
}

function visible(element) {
  element.getBoundingClientRect = () => ({
    width: 320,
    height: 48,
    top: 400,
    bottom: 448,
    left: 0,
    right: 320,
    x: 0,
    y: 400,
    toJSON() {},
  })
}

function mountComposer({ text = "", editable = true } = {}) {
  document.body.innerHTML = `
    <form data-component="composer">
      <div data-component="composer-editor" role="textbox" contenteditable="${editable ? "true" : "false"}">${text}</div>
      <div data-slot="composer-actions"></div>
    </form>`
  const editor = document.querySelector('[data-component="composer-editor"]')
  visible(editor)
  return editor
}

function mockCtx({ screen, servers = [], server, draft, copy } = {}) {
  const calls = { insert: [], focus: 0, draft: [], copy: [], toast: [] }
  const ctx = {
    screen: { current: () => screen },
    layout: {
      draft: (input) => {
        calls.draft.push(input)
        draft?.(input)
      },
    },
    servers: {
      list: () => servers,
      get: (id) => (server && id === server.id ? server : undefined),
    },
    system: {
      copy: async (text) => {
        calls.copy.push(text)
        await copy?.(text)
      },
    },
    toast: {
      show: (options) => {
        calls.toast.push(options)
      },
    },
  }
  return { ctx, calls }
}

{
  const editor = mountComposer()
  check("finds the editor that owns the mic actions row", findDraftComposerEditor() === editor)
}

{
  const editor = mountComposer()
  const wrote = insertIntoDraftComposer("hello from home")
  check("writes a blank draft composer", wrote && editor.textContent.includes("hello from home"), editor.textContent)
}

{
  const editor = mountComposer({ text: "already typed" })
  const wrote = insertIntoDraftComposer(" plus dictation")
  check(
    "appends to an existing draft prompt",
    wrote && editor.textContent.includes("already typed") && editor.textContent.includes("plus dictation"),
    editor.textContent,
  )
}

{
  document.body.innerHTML = ""
  check("reports failure when no draft editor is on screen", insertIntoDraftComposer("lost") === false)
}

{
  const inserted = []
  const screen = {
    composer: {
      insert: (text) => inserted.push(text),
      focus: () => {},
    },
  }
  const { ctx, calls } = mockCtx({ screen, servers: ["sidecar"] })
  const destination = await deliverTranscript(ctx, "keep session path")
  check("open session still uses composer.insert", destination === "session" && inserted[0] === "keep session path")
  check("open session does not open a new draft", calls.draft.length === 0)
}

{
  mountComposer()
  const { ctx, calls } = mockCtx({ screen: undefined, servers: ["sidecar"] })
  const destination = await deliverTranscript(ctx, "first request")
  const editor = document.querySelector('[data-component="composer-editor"]')
  check("home/draft dictation lands in the draft composer", destination === "draft-composer")
  check("draft composer received the transcript", editor.textContent.includes("first request"), editor.textContent)
  check("draft insert does not auto-send or open another draft", calls.draft.length === 0)
}

{
  document.body.innerHTML = ""
  const server = {
    id: "sidecar",
    data: {
      location: { default: () => ({ directory: "/tmp/project" }) },
      project: { list: () => [{ canonical: "/tmp/other" }] },
    },
  }
  const { ctx, calls } = mockCtx({ screen: undefined, servers: ["sidecar"], server })
  check(
    "resolves sidecar directory for a new draft",
    resolveDraftTarget(ctx)?.directory === "/tmp/project",
  )
  const destination = await deliverTranscript(ctx, "open a draft")
  check("falls back to layout.draft when no composer is visible", destination === "new-draft")
  check(
    "new draft is filled with the transcript and not sent",
    calls.draft[0]?.prompt === "open a draft" && calls.draft[0]?.directory === "/tmp/project",
    JSON.stringify(calls.draft[0]),
  )
}

{
  document.body.innerHTML = ""
  const { ctx, calls } = mockCtx({ screen: undefined, servers: [] })
  const destination = await deliverTranscript(ctx, "keep the words")
  check("copies the transcript when nothing else can take it", destination === "clipboard" && calls.copy[0] === "keep the words")
  check("clipboard fallback tells the user", calls.toast[0]?.title?.includes("copied"))
}

process.exit(fail ? 1 : 0)

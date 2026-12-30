// Home and the new-session draft have a composer on screen, but OpenCode's
// GUI plugin API leaves `ctx.screen.current()` undefined there, so there is
// no official `composer.insert`. The draft prompt is still a contenteditable
// `[data-component="composer-editor"]` next to the same actions row the mic
// button already injects into. These helpers write that editor and fire the
// input event the host uses to sync its prompt store.

const ACTIONS_SELECTOR = '[data-slot="composer-actions"]'
const COMPOSER_SELECTOR = '[data-component="composer"]'
const EDITOR_SELECTOR = '[data-component="composer-editor"]'

function isEditable(element: Element | null): element is HTMLElement {
  if (!element || !(element instanceof HTMLElement)) return false
  if (element.isContentEditable) return true
  const value = element.getAttribute("contenteditable")
  return value === "" || value === "true" || value === "plaintext-only"
}

function isVisible(element: HTMLElement): boolean {
  const rect = element.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return false
  const style = window.getComputedStyle(element)
  return style.visibility !== "hidden" && style.display !== "none"
}

function editorText(editor: HTMLElement): string {
  return (editor.innerText ?? editor.textContent ?? "").replace(/\u200b/g, "")
}

function isBlank(editor: HTMLElement): boolean {
  return editorText(editor).replace(/\n/g, "").trim() === ""
}

/** The draft/Home composer editor, preferring the one that owns the mic button. */
export function findDraftComposerEditor(root: ParentNode = document): HTMLElement | null {
  const actions = root.querySelector(ACTIONS_SELECTOR)
  const owned = actions?.closest(COMPOSER_SELECTOR)?.querySelector(EDITOR_SELECTOR) ?? null
  if (isEditable(owned) && isVisible(owned)) return owned

  const editors = Array.from(root.querySelectorAll(EDITOR_SELECTOR)).filter(
    (element): element is HTMLElement => isEditable(element) && isVisible(element),
  )
  editors.sort((left, right) => right.getBoundingClientRect().bottom - left.getBoundingClientRect().bottom)
  return editors[0] ?? null
}

function placeCaretAtEnd(editor: HTMLElement): void {
  const selection = window.getSelection()
  if (!selection) return
  const range = document.createRange()
  range.selectNodeContents(editor)
  range.collapse(false)
  selection.removeAllRanges()
  selection.addRange(range)
}

function notifyInput(editor: HTMLElement, text: string): void {
  editor.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }))
}

/**
 * Inserts `text` into the visible draft composer, appending when the prompt
 * already has content. Returns false when no editor is on screen or the write
 * did not stick.
 */
export function insertIntoDraftComposer(text: string, root: ParentNode = document): boolean {
  const editor = findDraftComposerEditor(root)
  if (!editor || !editor.isConnected) return false

  const before = editorText(editor)
  editor.focus()
  placeCaretAtEnd(editor)

  let inserted = false
  try {
    inserted = document.execCommand("insertText", false, text)
  } catch {
    inserted = false
  }

  if (!inserted || !editorText(editor).includes(text.trim())) {
    if (isBlank(editor)) {
      editor.textContent = text
    } else {
      editor.appendChild(document.createTextNode(text))
    }
  }
  // The host rebuilds the prompt from the editor on `input`. Fire it even
  // after execCommand, in case that path mutated the DOM without notifying.
  notifyInput(editor, text)

  if (!editor.isConnected) return false
  const after = editorText(editor)
  const wrote = after.includes(text.trim()) || after.length > before.length
  if (wrote) editor.focus()
  return wrote
}

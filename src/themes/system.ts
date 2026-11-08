/**
 * The desktop's palette, forced onto any Codekin page (docs/SYSTEM-THEME.md).
 *
 * The desktop app injects this file (bundled by
 * desktop/scripts/build-theme-inject.mjs) into every window, before the
 * page's own scripts, together with `window.__CODEKIN_SYSTEM_THEME__`, and
 * dispatches `codekin:system-theme` after replacing the palette. It doesn't
 * need the page's cooperation: it overrides the color custom properties every
 * Codekin version reads, so a hosted location running an older server is
 * themed too. Whatever theme the page picked is painted over while a palette
 * is present.
 *
 * The palette uses the generator's theme format (scripts/generate-themes.mjs)
 * and gets the same ramp derivation and contrast floors as the built-ins.
 */

import { ensureContrast } from './color'
import { FAMILIES, SYNTAX_TOKENS, paletteVars, type Family, type PaletteDefinition, type ReferenceRamps, type Scheme, type SyntaxToken } from './derive'
import reference from './theme-reference.json'

export const SYSTEM_THEME_EVENT = 'codekin:system-theme'
const STYLE_ID = 'codekin-desktop-theme'

/**
 * Every scope that (re)defines color variables in some theme: the root, and
 * the transcript and sidebars, which Dark and Light retint locally.
 */
const SCOPES = [':root', '.terminal-area', '.app-left-sidebar', '.app-right-sidebar']

declare global {
  interface Window {
    __CODEKIN_SYSTEM_THEME__?: unknown
  }
}

export interface SystemPalette extends PaletteDefinition {
  name: string
}

const HEX = /^#[0-9a-fA-F]{6}$/
const isHex = (v: unknown): v is string => typeof v === 'string' && HEX.test(v)

/**
 * Validate a palette from the host. Returns null unless it has a scheme, 12
 * neutral steps and every intent key as #rrggbb; missing syntax colors are
 * filled from the keys and neutrals.
 */
export function parseSystemPalette(raw: unknown): SystemPalette | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const scheme = r.scheme === 'light' || r.scheme === 'dark' ? (r.scheme as Scheme) : null
  if (!scheme) return null
  const neutral = r.neutral
  if (!Array.isArray(neutral) || neutral.length !== 12 || !neutral.every(isHex)) return null
  const rawKeys = (r.keys ?? {}) as Record<string, unknown>
  const keys = {} as Record<Family, string>
  for (const f of FAMILIES) {
    if (!isHex(rawKeys[f])) return null
    keys[f] = rawKeys[f]
  }
  const fallback: Record<SyntaxToken, string> = {
    keyword: keys.secondary, builtin: keys.accent, function: keys.primary, string: keys.success,
    number: keys.warning, comment: neutral[4], variable: neutral[1], regexp: keys.error,
    meta: keys.secondary, selector: keys.accent, deletion: keys.error,
  }
  const rawSyntax = (r.syntax ?? {}) as Record<string, unknown>
  const syntax = {} as Record<SyntaxToken, string>
  for (const t of SYNTAX_TOKENS) {
    const v = rawSyntax[t]
    syntax[t] = isHex(v) ? v : fallback[t]
  }
  const name = typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 40) : 'System'
  return { name, scheme, neutral: meetFloors(neutral.map(h => h.toLowerCase())), keys, syntax }
}

/**
 * The text and edge steps, moved just far enough from the page and surface
 * to clear the floors every built-in theme is held to
 * (docs/THEME-SELECTOR-SPEC.md §6): a soft desktop theme stays readable.
 */
export function meetFloors(neutral: string[]): string[] {
  const out = [...neutral]
  const page = out[11]
  const surface = out[10]
  const clear = (step: number, ratio: number) => {
    out[step - 1] = ensureContrast(ensureContrast(out[step - 1], surface, ratio), page, ratio)
  }
  clear(2, 7) // ink
  clear(1, 7) // the strongest ink stays at least as strong
  clear(4, 4.5) // ink-muted
  clear(5, 4.5) // ink-faint
  out[8] = ensureContrast(out[8], surface, 1.2) // edge
  out[7] = ensureContrast(out[7], surface, 1.4) // edge-strong
  return out
}

/** The palette's custom properties as name → value. */
export function systemPaletteVars(palette: SystemPalette): Record<string, string> {
  return Object.fromEntries(paletteVars(reference as ReferenceRamps, palette).filter(e => e !== null))
}

/** The override stylesheet: every variable, `!important`, on every scope that defines colors. */
export function systemPaletteCss(palette: SystemPalette): string {
  const vars = systemPaletteVars(palette)
  const body = Object.entries(vars).map(([k, v]) => `  ${k}: ${v} !important;`).join('\n')
  return `${SCOPES.join(',\n')} {\n${body}\n  color-scheme: ${palette.scheme};\n}\n`
}

/**
 * Follow the host's palette in this document: install the override, keep
 * `data-scheme` (the polarity rules) on the palette's scheme even when the
 * page's own theme code sets it, and give the page its own choice back when
 * the palette goes away.
 */
export function followSystemPalette(win: Window): void {
  const doc = win.document
  const root = doc.documentElement
  let forced: Scheme | null = null
  let pageScheme = root.dataset.scheme

  const style = doc.createElement('style')
  style.id = STYLE_ID

  function apply() {
    const palette = parseSystemPalette(win.__CODEKIN_SYSTEM_THEME__)
    if (!palette) {
      style.remove()
      if (forced && pageScheme) root.dataset.scheme = pageScheme
      forced = null
      return
    }
    const css = systemPaletteCss(palette)
    if (style.textContent !== css) style.textContent = css
    // At document start there is no <head> yet; <html> takes the element and !important wins regardless of order.
    if (!style.isConnected) (doc.head ?? root).appendChild(style)
    forced = palette.scheme
    if (root.dataset.scheme !== forced) root.dataset.scheme = forced
    doc.querySelector('meta[name="theme-color"]')?.setAttribute('content', palette.neutral[11])
  }

  new MutationObserver(() => {
    const now = root.dataset.scheme
    if (!forced || now === forced) return
    pageScheme = now
    root.dataset.scheme = forced
  }).observe(root, { attributes: true, attributeFilter: ['data-scheme'] })

  win.addEventListener(SYSTEM_THEME_EVENT, apply)
  apply()
}

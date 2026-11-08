/**
 * The System theme: a palette handed to the page by its host — the desktop
 * app, which reads it from a file the desktop environment writes (e.g. an
 * Omarchy theme template) and updates it when the desktop theme changes.
 *
 * The host sets `window.__CODEKIN_SYSTEM_THEME__` (before any page script
 * runs) and dispatches `codekin:system-theme` on `window` after replacing it.
 * The palette uses the generator's theme format (scripts/generate-themes.mjs),
 * so it gets the same ramps and contrast floors as the built-in themes.
 * docs/SYSTEM-THEME.md describes the file format.
 */

import { FAMILIES, SYNTAX_TOKENS, paletteRule, type Family, type PaletteDefinition, type Scheme, type SyntaxToken, type ReferenceRamps } from './derive'
import { ensureContrast } from './color'
import reference from './theme-reference.json'

export const SYSTEM_THEME_EVENT = 'codekin:system-theme'
const STYLE_ID = 'codekin-system-theme'

declare global {
  interface Window {
    __CODEKIN_SYSTEM_THEME__?: unknown
  }
}

export interface SystemPalette extends PaletteDefinition {
  /** Shown in the theme picker; "System" when absent. */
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

let cachedRaw: unknown
let cached: SystemPalette | null = null

/** The host's palette, or null outside the desktop app or when it has none. */
export function getSystemPalette(): SystemPalette | null {
  const raw = typeof window === 'undefined' ? undefined : window.__CODEKIN_SYSTEM_THEME__
  if (raw !== cachedRaw) {
    cachedRaw = raw
    cached = parseSystemPalette(raw)
  }
  return cached
}

/** Re-render when the host replaces the palette. */
export function subscribeSystemPalette(listener: () => void): () => void {
  window.addEventListener(SYSTEM_THEME_EVENT, listener)
  return () => { window.removeEventListener(SYSTEM_THEME_EVENT, listener) }
}

/** The CSS rule for `[data-theme="system"]`. */
export function systemPaletteCss(palette: SystemPalette): string {
  return paletteRule(reference as ReferenceRamps, '[data-theme="system"]', palette)
}

/** Install (or replace) the System theme's stylesheet. */
export function installSystemPalette(palette: SystemPalette): void {
  let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null
  if (!style) {
    style = document.createElement('style')
    style.id = STYLE_ID
    document.head.appendChild(style)
  }
  const css = systemPaletteCss(palette)
  if (style.textContent !== css) style.textContent = css
  // theme-init.js sets the neutrals inline before first paint; the stylesheet owns them now.
  for (let i = 1; i <= 12; i++) document.documentElement.style.removeProperty(`--color-neutral-${i}`)
}

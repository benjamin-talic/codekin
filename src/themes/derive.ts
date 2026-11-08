/**
 * Palette derivation shared by the build-time generator
 * (scripts/generate-themes.mjs → src/themes/palettes.css) and the runtime
 * System theme (src/themes/system.ts): a theme definition — 12 neutral steps,
 * one key color per intent family, syntax colors — becomes the full set of
 * CSS custom properties the components read.
 *
 * Kept to erasable TypeScript with no JSON imports so Node can run it
 * directly with type stripping; callers pass the reference ramps in.
 */

import { ensureContrast, hexToOklch, oklchToHex } from './color.ts'

export const FAMILIES = ['primary', 'secondary', 'accent', 'error', 'warning', 'success'] as const
export const SYNTAX_TOKENS = ['keyword', 'builtin', 'function', 'string', 'number', 'comment', 'variable', 'regexp', 'meta', 'selector', 'deletion'] as const

export type Family = typeof FAMILIES[number]
export type SyntaxToken = typeof SYNTAX_TOKENS[number]
export type Scheme = 'dark' | 'light'

/** Lightness/chroma profiles per scheme and family: { dark: { primary: [12 hex] }, light: … }. */
export type ReferenceRamps = Record<Scheme, Record<Family, string[]>>

export interface PaletteDefinition {
  scheme: Scheme
  /** 12 steps, strongest ink first, the page last — in both schemes. */
  neutral: string[]
  keys: Record<Family, string>
  syntax: Record<SyntaxToken, string>
  minContrast?: { syntax?: number }
}

/** Step whose lightness is pinned to the key color (text-*-5 is the common text step). */
const ANCHOR = 5

/**
 * A 12-step ramp with the key's hue and chroma. Lightness follows the
 * reference ramp, shifted so the anchor step lands on the key's lightness;
 * the shift tapers to zero at steps 1 and 12, which keep the reference's
 * extremes (the tints and shades components pair against page and ink).
 */
export function deriveRamp(reference: ReferenceRamps, family: Family, scheme: Scheme, key: string): string[] {
  const ref = Array.from({ length: 12 }, (_, i) => hexToOklch(reference[scheme][family][i]))
  const k = hexToOklch(key)
  const refPeak = Math.max(...ref.map(s => s.c))
  const shift = k.l - ref[ANCHOR - 1].l
  return ref.map((s, i) => {
    const step = i + 1
    const weight = step <= ANCHOR ? (step - 1) / (ANCHOR - 1) : (12 - step) / (12 - ANCHOR)
    return oklchToHex({ l: s.l + shift * weight, c: s.c * (k.c / refPeak), h: k.h })
  })
}

/** Every custom property of a theme, as [name, value] pairs in a stable order (blank-line groups marked by null). */
export function paletteVars(reference: ReferenceRamps, theme: PaletteDefinition): ([string, string] | null)[] {
  if (theme.neutral.length !== 12) throw new Error('neutral ramp needs 12 steps')
  const out: ([string, string] | null)[] = []
  theme.neutral.forEach((hex, i) => out.push([`--color-neutral-${i + 1}`, hex]))
  const page = theme.neutral[11]
  for (const family of FAMILIES) {
    out.push(null)
    // Step 5 is the usual text step (links, status text), so the key must
    // read on the page; darken/lighten it just enough when it doesn't.
    const key = ensureContrast(theme.keys[family], page, 4.5)
    deriveRamp(reference, family, theme.scheme, key).forEach((hex, i) => out.push([`--color-${family}-${i + 1}`, hex]))
  }
  // Code blocks sit on neutral-11 (dark) or neutral-10 (light); see .hljs in index.css.
  const codeBg = theme.neutral[theme.scheme === 'dark' ? 10 : 9]
  const floor = theme.minContrast?.syntax ?? 4.5
  out.push(null)
  for (const token of SYNTAX_TOKENS) {
    out.push([`--syntax-${token}`, ensureContrast(theme.syntax[token], codeBg, floor)])
  }
  out.push(['--syntax-deletion-bg', 'color-mix(in srgb, var(--syntax-deletion) 10%, transparent)'])
  return out
}

/** One `selector { … }` rule for a theme, indented like palettes.css. */
export function paletteRule(reference: ReferenceRamps, selector: string, theme: PaletteDefinition): string {
  const lines = [`${selector} {`]
  for (const entry of paletteVars(reference, theme)) lines.push(entry ? `  ${entry[0]}: ${entry[1]};` : '')
  lines.push('}')
  return lines.join('\n')
}

// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { contrast } from './color'
import { extractBlock, parseVars, resolveVar } from './cssVars'
import { SYSTEM_THEME_EVENT, followSystemPalette, parseSystemPalette, systemPaletteVars, type SystemPalette } from './system'

const root = resolve(__dirname, '../..')
const read = (path: string) => readFileSync(resolve(root, path), 'utf8')
const indexCss = read('src/index.css')
const base = parseVars(extractBlock(indexCss, '@theme'))
const lightScheme = parseVars(extractBlock(indexCss, '[data-scheme="light"]'))

/** Omarchy's template substitution: `{{ key }}` and `{{ mix a b N% }}` (omarchy-theme-set-templates). */
function renderOmarchy(template: string, colors: Record<string, string>): string {
  const channel = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16)
  const mix = (a: string, b: string, t: number) =>
    '#' + [0, 1, 2].map(i => Math.round(channel(a, i) * (1 - t) + channel(b, i) * t).toString(16).padStart(2, '0')).join('')
  return template
    .replace(/\{\{\s*mix (\w+) (\w+) (\d+)%\s*\}\}/g, (_, a: string, b: string, n: string) => mix(colors[a], colors[b], Number(n) / 100))
    .replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => colors[k])
}

const TEMPLATE = read('desktop/linux/omarchy/codekin.json.tpl')

/** Stock Omarchy themes that are hard on contrast (soft light themes, a low-contrast dark one). */
const OMARCHY: Record<string, Record<string, string>> = {
  'rose-pine': { mode: 'light', accent: '#56949f', background: '#faf4ed', foreground: '#575279', dark_foreground: '#9893a5', bright_foreground: '#575279', red: '#b4637a', yellow: '#ea9d34', orange: '#cf8057', green: '#286983', cyan: '#d7827e', blue: '#56949f', magenta: '#907aa9' },
  'catppuccin-latte': { mode: 'light', accent: '#1e66f5', background: '#eff1f5', foreground: '#4c4f69', dark_foreground: '#9ca0b0', bright_foreground: '#4c4f69', red: '#d20f39', yellow: '#df8e1d', orange: '#d84e2b', green: '#40a02b', cyan: '#179299', blue: '#1e66f5', magenta: '#ea76cb' },
  everforest: { mode: 'dark', accent: '#7fbbb3', background: '#2d353b', foreground: '#d3c6aa', dark_foreground: '#4f585e', bright_foreground: '#d3c6aa', red: '#e67e80', yellow: '#dbbc7f', orange: '#e09d7f', green: '#a7c080', cyan: '#83c092', blue: '#7fbbb3', magenta: '#d699b6' },
}

const palettes = Object.entries(OMARCHY).map(([id, colors]) => {
  const palette = parseSystemPalette(JSON.parse(renderOmarchy(TEMPLATE, colors)))
  if (!palette) throw new Error(`${id}: template output was rejected`)
  return [id, palette] as const
})

function tokens(palette: SystemPalette) {
  // The override is !important, so it beats every theme's own declarations.
  const own = systemPaletteVars(palette)
  const scopes = palette.scheme === 'light' ? [own, lightScheme, base] : [own, base]
  return (token: string) => resolveVar(`--color-${token}`, scopes)
}

describe('parseSystemPalette', () => {
  const valid = {
    scheme: 'dark',
    neutral: ['#ffffff', '#eeeeee', '#dddddd', '#bbbbbb', '#999999', '#777777', '#555555', '#444444', '#333333', '#222222', '#181818', '#101010'],
    keys: { primary: '#ff6a2b', secondary: '#cf95a4', accent: '#45b5c9', error: '#ff5555', warning: '#ffb000', success: '#3ddc84' },
  }

  it('accepts a palette without syntax colors and fills them from the keys', () => {
    const p = parseSystemPalette(valid)
    expect(p?.name).toBe('System')
    expect(p?.syntax.string).toBe('#3ddc84')
    expect(p?.syntax.comment).toBe(p?.neutral[4])
  })

  it('rejects anything that is not a complete palette of #rrggbb colors', () => {
    expect(parseSystemPalette(null)).toBeNull()
    expect(parseSystemPalette('dark')).toBeNull()
    expect(parseSystemPalette({ ...valid, scheme: 'dim' })).toBeNull()
    expect(parseSystemPalette({ ...valid, neutral: valid.neutral.slice(1) })).toBeNull()
    expect(parseSystemPalette({ ...valid, neutral: [...valid.neutral.slice(1), 'red'] })).toBeNull()
    expect(parseSystemPalette({ ...valid, keys: { ...valid.keys, error: undefined } })).toBeNull()
    expect(parseSystemPalette({ ...valid, keys: { ...valid.keys, accent: 'url(x)' } })).toBeNull()
  })

  it('ignores bad syntax colors and keeps the name short', () => {
    const p = parseSystemPalette({ ...valid, name: 'x'.repeat(100), syntax: { keyword: '#123456', string: '}' } })
    expect(p?.syntax.keyword).toBe('#123456')
    expect(p?.syntax.string).toBe('#3ddc84')
    expect(p?.name).toHaveLength(40)
  })
})

/* The floors every built-in theme meets (themes.test.ts, docs/THEME-SELECTOR-SPEC.md §6). */
describe('Omarchy template meets the contrast floors', () => {
  const pairs = [
    ['ink', 'page', 7], ['ink', 'surface', 7],
    ['ink-muted', 'page', 4.5], ['ink-muted', 'surface', 4.5],
    ['ink-faint', 'page', 4.5], ['ink-faint', 'surface', 4.5],
    ['on-primary-fill', 'primary-fill', 4.5],
    ['accent-5', 'page', 4.5],
    ['edge', 'surface', 1.2], ['edge-strong', 'surface', 1.4],
    ['focus', 'page', 3],
  ] as const

  for (const [id, palette] of palettes) {
    const color = tokens(palette)
    it.each(pairs)(`${id}: %s on %s`, (fg, bg, floor) => {
      expect(contrast(color(fg), color(bg))).toBeGreaterThanOrEqual(floor)
    })
    it(`${id}: syntax tokens on the code background`, () => {
      const vars = systemPaletteVars(palette)
      const codeBg = palette.neutral[palette.scheme === 'dark' ? 10 : 9]
      for (const [name, value] of Object.entries(vars).filter(([k]) => k.startsWith('--syntax-') && k !== '--syntax-deletion-bg')) {
        expect(contrast(value, codeBg), name).toBeGreaterThanOrEqual(4.5)
      }
    })
  }
})

describe('followSystemPalette', () => {
  const root = document.documentElement
  const style = () => document.getElementById('codekin-desktop-theme')
  const settle = () => new Promise(r => setTimeout(r, 0))
  const set = (id: keyof typeof OMARCHY | null) => {
    window.__CODEKIN_SYSTEM_THEME__ = id ? JSON.parse(renderOmarchy(TEMPLATE, OMARCHY[id])) : null
    window.dispatchEvent(new Event(SYSTEM_THEME_EVENT))
  }

  afterEach(() => {
    set(null)
    style()?.remove()
  })

  it('overrides every color scope with !important and forces the scheme', async () => {
    root.dataset.theme = 'gruvbox'
    root.dataset.scheme = 'dark'
    window.__CODEKIN_SYSTEM_THEME__ = JSON.parse(renderOmarchy(TEMPLATE, OMARCHY['rose-pine']))
    followSystemPalette(window)
    const css = style()?.textContent ?? ''
    expect(css).toMatch(/^:root,\n\.terminal-area,\n\.app-left-sidebar,\n\.app-right-sidebar \{/)
    expect(css).toContain(`--color-neutral-12: ${palettes[0][1].neutral[11]} !important;`)
    expect(css).toContain('--syntax-keyword:')
    expect(root.dataset.scheme).toBe('light')
    // The page's own theme code sets its scheme back: the palette's wins.
    root.dataset.scheme = 'dark'
    await settle()
    expect(root.dataset.scheme).toBe('light')
    expect(root.dataset.theme).toBe('gruvbox')

    set('everforest')
    expect(style()?.textContent).toContain('--color-neutral-12: #2d353b !important;')
    expect(root.dataset.scheme).toBe('dark')

    // No palette: the override goes and the page gets its own scheme back.
    root.dataset.scheme = 'light'
    await settle()
    set(null)
    expect(style()).toBeNull()
    expect(root.dataset.scheme).toBe('light')
  })

  it('does nothing without a valid palette', () => {
    window.__CODEKIN_SYSTEM_THEME__ = { scheme: 'dark', neutral: [] }
    root.dataset.scheme = 'dark'
    followSystemPalette(window)
    expect(style()).toBeNull()
    expect(root.dataset.scheme).toBe('dark')
  })
})

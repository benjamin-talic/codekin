/** The committed theme-inject.js must match its source (src/themes/system-inject.ts). */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { OUTPUT, buildThemeInject } from './build-theme-inject.mjs'

describe('theme-inject.js', () => {
  it('is up to date: run node desktop/scripts/build-theme-inject.mjs', async () => {
    expect(readFileSync(OUTPUT, 'utf-8')).toBe(await buildThemeInject())
  })
})

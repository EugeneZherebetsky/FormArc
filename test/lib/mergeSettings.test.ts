import { describe, expect, it } from 'vitest'
import { cleanSettings } from '../../src/lib/backup'
import { mergeSettings } from '../../src/lib/sync'
import { DEFAULT_SETTINGS } from '../../src/lib/types'

const at = (updatedAt: number | undefined, restOffset: number) => ({ ...DEFAULT_SETTINGS, updatedAt, restOffset })

describe('mergeSettings', () => {
  it('keeps a newer local change made while offline', () => {
    expect(mergeSettings(at(200, 15), at(100, 0))).toEqual({ settings: at(200, 15), localIsNewer: true })
  })

  it('keeps the server copy when it is newer or the times match', () => {
    expect(mergeSettings(at(100, 15), at(200, 0)).settings.restOffset).toBe(0)
    expect(mergeSettings(at(100, 15), at(100, 0)).localIsNewer).toBe(false)
  })

  it('keeps the server copy when neither side has a change time', () => {
    expect(mergeSettings(at(undefined, 15), at(undefined, 0)).settings.restOffset).toBe(0)
  })

  it('uploads local settings when the server has none', () => {
    expect(mergeSettings(at(undefined, 15), null).localIsNewer).toBe(true)
  })

  it('keeps the change time through validation', () => {
    expect(cleanSettings({ updatedAt: 123 }).updatedAt).toBe(123)
    expect(cleanSettings({ updatedAt: 'x' }).updatedAt).toBeUndefined()
  })
})

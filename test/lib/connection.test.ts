import { describe, expect, it } from 'vitest'
import { ApiError, isConnectionError } from '../../src/lib/sync'

describe('isConnectionError', () => {
  it('separates a lost connection from an answer by the server', () => {
    expect(isConnectionError(new TypeError('Failed to fetch'))).toBe(true)
    expect(isConnectionError(new ApiError(502, 'Bad gateway'))).toBe(true)
    // A public Wi-Fi sign-in page answers 200 with HTML.
    expect(isConnectionError(new ApiError(200, 'Not JSON'))).toBe(true)
    expect(isConnectionError(new ApiError(401, 'Sign in'))).toBe(false)
    expect(isConnectionError(new ApiError(400, 'Invalid'))).toBe(false)
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { isDevMode } from './types'

// #504 O3：开发形态判定——DEV 恒真；生产里 developer/admin 恒真、user 默认隐藏、?dev=1 显式开启。
describe('isDevMode', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/')
    vi.unstubAllEnvs()
  })

  it('treats the dev server / test environment as always dev', () => {
    expect(isDevMode({ role: 'user' })).toBe(true)
    expect(isDevMode(null)).toBe(true)
  })

  it('hides developer controls for a user identity in a production build', () => {
    vi.stubEnv('DEV', false)
    expect(isDevMode({ role: 'user' })).toBe(false)
    expect(isDevMode(null)).toBe(false)
  })

  it('keeps controls for developer and admin roles in a production build', () => {
    vi.stubEnv('DEV', false)
    expect(isDevMode({ role: 'developer' })).toBe(true)
    expect(isDevMode({ role: 'admin' })).toBe(true)
  })

  it('honors the ?dev=1 acceptance override in a production build', () => {
    vi.stubEnv('DEV', false)
    window.history.replaceState(null, '', '/?dev=1')
    expect(isDevMode({ role: 'user' })).toBe(true)
  })
})

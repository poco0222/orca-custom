import { describe, expect, it } from 'vitest'
import {
  bindHostIsNetworkExposed,
  resolveOrcadBindHost
} from '../orcad-lifecycle/orcad-bind-address'
import { getServeOptionValidationError } from './serve-option-validation'

const BASE_RUNTIME_OPTIONS = {
  noPairing: false,
  recipeJson: false,
  projectRoot: null
} as const

describe('runtime serve options', () => {
  it('keeps expanded IPv6 and IPv4-mapped loopback binds local for runtime pairing', () => {
    for (const bind of [
      '127.0.0.1',
      '127.5.5.5',
      '::1',
      '0:0:0:0:0:0:0:1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      'localhost'
    ]) {
      expect(getServeOptionValidationError({ ...BASE_RUNTIME_OPTIONS, bind })).toBeNull()
      expect(bindHostIsNetworkExposed(resolveOrcadBindHost(bind))).toBe(false)
    }
  })

  it('refuses desktop control without a runtime pairing and conflicting public access flags', () => {
    expect(
      getServeOptionValidationError({
        ...BASE_RUNTIME_OPTIONS,
        noPairing: true,
        grantDesktopControl: true
      })
    ).toContain('--grant-desktop-control')
    expect(
      getServeOptionValidationError({
        ...BASE_RUNTIME_OPTIONS,
        allowPublic: true,
        refusePublic: true
      })
    ).toContain('--refuse-public')
  })

  it('accepts pinned network interface binds, wildcards, and omitted --bind', () => {
    for (const bind of [
      undefined,
      null,
      '0.0.0.0',
      '::',
      '192.168.1.10',
      '100.64.0.1',
      'fd7a:115c:a1e0::1'
    ]) {
      expect(getServeOptionValidationError({ ...BASE_RUNTIME_OPTIONS, bind })).toBeNull()
    }
  })
})

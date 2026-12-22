// @vitest-environment happy-dom

import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { getDefaultSettings } from '../../../../../shared/orca-profiles/constants'
import {
  bumpProviderRuntimeSessionGeneration,
  getEnvironmentRuntimeContextKey,
  resetProviderRuntimeSessionGenerationForTests
} from '@/runtime/hosts/observations/provider-runtime-context'
import { useAppStore } from '@/store'
import { useGitHubTaskSourceStatus } from './use-github-task-source-status'

const answer = (installed: boolean, authenticated: boolean) => ({
  git: { installed: true },
  gh: { installed, authenticated }
})

beforeEach(() => {
  useAppStore.setState({
    settings: { ...getDefaultSettings('/tmp/fixture-home'), activeRuntimeEnvironmentId: 'devbox' },
    preflightStatus: answer(true, true),
    preflightStatusChecked: true,
    preflightStatusLoading: false,
    preflightStatusError: null,
    preflightStatusContextKey: getEnvironmentRuntimeContextKey('devbox')
  })
})

afterEach(() => {
  cleanup()
  resetProviderRuntimeSessionGenerationForTests()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

const read = () => renderHook(() => useGitHubTaskSourceStatus()).result

it.each([
  [true, true, 'ready'],
  [true, false, 'connect-required'],
  [false, false, 'connect-required']
] as const)('reads gh installed=%s signed in=%s as %s', (installed, authenticated, expected) => {
  useAppStore.setState({ preflightStatus: answer(installed, authenticated) })
  expect(read().current).toBe(expected)
})

it('never shows another host’s answer', () => {
  useAppStore.setState({ preflightStatusContextKey: getEnvironmentRuntimeContextKey('other') })
  expect(read().current).toBe('checking')
})

it('drops an answer from before the server reconnected', () => {
  const status = read()
  expect(status.current).toBe('ready')
  act(() => void bumpProviderRuntimeSessionGeneration())
  expect(status.current).toBe('checking')
})

it('does not trust a kept answer after a failed check', () => {
  useAppStore.setState({ preflightStatusError: 'offline' })
  expect(read().current).toBe('unavailable')
  act(() => useAppStore.setState({ preflightStatusLoading: true }))
  expect(read().current).toBe('checking')
})

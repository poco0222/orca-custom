import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { lstatSync, mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { file, read } from './policy.mjs'

export function selectTests(diff, paths) {
  const isTest = (name) => /\.test\.[cm]?[jt]sx?$/.test(name)
  const expected = []
  const tests = []
  const records = diff.split('\0')
  assert.equal(records.pop(), '')
  for (let i = 0; i < records.length; i += 2) {
    const status = records[i]
    const name = records[i + 1]
    if (!isTest(name)) {
      continue
    }
    expected.push(name)
    const stat = lstatSync(file('.', name), { throwIfNoEntry: false })
    if (status === 'D') {
      assert.equal(stat, undefined, name)
      console.log('Deleted test:', name)
    } else {
      assert(['A', 'M'].includes(status) && stat?.isFile(), name)
      tests.push(name)
    }
  }
  assert.deepEqual(paths.filter(isTest), expected.sort())
  assert(tests.length, 'No custom tests')
  return tests
}

export function checkResults(tests, report) {
  assert.equal(report.success, true)
  assert.deepEqual(
    report.testResults.map((r) => r.name).sort(),
    tests.map((name) => resolve(name)).sort()
  )
  for (const result of report.testResults) {
    const states = result.assertionResults.map((a) => a.status)
    assert(
      result.status === 'passed' &&
        states.includes('passed') &&
        states.every((s) => ['passed', 'pending', 'skipped', 'todo'].includes(s)),
      result.name
    )
    console.log(
      result.name,
      'passed:',
      states.filter((s) => s === 'passed').length,
      'skipped/todo:',
      states.filter((s) => s !== 'passed').length
    )
  }
}

if (import.meta.main) {
  const base = '5ab18171c12851e0b51cde5a23745be43c55a80e'
  const diff = execFileSync(
    'git',
    ['diff', '--no-renames', '--name-status', '-z', base, 'HEAD', '--'],
    { encoding: 'utf8' }
  )
  const tests = selectTests(diff, JSON.parse(read('config/orca-custom/paths.json')))
  using dir = mkdtempDisposableSync(join(tmpdir(), 'custom-tests-'))
  const output = join(dir.path, 'results.json')
  execFileSync(
    'pnpm',
    ['test', ...tests, '--maxWorkers=2', '--reporter=json', `--outputFile=${output}`],
    { stdio: 'inherit' }
  )
  checkResults(tests, JSON.parse(read(output)))
}

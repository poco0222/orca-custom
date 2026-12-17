import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { parse } from 'yaml'
import { file, read } from './policy.mjs'

const base = '5ab18171c12851e0b51cde5a23745be43c55a80e'
assert.equal(read('config/orca-custom/update.mjs').match(/^const base = '(.+)'$/m)?.[1], base)
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' })
git('merge-base', '--is-ancestor', base, 'HEAD')
const diff = git('diff', '--raw', '--no-renames', '-z', base, 'HEAD').split('\0')
const names = []
for (let i = 0; i < diff.length - 1; i += 2) {
  const [mode, next, , , status] = diff[i].slice(1).split(' ')
  const name = diff[i + 1]
  assert(!name.toLowerCase().split('/').includes('.tmp'), name)
  const path = file('.', name, status === 'D')
  names.push(name)
  if (status === 'D') {
    assert(['100644', '100755'].includes(mode) && next === '000000', name)
    assert.equal(lstatSync(path, { throwIfNoEntry: false }), undefined, name)
    continue
  }
  assert(
    status === 'A'
      ? next === '100644'
      : status === 'M' && next === mode && ['100644', '100755'].includes(mode),
    `Cannot replay ${name}`
  )
  const content = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(path))
  assert(!content.includes('\0'), name)
}
assert.equal(new Set(names.map((name) => name.toLowerCase())).size, names.length)
assert.deepEqual(JSON.parse(read('config/orca-custom/paths.json')), names.sort())

const workflows = readdirSync('.github/workflows')
assert(workflows.includes('orca-custom-pr.yml'))
for (const name of workflows) {
  if (!/\.ya?ml$/.test(name)) {
    continue
  }
  const { on } = parse(read(`.github/workflows/${name}`))
  const events = typeof on === 'string' ? [on] : Array.isArray(on) ? on : Object.keys(on)
  assert(!events.includes('pull_request_target'), name)
  if (name === 'orca-custom-pr.yml') {
    assert.deepEqual(on, { pull_request: { branches: ['custom'] } })
  } else if (events.includes('pull_request')) {
    assert.deepEqual(on.pull_request?.['branches-ignore'], ['custom'], name)
  }
}

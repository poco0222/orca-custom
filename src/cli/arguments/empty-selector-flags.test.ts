import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ORCA_AGENT_SESSION_ID_ENV } from '../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { dispatch } from '../dispatch/dispatch'
import { RuntimeClient } from '../runtime/client'
import { REPEATED_FLAG_SEPARATOR } from './args'

function clientWithSpy() {
  const client = new RuntimeClient('/tmp/orca-unused', 1_000, null, null)
  const call = vi.spyOn(client, 'call').mockImplementation(async () => ({
    id: 'req-1',
    ok: true,
    _meta: { runtimeId: 'rt' },
    result: {}
  }))
  vi.spyOn(console, 'log').mockImplementation(() => {})
  return { client, call }
}

const MIXED_FILES = `report.txt${REPEATED_FLAG_SEPARATOR}`

describe('empty selector flags', () => {
  beforeEach(() => vi.stubEnv(ORCA_AGENT_SESSION_ID_ENV, undefined))
  afterEach(() => vi.unstubAllEnvs())

  it.each([
    ['orchestration task-create', 'parent', ['orchestration', 'task-create'], [['spec', 'x']]],
    [
      'orchestration task-create',
      'parent',
      ['orchestration', 'task-create'],
      [['spec', 'x']],
      '   '
    ],
    ['orchestration task-create', 'deps', ['orchestration', 'task-create'], [['spec', 'x']]],
    ['orchestration task-create', 'run', ['orchestration', 'task-create'], [['spec', 'x']]],
    ['orchestration task-list', 'run', ['orchestration', 'task-list'], []],
    ['orchestration task-list', 'status', ['orchestration', 'task-list'], []],
    ['orchestration task-update', 'id', ['orchestration', 'task-update'], [['note', 'x']]],
    ['orchestration check', 'run', ['orchestration', 'check'], []],
    ['orchestration check', 'run', ['orchestration', 'check'], [], '   '],
    ['orchestration check', 'ack', ['orchestration', 'check'], []],
    ['orchestration check', 'ack', ['orchestration', 'check'], [], '   '],
    ['orchestration check', 'types', ['orchestration', 'check'], []],
    ['orchestration check', 'types', ['orchestration', 'check'], [], '   '],
    ['orchestration check', 'terminal', ['orchestration', 'check'], [], '   '],
    // A whitespace-only --question passed the server's presence check and delivered a blank question.
    ['orchestration ask', 'question', ['orchestration', 'ask'], [['from', 'term_1']]],
    ['orchestration ask', 'question', ['orchestration', 'ask'], [['from', 'term_1']], '   '],
    ['orchestration worker-start', 'task', ['orchestration', 'worker-start'], [['spec', 'x']]],
    ['orchestration worker-start', 'deps', ['orchestration', 'worker-start'], [['spec', 'x']]],
    ['orchestration worker-start', 'run', ['orchestration', 'worker-start'], [['spec', 'x']]],
    [
      'orchestration worker-start',
      'run',
      ['orchestration', 'worker-start'],
      [['spec', 'x']],
      '   '
    ],
    ['orchestration worker-start', 'parent', ['orchestration', 'worker-start'], [['spec', 'x']]],
    ['orchestration worker-start', 'worktree', ['orchestration', 'worker-start'], [['spec', 'x']]],
    ['orchestration worker-start', 'on', ['orchestration', 'worker-start'], [['spec', 'x']]],
    ['orchestration worker-start', 'repo', ['orchestration', 'worker-start'], [['spec', 'x']]],
    [
      'orchestration worker-start',
      'base-branch',
      ['orchestration', 'worker-start'],
      [['spec', 'x']]
    ],
    ['bot new-chat', 'bot', ['bot', 'new-chat'], []],
    ['bot memory forget', 'bot', ['bot', 'memory', 'forget'], [['fact', 'x']]],
    ['bot chats', 'bot', ['bot', 'chats'], []],
    ['bot chats open', 'bot', ['bot', 'chats', 'open'], [['chat', 'c1']]],
    ['bot look-around set', 'bot', ['bot', 'look-around', 'set'], [['off', true]]],
    ['bot tools', 'bot', ['bot', 'tools'], []],
    ['bot tools rm', 'bot', ['bot', 'tools', 'rm'], [['name', 'n']]],
    ['bot tools add', 'name', ['bot', 'tools', 'add'], [['source', 'https://mcp.example.com']]],
    ['bot tools connect', 'finish', ['bot', 'tools', 'connect'], [['name', 'example']]],
    ['bot work list', 'bot', ['bot', 'work', 'list'], []],
    ['bot item list', 'bot', ['bot', 'item', 'list'], []],
    ['bot item add', 'for', ['bot', 'item', 'add'], [['title', 't']]],
    ['bot item add', 'chat', ['bot', 'item', 'add'], [['title', 't']]],
    [
      'bot item reassign',
      'chat',
      ['bot', 'item', 'reassign'],
      [
        ['id', '1'],
        ['to', 'bot:other']
      ]
    ],
    ['automations trigger-options', 'bot', ['automations', 'trigger-options'], []],
    ['automations create', 'bot', ['automations', 'create'], [['trigger', 'daily']]],
    [
      'automations create',
      'agent',
      ['automations', 'create'],
      [
        ['bot', 'helper'],
        ['trigger', 'daily'],
        ['name', 'Nightly'],
        ['prompt', 'x']
      ]
    ],
    [
      'cookie set',
      'domain',
      ['cookie', 'set'],
      [
        ['name', 'n'],
        ['value', 'v']
      ]
    ],
    [
      'cookie set',
      'path',
      ['cookie', 'set'],
      [
        ['name', 'n'],
        ['value', 'v']
      ]
    ],
    [
      'cookie set',
      'sameSite',
      ['cookie', 'set'],
      [
        ['name', 'n'],
        ['value', 'v']
      ]
    ],
    ['cookie delete', 'domain', ['cookie', 'delete'], [['name', 'n']]],
    ['cookie delete', 'url', ['cookie', 'delete'], [['name', 'n']]],
    // A blank entry among --domain values used to import fewer sites than named.
    ['cookie import', 'domain', ['cookie', 'import'], [['from', 'chrome']]],
    [
      'cookie import (blank among domains)',
      'domain',
      ['cookie', 'import'],
      [['from', 'chrome']],
      `github.com${REPEATED_FLAG_SEPARATOR}`
    ],
    ['set offline', 'state', ['set', 'offline'], []],
    ['webhooks calls', 'call', ['webhooks', 'calls'], [['hook', 'hk_1']]],
    ['webhooks calls', 'call', ['webhooks', 'calls'], [['hook', 'hk_1']], '   '],
    ['reference add', 'url', ['reference', 'add'], [['worktree', 'name:api']]],
    // A blank entry among --url/--key values used to attach or detach fewer links than named.
    [
      'reference add (blank among urls)',
      'url',
      ['reference', 'add'],
      [['worktree', 'name:api']],
      `https://github.com/acme/api/pull/1${REPEATED_FLAG_SEPARATOR}`
    ],
    ['reference remove', 'key', ['reference', 'remove'], [['worktree', 'name:api']]],
    [
      'reference remove (blank among keys)',
      'key',
      ['reference', 'remove'],
      [
        ['worktree', 'name:api'],
        ['url', 'https://github.com/acme/api/pull/1']
      ],
      `key-1${REPEATED_FLAG_SEPARATOR}`
    ],
    ['worktree create', 'reference', ['worktree', 'create'], [['name', 'api']]],
    ['worktree create', 'base-branch', ['worktree', 'create'], [['name', 'api']]],
    ['worktree create', 'base-branch', ['worktree', 'create'], [['name', 'api']], '   '],
    [
      'worktree create (blank among references)',
      'reference',
      ['worktree', 'create'],
      [['name', 'api']],
      `https://github.com/acme/api/pull/1${REPEATED_FLAG_SEPARATOR}`
    ],
    // mcp --workspace started the server for the cwd's workspace instead of the one named.
    [
      'mcp exec',
      'workspace',
      ['mcp', 'exec'],
      [
        ['id', 'pg'],
        ['agent', 'claude']
      ]
    ],
    [
      'mcp env',
      'workspace',
      ['mcp', 'env'],
      [
        ['id', 'pg'],
        ['agent', 'claude']
      ],
      '   '
    ],
    [
      'mcp connect',
      'workspace',
      ['mcp', 'connect'],
      [
        ['id', 'pg'],
        ['agent', 'claude']
      ]
    ],
    ['terminal create', 'command', ['terminal', 'create'], []],
    ['terminal create', 'shell', ['terminal', 'create'], []],
    ['terminal split', 'command', ['terminal', 'split'], []],
    [
      'computer type-text',
      'element-index',
      ['computer', 'type-text'],
      [
        ['app', 'x'],
        ['text', 'hi']
      ]
    ],
    [
      'computer click',
      'window-id',
      ['computer', 'click'],
      [
        ['app', 'x'],
        ['element-index', '1']
      ]
    ],
    [
      'computer wait',
      'window-index',
      ['computer', 'wait'],
      [
        ['app', 'x'],
        ['text', 'hi']
      ]
    ],
    ['snapshot', 'selector', ['snapshot'], [['page', 'page-1']]],
    [
      'wait',
      'selector',
      ['wait'],
      [
        ['page', 'page-1'],
        ['timeout', '5000']
      ]
    ],
    [
      'bot item comment',
      'file',
      ['bot', 'item', 'comment'],
      [
        ['id', '1'],
        ['text', 'Report is attached']
      ]
    ],
    // A blank entry among real ones (`--file a --file ""`) used to drop only that file.
    [
      'bot item comment (blank among files)',
      'file',
      ['bot', 'item', 'comment'],
      [
        ['id', '1'],
        ['text', 'Report is attached']
      ],
      MIXED_FILES
    ],
    [
      'orchestration send',
      'payload',
      ['orchestration', 'send'],
      [
        ['to', 'term_1'],
        ['subject', 'Report']
      ]
    ],
    [
      'orchestration send (blank among files)',
      'file',
      ['orchestration', 'send'],
      [
        ['to', 'term_1'],
        ['subject', 'Report']
      ],
      MIXED_FILES
    ],
    // A blank repeated --note used to post the reply without its line notes.
    ['bot reply', 'note', ['bot', 'reply'], [['text', 'Notes attached']]],
    [
      'bot reply (blank among notes)',
      'note',
      ['bot', 'reply'],
      [['text', 'Notes attached']],
      `src/a.ts:1:looks good${REPEATED_FLAG_SEPARATOR}`
    ],
    // A blank repeated --ref or --link used to link or create the item with only the surviving refs.
    [
      'bot item link (blank among refs)',
      'ref',
      ['bot', 'item', 'link'],
      [['id', '1']],
      `https://github.com/acme/api/pull/1${REPEATED_FLAG_SEPARATOR}`
    ],
    [
      'bot item add (blank among links)',
      'link',
      ['bot', 'item', 'add'],
      [['title', 't']],
      `dispatch:ctx_1${REPEATED_FLAG_SEPARATOR}`
    ]
  ] as const)('%s rejects a blank --%s', async (_name, flag, path, base, value: string = '') => {
    // Bot replies require a session before flag validation.
    if (path[0] === 'bot' && path[1] === 'reply') {
      vi.stubEnv(ORCA_AGENT_SESSION_ID_ENV, 'session-1')
    }
    const { client, call } = clientWithSpy()
    const flags = new Map<string, string | boolean>([...base, [flag, value]])
    await expect(dispatch([...path], { flags, client, cwd: '/tmp', json: true })).rejects.toThrow(
      `Missing value for --${flag}`
    )
    expect(call).not.toHaveBeenCalled()
  })

  it("bot new-chat without --bot still resets the caller's own chat", async () => {
    const { client, call } = clientWithSpy()
    await dispatch(['bot', 'new-chat'], { flags: new Map(), client, cwd: '/tmp', json: true })
    expect(call.mock.calls).toEqual([['bots.chat.reset', {}]])
  })

  it('set offline without --state still toggles', async () => {
    const { client, call } = clientWithSpy()
    const flags = new Map<string, string | boolean>([['page', 'page-1']])
    await dispatch(['set', 'offline'], { flags, client, cwd: '/tmp', json: true })
    expect(call).toHaveBeenCalledWith('browser.setOffline', { state: undefined, page: 'page-1' })
  })

  it.each(['', ' quote '])('preserves explicit dialog text %j', async (text) => {
    const { client, call } = clientWithSpy()
    const flags = new Map([
      ['page', 'page-1'],
      ['text', text]
    ])
    await dispatch(['dialog', 'accept'], { flags, client, cwd: '/tmp', json: true })
    expect(call).toHaveBeenCalledWith('browser.dialogAccept', { page: 'page-1', text })
  })
})

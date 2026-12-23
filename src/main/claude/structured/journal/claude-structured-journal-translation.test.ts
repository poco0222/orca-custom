import { describe, expect, it } from 'vitest'
import { createClaudeJournalTranslator } from './claude-structured-journal-translation'

describe('createClaudeJournalTranslator disposal', () => {
  it('clears taskInvocations when the standalone translator is disposed', () => {
    const translator = createClaudeJournalTranslator({
      sink: {
        appendItem: () => {},
        appendTombstone: () => {},
        publish: () => {}
      }
    })

    translator.taskInvocations.observe({
      type: 'system',
      subtype: 'task_started',
      task_id: 'live-task',
      tool_use_id: 'run-live',
      task_type: 'local_bash',
      status: 'running'
    })
    translator.taskInvocations.observe({
      type: 'system',
      subtype: 'task_started',
      task_id: 'done-task',
      tool_use_id: 'run-done',
      task_type: 'local_bash',
      status: 'running'
    })
    translator.taskInvocations.observe({
      type: 'system',
      subtype: 'task_notification',
      task_id: 'done-task',
      tool_use_id: 'run-done',
      status: 'completed'
    })

    expect(translator.taskInvocations.get('live-task')).toBeDefined()
    expect(translator.taskInvocations.get('done-task')).toBeDefined()

    translator.dispose()

    expect(translator.taskInvocations.get('live-task')).toBeUndefined()
    expect(translator.taskInvocations.get('live-task', 'run-live')).toBeUndefined()
    expect(translator.taskInvocations.get('done-task')).toBeUndefined()
    expect(translator.taskInvocations.get('done-task', 'run-done')).toBeUndefined()
  })
})

it('counts only live root text and thinking from Claude', () => {
  const output: (string | number)[] = []
  const translator = createClaudeJournalTranslator({
    sink: {
      appendItem: () => {},
      appendTombstone: () => {},
      publish: () => {},
      observeOutput: (_, text, response) => output.push(response ?? text)
    }
  })
  const stream = (index: number, text: string, parent: string | null = null, kind = 'text') =>
    translator.handle({
      type: 'message',
      sessionId: 's',
      observedAt: index,
      message: {
        type: 'stream_event',
        session_id: 's',
        uuid: String(index),
        parent_tool_use_id: parent,
        event: {
          type: 'content_block_delta',
          index,
          delta: { type: `${kind}_delta`, [kind]: text }
        }
      }
    })
  stream(1, 'root')
  stream(2, 'child', 'tool')
  stream(3, 'thought', null, 'thinking')
  translator.adoptKept({ turn: null, tools: [], backgroundTasks: [], subagentLaunches: new Map() })
  const echo = (uuid: string, startsTurn: boolean) =>
    translator.handle({
      type: 'message',
      sessionId: 's',
      ...(startsTurn ? { startsTurn: true } : {}),
      message: {
        type: 'user',
        uuid,
        session_id: 's',
        parent_tool_use_id: null,
        message: { role: 'user', content: 'hello' }
      }
    })
  echo('old', false)
  stream(4, 'replay')
  // Legacy CLIs can acknowledge the new dispatch by echo alone, without command_lifecycle.
  echo('fresh', true)
  stream(5, 'new answer')
  translator.dispose()
  expect(output).toEqual(['root', 'thought', 'start', 'new answer'])
})

it('anchors live root responses before the replay echo and ignores child and adopted stream usage', () => {
  const output: unknown[] = []
  const translator = createClaudeJournalTranslator({
    sink: {
      appendItem: () => {},
      appendTombstone: () => {},
      publish: () => {},
      observeOutput: (_, text, response, wait) => output.push([response ?? text, wait])
    }
  })
  let id = 0
  const send = (observedAt: number, message: Record<string, unknown>, startsTurn = false) =>
    translator.handle({
      type: 'message',
      sessionId: 's',
      observedAt,
      ...(startsTurn ? { startsTurn: true as const } : {}),
      message: { uuid: String(++id), session_id: 's', parent_tool_use_id: null, ...message }
    })
  const request = { type: 'system', subtype: 'status', status: 'requesting' }
  const start = {
    type: 'stream_event',
    event: { type: 'message_start', message: { id: 'msg_gemini' } }
  }
  const final = {
    type: 'stream_event',
    event: {
      type: 'message_delta',
      delta: { stop_reason: 'end_turn' },
      usage: { output_tokens: 65 }
    }
  }
  send(0, request)
  translator.adoptKept({ turn: null, tools: [], backgroundTasks: [], subagentLaunches: new Map() })
  send(10, request)
  send(20, start)
  send(30, final)
  expect(output).toEqual([])
  translator.handle({
    type: 'message',
    sessionId: 's',
    observedAt: 100,
    startedSend: { clientMessageId: 'fresh' },
    message: { ...request, session_id: 's', uuid: 'new' }
  })
  send(200, { type: 'user', isReplay: true, message: { role: 'user', content: 'hello' } }, true)
  send(400, { ...request, parent_tool_use_id: 'child' })
  send(1300, start)
  send(1301, start)
  send(1400, { ...final, parent_tool_use_id: 'child' })
  send(1500, {
    type: 'stream_event',
    event: {
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'thinking_delta', thinking: '' }
    }
  })
  send(1600, {
    type: 'stream_event',
    event: { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'ok' } }
  })
  send(1610, final)
  send(1611, final)
  send(1612, { type: 'stream_event', event: { type: 'message_stop' } })
  send(1700, request)
  const reply = {
    type: 'assistant',
    message: {
      id: 'msg_gemini',
      role: 'assistant',
      stop_reason: 'end_turn',
      content: [{ type: 'text', text: 'ok' }],
      usage: { output_tokens: 65 }
    }
  }
  send(1800, reply)
  send(1900, start)
  send(2000, final)
  send(2001, final)
  send(2002, request)
  send(2003, { type: 'system', subtype: 'session_state_changed', state: 'idle' })
  send(2100, { type: 'user', message: { role: 'user', content: 'again' } }, true)
  send(2200, start)
  send(2300, final)
  send(2301, { type: 'stream_event', event: { type: 'message_stop' } })
  send(2400, start)
  send(2450, {
    type: 'stream_event',
    event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'again' } }
  })
  send(2500, final)
  translator.dispose()
  expect(output).toEqual([
    ['start', 1200],
    ['ok', undefined],
    [65, undefined],
    ['', undefined],
    ['start', 200],
    [65, undefined],
    ['start', undefined],
    [65, undefined],
    ['', undefined],
    ['again', undefined],
    [65, undefined]
  ])
})

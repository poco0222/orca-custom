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
  const output: string[] = []
  const translator = createClaudeJournalTranslator({
    sink: {
      appendItem: () => {},
      appendTombstone: () => {},
      publish: () => {},
      observeOutput: (_, text) => output.push(text)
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
  expect(output).toEqual(['root', 'thought', 'new answer'])
})

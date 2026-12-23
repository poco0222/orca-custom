import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { taskForWorkerNaming } from './task-store'
import { OrchestrationDb } from '../orchestration-db'
import { allowWorkerTaskNaming } from '../../../rpc/methods/orchestration/worker/start/placement/worker-surface-factory'

it('preserves task title provenance across reopen, including identical explicit titles and unknown legacy rows', () => {
  const root = mkdtempSync(join(tmpdir(), 'orca-task-title-'))
  const file = join(root, 'orchestration.db')
  let db = new OrchestrationDb(file)
  try {
    const runId = db.createRun({
      objective: 'Test',
      coordinatorHandle: 'test',
      coordinatorPaneKey: null
    }).id
    const task = { runId, spec: 'Fix login\nCheck the redirect' }
    const legacy = db.createTask(task)
    db.db.exec('ALTER TABLE tasks DROP COLUMN task_title_source')
    db.close()
    db = new OrchestrationDb(file)
    const derived = db.createTask(task)
    const explicit = db.createTask({ ...task, taskTitle: 'Fix login' })
    expect(derived.task_title).toBe('Fix login')
    expect(explicit.task_title).toBe(derived.task_title)
    db.close()
    db = new OrchestrationDb(file)
    const eligible = (taskId: string, taskTitle?: string) =>
      allowWorkerTaskNaming({ db, taskId, params: { task: taskId, taskTitle } })
    expect(eligible(legacy.id)).toBe(false)
    expect(allowWorkerTaskNaming({ db, taskId: legacy.id, params: { spec: task.spec } })).toBe(
      false
    )
    expect(taskForWorkerNaming(db, legacy.id)).toBeUndefined()
    expect(taskForWorkerNaming(db, explicit.id)?.spec).toBe(task.spec)
    expect(taskForWorkerNaming(db, derived.id)?.spec).toBe(task.spec)
    expect(eligible(explicit.id)).toBe(true)
    expect(eligible(derived.id)).toBe(true)
    expect(eligible(derived.id, 'User choice')).toBe(true)
    expect(allowWorkerTaskNaming({ db, taskId: derived.id, params: { spec: task.spec } })).toBe(
      true
    )
    expect(
      allowWorkerTaskNaming({
        db,
        taskId: derived.id,
        params: { spec: task.spec, taskTitle: 'Fix login' }
      })
    ).toBe(true)
    expect(
      allowWorkerTaskNaming({
        db,
        taskId: derived.id,
        params: { spec: task.spec, adoptTaskId: derived.id }
      })
    ).toBe(false)
    expect(db.getTask(derived.id)).not.toHaveProperty('task_title_source')
    expect(db.listTasksWithDispatch({ runId })[0]).not.toHaveProperty('task_title_source')
  } finally {
    db.close()
    rmSync(root, { recursive: true, force: true })
  }
})

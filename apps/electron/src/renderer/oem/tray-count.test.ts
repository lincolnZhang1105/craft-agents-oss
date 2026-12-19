import { expect, test } from 'bun:test'
import { activeTaskCount } from './tray-count'
import { detachedCompletion } from './tray-notifications'

test('notify a detached completion once and leave active turns to upstream', () => {
  const tasks = [{ id: '1', status: 'running' }]
  const event = { taskId: '1', status: 'completed' }
  expect(detachedCompletion({}, tasks, event)).toBeTrue()
  expect(detachedCompletion({ hidden: true }, tasks, event)).toBeFalse()
  expect(detachedCompletion({ isProcessing: true }, tasks, event)).toBeFalse()
  expect(detachedCompletion({}, tasks, { ...event, status: 'stopped' })).toBeFalse()
  expect(detachedCompletion({}, [], event)).toBeFalse()
  tasks[0].status = 'completed'
  expect(detachedCompletion({}, tasks, event)).toBeFalse()
})

test('counts only live background work', () => {
  const list = ['running', 'completed', 'orphaned', 'stale', 'running', 'failed', 'stopped']
  expect(activeTaskCount(list.map(status => ({ status })))).toBe(2)
  expect(activeTaskCount([])).toBe(0)
})

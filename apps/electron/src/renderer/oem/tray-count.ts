// A stale or orphaned task is not evidence that work is still running.
export function activeTaskCount(tasks: readonly { status: string }[]) {
  return tasks.reduce((n, task) => n + Number(task.status === 'running'), 0)
}

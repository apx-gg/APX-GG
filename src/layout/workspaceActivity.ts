export type WorkspaceActivity = {
  label: string
  stop?: () => void
}

const entries = new Map<string, WorkspaceActivity>()
const listeners = new Set<() => void>()
let snapshot: ReadonlyArray<WorkspaceActivity & { key: string }> = []

export function publishWorkspaceActivity(key: string, activity: WorkspaceActivity | null) {
  if (activity) entries.set(key, activity)
  else if (!entries.delete(key)) return
  snapshot = Array.from(entries, ([id, entry]) => ({ key: id, ...entry }))
  for (const listener of listeners) listener()
}

export function subscribeWorkspaceActivity(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function getWorkspaceActivity() { return snapshot }

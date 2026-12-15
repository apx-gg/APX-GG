let flushHandler: (() => Promise<void>) | null = null

export function registerEditorFlush(handler: () => Promise<void>) {
  flushHandler = handler
  return () => { if (flushHandler === handler) flushHandler = null }
}

export async function flushEditorBeforeUpdate() {
  await flushHandler?.()
}

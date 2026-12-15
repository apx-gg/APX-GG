/** Bounded, immutable transform history. A completed interaction records one snapshot. */
export class StudioTransformHistory<T> {
  private undoStack: T[] = []
  private redoStack: T[] = []
  private limit: number

  constructor(limit = 50) { this.limit = Math.max(1, Math.floor(limit)) }

  get canUndo() { return this.undoStack.length > 0 }
  get canRedo() { return this.redoStack.length > 0 }

  record(previous: T) {
    this.undoStack.push(previous)
    if (this.undoStack.length > this.limit) this.undoStack.shift()
    this.redoStack = []
  }

  undo(current: T) {
    const previous = this.undoStack.pop()
    if (previous !== undefined) this.redoStack.push(current)
    return previous
  }

  redo(current: T) {
    const next = this.redoStack.pop()
    if (next !== undefined) this.undoStack.push(current)
    return next
  }

  clear() {
    this.undoStack = []
    this.redoStack = []
  }
}

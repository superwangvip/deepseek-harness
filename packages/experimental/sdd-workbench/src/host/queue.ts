/** Per-Workspace serialization of write operations. */

/**
 * Serialize writes of one Workspace while leaving different Workspaces independent.
 * The queue entry disappears once the last queued operation settles.
 */
export class WorkspaceWriteQueue {
  private readonly tails = new Map<string, Promise<void>>()

  /**
   * Run one operation after every earlier operation of the same Workspace.
   * @param key - Workspace id.
   * @param task - work to run.
   * @returns the task's result.
   */
  async run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(key) ?? Promise.resolve()
    const result = previous.then(task)
    const tail = result.then(() => undefined, () => undefined)
    this.tails.set(key, tail)
    try {
      return await result
    } finally {
      if (this.tails.get(key) === tail) this.tails.delete(key)
    }
  }
}

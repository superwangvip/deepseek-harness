/** One Workspace's file watchers and complete-frame publication. */

import type { FileSystem, FsDirEntry, FsTarget } from '@deepseek-ai/dsh-fs'
import { POLL_INTERVAL_MS, WATCH_DEBOUNCE_MS } from '../limits.ts'
import type { FeatureListFrame } from '../types.ts'
import type { WorkspacePaths } from './types.ts'

/** Per-Workspace watcher shared by every follower of the panel. */
export class WorkspaceWatcher {
  private readonly listeners = new Set<(frame: FeatureListFrame) => void>()
  private readonly waiters = new Set<() => void>()
  private readonly dirCloses = new Map<string, () => Promise<void>>()
  private readonly lifetime = new AbortController()
  private refs = 0
  private startTask: Promise<void> | undefined
  private latest: FeatureListFrame | undefined
  private revision = 0
  private timer: NodeJS.Timeout | undefined
  private poll: NodeJS.Timeout | undefined
  private degraded = false
  private closed = false
  private rebuilding: Promise<void> = Promise.resolve()

  constructor(
    private readonly fs: FileSystem,
    private readonly paths: WorkspacePaths,
    private readonly build: (signal: AbortSignal) => Promise<FeatureListFrame>,
    private readonly warn: (message: string) => void,
    private readonly onClose: () => void,
  ) {}

  /**
   * Stream the current frame and every later change while the caller holds this watcher.
   * @param signal - ends the stream.
   * @returns complete frames in publication order.
   */
  async *frames(signal: AbortSignal): AsyncGenerator<FeatureListFrame> {
    this.refs += 1
    try {
      await this.ensureStarted()
      yield* this.consume(signal)
    } finally {
      await this.release()
    }
  }

  private async *consume(signal: AbortSignal): AsyncGenerator<FeatureListFrame> {
    const queue: FeatureListFrame[] = []
    let wake: (() => void) | undefined
    const listener = (frame: FeatureListFrame): void => {
      queue.push(frame)
      wake?.()
      wake = undefined
    }
    this.listeners.add(listener)
    if (this.latest !== undefined) listener(this.latest)
    const aborted = (): void => {
      wake?.()
      wake = undefined
    }
    signal.addEventListener('abort', aborted, { once: true })
    try {
      while (!signal.aborted && !this.closed) {
        const next = queue.shift()
        if (next !== undefined) {
          yield next
          continue
        }
        await new Promise<void>((resolve) => {
          const done = (): void => {
            this.waiters.delete(done)
            wake = undefined
            resolve()
          }
          wake = done
          this.waiters.add(done)
        })
      }
    } finally {
      signal.removeEventListener('abort', aborted)
      this.listeners.delete(listener)
    }
  }

  private ensureStarted(): Promise<void> {
    this.startTask ??= this.start().catch((error: unknown) => {
      this.startTask = undefined
      throw error
    })
    return this.startTask
  }

  private async start(): Promise<void> {
    const frame = await this.build(this.lifetime.signal)
    this.latest = { ...frame, revision: ++this.revision, degraded: false }
    try {
      await this.attachAll()
    } catch (error) {
      this.degraded = true
      this.warn(`sdd-workbench: file watching is unavailable, polling instead: ${String(error)}`)
      await this.closeAttached()
      this.ensurePoll()
    }
    if (!this.closed) this.latest = { ...this.latest, degraded: this.degraded }
    this.publish(this.latest)
  }

  private ensurePoll(): void {
    if (this.poll !== undefined || this.closed) return
    this.poll = setInterval(() => void this.rebuild(), POLL_INTERVAL_MS)
    this.poll.unref()
  }

  private schedule(): void {
    if (this.closed) return
    if (this.timer !== undefined) clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.rebuild(), WATCH_DEBOUNCE_MS)
    this.timer.unref()
  }

  private rebuild(): Promise<void> {
    const run = this.rebuilding.then(async () => {
      if (this.closed) return
      const next = await this.build(this.lifetime.signal)
      const frame = { ...next, revision: ++this.revision, degraded: this.degraded }
      if (this.latest !== undefined && fingerprint(frame) === fingerprint(this.latest)) return
      this.latest = frame
      try {
        await this.reconcile()
      } catch (error) {
        this.warn(`sdd-workbench: could not reconcile file watchers: ${String(error)}`)
        this.degraded = true
        this.ensurePoll()
      }
      this.publish(frame)
    }).catch((error: unknown) => {
      if (!this.closed) this.warn(`sdd-workbench: snapshot rebuild failed: ${String(error)}`)
    })
    this.rebuilding = run
    return run
  }

  private async attachAll(): Promise<void> {
    const signal = this.lifetime.signal
    await this.watch('specs', this.paths.specs, signal)
    await this.watch('roadmap', this.paths.roadmapTarget, signal)
    for (const entry of await this.listDirs()) await this.attachDir(entry)
  }

  private async attachDir(entry: FsDirEntry): Promise<void> {
    if (this.dirCloses.has(entry.name)) return
    const close = await this.fs.watch(entry.target, () => { this.schedule() }, this.lifetime.signal)
    this.dirCloses.set(entry.name, close)
  }

  private async watch(key: string, target: FsTarget, signal: AbortSignal): Promise<void> {
    if (this.dirCloses.has(key)) return
    const close = await this.fs.watch(target, () => { this.schedule() }, signal)
    this.dirCloses.set(key, close)
  }

  private async reconcile(): Promise<void> {
    const entries = await this.listDirs()
    const names = new Set(entries.map(entry => entry.name))
    for (const [name, close] of [...this.dirCloses]) {
      if (name === 'specs' || name === 'roadmap' || names.has(name)) continue
      this.dirCloses.delete(name)
      await close()
    }
    for (const entry of entries) await this.attachDir(entry)
  }

  private async listDirs(): Promise<FsDirEntry[]> {
    try {
      return (await this.fs.listDir(this.paths.specs, this.lifetime.signal))
        .filter(entry => entry.type === 'directory' && /^\d{3}-/.test(entry.name))
    } catch {
      return []
    }
  }

  private publish(frame: FeatureListFrame): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(frame)
      } catch (error) {
        this.warn(`sdd-workbench: frame listener failed: ${String(error)}`)
      }
    }
  }

  private async closeAttached(): Promise<void> {
    for (const close of this.dirCloses.values()) {
      try {
        await close()
      } catch { /* already unusable */ }
    }
    this.dirCloses.clear()
  }

  private async release(): Promise<void> {
    this.refs -= 1
    if (this.refs > 0 || this.closed) return
    await this.close()
  }

  /** Stop watching and release every listener; idempotent. */
  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    this.lifetime.abort()
    if (this.timer !== undefined) clearTimeout(this.timer)
    if (this.poll !== undefined) clearInterval(this.poll)
    for (const wake of [...this.waiters]) wake()
    this.waiters.clear()
    this.listeners.clear()
    await this.closeAttached()
    this.onClose()
  }
}

function fingerprint(frame: FeatureListFrame): string {
  return JSON.stringify({
    readOnly: frame.readOnly,
    degraded: frame.degraded,
    specsExist: frame.specsExist,
    layout: frame.layout,
    diagnostics: frame.diagnostics,
    features: frame.features.map(feature => [
      feature.id, feature.slug, feature.title, feature.phase, feature.recognized, feature.profile,
      feature.priority, feature.summary, feature.section, feature.indexMismatch,
      feature.briefVersion, feature.roadmapVersion, feature.problem,
      feature.artifacts.map(artifact => [artifact.id, artifact.exists, artifact.bytes]),
    ]),
  })
}

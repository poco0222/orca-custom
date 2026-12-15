import type { CustomCssSnapshot } from '../../shared/custom-css'
import {
  watchFileAcrossReplacement,
  type RebindingFileWatch
} from '../ipc/filesystem/watcher-process/native-subscriptions/rebinding-file-watch'
import { ensureCustomCssFile, readCustomCssFile } from './custom-css-file'

type CustomCssServiceOptions = {
  path: string
  onChanged: (snapshot: CustomCssSnapshot) => void
}

export class CustomCssService {
  private watch?: RebindingFileWatch
  private sweep?: ReturnType<typeof setTimeout>
  private revision = 0
  private disposed = false

  constructor(private readonly options: CustomCssServiceOptions) {}

  getPath(): string {
    return this.options.path
  }

  async getSnapshot(): Promise<CustomCssSnapshot> {
    if (!this.disposed && !this.watch) {
      this.watch = watchFileAcrossReplacement(
        this.options.path,
        () => void this.reload(),
        (error) => {
          console.warn('Custom CSS watch interrupted', error)
          this.scheduleRefresh()
        },
        { deferInitialBind: true }
      )
      await this.watch.refresh()
      this.scheduleRefresh()
    }
    return readCustomCssFile(this.options.path)
  }

  async ensureFile(): Promise<CustomCssSnapshot> {
    await ensureCustomCssFile(this.options.path)
    await this.watch?.refresh()
    return this.getSnapshot()
  }

  private async reload(): Promise<void> {
    this.scheduleRefresh()
    const revision = ++this.revision
    const snapshot = await readCustomCssFile(this.options.path)
    if (!this.disposed && revision === this.revision) {
      this.options.onChanged(snapshot)
    }
  }

  // A deleted file has no inode left to watch. Back off once the replacement is bound.
  private scheduleRefresh(): void {
    clearTimeout(this.sweep)
    if (this.disposed) {
      return
    }
    this.sweep = setTimeout(
      () => {
        void this.watch?.refresh().finally(() => this.scheduleRefresh())
      },
      this.watch?.isBound() ? 30000 : 2000
    )
    this.sweep.unref()
  }

  dispose(): void {
    this.disposed = true
    clearTimeout(this.sweep)
    void this.watch?.close()
  }
}

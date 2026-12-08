import { strings } from "./localization"
import { type Watch } from "./model"
import { withTimeout } from "./timeout"

export const defaultTicketURL = "group.uk.co.nctx.mobile://"

type LegacyWatch = Omit<Watch, "windows"> & { days: number[]; start: string; end: string }
type WatchRecord = { updatedAt: number; watch: Watch | null }
type WatchRecords = Record<string, WatchRecord>

const recordsKey = "nct.watchRecords.v1"
const syncDeviceKey = "nct.watchSyncDevice.v1"

export function watchKey(watch: Watch) {
  return JSON.stringify([watch.stop.code, [...new Set(watch.lines)].sort()])
}

function mergeWatches(watches: Watch[]): Watch[] {
  const merged = new Map<string, Watch>()
  for (const watch of watches) {
    const key = watchKey(watch)
    const previous = merged.get(key)
    const windows = [...(previous?.windows ?? []), ...watch.windows]
    const seen = new Set<string>()
    const uniqueWindows = windows.filter(window => {
      const schedule = window.kind === "date" ? window.date : [...new Set(window.days)].sort()
      const key = JSON.stringify([window.kind, window.start, window.end, schedule])
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    merged.set(key, { ...(previous ?? watch), windows: uniqueWindows })
  }
  return [...merged.values()]
}

function readLocalRecords(): WatchRecords {
  const records = Storage.get<WatchRecords>(recordsKey)
  if (records) return records
  const saved = Storage.get<(Watch | LegacyWatch)[]>("nct.watches.v1") ?? []
  const watches = mergeWatches(saved.map(watch => {
    if ("windows" in watch) return watch
    const { days, start, end, ...details } = watch
    return { ...details, windows: [{ id: watch.id + ":legacy", kind: "weekly", days, start, end }] }
  }))
  return Object.fromEntries(watches.map(watch => [watchKey(watch), { updatedAt: 0, watch }]))
}

function saveLocalRecords(records: WatchRecords) {
  if (!Storage.set(recordsKey, records)) throw new Error(strings.watchSaveError)
}

export function readWatches(): Watch[] {
  return Object.values(readLocalRecords()).flatMap(({ watch }) => watch ? [watch] : [])
}

export function saveWatches(watches: Watch[]) {
  const merged = mergeWatches(watches)
  const records = readLocalRecords()
  const next = new Map(merged.map(watch => [watchKey(watch), watch]))
  const updatedAt = Object.values(records).reduce((time, record) => Math.max(time, record.updatedAt + 1), Date.now())
  for (const [key, record] of Object.entries(records)) {
    // Keep deletions so an offline device cannot restore a deleted watch just by syncing.
    if (record.watch && !next.has(key)) records[key] = { updatedAt, watch: null }
  }
  for (const [key, watch] of next) {
    if (JSON.stringify(records[key]?.watch) !== JSON.stringify(watch)) records[key] = { updatedAt, watch }
  }
  saveLocalRecords(records)
  return merged
}

function parseCloudRecords(json: string): WatchRecords {
  const records: WatchRecords = JSON.parse(json)
  if (!records || typeof records !== "object" || Array.isArray(records)) throw new Error(strings.watchSyncFailed)
  for (const [key, record] of Object.entries(records)) {
    if (!record || !Number.isSafeInteger(record.updatedAt) || record.updatedAt < 0) {
      throw new Error(strings.watchSyncFailed)
    }
    const { watch } = record
    if (watch !== null && (!watch || typeof watch.id !== "string" || typeof watch.stop?.name !== "string"
      || typeof watch.stop.code !== "string" || !Number.isFinite(watch.stop.latitude) || !Number.isFinite(watch.stop.longitude)
      || !Array.isArray(watch.lines) || !watch.lines.every(line => typeof line === "string")
      || !Array.isArray(watch.windows) || !watch.windows.every(window =>
        window && typeof window.id === "string" && typeof window.start === "string" && typeof window.end === "string"
        && (window.kind === "date" ? typeof window.date === "string" : window.kind === "weekly" && Array.isArray(window.days)))
      || watchKey(watch) !== key)) {
      throw new Error(strings.watchSyncFailed)
    }
  }
  return records
}

function mergeRecords(records: Map<string, WatchRecord>, incoming: Iterable<[string, WatchRecord]>) {
  let changed = false
  for (const [key, record] of incoming) {
    const previous = records.get(key)
    // Resolve equal timestamps consistently regardless of the order devices sync.
    if (!previous || record.updatedAt > previous.updatedAt
      || (record.updatedAt === previous.updatedAt && previous.watch !== null
        && (record.watch === null || JSON.stringify(record.watch) > JSON.stringify(previous.watch)))) {
      records.set(key, record)
      changed = true
    }
  }
  return changed
}

async function readCloudRecords(path: string) {
  if (FileManager.isFileStoredIniCloud(path) && !FileManager.isiCloudFileDownloaded(path)) {
    const downloaded = await withTimeout(FileManager.downloadFileFromiCloud(path), 5000, strings.watchSyncFailed)
    if (!downloaded) throw new Error(strings.watchSyncFailed)
  }
  return parseCloudRecords(await FileManager.readAsString(path))
}

async function syncCloudRecords() {
  if (typeof FileManager === "undefined" || !FileManager.isiCloudEnabled) {
    return { available: false, changed: false }
  }
  const directory = FileManager.iCloudDocumentsDirectory + "/NCTBus-watches-v1"
  const entries = await FileManager.exists(directory) ? await FileManager.readDirectory(directory) : []
  const filenames = new Set(entries.map(entry => entry.split("/").pop()?.replace(/^\.(.+)\.icloud$/, "$1"))
    .filter((name): name is string => !!name && /^device-[a-z0-9]+\.json$/.test(name)))
  const snapshots = await Promise.all([...filenames].map(name => readCloudRecords(directory + "/" + name)))
  const remote = new Map<string, WatchRecord>()
  for (const snapshot of snapshots) mergeRecords(remote, Object.entries(snapshot))

  const local = Object.entries(readLocalRecords())
  const merged = new Map(local)
  const localChanged = mergeRecords(merged, remote)
  const remoteChanged = mergeRecords(remote, local)
  const combined = Object.fromEntries(merged)
  if (remoteChanged) {
    let device = Storage.get<string>(syncDeviceKey)
    if (!device) {
      device = Date.now().toString(36) + Math.random().toString(36).slice(2)
      if (!Storage.set(syncDeviceKey, device)) throw new Error(strings.watchSyncFailed)
    }
    // Each device writes to its own file, so simultaneous uploads cannot replace each other.
    if (!FileManager.existsSync(directory)) FileManager.createDirectorySync(directory, true)
    FileManager.writeAsStringSync(directory + "/device-" + device + ".json", JSON.stringify(combined))
  }
  if (localChanged) saveLocalRecords(combined)
  return { available: true, changed: localChanged }
}

let pendingSync: ReturnType<typeof syncCloudRecords> | undefined

export function syncWatches() {
  pendingSync ??= syncCloudRecords().finally(() => { pendingSync = undefined })
  return pendingSync
}

export function readTicketURL() {
  return Storage.get<string>("nct.ticketURL.v1") ?? defaultTicketURL
}

let pendingFreshLocation: ReturnType<typeof requestLocation> | undefined

export function locate(forceRequest: boolean, timeoutMs = 8000) {
  if (!forceRequest || timeoutMs !== 8000) return requestLocation(forceRequest, timeoutMs)
  pendingFreshLocation ??= requestLocation(true, timeoutMs).finally(() => { pendingFreshLocation = undefined })
  return pendingFreshLocation
}

async function requestLocation(forceRequest: boolean, timeoutMs: number) {
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    const location = await Promise.race([
      Location.requestCurrent({ forceRequest }),
      new Promise<null>(resolve => { timeout = setTimeout(() => resolve(null), timeoutMs) }),
    ])
    if (!location || !Number.isFinite(location.latitude) || !Number.isFinite(location.longitude)
      || (!forceRequest && Date.now() - location.timestamp > 5 * 60000)) {
      throw new Error(strings.locationPermissionError)
    }
    return location
  } finally {
    if (timeout !== undefined) clearTimeout(timeout)
  }
}

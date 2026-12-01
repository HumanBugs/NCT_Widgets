import { strings } from "./localization"
import { type Watch } from "./model"

export const defaultTicketURL = "group.uk.co.nctx.mobile://"

type LegacyWatch = Omit<Watch, "windows"> & { days: number[]; start: string; end: string }

function mergeWatches(watches: Watch[]): Watch[] {
  const merged = new Map<string, Watch>()
  for (const watch of watches) {
    const key = JSON.stringify([watch.stop.code, [...new Set(watch.lines)].sort()])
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

export function readWatches(): Watch[] {
  const saved = Storage.get<(Watch | LegacyWatch)[]>("nct.watches.v1") ?? []
  return mergeWatches(saved.map(watch => {
    if ("windows" in watch) return watch
    const { days, start, end, ...details } = watch
    return { ...details, windows: [{ id: watch.id + ":legacy", kind: "weekly", days, start, end }] }
  }))
}

export function saveWatches(watches: Watch[]) {
  const merged = mergeWatches(watches)
  if (!Storage.set("nct.watches.v1", merged)) throw new Error(strings.watchSaveError)
  return merged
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

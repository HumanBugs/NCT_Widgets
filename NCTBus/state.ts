import { type Watch } from "./model"

export const defaultTicketURL = "group.uk.co.nctx.mobile://"

type LegacyWatch = Omit<Watch, "windows"> & { days: number[]; start: string; end: string }

export function readWatches(): Watch[] {
  const saved = Storage.get<(Watch | LegacyWatch)[]>("nct.watches.v1") ?? []
  return saved.map(watch => {
    if ("windows" in watch) return watch
    const { days, start, end, ...details } = watch
    return { ...details, windows: [{ id: watch.id + ":legacy", kind: "weekly", days, start, end }] }
  })
}

export function saveWatches(watches: Watch[]) {
  if (!Storage.set("nct.watches.v1", watches)) throw new Error("无法保存关注设置")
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
      throw new Error("无法取得当前位置，请检查 Scripting 定位权限")
    }
    return location
  } finally {
    if (timeout !== undefined) clearTimeout(timeout)
  }
}

const shortcutCheckKey = "nct.shortcutCheck.v1"

export function readShortcutCheck() {
  return Storage.get<{ time: number; message: string }>(shortcutCheckKey)
}

export function recordShortcutCheck(message: string) {
  Storage.set(shortcutCheckKey, { time: Date.now(), message })
}

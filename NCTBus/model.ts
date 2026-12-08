import { strings } from "./localization"

export type Stop = {
  code: string
  name: string
  detail: string
  latitude: number
  longitude: number
  lines: string[]
}

export type Coordinates = Pick<Stop, "latitude" | "longitude">

export type WatchWindow = {
  id: string
  start: string
  end: string
} & ({ kind: "weekly"; days: number[] } | { kind: "date"; date: string })

export type Watch = {
  id: string
  stop: Stop
  lines: string[]
  windows: WatchWindow[]
}

export type Visit = {
  journeyKey?: string
  line: string
  lineId: string
  destination: string
  time: number
  realTime: boolean
  cancelled: boolean
  departure: boolean
}

export const weekdays = [1, 2, 3, 4, 5, 6, 0]

const londonTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  weekday: "short",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
})

function clock(time: number) {
  const parts = Object.fromEntries(londonTime.formatToParts(new Date(time)).map(part => [part.type, part.value]))
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday)
  const date = parts.year + "-" + parts.month + "-" + parts.day
  return { day, date, hhmm: parts.hour + ":" + parts.minute }
}

export function londonDay() {
  const { day, date } = clock(Date.now())
  return { day, date }
}

export function timeLabel(time: number) {
  return clock(time).hhmm
}

function occurrence(window: WatchWindow, local: ReturnType<typeof clock>) {
  if (window.start === window.end) return null
  let { day, date } = local
  if (window.start < window.end) {
    if (local.hhmm < window.start || local.hhmm >= window.end) return null
  } else if (local.hhmm < window.start) {
    if (local.hhmm >= window.end) return null
    day = (day + 6) % 7
    date = new Date(Date.parse(date + "T00:00:00Z") - 86400000).toISOString().slice(0, 10)
  }
  const matches = window.kind === "weekly" ? window.days.includes(day) : window.date === date
  return matches ? date : null
}

export function inWindow(watch: Watch, time: number) {
  const local = clock(time)
  return watch.windows.some(window => occurrence(window, local) !== null)
}

export function activeWatches(watches: Watch[], time: number, suppressed: string[] = []) {
  const local = clock(time)
  return watches.flatMap(watch => {
    const windows = watch.windows.filter(window => {
      const date = occurrence(window, local)
      return date !== null && !suppressed.includes(window.id + ":" + date)
    })
    return windows.length ? [{ ...watch, windows }] : []
  })
}

export function activeWindowKeys(watches: Watch[], time: number) {
  const local = clock(time)
  return watches.flatMap(watch => watch.windows.flatMap(window => {
    const date = occurrence(window, local)
    return date === null ? [] : [window.id + ":" + date]
  }))
}

export function windowLabel(window: WatchWindow) {
  let label: string
  if (window.kind === "date") {
    label = window.date
  } else {
    const days = weekdays.filter(day => window.days.includes(day))
    label = days.length === 7 ? strings.daily : days.map(day => strings.shortWeekdays[day]).join(strings.listSeparator)
  }
  return label + " " + window.start + "–" + window.end + (window.end < window.start ? strings.overnight : "")
}

export function matchingVisits(visits: Visit[], watches: Watch[], useWindows: boolean, now = Date.now()) {
  return visits.filter(visit => {
    if (visit.time < now - 30000) return false
    const local = useWindows ? clock(visit.time) : null
    return watches.some(watch => (watch.lines.includes(visit.line) || watch.lines.includes(visit.lineId))
      && (!local || watch.windows.some(window => occurrence(window, local) !== null)))
  })
}

export function distanceMeters(first: Coordinates, second: Coordinates) {
  const radians = Math.PI / 180
  const latitude1 = first.latitude * radians
  const latitude2 = second.latitude * radians
  const longitudeDelta = (second.longitude - first.longitude) * radians
  const haversine = Math.sin((latitude2 - latitude1) / 2) ** 2
    + Math.cos(latitude1) * Math.cos(latitude2) * Math.sin(longitudeDelta / 2) ** 2
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, haversine)))
}

export function watchesByDistance(watches: Watch[], location: Coordinates | null) {
  if (!location) return watches
  return watches.map(watch => ({ watch, meters: distanceMeters(location, watch.stop) }))
    .sort((first, second) => first.meters - second.meters)
    .map(entry => entry.watch)
}

export function nearestStop(watches: Watch[], location: Coordinates) {
  return watchesByDistance(watches, location)[0]?.stop
}

export function onlyWatchedStop(watches: Watch[]) {
  const stop = watches[0]?.stop
  return stop && watches.every(watch => watch.stop.code === stop.code) ? stop : undefined
}

export function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

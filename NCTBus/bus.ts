import { strings } from "./localization"
import { type Stop, type Visit } from "./model"
import { withTimeout } from "./timeout"

const gateway = "https://nctx.arcticapi.com"

type LineLink = { name?: string; id?: string; operator?: string }
type StopRecord = {
  atcoCode?: string
  commonName?: string
  indicator?: string
  street?: string
  stopType?: string
  location?: { coordinates?: [number, number] }
  _links?: { "transmodel:line"?: LineLink[] }
}
type VisitRecord = {
  _links?: {
    "transmodel:line"?: LineLink
    "timetable:journey"?: { id?: string; date?: string }
  }
  destinationName?: string
  expectedArrivalTime?: string
  expectedDepartureTime?: string
  aimedArrivalTime?: string
  aimedDepartureTime?: string
  isRealTime?: boolean
  cancelled?: boolean
}

async function get<T>(path: string): Promise<T> {
  const controller = typeof AbortController === "undefined" ? undefined : new AbortController()
  async function request() {
    const response = await fetch(gateway + path, {
      timeout: 7,
      signal: controller?.signal,
    })
    if (!response.ok) throw new Error(strings.busServiceError(response.status))
    return await response.json() as T
  }
  try {
    return await withTimeout(request(), 10000, strings.busRequestTimedOut)
  } catch (error) {
    controller?.abort()
    throw error
  }
}

function toStop(record: StopRecord): Stop | null {
  const [longitude, latitude] = record.location?.coordinates ?? []
  if (!record.atcoCode || !record.commonName || record.stopType !== "bus"
    || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null
  return {
    code: record.atcoCode,
    name: record.commonName,
    detail: [record.indicator, record.street].filter(Boolean).join(" · "),
    latitude,
    longitude,
    lines: [...new Set((record._links?.["transmodel:line"] ?? [])
      .flatMap(line => line.name ? [line.name.toUpperCase()] : []))],
  }
}

export async function searchStops(query: string) {
  const result = await get<{ _embedded?: { "naptan:stop"?: StopRecord[] } }>(
    "/network/stops?search=" + encodeURIComponent(query)
  )
  return (result._embedded?.["naptan:stop"] ?? []).map(toStop)
    .filter((stop): stop is Stop => stop !== null)
}

export async function loadStop(code: string) {
  const stop = toStop(await get<StopRecord>("/network/stops/" + encodeURIComponent(code)))
  if (!stop) throw new Error(strings.stopCoordinatesMissing)
  return stop
}

export async function loadVisits(code: string): Promise<Visit[]> {
  const result = await get<{ _embedded?: { "timetable:visit"?: VisitRecord[] } }>(
    "/network/stops/" + encodeURIComponent(code) + "/visits"
  )
  return (result._embedded?.["timetable:visit"] ?? []).flatMap(record => {
    const link = record._links?.["transmodel:line"]
    const journey = record._links?.["timetable:journey"]
    const line = link?.name?.trim().toUpperCase()
    const choices = [
      { value: record.expectedArrivalTime, predicted: true, departure: false },
      { value: record.expectedDepartureTime, predicted: true, departure: true },
      { value: record.aimedArrivalTime, predicted: false, departure: false },
      { value: record.aimedDepartureTime, predicted: false, departure: true },
    ]
    for (const choice of choices) {
      const time = Date.parse(choice.value ?? "")
      if (!line || !Number.isFinite(time)) continue
      const lineId = (link?.id ?? (link?.operator ? link.operator + ":" + line : line)).toUpperCase()
      const aimedTime = record.aimedArrivalTime ?? record.aimedDepartureTime
      return [{
        journeyKey: journey?.id && journey.date
          ? JSON.stringify([journey.id, journey.date])
          : JSON.stringify([lineId, record.destinationName, aimedTime ?? time]),
        line,
        lineId,
        destination: record.destinationName ?? "",
        time,
        realTime: record.isRealTime === true && choice.predicted,
        cancelled: record.cancelled === true,
        departure: choice.departure,
      }]
    }
    return []
  }).sort((first, second) => first.time - second.time)
}

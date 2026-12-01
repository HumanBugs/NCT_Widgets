import { LiveActivity, Script } from "scripting"
import { strings } from "./localization"
import { loadVisits } from "./bus"
import { activityName, createActivity, type ActivityData } from "./live_activity"
import { activeWatches, activeWindowKeys, errorText, matchingVisits, nearestStop, onlyWatchedStop } from "./model"
import { locate, readWatches } from "./state"

const activityKey = "nct.activity.v1"
const activityStopKey = "nct.activity.stop.v1"
const mutedWindowsKey = "nct.activity.mutedWindows.v2"
const stopped: ActivityData = { stop: "", visits: [], fetchedAt: 0, message: strings.activityEnded }

async function currentActivity() {
  const id = Storage.get<string>(activityKey)
  if (!id) return null
  const state = await LiveActivity.getActivityState(id)
  return state === "active" || state === "stale" ? LiveActivity.from<ActivityData>(id, activityName) : null
}

async function endActivity() {
  const activity = await currentActivity()
  if (activity) await activity.end(stopped, { dismissTimeInterval: 0 })
  return activity !== null
}

export async function stopLive() {
  const keys = activeWindowKeys(readWatches(), Date.now())
  if (!Storage.set(mutedWindowsKey, keys)) throw new Error(strings.activitySaveError)
  await endActivity()
}

function eligible(time = Date.now()) {
  return activeWatches(readWatches(), time, Storage.get<string[]>(mutedWindowsKey) ?? [])
}

type Position = Awaited<ReturnType<typeof locate>>

const loading: ActivityData = { stop: "", visits: [], fetchedAt: 0, message: strings.loadingLocationAndArrivals }

async function finishOutsideWindow() {
  const now = Date.now()
  const muted = activeWindowKeys(readWatches(), now).length > 0
  const ended = await endActivity()
  return muted ? strings.activityPaused : ended ? stopped.message : strings.noActiveWindow
}

async function syncLive(getPosition: () => Promise<Position>) {
  if (!eligible().length) return finishOutsideWindow()
  if (!await LiveActivity.areActivitiesEnabled()) {
    throw new Error(strings.activitiesDisabled)
  }

  let activity = await currentActivity()
  if (!eligible().length) return finishOutsideWindow()
  if (!activity) {
    activity = createActivity()
    if (!await activity.start(loading, { staleDate: Date.now() + 120000 })) {
      throw new Error(strings.activityStartError)
    }
    if (!activity.activityId || !Storage.set(activityKey, activity.activityId)) {
      await activity.end(stopped, { dismissTimeInterval: 0 })
      throw new Error(strings.activitySaveError)
    }
  }

  let stage = strings.locationFailed
  let data: ActivityData
  let stopCode: string
  try {
    const watches = eligible()
    if (!watches.length) return finishOutsideWindow()
    let stop = onlyWatchedStop(watches)
    let position: Position | undefined
    if (!stop) {
      try {
        position = await getPosition()
        stop = nearestStop(watches, position)
      } catch (error) {
        const lastStop = Storage.get<{ id: string; code: string }>(activityStopKey)
        stop = lastStop && lastStop.id === activity.activityId
          ? watches.find(watch => watch.stop.code === lastStop.code)?.stop
          : undefined
        if (!stop) throw error
      }
    }
    if (!stop) return finishOutsideWindow()
    stopCode = stop.code
    stage = stop.name + " · " + strings.arrivalsFailed
    const arrivals = await loadVisits(stopCode)
    const current = eligible()
    if (!current.length) return finishOutsideWindow()
    const selected = position ? nearestStop(current, position) : onlyWatchedStop(current)
    if (selected ? selected.code !== stopCode : !current.some(watch => watch.stop.code === stopCode)) {
      return strings.activityStarted + " · " + strings.switchingStops
    }

    const visits = matchingVisits(arrivals, current.filter(watch => watch.stop.code === stopCode), true).slice(0, 3)
    data = {
      stop: stop.name,
      visits,
      fetchedAt: Date.now(),
      message: visits.length ? "" : strings.noArrivalsInWindow,
    }
  } catch (error) {
    if (!eligible().length) return finishOutsideWindow()
    const message = stage + " · " + errorText(error)
    await activity.update({ ...loading, message }, { staleDate: Date.now() + 120000 })
    return strings.activityStarted + " · " + message
  }

  await activity.update(data, { staleDate: data.fetchedAt + 120000 })
  Storage.set(activityStopKey, { id: activity.activityId, code: stopCode })
  return strings.liveActivity + " · " + data.stop
}

function nextDelay(now: number) {
  const untilMinute = 60000 - now % 60000
  const active = eligible(now)
  if (!active.length) return untilMinute
  const current = active.flatMap(watch => watch.windows.map(window => window.id)).join(",")
  const next = eligible(now + untilMinute).flatMap(watch => watch.windows.map(window => window.id)).join(",")
  return current === next ? 45000 : Math.min(45000, untilMinute)
}

export function watchSchedule(onStatus: (message: string) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let running: Promise<void> | undefined
  let rerun = false
  let closed = false
  let keepingAlive = false
  let triedKeepAlive = false
  let position: Position | undefined

  async function refresh() {
    if (!closed && eligible().length && !triedKeepAlive && typeof BackgroundKeeper !== "undefined"
      && typeof Script.hasFullAccess === "function" && Script.hasFullAccess()) {
      triedKeepAlive = true
      try {
        const acquired = await BackgroundKeeper.keepAlive()
        keepingAlive = keepingAlive || acquired
      } catch (error) {
        console.error(errorText(error))
      }
    }

    try {
      const status = await syncLive(async () => {
        if (!position || Date.now() - position.timestamp >= 120000) {
          position = await locate(true).catch(() => locate(false, 1500))
        }
        return position
      })
      onStatus(status)
    } catch (error) {
      onStatus(errorText(error))
    }

    try {
      if (closed || !eligible().length || (keepingAlive && !await currentActivity())) {
        triedKeepAlive = false
        if (keepingAlive) {
          await BackgroundKeeper.stopKeepAlive()
          keepingAlive = false
        }
      }
    } catch (error) {
      console.error(errorText(error))
    }
    if (!closed && readWatches().length) {
      timer = setTimeout(wake, nextDelay(Date.now()))
    }
  }

  function wake() {
    if (closed) return
    if (timer !== undefined) clearTimeout(timer)
    if (running) {
      rerun = true
      return
    }
    running = refresh().catch(error => onStatus(errorText(error))).finally(() => {
      running = undefined
      if (rerun) {
        rerun = false
        wake()
      }
    })
  }

  async function close() {
    closed = true
    if (timer !== undefined) clearTimeout(timer)
    await running
    if (keepingAlive) await BackgroundKeeper.stopKeepAlive()
  }

  function resume() {
    triedKeepAlive = false
    wake()
  }

  return { wake, resume, close }
}

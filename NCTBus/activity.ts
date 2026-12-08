import { LiveActivity } from "scripting"
import { strings } from "./localization"
import { readArrivalReminderMinutes, syncArrivalReminders } from "./arrival_notifications"
import { backgroundLocationEnabled, backgroundLocationSession } from "./background_location"
import { loadVisits } from "./bus"
import { logDiagnostic } from "./diagnostics"
import { activityName, createActivity, type ActivityData } from "./live_activity"
import { activeWatches, activeWindowKeys, errorText, matchingVisits, nearestStop, onlyWatchedStop, type Stop, type Visit } from "./model"
import { locate, readWatches } from "./state"
import { withTimeout } from "./timeout"

const activityKey = "nct.activity.v1"
const activityStopKey = "nct.activity.stop.v1"
const mutedWindowsKey = "nct.activity.mutedWindows.v2"
const stopped: ActivityData = { stop: "", visits: [], fetchedAt: 0, message: strings.activityEnded }

type Activity = ReturnType<typeof createActivity>
type SavedActivity = string | { id: string }
let liveInstance: Activity | undefined

function readSavedActivity() {
  return Storage.get<SavedActivity>(activityKey)
}

async function currentActivity() {
  const saved = readSavedActivity()
  const id = typeof saved === "string" ? saved : saved?.id
  if (!id) return null
  logDiagnostic("activity.state.begin")
  const state = await withTimeout(LiveActivity.getActivityState(id), 5000, strings.activityStateTimedOut)
  logDiagnostic("activity.state.end", { state })
  if (state !== "active" && state !== "stale") {
    liveInstance = undefined
    return null
  }
  if (liveInstance?.activityId !== id) liveInstance = LiveActivity.from<ActivityData>(id, activityName) ?? undefined
  return liveInstance ?? null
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

function readMutedWindows() {
  return Storage.get<string[]>(mutedWindowsKey) ?? []
}

export function isLivePaused() {
  const active = activeWindowKeys(readWatches(), Date.now())
  if (!active.length) return false
  const muted = readMutedWindows()
  return active.every(key => muted.includes(key))
}

export function resumeLive() {
  const active = new Set(activeWindowKeys(readWatches(), Date.now()))
  const muted = readMutedWindows()
  const remaining = muted.filter(key => !active.has(key))
  if (remaining.length !== muted.length && !Storage.set(mutedWindowsKey, remaining)) {
    throw new Error(strings.activitySaveError)
  }
}

function eligible(time = Date.now()) {
  return activeWatches(readWatches(), time, readMutedWindows())
}

type Position = Awaited<ReturnType<typeof locate>>

const loading: ActivityData = { stop: "", visits: [], fetchedAt: 0, message: strings.loadingLocationAndArrivals }

async function finishOutsideWindow() {
  const paused = isLivePaused()
  const ended = await endActivity()
  return paused ? strings.activityPaused : ended ? stopped.message : strings.noActiveWindow
}

async function prepareActivity(canReplaceLegacy: boolean) {
  if (!await withTimeout(LiveActivity.areActivitiesEnabled(), 5000, strings.activityStateTimedOut)) {
    throw new Error(strings.activitiesDisabled)
  }

  let activity = await currentActivity()
  if (!eligible().length) return null
  if (activity && canReplaceLegacy && typeof readSavedActivity() === "string") {
    // Older versions set a start deadline that could survive successful updates.
    logDiagnostic("activity.replaceLegacy")
    const ended: unknown = await activity.end(stopped, { dismissTimeInterval: 0 })
    if (ended === false) throw new Error(strings.activityEndError)
    activity = null
    liveInstance = undefined
    if (!eligible().length) return null
  }
  if (!activity) {
    activity = createActivity()
    logDiagnostic("activity.start.begin")
    const started = await activity.start(loading)
    logDiagnostic("activity.start.end", { started })
    if (!started) {
      throw new Error(strings.activityStartError)
    }
    if (!activity.activityId || !Storage.set(activityKey, { id: activity.activityId })) {
      await activity.end(stopped, { dismissTimeInterval: 0 })
      throw new Error(strings.activitySaveError)
    }
    liveInstance = activity
  }
  return activity
}

async function syncLive(
  getPosition: () => Promise<Position>,
  canReplaceLegacy: boolean,
  onArrivals: (stop: Stop, arrivals: Visit[]) => void,
) {
  if (!eligible().length) return finishOutsideWindow()
  let activity: Activity | null = null
  let activityError = ""
  try {
    activity = await prepareActivity(canReplaceLegacy)
  } catch (error) {
    activityError = errorText(error)
    if (!readArrivalReminderMinutes()) throw error
  }
  if (!eligible().length) return finishOutsideWindow()

  let stage = strings.locationFailed
  let data: ActivityData
  let stopCode: string
  try {
    const watches = eligible()
    if (!watches.length) return finishOutsideWindow()
    let stop = onlyWatchedStop(watches)
    let position: Position | undefined
    if (!stop) {
      logDiagnostic("location.begin")
      try {
        position = await getPosition()
        logDiagnostic("location.end")
        stop = nearestStop(watches, position)
      } catch (error) {
        const lastStop = Storage.get<{ id: string; code: string }>(activityStopKey)
        stop = lastStop && lastStop.id === activity?.activityId
          ? watches.find(watch => watch.stop.code === lastStop.code)?.stop
          : undefined
        logDiagnostic("location.failed", { usingLastStop: Boolean(stop) })
        if (!stop) throw error
      }
    }
    if (!stop) return finishOutsideWindow()
    stopCode = stop.code
    stage = stop.name + " · " + strings.arrivalsFailed
    logDiagnostic("arrivals.begin")
    const arrivals = await loadVisits(stopCode)
    logDiagnostic("arrivals.end", { count: arrivals.length })
    const current = eligible()
    if (!current.length) return finishOutsideWindow()
    const selected = position ? nearestStop(current, position) : onlyWatchedStop(current)
    if (selected ? selected.code !== stopCode : !current.some(watch => watch.stop.code === stopCode)) {
      return strings.activityStarted + " · " + strings.switchingStops
    }

    const visits = matchingVisits(arrivals, current.filter(watch => watch.stop.code === stopCode), true).slice(0, 3)
    onArrivals(stop, arrivals)
    data = {
      stop: stop.name,
      visits,
      fetchedAt: Date.now(),
      message: visits.length ? "" : strings.noArrivalsInWindow,
    }
  } catch (error) {
    logDiagnostic("arrivals.refreshFailed", { errorType: error instanceof Error ? error.name : undefined })
    if (!eligible().length) return finishOutsideWindow()
    const message = stage + " · " + errorText(error)
    if (!activity) return activityError + " · " + message
    await updateActivity(activity, { ...loading, message })
    return strings.activityStarted + " · " + message
  }

  if (!activity) return activityError
  await updateActivity(activity, data)
  Storage.set(activityStopKey, { id: activity.activityId, code: stopCode })
  return strings.liveActivity + " · " + data.stop
}

async function updateActivity(activity: Activity, data: ActivityData) {
  logDiagnostic("activity.update.begin", { fetchedAt: data.fetchedAt || undefined, count: data.visits.length })
  const sdkResult: unknown = await activity.update(data)
  // Scripting can return true even when ActivityKit rejects the local update.
  logDiagnostic("activity.update.end", { sdkReturned: typeof sdkResult === "boolean" ? sdkResult : undefined })
  if (sdkResult === false) throw new Error(strings.activityUpdateError)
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
  let foregroundWake = false
  let inForeground = false
  let closed = false
  let keepingAlive = false
  let pendingKeepAlive: Promise<boolean> | undefined
  let position: Position | undefined
  let refreshDueAt: number | undefined
  const locationSession = backgroundLocationSession(() => !closed && backgroundLocationEnabled() && eligible().length > 0)

  async function ensureKeepAlive() {
    if (typeof BackgroundKeeper === "undefined") {
      logDiagnostic("keeper.unavailable")
      return false
    }
    try {
      if (keepingAlive && await withTimeout(BackgroundKeeper.isActive, 5000, strings.backgroundRefreshUnavailable)) {
        logDiagnostic("keeper.active")
        return true
      }
      // Reuse an outstanding request if the native bridge hasn't answered yet.
      if (!pendingKeepAlive) logDiagnostic("keeper.request.begin")
      pendingKeepAlive ??= BackgroundKeeper.keepAlive().then(async acquired => {
        logDiagnostic("keeper.request.end", { acquired })
        if (acquired) {
          keepingAlive = true
          if (closed || backgroundLocationEnabled() || !eligible().length) await releaseKeepAlive()
        }
        return acquired && keepingAlive
      }).finally(() => { pendingKeepAlive = undefined })
      return await withTimeout(pendingKeepAlive, 5000, strings.backgroundRefreshUnavailable)
    } catch (error) {
      logDiagnostic("keeper.failed", { errorType: error instanceof Error ? error.name : undefined })
      console.error(errorText(error))
      return false
    }
  }

  async function releaseKeepAlive() {
    if (!keepingAlive) return
    keepingAlive = false
    try {
      await BackgroundKeeper.stopKeepAlive()
      logDiagnostic("keeper.released")
    } catch (error) {
      keepingAlive = true
      throw error
    }
  }

  async function refresh(canReplaceLegacy: boolean) {
    const activeWindow = eligible().length > 0
    const useLocation = backgroundLocationEnabled()
    logDiagnostic("refresh.begin", {
      activeWindow,
      timerLateMs: refreshDueAt === undefined ? undefined : Math.max(0, Date.now() - refreshDueAt),
    })
    refreshDueAt = undefined
    let backgroundStatus: string | undefined
    if (useLocation) {
      await releaseKeepAlive()
      if (activeWindow && !closed) backgroundStatus = await locationSession.ensure(inForeground, canReplaceLegacy)
    } else if (activeWindow && !await ensureKeepAlive()) {
      backgroundStatus = strings.backgroundRefreshUnavailable
    }
    if (closed) return
    let reminderUpdate: Promise<string> | undefined
    function updateReminders(stop?: Stop, arrivals?: Visit[]) {
      return syncArrivalReminders(eligible, stop && arrivals ? { stop, arrivals } : undefined).then(
        () => "",
        error => {
          logDiagnostic("reminders.failed", { errorType: error instanceof Error ? error.name : undefined })
          return strings.arrivalReminderFailed
        },
      )
    }
    let status: string
    try {
      status = await syncLive(async () => {
        const latest = locationSession.position()
        if (latest && Date.now() - latest.timestamp < 120000) return latest
        if (!position || Date.now() - position.timestamp >= 120000) {
          position = await locate(true).catch(() => locate(false, 1500))
        }
        return position
      }, canReplaceLegacy, (stop, arrivals) => {
        reminderUpdate = updateReminders(stop, arrivals)
      })
    } catch (error) {
      logDiagnostic("refresh.failed", { errorType: error instanceof Error ? error.name : undefined })
      status = errorText(error)
    }
    const reminderStatus = await (reminderUpdate ?? updateReminders())
    onStatus([status, eligible().length ? backgroundStatus : undefined, reminderStatus].filter(Boolean).join(" · "))

    try {
      if (keepingAlive && (closed || !eligible().length || (!readArrivalReminderMinutes() && !await currentActivity()))) {
        await releaseKeepAlive()
      }
    } catch (error) {
      console.error(errorText(error))
    }
  }

  function wake() {
    if (closed) return
    stopUnusedLocation()
    if (timer !== undefined) clearTimeout(timer)
    if (running) {
      rerun = true
      return
    }
    const canReplaceLegacy = foregroundWake
    foregroundWake = false
    running = refresh(canReplaceLegacy).catch(error => {
      logDiagnostic("refresh.failed", { errorType: error instanceof Error ? error.name : undefined })
      onStatus(errorText(error))
    }).finally(() => {
      stopUnusedLocation()
      logDiagnostic("refresh.end")
      running = undefined
      if (rerun) {
        rerun = false
        wake()
      } else if (!closed && readWatches().length) {
        const now = Date.now()
        const delay = nextDelay(now)
        refreshDueAt = now + delay
        timer = setTimeout(wake, delay)
      }
    })
  }

  async function close() {
    closed = true
    if (timer !== undefined) clearTimeout(timer)
    stopUnusedLocation()
    await running
    await releaseKeepAlive()
  }

  function wakeInForeground() {
    inForeground = true
    foregroundWake = true
    wake()
  }

  function didEnterBackground() {
    inForeground = false
    foregroundWake = false
    wake()
  }

  function stopUnusedLocation() {
    if (!closed && backgroundLocationEnabled() && eligible().length) return
    try {
      locationSession.stop()
    } catch (error) {
      console.error(errorText(error))
    }
  }

  return { wake, wakeInForeground, didEnterBackground, stopUnusedLocation, close }
}

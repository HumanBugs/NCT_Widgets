import { LiveActivity, Script } from "scripting"
import { loadVisits } from "./bus"
import { activityName, createActivity, type ActivityData } from "./live_activity"
import { activeWatches, activeWindowKeys, errorText, matchingVisits, nearestStop } from "./model"
import { locate, readWatches } from "./state"

const activityKey = "nct.activity.v1"
const mutedWindowsKey = "nct.activity.mutedWindows.v2"
const stopped: ActivityData = { stop: "", visits: [], fetchedAt: 0, message: "实时活动已结束" }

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
  if (!Storage.set(mutedWindowsKey, keys)) throw new Error("无法保存实时活动状态")
  await endActivity()
}

function eligible(time = Date.now()) {
  return activeWatches(readWatches(), time, Storage.get<string[]>(mutedWindowsKey) ?? [])
}

type Position = Awaited<ReturnType<typeof locate>>

const loading: ActivityData = { stop: "", visits: [], fetchedAt: 0, message: "正在获取定位和班次…" }

async function finishOutsideWindow() {
  const now = Date.now()
  const muted = activeWindowKeys(readWatches(), now).length > 0
  const ended = await endActivity()
  return muted ? "当前时段的实时活动已暂停" : ended ? stopped.message : "当前未到关注时段"
}

export async function syncLive(getPosition: () => Promise<Position> = () => locate(true)) {
  if (!eligible().length) return finishOutsideWindow()
  if (!await LiveActivity.areActivitiesEnabled()) {
    throw new Error("iOS 未允许 Scripting 实时活动，请检查系统设置")
  }

  let activity = await currentActivity()
  if (!eligible().length) return finishOutsideWindow()
  if (!activity) {
    activity = createActivity()
    if (!await activity.start(loading, { staleDate: Date.now() + 120000 })) {
      throw new Error(Script.env === "intent"
        ? "后台快捷指令未能创建实时活动。请在时段内解锁并打开 NCTBus 验证前台启动"
        : "Scripting 未能创建实时活动，请检查手机的实时活动权限后重新打开 NCTBus")
    }
    if (!activity.activityId || !Storage.set(activityKey, activity.activityId)) {
      await activity.end(stopped, { dismissTimeInterval: 0 })
      throw new Error("无法保存实时活动状态")
    }
  }

  let stage = "定位失败"
  let data: ActivityData
  try {
    const position = await getPosition().catch(() => locate(false, 1500))
    const watches = eligible()
    const stop = nearestStop(watches, position)
    if (!stop) return finishOutsideWindow()
    stage = stop.name + " · 获取班次失败"
    const arrivals = await loadVisits(stop.code)
    const current = eligible()
    if (!current.length) return finishOutsideWindow()
    if (nearestStop(current, position)?.code !== stop.code) {
      return "已启动 · 正在切换站台"
    }

    const visits = matchingVisits(arrivals, current.filter(watch => watch.stop.code === stop.code), true).slice(0, 3)
    data = {
      stop: stop.name,
      visits,
      fetchedAt: Date.now(),
      message: visits.length ? "" : "暂无符合关注时段的近期班次",
    }
  } catch (error) {
    if (!eligible().length) return finishOutsideWindow()
    const message = stage + " · " + errorText(error)
    await activity.update({ ...loading, message }, { staleDate: Date.now() + 120000 })
    return "已启动 · " + message
  }

  await activity.update(data, { staleDate: data.fetchedAt + 120000 })
  return "实时活动 · " + data.stop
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
    try {
      const status = await syncLive(async () => {
        if (!position || Date.now() - position.timestamp >= 120000) position = await locate(true)
        return position
      })
      onStatus(status)
    } catch (error) {
      onStatus(errorText(error))
    }

    const stillActive = eligible().length > 0
    try {
      if (!stillActive || closed) {
        triedKeepAlive = false
        if (keepingAlive) {
          await BackgroundKeeper.stopKeepAlive()
          keepingAlive = false
        }
      } else if (!triedKeepAlive && typeof BackgroundKeeper !== "undefined"
        && typeof Script.hasFullAccess === "function" && Script.hasFullAccess() && await currentActivity()) {
        triedKeepAlive = true
        keepingAlive = await BackgroundKeeper.keepAlive()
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

  return { wake, close }
}

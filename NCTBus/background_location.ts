import { logDiagnostic } from "./diagnostics"
import { strings } from "./localization"
import { withTimeout } from "./timeout"

const preferenceKey = "nct.activity.backgroundLocation.v1"

export function backgroundLocationEnabled() {
  return Storage.get<boolean>(preferenceKey) === true
}

export function setBackgroundLocationEnabled(enabled: boolean) {
  if (!Storage.set(preferenceKey, enabled)) throw new Error(strings.activitySaveError)
}

type Position = NonNullable<Awaited<ReturnType<typeof Location.requestCurrent>>>

export function backgroundLocationSession(isNeeded: () => boolean) {
  let settings: { allowsBackground: boolean; pausesAutomatically: boolean } | undefined
  let pending: Promise<string> | undefined
  let failed: string | undefined
  let active = false
  let latest: Position | undefined

  function receive(position: Position) {
    if (!settings || !Number.isFinite(position.latitude) || !Number.isFinite(position.longitude)
      || !Number.isFinite(position.timestamp) || (latest && position.timestamp < latest.timestamp)) return
    if (!latest) logDiagnostic("backgroundLocation.firstFix")
    latest = position
  }

  function stop() {
    if (!settings) return
    const previous = settings
    settings = undefined
    active = false
    latest = undefined
    try {
      try {
        Location.removeLocationListener(receive)
      } finally {
        Location.stopUpdatingLocation()
      }
    } finally {
      try {
        Location.setPausesLocationUpdatesAutomatically(previous.pausesAutomatically)
      } finally {
        Location.setAllowsBackgroundLocationUpdates(previous.allowsBackground)
      }
    }
    logDiagnostic("backgroundLocation.stopped")
  }

  async function start() {
    try {
      if (typeof Location === "undefined" || typeof Location.startUpdatingLocation !== "function"
        || typeof Location.setAllowsBackgroundLocationUpdates !== "function"
        || typeof Location.setPausesLocationUpdatesAutomatically !== "function"
        || typeof Location.addLocationListener !== "function" || typeof Location.removeLocationListener !== "function"
        || typeof Location.stopUpdatingLocation !== "function") {
        return failed = strings.backgroundLocationUnsupported
      }
      const previous = {
        allowsBackground: Location.allowsBackgroundLocationUpdates,
        pausesAutomatically: Location.pausesLocationUpdatesAutomatically,
      }
      settings = previous
      Location.setAllowsBackgroundLocationUpdates(true)
      Location.setPausesLocationUpdatesAutomatically(false)
      Location.addLocationListener(receive)
      logDiagnostic("backgroundLocation.start")
      const { mode } = await Location.startUpdatingLocation({ requestAlwaysAuthorization: true })
      logDiagnostic("backgroundLocation.authorization", { mode })
      if (settings !== previous) {
        // The session was cancelled while the native permission request was still pending.
        Location.stopUpdatingLocation()
        return strings.backgroundLocationInactive
      }
      if (!isNeeded() || mode !== "always") {
        stop()
        if (mode !== "always") return failed = strings.backgroundLocationPermission
        return strings.backgroundLocationInactive
      }
      active = true
      logDiagnostic("backgroundLocation.active")
      return strings.backgroundLocationActive
    } catch (error) {
      logDiagnostic("backgroundLocation.failed", { errorType: error instanceof Error ? error.name : undefined })
      stop()
      return failed = strings.backgroundLocationUnavailable
    }
  }

  async function ensure(inForeground: boolean, retry: boolean) {
    if (active) return strings.backgroundLocationActive
    if (retry) failed = undefined
    if (!pending) {
      if (failed) return failed
      if (!inForeground) return strings.backgroundLocationInactive
      pending = start().finally(() => { pending = undefined })
    }
    try {
      return await withTimeout(pending, 5000, strings.backgroundLocationPending)
    } catch (error) {
      if (error instanceof Error && error.name === "TimeoutError") return strings.backgroundLocationPending
      throw error
    }
  }

  return { ensure, stop, position: () => latest }
}

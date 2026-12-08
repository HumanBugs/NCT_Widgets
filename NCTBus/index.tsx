import {
  Button, List, Navigation, NavigationStack, Script, Section, Text, Toggle, useEffect, useRef, useState, VStack, Widget,
} from "scripting"
import { strings } from "./localization"
import { isLivePaused, resumeLive, stopLive, watchSchedule } from "./activity"
import { readArrivalReminderMinutes, saveArrivalReminderMinutes } from "./arrival_notifications"
import { ArrivalRow } from "./arrival_views"
import { backgroundLocationEnabled, setBackgroundLocationEnabled } from "./background_location"
import { loadVisits } from "./bus"
import { diagnosticEnvironment, diagnosticsEnabled, exportDiagnostics, logDiagnostic, setDiagnosticsEnabled } from "./diagnostics"
import { WatchEditor } from "./editor"
import {
  distanceMeters, errorText, inWindow, matchingVisits, timeLabel, watchesByDistance, windowLabel,
  type Coordinates, type Visit, type Watch,
} from "./model"
import { defaultTicketURL, locate, readTicketURL, readWatches, saveWatches, syncWatches, watchKey } from "./state"

type Board = { visits: Visit[]; time: number; error?: string }
type ActivityCheck = { time: number; message: string }
type StatusListener = (check: ActivityCheck) => void
type HomeProps = {
  scheduler: ReturnType<typeof watchSchedule>
  observeActivity: (listener: StatusListener) => () => void
}

function Home({ scheduler, observeActivity }: HomeProps) {
  const [watches, setWatches] = useState(readWatches)
  const [boards, setBoards] = useState<Record<string, Board>>({})
  const [location, setLocation] = useState<Coordinates | null>(null)
  const [locationUnavailable, setLocationUnavailable] = useState(false)
  const [notice, setNotice] = useState("")
  const [activityCheck, setActivityCheck] = useState<ActivityCheck | null>(null)
  const [livePaused, setLivePaused] = useState(isLivePaused)
  const [reminderMinutes, setReminderMinutes] = useState(readArrivalReminderMinutes)
  const [useBackgroundLocation, setUseBackgroundLocation] = useState(backgroundLocationEnabled)
  const [recordDiagnostics, setRecordDiagnostics] = useState(diagnosticsEnabled)
  const [ticketURL] = useState(readTicketURL)
  const [syncing, setSyncing] = useState(false)
  const [syncStatus, setSyncStatus] = useState("")
  const syncBusy = useRef(false)
  const settingsBusy = useRef(false)
  const activityActionBusy = useRef(false)
  useEffect(() => observeActivity(check => {
    setActivityCheck(check)
    setLivePaused(isLivePaused())
  }), [observeActivity])

  async function refreshWatches() {
    if (syncBusy.current) return
    syncBusy.current = true
    setSyncing(true)
    try {
      const { available, changed } = await syncWatches()
      setSyncStatus(available ? strings.watchSyncUpToDate : strings.watchSyncUnavailable)
      if (changed) {
        setWatches(readWatches())
        setLivePaused(isLivePaused())
        scheduler.wakeInForeground()
        void Widget.reloadAll()
      }
    } catch {
      setSyncStatus(strings.watchSyncFailed)
    } finally {
      syncBusy.current = false
      setSyncing(false)
    }
  }

  useEffect(() => {
    const onPhase = (phase: "active" | "inactive" | "background") => {
      if (phase === "active") void refreshWatches()
    }
    const events = typeof AppEvents === "undefined" ? undefined : AppEvents.scenePhase
    events?.addListener(onPhase)
    const unlistenResume = typeof Script.onResume === "function"
      ? Script.onResume(() => { void refreshWatches() })
      : undefined
    void refreshWatches()
    return () => {
      events?.removeListener(onPhase)
      unlistenResume?.()
    }
  }, [scheduler])

  useEffect(() => {
    const codes = [...new Set(watches.map(watch => watch.stop.code))]
    if (!codes.length) return

    let disposed = false
    let boardTimer: ReturnType<typeof setTimeout> | undefined
    let locationTimer: ReturnType<typeof setTimeout> | undefined
    let fetchingBoards = false
    let fetchingLocation = false

    async function fetchBoards() {
      if (disposed || fetchingBoards) return
      if (boardTimer !== undefined) clearTimeout(boardTimer)
      fetchingBoards = true
      const entries = await Promise.all(codes.map(async (code): Promise<[string, Board]> => {
        try {
          const visits = await loadVisits(code)
          return [code, { visits, time: Date.now() }]
        } catch (error) {
          return [code, { visits: [], time: Date.now(), error: errorText(error) }]
        }
      }))
      fetchingBoards = false
      if (!disposed) {
        setBoards(Object.fromEntries(entries))
        boardTimer = setTimeout(fetchBoards, 45000)
      }
    }

    async function fetchLocation() {
      if (disposed || fetchingLocation) return
      if (locationTimer !== undefined) clearTimeout(locationTimer)
      fetchingLocation = true
      const position = await locate(true).catch(() => null)
      fetchingLocation = false
      if (!disposed) {
        setLocation(position)
        setLocationUnavailable(!position)
        locationTimer = setTimeout(fetchLocation, 120000)
      }
    }

    function refresh() {
      void fetchBoards()
      void fetchLocation()
    }

    const onPhase = (phase: "active" | "inactive" | "background") => {
      if (phase === "active") refresh()
    }
    const events = typeof AppEvents === "undefined" ? undefined : AppEvents.scenePhase
    events?.addListener(onPhase)
    refresh()
    return () => {
      disposed = true
      events?.removeListener(onPhase)
      if (boardTimer !== undefined) clearTimeout(boardTimer)
      if (locationTimer !== undefined) clearTimeout(locationTimer)
    }
  }, [watches])

  function persist(values: Watch[]) {
    setWatches(saveWatches(values))
    setLivePaused(isLivePaused())
    scheduler.wakeInForeground()
    void Widget.reloadAll()
    void refreshWatches()
  }

  function changeBackgroundLocation(value: boolean) {
    try {
      setBackgroundLocationEnabled(value)
      setUseBackgroundLocation(value)
      setNotice("")
      scheduler.wakeInForeground()
    } catch (error) {
      setNotice(errorText(error))
    }
  }

  async function changeArrivalReminder() {
    try {
      const input = await Dialog.prompt({
        title: strings.arrivalReminder,
        message: strings.arrivalReminderPrompt,
        defaultValue: String(reminderMinutes),
        selectAll: true,
        keyboardType: "numberPad",
        confirmLabel: strings.save,
        cancelLabel: strings.cancel,
      })
      if (input === null) return
      setReminderMinutes(saveArrivalReminderMinutes(input))
      scheduler.wakeInForeground()
    } catch (error) {
      await Dialog.alert({ title: strings.arrivalReminder, message: errorText(error), buttonLabel: strings.ok })
    }
  }

  async function changeDiagnostics(value: boolean) {
    try {
      setDiagnosticsEnabled(value)
      setRecordDiagnostics(value)
      if (value) scheduler.wake()
    } catch (error) {
      await Dialog.alert({ title: strings.diagnostics, message: errorText(error), buttonLabel: strings.ok })
    }
  }

  async function exportLog() {
    try {
      await exportDiagnostics()
    } catch (error) {
      await Dialog.alert({ title: strings.diagnostics, message: errorText(error), buttonLabel: strings.ok })
    }
  }

  async function edit(watch?: Watch) {
    if (settingsBusy.current) return
    settingsBusy.current = true
    try {
      const updated = await Navigation.present<Watch | null>({ element: <WatchEditor watch={watch} /> })
      if (!updated) return
      const current = readWatches()
      persist(watch ? current.map(item => watchKey(item) === watchKey(watch) ? updated : item) : [...current, updated])
    } catch (error) {
      setNotice(errorText(error))
    } finally {
      settingsBusy.current = false
    }
  }

  async function remove(watch: Watch) {
    if (!await Dialog.confirm({
      title: strings.deleteWatch,
      message: watch.stop.name + " · " + watch.lines.join(strings.listSeparator),
      confirmLabel: strings.delete,
      cancelLabel: strings.cancel,
    })) return
    try {
      persist(readWatches().filter(item => watchKey(item) !== watchKey(watch)))
    } catch (error) {
      setNotice(errorText(error))
    }
  }

  async function changeLivePause(resume: boolean) {
    if (activityActionBusy.current) return
    activityActionBusy.current = true
    try {
      if (resume) resumeLive()
      else {
        const stopping = stopLive()
        scheduler.stopUnusedLocation()
        await stopping
      }
      setNotice("")
    } catch (error) {
      setNotice(errorText(error))
    } finally {
      activityActionBusy.current = false
      setLivePaused(isLivePaused())
      scheduler.wakeInForeground()
    }
  }

  async function openTickets() {
    try {
      if (!await Safari.openURL(ticketURL)) {
        setNotice(strings.ticketError)
      }
    } catch (error) {
      setNotice(errorText(error))
    }
  }

  const byStop = new Map<string, Watch[]>()
  for (const watch of watchesByDistance(watches, location)) {
    const group = byStop.get(watch.stop.code)
    if (group) group.push(watch)
    else byStop.set(watch.stop.code, [watch])
  }

  return <NavigationStack>
    <List navigationTitle={strings.appTitle}>
      <Section>
        <Button title={strings.addWatch} systemImage="plus.circle" action={() => edit()} />
        {watches.length && locationUnavailable
          ? <Text font="footnote" foregroundStyle="secondaryLabel">{strings.locationUnavailable}</Text> : null}
      </Section>
      {watches.length ? <Section header={<Text>{strings.activityStatus}</Text>}>
        <Text font="footnote">
          {activityCheck ? timeLabel(activityCheck.time) + " · " + activityCheck.message : strings.checkingWindows}
        </Text>
      </Section> : null}
      {[...byStop.values()].map(group => {
        const { stop } = group[0]
        const board = boards[stop.code]
        const visits = matchingVisits(board?.visits ?? [], group, true)
        const distance = location ? " · " + strings.distance(Math.round(distanceMeters(location, stop))) : ""
        const now = Date.now()
        return <Section key={stop.code} header={<Text>{stop.name}</Text>}>
          {group.flatMap(watch => [
            <VStack key={watch.id} alignment="leading" spacing={3}>
              <Text font="subheadline">{watch.lines.join(strings.listSeparator)}</Text>
              {watch.windows.map(window => <Text key={window.id} font="caption">{windowLabel(window)}</Text>)}
            </VStack>,
            <Button key={watch.id + ":edit"} title={strings.editWatch} action={() => edit(watch)} />,
            <Button key={watch.id + ":delete"} title={strings.deleteWatch}
              role="destructive" action={() => remove(watch)} />,
          ])}
          <Text font="caption" foregroundStyle="secondaryLabel">
            {stop.code + distance + " · " + (group.some(watch => inWindow(watch, now)) ? strings.insideWindow : strings.outsideWindow)
              + (board && !board.error ? " · " + strings.updatedAt(timeLabel(board.time)) : "")}
          </Text>
          {!board || board.error || !visits.length
            ? <Text foregroundStyle="secondaryLabel">
              {!board ? strings.loading : board.error ?? strings.noArrivalsInWindow}
            </Text> : null}
          {visits.map((visit, index) => <ArrivalRow key={index} visit={visit} />)}
        </Section>
      })}
      <Section header={<Text>{strings.quickActions}</Text>}>
        <Button title={ticketURL === defaultTicketURL ? strings.openNCTX : strings.openTickets}
          systemImage="qrcode" action={openTickets} />
        <Button title={livePaused ? strings.resumeActivity : strings.endActivity}
          action={() => changeLivePause(livePaused)} />
        {notice ? <Text font="footnote" foregroundStyle="secondaryLabel">{notice}</Text> : null}
      </Section>
      <Section header={<Text>{strings.arrivalReminder}</Text>}>
        <Button title={strings.arrivalReminderValue(reminderMinutes)} action={changeArrivalReminder} />
      </Section>
      <Section header={<Text>{strings.watchSync}</Text>}>
        <Button title={syncing ? strings.watchSyncInProgress : strings.watchSyncNow}
          systemImage="arrow.trianglehead.2.clockwise.rotate.90" action={refreshWatches} disabled={syncing} />
        {syncStatus ? <Text font="footnote" foregroundStyle="secondaryLabel">{syncStatus}</Text> : null}
      </Section>
      <Section footer={<Text>{strings.backgroundLocationDescription}</Text>}>
        <Toggle title={strings.backgroundLocationToggle} value={useBackgroundLocation}
          onChanged={changeBackgroundLocation} />
      </Section>
      <Section header={<Text>{strings.diagnostics}</Text>} footer={<Text>{strings.diagnosticsLocation}</Text>}>
        <Toggle title={strings.enableDiagnostics} value={recordDiagnostics} onChanged={changeDiagnostics} />
        <Button title={strings.exportDiagnostics} systemImage="square.and.arrow.up" action={exportLog} />
      </Section>
    </List>
  </NavigationStack>
}

async function run() {
  let latestCheck: ActivityCheck | undefined
  let statusListener: StatusListener | undefined
  const scheduler = watchSchedule(message => {
    latestCheck = { time: Date.now(), message }
    statusListener?.(latestCheck)
  })
  function observeActivity(listener: StatusListener) {
    statusListener = listener
    if (latestCheck) listener(latestCheck)
    return () => {
      if (statusListener === listener) statusListener = undefined
    }
  }
  const events = typeof AppEvents === "undefined" ? undefined : AppEvents.scenePhase
  const onPhase = (phase: "active" | "inactive" | "background") => {
    logDiagnostic("app.phase", { phase })
    if (phase === "active") scheduler.wakeInForeground()
    if (phase === "background") scheduler.didEnterBackground()
  }
  let unlistenResume: (() => void) | undefined
  let unlistenMinimize: (() => void) | undefined
  try {
    // A swipe dismissal should hide the UI while the Live Activity scheduler keeps running.
    if (typeof Script.enableMinimize === "function") Script.enableMinimize()
    events?.addListener(onPhase)
    if (typeof Script.onResume === "function") {
      unlistenResume = Script.onResume(details => {
        logDiagnostic("script.resumed")
        if (details?.resumeFromMinimized) scheduler.wakeInForeground()
        else scheduler.wake()
      })
    }
    if (typeof Script.onMinimize === "function") {
      unlistenMinimize = Script.onMinimize(() => logDiagnostic("script.minimized"))
    }
    if (diagnosticsEnabled()) logDiagnostic("script.started", diagnosticEnvironment())
    scheduler.wakeInForeground()
    await Navigation.present({
      element: <Home scheduler={scheduler} observeActivity={observeActivity} />,
      modalPresentationStyle: "pageSheet",
    })
  } catch (error) {
    await Dialog.alert({ title: strings.appTitle, message: errorText(error), buttonLabel: strings.ok })
  } finally {
    logDiagnostic("script.exiting")
    events?.removeListener(onPhase)
    unlistenResume?.()
    unlistenMinimize?.()
    await scheduler.close().catch(error => console.error(errorText(error)))
    Script.exit()
  }
}

void run()

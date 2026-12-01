import {
  Button, List, Navigation, NavigationStack, Script, Section, Text, useEffect, useRef, useState, VStack, Widget,
} from "scripting"
import { strings } from "./localization"
import { stopLive, watchSchedule } from "./activity"
import { ArrivalRow } from "./arrival_views"
import { loadVisits } from "./bus"
import { WatchEditor } from "./editor"
import {
  distanceMeters, errorText, inWindow, matchingVisits, timeLabel, watchesByDistance, windowLabel,
  type Coordinates, type Visit, type Watch,
} from "./model"
import { defaultTicketURL, locate, readTicketURL, readWatches, saveWatches } from "./state"

type Board = { visits: Visit[]; time: number; error?: string }

function Home() {
  const [watches, setWatches] = useState(readWatches)
  const [boards, setBoards] = useState<Record<string, Board>>({})
  const [location, setLocation] = useState<Coordinates | null>(null)
  const [locationUnavailable, setLocationUnavailable] = useState(false)
  const [notice, setNotice] = useState("")
  const [activityCheck, setActivityCheck] = useState<{ time: number; message: string } | null>(null)
  const [ticketURL] = useState(readTicketURL)
  const settingsBusy = useRef(false)
  const scheduler = useRef<ReturnType<typeof watchSchedule> | null>(null)

  useEffect(() => {
    const instance = watchSchedule(message => setActivityCheck({ time: Date.now(), message }))
    scheduler.current = instance
    instance.wake()
    const onPhase = (phase: "active" | "inactive" | "background") => {
      if (phase === "active") instance.resume()
    }
    const events = typeof AppEvents === "undefined" ? undefined : AppEvents.scenePhase
    events?.addListener(onPhase)
    const unlisten = typeof Script.onResume === "function" ? Script.onResume(instance.resume) : undefined
    return () => {
      events?.removeListener(onPhase)
      unlisten?.()
      scheduler.current = null
      void instance.close().catch(error => console.error(errorText(error)))
    }
  }, [])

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
    scheduler.current?.wake()
    void Widget.reloadAll()
  }

  async function edit(watch?: Watch) {
    if (settingsBusy.current) return
    settingsBusy.current = true
    try {
      const updated = await Navigation.present<Watch | null>({ element: <WatchEditor watch={watch} /> })
      if (!updated) return
      const current = readWatches()
      persist(watch ? current.map(item => item.id === watch.id ? updated : item) : [...current, updated])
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
      persist(readWatches().filter(item => item.id !== watch.id))
    } catch (error) {
      setNotice(errorText(error))
    }
  }

  async function endLive() {
    try {
      await stopLive()
      scheduler.current?.wake()
      setNotice(strings.activityPaused)
    } catch (error) {
      setNotice(errorText(error))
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
        <Button title={strings.endActivity} action={endLive} />
        {notice ? <Text font="footnote" foregroundStyle="secondaryLabel">{notice}</Text> : null}
      </Section>
    </List>
  </NavigationStack>
}

async function run() {
  try {
    await Navigation.present({ element: <Home /> })
  } catch (error) {
    await Dialog.alert({ title: strings.appTitle, message: errorText(error), buttonLabel: strings.ok })
  } finally {
    Script.exit()
  }
}

void run()

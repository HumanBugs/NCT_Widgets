import {
  Button, DatePicker, List, Navigation, NavigationStack, Section, Text, TextField, Toggle, useRef, useState,
} from "scripting"
import { loadStop, searchStops } from "./bus"
import { strings } from "./localization"
import { errorText, weekdays, windowLabel, type Stop, type Watch, type WatchWindow } from "./model"
import { cloudWatchSetting, interpretWatch } from "./watch_intelligence"

function newID() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2)
}

async function findStops(query: string) {
  const code = query.toUpperCase()
  if (/^\d{3}[A-Z0-9]{4,}$/.test(code)) {
    return loadStop(code).then(value => [value]).catch(() => searchStops(query))
  }
  return searchStops(query)
}

function pickerTime(hhmm: string) {
  const [hour, minute] = hhmm.split(":").map(Number)
  return new Date(2001, 0, 15, hour, minute).getTime()
}

function selectedTime(value: number) {
  const date = new Date(value)
  return [date.getHours(), date.getMinutes()].map(part => String(part).padStart(2, "0")).join(":")
}

function pickerDate(date: string) {
  const [year, month, day] = date.split("-").map(Number)
  return new Date(year, month - 1, day, 12).getTime()
}

function selectedDate(value: number) {
  const date = new Date(value)
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map(part => String(part).padStart(2, "0")).join("-")
}

function WindowEditor({ window }: { window?: WatchWindow }) {
  const dismiss = Navigation.useDismiss()
  const [once, setOnce] = useState(window?.kind === "date")
  const [date, setDate] = useState(window?.kind === "date" ? window.date : selectedDate(Date.now()))
  const [days, setDays] = useState<number[]>(window?.kind === "weekly" ? window.days : [])
  const [start, setStart] = useState(window?.start ?? "07:30")
  const [end, setEnd] = useState(window?.end ?? "09:00")
  const valid = start !== end && (once || days.length > 0)

  return <NavigationStack>
    <List navigationTitle={strings.watchWindow} navigationBarTitleDisplayMode="inline"
      toolbar={{ cancellationAction: <Button title={strings.cancel} action={() => dismiss()} /> }}>
      <Section>
        <Toggle title={strings.dateOnly} value={once} onChanged={setOnce} />
        {once ? <DatePicker title={strings.date} value={pickerDate(date)} datePickerStyle="compact"
          displayedComponents={["date"]} onChanged={value => setDate(selectedDate(value))} /> : null}
      </Section>
      {!once ? <Section header={<Text>{strings.repeatWeekly}</Text>}>
        {weekdays.map(day => <Toggle key={day} title={strings.weekdays[day]}
          value={days.includes(day)}
          onChanged={enabled => setDays(enabled ? [...days, day] : days.filter(value => value !== day))} />)}
      </Section> : null}
      <Section header={<Text>{strings.ukTime}</Text>}>
        <DatePicker title={strings.start} value={pickerTime(start)} datePickerStyle="compact"
          displayedComponents={["hourAndMinute"]} onChanged={value => setStart(selectedTime(value))} />
        <DatePicker title={strings.end} value={pickerTime(end)} datePickerStyle="compact"
          displayedComponents={["hourAndMinute"]} onChanged={value => setEnd(selectedTime(value))} />
        {start === end ? <Text foregroundStyle="systemRed">{strings.differentTimes}</Text> : null}
        {end < start ? <Text font="footnote">{strings.endsNextDay}</Text> : null}
      </Section>
      <Section>
        <Button title={strings.saveWindow} disabled={!valid} action={() => {
          const fields = { id: window?.id ?? newID(), start, end }
          const value: WatchWindow = once ? { ...fields, kind: "date", date } : { ...fields, kind: "weekly", days }
          dismiss(value)
        }} />
      </Section>
    </List>
  </NavigationStack>
}

export function WatchEditor({ watch }: { watch?: Watch }) {
  const dismiss = Navigation.useDismiss()
  const [query, setQuery] = useState("")
  const [results, setResults] = useState<Stop[]>([])
  const [stop, setStop] = useState<Stop | undefined>(watch?.stop)
  const [lines, setLines] = useState(watch?.lines.join(", ") ?? "")
  const [windows, setWindows] = useState<WatchWindow[]>(watch?.windows ?? [])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  const [description, setDescription] = useState("")
  const [cloudEnabled, setCloudEnabled] = useState(() => Storage.get<boolean>(cloudWatchSetting) === true)
  const [model, setModel] = useState<"cloud" | "device" | null>(null)
  const generating = useRef(false)

  async function generate() {
    if (!description.trim() || busy || generating.current) return
    generating.current = true
    setBusy(true)
    setMessage("")
    setModel(cloudEnabled ? "cloud" : "device")
    try {
      const draft = await interpretWatch(description.trim(), cloudEnabled, () => setModel("device"))
      if (!draft) return
      if (!draft.stopQuery && !draft.lines.length && !draft.windows.length) {
        setMessage(strings.watchAIEmpty)
        return
      }
      const feedback = draft.needsReview ? strings.watchAIPartial : ""
      if (draft.lines.length) setLines(draft.lines.join(", "))
      if (draft.windows.length) setWindows(draft.windows.map(window => ({ ...window, id: newID() })))
      if (draft.stopQuery) {
        setQuery(draft.stopQuery)
        setStop(undefined)
        setResults([])
        setModel(null)
        const found = await findStops(draft.stopQuery)
        if (found.length === 1) {
          setStop(await loadStop(found[0].code))
        } else {
          setResults(found.slice(0, 20))
          setMessage([found.length ? strings.watchAIChooseStop : strings.stopNotFound, feedback].filter(Boolean).join("\n"))
          return
        }
      }
      setMessage(feedback)
    } catch (error) {
      setMessage(errorText(error))
    } finally {
      generating.current = false
      setModel(null)
      setBusy(false)
    }
  }

  async function search() {
    if (!query.trim() || busy || generating.current) return
    setBusy(true)
    setMessage("")
    setResults([])
    try {
      const found = await findStops(query.trim())
      setResults(found.slice(0, 20))
      if (!found.length) setMessage(strings.stopNotFound)
    } catch (error) {
      setMessage(errorText(error))
    } finally {
      setBusy(false)
    }
  }

  async function select(candidate: Stop) {
    if (busy || generating.current) return
    setBusy(true)
    setMessage("")
    try {
      setStop(await loadStop(candidate.code))
      setResults([])
    } catch (error) {
      setMessage(errorText(error))
    } finally {
      setBusy(false)
    }
  }

  async function editWindow(window?: WatchWindow) {
    if (busy || generating.current) return
    try {
      const updated = await Navigation.present<WatchWindow | null>({ element: <WindowEditor window={window} /> })
      if (!updated) return
      setWindows(window ? windows.map(item => item.id === window.id ? updated : item) : [...windows, updated])
    } catch (error) {
      setMessage(errorText(error))
    }
  }

  function save() {
    if (busy || generating.current) return
    const chosen = [...new Set(lines.toUpperCase().split(/[\s,，、]+/).filter(Boolean))]
    if (!stop || !chosen.length || !windows.length) {
      setMessage(strings.watchRequirements)
      return
    }
    const value: Watch = {
      id: watch?.id ?? newID(),
      stop, lines: chosen, windows,
    }
    dismiss(value)
  }

  return <NavigationStack>
    <List navigationTitle={watch ? strings.editWatch : strings.addWatch} navigationBarTitleDisplayMode="inline"
      toolbar={{ cancellationAction: <Button title={strings.cancel} action={() => dismiss()} disabled={model !== null} /> }}>
      {!watch ? <Section header={<Text>{strings.watchAI}</Text>}>
        <TextField title={strings.watchAIDescription} prompt={strings.watchAIExample}
          value={description} onChanged={setDescription} axis="vertical" lineLimit={{ min: 2, max: 4 }} disabled={busy} />
        <Toggle title={strings.watchAICloud} value={cloudEnabled} disabled={busy} onChanged={enabled => {
          if (Storage.set(cloudWatchSetting, enabled)) setCloudEnabled(enabled)
          else setMessage(strings.watchSaveError)
        }} />
        {!cloudEnabled ? <Text font="footnote" foregroundStyle="secondaryLabel">{strings.watchAICloudSetup}</Text> : null}
        <Button title={model === "cloud" ? strings.watchAIUsingCloud : model === "device"
          ? strings.watchAIUsingDevice : strings.watchAIFill} systemImage="sparkles"
          action={generate} disabled={busy || !description.trim()} />
      </Section> : null}
      <Section header={<Text>{strings.stop}</Text>}>
        {stop ? <Text>{stop.name + " · " + stop.code}</Text> : null}
        <TextField title={strings.stopSearch} prompt="Forest Recreation Ground" value={query}
          onChanged={setQuery} onSubmit={search} disabled={model !== null} autocorrectionDisabled />
        <Button title={busy ? strings.searching : strings.searchStops} action={search} disabled={busy || !query.trim()} />
        {results.map(item => <Button key={item.code}
          title={[item.name, item.detail, item.code].filter(Boolean).join(" · ")}
          action={() => select(item)} disabled={busy} />)}
      </Section>
      <Section header={<Text>{strings.routes}</Text>}>
        <TextField title={strings.routeNumbers} prompt={strings.routeExample} value={lines}
          onChanged={setLines} disabled={model !== null} autocorrectionDisabled />
        {stop?.lines.length ? <Text font="caption" foregroundStyle="secondaryLabel">
          {strings.stopRoutes + " · " + stop.lines.join(strings.listSeparator)}
        </Text> : null}
      </Section>
      <Section header={<Text>{strings.watchWindowsUK}</Text>}>
        {windows.map(window => <Button key={window.id}
          title={windowLabel(window)} systemImage="clock" action={() => editWindow(window)} disabled={busy} />)}
        <Button title={strings.addWindow} systemImage="plus.circle" action={() => editWindow()} disabled={busy} />
        {windows.length ? <Button title={strings.deleteWindow} role="destructive" disabled={busy} action={async () => {
          const index = await Dialog.actionSheet({
            title: strings.deleteWindow,
            actions: windows.map(window => ({ label: windowLabel(window), destructive: true })),
          })
          if (index !== null && index >= 0) setWindows(windows.filter((_, position) => position !== index))
        }} /> : null}
      </Section>
      <Section>
        {message ? <Text foregroundStyle="systemRed">{message}</Text> : null}
        <Button title={strings.saveWatch} action={save} disabled={busy} />
      </Section>
    </List>
  </NavigationStack>
}

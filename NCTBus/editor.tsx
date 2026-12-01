import {
  Button, DatePicker, List, Navigation, NavigationStack, Section, Text, TextField, Toggle, useState,
} from "scripting"
import { loadStop, searchStops } from "./bus"
import { strings } from "./localization"
import { errorText, weekdays, windowLabel, type Stop, type Watch, type WatchWindow } from "./model"

function newID() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2)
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

  async function search() {
    if (!query.trim() || busy) return
    setBusy(true)
    setMessage("")
    setResults([])
    try {
      const code = query.trim().toUpperCase()
      const found = /^\d{3}[A-Z0-9]{4,}$/.test(code)
        ? await loadStop(code).then(value => [value]).catch(() => searchStops(query.trim()))
        : await searchStops(query.trim())
      setResults(found.slice(0, 20))
      if (!found.length) setMessage(strings.stopNotFound)
    } catch (error) {
      setMessage(errorText(error))
    } finally {
      setBusy(false)
    }
  }

  async function select(candidate: Stop) {
    if (busy) return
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
    try {
      const updated = await Navigation.present<WatchWindow | null>({ element: <WindowEditor window={window} /> })
      if (!updated) return
      setWindows(window ? windows.map(item => item.id === window.id ? updated : item) : [...windows, updated])
    } catch (error) {
      setMessage(errorText(error))
    }
  }

  function save() {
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
      toolbar={{ cancellationAction: <Button title={strings.cancel} action={() => dismiss()} /> }}>
      <Section header={<Text>{strings.stop}</Text>}>
        {stop ? <Text>{stop.name + " · " + stop.code}</Text> : null}
        <TextField title={strings.stopSearch} prompt="Forest Recreation Ground" value={query}
          onChanged={setQuery} onSubmit={search} autocorrectionDisabled />
        <Button title={busy ? strings.searching : strings.searchStops} action={search} disabled={busy || !query.trim()} />
        {results.map(item => <Button key={item.code}
          title={[item.name, item.detail, item.code].filter(Boolean).join(" · ")}
          action={() => select(item)} disabled={busy} />)}
      </Section>
      <Section header={<Text>{strings.routes}</Text>}>
        <TextField title={strings.routeNumbers} prompt={strings.routeExample} value={lines} onChanged={setLines} autocorrectionDisabled />
        {stop?.lines.length ? <Text font="caption" foregroundStyle="secondaryLabel">
          {strings.stopRoutes + " · " + stop.lines.join(strings.listSeparator)}
        </Text> : null}
      </Section>
      <Section header={<Text>{strings.watchWindowsUK}</Text>}>
        {windows.map(window => <Button key={window.id}
          title={windowLabel(window)} systemImage="clock" action={() => editWindow(window)} />)}
        <Button title={strings.addWindow} systemImage="plus.circle" action={() => editWindow()} />
        {windows.length ? <Button title={strings.deleteWindow} role="destructive" action={async () => {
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

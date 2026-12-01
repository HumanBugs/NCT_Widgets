import {
  Button, List, Navigation, NavigationStack, Script, Section, Text, useEffect, useRef, useState, VStack, Widget,
} from "scripting"
import { stopLive, watchSchedule } from "./activity"
import { ArrivalRow } from "./arrival_views"
import { loadVisits } from "./bus"
import { WatchEditor } from "./editor"
import {
  distanceMeters, errorText, inWindow, matchingVisits, timeLabel, watchesByDistance, windowLabel,
  type Coordinates, type Visit, type Watch,
} from "./model"
import { defaultTicketURL, locate, readShortcutCheck, readTicketURL, readWatches, saveWatches } from "./state"

type Board = { visits: Visit[]; time: number; error?: string }

function Home() {
  const [watches, setWatches] = useState(readWatches)
  const [boards, setBoards] = useState<Record<string, Board>>({})
  const [location, setLocation] = useState<Coordinates | null>(null)
  const [locationUnavailable, setLocationUnavailable] = useState(false)
  const [notice, setNotice] = useState("")
  const [activityCheck, setActivityCheck] = useState<{ time: number; message: string } | null>(null)
  const [shortcutCheck, setShortcutCheck] = useState(readShortcutCheck)
  const [ticketURL] = useState(readTicketURL)
  const settingsBusy = useRef(false)
  const scheduler = useRef<ReturnType<typeof watchSchedule> | null>(null)

  useEffect(() => {
    const instance = watchSchedule(message => setActivityCheck({ time: Date.now(), message }))
    scheduler.current = instance
    instance.wake()
    function resume() {
      setShortcutCheck(readShortcutCheck())
      instance.wake()
    }
    const onPhase = (phase: "active" | "inactive" | "background") => {
      if (phase === "active") resume()
    }
    const events = typeof AppEvents === "undefined" ? undefined : AppEvents.scenePhase
    events?.addListener(onPhase)
    const unlisten = typeof Script.onResume === "function" ? Script.onResume(resume) : undefined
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
    saveWatches(values)
    setWatches(values)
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
      title: "删除关注",
      message: watch.stop.name + " · " + watch.lines.join("、"),
      confirmLabel: "删除",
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
      setNotice("已暂停当前时段的实时活动")
    } catch (error) {
      setNotice(errorText(error))
    }
  }

  async function openTickets() {
    try {
      if (!await Safari.openURL(ticketURL)) {
        setNotice("无法打开车票入口，请检查 NCTX Buses 是否已安装或链接是否有效")
      }
    } catch (error) {
      setNotice(errorText(error))
    }
  }

  return <NavigationStack>
    <List navigationTitle="NCT 公交">
      <Section>
        <Button title="添加关注" systemImage="plus.circle" action={() => edit()} />
        {watches.length && locationUnavailable
          ? <Text font="footnote" foregroundStyle="secondaryLabel">定位暂不可用，按添加顺序显示</Text> : null}
      </Section>
      {watches.length ? <Section header={<Text>实时活动状态</Text>}>
        <Text font="footnote">
          {activityCheck ? timeLabel(activityCheck.time) + " · " + activityCheck.message : "正在检查关注时段…"}
        </Text>
        {shortcutCheck ? <Text font="footnote" foregroundStyle="secondaryLabel">
          {"上次后台快捷指令 · " + timeLabel(shortcutCheck.time) + " · " + shortcutCheck.message}
        </Text> : null}
      </Section> : null}
      {watchesByDistance(watches, location).map(watch => {
        const board = boards[watch.stop.code]
        const visits = matchingVisits(board?.visits ?? [], [watch], true)
        const distance = location ? " · " + Math.round(distanceMeters(location, watch.stop)) + " 米" : ""
        return <Section key={watch.id} header={<Text>{watch.stop.name}</Text>}>
          <VStack alignment="leading" spacing={3}>
            <Text font="subheadline">{watch.lines.join("、")}</Text>
            {watch.windows.map(window => <Text key={window.id} font="caption">{windowLabel(window)}</Text>)}
            <Text font="caption" foregroundStyle="secondaryLabel">
              {watch.stop.code + distance + " · " + (inWindow(watch, Date.now()) ? "时段内" : "时段外")
                + (board && !board.error ? " · " + timeLabel(board.time) + " 更新" : "")}
            </Text>
          </VStack>
          {!board || board.error || !visits.length
            ? <Text foregroundStyle="secondaryLabel">
              {!board ? "正在加载…" : board.error ?? "近期预测中暂无符合时段的班次"}
            </Text> : null}
          {visits.map((visit, index) => <ArrivalRow key={index} visit={visit} />)}
          <Button title="编辑关注" action={() => edit(watch)} />
          <Button title="删除关注" role="destructive" action={() => remove(watch)} />
        </Section>
      })}
      <Section header={<Text>快捷操作</Text>}>
        <Button title={ticketURL === defaultTicketURL ? "打开 NCTX Buses" : "打开车票入口"}
          systemImage="qrcode" action={openTickets} />
        <Button title="结束实时活动" action={endLive} />
        <Button title="复制定时自动化链接" systemImage="link" action={async () => {
          try {
            await Pasteboard.setString(Script.createRunURLScheme(Script.name, { mode: "scheduled" }))
            setNotice("已复制，可粘贴到快捷指令的「打开 URL」动作")
          } catch (error) {
            setNotice(errorText(error))
          }
        }} />
        {notice ? <Text font="footnote" foregroundStyle="secondaryLabel">{notice}</Text> : null}
      </Section>
    </List>
  </NavigationStack>
}

async function run() {
  try {
    await Navigation.present({ element: <Home /> })
  } catch (error) {
    await Dialog.alert({ title: "NCT 公交", message: errorText(error) })
  } finally {
    Script.exit()
  }
}

void run()

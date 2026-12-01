import { HStack, Image, Script, Text, VStack, Widget } from "scripting"
import { loadVisits } from "./bus"
import { errorText, matchingVisits, nearestStop, timeLabel, type Visit } from "./model"
import { locate, readWatches } from "./state"

const launchURL = Script.createRunURLScheme(Script.name)
const { width, height } = Widget.displaySize
const accessory = Widget.family.startsWith("accessory")
const narrow = width < 200 || Widget.family === "systemSmall"
const inset = accessory ? 2 : 13
const limit = accessory ? 1 : Math.max(1, Math.min(narrow ? 3 : 8, Math.floor((height - inset * 2 - 43) / 23)))

function WidgetArrival({ visit }: { visit: Visit }) {
  const note = visit.cancelled ? "取消" : visit.realTime ? "" : "计划"
  return <HStack spacing={5}>
    <Text font={13} fontWeight="bold" foregroundStyle="systemBlue" lineLimit={1} layoutPriority={1}>{visit.line}</Text>
    <Text font={12} lineLimit={1} frame={{ maxWidth: "infinity", alignment: "leading" }}>
      {visit.destination || "终点未提供"}
    </Text>
    <Text font={12} fontWeight="semibold" lineLimit={1} layoutPriority={1}>
      {timeLabel(visit.time) + (visit.departure ? " 发" : "")}
    </Text>
    {note ? <Text font={10} lineLimit={1} layoutPriority={1} foregroundStyle="secondaryLabel">{note}</Text> : null}
  </HStack>
}

function Board({ name, visits, message, fetchedAt }: {
  name: string
  visits: Visit[]
  message: string
  fetchedAt: number
}) {
  if (Widget.family === "accessoryCircular" || Widget.family === "accessoryInline") {
    const next = visits[0]
    return <VStack alignment="center" spacing={2} padding={inset} widgetURL={launchURL}>
      <Image systemName="bus.fill" font={12} />
      <Text font={11} lineLimit={1}>
        {next ? next.line + " " + timeLabel(next.time) : "NCT"}
      </Text>
    </VStack>
  }
  return <VStack alignment="leading" spacing={5} padding={inset}
    frame={{ maxWidth: "infinity", maxHeight: "infinity", alignment: "topLeading" }}
    widgetURL={launchURL}
  >
    <HStack spacing={5}>
      <Image systemName="bus.fill" font={14} foregroundStyle="systemBlue" />
      <Text font={15} fontWeight="semibold" lineLimit={1} minimumScaleFactor={0.8}>{name}</Text>
    </HStack>
    {message ? <Text font={11} lineLimit={accessory ? 1 : 2} foregroundStyle="secondaryLabel">{message}</Text> : null}
    {visits.map((visit, index) => <WidgetArrival key={index} visit={visit} />)}
    {fetchedAt && !accessory
      ? <Text font={10} lineLimit={1} foregroundStyle="secondaryLabel">{timeLabel(fetchedAt) + " 更新"}</Text> : null}
  </VStack>
}

async function run() {
  let name = "NCT 公交"
  let visits: Visit[] = []
  let message = ""
  let fetchedAt = 0
  try {
    const watches = readWatches()
    if (!watches.length) {
      message = "打开 NCTBus 添加关注"
    } else if (!Location.isAuthorizedForWidgetUpdates) {
      message = "请允许小组件定位"
    } else {
      const location = await locate(true, 4800).catch(() => locate(false, 900))
      const stop = nearestStop(watches, location)
      if (!stop) throw new Error("找不到关注站台")
      name = stop.name
      visits = matchingVisits(
        await loadVisits(stop.code), watches.filter(watch => watch.stop.code === stop.code), false
      ).slice(0, limit)
      fetchedAt = Date.now()
      if (!visits.length) message = "暂无关注线路的近期班次"
    }
  } catch (error) {
    message = errorText(error)
  }
  Widget.present(<Board name={name} visits={visits} message={message} fetchedAt={fetchedAt} />, {
    policy: "after",
    date: new Date(Date.now() + 5 * 60000),
  })
}

void run()

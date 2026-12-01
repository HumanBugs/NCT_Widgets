import { Button, HStack, Image, Script, Spacer, Text, VStack, Widget } from "scripting"
import { strings } from "./localization"
import { refreshWidget } from "./app_intents"
import { loadVisits } from "./bus"
import { errorText, matchingVisits, nearestStop, onlyWatchedStop, timeLabel, type Visit } from "./model"
import { locate, readWatches } from "./state"

const launchURL = Script.createRunURLScheme(Script.name)
const { width, height } = Widget.displaySize
const accessory = Widget.family.startsWith("accessory")
const narrow = width < 200 || Widget.family === "systemSmall"
const inset = accessory ? 2 : 13
const limit = accessory ? 1 : Math.max(1, Math.min(narrow ? 3 : 8, Math.floor((height - inset * 2 - 43) / 23)))

function WidgetArrival({ visit }: { visit: Visit }) {
  const note = visit.cancelled ? strings.cancelled : visit.realTime ? "" : strings.scheduled
  const time = timeLabel(visit.time)
  return <HStack spacing={5}>
    <Text font={13} fontWeight="bold" foregroundStyle="systemBlue" lineLimit={1} layoutPriority={1}>{visit.line}</Text>
    <Text font={12} lineLimit={1} frame={{ maxWidth: "infinity", alignment: "leading" }}>
      {visit.destination || strings.destinationUnknown}
    </Text>
    <Text font={12} fontWeight="semibold" lineLimit={1} layoutPriority={1}>
      {visit.departure ? strings.departureTime(time) : time}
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
      <Text font={15} fontWeight="semibold" lineLimit={1} minimumScaleFactor={0.8}
        frame={{ maxWidth: "infinity", alignment: "leading" }}>{name}</Text>
    </HStack>
    {message ? <Text font={11} lineLimit={accessory ? 1 : 2} foregroundStyle="secondaryLabel">{message}</Text> : null}
    {visits.map((visit, index) => <WidgetArrival key={index} visit={visit} />)}
    {!accessory ? <VStack spacing={0}>
      <Spacer minLength={0} />
      <HStack spacing={5}>
        {fetchedAt
          ? <Text font={10} lineLimit={1} foregroundStyle="secondaryLabel">{strings.updatedAt(timeLabel(fetchedAt))}</Text> : null}
        <Spacer minLength={0} />
        <Button title="" systemImage="arrow.trianglehead.2.clockwise.rotate.90"
          intent={refreshWidget(undefined)} buttonStyle="plain" font={14} accessibilityLabel={strings.refreshArrivals} />
      </HStack>
    </VStack> : null}
  </VStack>
}

async function run() {
  let name = strings.appTitle
  let visits: Visit[] = []
  let message = ""
  let fetchedAt = 0
  try {
    const watches = readWatches()
    if (!watches.length) {
      message = strings.openToAddWatch
    } else {
      let stop = onlyWatchedStop(watches)
      if (!stop) {
        if (!Location.isAuthorizedForWidgetUpdates) throw new Error(strings.widgetLocationRequired)
        const position = await locate(false, 2000).catch(() => locate(true, 2000))
        stop = nearestStop(watches, position)
      }
      if (!stop) throw new Error(strings.watchedStopNotFound)
      name = stop.name
      visits = matchingVisits(
        await loadVisits(stop.code), watches.filter(watch => watch.stop.code === stop.code), false
      ).slice(0, limit)
      fetchedAt = Date.now()
      if (!visits.length) message = strings.noArrivals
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

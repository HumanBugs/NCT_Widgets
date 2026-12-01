import {
  HStack, Image, LiveActivity, LiveActivityUI, LiveActivityUIExpandedCenter, Spacer, Text, VStack,
} from "scripting"
import { strings } from "./localization"
import { ArrivalRow } from "./arrival_views"
import { timeLabel, type Visit } from "./model"

export type ActivityData = {
  stop: string
  visits: Visit[]
  fetchedAt: number
  message: string
}

export const activityName = "NCTBusArrivals"

function Arrivals({ data }: { data: ActivityData }) {
  return <VStack alignment="leading" spacing={5} padding={10}>
    <HStack spacing={6}>
      <Image systemName="bus.fill" foregroundStyle="systemBlue" />
      <Text font="headline" lineLimit={1}>{data.stop || strings.appTitle}</Text>
      <Spacer minLength={0} />
      {data.fetchedAt > 0
        ? <Text font="caption2" foregroundStyle="secondaryLabel">{strings.updatedAt(timeLabel(data.fetchedAt))}</Text> : null}
    </HStack>
    {data.message ? <Text font="caption" foregroundStyle="secondaryLabel">{data.message}</Text> : null}
    {data.visits.map((visit, index) => <ArrivalRow key={index} visit={visit} compact />)}
  </VStack>
}

export const createActivity = LiveActivity.register<ActivityData>(activityName, data => {
  const next = data.visits.find(visit => !visit.cancelled)
  return <LiveActivityUI
    content={<Arrivals data={data} />}
    compactLeading={<HStack spacing={3}>
      <Image systemName="bus.fill" />
      {next ? <Text font="caption2">{next.line}</Text> : null}
    </HStack>}
    compactTrailing={<Text font="caption2">{next ? timeLabel(next.time) : "—"}</Text>}
    minimal={<Image systemName="bus.fill" />}
  >
    <LiveActivityUIExpandedCenter><Arrivals data={data} /></LiveActivityUIExpandedCenter>
  </LiveActivityUI>
})

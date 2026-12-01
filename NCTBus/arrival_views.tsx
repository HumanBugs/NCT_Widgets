import { HStack, Spacer, Text } from "scripting"
import { strings } from "./localization"
import { timeLabel, type Visit } from "./model"

export function ArrivalRow({ visit, compact = false }: { visit: Visit; compact?: boolean }) {
  const time = timeLabel(visit.time)
  return <HStack spacing={6}>
    <Text font={compact ? "caption" : "headline"} fontWeight="bold" foregroundStyle="systemBlue">
      {visit.line}
    </Text>
    <Text font={compact ? "caption" : "subheadline"} lineLimit={1}>
      {visit.destination || strings.destinationUnknown}
    </Text>
    <Spacer minLength={0} />
    <Text font={compact ? "caption2" : "caption"} foregroundStyle="secondaryLabel">
      {visit.cancelled ? strings.cancelled : visit.realTime ? "" : strings.scheduled}
    </Text>
    <Text font={compact ? "caption" : "subheadline"} fontWeight="semibold">
      {visit.departure ? strings.departureTime(time) : time}
    </Text>
  </HStack>
}

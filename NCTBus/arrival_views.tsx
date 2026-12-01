import { HStack, Spacer, Text } from "scripting"
import { timeLabel, type Visit } from "./model"

export function ArrivalRow({ visit, compact = false }: { visit: Visit; compact?: boolean }) {
  return <HStack spacing={6}>
    <Text font={compact ? "caption" : "headline"} fontWeight="bold" foregroundStyle="systemBlue">
      {visit.line}
    </Text>
    <Text font={compact ? "caption" : "subheadline"} lineLimit={1}>
      {visit.destination || "终点未提供"}
    </Text>
    <Spacer minLength={0} />
    <Text font={compact ? "caption2" : "caption"} foregroundStyle="secondaryLabel">
      {visit.cancelled ? "取消" : visit.realTime ? "" : "计划"}
    </Text>
    <Text font={compact ? "caption" : "subheadline"} fontWeight="semibold">
      {timeLabel(visit.time) + (visit.departure ? " 发" : "")}
    </Text>
  </HStack>
}

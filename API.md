# NCTX API

## 实时车辆位置

`GET https://nctx.arcticapi.com/network/vehicles`

无需查询参数即可获取车辆列表。可使用下列参数缩小范围。

| 参数 | 格式 |
| --- | --- |
| `bounds[]` | 重复两次，依次为左上角和右下角，每个值为 `纬度,经度` |
| `lines[]` | 每个值为完整线路 ID，可重复传入。ID 可从车辆记录的 `_embedded["transmodel:line"].id` 读取 |

```sh
curl -fsS -G 'https://nctx.arcticapi.com/network/vehicles' \
  --data-urlencode 'bounds[]=52.96,-1.16' \
  --data-urlencode 'bounds[]=52.95,-1.14' \
  --data-urlencode 'lines[]=NCT:36' |
  jq '.features[] | {coordinates: .geometry.coordinates, vehicle: .properties.vehicle, line: .properties.line, destination: .properties.destination, bearing: .properties.bearing}'
```

## 站点到站和发车预测

`GET https://nctx.arcticapi.com/network/stops/{atcoCode}/visits`

`atcoCode` 是站点的 NaPTAN ATCO 编码。示例 `3390FO07` 对应 Forest Recreation Ground 的 Stop FO07。查询 `GET /network/stops/3390FO07` 可从响应的 `_links.visits.href` 取得发车列表路径。

```sh
curl -fsS 'https://nctx.arcticapi.com/network/stops/3390FO07/visits' |
  jq '._embedded["timetable:visit"][] | {line: ._links["transmodel:line"].name, destinationName, isRealTime, cancelled, expectedArrivalTime, expectedDepartureTime, aimedDepartureTime, departureDisplayTime}'
```

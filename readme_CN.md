# NCT 公交实时追踪

该项目支持按站台、线路和时段查看 NCT Buses 的近期到站，并显示在 iOS 小组件和实时活动中。

需要使用 [Scripting](https://www.scripting.fun/)。后台保活和 Apple 智能设备端模型需要 Scripting Pro。

> 当然有开发者账号也可以直接让 AI 改成 iOS 原生 App.

## 已实现功能

- 小组件
- 实时活动
- 用 Apple 智能从自然语言填入公交关注

## 截图

![Widget](./attachments/Widget.png)

## 安装

下载项目，把 `./NCTBus` 复制到 Scripting 脚本文件夹内，运行。

## 若要使用云端 Apple Intelligence...

1. 在「快捷指令」里新建名为 `NCTBus Apple Intelligence` 的快捷指令。

2. 添加「使用模型」动作，选择「私有云计算」）。把提示词设为「快捷指令输入」，关闭「跟进」，并将输出设为文本。

> [!warning]
>
> 使用模型可能会不准确。请在添加前核对。

## 说明

- 小组件只会显示离当前用户直线距离最近的公交站点的关注公交信息。
- 实时活动的后台刷新功能需要 Scripting 的会员；或者使用开发者账号（99美元/年）让AI重构成原生iOS应用。
- 实时活动在启用前需要手动运行脚本，或者使用快捷指令的“自动化”功能自动运行。

## API 文档 (NCTX)

[API (Chinese)](./API.md)

## 版权

该项目使用的 API 接口为 NCT 公开 API. 若有版权问题，请发 issues, 我会对项目作下架处理。


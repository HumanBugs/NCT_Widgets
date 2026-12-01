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
- Scripting Pro 的后台保活使用音频。在 iOS 27.0、Scripting 3.2.2（构建 40）的真机测试中，iOS 拒绝了仅靠后台音频运行时的本地实时活动更新。此时，打开 NCTBus 会重新刷新班次。
- 要尝试用后台定位刷新，请在关注时段内打开 NCTBus，开启「使用后台定位」，并将 Scripting 的定位权限设为「始终」。状态显示「后台定位已启动」后锁屏，查看「更新时间」是否继续前进。时段结束、暂停实时活动或关闭此选项时会停止持续定位。
- 实时活动在启用前需要手动运行脚本，或者使用快捷指令的“自动化”功能自动运行。

## 诊断日志

在 NCTBus 页面底部打开「记录实时活动诊断日志」，然后锁屏或切到其他 App，等问题复现。日志保存在「文件 → 我的 iPhone → Scripting → NCTBus-diagnostics.log」。也可以返回 NCTBus，点「导出诊断日志」另存一份。关闭开关后会停止写入，已有日志仍可导出。

## API 文档 (NCTX)

[API (Chinese)](./API.md)

## 版权

该项目使用的 API 接口为 NCT 公开 API. 若有版权问题，请发 issues, 我会对项目作下架处理。


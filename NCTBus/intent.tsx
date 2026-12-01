import { Intent, Script } from "scripting"
import { stopLive, syncLive } from "./activity"
import { errorText } from "./model"
import { recordShortcutCheck } from "./state"

async function run() {
  let message: string
  try {
    const parameter = Intent.shortcutParameter
    if (parameter?.type === "text" && parameter.value === "stop") {
      await stopLive()
      message = "实时活动已结束"
    } else {
      message = await syncLive()
    }
  } catch (error) {
    message = "实时活动检查失败 · " + errorText(error)
  }
  recordShortcutCheck(message)
  Script.exit(Intent.text(message))
}

void run()

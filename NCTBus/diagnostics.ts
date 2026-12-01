import { strings } from "./localization"

const enabledKey = "nct.diagnostics.enabled.v1"
const filename = "NCTBus-diagnostics.log"
const fileLimit = 256 * 1024
let enabled: boolean | undefined

function logPath() {
  return FileManager.documentsDirectory + "/" + filename
}

export function diagnosticsEnabled() {
  enabled ??= Storage.get<boolean>(enabledKey) === true
  return enabled
}

type Details = Record<string, string | number | boolean | null | undefined>

function append(event: string, details: Details) {
  const path = logPath()
  const line = JSON.stringify({ time: new Date().toISOString(), event, ...details }) + "\n"
  if (FileManager.existsSync(path) && FileManager.statSync(path).size >= fileLimit) {
    const recent = FileManager.readAsStringSync(path).slice(-fileLimit / 2)
    FileManager.writeAsStringSync(path, recent.slice(recent.indexOf("\n") + 1) + line)
  } else {
    FileManager.appendTextSync(path, line)
  }
}

export function logDiagnostic(event: string, details: Details = {}) {
  try {
    if (diagnosticsEnabled()) append(event, details)
  } catch (error) {
    console.error("NCTBus diagnostics write failed", error)
  }
}

export function diagnosticEnvironment() {
  return {
    ios: Device.systemVersion,
    scripting: Device.appVersion,
    build: Device.appBuildNumber,
  }
}

export function setDiagnosticsEnabled(value: boolean) {
  if (value) append("diagnostics.enabled", diagnosticEnvironment())
  if (!Storage.set(enabledKey, value)) throw new Error(strings.diagnosticsSaveError)
  if (!value) logDiagnostic("diagnostics.disabled")
  enabled = value
}

export async function exportDiagnostics() {
  const path = logPath()
  if (!await FileManager.exists(path)) throw new Error(strings.diagnosticsEmpty)
  const data = await FileManager.readAsData(path)
  await DocumentPicker.exportFiles({ files: [{ data, name: filename }] })
}

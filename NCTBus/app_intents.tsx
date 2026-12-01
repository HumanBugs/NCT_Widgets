import { AppIntentManager, AppIntentProtocol, Widget } from "scripting"

export const refreshWidget = AppIntentManager.register({
  name: "NCTBusRefreshWidget",
  protocol: AppIntentProtocol.AppIntent,
  perform: async () => {
    await Widget.reloadAll()
  },
})

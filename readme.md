# NCT Live Bus Tracker

[简体中文](./readme_CN.md)

In case of any doubt, the Simplified Chinese version shall prevail.

This project shows upcoming arrivals for NCT Buses by stop, route, and time window in iOS widgets and Live Activities.

The project requires [Scripting](https://www.scripting.fun/). Background execution and the on-device Apple Intelligence model require Scripting Pro.

> If you have an Apple Developer account, you can also ask AI to turn this project into a native iOS app.

## Features

- Widgets
- Live Activities
- Time Sensitive bus arrival notifications with a configurable lead time
- Fill in bus watches from natural language with Apple Intelligence

## Screenshot

![Widget](./attachments/Widget.png)

## Installation

Download the project, copy `./NCTBus` into the Scripting scripts folder, and run the script.

## iCloud watch sync

Enable iCloud Drive for Scripting on devices that use the same Apple Account, then open NCTBus on each device. Stops, routes, and watch windows sync when you open NCTBus, return to it, or save a watch. You can also tap **Sync Now** under **iCloud Watch Sync**. Changes may take time to reach other devices.

Existing watches are included. Changes to different watches merge, the latest change to the same watch wins, and deletions sync too. You can continue editing offline. After NCTBus receives changes, widgets and Live Activities use the updated watches. Reminder lead times, background location preferences, and ticket sign-ins stay on each device.

## Arrival reminders

Run NCTBus, tap the current lead time under **Arrival Reminder**, enter the number of minutes, and save. The default is 5 minutes. Enter `0` to turn reminders off. NCTBus saves your setting and refreshes reminders immediately. Allow notifications and Time Sensitive Notifications for Scripting in iOS Settings.

Reminders follow the active watch windows, routes, and stop. iOS delivers scheduled notifications, and the script updates them when it refreshes predictions or learns of cancellations. If the first prediction arrives inside your lead time while the bus is still on its way, the script sends the reminder immediately.

## Using Apple Intelligence in the cloud

1. In Shortcuts, create a shortcut named `NCTBus Apple Intelligence`.
2. Add the **Use Model** action and select **Private Cloud Compute**. Set the prompt to **Shortcut Input**, turn off **Follow Up**, and set the output to text.

> [!WARNING]
>
> The model can make mistakes. Check the details before adding a watch.

## Notes

- The widget shows arrivals for watched routes at the watched stop closest to your current location by straight-line distance.
- Scripting Pro uses audio to keep scripts running in the background. On a device running iOS 27.0 and Scripting 3.2.2 (build 40), ActivityKit rejected local updates while background audio was the only reason Scripting was running. Opening NCTBus refreshes arrivals in this case.
- To try background refresh using location, open NCTBus during a watch window, turn on **Use background location**, and give Scripting **Always** location access. Once the status reads **Background location running**, lock your device and check that the Live Activity’s update time advances. Location updates stop when the watch window ends, you pause the Live Activity, or you turn off the option.
- To enable Live Activities, run the script manually or set up an automation in Shortcuts to run it for you.

## Diagnostic log

Turn on **Record Live Activity diagnostics** at the bottom of NCTBus, then lock your phone or switch apps until the issue recurs. The log is under **Files → On My iPhone → Scripting → NCTBus-diagnostics.log**. Use **Export Diagnostic Log** in NCTBus to save a copy elsewhere. Switching logging off stops recording and keeps the existing log available for export.

## API Documentation (NCTX)

[API documentation (Chinese)](./API.md)

## Copyright

This project uses NCT's public API. If you have a copyright concern, please open an issue and I will take the project down.

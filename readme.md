# NCT Live Bus Tracker

[简体中文](./readme_CN.md)

In case of any doubt, the Simplified Chinese version shall prevail.

This project shows upcoming arrivals for NCT Buses by stop, route, and time window in iOS widgets and Live Activities.

The project requires [Scripting](https://www.scripting.fun/). Background execution and the on-device Apple Intelligence model require Scripting Pro.

> If you have an Apple Developer account, you can also ask AI to turn this project into a native iOS app.

## Features

- Widgets
- Live Activities
- Fill in bus watches from natural language with Apple Intelligence

## Screenshot

![Widget](./attachments/Widget.png)

## Installation

Download the project, copy `./NCTBus` into the Scripting scripts folder, and run the script.

## Using Apple Intelligence in the cloud

1. In Shortcuts, create a shortcut named `NCTBus Apple Intelligence`.
2. Add the **Use Model** action and select **Private Cloud Compute**. Set the prompt to **Shortcut Input**, turn off **Follow Up**, and set the output to text.

> [!WARNING]
>
> The model can make mistakes. Check the details before adding a watch.

## Notes

- The widget shows arrivals for watched routes at the watched stop closest to your current location by straight-line distance.
- Background refresh for Live Activities requires a Scripting membership. With an Apple Developer account ($99 per year), you can ask AI to rebuild the project as a native iOS app.
- To enable Live Activities, run the script manually or set up an automation in Shortcuts to run it for you.

## API Documentation (NCTX)

[API documentation (Chinese)](./API.md)

## Copyright

This project uses NCT's public API. If you have a copyright concern, please open an issue and I will take the project down.

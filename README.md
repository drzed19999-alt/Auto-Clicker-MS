# OUTLAWS Auto-Clicker

A Chrome/Edge browser extension that automatically clicks three folders in Outlook on the web — **Inbox**, **Sent Items**, and **Drafts** — on a schedule you control.

Styled in the OUTLAWS black-and-gold branding.

## What it does

- Clicks your chosen folders **in order**, one after another, with a short pause between each, then goes back to the folder you had open.
- You choose **when**: either **every N minutes** (default **30**) or **at set times of day**.
- Works on Outlook web: `outlook.cloud.microsoft`, `outlook.office.com`, `outlook.office365.com`, and `outlook.live.com`.

## Install (loads in ~1 minute)

1. Open **Chrome** or **Edge** and go to the extensions page:
   - Chrome: `chrome://extensions`
   - Edge: `edge://extensions`
2. Turn on **Developer mode** (top-right in Chrome, left sidebar in Edge).
3. Click **Load unpacked** and select this folder (the one that contains `manifest.json`).
4. The gold **$** icon appears in your toolbar. Pin it if you like.

## Update

1. Double-click **`update.bat`**. It gets the latest code from GitHub (`git pull`).
2. Open the extensions page and press the **reload** arrow on the OUTLAWS card.

`update.bat` needs [Git](https://git-scm.com) and a folder made with `git clone`; it doesn't work in a folder unpacked from a ZIP download.

## Run it on another PC or a Windows RDP server

1. On that machine, install [Git](https://git-scm.com) and Chrome or Edge.
2. Open Command Prompt in the place where you want the folder, and run:
   `git clone https://github.com/drzed19999-alt/Auto-Clicker-MS.git`
3. Follow **Install** above and choose the new `Auto-Clicker-MS` folder.

On RDP, leave the browser open and close the RDP window to **disconnect**. Don't **sign out**: that closes the browser and stops the schedule.

## Use

1. Open Outlook on the web and sign in. Keep the tab open, with the folder list showing — the extension clicks inside that tab.
2. Click the **$** icon to open the panel.
3. Pick **Every N min** (default 30) or **At set times**.
4. Press **Start**. The settings are replaced by a **Running** screen with a countdown to the next check and the number of checks done since you pressed Start. The loop repeats until you press **Stop**.
5. To change anything, press **Stop**, edit, and press **Start** again. Your edits are kept automatically.
6. **Run now** does one check immediately, so you can test. It doesn't change the schedule.

The top switch does the same as Start and Stop.

The folder list is editable — add or remove items, and the numbers show the click order. Type each name as it appears in Outlook; capitals and accents don't matter. Inbox, Sent Items and Drafts are also found when Outlook is in French, Arabic, Spanish, German, Italian, Portuguese or Dutch.

## Notes

- The schedule keeps running in the background as long as the browser is open; you don't need the panel open.
- If no Outlook tab is open when the schedule fires, that run is skipped (nothing is clicked).
- **If you're using Outlook** when a check is due (mouse or keyboard in the last 20 seconds), it waits for the next check, or tries again every 2 minutes if the next check is further away. Untick **Wait while I'm using Outlook** to click regardless. **Run now** never waits.
- **At set times** follows the clock of the computer the browser runs on. An RDP server may be set to another time zone.
- While the schedule is ON, the extension asks the browser to keep the Outlook tab awake. If the browser has unloaded the tab anyway, the extension reloads it first. If you still see "asleep" in the panel, add Outlook to the browser's own list of sites that must stay active, in its performance settings.
- The panel tells you which folders were clicked and which were not found. "Checks done" counts checks that clicked at least one folder, including **Run now** while the loop is on. The rest show as "skipped".
- The shortest interval is 1 minute.
- Nothing is sent anywhere — the extension only reads your settings locally and clicks folders in your own Outlook tab.

## Files

| File | Purpose |
|------|---------|
| `manifest.json` | Extension definition (Manifest V3) |
| `background.js` | Holds the schedule, fires the clicks |
| `content.js` | Finds and clicks the folders inside Outlook |
| `popup.html/.css/.js` | The black-and-gold control panel |
| `icons/` | Toolbar icons |
| `update.bat` | Gets the latest code from GitHub |

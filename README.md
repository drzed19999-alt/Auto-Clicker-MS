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

**Updating from an earlier version:** open the extensions page and press the **reload** arrow on the OUTLAWS card.

## Use

1. Open Outlook on the web and sign in. Keep the tab open, with the folder list showing — the extension clicks inside that tab.
2. Click the **$** icon to open the panel.
3. Pick **Every N min** (default 30) or **At set times**.
4. Flip the top switch **ON**. This saves what the panel shows and starts the schedule.
5. After later changes, press **Save schedule**. Closing the panel without saving discards them.
6. **Run now** clicks the folders shown in the panel immediately, so you can test.

The folder list is editable — add or remove items, and the numbers show the click order. Type each name as it appears in Outlook; capitals and accents don't matter. Inbox, Sent Items and Drafts are also found when Outlook is in French, Arabic, Spanish, German, Italian, Portuguese or Dutch.

## Notes

- The schedule keeps running in the background as long as the browser is open; you don't need the panel open.
- If no Outlook tab is open when the schedule fires, that run is skipped (nothing is clicked).
- **If you're using Outlook** when the schedule fires, the run waits and tries again every 2 minutes, up to 5 times. **Run now** never waits.
- While the schedule is ON, the extension asks the browser to keep the Outlook tab awake. If the browser has unloaded the tab anyway, the extension reloads it first. If you still see "asleep" in the panel, add Outlook to the browser's own list of sites that must stay active, in its performance settings.
- The panel tells you which folders were clicked and which were not found.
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

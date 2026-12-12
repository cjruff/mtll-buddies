# MTLL Challenger Buddies — Sign-up page

Buddy sign-ups for the MTLL Challenger Division.
Code © Corey J. Ruff

## How it fits together

| Piece | Where it lives | What it does |
|---|---|---|
| The page (`index.html`, `logo.png`, `mascot.png`, `icons/`, `manifest.webmanifest`) | This GitHub repo, published with GitHub Pages | What volunteers see and use to sign up, change or cancel |
| The back end (`apps-script/Code.gs`, `Admin.gs`, `AdminWeb.gs`) | Google Apps Script, attached to the "MTLL Buddies" Google Sheet | Saves sign-ups, sends confirmations, reminders and messages |
| The coordinator page (`apps-script/AdminPage.html`) | The same Apps Script, opened through a Google sign-in | Lets the coordinator see sign-ups, remove them, send messages and set up seasons |
| Dates, slots, wording, settings | The Google Sheet (`Slots`, `Settings` tabs) | Most season-to-season work is done on the coordinator page, which writes to these tabs |

The page talks to the back end through the Apps Script `/exec` link (`API_URL` in `index.html`).

## Everyday coordinator work (no code)

Open the **Coordinator log-in** link at the bottom of the sign-up page, signed in to the coordinator Google account.

- **Sign-ups:** every date and time slot, with each volunteer's name, count, comment, email and cell. From here you can **Message** or **Remove** a volunteer, change a slot to Open, Closed or Cancelled, change how many spots it has, open or close sign-ups, and turn reminder emails on or off.
- **Message:** email everyone on upcoming dates, one date, one time slot or one person. Text messages also show up here once Twilio is set up (see below).
- **Season:**
  - *End of season:* **Archive** copies every date and sign-up (with contact info) to a new `Archive <season name>` tab in the Sheet. It then clears the schedule, closes sign-ups and turns reminders off.
  - *New season:* enter the season name, location, time slots and first and last game. Every week in between is listed, and you can tap any date to skip it. While a season is running, this form adds more dates instead.

The Sheet's **Buddies** menu still works too, for anything you'd rather do there.

**Signed in to more than one Google account?** Google can mix them up. Open the coordinator page in a private window, or in a Chrome profile used only for the coordinator account.

## One-time setup: the coordinator page

The coordinator page is the same script deployed a second time, set so only the coordinator account can open it:

1. Copy `apps-script/AdminWeb.gs` and `apps-script/AdminPage.html` into the Apps Script project (**+ → Script** / **+ → HTML**, named `AdminWeb` and `AdminPage`). Also update `Code.gs` and `Admin.gs`.
2. In the Sheet, run **Buddies → Setup / repair tabs** once. This adds the new **Season Name** and **Admin Page URL** settings.
3. In Apps Script, go to **Deploy → New deployment → Web app**. Set **Execute as: Me** and **Who has access: Only myself**, then click **Deploy**.
4. Copy that `/exec` link into **Settings → Admin Page URL**. The **Coordinator log-in** link then appears on the public page (`?admin=1` is added automatically).

## Changing the code

**Look and layout of the public page** → edit `index.html` in this repo (the pencil icon on GitHub works). Commit, and the site updates in a minute or two.

**Saving, emails, reminders, texting, the coordinator page** (rare) → edit `apps-script/*` here, paste into the Apps Script editor, then update **both** deployments (public and coordinator):
**Deploy → Manage deployments → pick one → pencil → Version: New version → Deploy**, then do the same for the other one.
Never use *New deployment* for updates. That creates a new `/exec` link, and the links in `index.html` and Settings would need updating to match.

## Handing this off

- Everything belongs to the coordinator Google account. Hand over its password, and have the new coordinator change the account's recovery phone, recovery email and 2-Step Verification phone to their own.
- This repo currently sits on a personal GitHub account. Before giving MTLL the link, move it to a GitHub organization owned by the coordinator account (**Settings → Transfer ownership**). The Pages address changes when you move it, so update **Settings → Public Page URL** afterwards.
- If the Sheet moves to a new Google account, redeploy both web apps from that account, update `API_URL` in `index.html`, and update **Settings → Web App URL** and **Admin Page URL**.
- Texting uses Twilio keys stored in **Apps Script → Project Settings → Script Properties** (`TWILIO_SID`, `TWILIO_TOKEN`, `TWILIO_FROM`). They are not in this repo, and should never be added to it.

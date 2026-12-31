# The terrarium: a screen at home that shows your agents

Webgentz has a page made for a screen you leave running in a room: an old
iPad on a stand, a spare monitor, or (later) a Raspberry Pi with a small screen
inside a glass jar. It shows the jungle (or a fish tank) on one side and a big,
readable board on the other: every agent's name, whether it is **Working**,
**Needs you**, **Stuck** or **Done**, what it is doing right now, and for how long.

Open it on the Mac first to see it:

- <http://localhost:8765/?display>, your real agents
- <http://localhost:8765/?display&demo>, fake agents, to try it out
- <http://localhost:8765/?display&demo&theme=aquarium>, the fish tank

Press **Escape** to go back to the normal page.

## What the display page does

| | |
|---|---|
| **No buttons** | No top bar, side sheets, hover cards or ledger. Taps never open, close or approve anything. |
| **Big type** | Text is sized from the screen, so names can be read from across a room. Wide screens put the board on the right; tall screens (an iPad held upright) put it along the bottom. Agents that do not fit are counted ("+ 3 more on the tree"). |
| **Most urgent first** | Needs you, then stuck, then working, then just done, then idle. A golden glow pulses round the edge while anyone needs you. |
| **Jungle or fish tank** | Double-tap the screen to switch. It remembers the choice. `&theme=aquarium` or `&theme=jungle` in the address picks one for that page. On the normal page it is under the gear: **World**. |
| **Keeps going** | It reconnects by itself when the Mac sleeps or the server restarts. Back after more than two minutes away, it reloads to pick up any new code, and it also reloads once a day at 4 AM. |
| **Kind to cheap screens** | The whole picture moves by up to 3 pixels every few minutes, so nothing burns in. The mouse pointer hides after 3 seconds. |
| **Quiet hours** | `&dim=23-7` darkens the screen from 11 PM to 7 AM. It brightens again while an agent needs you. |
| **Morning briefing** | From 5 AM to noon a card at the top of the board says what needs you, what finished overnight and what you've been working on. Tap it to hear it read aloud. `&brief=6-10` changes the hours, `&brief=off` hides it. |
| **Sounds** | `&sound=on` plays a chime when an agent needs you and a soft note when one finishes (if the browser allows sound without a tap). |

## Step 1: let other devices on your Wi-Fi see the server

By default the server only answers your own Mac. To let the iPad (or a Pi)
watch, give it a **view token**: a password that can only watch. Your Mac keeps
full access without any token, so your hooks and scripts need no changes.

```bash
# Make up a view token once and keep it somewhere safe:
python3 -c 'import secrets; print(secrets.token_urlsafe(16))'

# Then start the server listening on the network with that token:
WEBGENTZ_HOST=0.0.0.0 WEBGENTZ_VIEW_TOKEN=<your view token> python3 server.py
```

If you use `autostart.py`, run the install again from a shell with those two
settings, and it keeps them:

```bash
WEBGENTZ_HOST=0.0.0.0 WEBGENTZ_VIEW_TOKEN=<your view token> python3 autostart.py install
```

The first time, macOS may ask whether Python may accept incoming network
connections: say **Allow**.

With a view token, other devices can only read the live view
(`/stream`, `/api/state`, `/api/daily`, `/api/notes`). They cannot send events,
open or close apps, approve anything, or read your notes. Without one, anyone on
your Wi-Fi could, and the server prints a warning.

Find your Mac's network name in **System Settings → General → Sharing**, at the
bottom ("Local hostname", something like `Ians-MacBook-Air.local`).

## Step 2a: an iPad

1. On the iPad, open Safari and go to
   `http://<your Mac's local hostname>:8765/?display&token=<your view token>`.
   Add `&theme=aquarium` if you want the fish tank first, and `&dim=23-7` for
   quiet hours.
2. Tap **Share → Add to Home Screen**. Opened from the Home Screen icon, it
   fills the whole screen with no Safari bars. (The display page keeps the
   token in its address on purpose: the Home Screen app does not share Safari's
   saved data, so it needs the token in the address it saves.)
3. Keep the screen on: **Settings → Display & Brightness → Auto-Lock → Never**,
   and keep the iPad plugged in. Browsers only let a page hold the screen on
   over `https` or on the same computer, so this setting is needed.
4. Optional, to lock it to Webgentz: **Settings → Accessibility → Guided
   Access**, turn it on, open the Webgentz icon and triple-click the top (or
   home) button.

If the Mac is asleep the page shows "Server offline, retrying" and comes back
by itself. If the iPad shows Safari's own error page (the Mac was off when it
loaded), open it again.

## Step 2b: a spare monitor

Plug it into the Mac, open <http://localhost:8765/?display> in a browser
window on that monitor, and make the window full screen. Nothing else is
needed: on the same computer the page keeps the screen awake by itself.

## Step 2c: a Raspberry Pi in a glass terrarium (the hardware project)

What to get:

- A **Raspberry Pi 5** (a Pi 4 may work but could stutter; untested), its power
  supply and a microSD card.
- The official **Raspberry Pi Touch Display 2**: the 7-inch ($60) or the
  5-inch ($40). Both are 1280×720 when turned sideways, which suits the board.
- Something glass to put it in: a jar, a small fish tank or a terrarium box,
  with moss, stones or sand around the screen.

Set it up:

1. Install **Raspberry Pi OS (with desktop)** with Raspberry Pi Imager, and
   connect it to the same Wi-Fi as the Mac.
2. Copy `pi/setup-kiosk.sh` from this repository to the Pi and run it with
   your display address:

   ```bash
   bash setup-kiosk.sh "http://<your Mac's local hostname>:8765/?display&token=<your view token>&theme=aquarium"
   sudo reboot
   ```

   The Pi then boots straight into the display, waits for the Mac's server if
   it is not up yet, reopens the browser if it ever closes, and keeps the
   screen from blanking. `bash setup-kiosk.sh --uninstall` undoes it.

Nobody has tried this on a real Pi yet, so expect a little fiddling.

## Ideas for the hardware later

- An LED strip or a single RGB light that glows yellow when an agent needs you
  (the Pi can read `/api/state` with the view token).
- A physical button on the jar that switches between jungle and fish tank.
- A tiny speaker for the chimes.

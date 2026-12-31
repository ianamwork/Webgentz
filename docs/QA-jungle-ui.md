# Jungle UI manual QA checklist

Run this after any change to `web/` (the main page, not the history page).
Start the server with `python3 server.py`, open <http://localhost:8765/?demo>,
and wait about 10 seconds for all 9 demo agents to arrive. Demo agents are
random, so check behaviour, not exact numbers. Keep the browser console open:
it should stay free of errors the whole time.

Clear test state first (DevTools console):
`localStorage.removeItem('wg-customs'); localStorage.removeItem('webgentz.layerNames')`

## A. Load
- [ ] A1. The page loads with no console errors and the tree draws on the canvas.
- [ ] A1b. The tree keeps its 4:3 shape at any window size (nothing looks stretched). Space around it shows a soft, blurred copy of the scene, and the layer labels sit on their branches.
- [ ] A2. Agents walk in one by one; after ~10s the HUD says **9 agents**.
- [ ] A3. The HUD shows the WEBGENTZ logo, "N agents · M working" (readable in day and night), a gear button with the current time, and a **Quest Board** button.
- [ ] A4. While any agent needs you, the Quest Board button shows a yellow "N need you" badge on its corner. The button and the counts do not shift when it appears.
- [ ] A5. The layer labels (Canopy, Understory, Roots) show "N agents" for layers that have agents and nothing for empty layers.
- [ ] A6. The clock shows the real local time (auto mode).

## B. Settings popover (gear button)
- [ ] B1. The popover is closed when the page first loads; the gear opens it, hanging just under the gear.
- [ ] B2. It shows the Bank total in dollars, a **View details** button, Light/Dark and Day/Night toggles. The chosen option in each toggle is filled.
- [ ] B3. The gear button opens and closes it.
- [ ] B4. Pressing anywhere outside it (and outside the gear) closes it.
- [ ] B5. **Dark** switches the page to the dusk theme and highlights Dark; **Light** switches back.
- [ ] B6. **Night** animates the clock to about 10:00 PM; **Day** to 12:00 PM. The clock then stops following real time.
- [ ] B7. **View details** opens the Bank window and closes the popover.

## C. Canvas
- [ ] C1. Hovering over an animal shows a card: avatar, name (hex suffix dimmed), kind · layer, status tag, provider badge (Claude/OpenAI), current detail, tokens/cost/active time.
- [ ] C2. Moving off the animal, or out of the canvas, hides the card.
- [ ] C3. Hovering the bank (hut left of the trunk) shows "Bank · today $X".
- [ ] C4. Hovering the quest board (right of the trunk) shows "Quest board", plus "· N need you" when any do.
- [ ] C5. Clicking an animal opens its side sheet and sends `POST /api/open`.
- [ ] C6. Clicking empty canvas closes the sheet.
- [ ] C7. Clicking the bank opens the Bank window; clicking the board opens the Quest Board.

## D. Agent sheet
- [ ] D1. The header shows avatar, name, kind · layer, provider badge and status tag.
- [ ] D2. The stat grid shows Tokens, Cost and Active time. The sheet is only as tall as its content, and never covers the ledger drawer (the drawer leaves room for it).
- [ ] D3. **Tools**, **Recent** and **Details** expand and collapse, and the chevron flips. Details lists project folder, "Running in" (for app agents), session id, started, layer, type and token counts.
- [ ] D4. The palette button shows colour swatches. Picking one recolours the avatar and the animal on the tree, for every kind of animal (frog, owl, monkey and macaw included). The reset swatch restores the default.
- [ ] D5. A picked colour survives a page reload.
- [ ] D6. For an agent that needs you, the sheet shows **Approve**, **Deny** and a find button. Approve turns it to Working and Deny to Idle, straight away.
- [ ] D7. **Send away** (at the bottom of the sheet) calls `POST /api/dismiss`. Demo agents are unknown to the server, so an error alert appears and the sheet stays open.
- [ ] D8. **Close terminal** only appears for Terminal/iTerm2 agents with a tty (never in demo mode).
- [ ] D9. Clicking the header calls `POST /api/open`.
- [ ] D10. The X button, the Escape key, and clicking outside the sheet (not on the canvas) all close it.
- [ ] D11. With Recent and Details open and the sheet scrolled down, live updates keep the scroll position and keyboard focus (Tab to a button and wait a few seconds).

## E. Ledger (bottom bar)
- [ ] E1. Closed, it shows "Ledger", an unread count, and the latest message.
- [ ] E2. Clicking it opens the drawer on the **Chat** tab: "All agents" plus one channel per agent, with message counts. Newest messages are first.
- [ ] E3. Clicking a channel shows only that agent's messages; "All agents" shows everything again.
- [ ] E4. The **Who's on what** tab lists every agent with job, activity, a token bar and a status tag. Clicking a row opens that agent's sheet.
- [ ] E5. The Close button, Escape, and pressing outside the drawer all close it.
- [ ] E6. After the drawer has been opened, the unread count resets.
- [ ] E7. At the top of the chat feed, new messages appear at the top. Scrolled down, the messages you are reading stay put as new ones arrive.

## F. Quest Board
- [ ] F1. The HUD button opens it over a dark backdrop, with "Agent updates" on the left and "Your quests and notes" on the right. Agents that need you come first, with **Approve**, **Deny** and **Find on tree**.
- [ ] F2. Posting an empty note does nothing.
- [ ] F3. Posting text adds the note to the list and clears the box.
- [ ] F4. The note is still there after a reload (it is loaded from `/api/notes`).
- [ ] F5. While you type, live agent updates do not wipe the draft or move the cursor.
- [ ] F6. The X button, clicking the backdrop, and Escape all close it.

## G. Bank window
- [ ] G1. The tiles show today's spend, tokens used and tool calls.
- [ ] G2. The table lists every agent with layer, tokens and cost. Clicking a row opens that agent's sheet and closes the window.
- [ ] G3. With some history in the database, a 14-day chart appears and **Cost** / **Tokens** switch what it shows. It always shows 14 days in a row, and the last bar is labelled with today's date (not yesterday's). With no history, an empty state explains why.

## H. Renaming layers
- [ ] H1. Clicking a layer label turns it into a text box with the name selected.
- [ ] H2. Enter (or clicking away) saves. The new name shows on the label, in hover cards, and in the sheet.
- [ ] H3. Escape cancels: the box goes away and nothing is saved, even after clicking elsewhere.
- [ ] H4. Saving an empty name, or the default name, goes back to the default and the box goes away.
- [ ] H5. Custom names survive a page reload.

## I. Live mode (no `?demo`)
- [ ] I1. Open <http://localhost:8765/>. The page connects to `/stream` without errors.
- [ ] I2. `curl -X POST localhost:8765/event -d '{"session_id":"qa","event":"start","agent_type":"python"}'` makes a new animal appear.
- [ ] I3. Stopping and restarting the server: the page reconnects by itself within a few seconds.
- [ ] I4. Clicking a live agent and pressing **Send away** removes it without an error.

## L. Canvas
- [ ] L1. On a retina screen the pixel art is sharp, with every art pixel the same size (in DevTools: canvas width × devicePixelRatio ÷ 576 is a whole number once it is 2 or more).
- [ ] L2. Hovering and clicking still hit the right animal, the bank and the board, with the canvas centred.
- [ ] L3. A few leaves drift down from the canopy. With reduce motion on (J4) they are gone.
- [ ] L4. Switch to another tab for a while and back: the tree carries on with no jump or burst of movement.

## K. Layout, type and keyboard
- [ ] K1. At 1440×900, 1024×768 and 390×844 nothing overflows the window, and every HUD button can be reached. On a phone the gear and Quest Board are icon buttons, and the sheet, drawer and modals fill the width.
- [ ] K2. Every status tag shows an icon as well as a colour (working, needs you, stuck, idle, sleeping, done).
- [ ] K3. Tab moves through the layer names, the HUD buttons and the open panels with a visible focus ring (white over the canvas).
- [ ] K4. Tokens and costs line up as numbers (tabular figures) in the HUD, sheet, roster and Bank.

## J. Motion
- [ ] J1. The agent sheet slides in from the right, the ledger rises, modals fade and grow slightly, and the settings popover and hover cards fade in. All take a quarter second or less, with no bounce.
- [ ] J2. Closing any of them plays a shorter exit before it disappears. Reopening during the exit simply keeps it open.
- [ ] J3. When an agent starts needing you (or finishes), its status tag and the "need you" badge give one soft ring, not a repeating blink.
- [ ] J4. With the OS "Reduce motion" setting on (DevTools: Rendering → prefers-reduced-motion: reduce), nothing animates and panels close instantly.

## T. Fish tank and the display page
- [ ] T1. Gear → **World → Fish tank** swaps the tree for the tank: same agents, now sea creatures, with Surface / Reef / Sea floor labels. Hover, click, the chest (Bank) and the sign (Quest Board) behave like the hut and board. **Jungle** swaps back, and the choice survives a reload.
- [ ] T2. `/?display&demo` shows no HUD, ledger or cards, and a board with the clock, a headline ("N working" or "N need you" in yellow) and one row per agent, most urgent first. Clicking an animal does nothing.
- [ ] T3. At 1920×1080 and 1180×820 the board is on the right; at 820×1180 it is along the bottom in two columns. Agents that do not fit are hidden and counted ("+ N more on the tree"), never cut in half.
- [ ] T4. Double-click (double-tap) switches jungle ↔ fish tank. Escape goes back to the normal page.
- [ ] T5. `/?display&dim=0-23` darkens everything; it lifts while an agent needs you.
- [ ] T6. Stop the server: the board footer says "Server offline, retrying". Start it again within two minutes: it says "Live" with no reload.
- [ ] T7. `/?display&token=x` keeps `token=x` in the address bar (needed for an iPad Home Screen icon); the normal page still removes it.

## S. Helpers (subagents)
- [ ] S1. Send hook payloads for one session plus five `agent_id`s (or run a Claude Code task that starts subagents). The session gets three small copies of its animal walking behind it in the jungle, and three small fry in the fish tank, and its name tag shows "+2". The helpers never get a spot or a board card of their own.
- [ ] S2. A helper with a `Notification` shows a full-size yellow "!" over the small copy; the display headline counts it in "N need you", and the agent's card says "· 1 needs you" in yellow.
- [ ] S3. Two agents with helpers at the same spot stand far enough apart that their helpers do not mix, and their name tags stack instead of overlapping.
- [ ] S4. The agent's details show a **Helpers** section (open by default) listing each helper's type, status and current tool.
- [ ] S5. `SubagentStop` with the helper's `agent_id` removes that helper and adds "Helper … finished" to the agent's recent list. `SessionEnd` on the agent removes all its helpers.

Not practical to check by hand: idle agents fall asleep after 15 minutes, and
the clock moves forward once a minute in auto mode.

## Tips for testing

- Keep the browser tab visible. Hidden tabs pause animation frames, so the tree,
  clock and HUD stop updating and checks give wrong results.
- Demo agents get new ids on every reload, so D5 can only confirm the colour is
  saved in `localStorage` (`wg-customs`), not that it shows on the same animal.
- Clear `localStorage` *before* loading the page, not after; the page reads it
  once at start.
- Closing panels play an exit animation of up to 180ms. A closing panel has the
  `is-leaving` class and is still in the page until it ends, so scripted checks
  should treat `is-leaving` as closed, or wait a moment.

## I. Brands (brands.json)
- [ ] I1. Each brand is its own family: Claude agents are bugs (ant, beetle, butterfly, ladybug), Grok birds, OpenAI reptiles, Gemini frogs, others monkeys.
- [ ] I2. Two agents of the same brand never look identical (different colour or species).
- [ ] I3. The "Who's who" key (bottom right of the world) lists each brand with up to three of its animals, its family, a head count and a yellow "!N" when some need you. It fades while a creature walks behind it.
- [ ] I4. Name labels above animals have a small square in the animal's colour, and sit above the status marker. Agents crowded at the quest board stand apart and their labels alternate heights.
- [ ] I5. Hover cards, the sheet and the ledger show the brand badge (e.g. GROK) in the animal's colour. Near the top of the world the hover card opens below the animal.
- [ ] I6. A colour picked in the sheet's palette still wins over the brand colour, for ladybugs and butterflies too.

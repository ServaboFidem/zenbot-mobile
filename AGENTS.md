# zenbot-mobile

The OpenZenBot phone app: an Android app (Expo, React Native, TypeScript) that pairs with ZenBot running on the
owner's computer and reaches it over the owner's Tailscale tailnet. iOS is out of scope for now. After this page you
can run the app, find your way round the code, and know the rules a change must keep.

This repo is a submodule of `open-zenbot` at `apps/zenbot-mobile`. The computer's side (the harness, its HTTP API,
pairing, Tailscale) lives there, not here: its `AGENTS.md`, section `### Reaching ZenBot from a phone`, is the
contract this app is built against. The design the app follows is the Claude Design handoff at
`research/mobile-app/design_handoff_openzenbot_mobile/` in the parent repo (git-ignored, on the owner's computer only).

## What the app does

- **Pairing.** Scan the QR code from the desktop's Settings > Phone (`openzenbot-pair:v1?host=<name>&code=<code>`), or
  type the address and code. `POST /phones/pair {code, name}` answers the phone's credential (`ozp_...`) once.
- **Connection states.** Starting (the harness's memory warming up, from `/warmup`), can't reach (full screen when
  nothing has loaded yet, else a bar over the cached screen), signed out (the computer revoked this phone).
- **Home.** The first approval waiting, running sessions, today's agenda, birthdays and weather, Ask ZenBot.
- **Approvals.** A list polled every 4 s while the app is open, with a banner on a new one; a detail screen with
  one-tap Reject and a 900 ms hold to Approve.
- **Chat.** ZenBot's messages go through `/orchestrate` like the desktop's; other bots get `/bots/{id}/tasks`
  directly. A reply shows as it is written, with its tool steps and the approval it waits on. Every running one-to-one
  task is followed, several at once, including one started on the computer: it is found by reading `/sessions` when a
  thread, Chat or Home comes into view (and every 30 s on Home), when the app returns to the foreground, when a task
  pauses or resumes, and every 10 s on a thread; when a new one is found, the computer's current conversation for its
  bot is read again, so a thread on that bot shows that one. Two tasks running in one conversation each show live, and
  Stop acts on the newest in the conversation shown. Routine runs, the tasks of studio and closed bots and room turns
  are not followed this way; a room's screen follows its own turn. A paused task shows a card with the reason:
  Try again and Stop, or, when the supervisor halted it,
  Keep trying and Give me your best answer. The card has no buttons until the sessions list says which. A refused
  button (the card's, or Stop) says why under the exchange it was about, and the line stays when the card goes. The
  thread keeps to the end of a streaming reply until the reader scrolls up, and again once they are back near the end.
  A finished exchange says how it ended (Cut short with "Why this stopped", Stopped, Interrupted, This task failed,
  with Retry when the newest one was stopped, interrupted or failed), says when earlier turns could not be summarised,
  and marks a set-aside one. A reply's Copy reply, and the Copy on each code block, puts the text on the phone's
  clipboard and says "Copied" (or "Couldn't copy") for a moment. A code block has a bar with its language and Copy, the
  language being the first word after the fence, which the bar shows. Wrapping goes by that word: a block with none or a
  plain-text one (`isProse`, the desktop's rule) wraps its lines, any other scrolls sideways.
  A table shows as a grid that scrolls sideways, its columns growing to fill the message when they are narrower than
  it; 100 rows and 20 columns at most are drawn, with a line under the table for each saying how many more there are.
  A thread's finished reply with text also has Remember this (not in rooms, and not on a reply that is live, cut short,
  stopped or failed), which stores the reply as a fact on the computer, as the desktop does. It reads "Remembering…"
  while the computer is asked and takes no second press; then "Remembered", for good, with the toast "Remembered. It
  shows in Knowledge." A failure says why under the reply and can be pressed again: "Not remembered: it looks like it
  holds a secret.", any other refusal in the computer's own sentence, "Your computer did not answer. Check Knowledge
  before trying again.", or, when there is no sentence, "That did not work. Check Knowledge before trying again." A
  computer error (5xx) always says to check Knowledge, whatever sentence it has. A failure that arrives after the thread
  was left shows as a toast. Nothing of this is kept once the thread closes.
  While anything runs, a strip over the tabs says what (waiting on your approval, paused,
  "<bot> is replying" or how many bots are working) and opens that chat at that conversation. A running session on
  Home does the same, except that a room's opens the room, and one with no known conversation, or of a bot the phone offers no
  chat with, opens the bot's thread without switching.
- **Conversations.** A thread's Conversations button starts a new conversation or goes back to an earlier one. The
  sheet reads the bot's list again as it opens and leaves the thread where it is. It lists the bot's conversations,
  each with its title, how many messages it has, when it was last used and what is running in it; New is off while the
  shown one has nothing in it, and pressed twice it makes one. Picking another one makes it current on the computer
  too, and stops a reply being read aloud. A send from the phone makes the conversation on screen current again if the
  computer had moved on, when the phone can read the bot's list. A reply shows in its own conversation, and a dot on
  the button says the bot is working in another. A switch that fails says "That conversation could not be opened." and
  reads the computer's current conversation again, so the thread may show that one under the line. The Chat tab lists
  up to ten of the newest conversations across bots (Recent); a row opens that bot at that conversation.
- **Attachments.** The plus beside a thread's message box adds files: Take a photo (the phone's camera app), Photos
  (Android's photo picker) or Files (its file picker). Each shows as a chip that is uploading, ready, or refused with
  its sentence, and can be removed. The rules are the desktop's: 10 files and 4 pictures a message; PNG, JPEG, WebP,
  `.csv`, `.docx`, `.epub`, `.json`, `.markdown`, `.md`, `.pdf`, `.pptx`, `.text`, `.txt` and `.xlsx`; a document up to
  20,000,000 bytes (read from the file when the picker gives no size). The phone also takes HEIC and HEIF, which it
  converts, and refuses a GIF; a picture type it does not know, such as `image/jpg`, goes by the file's suffix. Before
  uploading, it fits a picture inside 2048 px a side and saves it as JPEG (a PNG stays PNG; a WebP is sent as it is, up
  to 50,000,000 bytes); a picture with no name is `photo.jpg`, or `photo.png` for a PNG. Send waits while a chip
  uploads or more than 4 pictures are ready, and a message may be files with no text, which to ZenBot goes straight to
  it without routing. When a ready picture's bot is not known to see pictures (`sees_images`), a line says so; it does
  not stop the send. A send that fails keeps the chips. Retry on a failed exchange sends that exchange's own files, not
  the chips. Chips belong to the open thread screen: they stay across a switch of conversation and go when it closes. A
  picture the owner sent shows as a thumbnail in their bubble, any other file as its name. A picture, the owner's or a
  bot's, opens full screen: pinch to 5x, drag, double tap, Share and Save to phone. A tap on another file offers Open,
  Share and Save to phone; these fetch it to the app's cache first, in a folder of its own for each file on the
  computer, so two of one name don't overwrite each other. Save to phone asks for a folder every time and never
  replaces a file: a taken name is saved as `name (2).ext`, up to `(9)`. A save that fails says "Can't save the file
  there. Try another folder." Rooms have the same viewer and the same three actions on a bot's attachment. Pages and
  designs stay closed.

- **Events.** The computer's calendar, as an Agenda (days with events, from today) and a Day view (a time grid). Open
  an event for its detail; Edit and Delete work only when the computer can be reached and the harness says the event
  is `editable`. New events can be added and existing ones edited in an editor with native date and time pickers. Pull
  to refresh reads the calendar again and asks the harness to sync with Google (`POST /calendar/sync`, which waits for
  Google's whole run, so it has a 60 s timeout of its own).
- **Held events.** A new event made while the computer can't be reached is kept on the phone (the outbox) and shown
  in the agenda marked as waiting. It is sent when the computer is reachable again. A held event can be edited or
  discarded while it waits; one the harness refused shows the harness's sentence and can be edited or discarded. A
  held event whose send may have reached the computer (a request that left but got no answer: `checking`) can't be
  edited until the computer is back: it is first looked for there, and sent again only if it isn't found. Discarding
  it on the phone doesn't remove a copy that did land.
- **For you.** The scout's newest picks (the newest digest) as cards: picture, time on the listing's own clock (its zone
  named when it differs from the phone's), place, the scout's "Why", the listing's page, Add to calendar and Not for
  me. Find events now starts the scout (`POST /discover/run`) and the tab watches it until a new digest arrives, the
  scout stops, or 15 minutes pass. Opening a listing's page and coming back asks "Did you sign up?" once.
- **All events.** Every local event the computer last read, from today on: search by name, venue or city, category
  chips (the most common first), the count and when it was read, and Refresh (offered no sooner than the computer's
  own 12 hours; it watches the read and loads the list again). A row opens the event: its picture, details, the
  listing's page and Add to calendar. Adding needs the computer (it checks the times against its own copy of the
  listing and keeps one calendar event per listing), so nothing from discovery is held on the phone. When discovery
  isn't set up on the computer, both tabs say to set it up there.
- **More.** Music, UniFi (only while the computer has it on, with how many doorbell rings are new), Routines, Knowledge
  and Settings; the note that the design studio lives on the computer;
  and this phone's row, which opens Settings › Phone.
- **Rooms.** The Chat tab has a Rooms section between Bots and Recent: up to five rooms that are not archived, the most
  recently active first, each saying that it waits on your approval, who is working, or its members; then All rooms, or
  New room alone when there are no rooms. It is read when the tab comes into view and on pull to refresh. All rooms lists
  every room with its members, topic, "Led by ZenBot" and who is working, archived rooms below behind Show. A room shows
  its current conversation's posts (the user's as bubbles, a bot's as a chat reply with its attachments, which open as in
  a thread). While a turn runs, the screen follows its session and shows the chat's live view under the posts (steps,
  words as they are written, the approval card, the paused card; a lead's bare `PASS` is not shown), keeping to the end
  until the reader scrolls up, and a row above the Post box says who is working, with a Stop button. A stop says
  "Stopping <bot>…" until the turn's session has gone, then "You stopped <bot>.", or nothing when the bot's reply
  arrived anyway. Each bot post has Reply, which puts a bar over the Post box and sends the post as a reply to it, and a
  reply says above it what it answers; one with words has Copy reply beside Reply. A question form in a bot's post is
  filled in and sent as a reply to that post. When nobody would answer the draft, a line says "No bot will answer this.
  Mention one with @." The Post box has a chip per member that adds `@<bot id>`. The room is read every 2 s while a bot
  works, every 10 s otherwise, and at once when a turn's stream ends. The menu switches or starts a conversation, edits
  the members (2 to 6 bots), archives or unarchives, and deletes after a confirmation (not while a bot works). New room
  takes a name and bots and opens the room. A message to ZenBot that it hands to a room opens that room, and a running
  session on Home that belongs to a room opens the room.
- **Music.** Two tabs. This week: the music librarian's newest weekly digest, a card per album with its cover, the
  librarian's reason, two tracks to start with and what it is like on your shelf; Listen (YouTube Music), Want it (the
  Discogs wantlist, through the computer), Pass and I own this, and Undo. Opening it marks the digest read. Sonos: pick a
  Sonos Favorite and the speakers, Play; then each group with what plays, previous / play-pause / next and each
  speaker's volume in steps of 5, never above the computer's limit. Read every 5 s while open. The taste map, digest
  history and Music settings stay on the computer.
- **UniFi.** The computer's read-only view of the owner's UniFi console, in three tabs. Network: the internet line with
  its traffic now and lately (download and upload on one scale), latency and availability, the console's uptime,
  versions, CPU and memory, how many are connected, the devices with chips by kind, and Ask NetworkEngineer. The
  computer asks the console again when it opens and every 15 s while it is on screen; until the first answer, and after
  a failed one, it says the numbers are not current. Cameras: a still picture from each, doorbells first, taken again
  every 30 s and when the doorbell rings; a tap opens a new larger one in the viewer, without Share or Save. A picture
  that cannot be refreshed stays, with its time. Alerts: the newest 50 rings, where each was announced, Dismiss and Mark
  all read, which the desktop shows too. While UniFi is on and the app is open, a new ring shows a banner over any
  screen (and the phone buzzes): View opens the cameras and leaves the ring unread, Dismiss marks it read. There is no
  push: with the app closed or in the background nothing shows, and a ring more than 5 minutes old is only counted. The
  address, the key, the watcher and where rings are announced are set on the computer; its desktop-notification switch
  does not change the phone's banner.
- **Routines.** What the computer's scheduler runs: each card has its schedule in words, bot and skill, the next and
  last run, an Enabled switch and Run now ("Running…" while the computer says a run is going). New and Edit open an
  editor: name, bot, one of that bot's attached skills, and a schedule (weekly on chosen days, daily, or every N hours,
  1 to 168), with the sentence it makes. A routine another part of ZenBot manages keeps its bot and skill. Delete asks
  first. Times are the computer's clock; the next run shown is the computer's.
- **Knowledge.** What ZenBot remembers in shared memory (the desktop's Settings > Memory list), grouped Preferences
  and About you, with search and Forget after a confirmation. Each fact says where it came from in words, never its
  source id, page address or path.
- **Speech.** The phone makes speech itself with Phonon (`gradium-ai/xn-ptts`), in the Easton voice: chat replies
  (a speaker button in a chat's header; only replies to messages sent from this phone, while that chat is on screen and
  showing that conversation, in the Narrator's words from `POST /speech/narrate`, else the phone's own plain text), new approvals ("<bot> <what it
  wants>", never the command; not on silent), and the morning briefing (Home's card with Play and Stop, and once a day
  on opening the app after that morning's time on the computer's clock and before noon, unless Sonos already played
  it or the phone is on silent or Do Not Disturb). Settings › Voice downloads the voice (about 65 MB) from the
  computer, plays a sample, removes it, and holds the three switches. Foreground only: going to the background stops
  speech. A phone whose CPU lacks dotprod and fp16 says "This phone can't make speech." and loads nothing.
- **Settings › Phone.** Whether the computer serves ZenBot to the tailnet (shown, never switched: turning it off cuts
  this phone off too), the paired phones with Revoke on every other one, Sign out of this phone and Sign out all
  phones.
- **Settings.** The panels the phone has first (Notifications, Voice, Speakers, Memory, Skills, Prompt refinements,
  Calendar, Phone, Ledger, About), then, dimmed under "On your computer", the panels about the computer itself. Notifications: the spoken briefing (its switch, schedule, speakers, volume, next and last run,
  Play now, and an editor for its lines of days and a time, its speakers and its volume, held to the Sonos limit), the
  text reminders (what goes out; Send a test text) and the morning digest (the weather city and today's email), the
  last two shown only. Speakers: Sonos on or off, the highest volume ZenBot may set (Save once changed), Look again; the
  Wi-Fi speakers' three switches and the default speaker. Memory: dreaming's switch, minutes idle, its status, Dream
  now, and the facts it learned with Forget; and the Obsidian knowledgebase: its switch, which vault is searched, and
  Check again (not shown by a computer too old to have it). Skills: SkillTuner's suggestions first (Approve, then "Which bots should
  use it?", the fit's bots ticked; Reject after a confirmation), SkillTuner's switch and status, and the installed
  skills, read only. Prompt refinements: PromptTuner's suggestions first, each with its reason, the words it would add to
  the bot's instructions (editable, at most 1,000 characters), a preview of the instructions before and after, Approve &
  apply, Add server only when it would also give the bot a server, and Reject after a confirmation; then its switch
  (which needs dreaming on), its status and Check now. Calendar: whether Google is connected and as whom, the last sync with Sync now, and which Google
  calendars are brought in (one that receives events from here cannot be turned off). Ledger: the newest 50 entries,
  all or of one kind, read only. About: this app's version, the computer's address, whether it is ready and what it
  runs (`GET /health`), and the licence.

Not built yet: renaming, deleting and searching conversations (the computer has no routes for them), the steps of a room turn that has ended, renaming a room, the taste map, digest history and on-request picks, the Sonos morning-routine shortcut, run history (a card shows the last run only), the Settings panels about the computer itself (models, MCP servers, programs, folders, tracing, connected apps), SkillTuner's GitHub repositories and a suggestion's full text, giving a skill to a bot outside an Approve, recording or removing a skill, connecting Google and sending events to it, setting up UniFi or where its rings are announced, live video from a camera, the computer's own version, the dreaming model and the briefing's start-at-sign-in, the design studio (the phone says to open them on
the computer), sending files from a room's composer, sharing into ZenBot from another app, sending video or sound, saving a picture straight into the gallery, push notifications, iOS.

## Commands

```bash
npm install
npm run typecheck        # tsc --noEmit
npm run lint             # expo lint
npm test                 # jest (the pure modules in src/lib)
npm run android          # expo run:android: builds the debug app and installs it on the running emulator or phone
                         # (needs ANDROID_HOME=$HOME/Android/Sdk when the SDK isn't found)
npm start                # Metro only, for an app already installed
npm run icons            # regenerate src/lib/icon-paths.ts after changing NAMES in scripts/build-icons.mjs
npx expo install <pkg>   # add a dependency; never npm install <pkg>, which skips SDK-compatible versions
```

Run typecheck, lint and tests before calling any change done.

### Running it on the emulator (Linux)

- The Android SDK is at `~/Android/Sdk`; the AVD is `Medium_Phone_API_37.0`; adb is
  `~/Android/Sdk/platform-tools/adb`. Start the emulator with `~/Android/Sdk/emulator/emulator -avd
  Medium_Phone_API_37.0`, stop it with `adb emu kill`.
- The first native build takes about 18 minutes; later ones are incremental.
- The debug app loads its bundle from Metro over the LAN IP, which needs Android's "nearby devices" permission
  (`ACCESS_LOCAL_NETWORK`, declared by React Native's debug manifest only, not in a release build). If the app shows
  "Unable to load script", grant it and relaunch:
  `adb shell pm grant dev.openzenbot.mobile android.permission.ACCESS_LOCAL_NETWORK`.
- Don't start Metro with `CI=1`: it turns file watching off, so edits never reach the app.
- Everything after pairing needs a real harness reachable from the device over the tailnet (`tailscale serve` on, a
  pairing code from Settings > Phone). The emulator has no tailnet, so it can only show the first-run screens and the
  errors.

## Layout

| Path | What |
| --- | --- |
| `src/app/` | Expo Router routes, one file a screen. `_layout.tsx` is the root: `SafeAreaProvider` > `AppProvider` > `ChatProvider` > `SpeechProvider` (both remounted with a key per pairing), a `Stack` with one `Stack.Protected` group per status (`unpaired`: welcome, scan, pair; `paired`; `signedOut`; `ready`: `(tabs)`, `approval/[id]`, `thread`, `picture`), and the `ENTRY` map that sends each status to its first screen. Over the ready screens: the approval and doorbell banners, the toast and the starting and can't-reach screens. |
| `src/app/(tabs)/` | Home (`index.tsx`), Chat, Approvals, Events (`events.tsx`: the My calendar, For you and All events tabs; My calendar's Agenda and Day), More (`more.tsx`), with a custom tab bar (`_layout.tsx`: the approvals badge and the working strip). |
| `src/state/app.tsx` | `AppProvider`, `useApp`, `usePending`: the pairing, `status`, `connection`, the warm-up, the approvals poll, `decide`, the toast, and `load(c => ...)`, the way screens call the harness. |
| `src/state/calendar.tsx` | `CalendarProvider`, `useCalendar`: the calendars, the events read for a range, `refresh`, `sync`, `save`, `remove`, and the held-event queue (`flush` when the computer is reachable). |
| `src/state/discover.tsx` | `DiscoverProvider`, `useDiscover` (below `CalendarProvider`, keyed per pairing): the discovery status and newest digest (cached), the pool (not cached: up to 5,000 rows), watching a scout run or a read, `run`, `refreshPool`, `addCard`, `dismiss`, `addEvent`. |
| `src/state/unifi.tsx` | `UnifiProvider`, `useUnifi` (keyed per pairing): the computer's UniFi status (every 60 s), the unread rings (every 4 s while UniFi is on), the ring the banner shows, `refreshLive`, `markRead`, `markAllRead`. It reads only while the app is on screen (`useForeground` in `src/state/foreground.ts`). |
| `src/app/picture.tsx` | The picture viewer: one picture over the whole screen, so Back closes it. It has its own `GestureHandlerRootView` (the app's layout adds none). |
| `src/app/music.tsx` | Music: the This week and Sonos tabs (`MusicWeek.tsx`, `SonosPanel.tsx`). |
| `src/app/unifi.tsx` | UniFi: the Network, Cameras and Alerts tabs (`UnifiNetwork.tsx`, `UnifiCameras.tsx`, `UnifiAlerts.tsx`). The tab is the route's `tab` param, so the doorbell banner can open the cameras. |
| `src/app/rooms/` | `index.tsx` the list (read every 10 s while open), `[id].tsx` a room (its menu, conversations, live turn, posting and replies), `edit.tsx` New room, or a room's members with `?id=`. |
| `src/app/routines/` | `index.tsx` the list (read every 15 s while open, 4 s while a run is going), `edit.tsx` new and edit (`?id=`). |
| `src/app/knowledge.tsx`, `src/app/settings/` | Knowledge; Settings (`index.tsx`, the panel list), `phone.tsx`, `notifications.tsx`, `briefing.tsx` (the briefing's editor), `speakers.tsx`, `memory.tsx` (with `ObsidianSection.tsx`), `skills.tsx`, `refinements.tsx`, `calendar.tsx`, `ledger.tsx` and `about.tsx`; their shared pieces (`Section`, `SwitchRow`, `Stepper`, `sentenceOf`) are `src/components/settings.tsx`. |
| `src/app/discover/` | `[id].tsx` one event from All events, read with `GET /discover/events/{id}`. |
| `src/app/event/` | `[id].tsx` the event's detail (Edit, Delete after a confirm); `edit.tsx` the editor for a new or existing event or a held one. |
| `src/state/speech.tsx` | `SpeechProvider`, `useSpeech`: one `Speaker` (`src/lib/speaker.ts`) fed the app's state (the approvals, the bots' names, the screen shown, the app going to the background), the voice's download and removal, the speech switches, `say`, `stop`, `playBriefing`, `setViewingBot`. Inside `ChatProvider`, which tells it when a followed reply has ended and whether its message was sent from this phone (`onReplyFinished`). |
| `src/state/uploads.ts` | `useUploads`, the thread screen's chips: uploads one at a time, removing (and deleting on the computer), holding a send's ids while it is on its way, and dropping the rest when the screen closes. |
| `src/state/roomTurn.ts` | `useRoomTurn`, the room screen's follow of the open turn's session: its live view (folded by `src/lib/roomTurn.ts`) and the paused card's actions. |
| `modules/phonon/` | A local Expo module (Android only): `PhononModule.kt` (load, speak through an `AudioTrack`, stop, `quiet`, `sha256`; one thread owns every Phonon call), `Cpu.kt` (the dotprod and fp16 check, `CpuTest`), `PhononTTS.kt` (xn-ptts's JNA wrapper), the prebuilt `libptts_ffi.so` for arm64-v8a and x86_64 in `jniLibs/` (built by `scripts/build-phonon.sh`; commit, flags and hashes in `PHONON.md`), and `index.ts`, which elsewhere (iOS, jest) answers not available. |
| `src/state/chat.tsx` | `ChatProvider`, `useChat`: bots, the conversation shown for each bot (`conversations`), each bot's list of them (`lists`), the newest across bots (`recent`, read by `loadRecent`), `open`, `loadList` (the list only), `switchTo`, `openChat`, `isSwitching`, every reply being made (`running`, one `expo/fetch` stream a session), `syncSessions`, `send` (takes upload ids), `stop`, `resume`, `retry`, `wrapUp`, and each bot's error and notice lines (`errorFor`, `noticeFor`). It lives above the screens so replies keep being followed when a thread is left. |
| `src/lib/` | Pure modules, each with a test where it has logic (the device-side `files.ts` and `fileDownload.ts` have none): `chatFiles.ts` (the file rules, their sentences and the chips; a port of the desktop's `src/gui/chat-files.js` plus the phone's rules), `attachments.ts` (what a tap does, the routes, safe file names and types, which paths the viewer may fetch), `zoom.ts` (where a zoomed picture sits), `files.ts` (the camera and the pickers, fitting and converting a picture, download to the cache, open, share, save: every call into those packages), `http.ts` (the one client), `sse.ts` (the event stream), `pairing.ts`, `approvals.ts`, `chat.ts` (folding events into a live reply, an exchange's outcome notes), `sessions.ts` (which sessions are followed and which belong to the conversation shown, what a stream's end means, a pause's buttons and why one was refused, a session's status word, the working strip's line), `conversations.ts` (what a conversation is called, the rows of the Conversations sheet and of Recent, when the shown one must be made current before a send, the chat a running session opens), `batch.ts` (gathering stream tokens between redraws), `copy.ts` (writing to the clipboard and the word a Copy button shows), `remember.ts` (Remember this: which replies offer it, the body it sends, its words), `markdown.ts`, `tableLayout.ts` (a table's column widths, the rows and columns drawn and the lines about the rest), `question-form.ts`, `auth.ts` (secure storage), `cache.ts` (AsyncStorage), `theme.ts` (design tokens), `time.ts`, `icon-paths.ts` (generated); the calendar's: `dates.ts` (UTC instants plus tz, wall time to instant and back with `Intl`, the request body; a port of the desktop's `src/gui/events/dates.js`), `calendar.ts` (the routes' paths, which events show on which day, the agenda's rows), `dayLayout.ts` (the Day view's columns for overlapping events), `editor.ts` (the editor's fields, checks and the body it sends), `outbox.ts` (held events in AsyncStorage), `flush.ts` (sending held events: look first, then send, never twice); discovery's: `discover.ts` (the times sent when a listing is added, how a listing's time and place read, the link rule, the FindLocal credit, watching a scout run, filtering the pool; a port of the desktop's `src/gui/events/discover.js` and `all-events.js`); `phones.ts` (the paired phones and the reach line, their dates), `knowledge.ts` (facts: grouping, search, where each came from), `briefings.ts` (the briefing's status, schedule words, the computer's checks and the one-time-a-day line editing; in part a port of the desktop's `briefings.js`), `notices.ts` (the text reminders' and morning digest's lines), `speakerSettings.ts` (Sonos and Wi-Fi speaker settings), `dream.ts` (dreaming's status and rules), `skillsPanel.ts` (SkillTuner's lines and the attach rules after an Approve, a port in part of the desktop's `skilltuner.js`), `calendarPanel.ts` (the Google calendars brought in), `ledger.ts` (the entries and their one-line data), `promptTuner.ts` (PromptTuner's lines and what an approval would change; a port of the desktop's `prompttuner.js`), `obsidian.ts` (the Obsidian status and what is missing), `unifi.ts` (reading the status and alerts, which ring the banner shows, the words and units, the device chips, the traffic chart's path; in part a port of the desktop's `unifi.js`), `about.ts` (the `/health` lines), `music.ts` (the digest's cards, the Listen link, the want notes), `sonos.ts` (speakers into groups, the Favorites search, the volume step under the limit; in part a port of the desktop's `sonos-panel.js`), `rooms.ts` (reading a room, the floor line, member picks and their checks, the computer's refusals in the phone's words, adding a mention, who will answer a post, reply lines, a form's answer, the routed files' lines, the Chat tab's rows), `roomTurn.ts` (a room turn's events folded as a chat reply's), `routines.ts` (the schedule in words, the card lines, the editor's checks and body, a bot's skills; in part a port of the desktop's `routine-schedule.js`); speech's: `speech.ts` (a reply as words to say, a code block as "a code block" and a table as "a table", approval lines, the queue, when the briefing is due), `speaker.ts` (the `Speaker`: what is said, in what order, and when), `speechPrefs.ts` (the switches and the date the briefing last played on its own, per computer, outside the cache's prefix), `voice.ts` (the four pinned files, their download from the computer and checks), `fileDownload.ts` (expo-file-system: downloads and file operations). |
| `src/components/` | `ui.tsx` (the building blocks: `T`, `Screen`, `Card`, `Button`, `BackHeader`...), `overlays.tsx`, `HoldToApprove.tsx`, `Markdown.tsx`, `CopyButton.tsx` (Copy on a code block and Copy reply in chat and rooms), `QuestionFormCard.tsx`, `LiveView.tsx` (the live steps, text, approval and paused cards, shared by a thread and a room), `Icon.tsx`, `names.ts`, `DayView.tsx` (the Day grid), `Sheet.tsx` (`ConfirmSheet`, the bottom confirm for delete, discard, back and "Did you sign up?"; `ChoiceSheet`, a bottom list of choices, with optional icons), `AttachmentView.tsx` (a reply's attachment in chat and rooms: a picture that opens in the viewer, a file with its actions, a closed card for a page or a design), `ChipRow.tsx` (the chips), `SentFiles.tsx` (the owner's files in their bubble), `FileActions.tsx` (Open, Share and Save to phone, and their lines), `ForYou.tsx` and `AllEvents.tsx` (the two discovery tabs), `MusicWeek.tsx` and `SonosPanel.tsx` (Music's tabs); `Underline` in `ui.tsx` is the tab strip Events and Music share. |
| `scripts/build-icons.mjs` | Writes `src/lib/icon-paths.ts` from `@fluentui/svg-icons` (a dev dependency; the output is committed). |
| `assets/images/` | Icons, splash, the ensō. The app icon is the ZenBot logo (`src/assets/zenbot-logo.png` in the parent repo) on white: `icon.png` at 84% of the square, `android-icon-foreground.png` at 48% so a round launcher mask keeps the whole logo; no monochrome (themed) icon yet. |
| `android/` | Generated by `expo run:android` (continuous native generation) and git-ignored. Never edit it: configure native behaviour in `app.json` and config plugins. |

Imports use the `@/` alias for `src/`.

## Talking to the harness

- Every request goes through `makeClient` in `src/lib/http.ts`, to `https://<machine>.<tailnet>.ts.net[:<port>]` with
  `Authorization: Bearer <credential>`. It sorts every failure into `Unreachable`, `SignedOut` or `HttpError` (with
  the harness's sentence in `detail`). Don't call `fetch` on the harness anywhere else.
- **Signed out is only** a 401 whose body is exactly `{"detail":"Sign in required."}` (`isSignInRequired`). Other
  401s (a refused pairing code, AgentMail's or Telnyx's own key errors) are ordinary errors. Decide it in `http.ts`
  and nowhere else.
- Every POST and PUT sends a JSON body, `{}` when it needs nothing: the harness refuses a POST without one.
- Show the harness's refusal sentences as they come (`HttpError.detail`). The app's own sentences that must equal the
  harness's are constants in `pairing.ts` (`BAD_CODE`, `BAD_NAME`, ...); keep them equal to `src/harness/phone_routes.py`
  and `phones.py`.
- A host is a tailnet name only (`cleanHost`: `*.ts.net`, `a-z 0-9 -` labels), with the port when the computer serves
  ZenBot on one other than 443 (`name:8443`, the desktop's default; `:443` is dropped); the app never talks to anything
  else. The pairing link's `host` carries that port, and the stored host and every request base keep it.
- Routes the app uses: `/phones/pair`, `/health`, `/warmup`, `/approvals`, `/approvals/{id}/decide {approved}`,
  `/orchestrate {text, new_topic, uploads?}`, `/bots`, `/bots/{id}/tasks {task, conversation_id?, answers_to?, uploads?}`,
  `/uploads {name, data}` (POST, the bytes as base64), `/uploads/{id}` (GET, DELETE),
  `/bots/{id}/conversations` (GET, POST), `/bots/{id}/conversations/{c}/current`, `/conversations?limit=10`,
  `/conversations/{id}`, `/sessions`, `/sessions/{id}`, `/sessions/{id}/stop`,
  `/sessions/{id}/resume`, `/sessions/{id}/retry`, `/sessions/{id}/wrap-up`, `/sessions/{id}/events`, `/morning/agenda`, `/morning/forecast`, `/calendar/events?start=&end=` (GET), `/calendar/events` (POST) and `/calendar/events/{id}` (PUT, DELETE), `/calendar/calendars`, `/calendar/status`, `/calendar/sync`, `/conversations/{c}/attachments/{a}` (`?w=960` in the thread, `?w=2560` in the viewer, no `w` for the original), `/discover/status`, `/discover/digests?limit=5`, `/discover/run`, `/discover/cards/{id}/add {start, end}`, `/discover/cards/{id}/dismiss`, `/discover/images/{card}`, `/discover/events`, `/discover/events/{id}`, `/discover/events/{id}/image`, `/discover/events/{id}/add {start, end}`, `/discover/refresh`, `/phones` (GET), `/phones/{id}` (DELETE), `/phones/revoke-all`, `/tailscale/status`, `/memory?namespace=shared` (GET), `/memory` (POST `{text, namespace, tier, source, entities}`), `/memory/{id}` (DELETE), `/routines` (GET, POST), `/routines/{id}` (PUT, DELETE), `/routines/{id}/run`, `/routines/store`, `/skills`, `/music/status`, `/music/digests?limit=20`, `/music/digests/{id}/read`, `/music/cards/{id}/reaction` (PUT), `/music/cards/{id}/want` (POST, DELETE), `/music/covers/{id}`, `/sonos/rooms`, `/sonos/favorites`, `/sonos/play`, `/sonos/control`, `/sonos/volume`, `/sonos/status`, `/sonos/settings` (PUT), `/sonos/discover`, `/speakers/status`, `/speakers/settings` (PUT), `/speakers/default` (PUT), `/speakers/look`, `/briefings` (GET), `/briefings/morning` (PUT, DELETE), `/briefings/morning/play`, `/telnyx/status`, `/telnyx/test`, `/morning/settings` (GET), `/dream/status`, `/dream/settings` (PUT), `/dream/run`, `/dream/facts`, `/skills`, `/skilltuner/status`, `/skilltuner/settings` (PUT), `/skilltuner/suggestions`, `/skilltuner/suggestions/{id}/approve`, `/skilltuner/suggestions/{id}/reject`, `/prompttuner/status`, `/prompttuner/settings {enabled}` (PUT), `/prompttuner/run`, `/prompttuner/suggestions`, `/prompttuner/suggestions/{id}/approve {addition}`, `/prompttuner/suggestions/{id}/reject`, `/obsidian/status`, `/obsidian/settings {enabled?, vault?}` (PUT), `/obsidian/refresh`, `/unifi/status`, `/unifi/refresh` (a 60 s timeout: the computer asks the console for several things first), `/unifi/events?unread=&kind=&limit=`, `/unifi/events/{id}/read`, `/unifi/events/read-all`, `/unifi/cameras/{id}/snapshot?high_quality=&t=` (`t` only makes each picture's address its own), `/fits/{id}/confirm`, `/fits/{id}/deny`, `/bots/{id}` (PATCH, only `skills`), `/calendar/calendars/{id}` (PUT, only `selected`), `/ledger?n=&kind=`, `/rooms` (GET, POST `{name, members}`), `/rooms/{id}` (DELETE), `/rooms/{id}/turn`, `/rooms/{id}/posts {text, reply_to, author}`, `/rooms/{id}/members` (PUT), `/rooms/{id}/archived` (PUT), `/rooms/{id}/conversations` (POST), `/rooms/{id}/conversations/{c}/current`, `/rooms/{id}/attachments/{a}` (the same three forms), `/speech/narrate {text}`, `/speech/phone/status`, `/speech/phone/download`, `/speech/phone/files/{name}` (a download, through `Client.download`), `/briefings/morning/text`.
- `/orchestrate` answers an outcome: `task` (the phone itself posts the task to ZenBot's `/bots/{id}/tasks` and follows
  the session that answers; the outcome carries no session), `room` (open that room; with no `room_id`, say it went to a
  room) or `studio` (the phone itself posts the task to `bot_id` with `conversation_id`, then says to follow it on
  the computer).
- A request that carries files has a longer limit than the 15 s default: 120 s for `POST /uploads`, 60 s for a task or
  `/orchestrate` with `uploads`, since the computer reads the files before it answers, and 60 s for `POST /memory`
  (`REMEMBER_TIMEOUT_MS`). A file is fetched with `Client.download`.
- A session's event stream is read with `expo/fetch` (EventSource cannot send the header). The harness replays every
  event from the start on each connection, so `followSession` dedupes by id; the stream ends after `end`. `token`
  frames carry the words as they are written, are never replayed and have no id, so `followSession` reports `reopen` on
  a later connection and the half-written step is dropped. A stream answered with a 5xx, or with an error that is not
  the harness's JSON from Tailscale serve or the host check (400, 502, 503, 504), is tried again like a dropped
  connection; a JSON 4xx is a refusal and ends it.
- **Known limit:** every `GET /sessions` makes the computer build and redact the full record of every session it holds,
  messages included, before it drops the messages from the answer. An open thread asks for it every 10 s. The cure is on
  the computer (answer the brief without building the messages); until then, if it weighs on the computer, the constant
  to raise is `SYNC_MS` in `src/app/thread.tsx`.
- An approval's `title` is `<tool>: <first argument>`, cut at 120 characters by the harness (`loop.py` `_summary`).
  `describe` shows `arguments` in full when a harness sends them, and otherwise sets `cut` so the detail screen warns
  that the command may be incomplete.

## Rules

- **The credential** lives only in `expo-secure-store` (`src/lib/auth.ts`). It never goes in AsyncStorage, the cache, a
  log, an error message, a URL or the screen; only in the `Authorization` header. `cache.ts` never holds it.
- **Bot replies are untrusted.** `markdown.ts` uses only marked's tokenizer, never its HTML: raw HTML shows as text, an
  image shows as its address and is never fetched, and a link shows its full real address and opens only when it is
  `http` or `https` (`openable`). A table's cell follows the same rules as the rest of a reply. A chat's or a room's
  pictures load only from the harness's attachment routes and `/uploads/{id}`, with the bearer (a chip's thumbnail is
  the phone's own file). Don't add a WebView or an HTML renderer for replies.
- **The picture viewer fetches only attachment, upload and camera-picture paths** (`isAttachmentPath`, `isCameraPath`),
  and Share and Save never a camera's: each fetch takes a new picture, so they would hand over another one. Any app can open it with a link
  of its own, and another path could send the bearer to another host. Keep the check on everything it fetches.
- **Files.** A file from a bot is written only to the app's cache and to a folder the owner picks, under a name made
  safe by `cacheName` (in the cache, inside a folder per source: `cachePlace`), and Save never replaces a file there. Open and Share pass the type worked out from the suffix
  (`mimeFor`). Keep the limits and sentences in `chatFiles.ts` equal to the desktop's and the harness's.
- **A send's files.** The chips and the draft clear only when `send` calls `onTaken`: `send` also resolves when nothing
  was sent. A file removed while the send waits does not go, and an id a send has taken is not deleted while it is on
  its way.
- **Native modules.** `expo-image-picker`, `expo-document-picker`, `expo-image-manipulator` and `expo-sharing` are
  native: an app built before they were added needs a new build (`npm run android`). The picker's plugin in `app.json`
  turns the microphone permission off; no storage permission is asked for.
- **Words streamed before a pause, a retry or a dropped connection are never kept as part of the reply: they are dropped when the task pauses or the stream opens again.**
- **Conversations follow the computer.** The thread shows a bot's current conversation; the owner's pick is made
  current there before it is shown; a task for the thread's own bot carries the id of the conversation shown, when one
  is; a title is plain text. Refresh the sheet with `loadList`, never `open`, which can move the thread.
- **Question forms** are parsed by `parseQuestionForm`, which returns only known keys and never throws. It is ported
  from the desktop's `src/gui/question-form.js`; keep the answer message the same as the desktop's.
- **Approvals:** never shorten the command or path the harness sent (it wraps); Reject is one tap; Approve is the
  900 ms hold (`HoldToApprove`), with an accessibility action that approves directly. Show a decision as what the
  harness says it is: a 409 means it was decided elsewhere, and the list read again shows that.
- **React Compiler is on**, with Expo's strict `react-hooks` lint rules:
  - keep `Animated.Value`s in `useState(() => new Animated.Value(0))`, not in a ref read during render;
  - don't `setState` inside an effect to reset state when something changes: remount the component with a `key`
    (as `_layout.tsx` does for `ChatProvider`);
  - an `eslint-disable` needs a comment saying why it is safe (there is one, in `state/app.tsx`).
- **Calendar times** are the desktop's: a timed event is UTC instants (`YYYY-MM-DDTHH:MM:SSZ`) plus `tz`, an IANA
  name; an all-day event is dates with the end exclusive. The phone turns a wall-clock time into an instant itself,
  with `Intl` (`dates.ts`, a port of the desktop's `dates.js`: keep the two in step). An edit keeps the event's own
  `tz`. Hermes honours `Intl` `timeZone` (checked on the emulator).
- **Calendar text is plain.** Titles, locations and descriptions are written by anyone who invites the owner: show
  them as text, never as links or Markdown.
- **The outbox** lives under `openzenbot.outbox`, not under the cache's prefix (sign-out clears the cache, and the
  signed-out screen still counts unsent events), and is tied to the pairing's host: another host sees none of it.
  A held event is marked `checking` before its POST is sent, and `flush` looks for it on the computer before any
  resend, so it is never sent twice; if the answer was lost, the next flush finds it. A `checking` item can't be
  edited. A failed outbox write is shown, never hidden.
- **Listings are plain text too.** A listing's name, venue, summary and the scout's `why` are written by whoever posted
  the event (or by the scout about it): text only. Its page opens only through `listingLink` (an Eventbrite listing
  only to `https://www.eventbrite.com/`, a FindLocal one to an `https` page, any other source not at all), and the
  FindLocal credit is a fixed link, never built from data. Keep `discover.ts` in step with the desktop's
  `discover.js` (`addTimes`, `cardLink`, `whenLabel`).
- **Discovery adds** go only through the two add routes with `addTimes`'s instants, and only while the computer
  answers; never hold one on the phone.
- **Signing out happens on the computer first.** Sign out of this phone is `DELETE /phones/{own id}` and Sign out
  all phones `POST /phones/revoke-all`; the phone forgets its credential only once the computer took it (its 401
  `Sign in required.` counts, and so does a 500, which means the revoke held but the list could not be saved). While
  the computer can't be reached, nothing is forgotten, so no credential stays live there that the phone no longer
  holds. Reach ZenBot from your phone is never switched from the phone.
- **Settings follow the computer's rules.** The briefing's checks and sentences are the computer's own
  (`src/briefing/settings.py` `check`, `routes.py` `NOT_READY`): keep `briefings.ts` equal to them. A day has one time,
  so ticking a day on one line takes it off the others. The briefing's volume is held to the Sonos limit while it is on,
  and the switch saves `min(volume, limit)`. Where texts and the digest email go is written only by the desktop app:
  the phone never sends a phone number, a recipient or a time for them. The dreaming model is chosen on the computer.
- **Giving an approved skill to bots** follows the desktop's `skilltuner.js` (`attachPlan`, `nextSteps`): the bots'
  skills are read fresh from `GET /bots` before Done, the fit is confirmed once (the first ticked bot it proposed),
  every other ticked bot gets a `PATCH` with its whole skills list, the fit is denied when no proposed bot was ticked,
  and a retry skips what worked. Only offered bots are listed (not the Narrator, SkillTuner, PromptTuner, a closed or a studio bot).
  A suggestion's name, use, need and source are untrusted text, and so is a ledger entry's data: plain text only.
- **Music's words are content.** A card's reason, titles and tracks, and Sonos's names, titles and artists, are plain
  text. Listen opens only an https address on `music.youtube.com`, else a YouTube Music search; a cover is fetched only
  from the computer's own `/music/covers/{id}`. The computer keeps the Sonos volume limit; the phone's + stops at it and
  a louder speaker can only be turned down. A refusal from the speakers is the computer's sentence, shown as it comes.
- **Routines follow the computer.** The interval is in hours (1 to 168), as the computer stores it, not the design's
  minutes. The phone never works out a next run itself; it shows the computer's `next_run`. A save sends the whole
  routine (`PUT` replaces it) and keeps `managed_by`; the computer checks it again (the skill must be attached to the
  bot) and its sentence is shown as it comes. The narrator, SkillTuner and PromptTuner are not offered as a routine's bot.
- **Rooms follow the computer.** A post's text is shown as a chat reply is (`Markdown`, the same untrusted-text
  rules); names come from the bots list. Only bots a room can hold are offered (not a closed bot, the Narrator,
  SkillTuner or PromptTuner), and the computer checks again: its refusal is shown in the phone's words where `refusalText` has them,
  else as it comes. A post is always `author: 'user'`. Delete and switching conversation wait while a bot works.
- **Who answers a post is the computer's rule.** `answerers` in `rooms.ts` copies it: the members mentioned, else the
  bot replied to, else the lead when the post is no reply; then none that is not a member, is unknown or is closed. Keep
  it in step with `RoomService.post` (`src/rooms/room.py` in the parent repo).
- **A room's forms** are answered by a post that replies to the form's post, and count as answered only by a post of the
  owner's that does so and starts `Form answers (<id>):`; an ordinary reply leaves the form open.
- **Routed files show once.** On the lead's `Files from our chat:` post, `postText` leaves out the `Attached:` lines
  whose file is an attachment of the post; other lines stay as text. The attachments, and a Stop that does not start the
  lead, need the computer at or after its `feat/room-routed-files` change: an older one leaves routed files as text and
  gives the lead a turn after a stop.
- **UniFi is read-only, and the computer's.** The phone never talks to the console and never links to its address; the key
  stays on the computer. Names of devices, cameras and networks are plain text. A number the console did not report is
  not zero, and an unknown update is not "up to date". NetworkEngineer is a closed bot that the phone still chats with
  (`chattable`), as the desktop does; it is listed in Chat only while UniFi is on. Other closed bots stay out.
- **A prompt refinement changes nothing until it is approved.** Its words come from a model that read the owner's chats:
  plain text. Approve sends the words as they stand in the box, and an empty `addition` only for a suggestion that adds a
  server. The computer checks again, and its sentence shows under that suggestion.
- **Facts are plain text**, and Forget needs the computer: nothing is forgotten on the phone alone.
- **Speech.** Never read an approval's title, command, path or arguments aloud: only `approvalLine(<bot>, describe(a).what)`.
  Nothing speaks while the app is in the background, and going there stops speech and unloads Phonon. Never load
  `libptts_ffi.so` unless `Cpu.current()` says yes (every core's Features list `asimddp` and `fphp`): elsewhere it dies
  with SIGILL, which nothing catches. The voice's files come only from the computer (`/speech/phone/files/...`), and a
  file is used only after its size and SHA-256 match `VOICE_FILES`. A slow answer (a narration, the briefing's words)
  starts only if nothing newer was asked for since (`isCurrent`). The briefing plays on its own only by `briefingDue`,
  on the computer's clock, and its date is recorded before it plays.
- **Edit and Delete** need the computer reachable and the event `editable` (the harness says so); never offer them
  from the cache alone.
- Colours, spacing and motion come from `useTheme()` and `theme.ts` (the handoff's tokens, light and dark). Text is
  plain language in the design's words; keep new copy in that voice.
- Icons are Fluent System Icons through `<Icon name=...>`; to add one, add it to `NAMES` and run `npm run icons`.
- Put logic that needs no phone in `src/lib/` with a test beside it; keep screens thin.
- Expo changes every SDK release (this is SDK 58, React 19.3, React Native 0.88). Check the versioned docs
  (`https://docs.expo.dev/versions/v58.0.0/`, or https://docs.expo.dev/llms.txt) rather than memory before using an
  Expo or React Native API. Prefer Expo modules over third-party ones.

## Not verified yet

The owner has paired a real phone and uses Home, Chat and Approvals. The Events tab has run only on the emulator,
which has no tailnet: its unreachable states, the editor and its date and time pickers, the back and discard sheet,
and held events added, edited and discarded. Beyond that it has run only in unit tests: no real save, delete, sync or
send of a held event has happened against a real harness.

Speech on the phone ran on the owner's Galaxy S22 with the release (R8) build against the real harness (2026-12-02):
Settings › Voice downloaded the voice from the computer (which fetched it from Hugging Face first) to Ready: Easton;
Play a sample played and turned back from Stop; with Read replies aloud on, a reply to a message sent from the phone was
narrated by the computer and spoken; an approval was spoken as "ZenBot wants to run a command that reaches ZenBot's
private folders." with no command; Home's card played the briefing (the computer built it once and handed the same text
to a second Play), Stop ended it within a second, and going to the home screen stopped it. Each was confirmed by Android's
audio state (an AudioTrack started, 24 kHz mono, assistant speech, ducking focus), not by ear. Not seen: the automatic
briefing on opening the app at its time, silent or Do Not Disturb, a phone without dotprod and fp16, Remove, a download
cut off part-way, and a briefing Sonos is still playing.

For you and All events ran on the emulator against a stand-in for the harness's `/discover` routes (2026-12-01): the
tabs, cards with pictures, Add to calendar (the times sent were the listing's own: 7:30 PM in New York as 00:30 UTC),
the All events list with chips, the count and Refresh offered, an event's detail, and "Did you sign up?" after its
page was opened in Chrome and the app brought back, with one add sent. Not seen: Find events now with a real scout,
Refresh watching a real read, Not for me, the search box typed into, a FindLocal listing and its credit, the
not-set-up and can't-reach states, and anything against a real harness.

More, Knowledge and Settings › Phone ran on the emulator against a stand-in (2026-12-01): the More list, Knowledge
grouped with search and Forget (one `DELETE /memory/{id}`), the Phone panel with the reach card, three phones, Revoke
of another phone, and Sign out of this phone ending on the Signed out screen after the stand-in's 401. Not seen: Sign
out all phones, a 500 from a revoke, a damaged phones list, a bot's name on a fact (the stand-in listed no bots), the
can't-reach states, and anything against a real harness.

Routines ran on the emulator against a stand-in (2026-12-01): the list with a managed and a plain routine, the switch
(one `PUT` with the whole routine), Run now turning into Running…, a new routine (bot chips changing the skills, days,
the every-N-hours stepper shown, the schedule sentence, one `POST`), a managed routine's editor without bot and skill,
the discard sheet, and Delete after its confirmation. Not seen: the time picker, a refused save's sentence, a read-only
routines file, a schedule error on a card, the can't-reach states, and anything against a real harness.

Music ran on the emulator against a stand-in (2026-12-01): More › Music, This week with a cover and one without, Want
it, Pass, a wantlist add Discogs refused ("asking for a pause"), Undo shown, the digest marked read; Sonos with three
speakers in two groups, a Favorite picked, a play the speakers refused, a play on one speaker, pause, and a volume
step that stopped at the limit with the next + sending nothing. Not seen: Listen opening YouTube Music, Undo of a
wantlist add, Sonos switched off, no speakers or no Favorites, the can't-reach states, and anything against a real
harness or real speakers.

Settings › Notifications, Speakers and Memory ran on the emulator against a stand-in (2026-12-01): the panel list,
the briefing's card, Play now, a test text the computer refused, the editor (a day moved from one line to the other,
one speaker picked, the volume raised, one `PUT` with the whole briefing); Sonos's limit lowered and saved, a new
default Wi-Fi speaker, Chromecast switched on; minutes idle raised, Dream now refused while busy, and a fact forgotten
after its confirmation. Not seen: the time picker, a new briefing from nothing, Delete, a briefing not ready, Sonos
switched off, a look under way, dreaming with no model, the can't-reach states, and anything against a real harness.

Settings › Skills, Calendar, Ledger and About ran on the emulator against a stand-in (2026-12-01): the panel list;
Approve, then the fit's bot ticked and one more picked, Done sending one confirm and one `PATCH` with the bot's whole
list; Reject after its confirmation; the calendar that receives events refusing a tap, another calendar brought in,
Sync now; the ledger all and filtered to tasks; About with the computer's lines. Not seen: SkillTuner switched on or
off, a Done that failed part-way and its retry, a calendar not connected or needing sign-in, a failed sync, and
anything against a real harness.

Rooms ran on the emulator against a stand-in (2026-12-01): the list with an active and an archived room, a room with
a Markdown reply and a picture, a post with a mention chip, "Copywriter is working…" and the reply arriving, switching
conversation, Members saved with one bot fewer, a room with one bot refused before sending, Archive, Delete after its
confirmation, New room opening the room, and a message to ZenBot opening the room `/orchestrate` named. Not seen: the
approval card in a room, a delete refused while busy, a post refused as a secret, the can't-reach states, and anything
against a real harness.

The rest of rooms (2026-12-25: the Chat tab's section, the live turn, Stop, replies, forms, the no-answer line and
routed files) has run only in unit tests (the pure modules in `src/lib`). On a real computer with a model, still to be
seen:

1. A room turn streams its text and steps.
2. Stop ends it, and ZenBot does not start.
3. A reply reaches that bot.
4. A form's answers reach its bot.
5. A routed picture and a routed document show, with Open, Share and Save.
6. The no-answer line matches what happens.
7. The approval card clears after a decision.

Routed-file attachments (5) and the quiet Stop (2) need the computer at or after the `feat/room-routed-files` change.

Remember this (2026-12-26): the rules in `src/lib` have run in unit tests; it has not been seen on a phone or an
emulator, or against a real harness. Still to be seen: a real Remember this, the fact showing in Knowledge as
"Remembered", and a secret refused.

Copy (2026-12-26): the rules in `src/lib` have run in unit tests; none of it has been seen on a phone or an emulator.
Still to be seen: Copy on a code block and Copy reply on a real phone, a long code line scrolled sideways inside the
thread, selecting text by long press inside a sideways-scrolling code block, and dragging sideways on one without the
thread scrolling.

Tables (2026-12-26): the rules in `src/lib` have run in unit tests; none of it has been seen on a phone or an emulator.
Still to be seen: a narrow table filling the message, a wide one scrolling sideways, one inside a streaming reply,
selecting text by long press inside a table cell, and dragging sideways on a table without the thread scrolling.

Live chat (2026-12-25): live replies, following several tasks and tasks started on the computer, the paused card and
the outcome notes have run only in unit tests (the pure modules in `src/lib`); they have not been seen on a phone or
against a real harness. Still to be seen:

1. A reply's words appear as they are written, and the finished reply reads the same as on the desktop.
2. Message a second bot while the first replies: both finish, and the strip says "2 bots are working".
3. Start a task on the desktop: within 10 s its chat on the phone shows it live, and Stop stops it.
4. A task waiting on approval: the strip says so and opens that thread at its conversation.
5. Cut the model off mid-reply (stop the local model server, or pull the computer's network): the paused card with
   Try again and Stop; Try again while it is still down shows the "Still can't reach the model" line.
6. A halted task (a bot going in circles), if one can be provoked: Keep trying and Give me your best answer.
7. A cut-short reply shows "Why this stopped".
8. Turn the phone's Wi-Fi off and on mid-reply: no half-written text is left; the reply completes or reads again.
9. Send the app to the background mid-reply and come back: the reply is followed again.
10. A routine's run and a room's turn do not show in any one-to-one thread.
11. Read replies aloud still speaks only for a message sent from the phone.
12. Scroll up during a streamed reply: the thread stays where it was put. Scroll back down: it follows the end again.
13. Two tasks running in one conversation: both show live, and a pause or approval on the older one can be answered.

Conversations (2026-12-25): the rules in `src/lib` have run in unit tests; none of it has been seen on a phone or
against a real harness. Still to be seen:

1. New conversation from a thread, a message sent in it, and the desktop showing the same conversation.
2. Going back to an older conversation and sending in it; the desktop following.
3. New is off on a conversation with nothing in it.
4. A reply running in one conversation while another is shown: the dot, the sheet's row, and the strip opening the
   right one.
5. A task started on the desktop in a new conversation: the open thread moves to it.
6. The desktop moved to another conversation, then a message sent from the phone: it lands in the one on screen and
   the desktop comes back to it.
7. A Recent row opens the right bot at the right conversation.
8. A switch while the computer cannot be reached, before the phone has noticed: the old conversation stays, with the
   line saying it could not be opened.
9. A paused task shows its reason with no buttons for a moment, then the right pair.
10. A refused button's line stays under its exchange after a newer task of the same bot ends.
11. "Lost touch" shows only in the chat of the bot it is about.
12. Read replies aloud stays silent for a reply in a conversation that is not on screen.
13. The desktop moved to another conversation, then the sheet opened and cancelled: the thread does not move.
14. Switching conversation while a reply is being read aloud stops it, and nothing of it is read afterwards.
15. New pressed twice quickly makes one conversation.
16. A chat opened from Recent, the strip or Home at a conversation that cannot be opened: the line saying so is there.
17. A reply that finishes while the phone is out of touch: on return it shows, and the "Lost touch" line goes.

Attachments (2026-12-25): the rules in `src/lib` have run in unit tests; none of it has been run on a phone or an
emulator, or against a real harness. It needs a new build first. Still to be seen:

1. A camera photo, sent; and the line shown when the camera is refused.
2. Several photos picked at once.
3. A HEIC photo, converted and accepted.
4. A PDF picked from Files.
5. An 11th file is refused.
6. A 5th picture holds Send.
7. A refused kind shows its sentence.
8. A chip removed while it uploads.
9. Send stays off while a file uploads.
10. A message to ZenBot with files and no text.
11. A message ZenBot hands to a room, with a file.
12. The note for a bot whose model cannot see pictures.
13. The viewer's pinch, drag and double tap.
14. Open for a PDF.
15. Share for a PDF.
16. Save to phone for a PDF, then again into the same folder: the second is named `(2)`.

Known limits of attachments:

- An upload cannot be cancelled once it is on its way; removing its chip deletes the upload when it lands.
- If the computer takes a message but its answer is lost, the phone shows a failed send while the task runs, as it
  does for text.
- A picture is converted on the phone, so the computer never sees the camera's original file.
- When ZenBot hands a message to the design studio, the note left in ZenBot's thread does not list the files; they show
  in the design bot's conversation.
- Android can close the app while the camera app is open, on a phone short of memory. The photo is then lost.
- A save that fails part-way can leave a cut-off file in the chosen folder.
- A downloaded copy stays in the app's cache until Android clears it; signing out does not remove it.

UniFi, Prompt refinements and Obsidian ran on the emulator against a stand-in (2027-01-01), light and dark: UniFi in
More and NetworkEngineer in Chat, both gone with UniFi off; the Network tab going from Connecting to Live, a gap in the
traffic, a console that did not answer; the cameras with one that gives no picture, a picture that could not be
refreshed, the viewer without Share or Save; a ring's banner over UniFi, Home and More, View, Dismiss (one `POST`), a
ring read elsewhere taking the banner away, nothing read in the background and the banner on coming back; an alert
dismissed; the can't-reach states. A refinement's preview, Add server only (an empty `addition`), a refused Check now;
another Obsidian vault picked. Not seen: anything against a real harness, console or doorbell; the buzz; the pictures
taken again after 30 s; Mark all read;
both banners at once; a message to NetworkEngineer answered; an addition edited and Approve & apply; Reject; the
switches of PromptTuner and Obsidian; a suggestion whose bot is gone; Obsidian not installed; a computer too old for
any of it.

The harness's Tailscale side has not been seen to fail on a real phone. The signed-out screen has run only in its
unit tests. `react-native-reanimated`, `react-native-worklets` and
`react-native-gesture-handler` come from the Expo template; the app's own code uses them only in the picture viewer.

## Git

Work on this repo's `main` or a branch here, then update the submodule pointer in `open-zenbot`. `open-zenbot`'s
`main` accepts changes only through a pull request, so a pointer bump goes on a branch there with a PR.

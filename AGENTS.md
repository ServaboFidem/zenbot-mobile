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
  directly. A reply is followed live from the session's event stream.

Not built yet: rooms and the design studio (the phone says to open them on the computer), the design's Calendar and
More tabs (three tabs of five), attaching files, push notifications, iOS.

## Commands

```bash
npm install
npm run typecheck        # tsc --noEmit
npm run lint             # expo lint
npm test                 # jest (the pure modules in src/lib)
npm run android          # expo run:android: builds the debug app and installs it on the running emulator or phone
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
| `src/app/` | Expo Router routes, one file a screen. `_layout.tsx` is the root: `SafeAreaProvider` > `AppProvider` > `ChatProvider` (remounted with a key per pairing), a `Stack` with one `Stack.Protected` group per status (`unpaired`: welcome, scan, pair; `paired`; `signedOut`; `ready`: `(tabs)`, `approval/[id]`, `thread`), and the `ENTRY` map that sends each status to its first screen. Over the ready screens: the approval banner, the toast and the starting and can't-reach screens. |
| `src/app/(tabs)/` | Home (`index.tsx`), Chat, Approvals, with a custom tab bar (`_layout.tsx`: the approvals badge and the working strip). |
| `src/state/app.tsx` | `AppProvider`, `useApp`, `usePending`: the pairing, `status`, `connection`, the warm-up, the approvals poll, `decide`, the toast, and `load(c => ...)`, the way screens call the harness. |
| `src/state/chat.tsx` | `ChatProvider`, `useChat`: bots, each bot's current conversation, the one reply being made (`running`, followed with `expo/fetch`), `send`, `stop`. It lives above the screens so a reply keeps being followed when the thread is left. |
| `src/lib/` | Pure modules, each with a test where it has logic: `http.ts` (the one client), `sse.ts` (the event stream), `pairing.ts`, `approvals.ts`, `chat.ts` (folding events into a live reply), `markdown.ts`, `question-form.ts`, `auth.ts` (secure storage), `cache.ts` (AsyncStorage), `theme.ts` (design tokens), `time.ts`, `icon-paths.ts` (generated). |
| `src/components/` | `ui.tsx` (the building blocks: `T`, `Screen`, `Card`, `Button`, `BackHeader`...), `overlays.tsx`, `HoldToApprove.tsx`, `Markdown.tsx`, `QuestionFormCard.tsx`, `Icon.tsx`, `names.ts`. |
| `scripts/build-icons.mjs` | Writes `src/lib/icon-paths.ts` from `@fluentui/svg-icons` (a dev dependency; the output is committed). |
| `assets/images/` | Icons, splash, the ensō. The launcher icon is still Expo's placeholder. |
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
  `/orchestrate {text, new_topic}`, `/bots`, `/bots/{id}/tasks {task, conversation_id?, answers_to?}`,
  `/bots/{id}/conversations`, `/conversations/{id}`, `/sessions`, `/sessions/{id}`, `/sessions/{id}/stop`,
  `/sessions/{id}/events`, `/morning/agenda`, `/morning/forecast`, `/conversations/{c}/attachments/{a}?w=960`.
- `/orchestrate` answers an outcome: `task` (follow its session), `room` (say it went to a room; rooms aren't on the
  phone yet) or `studio` (the phone itself posts the task to `bot_id` with `conversation_id`, then says to follow it on
  the computer).
- A session's event stream is read with `expo/fetch` (EventSource cannot send the header). The harness replays every
  event from the start on each connection, so `followSession` dedupes by id; the stream ends after `end`. `turn`
  events carry whole steps, so a reply appears a step at a time, not word by word.
- An approval's `title` is `<tool>: <first argument>`, cut at 120 characters by the harness (`loop.py` `_summary`).
  `describe` shows `arguments` in full when a harness sends them, and otherwise sets `cut` so the detail screen warns
  that the command may be incomplete.

## Rules

- **The credential** lives only in `expo-secure-store` (`src/lib/auth.ts`). It never goes in AsyncStorage, the cache, a
  log, an error message, a URL or the screen; only in the `Authorization` header. `cache.ts` never holds it.
- **Bot replies are untrusted.** `markdown.ts` uses only marked's tokenizer, never its HTML: raw HTML shows as text, an
  image shows as its address and is never fetched, and a link shows its full real address and opens only when it is
  `http` or `https` (`openable`). Pictures load only from the harness's attachment route with the bearer. Don't add a
  WebView or an HTML renderer for replies.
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
- Colours, spacing and motion come from `useTheme()` and `theme.ts` (the handoff's tokens, light and dark). Text is
  plain language in the design's words; keep new copy in that voice.
- Icons are Fluent System Icons through `<Icon name=...>`; to add one, add it to `NAMES` and run `npm run icons`.
- Put logic that needs no phone in `src/lib/` with a test beside it; keep screens thin.
- Expo changes every SDK release (this is SDK 58, React 19.3, React Native 0.88). Check the versioned docs
  (`https://docs.expo.dev/versions/v58.0.0/`, or https://docs.expo.dev/llms.txt) rather than memory before using an
  Expo or React Native API. Prefer Expo modules over third-party ones.

## Not verified yet

The app has run on the emulator only as far as the first-run screens: Welcome, the camera refusal, typing the code,
and a pairing attempt that cannot reach the computer. No phone has paired with a real harness, and the harness's
Tailscale side has never run against a real Tailscale either, so Home, Approvals, Chat, the starting and signed-out
screens and the live reply have run only in their unit tests. `react-native-reanimated`, `react-native-worklets` and
`react-native-gesture-handler` come from the Expo template and are not used by the app's own code; whether Expo
Router needs them is unchecked.

## Git

Work on this repo's `main` or a branch here, then update the submodule pointer in `open-zenbot`. `open-zenbot`'s
`main` accepts changes only through a pull request, so a pointer bump goes on a branch there with a PR.

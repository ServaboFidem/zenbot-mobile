# Attachments: send, view, open and share (parity phase 3)

Date: 2026-12-25. Status: approved by the owner, 2026-12-25.

## Why

On the desktop the owner adds pictures and documents to a message, and opens whatever a bot attaches to its reply. On
the phone they can do neither: the composer takes text only, a bot's picture shows as a small cropped card that cannot
be opened, and every other file says "Open it on your computer." The phone is where the owner's camera and photos
are, so this is the largest gap left in one-to-one chat.

This is the third of five phases (chat core, conversations, attachments, rooms, rendering).

## How it works today

**On the computer**

- `POST /uploads` takes JSON `{name, data}` where `data` is the file's bytes in base64. It answers
  `{id, name, kind, size}`; `kind` is `image` or `document`.
  - A picture is known by its first bytes: PNG, JPEG, WebP, or a GIF87a. The computer turns it upright, fits it inside
    2048 px a side and stores it as WebP. HEIC, an animated picture and anything else unknown is refused.
  - A document is known by its suffix: `.csv .docx .epub .json .markdown .md .pdf .pptx .text .txt .xlsx`.
  - Limits: 50,000,000 bytes for a picture as sent, 20,000,000 for a document.
  - Refusals: 413 `This file is too large.`; 422 `That file could not be read.`; 422
    `ZenBot can't work with this kind of file yet.`; 422 `This picture is too large.`
- `DELETE /uploads/{id}` removes one not yet sent (204; 409 `That file was already sent.`; 404 `No such file.`).
  An upload never sent is removed by the computer after a day.
- `GET /uploads/{id}` serves a sent or unsent upload: a picture as `image/webp`, a document as a download.
- `POST /bots/{id}/tasks` takes `uploads: [id]` (at most 10) and allows an empty `task` when there are uploads. More
  than 4 pictures: 422 `At most 4 pictures a message.` An upload that is gone: 422
  `That file is no longer there. Attach it again.`
- `POST /orchestrate` takes `uploads` too, and still needs non-empty `text`. A message it hands to a room takes the
  files with it. For any other outcome the caller sends the same ids with the task it starts next.
- A conversation's exchange lists the user's files as `files: [{id, name, kind}]` and the bot's as
  `attachments: [{id, title, name, …}]`.
- `GET /conversations/{c}/attachments/{a}` serves a bot's file under its own name. `?w=960` or `?w=2560` answers a
  picture fitted to that width. Rooms have the same route under `/rooms/{r}/attachments/{a}`.
- `GET /bots` answers each bot with `sees_images`: `true`, `false` or `null` (not known).

**On the desktop** (`src/gui/chat-files.js`): at most 10 files and 4 pictures a message; each file shows as a chip
under the composer (uploading, ready, or refused with its sentence); Send waits while a chip uploads; a note says when
the bot's model cannot see pictures.

**On the phone**

- The composer (`src/app/thread.tsx`) is a text field and a Send button. `send(botId, text, opts)` in
  `src/state/chat.tsx` posts `/orchestrate` (for ZenBot) and `/bots/{id}/tasks` with no `uploads`.
- A sent file shows in the user's bubble as a name with a paperclip, with no picture and no tap action.
- `src/components/AttachmentView.tsx` shows a bot's picture as a 240×160 cropped image and every other file as a
  card reading "Open it on your computer." Nothing can be tapped. Threads and rooms both use it.
- `Client.request` gives up after 15 seconds. `Client.download` writes a file and gives up only after 15 seconds
  with no bytes.
- The app has `expo-camera` (for the pairing code), `expo-file-system`, `react-native-gesture-handler` and
  `react-native-reanimated`. It has no picker for photos or files, no picture converter and no share sheet.

## Goals

1. Add pictures to a message from the camera and from the phone's photos.
2. Add documents to a message from the phone's files.
3. Keep the desktop's rules: 10 files, 4 pictures, the same kinds, the same sentences.
4. Say when the bot's model cannot see pictures.
5. Show the pictures the owner sent, in their bubble.
6. Open a picture full screen and zoom it: a bot's, or one the owner sent.
7. Open, share and save a file a bot attached, and a document the owner sent.
8. Make these work in rooms too, wherever a bot's attachment already shows.

## Not in this phase

- Sending files from a room's composer (phase 4, with the rest of rooms).
- Sharing into ZenBot from another app's share sheet.
- Video and sound.
- Pasting a picture, cropping or drawing on one.
- A percentage while a file uploads (the chip shows a spinner).
- Opening a bot's page (HTML, SVG) or design. These keep the lines they have today ("Open it on your computer." and
  "Edit it on your computer."): the computer serves pages closed on purpose, and the design studio is out of scope.
- Saving a picture straight into the phone's gallery (that needs another package and a permission).
- A new upload route on the computer. Nothing on the computer changes.

## What would make this a failure

- A message sent without a file the owner saw as ready, or with one they removed.
- A photo from the phone refused because of its format (HEIC).
- A large photo that fails over a slow link when a smaller one would have done the same job.
- A file from a bot written somewhere on the phone the owner did not choose.

## Approaches

How a picture gets from the phone to the computer decides most of this phase.

**A. Prepare the picture on the phone (chosen).** The phone fits each picture inside 2048 px a side and saves it as
JPEG (PNG stays PNG) before uploading. The computer does the same fitting anyway, so the bot sees the same size of
picture; a photo saved as JPEG at quality 0.9 loses a little that the computer's own conversion might have kept. A
12 MB photo becomes about 1 MB, HEIC becomes JPEG, and the upload is quick over Tailscale. Costs one more native
module (`expo-image-manipulator`).

**B. Send the photo as it is.** Simplest code, but HEIC photos are refused by the computer, and a large photo is held
in memory as base64 text (a 50 MB picture is 67 MB of text, copied again when the request is built).

**C. Add a route on the computer that takes raw bytes.** Removes the base64 cost for every kind of file. It changes
the computer, which this phase avoids, and it does not fix HEIC by itself. It is a candidate for phase 6.

A is chosen. Documents still go as base64 through the route that exists: 20 MB is the limit, and the phone uploads
one file at a time, so at most one is in memory.

## The design

### New packages

`expo-image-picker` (camera and photos), `expo-document-picker` (files), `expo-image-manipulator` (fit and convert),
`expo-sharing` (the share sheet). Install with `npx expo install` so the versions match Expo SDK 58. They are native
modules: the app needs a new build.

`app.json`: add the `expo-image-picker` plugin with `microphonePermission: false` (the app records no sound). Android
shows its own wording when it asks for the camera, so no permission text is set. No storage permission is asked
for: Android's photo picker and file picker need none.

### Adding files

An attach button (a plus) sits left of the text field. It opens a sheet with three choices:

| Choice | What it does |
| --- | --- |
| Take a photo | Opens the phone's camera app. Asks for the camera permission the first time. |
| Photos | Opens Android's photo picker. Pictures only, several at once. |
| Files | Opens Android's file picker, open to every kind of file, several at once. The rules below refuse what the computer does not take. |

If the camera permission is refused: "ZenBot needs the camera to take a photo. Allow it in Android settings." shows as
a line under the chips, kept by the thread screen itself (the chat state's error line can only be read and cleared
from a screen). It goes when the sheet is next opened.

Each file picked becomes a **chip** in a row above the text field. The row scrolls sideways.

```
┌───────────────────────────────────────────────┐
│ [🖼 thumb  ✕]  [📄 notes.pdf · 1.2 MB  ✕]  [◌ report.docx  ✕] │
│ Wait for the files to finish uploading.        │
│ (+)  ( Message ZenBot                     ) (➤) │
└───────────────────────────────────────────────┘
```

- A picture chip shows a small thumbnail from the file on the phone. A document chip shows its name and size.
- A chip is **uploading** (spinner), **ready**, or **refused** (its sentence in the danger colour, under the name).
- Every chip has a remove button. Removing a ready chip asks the computer to delete the upload; a failure is ignored
  (the computer removes it after a day). Removing an uploading chip drops it, and its upload is deleted when it
  lands.
- A refused chip stays until removed or until the next message is sent.

### The rules (the desktop's, word for word)

- At most 10 files a message. One past that is a refused chip: `At most 10 files a message.`
- At most 4 pictures. With more ready, Send waits and the line under the chips reads
  `At most 4 pictures a message.`
- While any chip uploads, Send waits: `Wait for the files to finish uploading.`
- A kind the computer does not take is refused on the phone, before any upload:
  `ZenBot can't work with this kind of file yet.`
- A document over 20,000,000 bytes is refused on the phone: `This file is too large.`
- When a picture is ready and the bot's `sees_images` is not `true`, a note under the chips reads
  `<Bot name>'s model can't see pictures. It can still work with the file.` It does not stop the send.

A file's kind is decided as on the desktop: by its type when the picker gives one (`image/png`, `image/jpeg`,
`image/webp` are pictures), else by its suffix. A type of `application/octet-stream` counts as no type.

Phone-only rules, all my calls:

- A HEIC or HEIF picture is a picture (the phone converts it).
- A GIF is refused with the "can't work with this kind of file" sentence. The computer refuses every animated GIF,
  and converting one would send a single still frame without saying so.
- A WebP picture is uploaded as it is, never converted, for the same reason (it may be animated or see-through). One
  over 50,000,000 bytes is refused: `This file is too large.`
- A picture whose name has no suffix gets one from its type, so the computer and the thread show a sensible name.

### Preparing and uploading

- A picture other than WebP: if either side is over 2048 px, fit it inside 2048; save as PNG when the source is PNG,
  else as JPEG at quality 0.9. The upload's name keeps the original name with the new suffix; a picture with no name
  is `photo.jpg`.
- A document: read as base64 from the picker's copy in the app's cache.
- Uploads go one at a time, in the order picked. Each is `POST /uploads` with a 120 second limit.
- The computer's answer makes the chip ready with its `id` and `kind`. A refusal shows the computer's sentence on the
  chip. No connection: `Can't reach ZenBot. The file was not added.` A file the phone cannot read or convert:
  `That file could not be read.`
- The prepared copy and the picker's copy are deleted from the cache once the upload settles. A picture chip keeps
  showing its thumbnail, so the thumbnail is taken from the picker's file before that copy is deleted, or the copy
  is kept until the chip goes; the builder picks.

### Sending

- Send is on when there is text or at least one ready chip, nothing is uploading, there are at most 4 ready
  pictures, and no send is under way.
- The ready ids are taken when Send is pressed. After any wait (making the conversation current, routing), ids whose
  chip the owner removed meanwhile are dropped; a chip added meanwhile is not part of this message. If that leaves
  a message with no text and no files, the send stops quietly.
- `send` is given the ids and a way to ask which of them are still on chips, and it tells the screen the moment the
  computer has taken the message. The screen clears the draft and the chips then, and only then: a hand-off to a
  room or the design studio counts as taken even if the read that follows it fails, and a send refused because
  another is under way clears nothing.
- To ZenBot with text: `/orchestrate` gets `uploads`. A room outcome took the files. A design outcome, and the
  ordinary outcome, pass the ids on to the task.
- To ZenBot with files and no text: no routing; the task starts with ZenBot directly, as on the desktop.
- To any other bot: the task gets `uploads`.
- A send that carries files has a 60 second limit, since the computer reads the files before it answers.
- When the computer takes the message, the chips that went with it and every refused chip are cleared. When the send
  fails, the chips stay and the error line shows the computer's sentence.
- A form's answers never carry files.
- **Retry** on a failed exchange sends that exchange's own files again (their ids are in the conversation record),
  never the composer's chips. A failed exchange with files and no text can be retried too.
- The bubble that shows a message while it is on its way lists the files' names, so a files-only message is not an
  empty bubble.

### Where chips live

Chips belong to the open thread screen, like the draft text. Switching conversation inside the thread keeps them, and
so does opening the picture viewer over the thread. Closing the thread screen drops them and asks the computer to
delete the ready ones (failures ignored); one still uploading is deleted when it lands. Ids a send has already taken
are never deleted this way: a message on its way keeps its files.

### What the owner sent

In the user's bubble, a sent picture shows as a thumbnail (about 160×120, cropped) loaded from `GET /uploads/{id}`.
A sent document stays a name with a paperclip. Both can be tapped (below). `AGENTS.md` says pictures load only from
the attachment route; that rule gains `/uploads/{id}`.

### Opening things

| Tapped | What happens |
| --- | --- |
| A bot's picture, or a picture the owner sent | The picture viewer opens. |
| A bot's file, or a document the owner sent | A sheet: **Open**, **Share**, **Save to phone**. |
| A bot's page or design | Nothing new: the card keeps today's line. |

**The picture viewer** is a full-screen black screen of its own (a route, so Back closes it). It shows the picture at
`?w=2560` for a bot's attachment, or the upload itself for the owner's. Pinch zooms between 1× and 5×, a drag moves a
zoomed picture, a double tap switches between 1× and 2.5×. It is built on the gesture and animation packages the
app already has. The app's root has no gesture root view, so the viewer wraps itself in one. The top bar has
Close, Share and Save to phone, and shows the file's name. A picture that will not load shows "Can't show this
picture." in its place.

**Open, Share and Save** first download the file to the app's cache under its own name (unsafe characters
replaced), showing "Getting the file…" on the card. A bot's file comes from the attachment route with no `w`, so the
copy is the original; the owner's comes from `/uploads/{id}`.

- **Open** hands the file to whichever app on the phone opens that kind (`File.preview` in `expo-file-system`). When
  no app can: "No app on this phone opens this kind of file."
- **Share** opens Android's share sheet (`expo-sharing`).
- **Save to phone** lets the owner pick a folder with Android's folder picker (`Directory.pickDirectoryAsync`) and
  copies the file there (`File.copy` streams, so no size cap is needed). Then a toast confirms: "Saved to the folder
  you chose." The owner picks the folder every time; the phone remembers none. Android does not let an app be given
  the top of Downloads, so the owner picks or makes a folder inside it.
- A download that fails: "Can't get the file. Try again." The computer answering 404: "The file is gone."
- Progress and failures show on the card that was tapped (in the viewer: under the top bar). Success shows as a
  toast.

The downloaded copy stays in the cache, which Android clears when it needs room. Each tap downloads again.

### Rooms

`AttachmentView` is shared, so a bot's attachment in a room gets the same viewer and the same Open, Share and Save,
using the room's attachment route. Nothing else in rooms changes.

## Where the code goes

| File | What |
| --- | --- |
| `src/lib/chatFiles.ts` (new, pure, tested) | The desktop's `chat-files.js` rules in TypeScript: limits, sentences, `precheck`, chips (`addChips`, `chipUploaded`, `chipRefused`, `removeChip`, `afterSend`, `sendable`, `stillSendable`, `holdLine`, `blindLine`, `sizeLabel`), plus the phone's rules (HEIC is a picture, GIF refused, upload name, fit size). |
| `src/lib/attachments.ts` (new, pure, tested) | What a tap does for each kind, the paths for a thumbnail, the large picture and the original, the safe cache name, the sentences. |
| `src/lib/files.ts` (new, device side) | Pick from camera, photos and files; prepare a picture; read base64; download to cache; open, share, save. Thin, like `fileDownload.ts`. |
| `src/state/uploads.ts` (new) | A hook for the thread: the chips, the one-at-a-time upload queue, remove, clear after send, drop on leave. |
| `src/state/chat.tsx` | `send` takes `uploads`; passes them to `/orchestrate` and the task; files-only to ZenBot skips routing; `Bot.sees_images`; the 60 second limit. |
| `src/lib/sessions.ts` | A running session started here remembers its files' names for the on-its-way bubble. |
| `src/app/thread.tsx` | The attach button and sheet, the chip row and its lines, sent pictures in the bubble, taps. |
| `src/components/AttachmentView.tsx` | Tap to view a picture; Open, Share and Save for a file. |
| `src/app/picture.tsx` (new) | The picture viewer. |
| `src/app/_layout.tsx` | The viewer's route, inside the signed-in guard with the other screens. |
| `scripts/build-icons.mjs`, `src/lib/icon-paths.ts` | The icons these need (the paths file is made by the script from its list of names). |
| `app.json`, `package.json` | The four packages and the picker's plugin. |
| `AGENTS.md` | What was built, and the on-phone checks. |

## Testing

- The pure rules (`chatFiles.ts`, `attachments.ts`, the sessions change) get unit tests, including each sentence and
  each limit at its edge.
- The device side, the hook and the screens have no automated tests, as in phases 1 and 2. `AGENTS.md` lists what to
  check on the phone: a camera photo, several photos at once, a HEIC photo, a PDF, an 11th file, a 5th picture, a
  refused kind, removing a chip mid-upload, a send while uploading, a files-only message to ZenBot, a message ZenBot
  hands to a room with a file, the blind note, the viewer's zoom, and Open, Share and Save for a PDF.
- `npm run typecheck`, `npm run lint -- --no-cache` and `npm test` stay clean.

## Left to the builder

- The exact calls of the four packages, checked against the installed versions' types, not from memory.
- How the viewer's gestures are composed, and whether the app's root already provides the gesture root view.
- Confirming on the phone that Save's copy into a picked folder works as the package's code suggests. If it does
  not, Save is dropped and Share stands in for it; say so in `AGENTS.md`.
- Chip and sheet styling, within the app's existing components (`ChoiceSheet`, `IconButton`).

## Known limits

- An upload cannot be cancelled once it is on its way; removing its chip deletes the upload when it lands.
- If the computer takes a message but its answer is lost, the phone shows a failed send while the task runs. The
  next read of running sessions shows it. This is as it is today for text.
- A picture is converted on the phone, so the computer never sees the camera's original file.
- When ZenBot hands a message to the design studio, the note left in ZenBot's thread does not list the files (the
  computer's record leaves them out). They show in the design bot's conversation.
- Android can close the app while the camera app is open, on a phone short of memory. The photo is then lost and the
  owner takes it again.

# Attachments Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the owner add pictures and documents to a message on the phone, and open, zoom, share and save the files in a thread or room.

**Architecture:** The desktop's file rules are ported as pure functions (`src/lib/chatFiles.ts`), with a second pure file for what a tap does (`src/lib/attachments.ts`). One thin device file (`src/lib/files.ts`) holds every call into the pickers, the converter, the share sheet and the file system. A hook (`src/state/uploads.ts`) owns the chips and uploads one file at a time; `send` in `src/state/chat.tsx` carries the upload ids. Nothing on the computer changes.

**Tech Stack:** Expo SDK 58, React Native 0.88, React 19 with React Compiler, TypeScript 6, expo-router, jest 30. New: `expo-image-picker`, `expo-document-picker`, `expo-image-manipulator`, `expo-sharing`.

**Spec:** `docs/superpowers/specs/2026-12-25-attachments-design.md`

## Global Constraints

- Work on branch `feat/attachments` in `apps/zenbot-mobile` (its own git repository). Nothing under `f:\git-repos\open-zenbot\src` changes.
- Every task ends with `npm run typecheck`, `npm run lint -- --no-cache` and `npm test` clean. `npm test` prints a known "worker process has failed to exit gracefully" warning; that is not a failure.
- Sentences shown to the owner are copied from the spec exactly. Limits: 10 files, 4 pictures, document 20,000,000 bytes, WebP 50,000,000 bytes, fit side 2048, JPEG quality 0.9, upload limit 120,000 ms, send-with-files limit 60,000 ms.
- Pure files (`src/lib/chatFiles.ts`, `src/lib/attachments.ts`, `src/lib/sessions.ts`, `src/lib/chat.ts`) import nothing from React, React Native or Expo.
- Every call into the four new packages and into `expo-file-system` lives in `src/lib/files.ts`. Check each call against the installed package's `.d.ts`, not memory.
- Install packages with `npx expo install <name>` so versions match SDK 58.
- Requests go through the chat state's `load(c => c.request(...))`, as existing code does. Catch `HttpError` and `Unreachable` from `src/lib/http.ts`.
- Screens use the app's own components (`ChoiceSheet`, `IconButton`, `T`, `SpinnerRing`, `Icon`) and theme colours.
- Comments say why, in the style of the files around them.

## Review Focus

1. A chip removed while its upload is on its way: the chip does not come back, and the upload is deleted when it lands. (Task 1 test `chipUploaded leaves a removed chip gone`; Task 4 step 1.)
2. A files-only message whose files were all removed during the send: nothing is posted and nothing is cleared. (Task 4 step 4.)
3. A picked file with no name, no type, or type `application/octet-stream`: judged by suffix, named sensibly. (Task 1 tests on `precheck` and `uploadName`.)
4. The owner closes the thread while a send is on its way: the ids that send took are not deleted. (Task 4 step 1.)
5. A file name from the computer with slashes, leading dots or 300 characters: the cache name is safe. (Task 2 test on `cacheName`.)

---

### Task 1: The file rules

**Files:**
- Create: `src/lib/chatFiles.ts`
- Test: `src/lib/chatFiles.test.ts`

**Interfaces:**
- Consumes: nothing. Port from `f:\git-repos\open-zenbot\src\gui\chat-files.js` (read it; keep its behaviour except where below differs).
- Produces:

```ts
export const MAX_FILES = 10, MAX_PICTURES = 4, PICTURE_UPLOAD_MAX = 50_000_000, DOCUMENT_MAX = 20_000_000;
export const FIT_SIDE = 2048, JPEG_QUALITY = 0.9, UPLOAD_TIMEOUT_MS = 120_000, SEND_WITH_FILES_TIMEOUT_MS = 60_000;
export const DOCUMENT_SUFFIXES: string[]; // the desktop's eleven
export const REFUSED = "ZenBot can't work with this kind of file yet.";
export const TOO_LARGE = 'This file is too large.';
export const TOO_MANY = 'At most 10 files a message.';
export const TOO_MANY_PICTURES = 'At most 4 pictures a message.';
export const WAIT_UPLOADS = 'Wait for the files to finish uploading.';
export const UNREADABLE = 'That file could not be read.';
export const NOT_ADDED = "Can't reach ZenBot. The file was not added.";
export const NO_CAMERA = 'ZenBot needs the camera to take a photo. Allow it in Android settings.';

/** A file as a picker gives it. `type` and `name` may be empty; `size` may be 0 when unknown. */
export interface Picked { uri: string; name: string; type: string; size: number; width?: number; height?: number }
/** 'convert': fitted and saved as PNG or JPEG. 'asis': a WebP, sent unchanged. null: refused. */
export function pickedKind(f: Picked): 'convert' | 'asis' | 'document' | null;
export function precheck(f: Picked): string | null;
/** The name it is uploaded under. */
export function uploadName(f: Picked): string;
export function saveFormat(f: Picked): 'png' | 'jpeg';
/** The size to fit a picture to, or null when neither side is over FIT_SIDE (or the size is unknown). */
export function fitSize(width: number, height: number): { width: number; height: number } | null;

export type Chip = { key: string; name: string; size: number; uri: string; picture: boolean } &
  ({ state: 'uploading' } | { state: 'ready'; id: string; kind: string } | { state: 'refused'; error: string });
export function addChips(chips: Chip[], files: Picked[]): Chip[];
export function chipUploaded(chips: Chip[], key: string, answer: { id: string; kind: string }): Chip[];
export function chipRefused(chips: Chip[], key: string, error?: string): Chip[];
export function removeChip(chips: Chip[], key: string): Chip[];
export function afterSend(chips: Chip[], ids: string[]): Chip[];
export function sendable(chips: Chip[]): { held: boolean; ids: string[]; pictures: number };
export function stillSendable(captured: string[], chips: Chip[]): string[];
export function holdLine(chips: Chip[]): string | null;
export function blindLine(bot: { name: string; sees_images?: boolean | null } | null | undefined, chips: Chip[]): string | null;
export function sizeLabel(bytes: number): string;
```

Rules for `pickedKind` (type lower-cased; empty or `application/octet-stream` means "no type", then the suffix decides):

| Type, or suffix when no type | Kind |
| --- | --- |
| `image/png`, `image/jpeg`, `image/heic`, `image/heif`; `.png .jpg .jpeg .heic .heif` | `convert` |
| `image/webp`; `.webp` | `asis` |
| `image/gif`; `.gif` | `null` |
| any other type or suffix whose suffix is in `DOCUMENT_SUFFIXES` | `document` |
| anything else | `null` |

A type that is given and is not one of the picture types falls to the suffix check for documents only (as the desktop's `precheck` does).

`precheck`: `null` kind → `REFUSED`; `document` over `DOCUMENT_MAX` → `TOO_LARGE`; `asis` over `PICTURE_UPLOAD_MAX` → `TOO_LARGE`; else `null`.

`uploadName`: `convert` → the name without its suffix plus `.png` (when `saveFormat` is `png`) or `.jpg`, and `photo.jpg` when the name is empty; `asis` → the name, with `.webp` added when it has no suffix, `picture.webp` when empty; `document` → the name. `saveFormat` is `png` only for type `image/png`, or suffix `.png` when no type.

`fitSize(4000, 3000)` → `{ width: 2048, height: 1536 }` (rounded); `fitSize(2048, 100)` → `null`; `fitSize(0, 0)` → `null`.

`addChips` sets `picture` to `pickedKind(f) === 'convert' || 'asis'`, `name` to `uploadName(f)` for an accepted file and `f.name || 'file'` for a refused one, and refuses past `MAX_FILES` with `TOO_MANY`, counting chips that are not refused.

- [ ] **Step 1: Write the failing tests** in `src/lib/chatFiles.test.ts`. Cover, with the exact sentences:

```ts
const pic = (over: Partial<Picked> = {}): Picked => ({ uri: 'file:///a.jpg', name: 'a.jpg', type: 'image/jpeg', size: 1000, ...over });
test('kinds', () => {
  expect(pickedKind(pic())).toBe('convert');
  expect(pickedKind(pic({ name: 'IMG_1.HEIC', type: 'image/heic' }))).toBe('convert');
  expect(pickedKind(pic({ name: 'x.webp', type: 'image/webp' }))).toBe('asis');
  expect(pickedKind(pic({ name: 'x.gif', type: 'image/gif' }))).toBeNull();
  expect(pickedKind(pic({ name: 'notes.PDF', type: 'application/octet-stream' }))).toBe('document');
  expect(pickedKind(pic({ name: 'shot.png', type: '' }))).toBe('convert');
  expect(pickedKind(pic({ name: 'page.html', type: 'text/html' }))).toBeNull();
  expect(pickedKind(pic({ name: 'noname', type: '' }))).toBeNull();
});
test('precheck', () => {
  expect(precheck(pic({ name: 'a.pdf', type: 'application/pdf', size: 20_000_000 }))).toBeNull();
  expect(precheck(pic({ name: 'a.pdf', type: 'application/pdf', size: 20_000_001 }))).toBe(TOO_LARGE);
  expect(precheck(pic({ size: 80_000_000 }))).toBeNull(); // a photo is fitted before it is sent
  expect(precheck(pic({ name: 'x.webp', type: 'image/webp', size: 50_000_001 }))).toBe(TOO_LARGE);
  expect(precheck(pic({ name: 'x.gif', type: 'image/gif' }))).toBe(REFUSED);
});
test('upload names', () => {
  expect(uploadName(pic({ name: 'IMG_1.HEIC', type: 'image/heic' }))).toBe('IMG_1.jpg');
  expect(uploadName(pic({ name: 'shot.png', type: 'image/png' }))).toBe('shot.png');
  expect(uploadName(pic({ name: '', type: 'image/jpeg' }))).toBe('photo.jpg');
  expect(uploadName(pic({ name: 'sticker', type: 'image/webp' }))).toBe('sticker.webp');
  expect(uploadName(pic({ name: 'notes.pdf', type: 'application/pdf' }))).toBe('notes.pdf');
});
test('an 11th file is refused, refused chips do not count', () => { /* 10 accepted + 1 → last has error TOO_MANY; with one refused among the first 10, the 11th is accepted */ });
test('chipUploaded leaves a removed chip gone', () => { /* removeChip then chipUploaded → same array contents, no chip with that key */ });
test('holdLine', () => { /* uploading → WAIT_UPLOADS; 5 ready pictures → TOO_MANY_PICTURES; 4 → null */ });
test('stillSendable drops ids whose chip went and ignores chips added since', () => {});
test('afterSend clears sent and refused chips, keeps uploading and other ready ones', () => {});
test('blindLine', () => {
  // ready picture + sees_images false or null → "Ada's model can't see pictures. It can still work with the file."
  // sees_images true → null; only a ready document → null; picture still uploading → null; bot null → null
});
test('sizeLabel', () => { expect(sizeLabel(1)).toBe('1 byte'); expect(sizeLabel(2048)).toBe('2 KB'); expect(sizeLabel(1_258_291)).toBe('1.2 MB'); });
```

Fill each body with real assertions. Add `fitSize` and `saveFormat` cases from the rules above.

- [ ] **Step 2: Run** `npx jest src/lib/chatFiles.test.ts`. Expected: FAIL, cannot find module `./chatFiles`.
- [ ] **Step 3: Implement `src/lib/chatFiles.ts`** to the interface and rules above. Chip keys come from a module counter (`f1`, `f2`, …) as on the desktop.
- [ ] **Step 4: Run** `npx jest src/lib/chatFiles.test.ts`, then the three checks. Expected: PASS.
- [ ] **Step 5: Commit** `feat: file rules for chat messages`.

---

### Task 2: What a tap does, and files on a message in flight

**Files:**
- Create: `src/lib/attachments.ts`, `src/lib/attachments.test.ts`
- Modify: `src/lib/sessions.ts` (`Running`, `started`), `src/lib/sessions.test.ts`
- Modify: `src/lib/chat.ts` (`canRetry`), `src/lib/chat.test.ts`

**Interfaces:**
- Consumes: `AttachmentShape`, `attachmentShape`, `FileRef`, `Exchange` from `src/lib/chat.ts`.
- Produces:

```ts
// src/lib/attachments.ts
export const GETTING = 'Getting the file…';
export const CANT_GET = "Can't get the file. Try again.";
export const GONE = 'The file is gone.';
export const NO_APP = 'No app on this phone opens this kind of file.';
export const SAVED = 'Saved to the folder you chose.';
export const CANT_SHOW = "Can't show this picture.";
export const uploadPath: (id: string) => string;            // `/uploads/${encodeURIComponent(id)}`
export const thumbPath: (src: string) => string;            // `${src}?w=960`
export const largePath: (src: string) => string;            // `${src}?w=2560`
export type Tap = 'view' | 'actions' | null;
export const tapFor: (shape: AttachmentShape) => Tap;       // picture → view, file → actions, page and design → null
export const fileTap: (f: FileRef) => Exclude<Tap, null>;   // kind 'image' → view, else actions
/** A name safe for one file in the cache folder. */
export function cacheName(name: string, fallback: string): string;
/** The line for a failed download: GONE for a 404, CANT_GET otherwise. */
export function downloadLine(status: number | null): string;
/** What the picture viewer is opened with. `show` is what it displays; `original` is what Share and Save fetch. */
export interface ViewerParams { show: string; original: string; name: string }
export const viewerFor: (src: string, name: string) => ViewerParams;      // a bot's: show largePath(src), original src
export const viewerForUpload: (f: FileRef) => ViewerParams;               // the owner's: both uploadPath(f.id)

// src/lib/sessions.ts
export interface Running { /* existing fields */ files?: string[] }       // names of the files sent with it
export function started(sessionId: string, botId: string, conversationId: string, text: string, now: number, files?: string[]): Running;
```

`cacheName`: characters outside `A-Za-z0-9._ -` become `_`; leading dots are removed; longer than 120 characters is cut to 120 keeping the suffix (a suffix is at most 10 characters after the last dot); an empty result is `fallback`.

`canRetry` in `chat.ts` becomes true for a stopped, interrupted or failed exchange that has text **or** files.

- [ ] **Step 1: Write the failing tests.**

```ts
// attachments.test.ts
test('cacheName', () => {
  expect(cacheName('../../etc/passwd', 'file')).toBe('_.._etc_passwd'); // no slash survives, no leading dot
  expect(cacheName('.hidden', 'file')).toBe('hidden');
  expect(cacheName('', 'file')).toBe('file');
  expect(cacheName('...', 'file')).toBe('file');
  const long = cacheName('a'.repeat(300) + '.pdf', 'file');
  expect(long).toHaveLength(120); expect(long.endsWith('.pdf')).toBe(true);
  expect(cacheName('Q3 report (final).pdf', 'file')).toBe('Q3 report _final_.pdf');
});
test('taps', () => { /* tapFor each of the four shapes; fileTap image and document */ });
test('paths', () => { /* uploadPath encodes; thumbPath/largePath; viewerFor and viewerForUpload */ });
test('downloadLine', () => { expect(downloadLine(404)).toBe(GONE); expect(downloadLine(500)).toBe(CANT_GET); expect(downloadLine(null)).toBe(CANT_GET); });
```

In `sessions.test.ts`: `started('s', 'b', 'c', '', 1, ['a.pdf']).files` equals `['a.pdf']`; without the argument `files` is `undefined`. In `chat.test.ts`: `canRetry` is true for a failed exchange with `user: ''` and one file, false with neither.

- [ ] **Step 2: Run** `npx jest src/lib/attachments.test.ts src/lib/sessions.test.ts src/lib/chat.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the three changes.
- [ ] **Step 4: Run** the same tests, then the three checks. Expected: PASS.
- [ ] **Step 5: Commit** `feat: attachment tap rules; a session started here knows its files`.

---

### Task 3: The device side

**Files:**
- Modify: `package.json`, `package-lock.json`, `app.json`
- Create: `src/lib/files.ts`

**Interfaces:**
- Consumes: `Picked`, `pickedKind`, `uploadName`, `saveFormat`, `fitSize`, `JPEG_QUALITY` (Task 1); `cacheName` (Task 2); `Client` from `src/lib/http.ts`.
- Produces:

```ts
/** Opens the phone's camera app. 'denied' when the owner refuses the camera; [] when they back out. */
export async function takePhoto(): Promise<Picked[] | 'denied'>;
/** Android's photo picker: pictures only, up to `limit`. [] when cancelled. */
export async function pickPhotos(limit: number): Promise<Picked[]>;
/** Android's file picker: any type, several. [] when cancelled. */
export async function pickFiles(): Promise<Picked[]>;
/** The bytes to upload, as base64, with the cache copies it made removed by `cleanup`. Rejects when the file
 *  cannot be read or converted. The picker's own file is left alone: a picture chip still shows it. */
export async function prepare(f: Picked): Promise<{ data: string; cleanup(): void }>;
/** Removes a picker's copy from the cache; never rejects. */
export function discard(uri: string): void;
/** Downloads `path` from the computer into the cache as `name` and answers the file's uri. Rejects as
 *  `Client.download` does. */
export async function fetchToCache(client: Client, path: string, name: string): Promise<string>;
/** Hands the file to an app that opens it. false when no app can. */
export async function openFile(uri: string): Promise<boolean>;
export async function shareFile(uri: string): Promise<void>;
/** Lets the owner pick a folder and copies the file into it. false when they back out. */
export async function saveFile(uri: string): Promise<boolean>;
```

- [ ] **Step 1: Install** `npx expo install expo-image-picker expo-document-picker expo-image-manipulator expo-sharing`. In `app.json` add `["expo-image-picker", { "microphonePermission": false }]` to `plugins`.
- [ ] **Step 2: Read the installed types** (`node_modules/<pkg>/build/*.d.ts`) for: launching the camera and library, the permission request, the document picker with several files copied to the cache, the manipulator (resize then save as PNG or JPEG at a quality), `Sharing.shareAsync`, and in `expo-file-system`: `File.base64`, `File.copy`, `File.canPreview`/`preview`, `Directory.pickDirectoryAsync`. Note in the task report which call was used for each.
- [ ] **Step 3: Implement `src/lib/files.ts`.**
  - `takePhoto` asks for the camera permission first; a refusal answers `'denied'`. Camera and library ask for images only, no editing, no base64, full quality (the fitting is `prepare`'s job).
  - A picker result maps to `Picked` with `name` from the asset's file name (may be empty), `type` from its MIME type or `''`, `size` or `0`, and width/height when given.
  - `prepare`: `convert` → the manipulator resizes when `fitSize` is not null and saves as `saveFormat(f)` at `JPEG_QUALITY`, then the result is read as base64 and `cleanup` deletes the manipulator's file; `asis` and `document` → the picker's file read as base64, `cleanup` does nothing.
  - `fetchToCache` writes to `<cache>/attachments/<cacheName(name, 'file')>`, replacing a file already there, through `client.download`.
  - `saveFile` copies into the picked folder under the file's own name. If the copy into a picked folder cannot work with the installed package, stop and report BLOCKED with what you found; do not invent a fallback.
- [ ] **Step 4: Run** the three checks. Expected: clean. (No unit tests: this file is only device calls; every decision it makes comes from Tasks 1 and 2.)
- [ ] **Step 5: Commit** `feat: pick, prepare, fetch, open, share and save files`.

---

### Task 4: Chips, uploads and sends that carry files

**Files:**
- Create: `src/state/uploads.ts`
- Modify: `src/state/chat.tsx` (`Bot`, `ChatApi.send`, `startTask`, `send`)

**Interfaces:**
- Consumes: Task 1's chip functions and constants; Task 3's `prepare`, `discard`; `started(..., files?)` (Task 2); the chat state's `load`.
- Produces:

```ts
// src/state/uploads.ts
export function useUploads(): {
  chips: Chip[];
  add(files: Picked[]): void;
  remove(key: string): void;
  /** For one send: the ready ids as of now, kept from deletion until `done`. `still()` answers which of them are
   *  still on a ready chip. `done(true)` clears the chips that went and the refused ones; `done(false)` only
   *  lets go of the ids. */
  take(): { ids: string[]; names: string[]; still(): string[]; done(taken: boolean): void };
};

// src/state/chat.tsx
export interface Bot { /* existing */ sees_images?: boolean | null }
send(botId: string, text: string, opts?: {
  newTopic?: boolean; answersTo?: string;
  uploads?: string[]; fileNames?: string[];
  /** Which of `uploads` may still go; asked after each wait. Absent: all of them. */
  still?: () => string[];
  /** Called once, the moment the computer has taken the message. */
  onTaken?: () => void;
}): Promise<void>;
```

- [ ] **Step 1: Implement `useUploads`.** Read how `src/app/thread.tsx` and `src/state/chat.tsx` reach the client (`useApp().load`) and use the same.
  - Chips are state, mirrored in a ref so async steps read the newest.
  - `add` runs `addChips`, then queues each new uploading chip. One upload runs at a time, in order: `prepare`, then `POST /uploads` with `{ name: chip.name, data }` and `{ timeoutMs: UPLOAD_TIMEOUT_MS }`, then `cleanup`.
  - On an answer: if the chip is still there, `chipUploaded`; if it was removed, or the screen has closed, `DELETE /uploads/{id}` with failures ignored.
  - On a failure: `HttpError` → `chipRefused` with its `detail` (or `REFUSED` when empty); `Unreachable` → `NOT_ADDED`; a rejection from `prepare` → `UNREADABLE`.
  - `remove`: `removeChip`; a ready chip's upload is deleted on the computer (failures ignored) unless a send holds its id; the picker's copy is discarded.
  - `take` adds the ids to a held set; `done` removes them. `done(true)` runs `afterSend` and discards those chips' copies.
  - When the screen closes (unmount, not blur): every ready id not held is deleted on the computer, and every copy is discarded. Uploads still running delete themselves when they land.
- [ ] **Step 2: `Bot.sees_images`.** Confirm the bot list keeps unknown fields from `GET /bots` (it is typed, not filtered); add the field to the interface.
- [ ] **Step 3: `startTask`** takes the ids and names: the body gains `uploads` when there are some, the request gets `{ timeoutMs: SEND_WITH_FILES_TIMEOUT_MS }` when there are some, and `started(...)` gets the names.
- [ ] **Step 4: `send`.**
  - It proceeds when there is text or at least one upload id (today it needs text).
  - `ids()` is `opts.still ? opts.still() : opts.uploads ?? []`, read fresh after each wait.
  - ZenBot with text and no `answersTo`: `/orchestrate` gets `uploads: ids()` when there are some, with the 60 second limit when there are some. A room outcome: call `onTaken` before `open(botId)`. A studio outcome: the design bot's task gets `uploads: ids()`; call `onTaken` once that task is taken, before `open`.
  - ZenBot with no text (files only): skip `/orchestrate`.
  - Before the task is posted: if there is no text and `ids()` is empty, return without posting and without `onTaken`.
  - Call `onTaken` as soon as the task's `POST` answers.
  - The early return when another send is under way calls nothing.
- [ ] **Step 5: Run** the three checks. Expected: clean. Re-read `send` against Review Focus 2 and 4 and say in the report how each holds.
- [ ] **Step 6: Commit** `feat: chips, one-at-a-time uploads, and sends that carry files`.

---

### Task 5: The composer

**Files:**
- Modify: `src/app/thread.tsx` (composer near the `TextInput`, `submit`, the on-its-way `UserBubble`, Retry)
- Modify: `scripts/build-icons.mjs`, `src/lib/icon-paths.ts` (generated: run `npm run icons`)

**Interfaces:**
- Consumes: `useUploads` and `send`'s new options (Task 4); `takePhoto`, `pickPhotos`, `pickFiles` (Task 3); `holdLine`, `blindLine`, `sendable`, `sizeLabel`, `NO_CAMERA`, `MAX_FILES` (Task 1); `Running.files` (Task 2).
- Produces: nothing later tasks use, except the icons `camera`, `share_android`, `arrow_download` added to `NAMES` (check each name exists in `@fluentui/svg-icons`; pick the nearest that does and say which in the report).

- [ ] **Step 1: Icons.** Add the three names, run `npm run icons`.
- [ ] **Step 2: Attach button and sheet.** An `IconButton` (`add`, label "Add a file") left of the text field opens a `ChoiceSheet` titled "Add to your message" with `Take a photo` (`camera`), `Photos` (`image`), `Files` (`document`). Each closes the sheet, runs its picker and passes the result to `add`. `pickPhotos` gets `MAX_FILES` as its limit. `'denied'` sets a screen-local line to `NO_CAMERA`; opening the sheet clears it.
- [ ] **Step 3: Chip row** above the text-field row, shown when there are chips: a sideways `ScrollView`. A picture chip is a 56×56 rounded thumbnail from `chip.uri`; a document chip is the `document` icon, the name on one line (cut with an ellipsis, at most 160 wide) and `sizeLabel(size)`. Uploading shows `SpinnerRing` over or beside it. Refused shows the name and its `error` in the danger colour (the chip may be wider). Each has a `dismiss` button labelled `Remove <name>` that calls `remove`.
- [ ] **Step 4: Lines** under the chips, each only when it applies: the camera line; `holdLine(chips)`; `blindLine(bot, chips)` where `bot` is the thread's bot from the chat state. Muted text, 13 px; the camera line in the danger colour.
- [ ] **Step 5: Send.** `canSend` becomes: (trimmed draft or at least one ready id) and `holdLine(chips)` is null and no send is under way and the conditions already there. `submit` for a composer message calls `take()`, passes `uploads`, `fileNames`, `still` and an `onTaken` that clears the draft, resets the new-topic flag and calls `done(true)`; when `send` settles without `onTaken` having run, call `done(false)`. Form answers (`answersTo`) call `send` as today, with no files, and never clear chips.
- [ ] **Step 6: The on-its-way bubble** passes `live.files` names to `UserBubble` so they show as paperclip rows (as `files` with `id` equal to the name and `kind: ''`).
- [ ] **Step 7: Retry.** Find what the Retry button does when it sends the message again; make that send pass `uploads: x.files ids` and `fileNames`, with no `still`, and leave the draft and chips alone.
- [ ] **Step 8: Run** the three checks. Expected: clean.
- [ ] **Step 9: Commit** `feat: add pictures and files to a message`.

---

### Task 6: Viewing, opening, sharing and saving

**Files:**
- Create: `src/app/picture.tsx`, `src/components/FileActions.tsx`
- Modify: `src/components/AttachmentView.tsx`, `src/app/thread.tsx` (`UserBubble`), `src/app/_layout.tsx`
- Check, change only if props must pass through: `src/app/rooms/[id].tsx`

**Interfaces:**
- Consumes: `tapFor`, `fileTap`, `thumbPath`, `viewerFor`, `viewerForUpload`, `uploadPath`, `downloadLine`, the sentences (Task 2); `fetchToCache`, `openFile`, `shareFile`, `saveFile` (Task 3); `useApp()` for the client and `showToast`.
- Produces:

```ts
// src/components/FileActions.tsx
/** Fetches a file from the computer, then opens, shares or saves it. `busy` and `line` are for the caller to show. */
export function useFileActions(): {
  busy: boolean; line: string;
  run(action: 'open' | 'share' | 'save', path: string, name: string): Promise<void>;
};
/** The sheet with Open, Share and Save to phone. */
export function FileActionsSheet(props: { visible: boolean; name: string; onPick(action: 'open' | 'share' | 'save'): void; onCancel(): void }): JSX.Element;
```

- [ ] **Step 1: `useFileActions`.** `run` sets `busy`, clears `line`, calls `fetchToCache`, then the action. A failed download sets `line` to `downloadLine(status)` (read how `Client.download` reports a status in `src/lib/http.ts`). `openFile` answering false sets `NO_APP`. `saveFile` answering true calls `showToast(SAVED)`; false does nothing. Any other rejection sets `CANT_GET`.
- [ ] **Step 2: `AttachmentView`.** A picture card becomes a `Pressable` (label `Open <name>`) that pushes the viewer with `viewerFor(src, name)`. A file card becomes a `Pressable` that opens `FileActionsSheet`; while `busy` the card shows `GETTING` with a spinner, and `line` shows under it in the danger colour. Its "Open it on your computer." line goes for files. Page and design cards are unchanged.
- [ ] **Step 3: `UserBubble`.** A file with `kind: 'image'` and a real id shows as a 160×120 cropped image from `uploadPath(id)` with the client's headers (pass `imageHeaders` and `imageUrl` in, as `ExchangeView` gets them), pressable to the viewer with `viewerForUpload`. A document row is pressable to the same sheet and actions, with `uploadPath(id)`. Rows for a message on its way (no real id) are not pressable.
- [ ] **Step 4: The viewer** `src/app/picture.tsx`, registered in `_layout.tsx` inside the `ready` guard as `<Stack.Screen name="picture" />` with a fade and no header. Params are `ViewerParams`.
  - Black background, wrapped in the gesture root view. The picture fills the screen, contained, loaded from `show` with the client's headers. A load error shows `CANT_SHOW`.
  - Gestures, composed so they do not fight: pinch scales between 1 and 5 around the pinch's centre; a pan moves the picture only while scale is over 1, and never past its edges; a double tap animates between 1 and 2.5. Releasing below 1 springs back to 1. Check the gesture and animation calls against the installed `react-native-gesture-handler` and `react-native-reanimated` types.
  - Top bar over the picture, inside the safe area: `dismiss` (Close, goes back), the name on one line, `share_android` (Share), `arrow_download` (Save to phone). Share and Save use `useFileActions` with `original`; `busy` shows a spinner in the bar, `line` shows under it.
- [ ] **Step 5: Rooms.** Open `src/app/rooms/[id].tsx` and confirm `AttachmentView` there needs nothing new for the viewer and the sheet to work with the room's `src`. Fix what is missing.
- [ ] **Step 6: Run** the three checks. Expected: clean.
- [ ] **Step 7: Commit** `feat: picture viewer; open, share and save files`.

---

### Task 7: The repo's notes

**Files:**
- Modify: `AGENTS.md`

- [ ] **Step 1: Update `AGENTS.md`:** move attaching files out of "Not built yet"; describe the new files and rules in the sections that list them; change the rule that pictures load only from the attachment route to include `/uploads/{id}`; note that the four packages are native and need a new build; add the spec's known limits; add to "Not verified yet" the on-phone checks from the spec's Testing section, one line each.
- [ ] **Step 2: Run** the three checks. Expected: clean.
- [ ] **Step 3: Commit** `docs: attachments in AGENTS.md`.

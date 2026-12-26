# Rooms (parity phase 4): design

Status: approved by the owner 2026-12-25.

## Intent

A room on the phone should be as usable as a one-to-one chat. Today it is a
polled list of posts behind More: no view of what the working bot is doing, no
way to stop it, no way to reply to one post, question forms that cannot be
answered, an approval card that can show a decided approval, and files that
ZenBot hands to a room arrive as a line of text.

## Goals

1. Rooms are reached from the Chat tab.
2. The bot that holds the floor shows its work as it happens: tool steps and
   streamed text, the same view a chat uses.
3. The owner can stop the working bot.
4. The owner can reply to one bot's post.
5. A question form in a bot's post can be filled in and sent.
6. The approval card shows only an approval that still waits.
7. Before posting, the phone says when nobody will answer.
8. Files ZenBot hands to a room are real attachments on the phone and the
   desktop: thumbnail, Open, Share, Save.

## Non-goals

- Sending files from a room's composer (the room API takes text only).
- Renaming a room, push notifications (phase 6).
- Any change to the desktop GUI's code. It gains goal 8 with no change,
  because it already draws attachments on bot posts.
- Showing the step trail of turns that have ended.

## Anti-goals

- Stop must not make another bot start work the owner did not ask for.
- The phone must never guess wrongly that a post will be answered, or warn
  when one will be. The rule is the computer's, copied exactly.
- A room text post must keep working for bots exactly as now: the
  `Attached:` lines stay in the text bots read.

## How rooms work today (facts the design rests on)

- `GET /rooms/{id}/turn` answers the room: `members`, `lead`, `posts` (each
  `id`, `author`, `text`, `at`, `reply_to`, `mentions`, `attachments`),
  `open_turn` (`speaker`, `task_session`), `last_session`.
- `POST /rooms/{id}/posts {text, reply_to, author: 'user'}`. Who answers
  (`RoomService.post`, `src/rooms/room.py`):
  1. every member mentioned with `@id` (`@([A-Za-z0-9_-]+)`, members only);
  2. else, when `reply_to` names a post written by a member bot, that bot;
  3. else, when there is no `reply_to` and the room has a `lead`, the lead;
  4. else nobody.
- A turn is an ordinary session (`open_turn.task_session`). Its events are at
  `GET /sessions/{id}/events`, and `POST /sessions/{id}/stop`, `/resume` and
  `/wrap-up` act on it, exactly as for a chat.
- A member turn stopped while it runs or is paused ends with state
  `stopped`; `_take_turn` then calls `_recover`, which gives the lead a turn
  to "tell the user and retry or answer". So today a stop in a room with a
  lead starts ZenBot. A turn stopped while it waits on an approval is
  cancelled instead (`Harness.stop`), and that path already releases the
  floor with no recovery.
- `_take_turn` skips a bot that is no longer a member, is unknown to the
  computer, or is closed. Nobody answers in its place.
- ZenBot's routing (`src/rooms/orchestrator.py`) posts files to a room as a
  lead post: `Files from our chat:` then one `Attached: <name> (<path>)` line
  per file. Bots read those lines; `_unseen` uses them to avoid sending a
  file twice; `_room_image_paths` parses them to show pictures to bots.
- A post's `attachments` are served at `/rooms/{id}/attachments/{a}` after
  `h.attachable(path)` passes. Chat uploads live in
  `<vault>/uploads/chat/<id>/`, inside the vault, so they pass.

## Approaches

**Where routed files attach.**
(a) On the lead's `Files from our chat:` post, as `Post.attachments`
(picked). The post already exists, already names the files, and both apps
already draw attachments on bot posts. No API shape changes.
(b) On the owner's post. Reads more naturally, but the desktop draws no
attachments on the owner's posts, the files of a continued room are often
older than the message, and it needs GUI work in both apps.
(c) A new endpoint that lists a room's files. More API, and the files lose
their place in the thread.

**How the working bot's activity reaches the phone.**
(a) Follow the turn's session stream with the same `followSession` and
`fold` a chat uses (picked): streamed text, steps, approvals and pauses come
for free and look the same.
(b) Poll faster and show the last trail line. Cheaper to build, but no
streamed text and a second, different activity view.

## Design

### Computer (repo `open-zenbot`, its own branch and pull request)

1. **Routed files become attachments.** `RoomService.post` takes an optional
   `attachments` list and puts it on the post before saving. The
   `Orchestrator` gets an optional resolver (`attach`), given by the harness:
   it takes the path of an `Attached:` line, tries it under the vault root
   and then the working folder (absolute paths as they are), and returns the
   file only when `h.attachable` accepts it. For each file line the
   orchestrator posts, in both places it posts them (new room, continued
   room), a line that resolves becomes `Attachment(new id, <name>, <path>)`
   where `<name>` is the line's name. A line that does not resolve gets no
   attachment and stays a line of text. The post's text does not change.
2. **A picture is offered to a bot once.** In `_room_image_paths`, in a lead
   files post, a line whose name equals the title of one of the post's
   attachments is not parsed as well; the attachment stands for it. Other
   lines, and every line of a files post with no attachments (rooms saved
   before this change), are parsed as now.
3. **A stop is not a failure.** In `_take_turn`, a turn whose session ended
   `stopped` releases the floor and returns: no recovery turn for the lead.
   Deadline, failure and refusal still recover as now. Files the stopped
   bot had attached are dropped, as they already are on the cancel path.
   Tests cover both stop paths.
4. Tests in `tests/test_orchestrator.py`, `tests/test_orchestrator_api.py`
   and `tests/test_rooms.py`; a paragraph in
   `docs/architecture/bots-and-chat.md`.

### Phone

**Chat tab.** A "Rooms" section sits between Bots and Recent. It lists up to
five rooms that are not archived, most recently active first. Each row shows
the room's name and one line: "Waiting on your approval." when an approval
waits for the room's session, else the floor line ("<bot> is working…"),
else the members. A last row, "All rooms", opens the existing rooms list
(archived rooms, New room). With no rooms the section is one row, "New
room". Rooms leaves More. The Chat tab reads `GET /rooms` when it comes into
view and on pull to refresh.

```
Chat
[ ZenBot card ]
BOTS
  Coder …
ROOMS
  Trip to Lisbon        Researcher is working…
  Garden plan           ZenBot, Writer, Researcher
  All rooms                                    >
RECENT
  …
```

**The working bot.** While `open_turn` has a session, the room screen
follows that session and shows, under the posts: the bot's name, then the
chat's live view (steps, streamed text, approval card, paused card with its
Resume / Wrap up / Stop buttons), and a Stop button. When the stream ends
the room is read again at once, so the post replaces the live view without a
gap. The live view moves out of `thread.tsx` into a shared component; the
chat keeps using it unchanged. While a bot waits for the floor (speaker but
no session yet) the old "<bot> is working…" line shows.

**Stop.** Stop posts `/sessions/{id}/stop`. A stopped turn leaves no post,
so the screen then shows "You stopped <bot>." under the posts until the room
next changes. Stop ends the turn in progress only: a bot already waiting for
the floor still takes its turn, and can be stopped in turn.

**Approval card.** It comes from the live view (the stream's own approval
request and decision). Before the stream has caught up, the card falls back
to the approvals list, filtered to pending ones for the room's session. A
decided approval never shows as waiting.

**Reply.** Each bot post has a Reply button. It puts a bar above the
composer, "Replying to <bot>: <first line>", with a close button; the post
is sent with `reply_to`. A post that is a reply shows one muted line above
it, "Replying to <author>: <first line>" ("you" for the owner's posts; "an
earlier post" when the post is not in the conversation shown). Posting or
switching conversation clears the bar.

**Question forms.** A bot post's text is drawn with the chat's form
renderer. Send posts the chat's answer text with `reply_to` the form's
post, so that bot answers. A form counts as answered only by a post of the
owner's that replies to the form's post and starts with the chat's answer
heading for that form's id (`Form answers (<id>):`); an ordinary reply to
the post does not lock the form. A form can be filled in when it is not
answered and no bot is working. Once answered, the card shows the answer
line as in a chat. Known limit: an answer that contains `@<member id>` is
answered by that member instead, by the computer's rule 1.

**Nobody will answer.** A pure function, `answerers(room, text, replyTo)`,
copies the computer's four rules above and returns the bots that will
answer. It then drops any bot the computer would skip: one that is not a
member, is not in the phone's bot list, or is closed. Until the bot list has
loaded no line shows. When the draft has text and the list is empty, a line shows above
the composer: "No bot will answer this. Mention one with @." The Post button
still works: a note to the room is allowed. The existing mention chips stay.

**Routed files.** The phone already draws `attachments` on bot posts with
Open, Share and Save. For a lead post whose text starts with
`Files from our chat:` and that has attachments, each `Attached:` line
whose name equals an attachment's title is left out of the shown text, so a
file shows once. A line with no matching attachment stays as text.

## Constraints

- No new packages on the phone. No new API routes on the computer.
- A post is always `author: 'user'`.
- The phone's rules live in pure functions in `src/lib/rooms.ts` with tests;
  screens hold no rule.
- Computer: offline tests only; `HTTP_FAILURES` rule and the other
  `AGENTS.md` invariants apply.
- Old computers (before the harness change) must still work with the new
  phone: routed files simply stay text there, and a stop still starts the
  lead.

## Left to the builder

- Names and layout of the new components and the hook that follows a turn.
- How the Stop note is cleared.
- Exact spacing and icons, following the chat thread.

## Not verified by this work

Rooms have only run against a stand-in on the emulator. A real room turn
needs a model on the computer, so the on-phone checks (stream, Stop, reply,
form, routed file) are listed in `AGENTS.md` for the owner to run.

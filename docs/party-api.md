# Party protocol

A single Node 24 process owns the SQLite file. The public page polls GET /api/room. The laptop polls GET /api/host. Each POST to the same endpoint returns a fresh view. A local host connection is distinct from a guest session. Guest devices get an opaque session cookie, even before joining. Only the HTTP layer knows cookies. The host never sees private answers before reveal.

## Store interface

In party/store.mjs export openStore(filename, cards), where cards is an array of seed objects, real first, then demo. Return synchronous methods view(actor), act(actor, command), close(). An actor is a guest session string or null for the host. The transport resolves route, cookie, and host permissions. On errors throw Error with .status set to 400, 403, 409, or 422, and safe public .message. Database errors stay private.

A seed has id, title, headline, date, bouts. Each bout has id, a and b as full names, division, section, and rounds. Store immutable copies of the seed for a fresh rehearsal. Begin with the first real bout. A room has a unique id per run of an event. The real room and the current rehearsal keep their own player lists and progress. Switching events resumes that room. A fresh demo creates a new room without deleting the last one.

## View

The following is the complete shared shape. Null denotes absence. Arrays use chronological order.

```js
{
  version, // monotone integer across all rooms
  roomId, event: {id, title, headline, date},
  bouts: [{id,a,b,division,section,rounds}], boutId,
  phase: 'picks' | 'scoring' | 'revealed',
  round: 0 | 1 | 2 | 3 | 4 | 5,
  me: null | {id, name, pick, scores},
  players: [{id, name, picked: boolean, scored: boolean}],
  history: [{
    boutId, completed, result: null | Result,
    cards: [{id, name, pick, scores}]
  }]
}
```

Players have public random IDs distinct from sessions. Scores is an array of round scores or null, indexed by round minus one, truncated at round for me and completed for history. Pick is null or {side:'a'|'b', method:null|'ko'|'sub'|'dec', round:null|integer}. A finish round may stand alone. A decision cannot specify a round. A score is {a,b,da,db}, with a and b the original points, 10 to 10, 10 to 9, 10 to 8, or 10 to 7 either way, and da and db integer deductions of 0 to 3. The effective score is a minus da against b minus db. The host always has me null. Only revealed bouts are in history, including the current one when revealed. Freeze participants at reveal. Nonmembers on /api/room see no players or history. Do not return the score itself as a submission flag.

Result is {winner:'a'|'b'|'draw'|'nc', method:'dec'|'ko'|'sub'|'dq'|null, round:integer|null, judges:[{name,a,b}]}. For a winner choose a method. For a finish include the round. A draw and a no contest have null method and round. Judges are optional total cards for decisions or draws only, up to three. No scores are inferred from the official winner. Official results are only attached to history, never to the bout list.

## Commands

Every command includes type, roomId, boutId, and a unique op string of 16 to 80 URL-safe characters. Retries of an applied op by that actor return the current view without repeating the action. Reject stale room or bout IDs. A command is durable when act returns. Serialize validation and commit. Version increases with each new command.

Guest actions are join {name}, pick {pick}, score {round,score}. Trim and validate names of 1 to 22 characters. Case-insensitive unique in the room. Rejoining under the same session is safe. Allow late joins in any phase. Allow replacing one's own picks only in picks, and one's current round score only in scoring for that exact round.

Host actions follow.

- lock starts scoring at round 1.
- nextRound {round} locks that exact current round and advances by one.
- reveal {round,completed} locks scoring and publishes through the indicated number of completed rounds. Require round equals current. Allow completed between 0 and current inclusive for early finishes. Never reveal twice.
- result {target,result} adds or corrects an official result for a revealed target bout. Null clears the label. For a finish, update completed to finish round minus one. A decision requires all rounds opened and sets completed to scheduled rounds. Draw and no contest preserve completed. No inferred scores.
- advance {target} changes the current bout to an unrevealed ID when the current bout is revealed or still in picks. Retain picks keyed to their original bout.
- card {bouts} edits the ordered list. Each existing ID must keep its fighters, in the same orientation. Use a new ID on a replacement. Omission removes a pending bout. Preserve the current and all revealed bouts. Protect revealed and scoring bout details. Reject a round count edit that invalidates a pick. Require unique safe slugs, 1 to 30 bouts, nonempty short names and division, one of Early prelims, Prelims, Main card, and rounds 1 to 5. Never recycle removed IDs. Keep all picks private.
- switch {eventId,fresh} switches to ufc335 or demo. Only demo allows fresh true. No real progress is lost.

The HTTP layer adds joinUrl for the host. It never serializes the raw store. A guest who loses Wi-Fi queues commands on that device with their original IDs and round. Late arrivals at a lock get a visible refusal.

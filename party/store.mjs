import { createHash, randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'

function requireThat(valid, message, status = 422) {
  if (!valid) throw Object.assign(new Error(message), { status })
}

function integer(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max
}

function text(value, max, label) {
  const clean = typeof value === 'string' ? value.normalize('NFC').trim() : ''
  requireThat(
    clean &&
      [...clean].length <= max &&
      !/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\p{Bidi_Control}]/u.test(clean) &&
      /[^\s\p{Cf}\p{Mn}]/u.test(clean),
    `Enter a valid ${label} up to ${max} characters.`,
  )
  return clean
}

function readPick({ side, method = null, round = null }, rounds) {
  requireThat(side === 'a' || side === 'b', 'Choose a fighter.')
  requireThat([null, 'ko', 'sub', 'dec'].includes(method), 'Choose a valid method.')
  requireThat(
    round === null || (method !== 'dec' && integer(round, 1, rounds)),
    'Check your finish round.',
  )
  return { side, method, round }
}

function readScore({ a, b, da, db }) {
  requireThat(
    integer(a, 7, 10) && integer(b, 7, 10) && Math.max(a, b) === 10,
    'Choose a valid score before deductions.',
  )
  requireThat(integer(da, 0, 3) && integer(db, 0, 3), 'Check the point deductions.')
  return { a, b, da, db }
}

function readBout({ id, a, b, section, division, rounds }) {
  requireThat(
    typeof id === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(id),
    'Use a valid bout ID.',
  )
  requireThat(['Early prelims', 'Prelims', 'Main card'].includes(section), 'Choose a card section.')
  requireThat(integer(rounds, 1, 5), 'Enter one to five rounds.')
  const red = text(a, 60, 'fighter name')
  const blue = text(b, 60, 'fighter name')
  requireThat(red.toLowerCase() !== blue.toLowerCase(), 'Choose two different fighters.')
  return { id, a: red, b: blue, section, division: text(division, 60, 'division'), rounds }
}

function editCard(room, bouts) {
  requireThat(Array.isArray(bouts) && integer(bouts.length, 1, 30), 'Enter one to 30 bouts.')
  const next = bouts.map((item) => readBout(item ?? {}))
  const ids = new Set(next.map((item) => item.id))
  requireThat(ids.size === next.length, 'Each bout needs a unique ID.')
  requireThat(!room.retired.some((id) => ids.has(id)), 'A replacement needs a new bout ID.', 409)
  for (const before of room.bouts) {
    const id = before.id
    const after = next.find((item) => item.id === id)
    const started =
      (room.boutId === id && room.round > 0) || room.history.some((item) => item.boutId === id)
    if (!after) {
      requireThat(!started && room.boutId !== id, 'Keep the current and revealed bouts.', 409)
      room.retired.push(id)
      continue
    }
    requireThat(
      before.a === after.a && before.b === after.b,
      'Give a replacement matchup a new ID.',
      409,
    )
    if (started) {
      requireThat(
        before.rounds === after.rounds &&
          before.section === after.section &&
          before.division === after.division,
        'This bout has already started.',
        409,
      )
    }
    requireThat(
      !room.players.some((p) => entry(p, id)?.pick?.round > after.rounds),
      'That change would invalidate a saved pick.',
      409,
    )
  }
  room.bouts = next
}

function setResult(room, { target, result }) {
  const reveal = room.history.find((item) => item.boutId === target)
  requireThat(reveal, 'Reveal this bout first.', 409)
  if (result === null) {
    reveal.result = null
    return
  }
  const { rounds } = room.bouts.find((item) => item.id === target)
  const { winner, method = null, round = null, judges = [] } = result ?? {}
  if (winner === 'draw' || winner === 'nc') {
    requireThat(method === null && round === null, 'Remove the method and finish round.')
  } else {
    requireThat(winner === 'a' || winner === 'b', 'Choose an official winner.')
    if (method === 'dec') {
      requireThat(round === null, 'A decision has no finish round.')
      requireThat(reveal.opened === rounds, 'A decision requires all rounds to have opened.', 409)
      reveal.completed = rounds
    } else {
      requireThat(['ko', 'sub', 'dq'].includes(method), 'Choose a valid finish method.')
      requireThat(integer(round, 1, rounds), 'Check the finish round.')
    }
  }
  const allowJudges = winner === 'draw' || method === 'dec'
  requireThat(
    Array.isArray(judges) && judges.length <= (allowJudges ? 3 : 0),
    'Only include up to three cards for a draw or decision.',
  )
  const totals = judges.map((judge) => {
    const { name, a, b } = judge ?? {}
    requireThat(
      integer(a, 1, rounds * 10) && integer(b, 1, rounds * 10),
      'Check the totals on each official card.',
    )
    return { name: text(name, 40, 'judge name'), a, b }
  })
  if (totals.length === 3) {
    const a = totals.filter((j) => j.a > j.b).length
    const b = totals.filter((j) => j.b > j.a).length
    const majority = a >= 2 ? 'a' : b >= 2 ? 'b' : 'draw'
    requireThat(
      winner === majority,
      'The three judges’ totals disagree with this result. Check both corners.',
    )
  }
  reveal.result = { winner, method, round, judges: totals }
}

function freshRoom({ id, title, headline, date, bouts }) {
  return {
    roomId: randomUUID(),
    event: { id, title, headline, date },
    bouts,
    boutId: bouts[0].id,
    retired: [],
    round: 0,
    players: [],
    history: [],
  }
}

function phase(room) {
  if (room.history.some((entry) => entry.boutId === room.boutId)) return 'revealed'
  return room.round === 0 ? 'picks' : 'scoring'
}

function entry(player, boutId) {
  return player.entries.find((item) => item.boutId === boutId)
}

function card(player, boutId, rounds) {
  const answer = entry(player, boutId)
  return {
    id: player.id,
    name: player.name,
    pick: answer?.pick ?? null,
    scores: Array.from({ length: rounds }, (_, i) => answer?.scores[i] ?? null),
  }
}

function project(room, version, actor) {
  const { roomId, event, bouts, boutId, round } = room
  const guest = room.players.find((player) => player.actor === actor)
  const canSeeRoom = actor === null || guest !== undefined
  const players = canSeeRoom
    ? room.players.map((player) => {
        const answer = entry(player, boutId)
        return {
          id: player.id,
          name: player.name,
          picked: Boolean(answer?.pick),
          scored: Boolean(answer?.scores[round - 1]),
        }
      })
    : []
  const history = canSeeRoom
    ? room.history.map(({ boutId, completed: atReveal, opened, result, count }) => {
        const completed = result?.round ? result.round - 1 : atReveal
        return {
          boutId,
          completed,
          opened,
          result,
          cards: room.players.slice(0, count).map((player) => card(player, boutId, completed)),
        }
      })
    : []
  return {
    version,
    roomId,
    event,
    bouts,
    boutId,
    phase: phase(room),
    round,
    me: guest ? card(guest, boutId, round) : null,
    players,
    history,
  }
}

function guestAction(room, actor, command) {
  const player = room.players.find((p) => p.actor === actor)
  if (command.type === 'join') {
    if (player) return
    const name = text(command.name, 22, 'nickname')
    requireThat(
      !room.players.some((p) => p.name.toLowerCase() === name.toLowerCase()),
      'That name is taken. Try another.',
      409,
    )
    room.players.push({ id: randomUUID(), actor, name, entries: [] })
    return
  }
  requireThat(player && ['pick', 'score'].includes(command.type), 'Guest action unavailable.', 403)
  let answer = entry(player, room.boutId)
  if (!answer) {
    answer = { boutId: room.boutId, pick: null, scores: [] }
    player.entries.push(answer)
  }
  if (command.type === 'pick') {
    requireThat(phase(room) === 'picks', 'Picks are locked.', 409)
    const bout = room.bouts.find((item) => item.id === room.boutId)
    answer.pick = readPick(command.pick ?? {}, bout.rounds)
  } else {
    requireThat(phase(room) === 'scoring' && room.round === command.round, 'That round is locked.', 409)
    answer.scores[room.round - 1] = readScore(command.score ?? {})
  }
}

function hostAction(room, command) {
  const current = phase(room)
  const { boutId, round } = room
  const bout = room.bouts.find((item) => item.id === boutId)
  switch (command.type) {
    case 'lock':
      requireThat(current === 'picks', 'Picks are already locked.', 409)
      room.round = 1
      break
    case 'nextRound':
      requireThat(
        current === 'scoring' && round === command.round && round < bout.rounds,
        'No next round available.',
        409,
      )
      room.round++
      break
    case 'reveal':
      requireThat(current === 'scoring' && round === command.round, 'That round is closed.', 409)
      requireThat(integer(command.completed, 0, round), 'Check the number of completed rounds.')
      room.history.push({
        boutId,
        opened: round,
        completed: command.completed,
        count: room.players.length,
        result: null,
      })
      break
    case 'advance':
      requireThat(current !== 'scoring', 'Reveal the current bout first.', 409)
      requireThat(
        room.bouts.some((item) => item.id === command.target) &&
          !room.history.some((item) => item.boutId === command.target),
        'Choose an upcoming bout.',
        409,
      )
      room.boutId = command.target
      room.round = 0
      break
    case 'card':
      editCard(room, command.bouts)
      break
    case 'result':
      setResult(room, command)
      break
    default:
      requireThat(false, 'Unknown host action.', 400)
  }
}

function identity(session) {
  if (session === null) return null
  requireThat(typeof session === 'string' && session.length, 'Missing session.', 403)
  return createHash('sha256').update(session).digest('hex')
}

export function openStore(filename, cards) {
  const seeds = structuredClone(cards)
  const db = new DatabaseSync(filename, { timeout: 5000 })
  db.exec(`
    PRAGMA synchronous = FULL;
    CREATE TABLE IF NOT EXISTS rooms (id TEXT PRIMARY KEY, event TEXT, data TEXT);
    CREATE TABLE IF NOT EXISTS active (id INTEGER PRIMARY KEY, room TEXT, version INTEGER);
    CREATE TABLE IF NOT EXISTS receipts (actor TEXT, op TEXT, PRIMARY KEY(actor, op));
  `)
  const read = db.prepare(
    'SELECT data, version FROM active JOIN rooms ON rooms.id = active.room WHERE active.id = 1',
  )
  const save = db.prepare(`INSERT INTO rooms VALUES (?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET data = excluded.data`)
  const select = db.prepare('INSERT OR REPLACE INTO active VALUES (1, ?, ?)')
  const receipt = db.prepare('INSERT OR IGNORE INTO receipts VALUES (?, ?)')
  const latest = db.prepare('SELECT data FROM rooms WHERE event = ? ORDER BY rowid DESC LIMIT 1')

  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      db.exec('COMMIT')
      return result
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK')
      throw error
    }
  }

  function persist(room, version) {
    save.run(room.roomId, room.event.id, JSON.stringify(room))
    select.run(room.roomId, version)
  }

  transaction(() => {
    if (!read.get()) persist(freshRoom(seeds[0]), 0)
  })

  function view(session) {
    const { data, version } = read.get()
    return project(JSON.parse(data), version, identity(session))
  }

  function switchRoom({ eventId, fresh = false }) {
    const seed = seeds.find((item) => item.id === eventId)
    requireThat(seed, 'Choose a known event.')
    requireThat(
      typeof fresh === 'boolean' && (!fresh || eventId === 'demo'),
      'Only the demo can start fresh.',
    )
    const previous = fresh ? null : latest.get(eventId)
    return previous ? JSON.parse(previous.data) : freshRoom(seed)
  }

  function act(session, command) {
    const actor = identity(session)
    requireThat(
      typeof command?.op === 'string' && /^[A-Za-z0-9_-]{16,80}$/.test(command.op),
      'Invalid submission ID.',
      400,
    )
    transaction(() => {
      if (!receipt.run(actor ?? 'host', command.op).changes) return
      const { data, version } = read.get()
      const room = JSON.parse(data)
      requireThat(
        command.roomId === room.roomId && command.boutId === room.boutId,
        'The room or bout changed. Check the current fight.',
        409,
      )
      if (actor === null && command.type === 'switch') {
        persist(switchRoom(command), version + 1)
        return
      }
      if (actor === null) hostAction(room, command)
      else guestAction(room, actor, command)
      persist(room, version + 1)
    })
    return view(session)
  }

  return { view, act, close: () => db.close() }
}

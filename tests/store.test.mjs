import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Worker } from 'node:worker_threads'
import { openStore } from '../party/store.mjs'

const first = {
  id: 'one',
  a: 'Alex Rivera',
  b: 'Ben Lee',
  section: 'Prelims',
  division: 'Lightweight',
  rounds: 3,
}
const last = { ...first, id: 'two', a: 'Ana Diaz', b: 'Ella Ray', section: 'Main card', rounds: 5 }
const real = { id: 'ufc335', title: 'Event', headline: 'Diaz vs Ray', date: 'Sun', bouts: [first, last] }
const seeds = [real, { ...real, id: 'demo', title: 'Demo', bouts: [last] }]
const host = null,
  sam = 'sam-secret',
  jo = 'jo-secret'
const pick = { side: 'a', method: 'sub', round: 2 }
const score = { a: 10, b: 8, da: 1, db: 0 }

function request({ roomId, boutId }, type, args = {}) {
  return { roomId, boutId, type, op: randomUUID(), ...args }
}

function setup(t, file = ':memory:') {
  const store = openStore(file, seeds)
  t.after(() => store.close())
  const send = (actor, type, args) => store.act(actor, request(store.view(actor), type, args))
  const run = (type, args) => send(host, type, args)
  const enter = (actor, name) => send(actor, 'join', { name })
  return { ...store, send, run, enter }
}

test('only owners can read their own pick and rounds before reveal', (t) => {
  const { view, enter, send, run } = setup(t)
  const mine = enter(sam, '  Sam ').me
  assert.equal(mine.name, 'Sam')
  assert.notEqual(mine.id, sam)
  assert.equal(enter(sam, 'Sam').players.length, 1)
  assert.throws(() => enter(jo, 'sAM'), { status: 409 })
  enter(jo, 'Jo')
  assert.deepEqual(send(sam, 'pick', { pick: { ...pick, extra: 'private' } }).me.pick, pick)
  run('lock')
  const saved = send(sam, 'score', { round: 1, score: { ...score, extra: 'private' } })
  assert.deepEqual(saved.me.scores, [score])
  assert.deepEqual(view(jo).me.scores, [null])
  for (const actor of [host, jo]) {
    const state = view(actor)
    assert.deepEqual(state.players[0], { id: mine.id, name: 'Sam', picked: true, scored: true })
    assert.deepEqual(state.history, [])
    assert.doesNotMatch(JSON.stringify(state), /sam-secret|jo-secret|"sub"|"da"/)
  }
  assert.equal(view(host).me, null)
  assert.deepEqual(view('outsider').players, [])
  assert.equal(view(mine.id).me, null)
  assert.throws(() => send(jo, 'reveal', { round: 1, completed: 1 }), { status: 403 })
  run('reveal', { round: 1, completed: 1 })
  assert.deepEqual(view(jo).history[0].cards[0], { ...mine, pick, scores: [score] })
  assert.deepEqual(view('outsider').history, [])
  const late = enter('new', 'Late')
  assert.equal(late.history[0].cards.length, 2)
  assert.equal(late.players.length, 3)
})

test('edits survive restart and duplicate submissions cannot undo a correction', (t) => {
  const temp = mkdtempDisposableSync(join(tmpdir(), 'split-store-'))
  const file = join(temp.path, 'party.sqlite')
  const before = openStore(file, seeds)
  const joinSam = request(before.view(sam), 'join', { name: 'Sam' })
  const joined = before.act(sam, joinSam)
  const firstPick = request(joined, 'pick', { pick })
  before.act(sam, firstPick)
  const revised = { side: 'b', method: null, round: null }
  before.act(sam, request(joined, 'pick', { pick: revised }))
  const lock = request(joined, 'lock')
  before.act(host, lock)
  const attempt = request(joined, 'score', { round: 1, score })
  before.act(sam, attempt)
  const replacement = { a: 9, b: 10, da: 0, db: 0 }
  const saved = before.act(sam, request(joined, 'score', { round: 1, score: replacement }))
  before.close()
  const { act, view, run, send } = setup(t, file)
  t.after(temp.remove)
  assert.deepEqual(view(sam), saved)
  assert.equal(act(host, lock).version, saved.version)
  for (const replay of [joinSam, firstPick, attempt]) assert.deepEqual(act(sam, replay), saved)
  assert.deepEqual(saved.me.pick, revised)
  assert.deepEqual(saved.me.scores, [replacement])
  assert.throws(() => send(sam, 'pick', { pick }), { status: 409 })
  run('nextRound', { round: 1 })
  assert.throws(() => run('nextRound', { round: 1 }), { status: 409 })
  assert.throws(() => send(sam, 'score', { round: 1, score }), { status: 409 })
  assert.throws(() => run('advance', { target: last.id }), { status: 409 })
  assert.deepEqual(view(sam).me.scores, [replacement, null])
})

test('eight concurrent guest saves are durable across SQLite connections', async (t) => {
  const temp = mkdtempDisposableSync(join(tmpdir(), 'split-store-'))
  const file = join(temp.path, 'party.sqlite')
  const { enter, run } = setup(t, file)
  t.after(temp.remove)
  const guests = Array.from({ length: 8 }, (_, i) => 'guest-' + i)
  for (const actor of guests) enter(actor, actor)
  const locked = run('lock')
  const round = request(locked, 'score', { round: 1, score })
  const module = new URL('../party/store.mjs', import.meta.url).href
  const workers = guests.map(
    (actor) =>
      new Worker(
        `
    import { workerData, parentPort } from 'node:worker_threads';
    const { file, seeds, module, actor, round } = workerData;
    const { openStore } = await import(module);
    const db = openStore(file, seeds);
    parentPort.once('message', () => {
      db.act(actor, round);
      db.close();
    });
    parentPort.postMessage('ready');
  `,
        { eval: true, workerData: { actor, file, seeds, module, round } },
      ),
  )
  const waitFor = (event) =>
    Promise.all(
      workers.map(
        (worker) =>
          new Promise((resolve, reject) => {
            worker.once(event, resolve)
            worker.once('error', reject)
          }),
      ),
    )
  try {
    await waitFor('message')
    const exits = waitFor('exit')
    for (const worker of workers) worker.postMessage('save')
    assert.deepEqual(await exits, Array(8).fill(0))
  } finally {
    await Promise.all(workers.map((worker) => worker.terminate()))
  }
  const { history, version } = run('reveal', { round: 1, completed: 1 })
  assert.equal(version, locked.version + 9)
  assert.deepEqual(
    history[0].cards.map((card) => card.scores),
    guests.map(() => [score]),
  )
})

test('early finishes omit the unfinished round and keep missing scores missing', (t) => {
  const { view, enter, run, send } = setup(t)
  enter(sam, 'Sam')
  run('lock')
  send(sam, 'score', { round: 1, score })
  run('nextRound', { round: 1 })
  enter(jo, 'Jo')
  send(jo, 'score', { round: 2, score })
  assert.throws(() => run('reveal', { round: 1, completed: 1 }), { status: 409 })
  const { history } = run('reveal', { round: 2, completed: 1 })
  assert.deepEqual(
    history[0].cards.map((c) => c.scores),
    [[score], [null]],
  )
  assert.equal(history[0].result, null)
  assert.throws(() => run('reveal', { round: 2, completed: 1 }), { status: 409 })
  assert.throws(() => send(jo, 'score', { round: 2, score }), { status: 409 })
  const finish = { winner: 'b', method: 'ko', round: 2, judges: [] }
  run('result', { target: first.id, result: finish })
  assert.deepEqual(view(sam).history[0].result, finish)
  run('advance', { target: last.id })
  assert.deepEqual(view(jo).me.scores, [])
  assert.equal(view(jo).me.pick, null)
  assert.throws(() => run('advance', { target: first.id }), { status: 409 })
  const corrected = run('result', { target: first.id, result: { ...finish, method: 'sub', round: 1 } })
  assert.equal(corrected.history[0].completed, 0)
  assert.deepEqual(
    corrected.history[0].cards.map((c) => c.scores),
    [[], []],
  )
  assert.throws(
    () => run('result', { target: first.id, result: { ...finish, method: 'dec', round: null } }),
    { status: 409 },
  )
  assert.throws(() => run('result', { target: last.id, result: finish }), { status: 409 })
})

test('a decision, draw, no contest or removed result never fabricates a score', (t) => {
  const { run, enter, view } = setup(t)
  enter(sam, 'Sam')
  run('lock')
  run('nextRound', { round: 1 })
  run('nextRound', { round: 2 })
  assert.throws(() => run('nextRound', { round: 3 }), { status: 409 })
  run('reveal', { round: 3, completed: 2 })
  const publish = (result) => run('result', { target: first.id, result })
  const judges = [{ name: 'Judge 1', a: 29, b: 28 }]
  const decision = { winner: 'a', method: 'dec', round: null, judges }
  const draw = { winner: 'draw', method: null, round: null, judges: [] }
  const nc = { ...draw, winner: 'nc' }
  for (const result of [decision, draw, nc, null]) {
    publish(result)
    const [revealed] = view(sam).history
    assert.deepEqual(revealed.result, result)
    assert.equal(revealed.completed, 3)
    assert.deepEqual(revealed.cards[0].scores, [null, null, null])
  }
  for (const invalid of [
    { ...decision, winner: 'draw' },
    { ...decision, round: 3 },
    { ...nc, judges },
    { ...decision, judges: Array(4).fill(judges[0]) },
    { ...decision, judges: [{ name: 'Judge', a: 32, b: 29 }] },
    { ...decision, method: 'dq', round: 1 },
    { ...decision, judges: [null] },
    { ...decision, method: 'ko', judges: [], round: 4 },
  ])
    assert.throws(() => publish(invalid), { status: 422 })
  assert.equal(view(sam).history[0].result, null)
})

test('removing or correcting a finish restores completed cards and rejects contradictory judges', (t) => {
  const { run, send, enter } = setup(t)
  enter(sam, 'Sam')
  run('lock')
  for (const round of [1, 2, 3]) {
    send(sam, 'score', { round, score })
    if (round < 3) run('nextRound', { round })
  }
  run('reveal', { round: 3, completed: 3 })
  const publish = (result) => run('result', { target: first.id, result }).history[0]
  for (const correction of [null, { winner: 'draw' }, { winner: 'nc' }]) {
    assert.equal(publish({ winner: 'b', method: 'ko', round: 1 }).completed, 0)
    const restored = publish(correction)
    assert.equal(restored.completed, 3)
    assert.deepEqual(restored.cards[0].scores, [score, score, score])
  }
  const judges = [1, 2, 3].map((n) => ({ name: 'Judge ' + n, a: 28, b: 29 }))
  assert.throws(() => publish({ winner: 'a', method: 'dec', judges }), { status: 422 })
  assert.equal(publish({ winner: 'b', method: 'dec', judges }).result.winner, 'b')
})

test('reordering keeps picks with a matchup and replacement never inherits them', (t) => {
  const { run, send, enter, view, act } = setup(t)
  const original = enter(sam, 'Sam')
  send(sam, 'pick', { pick })
  const edit = (bouts) => run('card', { bouts })
  const moved = { ...first, rounds: 5, section: 'Main card' }
  assert.deepEqual(edit([last, moved]).bouts, [last, moved])
  assert.deepEqual(view(sam).me.pick, pick)
  assert.throws(() => edit([last, { ...first, rounds: 1 }]), { status: 409 })
  assert.throws(() => edit([last, { ...first, b: 'New Fighter' }]), { status: 409 })
  assert.throws(() => edit([last]), { status: 409 })
  run('advance', { target: last.id })
  assert.throws(() => act(sam, request(original, 'pick', { pick })), { status: 409 })
  assert.equal(view(sam).me.pick, null)
  const replacement = { ...first, id: 'replacement', b: 'New Fighter' }
  edit([replacement, last])
  assert.throws(() => edit([first, last]), { status: 409 })
  run('advance', { target: replacement.id })
  assert.equal(view(sam).me.pick, null)
  run('lock')
  assert.throws(() => edit([{ ...replacement, rounds: 5 }, last]), { status: 409 })
  run('reveal', { round: 1, completed: 0 })
  run('advance', { target: last.id })
  assert.throws(() => edit([last]), { status: 409 })
  assert.throws(() => edit([{ ...replacement, division: 'New' }, last]), { status: 409 })
  assert.equal(view(sam).history[0].cards[0].pick, null)
})

test('switching preserves real scores, separates sessions and retires old rehearsal commands', (t) => {
  const { run, enter, view, send, act } = setup(t)
  enter(sam, 'Sam')
  run('lock')
  const realProgress = send(sam, 'score', { round: 1, score })
  const demo = run('switch', { eventId: 'demo', fresh: false })
  assert.equal(view(sam).me, null)
  assert.equal(demo.boutId, last.id)
  assert.notEqual(demo.roomId, realProgress.roomId)
  const demoPlayer = enter(sam, 'Demo player')
  run('card', { bouts: [{ ...last, rounds: 1 }] })
  assert.throws(() => run('switch', { eventId: 'ufc335', fresh: true }), { status: 422 })
  run('switch', { eventId: 'ufc335', fresh: false })
  assert.deepEqual(view(sam).me, realProgress.me)
  run('switch', { eventId: 'demo', fresh: false })
  assert.deepEqual(view(sam).me, demoPlayer.me)
  const reset = request(demo, 'switch', { eventId: 'demo', fresh: true })
  const fresh = act(host, reset)
  assert.deepEqual(act(host, reset), fresh)
  assert.notEqual(fresh.roomId, demo.roomId)
  assert.deepEqual(fresh.bouts, [last])
  assert.deepEqual(fresh.players, [])
  assert.throws(() => act(sam, request(demo, 'join', { name: 'Stale' })), { status: 409 })
  assert.equal(view(sam).me, null)
})

test('bad data, roles, and stale submissions do not commit or consume operation IDs', (t) => {
  const { run, send, enter, act, view } = setup(t)
  const initial = view(host)
  assert.throws(() => act(sam, null), { status: 400 })
  assert.throws(() => act(sam, request(initial, 'join', { op: '', name: 'Sam' })), { status: 400 })
  assert.throws(() => send(sam, 'pick', { pick }), { status: 403 })
  for (const name of ['   ', '\u200b', 'a'.repeat(23), null, 12, 'two\nlines', 'two\u2028lines']) {
    assert.throws(() => enter(sam, name), { status: 422 })
  }
  for (const bouts of [
    [],
    [first, first],
    [{ ...first, id: '../' }],
    [null],
    [{ ...first, rounds: 6 }],
    [{ ...first, section: 'Invalid' }],
    [{ ...first, a: ' ' }],
    [{ ...first, division: '' }],
  ]) {
    assert.throws(() => run('card', { bouts }), { status: 422 })
  }
  assert.deepEqual(view(host), initial)
  enter(sam, 'Sam')
  for (const type of ['lock', 'nextRound', 'reveal', 'switch', 'advance', 'card', 'result']) {
    assert.throws(() => send(sam, type), { status: 403 })
  }
  for (const invalid of [
    null,
    { ...pick, side: 'both' },
    { ...pick, round: 4 },
    { ...pick, method: 'dec' },
  ]) {
    assert.throws(() => send(sam, 'pick', { pick: invalid }), { status: 422 })
  }
  const early = request(initial, 'score', { round: 1, score })
  assert.throws(() => act(sam, early), { status: 409 })
  run('lock')
  for (const invalid of [
    null,
    { ...score, a: 9 },
    { ...score, b: 6 },
    { ...score, db: 4 },
    { ...score, da: 1.2 },
  ]) {
    assert.throws(() => send(sam, 'score', { round: 1, score: invalid }), { status: 422 })
  }
  assert.deepEqual(act(sam, early).me.scores, [score])
})

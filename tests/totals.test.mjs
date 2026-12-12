import test from 'node:test'
import assert from 'node:assert/strict'
import { agreement, points, split, standings, total } from '../party/public/totals.mjs'

const left = { a: 10, b: 9, da: 0, db: 0 }
const right = { a: 9, b: 10, da: 0, db: 0 }
const even = { a: 10, b: 9, da: 1, db: 0 }
const decision = { winner: 'a', method: 'dec', round: null, judges: [] }
const draw = { winner: 'draw', method: null, round: null, judges: [] }
const nc = { ...draw, winner: 'nc' }
const ko = { winner: 'b', method: 'ko', round: 2, judges: [] }
const bout = { id: 'rivera-lee', rounds: 3 }

function card(name, scores, side = null, method = null, round = null) {
  return { id: name.toLowerCase(), name, scores, pick: side ? { side, method, round } : null }
}

function reveal(result, cards, completed = 3) {
  return { boutId: bout.id, result, cards, completed }
}

test('each deduction affects the correct fighter and a skipped round adds no points', () => {
  assert.equal(points(null), null)
  assert.deepEqual(points(even), [9, 9])
  assert.deepEqual(points({ a: 7, b: 10, da: 2, db: 3 }), [5, 7])
  assert.deepEqual(total([left, null, even, right]), { a: 28, b: 28, count: 3 })
  assert.deepEqual(total([]), { a: 0, b: 0, count: 0 })
})

test('a reveal before the official decision counts complete cards and identifies missing rounds', () => {
  const cards = [
    card('Al', [left, left, right]),
    card('Bo', [right, right, left]),
    card('Cam', [right, even, left]),
    card('Dee', [left, null, left]),
    card('Eli', [right]),
    card('Fin', [null, null, null]),
    card('Gia', [even, even, left]),
    card('Hal', [left, right, right]),
  ]
  assert.deepEqual(split(bout, reveal(null, cards)), {
    a: 2,
    b: 2,
    draw: 1,
    missing: 3,
    kind: 'decision',
  })
})

test('stoppages only show earlier rounds and no contest never produces a decision', () => {
  const cards = [card('Al', [left, right, right]), card('Bo', [null, left, left])]
  const partial = { a: 1, b: 0, draw: 0, missing: 1, kind: 'partial' }
  assert.deepEqual(split(bout, reveal(ko, cards, 1)), partial)
  assert.deepEqual(split(bout, reveal(null, cards, 1)), partial)
  assert.deepEqual(split(bout, reveal(nc, cards)), { a: 0, b: 1, draw: 0, missing: 1, kind: 'partial' })
  assert.deepEqual(split(bout, reveal({ ...ko, round: 1 }, cards, 0)), {
    a: 0,
    b: 0,
    draw: 0,
    missing: 0,
    kind: 'empty',
  })
})

test('standings count the winner once and optional details separately, including round-only picks', () => {
  const cards = [
    card('Zoe', [left], 'b', 'ko', 2),
    card('Cal', [left], 'a', 'ko', 2),
    card('Ali', [right], 'b', null, 2),
    card('Bea', [left]),
  ]
  const history = [reveal(ko, cards, 1), reveal(decision, [card('Zoe', [], 'a', 'dec')])]
  for (const result of [draw, nc, null]) history.push(reveal(result, cards))
  assert.deepEqual(standings(history), [
    { id: 'zoe', name: 'Zoe', correct: 2, attempts: 2, methods: 2, rounds: 1 },
    { id: 'ali', name: 'Ali', correct: 1, attempts: 1, methods: 0, rounds: 1 },
    { id: 'bea', name: 'Bea', correct: 0, attempts: 0, methods: 0, rounds: 0 },
    { id: 'cal', name: 'Cal', correct: 0, attempts: 1, methods: 0, rounds: 0 },
  ])
})

test('agreement compares scored outcomes independently of picks and ignores incomplete cards', () => {
  const cards = [
    card('Ali', [even, right, left], 'a'),
    card('Bea', [left, left, right], 'b'),
    card('Cal', [null, right, left]),
  ]
  const history = [reveal(decision, cards), reveal(draw, cards), reveal(decision, cards)]
  assert.deepEqual(agreement(history, [bout]), [
    { id: 'ali', name: 'Ali', same: 1, compared: 3 },
    { id: 'bea', name: 'Bea', same: 2, compared: 3 },
  ])
  assert.deepEqual(agreement([reveal(decision, cards)]), [
    { id: 'ali', name: 'Ali', same: 0, compared: 1 },
    { id: 'bea', name: 'Bea', same: 1, compared: 1 },
  ])
})

test('a finish, a pending result, a no contest and a technical draw add no agreement', () => {
  const cards = [card('Alex', [even, even, even])]
  const history = [reveal(ko, cards, 1), reveal(null, cards), reveal(nc, cards), reveal(draw, cards, 2)]
  assert.deepEqual(agreement(history, [bout]), [])
})

test('a corrected result replaces the old outcome without carrying points or agreement forward', () => {
  const cards = [card('Alex', [left, right, right], 'a', 'dec')]
  const entry = reveal(decision, cards)
  assert.equal(standings([entry])[0].correct, 1)
  assert.equal(agreement([entry], [bout])[0].same, 0)
  entry.result = { ...decision, winner: 'b' }
  assert.equal(standings([entry])[0].correct, 0)
  assert.equal(agreement([entry], [bout])[0].same, 1)
  entry.result = nc
  assert.equal(standings([entry])[0].attempts, 0)
  assert.deepEqual(agreement([entry], [bout]), [])
})

test('a scheduled one-round draw and an early draw have separate treatment in the same room', () => {
  const cards = [card('Alex', [even])]
  const opener = { id: 'demo', rounds: 1 }
  const full = { ...reveal(draw, cards, 1), boutId: opener.id }
  const partial = reveal(draw, cards, 1)
  assert.equal(split(opener, full).kind, 'decision')
  assert.equal(split(bout, partial).kind, 'partial')
  assert.deepEqual(agreement([full, partial], [bout, opener]), [
    { id: 'alex', name: 'Alex', same: 1, compared: 1 },
  ])
})

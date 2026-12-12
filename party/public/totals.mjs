export function points(score) {
  return score ? [score.a - score.da, score.b - score.db] : null
}

export function total(scores) {
  const sums = { a: 0, b: 0, count: 0 }
  for (const score of scores) {
    const pair = points(score)
    if (!pair) continue
    sums.a += pair[0]
    sums.b += pair[1]
    sums.count++
  }
  return sums
}

function outcome(card, completed) {
  const { a, b, count } = total(card.scores.slice(0, completed))
  if (count !== completed) return 'missing'
  if (a === b) return 'draw'
  return a > b ? 'a' : 'b'
}

function isFullCard(rounds, { completed, result }) {
  return (
    completed > 0 &&
    completed === rounds &&
    (!result || result.method === 'dec' || result.winner === 'draw')
  )
}

export function split(bout, entry) {
  const counts = { a: 0, b: 0, draw: 0, missing: 0, kind: 'empty' }
  if (!entry.completed) return counts
  counts.kind = isFullCard(bout.rounds, entry) ? 'decision' : 'partial'
  for (const card of entry.cards) counts[outcome(card, entry.completed)]++
  return counts
}

export function standings(history) {
  const players = new Map()
  for (const { cards, result } of history) {
    for (const { id, name, pick } of cards) {
      if (!players.has(id)) players.set(id, { id, name, correct: 0, attempts: 0, methods: 0, rounds: 0 })
      if (!pick || !['a', 'b'].includes(result?.winner)) continue
      const player = players.get(id)
      player.attempts++
      if (pick.side !== result.winner) continue
      player.correct++
      if (pick.method && pick.method === result.method) player.methods++
      if (pick.round && pick.round === result.round) player.rounds++
    }
  }
  return [...players.values()].sort((x, y) => y.correct - x.correct || x.name.localeCompare(y.name))
}

export function agreement(history, bouts = []) {
  const players = new Map()
  for (const entry of history) {
    const { result, completed } = entry
    if (!result) continue
    const scheduled = bouts.find((bout) => bout.id === entry.boutId)?.rounds ?? entry.rounds
    const rounds = scheduled ?? (result.method === 'dec' ? completed : null)
    if (!isFullCard(rounds, entry)) continue
    for (const card of entry.cards) {
      const side = outcome(card, completed)
      if (side === 'missing') continue
      const { id, name } = card
      if (!players.has(id)) players.set(id, { id, name, same: 0, compared: 0 })
      const player = players.get(id)
      player.compared++
      if (side === result.winner) player.same++
    }
  }
  return [...players.values()].sort((x, y) => x.name.localeCompare(y.name))
}

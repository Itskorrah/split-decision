import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startParty, privateNetworks } from '../party/server.mjs'

function browser(url, host = false) {
  let cookie
  return async (body, status = 200) => {
    const h = { origin: url, 'content-type': 'application/json', connection: 'close' }
    if (cookie) h.cookie = cookie
    const res = await fetch(url + (host ? '/api/host' : '/api/room'), {
      method: body ? 'POST' : 'GET',
      headers: h,
      body: body && JSON.stringify(body),
    })
    if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0]
    const json = await res.json()
    assert.equal(res.status, status, JSON.stringify(json).slice(0, 160))
    return json
  }
}

function command(view, type, payload = {}) {
  return { op: randomUUID(), type, roomId: view.roomId, boutId: view.boutId, ...payload }
}

test('eight independent phones pick and score, reconnect, reveal, then advance without leaking answers', async (t) => {
  const temp = mkdtempDisposableSync(join(tmpdir(), 'split-test-'))
  const options = { filename: join(temp.path, 'party.sqlite'), address: null, port: 0 }
  let server = await startParty(options)
  t.after(async () => {
    await server.close()
    temp.remove()
  })
  const host = browser(server.local, true)
  const guests = Array.from({ length: 8 }, () => browser(server.local))
  const initial = await host()
  const demo = await host(command(initial, 'switch', { eventId: 'demo', fresh: true }))
  await Promise.all(guests.map((g) => g()))
  await Promise.all(guests.map((g, i) => g(command(demo, 'join', { name: 'Fan ' + i }))))
  const picks = await Promise.all(
    guests.map((g, i) =>
      g(
        command(demo, 'pick', {
          pick: { side: i < 6 ? 'b' : 'a', method: i === 1 ? 'sub' : null, round: null },
        }),
      ),
    ),
  )
  assert.equal(picks[1].me.pick.method, 'sub')
  const publicState = await guests[0]()
  assert.ok(publicState.players.every((p) => p.picked === true))
  assert.equal(publicState.players.length, 8)
  assert.deepEqual(publicState.history, [])
  for (const v of [publicState, await host()]) {
    const { me, ...visible } = v
    assert.doesNotMatch(JSON.stringify(visible), /"sub"|"pick"|"scores"/)
    for (const p of v.players)
      assert.deepEqual(Object.keys(p).sort(), ['id', 'name', 'picked', 'scored'])
  }
  await guests[0](command(demo, 'lock'), 403)
  const live = await host(command(demo, 'lock'))
  assert.equal(live.round, 1)
  await guests[0](command(live, 'pick', { pick: { side: 'a', method: null, round: null } }), 409)
  const commands = guests.map((_, i) =>
    command(live, 'score', { round: 1, score: { a: i < 5 ? 10 : 9, b: i < 5 ? 9 : 10, da: 0, db: 0 } }),
  )
  await Promise.all(guests.map((g, i) => g(commands[i])))
  const corrected = await guests[1](
    command(live, 'score', { round: 1, score: { a: 10, b: 8, da: 0, db: 0 } }),
  )
  assert.equal(corrected.me.scores[0].b, 8)
  assert.doesNotMatch(JSON.stringify(await guests[5]()), /"b":8/)
  const port = server.port
  await server.close()
  server = await startParty({ ...options, port })
  const restarted = await host()
  assert.equal(restarted.players.filter((p) => p.scored).length, 8)
  assert.equal((await guests[1](commands[1])).me.scores[0].b, 8)
  const revealed = await host(command(restarted, 'reveal', { round: 1, completed: 1 }))
  const late = browser(server.local)
  assert.deepEqual((await late()).history, [])
  await late(command(revealed, 'join', { name: 'Late mate' }))
  assert.equal((await late()).history[0].cards.length, 8)
  for (const g of guests) {
    const [entry] = (await g()).history
    assert.equal(entry.cards.filter((c) => c.scores[0].a === 10).length, 5)
    assert.equal(entry.cards.filter((c) => c.pick.side === 'b').length, 6)
    assert.equal(entry.result, null)
  }
  const next = await host(command(revealed, 'advance', { target: revealed.bouts[1].id }))
  assert.equal(next.phase, 'picks')
  assert.equal((await guests[0]()).me.pick, null)
  await guests[0](command(demo, 'score', { round: 1, score: { a: 10, b: 9, da: 0, db: 0 } }), 409)
  const first = await host(command(next, 'lock'))
  await guests[0](command(first, 'score', { round: 1, score: { a: 10, b: 9, da: 0, db: 0 } }))
  const second = await host(command(first, 'nextRound', { round: 1 }))
  const finish = await host(command(second, 'reveal', { round: 2, completed: 1 }))
  await host(
    command(finish, 'result', {
      target: finish.boutId,
      result: { winner: 'b', method: 'ko', round: 2, judges: [] },
    }),
  )
  const end = (await guests[0]()).history.find((e) => e.boutId === finish.boutId)
  assert.equal(end.completed, 1)
  assert.equal(end.result.round, 2)
  assert.equal(end.cards.filter((c) => c.scores[0]).length, 1)
})

test('host actions require a local origin and LAN requests never reach host controls', async (t) => {
  const network = privateNetworks()[0]
  const app = await startParty({ filename: ':memory:', port: 0, address: network?.address ?? null })
  t.after(() => app.close())
  assert.equal((await fetch(app.local + '/host')).status, 200)
  assert.equal(
    (
      await fetch(app.local + '/api/host', {
        method: 'POST',
        body: '{}',
        headers: { 'content-type': 'application/json', origin: 'https://unrelated.invalid' },
      })
    ).status,
    403,
  )
  assert.equal(
    (
      await fetch(app.local + '/api/host', {
        method: 'POST',
        body: '{}',
        headers: { origin: app.local },
      })
    ).status,
    415,
  )
  assert.equal((await fetch(app.local + '/store.mjs')).status, 404)
  assert.equal((await fetch(app.local + '/../ufc335.json')).status, 404)
  if (!network) {
    t.diagnostic('no private network on this machine')
    return
  }
  assert.equal((await browser(app.local, true)()).joinUrl, app.joinUrl)
  assert.match(await (await fetch(app.local + '/join.svg')).text(), /^<svg/)
  assert.equal((await fetch(app.joinUrl)).status, 200)
  for (const path of ['host', 'api/host', 'join.svg']) {
    assert.equal((await fetch(app.joinUrl + path)).status, 403)
  }
})

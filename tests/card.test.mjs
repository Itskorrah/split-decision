import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const card = JSON.parse(readFileSync(new URL('../party/ufc335.json', import.meta.url), 'utf8'))

test('UFC 335 follows the published running order, including the replacement and both five-round fights', () => {
  assert.equal(card.id, 'ufc335')
  assert.equal(card.title, 'UFC 335')
  assert.equal(card.headline, 'Oliveira vs Lopes')
  assert.equal(new Set(card.bouts.map((b) => b.id)).size, 13)
  for (const bout of card.bouts) assert.match(bout.id, /^[a-z0-9-]+$/)

  assert.deepEqual(
    card.bouts.map((b) => [b.a, b.b, b.section, b.rounds, b.division]),
    [
      ['Roque Conceição', 'Nilson Rojas', 'Early prelims', 3, 'Flyweight'],
      ['Angela Hill', 'Shanelle Dyer', 'Early prelims', 3, "Women's strawweight"],
      ['Malcolm Wellmaker', 'John Yannis', 'Early prelims', 3, 'Featherweight'],
      ['Jacqueline Cavalcanti', 'Michelle Montague', 'Early prelims', 3, "Women's bantamweight"],
      ['Quentin Pasley', 'Junior Tafa', 'Prelims', 3, 'Catchweight 222 lb'],
      ['Chris Gutierrez', 'Cody Haddon', 'Prelims', 3, 'Bantamweight'],
      ['Chase Hooper', 'Chris Padilla', 'Prelims', 3, 'Lightweight'],
      ['Kyler Phillips', 'Ethyn Ewing', 'Prelims', 3, 'Bantamweight'],
      ['Damian Pinas', 'Chris Ewert', 'Main card', 3, 'Light heavyweight'],
      ['King Green', 'Jared Gordon', 'Main card', 3, 'Catchweight 165 lb'],
      ['Brandon Moreno', 'Charles Johnson', 'Main card', 3, 'Flyweight'],
      ['Alex Pereira', 'Sergei Pavlovich', 'Main card', 5, 'Heavyweight'],
      ['Charles Oliveira', 'Diego Lopes', 'Main card', 5, 'Lightweight · BMF'],
    ],
  )
})

test('the card date and host guide match all three US broadcast starts in Sydney', () => {
  const guide = readFileSync(new URL('../docs/card.md', import.meta.url), 'utf8')
  const sectionNames = [...new Set(card.bouts.map((b) => b.section))]
  const sydney = new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Sydney',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZoneName: 'short',
  })
  for (const [index, hour] of [17, 19, 21].entries()) {
    const start = new Date(`2026-12-12T${hour}:00:00-05:00`)
    const p = Object.fromEntries(sydney.formatToParts(start).map(({ type, value }) => [type, value]))
    assert.equal(card.date, `${p.weekday} ${p.day} ${p.month} ${p.year}`)
    const local = `${p.hour}:${p.minute} ${p.dayPeriod.toLowerCase()} ${p.timeZoneName}`
    assert.ok(
      guide.includes(`| ${sectionNames[index]} | ${local} |`),
      `${sectionNames[index]} starts at ${local}`,
    )
  }
})

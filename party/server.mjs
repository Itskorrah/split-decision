import { createServer } from 'node:http'
import { networkInterfaces } from 'node:os'
import { randomBytes } from 'node:crypto'
import { extname } from 'node:path'
import { readFileSync, readdirSync } from 'node:fs'
import { once } from 'node:events'
import qrcode from './vendor/qrcode.mjs'
import { openStore } from './store.mjs'
import ufc from './ufc335.json' with { type: 'json' }
import demo from './demo.json' with { type: 'json' }

const mime = {
  '.css': 'text/css',
  '.mjs': 'text/javascript',
  '.woff2': 'font/woff2',
  '.html': 'text/html',
  '.svg': 'image/svg+xml',
}
const loopback = '127.0.0.1'
const isPrivate = (ip) => /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2[0-9]|3[01])\.)/.test(ip)
const numeric = (ip) => ip.split('.').reduce((n, byte) => (n << 8) + Number(byte), 0)

export function privateNetworks() {
  return Object.entries(networkInterfaces())
    .flatMap(([name, entries]) =>
      entries
        .filter((it) => it.family === 'IPv4' && !it.internal && isPrivate(it.address))
        .map(({ address, netmask }) => ({ name, address, netmask })),
    )
    .sort(
      (a, b) =>
        Number(!/^(Wi-?Fi|Ethernet|WLAN)/i.test(a.name)) -
        Number(!/^(Wi-?Fi|Ethernet|WLAN)/i.test(b.name)),
    )
}

function resources() {
  const files = new Map()
  const root = new URL('./public/', import.meta.url)
  for (const path of readdirSync(root, { recursive: true })) {
    const name = path.replaceAll('\\', '/')
    const type = mime[extname(path)]
    if (type) files.set('/' + name, { type, body: readFileSync(new URL(name, root)) })
  }
  return files
}

function guestToken(req, res) {
  const existing = req.headers.cookie?.match(/(?:^|;\s*)sd_party=([A-Za-z0-9_-]{43})(?:;|$)/)
  if (existing) return existing[1]
  const id = randomBytes(32).toString('base64url')
  res.setHeader('Set-Cookie', `sd_party=${id}; HttpOnly; Path=/; Max-Age=2592000; SameSite=Strict`)
  return id
}

async function bodyOf(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json')
    throw Object.assign(new Error('Expected JSON.'), { status: 415 })
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 65536) throw Object.assign(new Error('Request too large.'), { status: 413 })
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString())
  } catch {
    throw Object.assign(new Error('Invalid JSON.'), { status: 400 })
  }
}

function handler(options) {
  return async (req, res) => {
    const { store, files, network, joinUrl, qr } = options
    const send = (status, type, data) => {
      res.writeHead(status, {
        'Content-Type': type + (type.startsWith('font/') ? '' : '; charset=utf-8'),
      })
      res.end(data)
    }
    const json = (status, data) => send(status, 'application/json', JSON.stringify(data))
    const reject = (status, error) => json(status, { error })
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    )
    const peer = req.socket.remoteAddress
    const host = `${req.socket.localAddress}:${req.socket.localPort}`
    if (req.headers.host !== host) return reject(403, 'Use the address on the host screen.')
    if (network) {
      if (
        !isPrivate(peer) ||
        ((numeric(peer) ^ numeric(network.address)) & numeric(network.netmask)) !== 0
      )
        return reject(403, 'Join the same local network.')
    } else if (peer !== loopback) return reject(403, 'Laptop only.')
    const path = req.url.split('?')[0]
    if (network && ['/host', '/api/host', '/join.svg'].includes(path))
      return reject(403, 'Host controls are on the laptop.')
    if (req.headers.origin && req.headers.origin !== `http://${host}`)
      return reject(403, 'Open the local room link.')
    if (req.method === 'POST' && !req.headers.origin) return reject(403, 'Open the local room link.')
    try {
      if (path === '/api/room' || path === '/api/host') {
        const isHost = path === '/api/host'
        const actor = isHost ? null : guestToken(req, res)
        let state
        if (req.method === 'GET') state = store.view(actor)
        else if (req.method === 'POST') state = store.act(actor, await bodyOf(req))
        else return reject(405, 'Unsupported method.')
        if (isHost) state.joinUrl = joinUrl
        return json(200, state)
      }
      if (req.method !== 'GET') return reject(405, 'Unsupported method.')
      if (path === '/join.svg' && qr) return send(200, 'image/svg+xml', qr)
      const file = files.get(path === '/' || path === '/host' ? '/index.html' : path)
      if (!file) return reject(404, 'Not found.')
      if (path !== '/host') res.setHeader('Cache-Control', 'private, max-age=600, stale-if-error=86400')
      return send(200, file.type, file.body)
    } catch (err) {
      if (err.status) return reject(err.status, err.message)
      console.error('Room storage error', err.code)
      return reject(500, 'The laptop could not save. Retrying.')
    }
  }
}

export async function startParty({
  filename,
  port = 3350,
  address = privateNetworks()[0]?.address ?? null,
}) {
  const network = privateNetworks().find((n) => n.address === address)
  if (address !== null && !network)
    throw new Error('Choose a private IPv4 address assigned to this laptop.')
  const files = resources()
  const store = openStore(filename, [ufc, demo])
  const options = { files, store, network: null, joinUrl: null, qr: null }
  const listeners = []
  async function close() {
    await Promise.all(
      listeners.map(
        (server) =>
          new Promise((done) => {
            server.close(done)
            server.closeAllConnections()
          }),
      ),
    )
    store.close()
  }
  async function listen(ip, config) {
    const server = createServer({ requestTimeout: 10000, headersTimeout: 8000 }, handler(config))
    listeners.push(server)
    server.listen({ host: ip, port, exclusive: true })
    await once(server, 'listening')
    return server.address().port
  }
  try {
    port = await listen(loopback, options)
    if (network) {
      options.joinUrl = `http://${network.address}:${port}/`
      const code = qrcode(0, 'M')
      code.addData(options.joinUrl)
      code.make()
      options.qr = code.createSvgTag({ cellSize: 8, margin: 32 })
      await listen(network.address, { ...options, network })
    }
    return { local: `http://${loopback}:${port}`, joinUrl: options.joinUrl, port, close }
  } catch (err) {
    await close()
    throw err
  }
}

import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { startParty, privateNetworks } from './server.mjs'

const data =
  process.env.SPLIT_PARTY_DATA || join(process.env.LOCALAPPDATA || homedir(), 'Split Decision', 'Party')
mkdirSync(data, { recursive: true })
const port = Number(process.env.SPLIT_PARTY_PORT || 3350)
const address = process.argv.includes('--local') ? null : process.env.SPLIT_PARTY_IP
try {
  const room = await startParty({ filename: join(data, 'room.sqlite'), port, address })
  const url = room.local + '/host'
  console.log(`\n  SPLIT DECISION   /   WATCH PARTY\n\n  Host on this laptop    ${url}`)
  console.log(
    `  Guest link             ${room.joinUrl || 'No local network found. Connect to Wi-Fi and restart.'}`,
  )
  console.log(`\n  Keep this window open. Press Ctrl+C to stop.\n  Room data    ${data}\n`)
  if (process.platform === 'win32' && !process.argv.includes('--no-open')) {
    const browser = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], {
      windowsHide: true,
      detached: true,
      stdio: 'ignore',
    })
    browser.on('error', () => console.log('Open the host link above.'))
    browser.unref()
  }
  async function finish() {
    await room.close()
    process.exit(0)
  }
  process.once('SIGINT', finish)
  process.once('SIGTERM', finish)
} catch (error) {
  if (error.code === 'EADDRINUSE')
    console.error(`Port ${port} is busy. Check for an open party window or choose SPLIT_PARTY_PORT.`)
  else console.error(error.message)
  console.error(
    'Private adapters:',
    privateNetworks()
      .map((n) => n.name + ' ' + n.address)
      .join(', ') || 'none',
  )
  process.exitCode = 1
}

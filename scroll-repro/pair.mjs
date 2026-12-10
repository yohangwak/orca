import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
const udid = 'ADCC7E6C-C2AB-4115-B296-1C86E1FB80F3'
const log = readFileSync(`${process.env.HOME}/scroll-repro/mock.log`, 'utf8')
const publicKey = /Server public key \(base64\): (\S+)/.exec(log)[1]
const code = Buffer.from(
  JSON.stringify({
    v: 2,
    endpoint: 'ws://127.0.0.1:6769',
    deviceToken: 'mock-device-token',
    publicKeyB64: publicKey,
    scope: 'mobile'
  })
).toString('base64url')
execFileSync('xcrun', ['simctl', 'openurl', udid, `orca://pair?code=${code}`])
console.log('pair offer sent')

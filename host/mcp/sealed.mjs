/**
 * What somebody filled in as a key, on its way to another computer of theirs. It goes over the team server, which must not
 * be able to read it: the computer says a name that a lock can be made from and keeps what opens it, for one time, and only
 * in its memory. It helps against whoever reads what goes by, or a log; not against a server in other hands that gives
 * out a lock of its own, which could have that computer run anything as well.
 */
import { createCipheriv, createDecipheriv, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes } from 'node:crypto'

const keyFrom = (secret) => Buffer.from(hkdfSync('sha256', secret, '', 'orca-team-sessions mcp', 32))
const lockOf = (publicKey) => publicKey.export({ type: 'spki', format: 'der' }).toString('base64')
const fromLock = (lock) => createPublicKey({ key: Buffer.from(lock, 'base64'), type: 'spki', format: 'der' })

/** At the computer that is to get something. `open` works once. @returns {{ lock: string, open: (sealed: { lock: string, words: string }) => Record<string, string> }} */
export function newLock() {
  const { publicKey, privateKey } = generateKeyPairSync('x25519')
  return {
    lock: lockOf(publicKey),
    open({ lock, words }) {
      const [iv, tag, text] = [Buffer.from(words, 'base64')].flatMap((all) => [all.subarray(0, 12), all.subarray(12, 28), all.subarray(28)])
      const decipher = createDecipheriv('aes-256-gcm', keyFrom(diffieHellman({ privateKey, publicKey: fromLock(lock) })), iv).setAuthTag(tag)
      return JSON.parse(Buffer.concat([decipher.update(text), decipher.final()]).toString('utf8'))
    }
  }
}

/** At the computer that this person sits at. @param {string} lock of the other one @param {Record<string, string>} values */
export function seal(lock, values) {
  const { publicKey, privateKey } = generateKeyPairSync('x25519')
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', keyFrom(diffieHellman({ privateKey, publicKey: fromLock(lock) })), iv)
  const text = Buffer.concat([cipher.update(JSON.stringify(values), 'utf8'), cipher.final()])
  return { lock: lockOf(publicKey), words: Buffer.concat([iv, cipher.getAuthTag(), text]).toString('base64') }
}

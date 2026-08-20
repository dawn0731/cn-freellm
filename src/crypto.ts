import crypto from 'node:crypto'

export function encrypt(plain: string, keyHex: string): string {
  const key = Buffer.from(keyHex, 'hex')
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return ['v1', iv.toString('base64'), tag.toString('base64'), enc.toString('base64')].join(':')
}

export function decrypt(payload: string, keyHex: string): string {
  const [v, ivB, tagB, dataB] = payload.split(':')
  if (v !== 'v1' || !ivB || !tagB || !dataB) throw new Error('密文格式不正确')
  const key = Buffer.from(keyHex, 'hex')
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB, 'base64'))
  decipher.setAuthTag(Buffer.from(tagB, 'base64'))
  return Buffer.concat([decipher.update(Buffer.from(dataB, 'base64')), decipher.final()]).toString('utf8')
}

export function maskKey(key: string): string {
  if (key.length <= 10) return key.slice(0, 2) + '****'
  return `${key.slice(0, 6)}****${key.slice(-4)}`
}

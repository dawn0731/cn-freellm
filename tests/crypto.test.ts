import { test } from 'node:test'
import assert from 'node:assert/strict'
import { encrypt, decrypt, maskKey } from '../src/crypto.js'

const key = 'a'.repeat(64)

test('encrypt/decrypt 往返一致', () => {
  const enc = encrypt('sk-secret-123', key)
  assert.notEqual(enc, 'sk-secret-123')
  assert.equal(decrypt(enc, key), 'sk-secret-123')
})

test('随机 IV：同一明文两次加密产生不同密文', () => {
  assert.notEqual(encrypt('x', key), encrypt('x', key))
})

test('密文被篡改时解密失败', () => {
  const enc = encrypt('sk-secret', key)
  const parts = enc.split(':')
  parts[3] = Buffer.from('tampered!!').toString('base64')
  assert.throws(() => decrypt(parts.join(':'), key))
})

test('错误密钥解密失败', () => {
  const enc = encrypt('sk-secret', key)
  assert.throws(() => decrypt(enc, 'b'.repeat(64)))
})

test('maskKey 脱敏', () => {
  assert.equal(maskKey('abcd12345'), 'ab****')
  assert.equal(maskKey('sk-abcdefgh'), 'sk-abc****efgh')
})

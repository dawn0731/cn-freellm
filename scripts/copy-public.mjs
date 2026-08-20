import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
fs.cpSync(path.join(root, 'src', 'public'), path.join(root, 'dist', 'public'), { recursive: true })
console.log('已复制 src/public -> dist/public')

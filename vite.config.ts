import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import type { Plugin } from 'vite'

/** Files the app needs to open without internet, besides the built ones in /assets. Pictures are saved as they are used. */
const OFFLINE_FILES = ['favicon.svg', 'manifest.webmanifest', 'repdb/exercises.json', 'repdb/exercises.ru.json']

/** Writes dist/sw.js with the list of the app's files. */
function serviceWorker(): Plugin {
  let outDir = ''
  return {
    name: 'formarc-service-worker',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    closeBundle() {
      const files = [...readdirSync(join(outDir, 'assets')).map((f) => `assets/${f}`), ...OFFLINE_FILES, 'index.html']
      const precache = files.map((file) => [
        file === 'index.html' ? '/' : `/${file}`,
        createHash('sha256').update(readFileSync(join(outDir, file))).digest('hex').slice(0, 12),
      ])
      const source = readFileSync(resolve('sw/sw.js'), 'utf8')
      writeFileSync(join(outDir, 'sw.js'), source.replace('= __PRECACHE__', () => `= ${JSON.stringify(precache)}`))
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), serviceWorker()],
})

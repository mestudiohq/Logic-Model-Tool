import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

// Single-file build: CSS + JS + data are inlined into one index.html so the app runs
// from a file:// path (just open it), an intranet share, or any static host with no
// CORS issues and no separate asset requests. base: './' keeps it path-independent.
// The license notices travel inside the single file, as a comment.
const thirdPartyNotices = {
  name: 'third-party-notices',
  transformIndexHtml(html) {
    const notices = readFileSync(new URL('./THIRD-PARTY-LICENSES.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
    return html.replace('<head>', () => `<head>\n<!--\n${notices}-->`)
  },
}

export default defineConfig({
  base: './',
  plugins: [thirdPartyNotices, viteSingleFile()],
  build: {
    outDir: 'dist',
    target: 'es2020',
    assetsInlineLimit: 100000000,
  },
})

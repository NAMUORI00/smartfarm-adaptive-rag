import { cpSync, createReadStream, existsSync, statSync } from 'node:fs'
import { extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import type { HtmlTagDescriptor, Plugin } from 'vite'
import react from '@vitejs/plugin-react'

// pdf.js reads a PDF's Korean and other CJK fonts through Adobe's character maps, and draws
// standard fonts, scanned images and colour profiles with its own data files. They are served
// from the installed package under /pdfjs/ (and copied into the build), so the original view
// works without the internet.
const PDFJS_DATA = ['cmaps', 'standard_fonts', 'wasm', 'iccs']
const webRoot = fileURLToPath(new URL('.', import.meta.url))
const pdfjsRoot = resolve(webRoot, 'node_modules/pdfjs-dist')
const PDFJS_TYPES: Record<string, string> = { '.wasm': 'application/wasm', '.js': 'text/javascript' }

function pdfjsData(): Plugin {
  return {
    name: 'smartfarm-pdfjs-data',
    configureServer(server) {
      server.middlewares.use('/pdfjs', (request, response, next) => {
        const path = normalize(decodeURIComponent((request.url ?? '').split('?')[0])).replace(/^[/\\]+/, '')
        const [folder] = path.split(/[/\\]/)
        const file = join(pdfjsRoot, path)
        if (!PDFJS_DATA.includes(folder) || !file.startsWith(pdfjsRoot) || !existsSync(file) || !statSync(file).isFile()) return next()
        response.setHeader('Content-Type', PDFJS_TYPES[extname(file)] ?? 'application/octet-stream')
        response.setHeader('Cache-Control', 'public, max-age=86400')
        createReadStream(file).pipe(response)
      })
    },
    writeBundle(options) {
      const out = options.dir ?? resolve(webRoot, 'dist')
      for (const folder of PDFJS_DATA) cpSync(join(pdfjsRoot, folder), join(out, 'pdfjs', folder), { recursive: true })
    },
  }
}

// A link preview needs whole addresses, so it is written only when the place of the built page is known:
// SITE_URL, or on GitHub Actions the owner's Pages site with the demo's base path.
const owner = process.env.GITHUB_REPOSITORY_OWNER
const site = process.env.SITE_URL ?? (process.env.DEMO_BASE && owner ? `https://${owner.toLowerCase()}.github.io${process.env.DEMO_BASE}` : '')

function linkPreview(): Plugin {
  const meta = (property: string, content: string) => ({ tag: 'meta', attrs: { property, content }, injectTo: 'head' as const })
  return {
    name: 'smartfarm-link-preview',
    transformIndexHtml: () => (site ? [meta('og:url', site), meta('og:image', new URL('share.png', site).href), meta('og:image:width', '1200'), meta('og:image:height', '630')] : []),
  }
}

// The introduction and the console are files of their own, known only once the first script runs (src/farmer/FarmerRoot.tsx).
// The page itself says which one its address asks for, so that one comes together with the first script and not after it.
const SCREENS = { inside: '/farmer/FarmerWorkspace.tsx', outside: '/farmer/Landing.tsx' }

function screenAhead(): Plugin {
  const base = process.env.DEMO_BASE ?? '/', demo = process.env.VITE_DEMO_STATIC === '1'
  return {
    name: 'smartfarm-screen-ahead',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, { bundle, chunk: entry }) {
        if (!bundle || !entry) return
        const chunks = Object.values(bundle).filter((file) => file.type === 'chunk')
        const reach = (names: string[], seen = new Set<string>()): Set<string> => {
          for (const name of names) {
            const found = chunks.find((c) => c.fileName === name)
            if (!found || seen.has(name)) continue
            seen.add(name)
            reach(found.imports, seen)
          }
          return seen
        }
        const first = reach([entry.fileName])
        const needs = (module: string) => {
          const own = chunks.find((c) => c.facadeModuleId?.replaceAll('\\', '/').endsWith(module))
          if (!own) throw new Error(`No file of its own for ${module}`)
          return [...reach([own.fileName])].filter((name) => !first.has(name))
        }
        const lists = { inside: needs(SCREENS.inside), outside: needs(SCREENS.outside), both: demo ? needs('/demo/replay.ts') : [] }
        const both = lists.both.filter((name) => !lists.inside.includes(name) && !lists.outside.includes(name))
        const script = `(function(){var h=location.hash,i=/^#dashboard([/?]|$)/.test(h);try{i=i||sessionStorage.getItem("farmer.entered")==="true"}catch(e){}`
          + `(i?${JSON.stringify(lists.inside)}:${JSON.stringify(lists.outside)}).concat(${JSON.stringify(both)}).forEach(function(f){var l=document.createElement("link");l.rel="modulepreload";l.href=${JSON.stringify(base)}+f;document.head.appendChild(l)})})()`
        // What stands until then needs no sheet of its own, so the sheets are named after it: it is drawn at once, and the script still waits for them.
        const sheets = html.match(/ *<link rel="stylesheet"[^>]*>\n?/g) ?? []
        const page = sheets.reduce((text, sheet) => text.replace(sheet, ''), html).replace('  </body>', `${sheets.join('')}  </body>`)
        const tags: HtmlTagDescriptor[] = [{ tag: 'script', children: script, injectTo: 'head' }]
        if (demo) tags.push({ tag: 'link', attrs: { rel: 'preload', as: 'fetch', crossorigin: '', href: `${base}demo-data/manifest.json` }, injectTo: 'head' })
        return { html: page, tags }
      },
    },
  }
}

export default defineConfig({
  // The public replay demo is served below the repository's path on GitHub Pages (DEMO_BASE=/<repo>/).
  base: process.env.DEMO_BASE ?? '/',
  plugins: [react(), pdfjsData(), linkPreview(), screenAhead()],
  server: {
    port: 3000,
    proxy: {
      '/api': {
        target: process.env.SMARTFARM_DEV_API_TARGET ?? 'http://localhost:8000',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
})

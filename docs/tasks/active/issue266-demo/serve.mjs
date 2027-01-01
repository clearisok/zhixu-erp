// Review only. Serve an explicit asset list without starting the app or its data providers.
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
const model = name => stripTypeScriptTypes(read('../../../../features/quote-center/model/' + name + '.ts'))
const page = ['text/html', read('index.html')]
const assets = new Map([
  ['/', page], ['/save', page], ['/more', page],
  ['/style.css', ['text/css', read('style.css')]],
  ['/review.mjs', ['text/javascript', read('review.mjs')]],
  ['/calculations.mjs', ['text/javascript', model('quote-calculations')]],
  ['/format.mjs', ['text/javascript', model('final-quote-format')]],
  ['/logo.svg', ['image/svg+xml', read('../../../../public/branding/weaveops-next.svg')]],
])
const server = createServer((req, res) => {
  const port = server.address().port
  const local = ['localhost:' + port, '127.0.0.1:' + port].includes(req.headers.host)
  const asset = local && assets.get(req.url)
  if (!asset || !['GET','HEAD'].includes(req.method)) {
    res.writeHead(asset ? 405 : 404).end()
    return
  }
  res.writeHead(200, {
    'Content-Type': asset[0] + '; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'none'; img-src 'self'; script-src 'self'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(req.method === 'GET' ? asset[1] : undefined)
})
server.listen(Number(process.argv[2] ?? 0), '127.0.0.1', () => {
  console.log('http://localhost:' + server.address().port + '/')
})

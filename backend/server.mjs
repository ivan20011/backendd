// HTTP-сервер бэкенда. Только API, статика не раздаётся.
// Запуск:  node server.mjs            (по умолчанию http://127.0.0.1:3651)
// Переменные: PORT, DATA_DIR, ML_URL (адрес реальной модели, когда появится),
//             ML_TIMEOUT_MS, ALLOW_ORIGIN (например http://localhost:3641 для
//             фронтенда, запущенного отдельно).
import { createServer } from 'node:http'
import { service } from './lib/service.mjs'
import { createStore } from './lib/store.mjs'

const port = Number(process.env.PORT || 3651)
const store = createStore(process.env.DATA_DIR || new URL('./data/reports', import.meta.url).pathname)
const allowOrigin = process.env.ALLOW_ORIGIN || ''
const MAX_BODY = 64 * 1024

const app = createServer(async (req, res) => {
  const send = (status, value) => {
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...(allowOrigin && req.headers.origin === allowOrigin
        ? { 'access-control-allow-origin': allowOrigin, 'vary': 'origin' } : {})
    })
    res.end(JSON.stringify(value))
  }
  try {
    // CORS для случая "фронтенд живёт отдельно" (preflight + запрос).
    if (allowOrigin && req.headers.origin === allowOrigin) {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'access-control-allow-origin': allowOrigin,
          'access-control-allow-headers': 'content-type',
          'access-control-allow-methods': 'GET,POST,OPTIONS',
          'access-control-max-age': '600'
        })
        res.end(); return
      }
    }
    const url = new URL(req.url, 'http://127.0.0.1:' + port)
    if (url.pathname === '/health') { send(200, { ok: true }); return }
    if (url.pathname !== '/api/reports') { send(404, { error: 'NOT_FOUND' }); return }

    let body
    if (req.method === 'POST') {
      let text = ''
      for await (const chunk of req) {
        text += chunk
        if (text.length > MAX_BODY) { send(413, { error: 'TOO_LARGE' }); return }
      }
      body = text || undefined
    } else if (req.method !== 'GET') {
      send(405, { error: 'METHOD' }); return
    }
    const request = new Request(url, {
      method: req.method,
      headers: { 'content-type': 'application/json' },
      body
    })
    const reply = await service(request, store)
    send(reply.status, await reply.json())
  } catch (e) {
    console.error(e)
    send(500, { error: 'INTERNAL' })
  }
})
app.on('error', e => {
  console.error(e.code === 'EADDRINUSE' ? `Порт ${port} занят` : e.message)
  process.exitCode = 1
})
app.listen(port, '127.0.0.1', () => {
  console.log(`Бэкенд: http://127.0.0.1:${port}/api/reports`)
  console.log(`Данные: ${store.root}`)
  console.log(process.env.ML_URL ? `ML: ${process.env.ML_URL}` : 'ML: локальная заглушка (backend/ml)')
})

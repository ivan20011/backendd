// Интеграционный сценарий на заглушках: фронтенд -> бэкенд -> ML-заглушка.
// Поднимает временный сервер, отправляет тестовую анкету через реальный HTTP,
// проверяет весь цикл: успех, ошибка поля, сбой + повтор.
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const port = 3951
const base = `http://127.0.0.1:${port}`
const dataDir = mkdtempSync(join(tmpdir(), 'neyasno-e2e-'))
const server = spawn(process.execPath, ['server.mjs'], {
  cwd: new URL('..', import.meta.url).pathname,
  env: { ...process.env, PORT: String(port), DATA_DIR: join(dataDir, 'reports') },
  stdio: 'inherit'
})
const post = (body) => fetch(base + '/api/reports', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
}).then(async r => ({ status: r.status, json: await r.json() }))

let failures = 0
const check = (name, cond) => {
  console.log((cond ? 'ok   ' : 'FAIL ') + name)
  if (!cond) failures++
}

async function run() {
  // ждём подъёма сервера
  for (let i = 0; i < 50; i++) {
    try { const h = await fetch(base + '/health'); if (h.ok) break } catch {}
    await new Promise(r => setTimeout(r, 100))
  }
  const answers = { amount: 500000, term: 36, income: 100000, expenses: 30000, loans: 15000, cards: 40000, late: 'yes', days: 30, tenure: 18 }

  const ok = await post({ answers })
  check('сценарий 1: успешный разбор (200)', ok.status === 200 && ok.json.status === 'ready')
  check('сценарий 1: есть факторы модели', Array.isArray(ok.json.result.factors) && ok.json.result.factors.length > 0)
  check('сценарий 1: есть объяснение', Array.isArray(ok.json.result.explanation) && ok.json.result.explanation.length > 0)

  const bad = await post({ answers: { ...answers, income: 0 } })
  check('сценарий 2: ошибка валидации (422)', bad.status === 422 && bad.json.error === 'VALIDATION')
  check('сценарий 2: указано поле income', bad.json.errors.some(e => e.field === 'income'))

  const id = crypto.randomUUID()
  const fail = await post({ id, answers, simulateFailure: true })
  check('сценарий 3: сбой ML (503 MODEL_UNAVAILABLE)', fail.status === 503 && fail.json.error === 'MODEL_UNAVAILABLE')
  const saved = await (await fetch(base + '/api/reports?id=' + id)).json()
  check('сценарий 3: ответы сохранены при сбое', saved.status === 'unavailable' && saved.answers.income === 100000)
  const retry = await post({ id, retry: true })
  check('сценарий 3: повтор досчитал ту же запись', retry.status === 200 && retry.json.status === 'ready' && retry.json.id === id)

  const list = await (await fetch(base + '/api/reports')).json()
  check('список разборов содержит готовые записи', list.filter(e => e.status === 'ready').length === 2)
}

try { await run() } finally {
  server.kill()
  rmSync(dataDir, { recursive: true, force: true })
}
console.log(failures === 0 ? '\nСвязка работает: все проверки пройдены.' : `\n${failures} проверек провалено`)
process.exit(failures === 0 ? 0 : 1)

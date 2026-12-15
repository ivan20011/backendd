// Генератор трёх базовых примеров JSON для Алены (контракт фронтенд <-> бэкенд):
//   1) example-1-ready.json      — успешный разбор с объяснением
//   2) example-2-validation.json — ошибка проверки с указанием поля (доход = 0)
//   3) example-3-failure.json    — сбой ML: ответы уже сохранены, ждём retry
// Запуск из backend: node scripts/make-examples.mjs
import { writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { createStore } from '../lib/store.mjs'
import { service } from '../lib/service.mjs'

const dir = new URL('../examples', import.meta.url).pathname
await mkdir(dir, { recursive: true })
const store = createStore(new URL('../data/tmp-examples', import.meta.url).pathname)
const post = body => service(new Request('http://b/api/reports', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
}), store)
const get = id => service(new Request('http://b/api/reports?id=' + id), store)

// 1. Успешный разбор
const id1 = crypto.randomUUID()
const ready = await (await post({
  id: id1,
  answers: { amount: 500000, term: 36, income: 100000, expenses: 30000, loans: 15000, cards: 40000, late: 'yes', days: 30, tenure: 18 }
})).json()
await writeFile(join(dir, 'example-1-ready.json'), JSON.stringify(ready, null, 2) + '\n')

// 2. Ошибка валидации: пользователь ввёл доход, равный нулю
const bad = await post({
  id: crypto.randomUUID(),
  answers: { amount: 500000, term: 36, income: 0, expenses: 30000, loans: 15000, cards: 40000, late: 'no', days: null, tenure: 18 }
})
await writeFile(join(dir, 'example-2-validation.json'), JSON.stringify({
  http_status: bad.status, ...(await bad.json())
}, null, 2) + '\n')

// 3. Сбой ML: анкета сохранена (status=unavailable), result пустой
const failId = crypto.randomUUID()
const failed = await post({
  id: failId, simulateFailure: true,
  answers: { amount: 240000, term: 24, income: 90000, expenses: 40000, loans: 8000, cards: 0, late: 'unknown', days: null, tenure: 40 }
})
await writeFile(join(dir, 'example-3-failure.json'), JSON.stringify({
  http_status: failed.status, saved_entry: await (await get(failId)).json()
}, null, 2) + '\n')

console.log('Примеры записаны в', dir)

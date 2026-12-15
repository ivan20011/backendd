// Юнит-тесты ядра бэкенда (без HTTP): проверка, сохранение, сбой, повтор.
import test from 'node:test'
import assert from 'node:assert/strict'
import { service } from '../lib/service.mjs'
import { sample } from '../lib/schema.mjs'

function fixture() {
  const files = new Map()
  const store = {
    get: id => files.get(id),
    put: e => files.set(e.id, JSON.parse(JSON.stringify(e))),
    list: () => [...files.values()]
  }
  const post = body => service(new Request('http://b/api/reports', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
  }), store)
  const get = q => service(new Request('http://b/api/reports' + q), store)
  return { files, post, get }
}

test('успешный разбор: статус ready, факторы и объяснение на месте', async () => {
  const { post, files } = fixture()
  const r = await post({ answers: sample })
  assert.equal(r.status, 200)
  const entry = await r.json()
  assert.equal(entry.status, 'ready')
  assert.deepEqual(entry.answers, { ...sample, days: sample.days })
  assert.ok(entry.result.factors.length > 0)
  assert.ok(entry.result.explanation.length > 0)
  assert.deepEqual(files.get(entry.id), entry)
})

test('ошибка валидации указывает поле (доход = 0)', async () => {
  const { post, files } = fixture()
  const r = await post({ answers: { ...sample, income: 0 } })
  assert.equal(r.status, 422)
  const body = await r.json()
  assert.equal(body.error, 'VALIDATION')
  const e = body.errors.find(x => x.field === 'income')
  assert.ok(e && /нулю/.test(e.message))
  assert.equal(files.size, 0, 'невалидированная анкета не сохраняется')
})

test('несколько ошибок сразу и неизвестное поле', async () => {
  const { post } = fixture()
  const r = await post({ answers: { ...sample, term: 0, tenure: -1, extra: 1 } })
  assert.equal(r.status, 422)
  const { errors } = await r.json()
  assert.ok(errors.some(e => e.field === 'term'))
  assert.ok(errors.some(e => e.field === 'tenure'))
  assert.ok(errors.some(e => e.field === 'extra' && e.code === 'UNKNOWN_FIELD'))
})

test('days обязателен при late=yes и запрещён иначе', async () => {
  const { post } = fixture()
  assert.equal((await post({ answers: { ...sample, late: 'yes', days: null } })).status, 422)
  const ok = await post({ answers: { ...sample, late: 'no', days: null } })
  assert.equal(ok.status, 200)
  assert.equal((await ok.json()).answers.days, null)
  assert.equal((await post({ answers: { ...sample, late: 'unknown', days: 5 } })).status, 422)
})

test('сбой модели: 503, ответы сохранены, retry досчитывает ту же запись', async () => {
  const { post, get, files } = fixture()
  const id = crypto.randomUUID()
  const r = await post({ id, answers: sample, simulateFailure: true })
  assert.equal(r.status, 503)
  assert.equal((await r.json()).error, 'MODEL_UNAVAILABLE')
  assert.equal(files.get(id).status, 'unavailable')
  assert.deepEqual(files.get(id).answers, sample)
  const retry = await post({ id, retry: true })
  assert.equal(retry.status, 200)
  const ready = await retry.json()
  assert.equal(ready.status, 'ready')
  assert.equal(ready.createdAt, files.get(id).createdAt)
  assert.deepEqual(await (await get('?id=' + id)).json(), ready)
})

test('идемпотентность и конфликт по id', async () => {
  const { post } = fixture()
  const id = crypto.randomUUID()
  const first = await (await post({ id, answers: sample })).json()
  const again = await post({ id, answers: sample })
  assert.equal(again.status, 200)
  assert.deepEqual(await again.json(), first)
  assert.equal((await post({ id, answers: { ...sample, term: 9 } })).status, 409)
})

test('битый JSON и чужой путь', async () => {
  const { post, get } = fixture()
  const bad = await service(new Request('http://b/api/reports', { method: 'POST', body: '{' }), { get: () => null, put: () => {} })
  assert.equal(bad.status, 400)
  // id обязан быть UUID: всё остальное отбивается до обращения к диску
  assert.equal((await get('?id=../foo')).status, 400)
  assert.equal((await get('?id=%2e%2e%2f')).status, 400)
  const missing = crypto.randomUUID()
  assert.equal((await get('?id=' + missing)).status, 404)
  void post
})

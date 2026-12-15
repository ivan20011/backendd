// Ядро бэкенда: принимает анкету от фронтенда в JSON, проверяет её,
// вызывает заглушку ML, получает тестовые факторы и возвращает объяснение.
//
// Контракт (см. README.md):
//   POST /api/reports {id?, answers, simulateFailure?, retry?}
//   GET  /api/reports            -> список кратких записей
//   GET  /api/reports?id=<uuid>  -> полная запись
import { validate } from './schema.mjs'
import { features } from './features.mjs'
import { callModel } from '../adapters/ml-stub.mjs'
import { explain } from '../adapters/explainer-stub.mjs'
import { summary } from './store.mjs'

const json = (status, value) => new Response(JSON.stringify(value), {
  status, headers: { 'content-type': 'application/json; charset=utf-8' }
})

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

// Превращает ответ модели + вектор признаков в итоговый result записи.
async function toResult(vector, model) {
  return {
    model: model.model_version || 'stub',
    features: vector,
    factors: model.factors,
    score: model.score,
    level: model.level,
    explanation: await explain(model)
  }
}

export async function service(request, store) {
  const url = new URL(request.url)
  if (url.pathname !== '/api/reports') return json(404, { error: 'NOT_FOUND' })

  if (request.method === 'GET') {
    const id = url.searchParams.get('id')
    if (id !== null && !UUID.test(id)) return json(400, { error: 'BAD_ID' }) // защита от path traversal ещё до хранилища
    try {
      if (id === null) return json(200, await store.list())
      const entry = await store.get(id)
      return entry ? json(200, entry) : json(404, { error: 'NOT_FOUND' })
    } catch { return json(400, { error: 'BAD_ID' }) }
  }
  if (request.method !== 'POST') return json(405, { error: 'METHOD' })

  let body
  try { body = await request.json() } catch { return json(400, { error: 'BAD_JSON' }) }
  if (!body || typeof body !== 'object') return json(400, { error: 'BAD_BODY' })
  const id = body.id || crypto.randomUUID()
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) {
    return json(400, { error: 'BAD_ID' })
  }
  const existing = await store.get(id)

  // Повтор после сбоя: берём сохранённые ответы, ничего не просим заново.
  if (body.retry === true) {
    if (!existing) return json(404, { error: 'NOT_FOUND' })
    if (existing.status === 'ready') return json(200, existing) // идемпотентно
    const vector = features(existing.answers)
    try {
      const model = await callModel(vector)
      const entry = { ...existing, status: 'ready', result: await toResult(vector, model) }
      await store.put(entry)
      return json(200, entry)
    } catch {
      return json(503, { error: 'MODEL_UNAVAILABLE', id })
    }
  }

  const answers = body.answers
  const errors = validate(answers)
  if (errors.length > 0) {
    // Ошибка с указанием поля: фронтенд подсвечивает inputs по errors[].field.
    return json(422, { error: 'VALIDATION', errors })
  }
  // days заполняется только при late=yes — нормализуем до сохранения.
  const clean = { ...answers, days: answers.late === 'yes' ? answers.days : null }

  if (existing) {
    // Повторная отправка той же анкеты с теми же ответами идемпотентна.
    if (JSON.stringify(existing.answers) === JSON.stringify(clean)) return json(200, existing)
    return json(409, { error: 'ID_EXISTS' })
  }

  // Сначала сохраняем pending-запись: при сбое модели ответы не теряются.
  const entry = {
    id, createdAt: new Date().toISOString(), status: 'pending',
    answers: clean, result: null
  }
  await store.put(entry)

  const vector = features(clean)
  try {
    const model = await callModel(vector, { simulateFailure: body.simulateFailure === true })
    entry.status = 'ready'
    entry.result = await toResult(vector, model)
    await store.put(entry)
    return json(200, entry)
  } catch {
    entry.status = 'unavailable'
    await store.put(entry)
    return json(503, { error: 'MODEL_UNAVAILABLE', id })
  }
}

export { summary }

// Заглушка ML-модуля Ильнура/Глеба.
//
// ДОГОВОРЁННОСТЬ С ML-МОДУЛЕМ (пока идёт разработка настоящих модулей):
//   Вход:  POST <ML_URL>/predict
//          Content-Type: application/json
//          { "request_id": "<uuid>", "features": { principal, expenses, loans,
//             cards, late, tenure } }   // вектор признаков из lib/features.mjs
//   Ответ: 200 { "request_id", "model_version",
//                "factors": [ { key, contribution }... ],  // вклады в логит
//                "score": <0..1>, "level": "low|medium|high" }
//   Если ML_URL не задан — считается локальная заглушка (учебная модель).
//   5xx / недоступность / таймаут -> бэкенд отвечает 503 MODEL_UNAVAILABLE,
//   анкета к этому моменту уже сохранена, фронтенд предлагает повтор.
import params from '../ml/weights.mjs'

export async function callModel(features, { simulateFailure = false } = {}) {
  if (simulateFailure) throw new Error('MODEL_UNAVAILABLE')
  const url = process.env.ML_URL
  if (!url) return localStub(features)
  try {
    const reply = await fetch(url.replace(/\/$/, '') + '/predict', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ request_id: crypto.randomUUID(), features }),
      signal: AbortSignal.timeout(Number(process.env.ML_TIMEOUT_MS || 4000))
    })
    if (!reply.ok) throw new Error('MODEL_UNAVAILABLE')
    const data = await reply.json()
    // Минимальная проверка контракта, чтобы битый ответ не уехал на фронтенд.
    if (!Array.isArray(data.factors) || typeof data.score !== 'number') {
      console.error('MODEL_BAD_RESPONSE')
      throw new Error('MODEL_UNAVAILABLE')
    }
    return data
  } catch (e) {
    if (e.message !== 'MODEL_UNAVAILABLE') console.error(e.message)
    throw new Error('MODEL_UNAVAILABLE')
  }
}

// Локальная заглушка: та же учебная логистическая модель, что и в демо-версии.
function localStub(features) {
  const factors = Object.entries(features).map(([key, v]) => ({
    key, contribution: +(params.weights[key] * v).toFixed(6)
  })).sort((a, b) => b.contribution - a.contribution)
  const logit = factors.reduce((s, f) => s + f.contribution, params.intercept)
  return {
    model_version: params.version + '-stub',
    factors,
    score: +(1 / (1 + Math.exp(-logit))).toFixed(6),
    level: logit >= 0 ? 'high' : logit >= -1.6 ? 'medium' : 'low'
  }
}

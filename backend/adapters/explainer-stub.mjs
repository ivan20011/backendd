// Заглушка генератора объяснений (модуль Глеба).
//
// ДОГОВОРЁННОСТЬ: вход — результат модели (factors/score/level) и вектор
// признаков; выход — строки текста на русском, отсортированные по вкладу.
// Когда Глеб подключит LLM-модуль, меняем только эту функцию; контракт
// ответа бэкенда (result.explanation: string[]) остаётся прежним.
const TITLES = {
  principal: 'Нагрузка нового кредита',
  loans: 'Текущие платежи по кредитам',
  expenses: 'Обязательные расходы',
  late: 'Просрочки в прошлом',
  cards: 'Долг по картам',
  tenure: 'Стаж на текущем месте'
}

export async function explain(result) {
  const lines = []
  for (const f of result.factors) {
    if (f.contribution <= 0.02) continue // мелкие вклады не объясняем
    const share = Math.round(Math.min(1, f.contribution / 4) * 100)
    lines.push(`${TITLES[f.key] || f.key}: фактор внёс заметный вклад в оценку (${share}%).`)
  }
  if (lines.length === 0) lines.push('Значимых негативных факторов не выявлено.')
  lines.unshift(`Итоговая категория нагрузки: ${result.level}.`)
  return lines
}

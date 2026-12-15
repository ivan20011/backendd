// Векторизация анкеты: переводит ответы в признаки, на которых обучена модель.
// Порядок ключей важен — weights.mjs соответствует этим именам.
export function features(a) {
  const monthly = a.amount / a.term            // условный платёж по новому кредиту
  return {
    principal: +(monthly / a.income).toFixed(6),   // нагрузка нового кредита на доход
    expenses:  +(a.expenses / a.income).toFixed(6),// доля обязательных расходов
    loans:     +(a.loans / a.income).toFixed(6),   // доля текущих кредитных платежей
    cards:     +(a.cards / a.income).toFixed(6),   // долг по картам относительно дохода
    late:      a.late === 'yes' ? 1 : 0,           // факт просрочки (unknown не штрафуем)
    tenure:    +Math.max(0, 1 - a.tenure / 60).toFixed(6) // короткий стаж хуже
  }
}

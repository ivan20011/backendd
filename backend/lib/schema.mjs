// Схема анкеты и проверка ответов. Единственный источник истины по полям:
// бэкенд, ML-заглушка и примеры JSON опираются на sample/fields отсюда.

export const fields = [
  { key: 'amount',   label: 'Сумма кредита',          unit: '₽/заявка' },
  { key: 'term',     label: 'Срок кредита',           unit: 'месяцев' },
  { key: 'income',   label: 'Доход после налогов',    unit: '₽/месяц' },
  { key: 'expenses', label: 'Обязательные расходы',   unit: '₽/месяц' },
  { key: 'loans',    label: 'Платежи по кредитам',    unit: '₽/месяц' },
  { key: 'cards',    label: 'Долг по картам',         unit: '₽' },
  { key: 'late',     label: 'Просрочки за 2 года',    unit: 'yes|no|unknown' },
  { key: 'days',     label: 'Максимальная просрочка', unit: 'дней' },
  { key: 'tenure',   label: 'Стаж на текущем месте',  unit: 'месяцев' }
]

// Тестовая анкета (вымышленные значения). Используется в примерах JSON и тестах.
export const sample = {
  amount: 500000, term: 36, income: 100000, expenses: 30000,
  loans: 15000, cards: 40000, late: 'yes', days: 30, tenure: 18
}

// validate(answers) -> [] при успехе или список ошибок вида {field, code, message}.
// code + field нужны фронтенду, чтобы подсветить конкретное поле
// (например, пользователь ввёл доход, равный нулю).
export function validate(answers) {
  const errors = []
  const fail = (field, code, message) => errors.push({ field, code, message })
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) {
    return [{ field: null, code: 'BAD_BODY', message: 'Ожидается объект анкеты' }]
  }
  // Неизвестные поля отвергаем: иначе опечатка в имени тихо выпадает из расчёта.
  const known = new Set(fields.map(f => f.key))
  for (const key of Object.keys(answers)) {
    if (!known.has(key)) fail(key, 'UNKNOWN_FIELD', `Поле «${key}» не входит в анкету`)
  }
  const numbers = ['amount', 'term', 'income', 'expenses', 'loans', 'cards', 'tenure']
  const limits = {
    amount: [10000, 10000000], term: [1, 84], income: [1, 5000000],
    expenses: [0, 5000000], loans: [0, 5000000], cards: [0, 5000000], tenure: [0, 600]
  }
  for (const key of numbers) {
    const v = answers[key]
    if (v === undefined || v === null || v === '') { fail(key, 'REQUIRED', `Поле «${key}» обязательно`); continue }
    if (typeof v !== 'number' || !Number.isFinite(v)) { fail(key, 'NOT_A_NUMBER', `Поле «${key}» должно быть числом`); continue }
    if (!Number.isInteger(v)) { fail(key, 'NOT_INTEGER', `Поле «${key}» должно быть целым числом`); continue }
    const [min, max] = limits[key]
    if (v < min) {
      // Частный случай с понятным текстом: пользователь ввёл нулевой доход и т.п.
      const hint = (key === 'income' && v === 0) ? 'Доход не может быть равен нулю' : `Поле «${key}» должно быть не меньше ${min}`
      fail(key, min > 0 && v <= 0 ? 'NON_POSITIVE' : 'OUT_OF_RANGE', hint)
    } else if (v > max) {
      fail(key, 'OUT_OF_RANGE', `Поле «${key}» должно быть не больше ${max}`)
    }
  }
  if (!['yes', 'no', 'unknown'].includes(answers.late)) {
    fail('late', 'INVALID_CHOICE', 'Поле «late» принимает yes, no или unknown')
  }
  // days условно: только если просрочки были; для no/unknown должно быть null.
  if (answers.late === 'yes') {
    const d = answers.days
    if (d === undefined || d === null || d === '') fail('days', 'REQUIRED', 'Укажите длительность максимальной просрочки в днях')
    else if (typeof d !== 'number' || !Number.isInteger(d) || d < 1 || d > 730) fail('days', 'OUT_OF_RANGE', 'Поле «days» — целое число от 1 до 730')
  } else if (answers.days !== undefined && answers.days !== null) {
    fail('days', 'CONDITIONAL', 'Поле «days» заполняется только при late = yes')
  }
  // Смысловая проверка: платежи не могут превышать разумную долю дохода.
  if (errors.length === 0 && answers.loans > answers.income * 2) {
    fail('loans', 'IMPLAUSIBLE', 'Платежи по кредитам выглядят неправдоподобно большими относительно дохода')
  }
  return errors
}

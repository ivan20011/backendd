# неясно — бэкенд (v2)

Переписанный бэкенд поверх демо `frontend/`. Никаких npm-зависимостей, чистый
Node.js (проверялось на v20; нужен Node >= 18 из-за глобальных `fetch`/`Request`).

## Структура (кто за что отвечает)

```
backend/
├── server.mjs               HTTP-сервер: только API, слушает 127.0.0.1:3651
├── lib/
│   ├── schema.mjs           схема анкеты + validate(): единственный источник
│   │                        истины по полям и ошибкам валидации
│   ├── features.mjs         answers -> вектор признаков для модели
│   ├── service.mjs          ядро: приём JSON -> проверка -> сохранение ->
│   │                        вызов ML -> объяснение -> ответ; retry после сбоя
│   └── store.mjs            хранилище: одна JSON-запись = один файл в data/reports
├── adapters/
│   ├── ml-stub.mjs          заглушка ML Ильнура (контракт описан в шапке файла)
│   └── explainer-stub.mjs   заглушка генератора объяснений (модуль Глеба)
├── ml/                      учебная модель (weights/predict/train)
├── examples/                три базовых JSON-примера для фронтенда (см. ниже)
├── scripts/make-examples.mjs генератор этих примеров
└── tests/                   unit (service.test.mjs) + сквозной сценарий (e2e.mjs)
```

Поток одного запроса: `server.mjs` читает тело POST → `service()` валидирует
анкету (`schema.mjs`) → сохраняет pending-запись (`store.mjs`) → считает вектор
(`features.mjs`) → зовёт модель (`adapters/ml-stub.mjs`) → строит объяснение
(`adapters/explainer-stub.mjs`) → обновляет запись до ready и отдаёт JSON.

## Запуск локально

```bash
cd backend
node server.mjs        # http://127.0.0.1:3651/api/reports
npm test               # или node tests/service.test.mjs && node tests/e2e.mjs
```

Переменные окружения: `PORT`, `DATA_DIR`, `ML_URL` (когда Ильнур поднимет
реальную модель — бэкенд сам начнёт звать `POST <ML_URL>/predict`),
`ML_TIMEOUT_MS`, `ALLOW_ORIGIN` (например `http://localhost:3641`, если
фронтенд запускается отдельно от бэкенда).

## Контракт API

### POST /api/reports — приём анкеты

Тело: `{ "id"?: uuid, "answers": {...}, "simulateFailure"?: true, "retry"?: true }`

Поля `answers`: `amount` (₽), `term` (мес.), `income` (₽/мес, >0),
`expenses` (₽/мес, ≥0), `loans` (₽/мес, ≥0), `cards` (₽, ≥0),
`late` (`yes|no|unknown`), `days` (условно: только при `late=yes`, 1–730),
`tenure` (мес., ≥0).

Три возможных исхода (готовые примеры лежат в `examples/`, регенерируются
через `npm run examples`):

1. **Результат с объяснением** — HTTP 200, `examples/example-1-ready.json`.
   Запись: `status:"ready"`, `result.features` (вектор), `result.factors`
   (вклады в логит, по убыванию), `result.score`, `result.level`
   (`low|medium|high`), `result.explanation` (строки на русском).
2. **Ошибка с указанием поля** — HTTP 422, `examples/example-2-validation.json`.
   `{error:"VALIDATION", errors:[{field, code, message}]}` — например доход,
   равный нулю: `{"field":"income","code":"NON_POSITIVE","message":"Доход не может быть равен нулю"}`.
   Фронтенд подсвечивает поле по `errors[].field`. Невалидная анкета не сохраняется.
3. **Сбой** — HTTP 503 `{error:"MODEL_UNAVAILABLE", id}`, 
   `examples/example-3-failure.json`. К этому моменту ответы УЖЕ сохранены
   (`status:"unavailable"`), фронтенд сохраняет форму и предлагает повтор:
   `POST {id, retry:true}` — досчитает ту же запись без повторного ввода.

### GET /api/reports — список (`[{id, createdAt, status, level}]`)
### GET /api/reports?id=<uuid> — полная запись
### GET /health — `{ok:true}`

## Договорённость с ML-модулем (Ильнур/Глеб)

Заглушка и реальная модель имеют один контракт (описан в
`adapters/ml-stub.mjs`): вход — вектор признаков из `lib/features.mjs`,
выход — `{model_version, factors:[{key,contribution}], score, level}`.
Интеграция без переписывания ядра: поднять свою службу и запустить бэкенд с
`ML_URL=http://127.0.0.1:<порт>`. Объяснения подключаются в
`adapters/explainer-stub.mjs` — контракт ответа (`result.explanation: string[]`)
не меняется.

## Что пока НЕ сделано

- Настоящая модель и генератор объяснений (ждём модули Ильнура и Глеба).
- Аутентификация/владелец разборов — локальная версия общая для компьютера.
- Миграция данных из демо `frontend/data` — при необходимости скопируйте папку.

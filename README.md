# ЖИ-Хаттама

Официальное название программы: «ЖИ — директордың көмекшісі». Сайт: https://hattama.web.app (старый адрес https://mektep-ai.web.app тоже работает). ID проекта Firebase — `mektep-ai`.

Веб-программа к педагогической идее «Басқару құжаттарын дайындауды тексерілетін тәртіппен ұйымдастыру» (материалы 01–07 лежат локально в `docs/`, в git не попадают). Реализует авторский продукт «ЖИ қолдану мен тексеру хаттамасы»: Шектеу → Бриф → ЖИ жобасы → F1–F6 → Түзету → Бекіту → Өлшеу.

Стек: React + Vite (web/), Cloud Functions v2 (functions/), Firestore, Firebase Auth, Hosting. ИИ — OpenRouter: `openai/gpt-6-luna`, резерв `anthropic/claude-haiku-5.5`.

## Структура

| Папка | Что внутри |
|---|---|
| `shared/` | Правила методики без зависимостей: статусы и переходы, F1–F6, детектор ПДн, автоподсказки, KPI §9–11, промпт, учебный пример. Используются и вебом, и функциями. |
| `web/` | Интерфейс (только казахский, `src/locales/kk.json`). UI-кит и лейаут взяты из natije-ai. |
| `functions/` | `createDocument`, `changeStatus`, `generateDraft`, `createUser`, `listUsers`, `updateUser`, `passwordChanged`, `bootstrapDirector`, слепая оценка двух экспертов `createBlindReview` / `submitBlindScore` / `resolveBlind`. Собирается esbuild в `lib/index.js`. |
| `firestore.rules` | Статус, номер, итог проверки и решение клиент менять не может — только функции. |
| `tests/` | Rules-тесты (эмулятор) и сквозной сценарий Playwright `e2e.mjs`. |
| `_archive_v0/` | Код предыдущей версии (PHP/MySQL), только для справки. |

## Локально

Нужны Node 22+, Firebase CLI, JDK 21 (для эмулятора Firestore).

```bash
npm --prefix web install && npm --prefix functions install && npm --prefix tests install
npm --prefix functions run build
# functions/.secret.local: BOOTSTRAP_CODE=... и OPENROUTER_API_KEY=...
firebase emulators:start --project demo-zhi --only auth,firestore,functions
npm --prefix web run dev -- --mode emulator        # http://localhost:5180, первый директор — /setup
```

Тесты:

```bash
npm --prefix web test                                                   # домен + словарь
firebase emulators:exec --project demo-zhi --only firestore "npm --prefix tests test"   # rules
node tests/e2e.mjs http://localhost:5180 <папка-для-скриншотов>          # при запущенных эмуляторах и vite
```

## Деплой (проект mektep-ai, план Blaze)

Один раз в консоли Firebase: зарегистрировать веб-приложение, включить Authentication → Email/Password, создать Firestore (europe-west1, production).

1. Корневой `.env` — значения `VITE_FIREBASE_*` из конфигурации веб-приложения (не секретны).
2. Секреты: `firebase functions:secrets:set OPENROUTER_API_KEY` и `firebase functions:secrets:set BOOTSTRAP_CODE`.
3. `npm --prefix web run build && firebase deploy --project mektep-ai`.
4. Открыть `https://hattama.web.app/setup`, ввести BOOTSTRAP_CODE — создаётся первый директор (один раз). Остальных сотрудников директор добавляет в разделе «Қызметкерлер».

Модель и лимит меняются без правки кода: параметры `OPENROUTER_MODEL`, `OPENROUTER_FALLBACK_MODEL`, `AI_DAILY_LIMIT` (по умолчанию 40 вызовов на пользователя в сутки) — в `functions/.env.mektep-ai`.

## Демо-данные

`web/scripts/demo-seed.ts` заводит трёх демо-сотрудников (`@mektep-demo.test`), 12 документов во всех статусах и 11 пар ручных замеров с пометкой «ДЕМО» — всё через обычные функции и rules, под аккаунтом директора.

```bash
npx --prefix functions esbuild web/scripts/demo-seed.ts --bundle --platform=node --format=esm --outfile=demo-seed.mjs \
  --banner:js="import{createRequire}from'module';const require=createRequire(import.meta.url);"
SEED_TARGET=prod DIRECTOR_EMAIL=… DIRECTOR_PASSWORD=… DEMO_PASSWORD=… [DEMO_AI=1] node --env-file=.env demo-seed.mjs
```

Перед настоящей апробацией демо-данные надо убрать: замеры удаляет директор в «Нәтижелер», демо-сотрудников отключает в «Қызметкерлер», документы — через консоль Firestore (клиенту удалять их запрещено).

## Ограничения MVP

- Детектор ПДн — эвристика (ЖСН, телефон, email, карта блокируют; фамилии, адреса, здоровье — предупреждение). Не гарантия обезличивания.
- Одна школа, доверенные сотрудники; журнал не является электронной подписью.
- Результаты 40 пар считаются только из введённых замеров; прогноз §10 везде помечен как «болжам».
- Не реализовано: несколько школ, восстановление пароля по email (сброс делает директор), XLSX.
- Роли: директор, бастамашы (только этапы 0–1), дайындаушы, сарапшы-тексеруші. Независимый проверяющий — не автор документа, не правивший текст и не проходивший F1–F6 (поле `writers` ведут rules).

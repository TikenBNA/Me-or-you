# ktebe-api — проверка Telegram initData

Маленький Cloudflare Worker: принимает `initData` из Mini App, проверяет подпись
по алгоритму Telegram (`HMAC_SHA256("WebAppData", bot_token)` → `HMAC_SHA256(secret, data_check_string)`),
отсекает старые `auth_date` и возвращает профиль.

## Эндпоинты

| Метод | Путь | Что делает |
|---|---|---|
| GET | `/api/health` | проверка, что воркер жив |
| POST | `/api/auth` | `{ "initData": "..." }` → `{ ok, user, authDate }`, иначе 401 |

CORS ограничен `ALLOWED_ORIGIN` из `wrangler.toml` (по умолчанию `https://tikenbna.github.io`).

## Тесты

```bash
node test/validate.test.mjs
```

Проверяют: валидную подпись, подмену `user`, чужой токен, просроченный `auth_date`,
пустые данные. Все семь проходят.

## Деплой

```bash
cd worker
npx wrangler login                 # или задайте CLOUDFLARE_API_TOKEN
npx wrangler secret put BOT_TOKEN  # вставить токен бота из @BotFather
npx wrangler deploy
```

После деплоя Wrangler покажет адрес вида
`https://ktebe-api.<account>.workers.dev`. Его нужно положить в `.env` как `KTEM_API`
и пересобрать: `python build_tg.py && deploy.ps1` (или просто `deploy.ps1`, если правили `.env`).

## Безопасность

- `BOT_TOKEN` живёт только в секретах Workers, в репозиторий не попадает.
- `MAX_AGE_SEC` (по умолчанию 86400) ограничивает срок жизни `initData`.
- Сравнение хешей — побайтовое, без раннего выхода.
- Клиент без настроенного `KTEM_API` работает локально и честно пишет
  «Сервер проверки недоступен».

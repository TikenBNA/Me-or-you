# ktebe-api — проверка Telegram initData + хранение заявок и жалоб

Cloudflare Worker: проверяет подпись Mini App, принимает селфи на модерацию, хранит жалобы
и переписку, отдаёт админке очередь и тикеты. База — D1 (SQLite), доступ — только по подписи
Telegram и только для `ADMIN_USERNAME`.

## Эндпоинты

| Метод | Путь | Кто | Что делает |
|---|---|---|---|
| GET | `/api/health` | все | живость |
| POST | `/api/auth` | все | `{initData}` → `{ok, admin, user}` |
| GET | `/api/me` | юзер | статус проверки (заголовок `X-Init-Data`) |
| POST | `/api/selfie` | юзер | заявка на проверку |
| POST | `/api/report` | юзер | жалоба + переписка |
| GET | `/api/admin/selfies?status=pending` | админ | очередь селфи |
| POST | `/api/admin/selfie` | админ | `{id,decision,reason}` — одобрить/отклонить |
| GET | `/api/admin/reports` | админ | список жалоб |
| POST | `/api/admin/report` | админ | `{id,action}`: block / warn / dismiss |

Ошибки: `401` — подпись неверна или `initData` просрочен, `403` — не админ, `500 no_db` — нет базы.

## Тесты

```bash
node test/validate.test.mjs   # 7 проверок подписи
node test/api.test.mjs        # 10 проверок API на заглушке D1
```

## Деплой (5 команд)

```bash
cd worker
npx wrangler login                       # или CLOUDFLARE_API_TOKEN в окружении
npx wrangler d1 create ktebe             # выдаст database_id → вставить в wrangler.toml
npx wrangler d1 execute ktebe --remote --file=schema.sql
npx wrangler secret put BOT_TOKEN         # токен из @BotFather
npx wrangler deploy
```

Wrangler покажет адрес `https://ktebe-api.<account>.workers.dev`. Его нужно положить в `.env`
как `KTEM_API` и выполнить `deploy.ps1` — сборка подставит адрес в приложение.

Без токена Cloudflare те же шаги делаются вручную: `npx wrangler login` открывает браузер.

## Безопасность

- `BOT_TOKEN` — только в секретах Workers.
- Админ определяется по подписанному `initData` (`ADMIN_USERNAME`), а не по параметру запроса.
- `auth_date` живёт сутки (`MAX_AGE_SEC`).
- CORS ограничен доменом Pages.
- Переписка хранится как снимок на момент жалобы — этого достаточно для разбора.

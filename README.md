# Claude Telegram Helper

Личный Telegram-бот, который связывает ваш телефон с **постоянно запущенной сессией Claude Code** (на вашем компьютере или VPS). Работает на вашей подписке через официальный механизм [Channels](https://code.claude.com/docs/en/channels) — без API-ключей и сторонних обёрток над токеном подписки.

## Что умеет

| | |
|---|---|
| 💬 **Несколько чатов** | `/chats` — список, переключение одним нажатием, `/new`, `/switch`, `/hide`. Каждый чат — отдельный разговор Claude Code со своим контекстом. Сессия не перезапускается. |
| 🗄 **Скрытие чатов** | `🗄` прячет чат из списка в Telegram. Сам разговор Claude Code **не удаляется**. Вернуть: `cctg restore "<имя>"` в терминале. |
| 📎 **Файлы и фото** | Скачиваются автоматически, Claude получает путь и читает их. Лимит Telegram для ботов — 20 МБ. |
| 🎤 **Голосовые** | Расшифровываются локально (whisper.cpp), Claude получает текст. Расшифровка показывается вам ответом на сообщение. |
| 📊 **Схемы** | Claude рисует схемы картинкой (PNG) или PDF (Graphviz, опционально Mermaid) вместо кривого текста. |
| 🔐 **Разрешения** | Запросы Claude на запуск команд/правку файлов приходят кнопками ✅/❌. |
| ⏹ **/stop** | Прервать текущий ответ. |
| 📊 **/chat_status** | Свободный контекст чата, остаток 5-часового лимита и время до сброса. |

## Как это устроено

```
Telegram ⇄ src/server.ts (MCP-канал, бот) ⇄ Claude Code в tmux-сессии "claude-tg"
                 │                                   │
                 └── state/chats.db ◀── SessionStart-хук (src/hook.ts)
```

* Claude Code запускается в `tmux` с флагом `--dangerously-load-development-channels` (пока Channels в research preview, сторонние каналы работают только так). Нужное подтверждение при старте нажимает `cctg watch`.
* **Переключение чата** = команда `/resume <id>` в этой сессии; **новый чат** = `/clear`. Канал при этом остаётся подключённым (проверено), перезапуск не нужен.
* Хук `SessionStart` записывает id текущей сессии в SQLite, поэтому имена чатов всегда соответствуют реальным разговорам.
* После перезапуска (`cctg restart`, перезагрузка VPS) последний активный чат возобновляется автоматически.

## Установка

Нужны: Claude Code (залогиненный: запустите `claude` один раз), Bun, tmux, ffmpeg, graphviz, whisper.cpp.

```sh
git clone <repo> && cd ClaudeTelegramHelper
./scripts/setup.sh        # macOS (brew) и Debian/Ubuntu (apt); скачает модель whisper (~180 МБ)
```

1. Создайте бота у [@BotFather](https://t.me/BotFather) (`/newbot`) и впишите токен в `.env` (`TELEGRAM_BOT_TOKEN=...`). Свой числовой id узнайте у [@userinfobot](https://t.me/userinfobot) и впишите в `TELEGRAM_USER_ID=...`. Файл `.env` в `.gitignore`.
2. По желанию в `.env`: `WORKDIR` — папка, в которой работает Claude Code (по умолчанию `./workspace`).
3. Запуск:
   ```sh
   ./bin/cctg start
   ```
4. Напишите боту. **Пользоваться им может только владелец** (`TELEGRAM_USER_ID`), остальным бот отвечает «Доступ запрещён❌», их сообщения до Claude не доходят.

Удобно добавить в `PATH`: `ln -s "$PWD/bin/cctg" ~/.local/bin/cctg`.

## Команды терминала (`cctg`)

```
start | stop | restart | attach | status
chats [--all]       список чатов (--all — со скрытыми)
restore <чат>       вернуть скрытый чат в список Telegram
hide / rename       управление чатами
doctor              проверка зависимостей и настроек
```

`cctg attach` — подключиться к терминалу Claude Code (отцепиться: `Ctrl-b d`). Нужно для диалогов, которые не пересылаются в Telegram (доверие к папке, ошибки входа).

## На VPS

То же самое: `git clone`, `./scripts/setup.sh`, `.env`, `cctg start`. Один раз выполните `claude` и войдите в аккаунт. Для автозапуска после перезагрузки добавьте в `crontab -e`:

```
PATH=/usr/local/bin:/usr/bin:/bin
@reboot cd /path/to/ClaudeTelegramHelper && ./bin/cctg start
```

## Ограничения и заметки

* Все чаты работают в одной `WORKDIR` (сессии Claude Code привязаны к папке).
* Переключение/создание чата невозможно, пока Claude отвечает — бот скажет об этом; используйте `/stop`.
* Channels — research preview: флаги и протокол могут измениться.
* Telegram-бот видит только новые сообщения (истории у Bot API нет) — историю хранит сама сессия Claude Code.
* Расшифровка голоса: `WHISPER_MODEL` / `WHISPER_LANG` в `.env`. Для слабого VPS возьмите модель поменьше (`base`).

## Разработка

```sh
bun test                         # хук, база чатов
bun scripts/mock-telegram.ts     # поддельный Telegram API для проверки без токена (TELEGRAM_API_ROOT)
```

Лицензия Apache-2.0; части `src/server.ts` основан на официальном плагине Telegram от Anthropic (см. `NOTICE`).

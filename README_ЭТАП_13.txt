Этап 13 — PostgreSQL (Neon) для Tic-Tac-Toe

1. Если необходимо сохранить уже созданные на Render аккаунты и историю,
   сначала остановитесь и организуйте перенос старой SQLite. Этот патч
   не копирует автоматически данные из SQLite в PostgreSQL.
   Локальный database.sqlite не удаляется и не изменяется при распаковке.

2. Распакуйте архив в корневую папку проекта Tic-tac-Toe (где .git,
   back-end, front-end и desktop). Подтвердите замену имеющихся файлов.
   Файлы lan.py и realtime.py не изменяются. Сборки Windows и Android
   пока не нужно пересобирать.

3. В PowerShell в корне проекта:
   git status --short
   git add back-end/app.py back-end/database.py back-end/online.py back-end/requirements.txt tests/backend.test.py tests/database.test.py
   git commit -m "Add PostgreSQL support for Neon"
   git push

4. В Render: Web Service -> Environment. DATABASE_URL должна содержать
   строку подключения Neon (не раскрывайте её и не загружайте в GitHub).
   SECRET_KEY и остальные переменные оставьте без изменений.
   Если Auto-Deploy не запустился, Manual Deploy -> Deploy latest commit.
   Dockerfile сам установит зависимости и вызовет init_db().

5. В логах ожидаем Database initialized: postgresql.
   Проверьте https://tic-tac-toe-hjdw.onrender.com/api/db-health
   Ожидаемый результат: {"connected":true,"database":"postgresql"}.
   Если connected=false или возникла ошибка сборки, отправьте только
   текст ошибки без строки DATABASE_URL, паролей и SECRET_KEY.

6. Зарегистрируйте тестового пользователя через публичный сайт, проверьте
   вход, чат, матч, таблицу рейтинга и историю. Убедитесь, что после
   повторного Deploy тот же пользователь может войти.

7. Для локальных тестов (если DATABASE_URL не задана) используется SQLite.
   Из корня проекта:
   .\back-end\.venv\Scripts\python.exe -m pip install -r back-end\requirements.txt
   .\back-end\.venv\Scripts\python.exe tests\database.test.py
   .\back-end\.venv\Scripts\python.exe tests\backend.test.py

Что сделано:
- PostgreSQL выбирается только при наличии DATABASE_URL; без нее SQLite.
- Соединение с Neon по TLS с проверкой сертификата.
- Таблицы создаются при старте сервера, не при каждом запросе PostgreSQL.
- Изменены запросы для совместимости двух СУБД, сохранены поля JSON.
- Транзакционные блокировки игры и начисления рейтинга.
- /api/health показывает выбранную СУБД, /api/db-health проверяет подключение.
- Офлайн, LAN, интерфейс и WebSocket-обработчики не менялись.

Проверки: локальные тесты SQLite и тесты интерфейса/настольного LAN прошли.
Адаптер PostgreSQL проверен с имитацией драйвера; реальный Neon не проверялся
до обновления Render. Запуск на Render будет первым интеграционным тестом.

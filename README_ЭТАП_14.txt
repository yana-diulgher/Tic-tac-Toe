Этап 14 — единый профиль и гостевой режим, Windows/Android 1.2.0

Что изменено:
* В обеих сборках используется один и тот же profile.html. Старые native-profile.html и native-profile.js только перенаправляют на профиль; отдельного интерфейса больше нет.
* Убраны кнопки «Сервер», «Войти в сеть», выбор локального профиля и настройки адреса из меню Windows.
* В гостевом режиме: «Уведомления» и «Войти / регистрация», аватар Г, ник Гость, рейтинг —. Компоновка совпадает с сетевым профилем.
* Все интернет-кнопки доступны для нажатия, но при отсутствии подключения показывают сообщение. Два игрока, бот и LAN работают без общего сервера.
* При запуске показывается профиль и проверяется доступность общего сервера. На гостевом профиле проверка повторяется каждые 20 секунд и при появлении сети; активная офлайн-игра/LAN не перенаправляются автоматически.
* URL из release-config.json фиксирован; старые пользовательские настройки адреса не используются. Данные аккаунтов не затронуты, сессия может восстановиться при подключении.
* Серверный Python, PostgreSQL/Neon и правила игры не изменялись.

Установка исходников:
Распакуй архив прямо в корень существующего Tic-tac-Toe, подтверди замену. Не удаляй остальной проект. Сохрани существующие папки back-end, android, desktop и front-end.

Публикация:
Из корня проекта выполни:
  git status --short
  git add front-end/html/profile.html front-end/html/native-profile.html front-end/js/connectivity.js front-end/js/profile.js front-end/js/native-profile.js front-end/sw.js desktop/client-main.js desktop/client-server.js desktop/package.json desktop/package-lock.json android/app/build.gradle android/app/src/main/java/com/tictactoe/game/MainActivity.java android/app/src/main/java/com/tictactoe/game/LocalServer.java release-config.json build-windows.ps1 tests/native-client.test.cjs tests/guest-profile.test.cjs README_ЭТАП_14.txt
  git commit -m "Unify online and offline guest profile"
  git push
Дождись Your service is live в Render: это обновит сетевой профиль. Не изменяй переменные Neon и Render.

Windows (сборка из корня):
  cd desktop
  npm ci
  npm run build
  explorer .\dist
Новый установщик: desktop\dist\Tic-Tac-Toe-Setup-1.2.0.exe
Закрой предыдущий EXE перед сборкой и установкой.

Android (из папки desktop):
  cd ..\android
  $env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
  .\gradlew.bat testDebugUnitTest assembleDebug
  explorer .\app\build\outputs\apk\debug
Новый APK: android\app\build\outputs\apk\debug\app-debug.apk.
Версия 1.2.0, тот же applicationId, для обновления должен совпадать ключ подписи с прежней сборкой.

Проверка:
1. Запусти оба приложения с интернетом и проверь старые аккаунты.
2. Отключи интернет, оставив Wi-Fi для LAN. Мой профиль должен стать гостевым. Нажми уведомления, вход/регистрацию, онлайн, друзья, чат, рейтинг, историю, изменение фото: сообщение об отсутствии подключения.
3. Проверь режим двух игроков, бота и LAN. Включи интернет, выйди из игры в профиль и дождись подключения (при спящем Render может потребоваться больше времени).
4. Повтори тест после перезапуска приложения с выключенным Интернетом.

Проверено в среде разработки: 5 Node.js наборов тестов, в том числе гостевой профиль и отказ/восстановление сервера через локальный HTTP, переходы по кнопкам, LAN и старые интерфейсные тесты. EXE/APK заново собираются у тебя; Android WebView и Electron на реальных устройствах нужно проверить после установки.

const { app, BrowserWindow, dialog, net } = require('electron');
const { spawn, spawnSync } = require('child_process');
const path = require('path');
const crypto = require('crypto');

const https = process.env.HTTPS === '1';
const serverURL = `${https ? 'https' : 'http'}://127.0.0.1:4000`;
const startupId = crypto.randomUUID();
let serverProcess, serverError, mainWindow;
const hasLock = app.requestSingleInstanceLock();
if (!hasLock) app.quit();
app.on("second-instance", () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
});

function startServer() {
    const backend = path.join(__dirname, '../back-end');
    // npm start runs the current source, not an outdated server.exe.
    // An installed app runs the packaged Python executable.
    const program = app.isPackaged
        ? path.join(process.resourcesPath, 'server.exe')
        : path.join(backend, '.venv', 'Scripts', 'python.exe');
    const args = app.isPackaged ? [] : ['app.py'];
    serverProcess = spawn(program, args, {
        cwd: app.isPackaged ? process.resourcesPath : backend,
        windowsHide: true,
        env: { ...process.env, TTT_STARTUP_ID: startupId }
    });
    serverProcess.stdout.on('data', data => console.log(data.toString()));
    serverProcess.stderr.on('data', data => console.error(data.toString()));
    serverProcess.on('error', error => { serverError = error; });
}

function createWindow() {
    const win = mainWindow = new BrowserWindow({
        width: 1000,
        height: 800,
        minWidth: 400,
        minHeight: 600,
        title: 'Tic-Tac-Toe',
        autoHideMenuBar: true,
        webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true }
    });
    // Chromium verifies the TLS certificate normally. No certificate bypass.
    win.loadURL(serverURL + '/profile');
}

async function waitForServer() {
    for (let i = 0; i < 100; i++) {
        if (serverError) throw serverError;
        if (serverProcess.exitCode !== null) throw new Error('Сервер завершился. Проверь порт 4000, зависимости и TLS-сертификат.');
        try {
            // net.fetch uses Chromium's network stack and its certificate trust.
            const response = await net.fetch(serverURL + '/api/health', {
                cache: 'no-store', signal: AbortSignal.timeout(1000)
            });
            if (response.ok) {
                const data = await response.json();
                if (data.app === 'Tic-Tac-Toe' && data.startup === startupId && data.secure === https) return;
            }
        } catch {}
        await new Promise(resolve => setTimeout(resolve, 300));
    }
    throw new Error('Сервер не запустился. Проверь порт 4000 и доверие к сертификату HTTPS.');
}

if (hasLock) app.whenReady().then(async () => {
    try {
        startServer();
        await waitForServer();
        createWindow();
    } catch (error) {
        dialog.showErrorBox('Ошибка запуска', error.message);
        app.quit();
    }
});

app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => {
    if (serverProcess?.pid && serverProcess.exitCode === null) {
        const result = spawnSync('taskkill.exe', ['/PID', String(serverProcess.pid), '/T', '/F'], {
            windowsHide: true, timeout: 5000
        });
        if (result.error || result.status !== 0) console.error("Server cleanup:", result.error || result.stderr?.toString());
    }
});

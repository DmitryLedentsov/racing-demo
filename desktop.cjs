const { app, BrowserWindow } = require('electron');
const path = require('node:path');

app.commandLine.appendSwitch('ozone-platform', 'wayland');

let win;

app.whenReady().then(async () => {
    win = new BrowserWindow({
        width: 1600,
        height: 900,
        title: 'Nightshift',
        backgroundColor: '#000000',
        autoHideMenuBar: true,
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
            backgroundThrottling: false
        }
    });

    await win.loadURL('http://127.0.0.1:8000');
});

app.on('window-all-closed', () => {
    app.quit();
});
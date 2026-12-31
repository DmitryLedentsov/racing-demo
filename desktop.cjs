const { app, BrowserWindow } = require('electron');
// Chromium startup switches must be set before the first renderer is created.
// Keep the user's explicit ANGLE/Ozone switches and probe WebGL extensions in-game.
if (!app.commandLine.hasSwitch('ozone-platform')) app.commandLine.appendSwitch('ozone-platform', 'wayland');
if (process.env.NIGHTSHIFT_WEBGL_DRAFT === '1' || process.argv.includes('--nightshift-webgl-draft')) {
    app.commandLine.appendSwitch('enable-webgl-draft-extensions');
}
const angle = process.env.NIGHTSHIFT_GPU_BACKEND;
if (['gl', 'vulkan', 'swiftshader'].includes(angle) && !app.commandLine.hasSwitch('use-angle')) {
    if (!app.commandLine.hasSwitch('use-gl')) app.commandLine.appendSwitch('use-gl', 'angle');
    app.commandLine.appendSwitch('use-angle', angle);
}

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

    await win.loadURL(process.env.NIGHTSHIFT_URL || 'http://127.0.0.1:8000');
});

app.on('window-all-closed', () => {
    app.quit();
});

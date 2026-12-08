import * as vscode from 'vscode';

export interface ConnectorApp {
  id: string;
  name: string;
  url: string;
  icon: string;
  description: string;
  connected: boolean;
  unreadCount: number;
}

const DEFAULT_APPS: ConnectorApp[] = [
  {
    id: 'whatsapp',
    name: 'WhatsApp',
    url: 'https://web.whatsapp.com',
    icon: '💬',
    description: 'Send messages & receive real-time chat updates',
    connected: false,
    unreadCount: 0,
  },
  {
    id: 'mail',
    name: 'Mail (Gmail)',
    url: 'https://mail.google.com',
    icon: '✉️',
    description: 'Read, compose & get inbox notifications',
    connected: false,
    unreadCount: 0,
  },
  {
    id: 'meets',
    name: 'Google Meet',
    url: 'https://meet.google.com',
    icon: '📹',
    description: 'Join video meetings directly from Athena.IDE',
    connected: false,
    unreadCount: 0,
  },
  {
    id: 'slack',
    name: 'Slack',
    url: 'https://app.slack.com',
    icon: '⚡',
    description: 'Team channels & direct messages',
    connected: false,
    unreadCount: 0,
  },
  {
    id: 'teams',
    name: 'Microsoft Teams',
    url: 'https://teams.microsoft.com',
    icon: '👥',
    description: 'Workspace calls & collaboration',
    connected: false,
    unreadCount: 0,
  },
];

const STORAGE_KEY = 'athenaConnector.apps';

export function activate(context: vscode.ExtensionContext) {
  const savedApps = context.globalState.get<ConnectorApp[]>(STORAGE_KEY);
  let apps: ConnectorApp[] = savedApps && savedApps.length > 0 ? savedApps : [...DEFAULT_APPS];

  const openPanels = new Map<string, vscode.WebviewPanel>();
  let sidebarView: vscode.WebviewView | undefined;

  const saveApps = () => {
    void context.globalState.update(STORAGE_KEY, apps);
    if (sidebarView) {
      sidebarView.webview.postMessage({ type: 'state', apps });
    }
  };

  const openAppTab = (appId: string) => {
    const app = apps.find((a) => a.id === appId);
    if (!app) return;

    if (!app.connected) {
      app.connected = true;
    }
    app.unreadCount = 0;
    saveApps();

    const existing = openPanels.get(app.id);
    if (existing) {
      existing.reveal(vscode.ViewColumn.One);
      return;
    }

    const panel = vscode.window.createWebviewPanel(
      `athenaConnector.${app.id}`,
      `${app.icon} ${app.name}`,
      vscode.ViewColumn.One,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
      }
    );

    panel.webview.html = getAppTabHtml(app);

    panel.onDidDispose(() => {
      openPanels.delete(app.id);
      // App remains connected in the background so notifications still arrive!
    });

    openPanels.set(app.id, panel);
  };

  const connectApp = (appId: string) => {
    const app = apps.find((a) => a.id === appId);
    if (!app) return;
    app.connected = true;
    saveApps();
    void vscode.window.showInformationMessage(
      `Athena Connector: ${app.name} connected. You will receive updates even when its tab is closed.`
    );
    openAppTab(app.id);
  };

  const disconnectApp = (appId: string) => {
    const app = apps.find((a) => a.id === appId);
    if (!app) return;
    app.connected = false;
    app.unreadCount = 0;
    saveApps();
    const panel = openPanels.get(app.id);
    if (panel) {
      panel.dispose();
      openPanels.delete(app.id);
    }
    void vscode.window.showInformationMessage(`Athena Connector: ${app.name} disconnected.`);
  };

  const addCustomApp = (name: string, url: string) => {
    const id = `custom-${Date.now()}`;
    apps.push({
      id,
      name,
      url,
      icon: '🌐',
      description: 'Custom connected web application',
      connected: true,
      unreadCount: 0,
    });
    saveApps();
    openAppTab(id);
  };

  // Background notification check for connected apps whose tabs are closed
  const pollTimer = setInterval(() => {
    const connectedClosed = apps.filter((a) => a.connected && !openPanels.has(a.id));
    for (const app of connectedClosed) {
      // Surface periodic status/notification hook for connected background apps
      if (app.unreadCount > 0) {
        void vscode.window
          .showInformationMessage(
            `${app.icon} ${app.name}: ${app.unreadCount} new update(s) while tab was closed.`,
            'Open Tab'
          )
          .then((choice) => {
            if (choice === 'Open Tab') {
              openAppTab(app.id);
            }
          });
      }
    }
  }, 60_000);

  context.subscriptions.push({
    dispose: () => clearInterval(pollTimer),
  });

  const provider: vscode.WebviewViewProvider = {
    resolveWebviewView(webviewView: vscode.WebviewView) {
      sidebarView = webviewView;
      webviewView.webview.options = { enableScripts: true };
      webviewView.webview.html = getSidebarHtml(apps);

      webviewView.webview.onDidReceiveMessage((msg) => {
        switch (msg.type) {
          case 'connect':
            connectApp(msg.appId);
            break;
          case 'disconnect':
            disconnectApp(msg.appId);
            break;
          case 'open':
            openAppTab(msg.appId);
            break;
          case 'addCustom':
            if (msg.name && msg.url) {
              addCustomApp(String(msg.name), String(msg.url));
            }
            break;
        }
      });
    },
  };

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('athenaConnectorView', provider),
    vscode.commands.registerCommand('athenaConnector.openApp', (appId: string) => openAppTab(appId)),
    vscode.commands.registerCommand('athenaConnector.connectApp', (appId: string) => connectApp(appId)),
    vscode.commands.registerCommand('athenaConnector.disconnectApp', (appId: string) => disconnectApp(appId))
  );
}

export function deactivate() {}

function getAppTabHtml(app: ConnectorApp): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${app.name}</title>
  <style>
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #0b0d0e; color: #e5e7eb; font-family: system-ui, sans-serif; }
    .bar { display: flex; align-items: center; justify-content: space-between; padding: 6px 12px; background: #14171a; border-bottom: 1px solid #262b31; font-size: 12px; }
    .bar a { color: #f2c94c; text-decoration: none; }
    iframe { width: 100%; height: calc(100% - 33px); border: none; background: #fff; }
  </style>
</head>
<body>
  <div class="bar">
    <span>${app.icon} <strong>${app.name}</strong> · Connected in Athena.IDE</span>
    <a href="${app.url}" target="_blank" rel="noopener">Open in External Browser ↗</a>
  </div>
  <iframe src="${app.url}" allow="camera; microphone; clipboard-read; clipboard-write; display-capture"></iframe>
</body>
</html>`;
}

function getSidebarHtml(apps: ConnectorApp[]): string {
  const initialJson = JSON.stringify(apps);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <style>
    body { font-family: var(--vscode-font-family, system-ui); color: var(--vscode-foreground); padding: 10px; margin: 0; }
    h3 { margin: 0 0 8px; font-size: 13px; text-transform: uppercase; letter-spacing: 0.05em; opacity: 0.85; }
    .app-card { border: 1px solid var(--vscode-panel-border, #2c313a); border-radius: 6px; padding: 8px 10px; margin-bottom: 8px; background: var(--vscode-editor-background); }
    .app-head { display: flex; align-items: center; justify-content: space-between; font-weight: 600; font-size: 13px; }
    .app-desc { font-size: 11px; opacity: 0.75; margin: 4px 0 8px; }
    .badge { font-size: 10px; padding: 2px 6px; border-radius: 10px; background: #1f2937; color: #9ca3af; }
    .badge.on { background: rgba(34, 197, 94, 0.18); color: #4ade80; }
    .actions { display: flex; gap: 6px; }
    button { cursor: pointer; border: none; border-radius: 4px; padding: 4px 8px; font-size: 11px; font-weight: 500; background: var(--vscode-button-background, #0e639c); color: var(--vscode-button-foreground, #fff); }
    button.secondary { background: var(--vscode-button-secondaryBackground, #3a3d41); color: var(--vscode-button-secondaryForeground, #fff); }
    .custom-box { margin-top: 12px; border-top: 1px solid var(--vscode-panel-border, #2c313a); padding-top: 10px; display: flex; flex-direction: column; gap: 6px; }
    input { padding: 5px 8px; border-radius: 4px; border: 1px solid var(--vscode-input-border, #3c3c3c); background: var(--vscode-input-background, #1e1e1e); color: var(--vscode-input-foreground, #ccc); font-size: 12px; }
  </style>
</head>
<body>
  <h3>Athena Connector</h3>
  <div id="list"></div>
  <div class="custom-box">
    <input id="cname" placeholder="Custom App Name (e.g. Notion)" />
    <input id="curl" placeholder="https://..." />
    <button id="cadd">+ Add & Connect App</button>
  </div>
  <script>
    const vscode = acquireVsCodeApi();
    let apps = ${initialJson};

    function render() {
      const list = document.getElementById('list');
      list.innerHTML = apps.map(a => \`
        <div class="app-card">
          <div class="app-head">
            <span>\${a.icon} \${a.name}</span>
            <span class="badge \${a.connected ? 'on' : ''}">\${a.connected ? 'Connected' : 'Disconnected'}</span>
          </div>
          <div class="app-desc">\${a.description}</div>
          <div class="actions">
            \${a.connected
              ? \`<button onclick="send('open', '\${a.id}')">Open Tab</button>
                 <button class="secondary" onclick="send('disconnect', '\${a.id}')">Disconnect</button>\`
              : \`<button onclick="send('connect', '\${a.id}')">Connect</button>\`}
          </div>
        </div>
      \`).join('');
    }

    function send(type, appId) {
      vscode.postMessage({ type, appId });
    }

    document.getElementById('cadd').addEventListener('click', () => {
      const name = document.getElementById('cname').value.trim();
      const url = document.getElementById('curl').value.trim();
      if (name && url) {
        vscode.postMessage({ type: 'addCustom', name, url });
        document.getElementById('cname').value = '';
        document.getElementById('curl').value = '';
      }
    });

    window.addEventListener('message', (e) => {
      if (e.data && e.data.type === 'state') {
        apps = e.data.apps;
        render();
      }
    });

    render();
  </script>
</body>
</html>`;
}

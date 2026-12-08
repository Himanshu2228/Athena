"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.activate = activate;
exports.deactivate = deactivate;
const vscode = __importStar(require("vscode"));
const DEFAULT_APPS = [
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
function normalizeHttpUrl(raw) {
    const trimmed = raw.trim();
    if (!trimmed) {
        return undefined;
    }
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    try {
        const parsed = new URL(withScheme);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            return undefined;
        }
        return parsed.toString();
    }
    catch {
        return undefined;
    }
}
function activate(context) {
    const savedApps = context.globalState.get(STORAGE_KEY);
    let apps = savedApps && savedApps.length > 0
        ? savedApps.map((a) => ({ ...a }))
        : DEFAULT_APPS.map((a) => ({ ...a }));
    let sidebarView;
    const saveApps = () => {
        void context.globalState.update(STORAGE_KEY, apps);
        if (sidebarView) {
            void sidebarView.webview.postMessage({ type: 'state', apps });
        }
    };
    const openAppTab = async (appId) => {
        const app = apps.find((a) => a.id === appId);
        if (!app) {
            return;
        }
        if (!app.connected) {
            app.connected = true;
        }
        app.unreadCount = 0;
        saveApps();
        let reuseUrlFilter;
        try {
            reuseUrlFilter = `*://${new URL(app.url).host}/**`;
        }
        catch {
            reuseUrlFilter = undefined;
        }
        // Use Athena.IDE's native Integrated Browser (WebContentsView) instead of an iframe
        // so apps like Gmail, WhatsApp Web, Meet, Slack, and Teams aren't blocked by X-Frame-Options/CSP.
        try {
            await vscode.commands.executeCommand('workbench.action.browser.open', {
                url: app.url,
                reuseUrlFilter,
            });
        }
        catch {
            await vscode.env.openExternal(vscode.Uri.parse(app.url));
        }
    };
    const connectApp = async (appId) => {
        const app = apps.find((a) => a.id === appId);
        if (!app) {
            return;
        }
        app.connected = true;
        saveApps();
        await openAppTab(app.id);
    };
    const disconnectApp = (appId) => {
        const app = apps.find((a) => a.id === appId);
        if (!app) {
            return;
        }
        app.connected = false;
        app.unreadCount = 0;
        saveApps();
        void vscode.window.showInformationMessage(`Athena Connector: ${app.name} disconnected.`);
    };
    const addCustomApp = async (name, rawUrl) => {
        const url = normalizeHttpUrl(rawUrl);
        if (!url) {
            void vscode.window.showErrorMessage('Athena Connector: Enter a valid http:// or https:// URL.');
            return;
        }
        const id = `custom-${Date.now()}`;
        apps.push({
            id,
            name: name.trim(),
            url,
            icon: '🌐',
            description: url,
            connected: true,
            unreadCount: 0,
        });
        saveApps();
        await openAppTab(id);
    };
    const removeCustomApp = (appId) => {
        if (!appId.startsWith('custom-')) {
            return;
        }
        apps = apps.filter((a) => a.id !== appId);
        saveApps();
    };
    const provider = {
        resolveWebviewView(webviewView) {
            sidebarView = webviewView;
            webviewView.webview.options = { enableScripts: true };
            webviewView.webview.html = getSidebarHtml(apps);
            webviewView.onDidDispose(() => {
                if (sidebarView === webviewView) {
                    sidebarView = undefined;
                }
            });
            webviewView.webview.onDidReceiveMessage(async (msg) => {
                switch (msg?.type) {
                    case 'ready':
                        void webviewView.webview.postMessage({ type: 'state', apps });
                        break;
                    case 'connect':
                        await connectApp(String(msg.appId ?? ''));
                        break;
                    case 'disconnect':
                        disconnectApp(String(msg.appId ?? ''));
                        break;
                    case 'open':
                        await openAppTab(String(msg.appId ?? ''));
                        break;
                    case 'openExternal': {
                        const target = apps.find((a) => a.id === String(msg.appId ?? ''));
                        if (target) {
                            await vscode.env.openExternal(vscode.Uri.parse(target.url));
                        }
                        break;
                    }
                    case 'removeCustom':
                        removeCustomApp(String(msg.appId ?? ''));
                        break;
                    case 'addCustom':
                        if (msg.name && msg.url) {
                            await addCustomApp(String(msg.name), String(msg.url));
                        }
                        break;
                }
            });
        },
    };
    context.subscriptions.push(vscode.window.registerWebviewViewProvider('athenaConnectorView', provider), vscode.commands.registerCommand('athenaConnector.openApp', (appId) => openAppTab(appId)), vscode.commands.registerCommand('athenaConnector.connectApp', (appId) => connectApp(appId)), vscode.commands.registerCommand('athenaConnector.disconnectApp', (appId) => disconnectApp(appId)));
}
function deactivate() { }
function getSidebarHtml(apps) {
    const initialJson = JSON.stringify(apps).replace(/</g, '\\u003c');
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <style>
    * { box-sizing: border-box; }
    body { font-family: var(--vscode-font-family, system-ui); color: var(--vscode-foreground); padding: 10px; margin: 0; }
    h3 { margin: 0 0 8px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; opacity: 0.85; }
    .app-card { border: 1px solid var(--vscode-panel-border, #2c313a); border-radius: 6px; padding: 8px 10px; margin-bottom: 8px; background: var(--vscode-editor-background); }
    .app-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-weight: 600; font-size: 13px; }
    .app-desc { font-size: 11px; opacity: 0.75; margin: 4px 0 8px; word-break: break-word; }
    .badge { font-size: 10px; padding: 2px 6px; border-radius: 10px; background: rgba(128,128,128,0.18); color: var(--vscode-descriptionForeground); white-space: nowrap; }
    .badge.on { background: rgba(34, 197, 94, 0.18); color: #4ade80; }
    .actions { display: flex; gap: 6px; flex-wrap: wrap; }
    button { cursor: pointer; border: none; border-radius: 4px; padding: 4px 8px; font-size: 11px; font-weight: 500; background: var(--vscode-button-background, #0e639c); color: var(--vscode-button-foreground, #fff); }
    button:hover { opacity: 0.92; }
    button.secondary { background: var(--vscode-button-secondaryBackground, #3a3d41); color: var(--vscode-button-secondaryForeground, #fff); }
    .custom-box { margin-top: 12px; border-top: 1px solid var(--vscode-panel-border, #2c313a); padding-top: 10px; display: flex; flex-direction: column; gap: 6px; }
    input { width: 100%; padding: 5px 8px; border-radius: 4px; border: 1px solid var(--vscode-input-border, #3c3c3c); background: var(--vscode-input-background, #1e1e1e); color: var(--vscode-input-foreground, #ccc); font-size: 12px; }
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
    const listEl = document.getElementById('list');
    const cnameEl = document.getElementById('cname');
    const curlEl = document.getElementById('curl');

    function esc(str) {
      return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function render() {
      listEl.innerHTML = apps.map(a => {
        const actions = a.connected
          ? '<button data-action="open" data-id="' + esc(a.id) + '">Open Tab</button>' +
            '<button class="secondary" data-action="openExternal" data-id="' + esc(a.id) + '">Browser</button>' +
            '<button class="secondary" data-action="disconnect" data-id="' + esc(a.id) + '">Disconnect</button>'
          : '<button data-action="connect" data-id="' + esc(a.id) + '">Connect & Open</button>';
        const removeBtn = String(a.id).startsWith('custom-')
          ? '<button class="secondary" data-action="removeCustom" data-id="' + esc(a.id) + '">Remove</button>'
          : '';
        return '<div class="app-card">' +
          '<div class="app-head">' +
            '<span>' + esc(a.icon) + ' ' + esc(a.name) + '</span>' +
            '<span class="badge ' + (a.connected ? 'on' : '') + '">' + (a.connected ? 'Connected' : 'Ready') + '</span>' +
          '</div>' +
          '<div class="app-desc">' + esc(a.description) + '</div>' +
          '<div class="actions">' + actions + removeBtn + '</div>' +
        '</div>';
      }).join('');
    }

    listEl.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('button[data-action]') : null;
      if (!btn) return;
      vscode.postMessage({ type: btn.getAttribute('data-action'), appId: btn.getAttribute('data-id') });
    });

    function addCustom() {
      const name = cnameEl.value.trim();
      const url = curlEl.value.trim();
      if (name && url) {
        vscode.postMessage({ type: 'addCustom', name, url });
        cnameEl.value = '';
        curlEl.value = '';
      }
    }

    document.getElementById('cadd').addEventListener('click', addCustom);
    curlEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addCustom();
      }
    });

    window.addEventListener('message', (e) => {
      if (e.data && e.data.type === 'state' && Array.isArray(e.data.apps)) {
        apps = e.data.apps;
        render();
      }
    });

    render();
    vscode.postMessage({ type: 'ready' });
  </script>
</body>
</html>`;
}
//# sourceMappingURL=extension.js.map
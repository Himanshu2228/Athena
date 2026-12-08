import * as vscode from 'vscode';

export interface TaskItem {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  completed: boolean;
  createdAt: number;
  completedAt?: number;
}

const TASKS_KEY = 'athenaTaskManager.tasks';
const INTERVAL_KEY = 'athenaTaskManager.intervalMinutes';

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

export function activate(context: vscode.ExtensionContext) {
  let tasks: TaskItem[] = context.globalState.get<TaskItem[]>(TASKS_KEY) ?? [];
  let intervalMinutes: number = context.globalState.get<number>(INTERVAL_KEY) ?? 30;
  let sidebarView: vscode.WebviewView | undefined;
  let reminderTimer: ReturnType<typeof setInterval> | undefined;

  const saveState = () => {
    void context.globalState.update(TASKS_KEY, tasks);
    void context.globalState.update(INTERVAL_KEY, intervalMinutes);
    if (sidebarView) {
      sidebarView.webview.postMessage({ type: 'state', tasks, intervalMinutes });
    }
  };

  const showReminderPopup = () => {
    const today = todayStr();
    const pendingToday = tasks.filter((t) => t.date === today && !t.completed);
    if (pendingToday.length === 0) return;

    const preview = pendingToday
      .slice(0, 3)
      .map((t) => `• ${t.title}`)
      .join('  ');
    const extra = pendingToday.length > 3 ? ` (+${pendingToday.length - 3} more)` : '';

    void vscode.window
      .showInformationMessage(
        `⏰ Athena Task Reminder (${pendingToday.length} pending today): ${preview}${extra}`,
        'Open Task Manager',
        'Dismiss'
      )
      .then((choice) => {
        if (choice === 'Open Task Manager') {
          void vscode.commands.executeCommand('athenaTaskManagerView.focus');
        }
      });
  };

  const restartTimer = () => {
    if (reminderTimer) {
      clearInterval(reminderTimer);
    }
    const ms = Math.max(1, intervalMinutes) * 60_000;
    reminderTimer = setInterval(showReminderPopup, ms);
  };

  restartTimer();
  context.subscriptions.push({
    dispose: () => {
      if (reminderTimer) clearInterval(reminderTimer);
    },
  });

  const provider: vscode.WebviewViewProvider = {
    resolveWebviewView(webviewView: vscode.WebviewView) {
      sidebarView = webviewView;
      webviewView.webview.options = { enableScripts: true };
      webviewView.webview.html = getTaskManagerHtml(tasks, intervalMinutes);

      webviewView.webview.onDidReceiveMessage((msg) => {
        switch (msg.type) {
          case 'addTask': {
            const title = String(msg.title ?? '').trim();
            if (!title) break;
            tasks.unshift({
              id: `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              title,
              date: todayStr(),
              completed: false,
              createdAt: Date.now(),
            });
            saveState();
            break;
          }
          case 'toggleTask': {
            const task = tasks.find((t) => t.id === msg.id);
            if (task) {
              task.completed = !task.completed;
              task.completedAt = task.completed ? Date.now() : undefined;
              saveState();
            }
            break;
          }
          case 'deleteTask': {
            tasks = tasks.filter((t) => t.id !== msg.id);
            saveState();
            break;
          }
          case 'setInterval': {
            const mins = Number(msg.minutes);
            if (Number.isFinite(mins) && mins >= 1) {
              intervalMinutes = Math.round(mins);
              saveState();
              restartTimer();
              void vscode.window.showInformationMessage(
                `Athena Task Manager: Pop-up reminder set to every ${intervalMinutes} minute(s).`
              );
            }
            break;
          }
          case 'testPopup': {
            showReminderPopup();
            break;
          }
        }
      });
    },
  };

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('athenaTaskManagerView', provider),
    vscode.commands.registerCommand('athenaTaskManager.showReminder', showReminderPopup)
  );
}

export function deactivate() {}

function getTaskManagerHtml(tasks: TaskItem[], intervalMinutes: number): string {
  const initialTasks = JSON.stringify(tasks);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <style>
    body { font-family: var(--vscode-font-family, system-ui); color: var(--vscode-foreground); padding: 10px; margin: 0; font-size: 12px; }
    h3 { margin: 0 0 8px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; opacity: 0.85; }
    .row { display: flex; gap: 6px; margin-bottom: 10px; }
    input { flex: 1; padding: 5px 8px; border-radius: 4px; border: 1px solid var(--vscode-input-border, #3c3c3c); background: var(--vscode-input-background, #1e1e1e); color: var(--vscode-input-foreground, #ccc); font-size: 12px; }
    button { cursor: pointer; border: none; border-radius: 4px; padding: 5px 9px; font-size: 11px; font-weight: 500; background: var(--vscode-button-background, #0e639c); color: var(--vscode-button-foreground, #fff); }
    button.secondary { background: var(--vscode-button-secondaryBackground, #3a3d41); color: var(--vscode-button-secondaryForeground, #fff); }
    .reminder-box { border: 1px solid var(--vscode-panel-border, #2c313a); border-radius: 6px; padding: 8px; margin-bottom: 12px; background: var(--vscode-editor-background); }
    .task-item { display: flex; align-items: center; justify-content: space-between; padding: 6px 8px; border-radius: 4px; margin-bottom: 4px; background: var(--vscode-editor-background); border: 1px solid var(--vscode-panel-border, #2c313a); }
    .task-item.done span.title { text-decoration: line-through; opacity: 0.55; }
    .task-left { display: flex; align-items: center; gap: 6px; flex: 1; cursor: pointer; }
    .date-header { font-size: 11px; font-weight: 600; opacity: 0.7; margin: 10px 0 4px; }
  </style>
</head>
<body>
  <h3>Today's Tasks</h3>
  <div class="row">
    <input id="newTask" placeholder="Add a task for today..." />
    <button id="addBtn">Add</button>
  </div>

  <div class="reminder-box">
    <div style="margin-bottom:6px;font-weight:600;">⏰ Pop-up Reminder Interval (min)</div>
    <div class="row" style="margin-bottom:0;">
      <input id="intervalInput" type="number" min="1" value="${intervalMinutes}" />
      <button id="saveInterval">Save</button>
      <button class="secondary" id="testPopup">Test</button>
    </div>
  </div>

  <div id="todayList"></div>

  <h3 style="margin-top:14px;">Task History</h3>
  <div id="historyList"></div>

  <script>
    const vscode = acquireVsCodeApi();
    let tasks = ${initialTasks};
    const today = new Date().toISOString().slice(0, 10);

    function render() {
      const todayTasks = tasks.filter(t => t.date === today);
      const historyTasks = tasks.filter(t => t.date !== today);

      document.getElementById('todayList').innerHTML = todayTasks.length
        ? todayTasks.map(renderTask).join('')
        : '<div style="opacity:0.6;">No tasks for today yet.</div>';

      const byDate = {};
      for (const t of historyTasks) {
        (byDate[t.date] = byDate[t.date] || []).push(t);
      }
      const dates = Object.keys(byDate).sort().reverse();
      document.getElementById('historyList').innerHTML = dates.length
        ? dates.map(d => \`<div class="date-header">\${d}</div>\` + byDate[d].map(renderTask).join('')).join('')
        : '<div style="opacity:0.6;">No previous task history yet.</div>';
    }

    function renderTask(t) {
      return \`
        <div class="task-item \${t.completed ? 'done' : ''}">
          <div class="task-left" onclick="toggle('\${t.id}')">
            <input type="checkbox" \${t.completed ? 'checked' : ''} />
            <span class="title">\${t.title}</span>
          </div>
          <button class="secondary" onclick="del('\${t.id}')">✕</button>
        </div>
      \`;
    }

    function toggle(id) { vscode.postMessage({ type: 'toggleTask', id }); }
    function del(id) { vscode.postMessage({ type: 'deleteTask', id }); }

    document.getElementById('addBtn').addEventListener('click', () => {
      const input = document.getElementById('newTask');
      if (input.value.trim()) {
        vscode.postMessage({ type: 'addTask', title: input.value.trim() });
        input.value = '';
      }
    });

    document.getElementById('saveInterval').addEventListener('click', () => {
      const mins = Number(document.getElementById('intervalInput').value);
      vscode.postMessage({ type: 'setInterval', minutes: mins });
    });

    document.getElementById('testPopup').addEventListener('click', () => {
      vscode.postMessage({ type: 'testPopup' });
    });

    window.addEventListener('message', (e) => {
      if (e.data && e.data.type === 'state') {
        tasks = e.data.tasks;
        document.getElementById('intervalInput').value = e.data.intervalMinutes;
        render();
      }
    });

    render();
  </script>
</body>
</html>`;
}

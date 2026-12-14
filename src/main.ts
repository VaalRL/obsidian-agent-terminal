import { Notice, Plugin, TFile, FileSystemAdapter, requestUrl } from 'obsidian';
import { AgentTerminalSettings, CwdMode, mergeSettings } from './core/settings';
import { formatNoteReference, selectionFromEditor, NoteSelection } from './core/NoteReference';
import { AgentTerminalSettingTab } from './ui/SettingsTab';
import { EnvironmentService } from './services/EnvironmentService';
import { TerminalManager } from './core/TerminalManager';
import { quickCommandRegistrations, sameRegistrations, QuickCommandRegistration } from './core/QuickCommands';
import { TerminalView, TERMINAL_VIEW_TYPE } from './ui/TerminalView';
import { PathResolver } from './services/PathResolver';
import { PtyService } from './services/PtyService';
import { ContextService } from './services/ContextService';
import * as path from 'path';
import { NativeInstaller } from './services/NativeInstaller';
import { ConfirmModal } from './ui/ConfirmModal';
import bridgeSource from 'virtual:bridge-source';
import nativeManifest from 'virtual:native-manifest';

// node-pty 下載檔發佈在此 repo 的 GitHub release (tag = manifest.json 的 version)
const RELEASE_REPO = 'VaalRL/obsidian-agent-terminal';

export default class AgentTerminalPlugin extends Plugin {
    declare settings: AgentTerminalSettings;
    terminalManager!: TerminalManager;
    nativeInstaller: NativeInstaller | null = null;
    private registeredQuickCommands: QuickCommandRegistration[] = [];

    async onload() {
        await this.loadSettings();

        // 解決 node-pty 載入問題：寫出外部橋接器，並準備 node-pty 的自動下載
        if (this.app.vault.adapter instanceof FileSystemAdapter) {
            const basePath = this.app.vault.adapter.getBasePath();
            const pluginDir = path.join(basePath, this.manifest.dir ?? '');
            PtyService.initBridge(pluginDir, bridgeSource);
            this.nativeInstaller = new NativeInstaller({
                pluginDir,
                manifest: nativeManifest,
                releaseUrl: `https://github.com/${RELEASE_REPO}/releases/download/${this.manifest.version}`,
                // requestUrl 不受 CORS 限制，且會跟隨 GitHub release 的轉址
                download: async (url) => (await requestUrl({ url })).arrayBuffer
            });
        }

        // 若無設定，自動偵測預設 shell
        if (!this.settings.shellPath) {
            this.settings.shellPath = EnvironmentService.detectDefaultShell();
            await this.saveSettings();
        }

        this.terminalManager = new TerminalManager(this.app, this.settings);

        // 註冊 View
        this.registerView(
            TERMINAL_VIEW_TYPE,
            (leaf) => new TerminalView(leaf, this.settings, PathResolver.resolveCwd(this.app, this.settings), this.nativeInstaller)
        );

        // 註冊 Ribbon 圖示 (快速開啟)
        this.addRibbonIcon('terminal', 'Open terminal', () => {
            void this.terminalManager.activateTerminalView();
        });

        // 註冊指令 (Command Palette)
        this.addCommand({
            id: 'open-terminal',
            name: 'Open terminal',
            callback: () => {
                void this.terminalManager.activateTerminalView();
            }
        });

        this.registerQuickCommands();

        this.addCommand({
            // 對應設定頁的「Button action」；審查規則不建議在指令 id / 名稱中加上 "command"
            id: 'run-default-button-action',
            name: 'Run default button action',
            callback: () => {
                void this.terminalManager.runDefaultQuickCommand().then((result) => {
                    if (result === 'no-default') new Notice('Choose a default quick command in the Agent Terminal settings first.');
                });
            }
        });

        this.addCommand({
            id: 'bootstrap-ai-core',
            name: 'Bootstrap AI core',
            callback: () => {
                void ContextService.performBootstrap(this.app, (request) => ConfirmModal.ask(this.app, request));
            }
        });

        // 把目前的筆記或選取範圍放進 agent 的提示列 (@路徑，不送出)，使用者接著輸入問題
        this.addCommand({
            id: 'add-note-to-terminal-prompt',
            name: 'Add current note to terminal prompt',
            checkCallback: (checking) => {
                const file = this.app.workspace.getActiveFile();
                if (!file) return false;
                if (!checking) void this.addToTerminalPrompt(file);
                return true;
            }
        });

        this.addCommand({
            id: 'add-selection-to-terminal-prompt',
            name: 'Add selection to terminal prompt',
            editorCheckCallback: (checking, editor, info) => {
                const file = info.file;
                if (!file || !editor.somethingSelected()) return false;
                if (!checking) {
                    void this.addToTerminalPrompt(file, selectionFromEditor(editor.getSelection(), editor.getCursor('from'), editor.getCursor('to')));
                }
                return true;
            }
        });

        // 檔案總管等處的檔案右鍵選單
        this.registerEvent(
            this.app.workspace.on('file-menu', (menu, file) => {
                if (!(file instanceof TFile)) return;
                menu.addItem((item) => {
                    item
                        .setTitle('Add to terminal prompt')
                        .setIcon('terminal')
                        .onClick(() => { void this.addToTerminalPrompt(file); });
                });
            })
        );

        // 註冊設定面板
        this.addSettingTab(new AgentTerminalSettingTab(this.app, this));

        // 註冊編輯器右鍵選單 (將選取文字傳送至 Terminal)
        this.registerEvent(
            this.app.workspace.on('editor-menu', (menu, editor, info) => {
                const selection = editor.getSelection();
                const file = info.file;
                if (selection && file) {
                    menu.addItem((item) => {
                        item
                            .setTitle('Add to terminal prompt')
                            .setIcon('message-square-plus')
                            .onClick(() => {
                                void this.addToTerminalPrompt(file, selectionFromEditor(selection, editor.getCursor('from'), editor.getCursor('to')));
                            });
                    });
                }
                if (selection) {
                    menu.addItem((item) => {
                        item
                            .setTitle('Run in terminal')
                            .setIcon('terminal')
                            .onClick(() => {
                                void this.terminalManager.runInTerminal(selection).then((result) => {
                                    if (result === 'unavailable') {
                                        new Notice('The terminal is not ready. Check the message in the terminal, then try again.');
                                    }
                                });
                            });
                    });
                }
            })
        );

        // 監聽檔案切換事件，觸發自動跟隨
        this.registerEvent(
            this.app.workspace.on('file-open', (file: TFile | null) => {
                if (file && this.settings.autoSyncCwd) {
                    void this.terminalManager.syncCwd();
                }
            })
        );
    }

    onunload() {
        // Dispose all open terminal sessions to prevent zombie bridge processes
        const leaves = this.app.workspace.getLeavesOfType(TERMINAL_VIEW_TYPE);
        for (const leaf of leaves) {
            // 延遲載入 (尚未開過) 的分頁沒有 TerminalView，也就沒有要結束的 bridge
            const view = TerminalManager.terminalViewOf(leaf);
            if (view?.ptyService) {
                view.ptyService.dispose();
            }
        }
    }

    /** 把筆記 (或其中的選取範圍) 的引用貼到終端機的提示列；路徑相對於終端機目前的資料夾 */
    private async addToTerminalPrompt(file: TFile, selection?: NoteSelection) {
        const vaultRoot = PathResolver.resolveCwd(this.app, { ...this.settings, cwdMode: CwdMode.VaultRoot });
        const filePath = path.join(vaultRoot, file.path);
        const result = await this.terminalManager.addToPrompt(
            (cwd) => formatNoteReference({ platform: process.platform, cwd, filePath, selection })
        );
        if (result === 'unavailable') {
            new Notice('The terminal is not ready. Check the message in the terminal, then try again.');
        } else if (result === 'needs-bracketed-paste') {
            new Notice('The program in the terminal would run each line of the selection as a command. Start an agent first, then try again.');
        }
    }

    async loadSettings() {
        this.settings = mergeSettings(await this.loadData());
    }

    async saveSettings() {
        await this.saveData(this.settings);
        // 首次安裝時 onload 會在建立 terminalManager 之前先儲存自動偵測的 shell
        if (!this.terminalManager) return;
        this.terminalManager.updateSettings(this.settings);
        this.registerQuickCommands();
        for (const leaf of this.app.workspace.getLeavesOfType(TERMINAL_VIEW_TYPE)) {
            TerminalManager.terminalViewOf(leaf)?.refreshQuickCommandButtons();
        }
    }

    /**
     * 每個 quick command 註冊成一個 Obsidian 指令 (可從指令面板執行、可綁快捷鍵)。
     * 指令 id 使用 quick command 固定的 id，改名不會失去快捷鍵。
     * 設定頁打字時會反覆存檔：只有 id、顯示名稱或清單變動時才重新註冊 (指令內容在執行時才查設定)。
     */
    private registerQuickCommands() {
        const registrations = quickCommandRegistrations(this.settings.quickCommands);
        if (sameRegistrations(registrations, this.registeredQuickCommands)) return;

        for (const { id } of this.registeredQuickCommands) this.removeCommand(id);

        for (const { id, name, quickCommandId } of registrations) {
            this.addCommand({
                id,
                name,
                callback: () => { void this.terminalManager.runQuickCommand(quickCommandId); }
            });
        }
        this.registeredQuickCommands = registrations;
    }
}


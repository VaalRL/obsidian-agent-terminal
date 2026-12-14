import * as path from 'path';

export interface NoteSelection {
    text: string;
    /** 1 起算的行號 */
    fromLine: number;
    toLine: number;
}

export interface NoteReferenceInput {
    platform: string;
    /** 終端機目前的資料夾 (絕對路徑) */
    cwd: string;
    /** 筆記的絕對路徑 */
    filePath: string;
    selection?: NoteSelection;
}

/**
 * 產生放進 agent 提示列的筆記引用文字 (不送出，使用者接著輸入問題)：
 * - `@路徑`：Claude Code、Antigravity CLI、Codex CLI、opencode 都以 @ 引用檔案；就算某個 agent 不把它當附件，
 *   模型也看得到路徑、可以自己讀檔
 * - 路徑相對於終端機目前的資料夾 (agent 以它為工作目錄)，一律用 /；含空白時加上引號
 * - 有選取範圍時附上行號與選取的文字，結尾換行讓使用者在下一行輸入問題
 */
export function formatNoteReference({ platform, cwd, filePath, selection }: NoteReferenceInput): string {
    const p = platform === 'win32' ? path.win32 : path.posix;
    // 不同磁碟機時 path.relative 會回傳絕對路徑
    const relative = p.relative(cwd, filePath).replace(/\\/g, '/');
    const mention = /\s/.test(relative) ? `@"${relative}"` : `@${relative}`;
    if (!selection) return `${mention} `;

    const { text, fromLine, toLine } = selection;
    const lines = fromLine === toLine ? `line ${fromLine}` : `lines ${fromLine}-${toLine}`;
    return `${mention} (${lines}):\n${text}${text.endsWith('\n') ? '' : '\n'}`;
}

/** Obsidian 編輯器的位置 (0 起算) */
interface EditorPositionLike {
    line: number;
    ch: number;
}

/**
 * 由編輯器的選取範圍產生行號 (1 起算)。選取整行時結尾停在下一行的開頭 (ch 為 0)，那一行不算在內。
 */
export function selectionFromEditor(text: string, from: EditorPositionLike, to: EditorPositionLike): NoteSelection {
    const lastLine = to.ch === 0 && to.line > from.line ? to.line - 1 : to.line;
    return { text, fromLine: from.line + 1, toLine: lastLine + 1 };
}

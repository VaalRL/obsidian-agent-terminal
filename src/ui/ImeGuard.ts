import type { IDisposable } from '@xterm/xterm';

/**
 * 修正中文輸入法 (微軟注音、華碩智慧輸入法等) 在 xterm.js 中把整句話重複送出的問題。
 *
 * xterm 從隱藏的 textarea 依位置切出上字的文字，而這個 textarea 只在 Enter、Ctrl+C、失去焦點或貼上時才清空，
 * Backspace 也不會刪到它 (xterm 送出 DEL 後會取消按鍵的預設動作)。所以在 agent 的輸入框打長句時，
 * textarea 裡是整段已打過的文字 (連已刪的錯字也在)；xterm 只要切錯位置就會把整段再送一次：
 * - 組字中按到 keyCode 不是 229 的鍵 (例如 Meta)：xterm 先送出組到一半的字，輸入法上字時再送一次
 *   (xtermjs/xterm.js#6244) → leaveComposingKeysToIme
 * - 沒在組字時輸入法改寫了前文：xterm 比對前後內容失敗就把整個 textarea 送出；
 *   textarea 留有舊內容時，Windows TSF 輸入法上字也會被截掉 (xtermjs/xterm.js#6049) → attachImeTextareaReset
 * 注音緩衝區滿、只選前段候選字 (同一個 task 內上字並開始下一段組字) 時重送尾段的問題已由 @xterm/xterm 6 修正。
 */

type KeyLike = Pick<KeyboardEvent, 'type' | 'isComposing'>;

/** 輸入法組字中按下的鍵 (不論 keyCode)：這些鍵屬於輸入法，不該由 xterm 處理 */
export function isImeComposingKey(event: KeyLike): boolean {
    return event.type === 'keydown' && event.isComposing === true;
}

/**
 * 包裝 xterm 的 custom key handler：組字中的 keydown 直接回傳 false，xterm 就不會提前送出組到一半的字，
 * 也不會取消按鍵 (輸入法照常處理)；上字時 xterm 仍由 compositionend 送出一次。其餘按鍵交給原本的 handler。
 */
export function leaveComposingKeysToIme(handler: (event: KeyboardEvent) => boolean): (event: KeyboardEvent) => boolean {
    return (event) => (isImeComposingKey(event) ? false : handler(event));
}

type TextareaLike = Pick<HTMLTextAreaElement, 'value' | 'addEventListener' | 'removeEventListener'>;

const defaultSchedule = (fn: () => void) => { window.setTimeout(fn, 0); };

/**
 * 每次上字或輸入法直接插入文字之後清空 xterm 的隱藏 textarea，讓它只裝著正在組的字：
 * xterm 切錯位置時最多送錯這一段，不會再把整句已打過的文字送出。
 * - 必須在 terminal.open() 之後呼叫：監聽器排在 xterm 之後，清空的計時器才會在 xterm 讀取 textarea 的計時器之後執行
 * - 下一段組字已開始時 (部分上字) 不清空，避免 xterm 讀不到剛上的字
 */
export function attachImeTextareaReset(textarea: TextareaLike, schedule: (fn: () => void) => void = defaultSchedule): IDisposable {
    let composing = false;
    const clearIfIdle = () => {
        if (!composing && textarea.value !== '') textarea.value = '';
    };
    const onCompositionStart = () => { composing = true; };
    const onCompositionEnd = () => {
        composing = false;
        schedule(clearIfIdle);
    };
    const onInput = () => {
        if (!composing) schedule(clearIfIdle);
    };

    textarea.addEventListener('compositionstart', onCompositionStart);
    textarea.addEventListener('compositionend', onCompositionEnd);
    textarea.addEventListener('input', onInput);
    return {
        dispose: () => {
            textarea.removeEventListener('compositionstart', onCompositionStart);
            textarea.removeEventListener('compositionend', onCompositionEnd);
            textarea.removeEventListener('input', onInput);
        }
    };
}

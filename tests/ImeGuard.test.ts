import { describe, it, expect, vi } from 'vitest';

import { isImeComposingKey, leaveComposingKeysToIme, attachImeTextareaReset } from '../src/ui/ImeGuard';

type KeyInit = { type?: string; isComposing?: boolean; keyCode?: number };

function key({ type = 'keydown', isComposing = false, keyCode = 65 }: KeyInit = {}) {
    return { type, isComposing, keyCode } as unknown as KeyboardEvent;
}

describe('isImeComposingKey', () => {
    it('is true for a keydown while the IME is composing, whatever its keyCode', () => {
        // 微軟注音、華碩智慧輸入法等在組字中按的鍵：多數是 229，但也有不是 229 的 (例如 Meta)
        expect(isImeComposingKey(key({ isComposing: true, keyCode: 229 }))).toBe(true);
        expect(isImeComposingKey(key({ isComposing: true, keyCode: 91 }))).toBe(true);
        expect(isImeComposingKey(key({ isComposing: true, keyCode: 13 }))).toBe(true);
    });

    it('is false when nothing is being composed (normal typing, Backspace, the first key of a composition)', () => {
        expect(isImeComposingKey(key({ keyCode: 8 }))).toBe(false);
        expect(isImeComposingKey(key({ keyCode: 229 }))).toBe(false);
    });

    it('only looks at keydown', () => {
        expect(isImeComposingKey(key({ type: 'keyup', isComposing: true }))).toBe(false);
        expect(isImeComposingKey(key({ type: 'keypress', isComposing: true }))).toBe(false);
    });
});

describe('leaveComposingKeysToIme', () => {
    it('keeps keys pressed during a composition away from xterm and from the wrapped handler', () => {
        const inner = vi.fn(() => true);
        const handler = leaveComposingKeysToIme(inner);

        expect(handler(key({ isComposing: true, keyCode: 91 }))).toBe(false);
        expect(inner).not.toHaveBeenCalled();
    });

    it('passes every other key to the wrapped handler and returns its answer', () => {
        const inner = vi.fn((event: KeyboardEvent) => event.keyCode !== 86);
        const handler = leaveComposingKeysToIme(inner);

        expect(handler(key({ keyCode: 8 }))).toBe(true);
        expect(handler(key({ keyCode: 86 }))).toBe(false);
        expect(handler(key({ type: 'keyup', isComposing: true }))).toBe(true);
        expect(inner).toHaveBeenCalledTimes(3);
    });
});

describe('attachImeTextareaReset', () => {
    class FakeTextarea extends EventTarget {
        value = '';
    }

    function setup() {
        const textarea = new FakeTextarea();
        const queue: Array<() => void> = [];
        const schedule = vi.fn((fn: () => void) => { queue.push(fn); });
        const disposable = attachImeTextareaReset(textarea, schedule);
        const fire = (type: string, init: { inputType?: string } = {}) => {
            const event = new Event(type);
            Object.assign(event, init);
            textarea.dispatchEvent(event);
        };
        const tick = () => { queue.splice(0).forEach(fn => fn()); };
        return { textarea, schedule, disposable, fire, tick };
    }

    it('empties the hidden textarea once a composition has been committed and xterm has read it', () => {
        const { textarea, fire, tick } = setup();
        textarea.value = '我想問';
        fire('compositionstart');
        fire('compositionend');

        // xterm 在 compositionend 之後的下一個 tick 才從 textarea 取出上字的文字，所以不能立刻清
        expect(textarea.value).toBe('我想問');
        tick();
        expect(textarea.value).toBe('');
    });

    it('keeps the text while the next composition has already started (partial commit)', () => {
        // 微軟注音緩衝區滿、或只選前段候選字時，上字與下一段組字發生在同一個 task
        const { textarea, fire, tick } = setup();
        fire('compositionstart');
        textarea.value = '我';
        fire('compositionend');
        fire('compositionstart');
        textarea.value = '我想問一下';
        tick();

        expect(textarea.value).toBe('我想問一下');

        fire('compositionend');
        tick();
        expect(textarea.value).toBe('');
    });

    it('empties it after text the IME inserts without a composition (e.g. full-width punctuation)', () => {
        const { textarea, fire, tick } = setup();
        textarea.value = '，';
        fire('input', { inputType: 'insertText' });
        tick();

        expect(textarea.value).toBe('');
    });

    it('leaves the textarea alone while composing', () => {
        const { textarea, schedule, fire, tick } = setup();
        fire('compositionstart');
        textarea.value = 'ㄨㄛˇ';
        fire('input', { inputType: 'insertCompositionText' });
        tick();

        expect(schedule).not.toHaveBeenCalled();
        expect(textarea.value).toBe('ㄨㄛˇ');
    });

    it('stops listening when disposed', () => {
        const { textarea, schedule, disposable, fire } = setup();
        disposable.dispose();
        textarea.value = '我';
        fire('compositionstart');
        fire('compositionend');
        fire('input', { inputType: 'insertText' });

        expect(schedule).not.toHaveBeenCalled();
    });
});

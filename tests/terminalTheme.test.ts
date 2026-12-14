import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { terminalThemeFrom } from '../src/ui/terminalTheme';

// xterm 會把 viewport 的背景直接設成主題的 background (不支援 'transparent'，會變成黑色)，
// 所以主題要用 Obsidian 目前的實際顏色，淺色主題下文字也才看得見
describe('terminalThemeFrom', () => {
    it('should use the computed background and text colours of the terminal container', () => {
        expect(terminalThemeFrom({ backgroundColor: 'rgb(28, 28, 28)', color: 'rgb(218, 218, 218)' })).toEqual({
            background: 'rgb(28, 28, 28)',
            foreground: 'rgb(218, 218, 218)',
            cursor: 'rgb(218, 218, 218)',
            cursorAccent: 'rgb(28, 28, 28)'
        });
    });

    it('should leave out colours that are not available, so xterm keeps its defaults', () => {
        expect(terminalThemeFrom({ backgroundColor: '', color: ' ' })).toEqual({});
        expect(terminalThemeFrom({ backgroundColor: 'rgba(0, 0, 0, 0)', color: 'rgb(1, 2, 3)' }))
            .toEqual({ foreground: 'rgb(1, 2, 3)', cursor: 'rgb(1, 2, 3)' });
    });
});

// xterm 6 不再把 .xterm-viewport 的背景設成主題色 (改設在包住文字的捲動元素上)，
// 而 xterm.css 把 .xterm-viewport 寫死成 #000：文字區外 (8px 內距與 fit 剩下的空間) 會露出黑邊
describe('styles.css', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8');

    it('lets the terminal container colour show through the xterm viewport (no black border)', () => {
        const rule = css.match(/\.agent-terminal-content \.xterm \.xterm-viewport\s*\{([^}]*)\}/);
        expect(rule?.[1]).toMatch(/background-color:\s*transparent/);
    });
});

import { describe, it, expect } from 'vitest';

import { formatNoteReference, selectionFromEditor } from '../src/core/NoteReference';

describe('formatNoteReference', () => {
    const posix = { platform: 'darwin', cwd: '/Users/me/Vault' };

    it('mentions the note with an @ path relative to the terminal folder, followed by a space to keep typing', () => {
        expect(formatNoteReference({ ...posix, filePath: '/Users/me/Vault/Projects/Plan.md' }))
            .toBe('@Projects/Plan.md ');
    });

    it('works when the terminal is in a subfolder or outside the note\'s folder', () => {
        expect(formatNoteReference({ ...posix, cwd: '/Users/me/Vault/Projects', filePath: '/Users/me/Vault/Projects/Plan.md' }))
            .toBe('@Plan.md ');
        expect(formatNoteReference({ ...posix, cwd: '/Users/me/Vault/Daily', filePath: '/Users/me/Vault/Projects/Plan.md' }))
            .toBe('@../Projects/Plan.md ');
    });

    it('quotes paths that contain spaces', () => {
        expect(formatNoteReference({ ...posix, filePath: '/Users/me/Vault/My Notes/Plan A.md' }))
            .toBe('@"My Notes/Plan A.md" ');
    });

    it('uses forward slashes on Windows, and the absolute path on another drive', () => {
        const windows = { platform: 'win32', cwd: 'C:\\Users\\me\\Vault' };
        expect(formatNoteReference({ ...windows, filePath: 'C:\\Users\\me\\Vault\\Projects\\Plan.md' }))
            .toBe('@Projects/Plan.md ');
        expect(formatNoteReference({ ...windows, filePath: 'D:\\Notes\\Plan.md' }))
            .toBe('@D:/Notes/Plan.md ');
    });

    it('adds the selected lines and their text, ending with a new line for the question', () => {
        expect(formatNoteReference({
            ...posix,
            filePath: '/Users/me/Vault/Plan.md',
            selection: { text: 'first\nsecond', fromLine: 3, toLine: 4 }
        })).toBe('@Plan.md (lines 3-4):\nfirst\nsecond\n');
    });

    it('says "line" for a selection within one line', () => {
        expect(formatNoteReference({
            ...posix,
            filePath: '/Users/me/Vault/Plan.md',
            selection: { text: 'word', fromLine: 7, toLine: 7 }
        })).toBe('@Plan.md (line 7):\nword\n');
    });

    it('does not add a second new line when the selection already ends with one', () => {
        expect(formatNoteReference({
            ...posix,
            filePath: '/Users/me/Vault/Plan.md',
            selection: { text: 'whole line\n', fromLine: 2, toLine: 3 }
        })).toBe('@Plan.md (lines 2-3):\nwhole line\n');
    });
});

describe('selectionFromEditor', () => {
    // Obsidian 編輯器的位置以 0 起算
    it('turns editor positions into 1-based line numbers', () => {
        expect(selectionFromEditor('abc', { line: 2, ch: 1 }, { line: 4, ch: 3 }))
            .toEqual({ text: 'abc', fromLine: 3, toLine: 5 });
    });

    it('does not count the next line when a selection of whole lines ends at its start', () => {
        expect(selectionFromEditor('line\n', { line: 2, ch: 0 }, { line: 3, ch: 0 }))
            .toEqual({ text: 'line\n', fromLine: 3, toLine: 3 });
    });
});

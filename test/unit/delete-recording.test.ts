import type { MetadataCache, TFile } from 'obsidian';
import { expect, it, vi } from 'vitest';
import { audioEmbedAt, embedChanges, otherLinkingNotes } from '../../src/delete-recording';

it('resolves the audio embed under the cursor relative to its note', () => {
    const first = { extension: 'webm' } as TFile;
    const second = { extension: 'MP3' } as TFile;
    const resolve = vi.fn((path: string) => ({
        '../Audio/clip.webm': first, 'second.mp3': second, 'Note': { extension: 'md' },
    })[path]);
    const cache = { getFirstLinkpathDest: resolve } as unknown as MetadataCache;
    const line = '![[../Audio/clip.webm#t=3|alias]] and ![[second.mp3]] and ![[Note]]';
    const at = (text: string) => audioEmbedAt(line, line.indexOf(text), cache, 'Notes/Session.md');

    expect(at('alias')).toBe(first);
    expect(resolve).toHaveBeenLastCalledWith('../Audio/clip.webm', 'Notes/Session.md');
    expect(at('second')).toBe(second);
    expect(at('Note')).toBeNull();
    expect(at(' and ')).toBeNull();
    expect(resolve).toHaveBeenCalledTimes(3);
});

it('lists other source notes with links to the recording once each', () => {
    expect(otherLinkingNotes({
        'Z.md': { 'Audio/clip.webm': 3 },
        'Active.md': { 'Audio/clip.webm': 1 },
        'B.md': { 'Other/clip.webm': 1 },
        'Folder/A.md': { 'Audio/clip.webm': 1 },
    }, 'Audio/clip.webm', 'Active.md')).toEqual(['Folder/A.md', 'Z.md']);
});

it('keeps surrounding text and deletes consecutive embed-only lines, including the end of the note', () => {
    const matches = (path: string) => path === 'clip.wav';
    expect(embedChanges([
        '![[clip.wav|alias]] ![[clip.wav#t=1]]',
        'Keep ![[clip.wav]] and ![[other.wav]]',
        '',
        ' ![[clip.wav]] ',
        '![[clip.wav]]',
    ], matches)).toEqual([
        { from: { line: 0, ch: 0 }, to: { line: 1, ch: 0 }, text: '' },
        { from: { line: 1, ch: 0 }, to: { line: 1, ch: 37 }, text: 'Keep  and ![[other.wav]]' },
        { from: { line: 2, ch: 0 }, to: { line: 4, ch: 13 }, text: '' },
    ]);
});

it('resolves and removes an embed with an escaped alias separator in a table', () => {
    const file = { extension: 'wav' } as TFile;
    const resolve = vi.fn(() => file);
    const cache = { getFirstLinkpathDest: resolve } as unknown as MetadataCache;
    const line = String.raw`| ![[clip.wav\|alias]] |`;
    expect(audioEmbedAt(line, 5, cache, 'Session.md')).toBe(file);
    expect(resolve).toHaveBeenCalledWith('clip.wav', 'Session.md');
    expect(embedChanges([line], path => path === 'clip.wav')).toEqual([
        { from: { line: 0, ch: 0 }, to: { line: 0, ch: line.length }, text: '|  |' },
    ]);
});

it('removes an embed that occupies the entire note', () => {
    expect(embedChanges(['![[clip.wav]]'], path => path === 'clip.wav')).toEqual([
        { from: { line: 0, ch: 0 }, to: { line: 0, ch: 13 }, text: '' },
    ]);
});

it.each(['```', '~~~'])('skips inline code and %s fences when finding or removing embeds', fence => {
    const file = { extension: 'wav' } as TFile;
    const resolve = vi.fn(() => file);
    const cache = { getFirstLinkpathDest: resolve } as unknown as MetadataCache;
    const line = '``before ` ![[clip.wav]]`` ![[clip.wav]]';
    const lines = [line, fence + 'md', '![[clip.wav]]', fence, '`before', '![[clip.wav]]`'];
    expect(audioEmbedAt(lines, line.indexOf('clip.wav'), cache, 'Session.md', 0)).toBeNull();
    expect(audioEmbedAt(lines, line.lastIndexOf('clip.wav'), cache, 'Session.md', 0)).toBe(file);
    expect(audioEmbedAt(lines, 4, cache, 'Session.md', 2)).toBeNull();
    expect(audioEmbedAt(lines, 4, cache, 'Session.md', 5)).toBeNull();
    expect(embedChanges(lines, path => path === 'clip.wav')).toEqual([
        { from: { line: 0, ch: 0 }, to: { line: 0, ch: line.length }, text: '``before ` ![[clip.wav]]`` ' },
    ]);
});

it('preserves fenced code nested in a list and leaves other link syntax alone', () => {
    const lines = [
        '- ```md',
        '  ![[clip.wav]]',
        '  ```',
        '![](clip.wav) [[clip.wav]] ![[clip.wav]]',
    ];
    expect(embedChanges(lines, path => path === 'clip.wav')).toEqual([
        { from: { line: 3, ch: 0 }, to: { line: 3, ch: lines[3].length }, text: '![](clip.wav) [[clip.wav]] ' },
    ]);
});

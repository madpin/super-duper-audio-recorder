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

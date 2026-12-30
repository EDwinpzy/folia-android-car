import type { SongResult } from '../types';

// Edit upcoming tracks without changing the position or index of the active audio source.
export type CarQueueEdit =
    | { type: 'clear' }
    | { type: 'next' | 'up' | 'down' | 'remove'; index: number }
    | { type: 'move'; from: number; to: number };

export const editUpcomingCarQueue = (
    songs: SongResult[],
    currentIndex: number,
    edit: CarQueueEdit,
): SongResult[] => {
    const first = currentIndex + 1;
    if (currentIndex < 0 || first >= songs.length) return songs;
    if (edit.type === 'clear') return songs.slice(0, first);
    if (edit.type === 'move') {
        if (
            !Number.isInteger(edit.from)
            || !Number.isInteger(edit.to)
            || edit.from < first
            || edit.from >= songs.length
            || edit.to < first
            || edit.to >= songs.length
            || edit.from === edit.to
        ) {
            return songs;
        }
        const next = songs.slice();
        const [song] = next.splice(edit.from, 1);
        next.splice(edit.to, 0, song);
        return next;
    }
    if (!Number.isInteger(edit.index) || edit.index < first || edit.index >= songs.length) return songs;
    const target = edit.type === 'next' ? first : edit.index + (edit.type === 'up' ? -1 : 1);
    if (edit.type !== 'remove' && (target < first || target >= songs.length || target === edit.index)) return songs;
    const next = songs.slice();
    const song = next[edit.index];
    next.splice(edit.index, 1);
    if (edit.type !== 'remove') next.splice(target, 0, song);
    return next;
};

import { afterEach, expect, it, vi } from 'vitest';
import { matchCarQueue, readCarPosition, trackCarPosition } from '../../../src/car/carPlaybackPosition';
import type { SongResult } from '../../../src/types';

// Check source identity, delayed metadata and storage failures without a media decoder.
const song: SongResult = {
    id: 1, name: 'One', artists: [], album: { id: 1, name: 'Album' }, durationMs: 30000,
    sourceRef: { kind: 'local', mediaId: '1' },
};
const saved = { key: 'local:1', index: 1, seconds: 12 };
afterEach(() => vi.unstubAllGlobals());

it('matches the exact occurrence and rejects corrupt or stale positions', () => {
    vi.stubGlobal('window', new EventTarget());
    const getItem = vi.fn(() => JSON.stringify(saved));
    vi.stubGlobal('localStorage', { getItem });
    expect(readCarPosition(song, [song, song])).toEqual(saved);
    expect(readCarPosition(song, [song])).toBeNull();
    expect(readCarPosition(song, [song, {
        ...song, sourceRef: { kind: 'online', providerId: 'netease', mediaId: '1' },
    }])).toBeNull();
    for (const raw of ['{', 'null', JSON.stringify({ ...saved, seconds: -1 }), JSON.stringify({ ...saved, index: 0.5 })]) {
        getItem.mockReturnValue(raw);
        expect(readCarPosition(song, [song, song])).toBeNull();
    }
    getItem.mockImplementation(() => { throw new Error('denied'); });
    expect(readCarPosition(song, [song, song])).toBeNull();
});

it('drops stale queue entries with the same numeric id from a different source', () => {
    const other: SongResult = { ...song, sourceRef: { kind: 'online', providerId: 'netease', mediaId: '1' } };
    expect(matchCarQueue(song, [other])).toEqual({ queue: [song], index: 0 });
    expect(matchCarQueue(song, [other, song]).index).toBe(1);
});

it('uses the last seek before metadata and detaches the old source', () => {
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', new EventTarget());
    const setItem = vi.fn();
    vi.stubGlobal('localStorage', { setItem });
    const audio = Object.assign(new EventTarget(), { currentTime: 0, readyState: 0, duration: 30, ended: false });
    let position = 12;
    const detach = trackCarPosition(audio as HTMLAudioElement, saved.key, 1, () => position);
    audio.dispatchEvent(new Event('pause'));
    expect(setItem).not.toHaveBeenCalled();
    position = 17;
    audio.readyState = 1;
    audio.duration = Infinity;
    audio.dispatchEvent(new Event('loadedmetadata'));
    audio.dispatchEvent(new Event('timeupdate'));
    expect(setItem).not.toHaveBeenCalled();
    audio.duration = 30;
    audio.dispatchEvent(new Event('durationchange'));
    expect(audio.currentTime).toBe(17);
    audio.dispatchEvent(new Event('pause'));
    expect(setItem).toHaveBeenCalledWith('folia_car_playback_position', JSON.stringify({ ...saved, seconds: 17 }));
    audio.ended = true;
    audio.dispatchEvent(new Event('ended'));
    expect(setItem).toHaveBeenLastCalledWith('folia_car_playback_position', JSON.stringify({ ...saved, seconds: 0 }));
    detach();
    window.dispatchEvent(new Event('pagehide'));
    audio.dispatchEvent(new Event('pause'));
    expect(setItem).toHaveBeenCalledTimes(2);
});

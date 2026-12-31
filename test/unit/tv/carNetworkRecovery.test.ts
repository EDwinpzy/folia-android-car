import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { watchCarNetwork } from '../../../src/car/carNetworkRecovery';
import type { SongResult } from '../../../src/types';

// Exercise retry limits and cancellation without provider traffic.
const song: SongResult = {
    id: 1, name: 'One', artists: [], album: { id: 1, name: 'Album' }, durationMs: 30000,
    sourceRef: { kind: 'online', providerId: 'netease', mediaId: '1' },
};
const makeAudio = () => Object.assign(new EventTarget(), {
    paused: false, ended: false, readyState: 2, error: null,
}) as HTMLAudioElement;

beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
    vi.stubGlobal('navigator', { onLine: true });
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

it('bounds repeated source failures and ignores local tracks', () => {
    const retry = vi.fn();
    const audio = makeAudio();
    expect(watchCarNetwork(audio, { ...song, sourceRef: { kind: 'local', mediaId: '1' } }, 0, retry)).toBeNull();
    for (let count = 0; count <= 3; count++) {
        const watch = watchCarNetwork(audio, song, count, retry);
        watch?.sourceFailed();
        watch?.sourceFailed();
        vi.advanceTimersByTime(4000);
        watch?.dispose();
    }
    expect(retry.mock.calls).toEqual([[1], [2], [3]]);
});

it('does not restart after manual pause, song change or recovery before timeout', () => {
    const retry = vi.fn();
    for (const action of ['pause', 'dispose', 'recovered']) {
        const audio = makeAudio();
        const watch = watchCarNetwork(audio, song, 0, retry);
        audio.dispatchEvent(new Event('waiting'));
        if (action === 'pause') watch?.pause();
        if (action === 'dispose') watch?.dispose();
        if (action === 'recovered') {
            Object.assign(audio, { readyState: 4 });
            audio.dispatchEvent(new Event('playing'));
        }
        window.dispatchEvent(new Event('online'));
        vi.advanceTimersByTime(9000);
        watch?.dispose();
    }
    expect(retry).not.toHaveBeenCalled();
});

it('waits out brief stalls and retries a sustained stall', () => {
    const audio = makeAudio();
    const retry = vi.fn();
    const watch = watchCarNetwork(audio, song, 0, retry);
    audio.dispatchEvent(new Event('stalled'));
    vi.advanceTimersByTime(7999);
    expect(retry).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(retry).toHaveBeenCalledWith(1);
    watch?.dispose();
});

it('cancels a media pause and rearms on explicit play before playing fires', () => {
    const audio = makeAudio();
    const retry = vi.fn();
    const watch = watchCarNetwork(audio, song, 0, retry);
    audio.dispatchEvent(new Event('waiting'));
    Object.assign(audio, { paused: true });
    audio.dispatchEvent(new Event('pause'));
    vi.advanceTimersByTime(9000);
    expect(retry).not.toHaveBeenCalled();
    watch?.resume();
    Object.assign(audio, { paused: false });
    audio.dispatchEvent(new Event('waiting'));
    window.dispatchEvent(new Event('online'));
    expect(retry).toHaveBeenCalledTimes(1);
    watch?.dispose();
});

it('does not replenish an exhausted retry budget during a long stall', () => {
    const audio = makeAudio();
    const retry = vi.fn();
    const watch = watchCarNetwork(audio, song, 3, retry);
    Object.assign(audio, { readyState: 4 });
    audio.dispatchEvent(new Event('playing'));
    Object.assign(audio, { readyState: 2 });
    audio.dispatchEvent(new Event('waiting'));
    vi.advanceTimersByTime(16000);
    Object.assign(audio, { readyState: 4 });
    audio.dispatchEvent(new Event('playing'));
    watch?.sourceFailed();
    vi.advanceTimersByTime(9000);
    expect(retry).not.toHaveBeenCalled();
    watch?.dispose();
});

it('gives a weak link extra time to refill before replacing a stalled source', () => {
    vi.stubGlobal('navigator', { onLine: true, connection: { effectiveType: '3g' } });
    const audio = makeAudio();
    const retry = vi.fn();
    const watch = watchCarNetwork(audio, song, 0, retry);
    audio.dispatchEvent(new Event('waiting'));
    vi.advanceTimersByTime(8000);
    expect(retry).not.toHaveBeenCalled();
    vi.advanceTimersByTime(3999);
    expect(retry).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(retry).toHaveBeenCalledExactlyOnceWith(1);
    watch?.dispose();
});

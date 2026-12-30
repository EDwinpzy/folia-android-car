import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openCarNativeAudio } from '../../../src/car/carNativeAudio';

// This fixture exercises the real Capacitor selection and races without a native player.
const bridge = vi.fn();
beforeEach(() => {
    vi.useFakeTimers();
    bridge.mockReset();
    vi.stubGlobal('window', {
        setTimeout, clearTimeout,
        Capacitor: {
            getPlatform: () => 'android',
            Plugins: { FoliaNative: { carAudio: bridge, updatePlaybackState: vi.fn(), clearPlaybackState: vi.fn(), addListener: vi.fn() } },
        },
    });
    vi.stubGlobal('document', { hidden: false });
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});
const url = 'http://127.0.0.1:39211/audio/1';

it('leaves direct remote streams and blobs in the WebView', () => {
    expect(openCarNativeAudio('blob:test', 'x', true, 0, vi.fn(), vi.fn())).toBeNull();
    expect(openCarNativeAudio('https://example.test/audio/1', 'x', true, 0, vi.fn(), vi.fn())).toBeNull();
    expect(bridge).not.toHaveBeenCalled();
});

it('offers a loopback remote stream to Media3 with the current song key and position', async () => {
    const proxiedUrl = 'http://127.0.0.1:39211/remote-audio/token';
    bridge.mockResolvedValue({ accepted: true, state: 'playing', position: 12 });
    const session = openCarNativeAudio(proxiedUrl, 'online:qq:1', true, 12, vi.fn(), vi.fn());
    await vi.advanceTimersByTimeAsync(1);
    expect(bridge).toHaveBeenCalledWith(expect.objectContaining({
        action: 'load', songKey: 'online:qq:1', url: proxiedUrl, position: 12,
    }));
    session?.dispose();
});

it('honors pause and seek while native load is pending', async () => {
    let finish = () => {};
    bridge.mockReturnValueOnce(new Promise(resolve => { finish = () => resolve({ accepted: true }); }));
    bridge.mockResolvedValue({ accepted: true, position: 7, state: 'paused' });
    const session = openCarNativeAudio(url, 'local:1', true, 2, vi.fn(), vi.fn());
    await vi.advanceTimersByTimeAsync(1);
    session?.pause();
    session?.seekTo(7);
    finish();
    await vi.advanceTimersByTimeAsync(1);
    expect(bridge).toHaveBeenCalledWith(expect.objectContaining({ action: 'load', position: 2, play: true }));
    expect(bridge).toHaveBeenCalledWith(expect.objectContaining({ action: 'pause' }));
    expect(bridge).toHaveBeenCalledWith(expect.objectContaining({ action: 'seek', position: 7 }));
    session?.dispose();
});

it('ignores an ended snapshot returned after the user seeks', async () => {
    let finishPoll!: (value: { accepted: boolean; state: string; position: number }) => void;
    bridge.mockResolvedValueOnce({ accepted: true })
        .mockReturnValueOnce(new Promise(resolve => { finishPoll = resolve; }))
        .mockResolvedValue({ accepted: true, state: 'playing', position: 7 });
    const onState = vi.fn();
    const session = openCarNativeAudio(url, 'local:1', true, 0, onState, vi.fn());
    await vi.advanceTimersByTimeAsync(1);
    session?.seekTo(7);
    finishPoll({ accepted: true, state: 'ended', position: 30 });
    await vi.advanceTimersByTimeAsync(210);
    expect(onState).not.toHaveBeenCalledWith(expect.objectContaining({ state: 'ended' }));
    expect(onState).toHaveBeenCalledWith(expect.objectContaining({ state: 'playing', position: 7 }));
    session?.dispose();
});

it('releases a native load accepted after switching songs', async () => {
    let accept = () => {};
    bridge.mockReturnValueOnce(new Promise(resolve => { accept = () => resolve({ accepted: true }); }));
    bridge.mockResolvedValue({ accepted: true });
    const onState = vi.fn();
    const fallback = vi.fn();
    const session = openCarNativeAudio(url, 'local:1', true, 0, onState, fallback);
    await vi.advanceTimersByTimeAsync(1);
    session?.dispose();
    accept();
    await vi.advanceTimersByTimeAsync(1);
    expect(bridge).toHaveBeenCalledTimes(2);
    expect(bridge).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'release' }));
    expect(onState).not.toHaveBeenCalled();
    expect(fallback).not.toHaveBeenCalled();
});

it('falls back once when the foreground service refuses native playback', async () => {
    bridge.mockResolvedValue({ accepted: false });
    const fallback = vi.fn();
    openCarNativeAudio(url, 'local:1', false, 9, vi.fn(), fallback);
    await vi.advanceTimersByTimeAsync(2000);
    expect(bridge).toHaveBeenCalledTimes(6);
    expect(fallback).toHaveBeenCalledExactlyOnceWith(9, false);
});

it('releases a decoder error before falling back once at the last paused position', async () => {
    bridge.mockResolvedValueOnce({ accepted: true })
        .mockResolvedValueOnce({ accepted: true, state: 'paused', position: 11, playWhenReady: false })
        .mockResolvedValueOnce({ accepted: true, state: 'error', position: 32, playWhenReady: false })
        .mockResolvedValue({ accepted: true });
    const fallback = vi.fn();
    openCarNativeAudio(url, 'local:1', true, 2, vi.fn(), fallback);
    await vi.advanceTimersByTimeAsync(2000);
    expect(bridge).toHaveBeenCalledTimes(4);
    expect(bridge).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'release' }));
    expect(fallback).toHaveBeenCalledExactlyOnceWith(32, false);
    expect(bridge.mock.invocationCallOrder[3]).toBeLessThan(fallback.mock.invocationCallOrder[0]);
});

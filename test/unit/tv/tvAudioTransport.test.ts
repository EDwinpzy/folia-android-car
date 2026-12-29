// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useTvAudioTransport, type TvAudioTransport } from '@/tv/hooks/useTvAudioTransport';

// test/unit/tv/tvAudioTransport.test.ts
// 媒体元素报错后紧跟的 pause 事件不能把 status 从 error 改回 paused（否则界面永远看不到失败）。

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('useTvAudioTransport error state', () => {
    let container: HTMLDivElement;
    let root: Root;
    let transport: TvAudioTransport;
    let audio: HTMLAudioElement;
    const onError = vi.fn();

    const Harness = () => {
        transport = useTvAudioTransport({ onEnded: vi.fn(), onError });
        return createElement('audio', { ref: transport.audioRef });
    };

    beforeEach(() => {
        vi.clearAllMocks();
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
        Object.defineProperty(HTMLMediaElement.prototype, 'load', { configurable: true, value: vi.fn() });
        Object.defineProperty(HTMLMediaElement.prototype, 'pause', {
            configurable: true,
            value: function (this: HTMLMediaElement) { this.dispatchEvent(new Event('pause')); },
        });
        Object.defineProperty(HTMLMediaElement.prototype, 'play', { configurable: true, value: vi.fn().mockResolvedValue(undefined) });
    });

    afterEach(() => {
        act(() => root.unmount());
        container.remove();
    });

    it('keeps error status across the pause event and clears it on reload/reset', async () => {
        await act(async () => {
            root.render(createElement(Harness));
        });
        audio = container.querySelector('audio')!;

        await act(async () => {
            transport.loadSource('https://example.test/song.mp3', true);
        });
        expect(transport.status).toBe('loading');

        Object.defineProperty(audio, 'error', { configurable: true, value: { code: 4, message: 'SRC_NOT_SUPPORTED' } });
        await act(async () => {
            audio.dispatchEvent(new Event('error'));
            audio.dispatchEvent(new Event('pause'));
        });
        expect(transport.status).toBe('error');
        expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: 4 }));

        // resume on a broken element fails and keeps error instead of setting paused
        let resumed = true;
        await act(async () => {
            resumed = await transport.resume();
        });
        expect(resumed).toBe(false);
        expect(transport.status).toBe('error');

        await act(async () => {
            transport.reset();
        });
        expect(transport.status).toBe('idle');
    });
});

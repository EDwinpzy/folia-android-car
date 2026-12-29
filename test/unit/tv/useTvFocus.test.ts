// @vitest-environment jsdom
import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useTvFocus } from '@/tv/hooks/useTvFocus';
import { getTvFocusableElements } from '@/tv/input/focusDom';

// A lazy TV surface can commit after the route has already switched layers.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let showEffects: ((shown: boolean) => void) | null;

const TvFocusHarness = () => {
    const [effectsShown, setEffectsShown] = useState(false);
    showEffects = setEffectsShown;
    useTvFocus('effects', 'effects', { effects: 'effects-selected' });
    return effectsShown
        ? createElement(
            'div',
            { id: 'tv-layer-effects', 'data-tv-layer': 'effects' },
            createElement('button', {
                type: 'button',
                'data-tv-focusable': 'true',
                'data-tv-focus-key': 'effects-selected',
            }),
        )
        : createElement('div');
};

beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue(
        [{}] as unknown as DOMRectList,
    );
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
        configurable: true,
        value: () => undefined,
    });
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
        callback(0);
        return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    showEffects = null;
    delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('useTvFocus', () => {
    it('moves focus into a lazy layer when its root mounts late', async () => {
        await act(async () => {
            root.render(createElement(TvFocusHarness));
        });
        expect(document.activeElement).toBe(document.body);

        await act(async () => {
            showEffects?.(true);
            await Promise.resolve();
        });

        expect(document.activeElement?.getAttribute('data-tv-focus-key'))
            .toBe('effects-selected');
    });

    it('includes delegated [data-tv-focus-layer] controls and keeps focus in layer', async () => {
        let moveFocus: ((direction: 'up' | 'down' | 'left' | 'right') => boolean) | null = null;
        const ControlsHarness = () => {
            const focus = useTvFocus('controls', 'controls', { controls: 'controls-play' });
            moveFocus = focus.moveFocus;
            return createElement(
                'div',
                null,
                createElement(
                    'div',
                    { 'data-tv-focus-layer': 'controls' },
                    createElement('button', {
                        type: 'button',
                        'data-tv-focusable': 'true',
                        'data-tv-focus-key': 'car-playback-error-action',
                    }),
                ),
                createElement(
                    'div',
                    { id: 'tv-layer-controls', 'data-tv-layer': 'controls' },
                    createElement('button', {
                        type: 'button',
                        'data-tv-focusable': 'true',
                        'data-tv-focus-key': 'controls-play',
                    }),
                ),
            );
        };

        act(() => {
            root.render(createElement(ControlsHarness));
        });

        const actionBtn = container.querySelector<HTMLElement>('[data-tv-focus-key="car-playback-error-action"]');
        const playBtn = container.querySelector<HTMLElement>('[data-tv-focus-key="controls-play"]');
        expect(actionBtn).not.toBeNull();
        expect(playBtn).not.toBeNull();
        if (!actionBtn || !playBtn) throw new Error('Expected controls buttons to render');

        vi.spyOn(actionBtn, 'getBoundingClientRect').mockReturnValue({
            left: 100, top: 200, right: 220, bottom: 248, width: 120, height: 48, x: 100, y: 200, toJSON: () => ({}),
        });
        vi.spyOn(playBtn, 'getBoundingClientRect').mockReturnValue({
            left: 100, top: 600, right: 180, bottom: 680, width: 80, height: 80, x: 100, y: 600, toJSON: () => ({}),
        });

        expect(getTvFocusableElements('controls').map(el => el.getAttribute('data-tv-focus-key')))
            .toEqual(['controls-play', 'car-playback-error-action']);

        expect(document.activeElement?.getAttribute('data-tv-focus-key')).toBe('controls-play');
        act(() => {
            moveFocus?.('up');
        });
        expect(document.activeElement?.getAttribute('data-tv-focus-key')).toBe('car-playback-error-action');
    });
});

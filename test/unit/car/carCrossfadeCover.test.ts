// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CarCrossfadeImage } from '../../../src/car/CarCrossfadeCover';

const originalImage = globalThis.Image;

class InstantImage {
    decoding = 'async';
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set src(value: string) {
        queueMicrotask(() => {
            if (value.startsWith('https://ok/')) this.onload?.();
            else this.onerror?.();
        });
    }
}

const flushMicrotasks = async () => {
    await Promise.resolve();
    await Promise.resolve();
};

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('Image', InstantImage as unknown as typeof Image);
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.useRealTimers();
    vi.stubGlobal('Image', originalImage);
});

describe('CarCrossfadeImage', () => {
    it('fades out a settled cover over fadeMs instead of removing it instantly when the next cover is missing', async () => {
        await act(async () => {
            root.render(createElement(CarCrossfadeImage, { src: 'https://ok/a.jpg', fadeMs: 400 }));
        });
        await act(async () => {
            await flushMicrotasks();
        });
        expect(container.querySelectorAll('.car-crossfade-image-layer')).toHaveLength(1);

        await act(async () => {
            root.render(createElement(CarCrossfadeImage, { src: null, fadeMs: 400 }));
            await flushMicrotasks();
        });
        for (let frame = 0; frame < 8; frame += 1) {
            await act(async () => {
                vi.advanceTimersByTime(25);
                await flushMicrotasks();
            });
        }
        const layers = container.querySelectorAll<HTMLElement>('.car-crossfade-image-layer');
        expect(layers).toHaveLength(1);
        const midOpacity = Number(layers[0].style.opacity);
        expect(midOpacity).toBeGreaterThan(0);
        expect(midOpacity).toBeLessThan(1);

        await act(async () => {
            vi.advanceTimersByTime(200);
        });
        expect(container.querySelectorAll('.car-crossfade-image-layer')).toHaveLength(1);

        await act(async () => {
            vi.advanceTimersByTime(250);
        });
        expect(container.querySelectorAll('.car-crossfade-image-layer')).toHaveLength(0);
    });
});

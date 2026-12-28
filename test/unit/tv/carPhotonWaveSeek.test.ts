// @vitest-environment jsdom
import { motionValue } from 'framer-motion';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CarSeekBar } from '@/car/CarSeekBar';

// Regression test for the photon-wave seek bar disappearing during fast scrubbing while paused.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const createFakeContext = () => ({
    save: vi.fn(),
    restore: vi.fn(),
    scale: vi.fn(),
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    lineWidth: 1,
    strokeStyle: '',
    fillStyle: '',
    lineCap: '',
    shadowColor: '',
    shadowBlur: 0,
    globalAlpha: 1,
    globalCompositeOperation: '',
});

describe('photon wave seek bar while paused', () => {
    let container: HTMLDivElement;
    let root: Root;
    let frameCallbacks: Map<number, FrameRequestCallback>;
    let nextFrameId: number;
    let widthAssignments: number;
    let context: ReturnType<typeof createFakeContext>;

    const flushFrame = () => {
        const callbacks = [...frameCallbacks.values()];
        frameCallbacks.clear();
        act(() => {
            for (const callback of callbacks) callback(performance.now() + 16);
        });
    };

    beforeEach(() => {
        frameCallbacks = new Map();
        nextFrameId = 1;
        widthAssignments = 0;
        context = createFakeContext();
        vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
            const id = nextFrameId++;
            frameCallbacks.set(id, callback);
            return id;
        });
        vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => {
            frameCallbacks.delete(id);
        });
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
        vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({
            width: 800, height: 48, top: 0, left: 0, right: 800, bottom: 48, x: 0, y: 0, toJSON: () => ({}),
        });
        const widthDescriptor = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'width')!;
        const originalWidthSet = widthDescriptor.set;
        if (!originalWidthSet) throw new Error('HTMLCanvasElement.width setter missing');
        vi.spyOn(HTMLCanvasElement.prototype, 'width', 'set').mockImplementation(function (this: HTMLCanvasElement, value: number) {
            widthAssignments += 1;
            originalWidthSet.call(this, value);
        });
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(() => {
        act(() => root.unmount());
        container.remove();
        vi.restoreAllMocks();
    });

    it('keeps drawing scrubbed progress without clearing the canvas on every input', () => {
        const player = {
            currentTime: motionValue(10),
            currentIndex: 0,
            currentSong: null,
            duration: 100,
            status: 'paused' as const,
            seekTo: vi.fn(),
        };
        act(() => root.render(createElement(CarSeekBar, { player, photonWave: true })));
        flushFrame();
        expect(context.stroke).toHaveBeenCalled();
        const strokesAfterMount = context.stroke.mock.calls.length;
        widthAssignments = 0;

        const input = container.querySelector('input');
        if (!input) throw new Error('Missing seek slider input');
        // Touch controllers can report several times between two display frames.
        for (let step = 1; step <= 12; step += 1) {
            input.value = String(20 + step * 3);
            act(() => {
                input.dispatchEvent(new Event('input', { bubbles: true }));
            });
        }

        expect(widthAssignments).toBe(0);
        flushFrame();
        expect(context.stroke.mock.calls.length).toBeGreaterThan(strokesAfterMount);
    });
});

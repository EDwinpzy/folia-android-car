import { describe, expect, it } from 'vitest';
import {
    MAX_CAR_COVER_LAYERS,
    pushCarCoverLayer,
    settleCarCoverLayers,
    type CarCoverLayer,
} from '../../../src/car/carCoverCrossfade';

describe('carCoverCrossfade', () => {
    it('shows the first cover immediately without fading from empty', () => {
        const layers = pushCarCoverLayer([], 'cover-a', 'a');
        expect(layers).toEqual([{ key: 'a', src: 'cover-a', initialOpacity: 1 }]);
    });

    it('keeps the current cover underneath while the next cover fades in and ignores duplicates', () => {
        const initial = pushCarCoverLayer([], 'cover-a', 'a');
        const next = pushCarCoverLayer(initial, 'cover-b', 'b');
        expect(next).toEqual([
            { key: 'a', src: 'cover-a', initialOpacity: 1 },
            { key: 'b', src: 'cover-b', initialOpacity: 0 },
        ]);
        expect(pushCarCoverLayer(next, 'cover-b', 'c')).toBe(next);
    });

    it('drops outgoing covers only once the current top cover settles', () => {
        const two = pushCarCoverLayer(pushCarCoverLayer([], 'cover-a', 'a'), 'cover-b', 'b');
        const three = pushCarCoverLayer(two, 'cover-c', 'c');
        expect(settleCarCoverLayers(three, 'b')).toBe(three);
        expect(settleCarCoverLayers(three, 'c')).toEqual([
            { key: 'c', src: 'cover-c', initialOpacity: 1 },
        ]);
    });

    it('uses instant replacement when reduced motion or instant mode is requested and bounds stack size', () => {
        const instant = pushCarCoverLayer([{ key: 'a', src: 'a', initialOpacity: 1 }], 'b', 'b', true);
        expect(instant).toEqual([{ key: 'b', src: 'b', initialOpacity: 1 }]);

        let layers: CarCoverLayer[] = [];
        for (let i = 0; i < MAX_CAR_COVER_LAYERS + 3; i += 1) {
            layers = pushCarCoverLayer(layers, `src-${i}`, `key-${i}`);
        }
        expect(layers.length).toBeLessThanOrEqual(MAX_CAR_COVER_LAYERS);
        expect(layers[layers.length - 1].src).toBe(`src-${MAX_CAR_COVER_LAYERS + 2}`);
    });
});

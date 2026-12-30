import { describe, expect, it } from 'vitest';
import {
    computeCarAudioEffectsParams,
    computeCarAudioHeadroomDb,
} from '../../../src/car/carAudioEffects';

describe('car audio effects parameters', () => {
    it('reserves negative headroom matching the highest boosted EQ band', () => {
        expect(computeCarAudioHeadroomDb(true, [4, 0, 0, 6.5, 0, 0, -3, 0, 0, 2])).toBe(-6.5);
        expect(computeCarAudioHeadroomDb(true, [-4, -2, 0, 0, 0, 0, 0, 0, 0, 0])).toBe(-0);
        expect(computeCarAudioHeadroomDb(false, [8, 6, 4, 0, 0, 0, 0, 0, 0, 0])).toBe(0);
    });

    it('clamps 10-band gains and limits loudness gain by track peak to avoid clipping', () => {
        const params = computeCarAudioEffectsParams({
            equalizer: { enabled: true, gains: [20, -20, Number.NaN, 3] },
            loudnessEnabled: true,
            replayGain: { trackGain: 5, trackPeak: 0.9 },
            fadeEnabled: true,
        });
        expect(params.gains).toEqual([12, -12, 0, 3, 0, 0, 0, 0, 0, 0]);
        expect(params.headroomDb).toBe(-12);
        expect(params.loudnessGainDb).toBeCloseTo(-20 * Math.log10(0.9), 4);
        expect(params.fadeEnabled).toBe(true);
    });
});

import { describe, expect, it } from 'vitest';
import { parseCarPlayerLook } from '../../../src/types/carPlayerLook';
import { compressConfig, decompressConfig } from '../../../src/utils/appearanceCodec';

// Old appearance data keeps its selected look while the accent remains optional.
describe('car player presets', () => {
    it('keeps the old dock choice and ignores the previous background choice', () => {
        const carPlayerLook = { dock: 'glass', background: 'custom' };
        expect(decompressConfig(compressConfig({ carPlayerLook }))).toEqual({ carPlayerLook: { dock: 'warmCover' } });
        expect(parseCarPlayerLook({ dock: 'frameless', background: 'forest' })).toEqual({ dock: 'vinyl' });
    });

    it('round-trips a separate accent and drops an invalid color', () => {
        const carPlayerLook = { dock: 'violetLyrics', color: 'ice' };
        expect(decompressConfig(compressConfig({ carPlayerLook }))).toEqual({ carPlayerLook });
        expect(parseCarPlayerLook({ dock: 'vinyl', color: '#abc' })).toEqual({ dock: 'vinyl' });
    });

    it('accepts and round-trips the three new car presets', () => {
        for (const dock of ['liquidMesh', 'cinemaFull', 'filmWidescreen'] as const) {
            const carPlayerLook = { dock };
            expect(parseCarPlayerLook(carPlayerLook)).toEqual(carPlayerLook);
            expect(decompressConfig(compressConfig({ carPlayerLook }))).toEqual({ carPlayerLook });
        }
    });

    it('rejects unknown choices', () => {
        expect(parseCarPlayerLook({ dock: 'legacy' })).toBeUndefined();
    });
});

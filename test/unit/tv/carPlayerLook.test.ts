import { describe, expect, it } from 'vitest';
import { parseCarPlayerLook } from '../../../src/types/carPlayerLook';
import { compressConfig, decompressConfig } from '../../../src/utils/appearanceCodec';

// Check that these preferences round-trip without carrying the device-local photo.
describe('car player appearance', () => {
    it('round-trips both choices', () => {
        const carPlayerLook = { dock: 'glass', background: 'custom' };
        expect(decompressConfig(compressConfig({ carPlayerLook }))).toEqual({ carPlayerLook });
    });

    it('rejects unknown dock and background values', () => {
        expect(parseCarPlayerLook({ dock: 'legacy', background: 'navy' })).toBeUndefined();
        expect(parseCarPlayerLook({ dock: 'glass', background: 'https://example.com/photo' })).toBeUndefined();
    });
});

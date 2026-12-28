import { describe, expect, it } from 'vitest';
import { parseCarPlayerLook } from '../../../src/types/carPlayerLook';
import { compressConfig, decompressConfig } from '../../../src/utils/appearanceCodec';

// Old appearance data keeps its selected look without enabling separate customization.
describe('car player presets', () => {
    it('keeps the old dock choice and ignores the previous background choice', () => {
        const carPlayerLook = { dock: 'glass', background: 'custom' };
        expect(decompressConfig(compressConfig({ carPlayerLook }))).toEqual({ carPlayerLook: { dock: 'glass' } });
        expect(parseCarPlayerLook({ dock: 'frameless', background: 'forest' })).toEqual({ dock: 'frameless' });
    });

    it('rejects unknown choices', () => {
        expect(parseCarPlayerLook({ dock: 'legacy' })).toBeUndefined();
    });
});

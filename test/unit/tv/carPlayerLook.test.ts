// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { parseCarPlayerLook } from '../../../src/types/carPlayerLook';
import { compressConfig, decompressConfig } from '../../../src/utils/appearanceCodec';
import { resolveCarLighting } from '../../../src/car/carLighting';
import { useCarPlayerSettingsStore } from '../../../src/stores/useCarPlayerSettingsStore';
import {
    applyImportedConfig, planConfigImport, type ConfigThemeControls,
} from '../../../src/components/modal/settings/pages/storage/visualConfigTransfer';

// Old appearance data keeps its selected look while the accent remains optional.
describe('car player presets', () => {
    it('keeps the old dock choice and ignores the previous background choice', () => {
        const carPlayerLook = { dock: 'glass', background: 'custom' };
        expect(decompressConfig(compressConfig({ carPlayerLook }))).toEqual({ carPlayerLook: { dock: 'vinyl' } });
        expect(parseCarPlayerLook({ dock: 'frameless', background: 'forest' })).toEqual({ dock: 'vinyl' });
    });

    it('round-trips a separate accent and drops an invalid color', () => {
        const carPlayerLook = { dock: 'violetLyrics', color: 'ice' };
        expect(decompressConfig(compressConfig({ carPlayerLook }))).toEqual({ carPlayerLook });
        expect(parseCarPlayerLook({ dock: 'vinyl', color: '#abc' })).toEqual({ dock: 'vinyl' });
    });

    it('accepts and round-trips the supported car presets and migrates removed ones to vinyl', () => {
        for (const dock of ['vinyl', 'violetLyrics', 'liquidMesh', 'filmWidescreen'] as const) {
            const carPlayerLook = { dock };
            expect(parseCarPlayerLook(carPlayerLook)).toEqual(carPlayerLook);
            expect(decompressConfig(compressConfig({ carPlayerLook }))).toEqual({ carPlayerLook });
        }
        for (const removed of ['warmCover', 'cinemaFull', 'driving'] as const) {
            expect(parseCarPlayerLook({ dock: removed })).toEqual({ dock: 'vinyl' });
        }
    });

    it('rejects unknown choices', () => {
        expect(parseCarPlayerLook({ dock: 'legacy' })).toBeUndefined();
    });

    it('keeps lighting and its schedule in a car appearance backup', () => {
        const carPlayerLook = { dock: 'vinyl', color: 'rose', lighting: 'schedule', dayStart: '08:15', nightStart: '20:30' };
        expect(decompressConfig(compressConfig({ carPlayerLook }))).toEqual({ carPlayerLook });
        expect(parseCarPlayerLook({ ...carPlayerLook, lighting: 'unknown', dayStart: '25:00' }))
            .toEqual({ dock: 'vinyl', color: 'rose', nightStart: '20:30' });
    });

    it('round-trips every spectrum style including explicit off and drops invalid values', () => {
        for (const spectrum of [
            'off', 'neon', 'mirror', 'matrix', 'ribbon', 'waterfall',
            'stacks', 'terrain', 'arches', 'scope', 'sparks',
        ] as const) {
            const carPlayerLook = { dock: 'vinyl', spectrum } as const;
            expect(parseCarPlayerLook(carPlayerLook)).toEqual(carPlayerLook);
            expect(decompressConfig(compressConfig({ carPlayerLook }))).toEqual({ carPlayerLook });
        }
        expect(parseCarPlayerLook({ dock: 'vinyl', spectrum: 'unknown' })).toEqual({ dock: 'vinyl' });
    });

    it('switches at the scheduled boundaries and supports a day interval spanning midnight', () => {
        const scheduled = { dock: 'vinyl', lighting: 'schedule' } as const;
        expect(resolveCarLighting(scheduled, false, '06:59')).toBe('night');
        expect(resolveCarLighting(scheduled, false, '07:00')).toBe('day');
        expect(resolveCarLighting(scheduled, true, '19:00')).toBe('night');
        expect(resolveCarLighting({ ...scheduled, dayStart: '21:00', nightStart: '04:00' }, false, '00:00')).toBe('day');
        expect(resolveCarLighting({ ...scheduled, dayStart: '10:00', nightStart: '10:00' }, true, '10:00')).toBe('night');
        expect(resolveCarLighting({ dock: 'vinyl', lighting: 'system' }, false, '12:00')).toBe('night');
        expect(resolveCarLighting({ dock: 'vinyl', lighting: 'system' }, null, '12:00')).toBeUndefined();
    });

    it('restores the original display from a backup with the same layout', () => {
        const controls: ConfigThemeControls = {
            bgMode: 'default', isCustomThemePreferred: false, songThemeAutoSwitchEnabled: false, songThemeAutoGenerateEnabled: false,
            onSaveCustomTheme: () => {}, onApplyCustomTheme: () => {}, onToggleSongThemeAutoSwitch: () => {},
            onToggleSongThemeAutoGenerate: () => {}, onChangeThemeGenerationSource: () => {},
        };
        const original = { dock: 'vinyl' } as const;
        useCarPlayerSettingsStore.getState().setCarPlayerLook({ ...original, lighting: 'night', dayStart: '08:15' });
        const backup = compressConfig({ carPlayerLook: original });
        const { plan } = planConfigImport(backup, controls);
        const config: unknown = decompressConfig(backup);
        expect(plan.changes.map(change => change.key)).toEqual(['carPlayerLook']);
        applyImportedConfig(config, ['carPlayerLook'], controls);
        expect(useCarPlayerSettingsStore.getState().carPlayerLook).toEqual(original);
        expect(planConfigImport(backup, controls).plan.changes).toEqual([]);
    });
});

import { afterEach, describe, expect, it, vi } from 'vitest';

// test/unit/stores/carPlaybackRetiredSettings.test.ts

afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
});

describe('retired car audio and navigation settings', () => {
    it('clears retired stored values without touching remaining playback preferences', async () => {
        const values = new Map<string, string>([
            ['folia_car_loudness_balance', 'true'],
            ['folia_car_nav_audio_mode', 'pause'],
            ['folia_car_auto_resume', 'true'],
            ['folia_car_recommend_target', 'daily'],
        ]);
        const storage = {
            getItem: (key: string) => values.get(key) ?? null,
            setItem: (key: string, value: string) => values.set(key, value),
            removeItem: (key: string) => { values.delete(key); },
        };
        vi.stubGlobal('localStorage', storage);
        vi.stubGlobal('window', { localStorage: storage });

        const { clearRetiredCarAudioPreferences, useCarPlaybackSettingsStore } = await import(
            '../../../src/stores/useCarPlaybackSettingsStore'
        );
        clearRetiredCarAudioPreferences();

        expect(values.has('folia_car_loudness_balance')).toBe(false);
        expect(values.has('folia_car_nav_audio_mode')).toBe(false);
        expect(useCarPlaybackSettingsStore.getState()).toMatchObject({
            autoResumeOnLaunch: true,
            recommendTarget: 'daily',
        });
        expect('navigationAudioMode' in useCarPlaybackSettingsStore.getState()).toBe(false);
        expect('loudnessBalanceEnabled' in useCarPlaybackSettingsStore.getState()).toBe(false);
    });
});

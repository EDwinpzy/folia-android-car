import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    bootstrapCarSettingsBackup,
    parseCarSettingsSnapshot,
    resetCarSettingsBackupSyncCacheForTest,
    restoreCarSettingsFromNativeBackup,
    syncCarSettingsToNativeBackup,
    type CarSettingsStorage,
    type NativeCarSettingsBridge,
} from '../../../src/services/carSettingsBackup';

const createMemoryStorage = (initial: Record<string, string> = {}) => {
    const map = new Map<string, string>(Object.entries(initial));
    const storage: CarSettingsStorage & { map: Map<string, string> } = {
        map,
        getItem: (key: string) => map.get(key) ?? null,
        setItem: (key: string, value: string) => {
            map.set(key, value);
        },
    };
    return storage;
};

afterEach(() => {
    resetCarSettingsBackupSyncCacheForTest();
    vi.restoreAllMocks();
});

describe('carSettingsBackup', () => {
    it('restores missing car settings from native backup after an upgrade wipe', () => {
        const storage = createMemoryStorage();
        const bridge: NativeCarSettingsBridge = {
            readSnapshot: () => JSON.stringify({
                folia_car_player_look: JSON.stringify({ dock: 'filmWidescreen', spectrum: 'neon' }),
                folia_car_auto_resume: 'true',
                folia_car_recommend_target: 'daily',
                folia_car_local_scan_dirs: JSON.stringify(['/Music']),
                folia_tv_play_mode: 'shuffle',
                active_online_provider_id: 'kugou',
            }),
            writeSnapshot: vi.fn(() => true),
        };

        const restored = bootstrapCarSettingsBackup(storage, bridge);
        expect(restored).toEqual([
            'folia_car_player_look',
            'folia_car_auto_resume',
            'folia_car_recommend_target',
            'folia_car_local_scan_dirs',
            'folia_tv_play_mode',
            'active_online_provider_id',
        ]);
        expect(storage.map.get('folia_car_player_look')).toBe(JSON.stringify({ dock: 'filmWidescreen', spectrum: 'neon' }));
        expect(storage.map.get('folia_car_auto_resume')).toBe('true');
        expect(storage.map.get('folia_car_recommend_target')).toBe('daily');
        expect(storage.map.get('folia_car_local_scan_dirs')).toBe(JSON.stringify(['/Music']));
        expect(storage.map.get('folia_tv_play_mode')).toBe('shuffle');
        expect(storage.map.get('active_online_provider_id')).toBe('kugou');
        expect(bridge.writeSnapshot).toHaveBeenCalledTimes(1);
    });

    it('never overwrites existing localStorage settings with older native backup values', () => {
        const storage = createMemoryStorage({
            folia_car_player_look: JSON.stringify({ dock: 'liquidMesh', liquidMeshPalette: 'deepTeal' }),
            folia_car_auto_resume: 'false',
        });
        const bridge: NativeCarSettingsBridge = {
            readSnapshot: () => JSON.stringify({
                folia_car_player_look: JSON.stringify({ dock: 'vinyl' }),
                folia_car_auto_resume: 'true',
                folia_car_recommend_target: 'personal-fm',
            }),
        };

        const restored = restoreCarSettingsFromNativeBackup(storage, bridge);
        expect(restored).toEqual(['folia_car_recommend_target']);
        expect(storage.map.get('folia_car_player_look')).toBe(
            JSON.stringify({ dock: 'liquidMesh', liquidMeshPalette: 'deepTeal' }),
        );
        expect(storage.map.get('folia_car_auto_resume')).toBe('false');
        expect(storage.map.get('folia_car_recommend_target')).toBe('personal-fm');
    });

    it('ignores unlisted keys and credentials during both backup and restore', () => {
        const storage = createMemoryStorage({
            folia_car_auto_resume: 'true',
            kugou_token: 'secret-token',
            netease_cookie: 'MUSIC_U=secret',
        });
        const writeSnapshot = vi.fn(() => true);
        const bridge: NativeCarSettingsBridge = {
            readSnapshot: () => JSON.stringify({
                folia_car_recommend_target: 'daily',
                kugou_token: 'injected-secret',
                arbitrary_key: 'bad',
            }),
            writeSnapshot,
        };

        restoreCarSettingsFromNativeBackup(storage, bridge);
        expect(storage.map.has('arbitrary_key')).toBe(false);
        expect(storage.map.get('kugou_token')).toBe('secret-token');

        syncCarSettingsToNativeBackup({ storage, bridge });
        expect(writeSnapshot).toHaveBeenCalledWith(JSON.stringify({
            folia_car_auto_resume: 'true',
            folia_car_recommend_target: 'daily',
        }));
    });

    it('deduplicates identical writes and forces synchronous flush when requested', () => {
        const storage = createMemoryStorage({ folia_car_auto_resume: 'true' });
        const writeSnapshot = vi.fn(() => true);
        const flushSnapshot = vi.fn(() => true);
        const bridge: NativeCarSettingsBridge = { writeSnapshot, flushSnapshot };

        expect(syncCarSettingsToNativeBackup({ storage, bridge })).toBe(true);
        expect(syncCarSettingsToNativeBackup({ storage, bridge })).toBe(false);
        expect(writeSnapshot).toHaveBeenCalledTimes(1);

        expect(syncCarSettingsToNativeBackup({ flush: true, storage, bridge })).toBe(true);
        expect(flushSnapshot).toHaveBeenCalledTimes(1);
    });

    it('handles malformed backup JSON gracefully', () => {
        expect(parseCarSettingsSnapshot('{broken')).toEqual({});
        expect(parseCarSettingsSnapshot('[]')).toEqual({});
        expect(parseCarSettingsSnapshot(null)).toEqual({});
    });

    it('never overwrites native backup when storage is unavailable or throws during read/restore', () => {
        const writeSnapshot = vi.fn(() => true);
        const flushSnapshot = vi.fn(() => true);
        const bridge: NativeCarSettingsBridge = {
            readSnapshot: () => JSON.stringify({ folia_car_auto_resume: 'true' }),
            writeSnapshot,
            flushSnapshot,
        };

        expect(syncCarSettingsToNativeBackup({ storage: null, bridge })).toBe(false);
        expect(syncCarSettingsToNativeBackup({ flush: true, storage: null, bridge })).toBe(false);

        const throwingReadStorage: CarSettingsStorage = {
            getItem: () => { throw new Error('blocked'); },
            setItem: () => undefined,
        };
        expect(syncCarSettingsToNativeBackup({ storage: throwingReadStorage, bridge })).toBe(false);
        expect(bootstrapCarSettingsBackup(throwingReadStorage, bridge)).toEqual([]);

        const throwingWriteStorage: CarSettingsStorage = {
            getItem: () => null,
            setItem: () => { throw new Error('quota'); },
        };
        expect(bootstrapCarSettingsBackup(throwingWriteStorage, bridge)).toEqual([]);

        const throwingBridge: NativeCarSettingsBridge = {
            readSnapshot: () => { throw new Error('bridge error'); },
            writeSnapshot,
        };
        expect(bootstrapCarSettingsBackup(createMemoryStorage(), throwingBridge)).toEqual([]);

        expect(writeSnapshot).not.toHaveBeenCalled();
        expect(flushSnapshot).not.toHaveBeenCalled();
    });

    it('survives SecurityError when accessing global localStorage', () => {
        const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
        Object.defineProperty(globalThis, 'localStorage', {
            configurable: true,
            get: () => { throw new DOMException('denied', 'SecurityError'); },
        });
        try {
            const writeSnapshot = vi.fn(() => true);
            const bridge: NativeCarSettingsBridge = {
                readSnapshot: () => JSON.stringify({ folia_car_auto_resume: 'true' }),
                writeSnapshot,
            };
            expect(bootstrapCarSettingsBackup(undefined, bridge)).toEqual([]);
            expect(syncCarSettingsToNativeBackup({ flush: true, bridge })).toBe(false);
            expect(writeSnapshot).not.toHaveBeenCalled();
        } finally {
            if (original) Object.defineProperty(globalThis, 'localStorage', original);
            else delete (globalThis as { localStorage?: unknown }).localStorage;
        }
    });
});

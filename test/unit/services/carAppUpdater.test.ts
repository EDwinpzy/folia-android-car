import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const loadUpdater = async (plugin: Record<string, unknown>) => {
    vi.stubGlobal('window', {
        Capacitor: {
            getPlatform: () => 'android',
            Plugins: { FoliaAppUpdater: plugin },
        },
        setTimeout,
        clearTimeout,
        setInterval: () => 1,
    });
    vi.resetModules();
    return import('../../../src/services/carAppUpdater');
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

it('automatically downloads a newly found release once and exposes shared status', async () => {
    const checkNow = vi.fn().mockResolvedValue({
        state: 'available', versionName: '0.7.27-android.457', tag: 'v0.7.27-android.457', percent: 0,
    });
    const downloadAndInstall = vi.fn().mockResolvedValue({
        state: 'ready', versionName: '0.7.27-android.457', tag: 'v0.7.27-android.457', percent: 100,
    });
    const module = await loadUpdater({
        getStatus: vi.fn().mockResolvedValue({ state: 'idle', currentVersion: '0.7.27-android.456' }),
        checkNow, downloadAndInstall,
    });
    const seen: string[] = [];
    const unsubscribe = module.carAppUpdater.subscribe(() => seen.push(module.carAppUpdater.getSnapshot().state));

    await module.initCarAppUpdater(true);
    await vi.advanceTimersByTimeAsync(16_000);
    await vi.advanceTimersByTimeAsync(50);

    expect(checkNow).toHaveBeenCalledWith({ manual: false, intervalMs: 30 * 60 * 1000 });
    expect(downloadAndInstall).toHaveBeenCalledTimes(1);
    expect(downloadAndInstall).toHaveBeenCalledWith({ auto: true });
    expect(module.carAppUpdater.getSnapshot().state).toBe('ready');
    expect(seen).toContain('available');
    unsubscribe();
});

it('does not download automatically when auto-update is disabled and keeps manual controls working', async () => {
    const checkNow = vi.fn().mockResolvedValue({
        state: 'available', versionName: '0.7.27-android.457', tag: 'v0.7.27-android.457', percent: 0,
    });
    const downloadAndInstall = vi.fn().mockResolvedValue({
        state: 'ready', versionName: '0.7.27-android.457', tag: 'v0.7.27-android.457', percent: 100,
    });
    const module = await loadUpdater({
        getStatus: vi.fn().mockResolvedValue({ state: 'idle', currentVersion: '0.7.27-android.456' }),
        checkNow, downloadAndInstall,
    });

    await module.initCarAppUpdater(false);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(checkNow).not.toHaveBeenCalled();

    await module.carAppUpdater.manualCheck();
    expect(checkNow).toHaveBeenCalledWith({ manual: true, intervalMs: 0 });
    expect(downloadAndInstall).not.toHaveBeenCalled();

    await module.carAppUpdater.downloadAndInstall();
    expect(downloadAndInstall).toHaveBeenCalledWith({ auto: false });
    expect(module.carAppUpdater.getSnapshot().state).toBe('ready');
});

it('updates download progress and retries after an automatic download error', async () => {
    let progressListener: ((status: Record<string, unknown>) => void) | null = null;
    const downloadAndInstall = vi.fn()
        .mockRejectedValueOnce(new Error('network drop'))
        .mockResolvedValueOnce({ state: 'ready', tag: 'v0.7.27-android.457', percent: 100 });
    const module = await loadUpdater({
        getStatus: vi.fn().mockResolvedValue({ state: 'idle', currentVersion: '0.7.27-android.456' }),
        checkNow: vi.fn().mockResolvedValue({ state: 'available', tag: 'v0.7.27-android.457', percent: 0 }),
        downloadAndInstall,
        addListener: vi.fn((event: string, cb: (status: Record<string, unknown>) => void) => {
            if (event === 'updateState') progressListener = cb;
            return Promise.resolve({ remove: () => undefined });
        }),
    });

    await module.initCarAppUpdater(true);
    await vi.advanceTimersByTimeAsync(15_100);
    expect(module.carAppUpdater.getSnapshot().state).toBe('error');

    // Simulate a periodic check later: it must retry the same release once the failure is cleared.
    module.carAppUpdater.setAutoEnabled(true);
    await module.carAppUpdater.manualCheck();
    expect(module.carAppUpdater.getSnapshot().state).toBe('available');
    await module.carAppUpdater.downloadAndInstall();
    expect(module.carAppUpdater.getSnapshot().state).toBe('ready');
    const emitProgress = progressListener as unknown as (status: Record<string, unknown>) => void;
    expect(emitProgress).toBeTypeOf('function');
    emitProgress({ state: 'downloading', percent: 42 });
    expect(module.carAppUpdater.getSnapshot().percent).toBe(42);
});

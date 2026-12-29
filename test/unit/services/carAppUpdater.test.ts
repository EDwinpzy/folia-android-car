import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const loadUpdater = async (plugin: Record<string, unknown>) => {
    const intervals: Array<{ fn: () => void; ms: number }> = [];
    vi.stubGlobal('window', {
        Capacitor: {
            getPlatform: () => 'android',
            Plugins: { FoliaAppUpdater: plugin },
        },
        setTimeout,
        clearTimeout,
        setInterval: (fn: () => void, ms: number) => {
            intervals.push({ fn, ms });
            return intervals.length;
        },
    });
    vi.resetModules();
    const module = await import('../../../src/services/carAppUpdater');
    return { ...module, intervals };
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

it('automatically checks every hour and opens the update prompt without auto-downloading', async () => {
    const checkNow = vi.fn().mockResolvedValue({
        state: 'available', versionName: '0.7.27-android.457', tag: 'v0.7.27-android.457', percent: 0,
    });
    const downloadAndInstall = vi.fn().mockResolvedValue({
        state: 'ready', versionName: '0.7.27-android.457', tag: 'v0.7.27-android.457', percent: 100,
    });
    const setAutoEnabled = vi.fn().mockResolvedValue(undefined);
    const module = await loadUpdater({
        getStatus: vi.fn().mockResolvedValue({ state: 'idle', currentVersion: '0.7.27-android.456' }),
        checkNow, downloadAndInstall, setAutoEnabled,
    });
    const seen: string[] = [];
    const unsubscribe = module.carAppUpdater.subscribe(() => seen.push(module.carAppUpdater.getSnapshot().state));

    await module.initCarAppUpdater();
    await vi.advanceTimersByTimeAsync(16_000);

    expect(setAutoEnabled).toHaveBeenCalledWith({ enabled: false });
    expect(module.intervals).toHaveLength(1);
    expect(module.intervals[0].ms).toBe(60 * 60 * 1000);
    expect(checkNow).toHaveBeenCalledWith({ manual: false, intervalMs: 60 * 60 * 1000 });
    expect(downloadAndInstall).not.toHaveBeenCalled();
    expect(module.carAppUpdater.getSnapshot().state).toBe('available');
    expect(module.carAppUpdater.getSnapshot().promptOpen).toBe(true);
    expect(seen).toContain('available');

    module.carAppUpdater.dismissPrompt();
    expect(module.carAppUpdater.getSnapshot().promptOpen).toBe(false);

    // Hourly periodic check re-opens the prompt when a newer release is still available.
    module.intervals[0].fn();
    await Promise.resolve();
    expect(module.carAppUpdater.getSnapshot().promptOpen).toBe(true);
    unsubscribe();
});

it('supports manual check, prompt reopening, and explicit download and install', async () => {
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

    await module.initCarAppUpdater();
    await module.carAppUpdater.manualCheck();
    expect(checkNow).toHaveBeenCalledWith({ manual: true, intervalMs: 0 });
    expect(downloadAndInstall).not.toHaveBeenCalled();
    expect(module.carAppUpdater.getSnapshot().promptOpen).toBe(true);

    await module.carAppUpdater.downloadAndInstall();
    expect(downloadAndInstall).toHaveBeenCalledWith({ auto: false });
    expect(module.carAppUpdater.getSnapshot().state).toBe('ready');
    expect(module.carAppUpdater.getSnapshot().promptOpen).toBe(true);
});

it('updates download progress and retries after a manual download error', async () => {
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

    await module.initCarAppUpdater();
    await vi.advanceTimersByTimeAsync(15_100);
    expect(module.carAppUpdater.getSnapshot().state).toBe('available');
    expect(module.carAppUpdater.getSnapshot().promptOpen).toBe(true);

    await module.carAppUpdater.downloadAndInstall();
    expect(module.carAppUpdater.getSnapshot().state).toBe('error');

    await module.carAppUpdater.manualCheck();
    expect(module.carAppUpdater.getSnapshot().state).toBe('available');
    await module.carAppUpdater.downloadAndInstall();
    expect(module.carAppUpdater.getSnapshot().state).toBe('ready');
    const emitProgress = progressListener as unknown as (status: Record<string, unknown>) => void;
    expect(emitProgress).toBeTypeOf('function');
    emitProgress({ state: 'downloading', percent: 42 });
    expect(module.carAppUpdater.getSnapshot().percent).toBe(42);
    emitProgress({ state: 'up-to-date', percent: 100 });
    expect(module.carAppUpdater.getSnapshot().promptOpen).toBe(false);
});

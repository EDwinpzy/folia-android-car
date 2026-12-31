import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const loadUpdater = async (plugin: Record<string, unknown>) => {
    vi.stubGlobal('window', {
        Capacitor: {
            getPlatform: () => 'android',
            Plugins: { FoliaAppUpdater: plugin },
        },
        setTimeout,
    });
    vi.resetModules();
    return import('../../../src/services/carAppUpdater');
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

it('automatically checks every hour and starts the verified download by default', async () => {
    let resolveDownload: (result: object) => void = () => undefined;
    let emitNativeState: (status: object) => void = () => undefined;
    const checkNow = vi.fn().mockResolvedValue({
        state: 'available', versionName: '0.7.27-android.457', tag: 'v0.7.27-android.457', percent: 0,
    });
    const downloadAndInstall = vi.fn().mockImplementation(() => new Promise(resolve => {
        resolveDownload = resolve;
    }));
    const setAutoEnabled = vi.fn().mockResolvedValue(undefined);
    const module = await loadUpdater({
        getStatus: vi.fn().mockResolvedValue({ state: 'idle', currentVersion: '0.7.27-android.456' }),
        addListener: vi.fn((_event: string, listener: typeof emitNativeState) => {
            emitNativeState = listener;
            return Promise.resolve({ remove: () => undefined });
        }),
        checkNow, downloadAndInstall, setAutoEnabled,
    });
    const seen: string[] = [];
    const unsubscribe = module.carAppUpdater.subscribe(() => seen.push(module.carAppUpdater.getSnapshot().state));

    await module.initCarAppUpdater();
    await vi.advanceTimersByTimeAsync(16_000);

    expect(setAutoEnabled).toHaveBeenCalledWith({ enabled: true });
    expect(checkNow).toHaveBeenCalledWith({ manual: false, intervalMs: 60 * 60 * 1000 });
    expect(downloadAndInstall).toHaveBeenCalledExactlyOnceWith({ auto: true });
    expect(module.carAppUpdater.getSnapshot().promptOpen).toBe(false);

    emitNativeState({ state: 'downloading', versionName: '0.7.27-android.457', tag: 'v0.7.27-android.457', percent: 55 });
    expect(module.carAppUpdater.getSnapshot().state).toBe('downloading');
    expect(module.carAppUpdater.getSnapshot().percent).toBe(55);
    expect(module.carAppUpdater.getSnapshot().promptOpen).toBe(false);

    resolveDownload({
        state: 'ready', versionName: '0.7.27-android.457', tag: 'v0.7.27-android.457', percent: 100,
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(module.carAppUpdater.getSnapshot().state).toBe('ready');
    expect(module.carAppUpdater.getSnapshot().promptOpen).toBe(false);
    expect(seen).toContain('available');
    expect(seen).toContain('downloading');

    module.carAppUpdater.dismissPrompt();
    expect(module.carAppUpdater.getSnapshot().promptOpen).toBe(false);

    unsubscribe();
});

it('starts background download when startup status already reports an available update', async () => {
    let resolveDownload: (result: object) => void = () => undefined;
    const downloadAndInstall = vi.fn().mockImplementation(() => new Promise(resolve => {
        resolveDownload = resolve;
    }));
    const module = await loadUpdater({
        getStatus: vi.fn().mockResolvedValue({
            state: 'available', versionName: '0.7.27-android.477', tag: 'v0.7.27-android.477', percent: 0,
        }),
        checkNow: vi.fn().mockResolvedValue({ state: 'downloading', skipped: true }),
        downloadAndInstall,
    });

    await module.initCarAppUpdater(true);
    expect(downloadAndInstall).toHaveBeenCalledExactlyOnceWith({ auto: true });
    expect(module.carAppUpdater.getSnapshot().promptOpen).toBe(false);

    resolveDownload({
        state: 'ready', versionName: '0.7.27-android.477', tag: 'v0.7.27-android.477', percent: 100,
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(module.carAppUpdater.getSnapshot().state).toBe('ready');
    expect(module.carAppUpdater.getSnapshot().promptOpen).toBe(false);
});

it('starts background download automatically when manual check finds an update with auto-update enabled', async () => {
    const release = { state: 'available', versionName: '0.7.27-android.477', tag: 'v0.7.27-android.477', percent: 0 };
    const downloadAndInstall = vi.fn().mockResolvedValue({ ...release, state: 'ready', percent: 100 });
    const module = await loadUpdater({
        getStatus: vi.fn().mockResolvedValue({ state: 'idle' }),
        checkNow: vi.fn().mockResolvedValue(release),
        downloadAndInstall,
    });

    await module.initCarAppUpdater(true);
    await module.carAppUpdater.manualCheck();
    expect(downloadAndInstall).toHaveBeenCalledExactlyOnceWith({ auto: true });
    expect(module.carAppUpdater.getSnapshot().state).toBe('ready');
    expect(module.carAppUpdater.getSnapshot().promptOpen).toBe(true);
});

it('stops repeated automatic background downloads after a deterministic signature mismatch for the same tag', async () => {
    const release = { state: 'available', versionName: '0.7.27-android.476', tag: 'v0.7.27-android.476', percent: 0 };
    const downloadAndInstall = vi.fn().mockResolvedValue({
        state: 'error',
        errorCode: 'signature_mismatch',
        error: 'signature_mismatch',
        tag: 'v0.7.27-android.476',
        percent: 0,
    });
    const module = await loadUpdater({
        getStatus: vi.fn().mockResolvedValue({ state: 'idle' }),
        checkNow: vi.fn().mockResolvedValue(release),
        downloadAndInstall,
    });

    await module.initCarAppUpdater(true);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(downloadAndInstall).toHaveBeenCalledTimes(1);
    expect(module.carAppUpdater.getSnapshot().errorCode).toBe('signature_mismatch');
    expect(module.isNonRetryableCarUpdateError('signature_mismatch')).toBe(true);
    expect(module.isNonRetryableCarUpdateError('network')).toBe(false);

    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(downloadAndInstall).toHaveBeenCalledTimes(1);
});

it('checks with automatic downloads disabled and honors the command palette toggle', async () => {
    const release = { state: 'available', tag: 'v0.7.27-android.466' };
    const setAutoEnabled = vi.fn().mockResolvedValue(undefined);
    const downloadAndInstall = vi.fn().mockResolvedValue({ ...release, state: 'ready' });
    const module = await loadUpdater({
        getStatus: vi.fn().mockResolvedValue({ state: 'idle' }),
        checkNow: vi.fn().mockResolvedValue(release),
        setAutoEnabled,
        downloadAndInstall,
    });
    await module.initCarAppUpdater(false);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(setAutoEnabled).toHaveBeenLastCalledWith({ enabled: false });
    expect(downloadAndInstall).not.toHaveBeenCalled();
    expect(module.carAppUpdater.getSnapshot().promptOpen).toBe(true);

    module.carAppUpdater.setAutoEnabled(true);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(setAutoEnabled).toHaveBeenLastCalledWith({ enabled: true });
    expect(downloadAndInstall).toHaveBeenCalledExactlyOnceWith({ auto: true });
});

it('keeps a ready download silent on hourly checks and shows it on manual check', async () => {
    const ready = { state: 'ready', tag: 'v0.7.27-android.466' };
    const downloadAndInstall = vi.fn().mockResolvedValue(ready);
    const checkNow = vi.fn()
        .mockResolvedValueOnce({ ...ready, skipped: true })
        .mockResolvedValue(ready);
    const module = await loadUpdater({
        getStatus: vi.fn().mockResolvedValue({ state: 'idle' }),
        checkNow,
        downloadAndInstall,
    });
    await module.initCarAppUpdater();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(downloadAndInstall).not.toHaveBeenCalled();
    module.carAppUpdater.dismissPrompt();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(downloadAndInstall).not.toHaveBeenCalled();
    expect(module.carAppUpdater.getSnapshot().promptOpen).toBe(false);
    await module.carAppUpdater.manualCheck();
    expect(module.carAppUpdater.getSnapshot().promptOpen).toBe(true);
});

it('waits one full hour after a slow check before asking the native throttled updater again', async () => {
    const checkNow = vi.fn().mockImplementation(() => new Promise(resolve => {
        setTimeout(() => resolve({ state: 'up-to-date' }), 8_000);
    }));
    const module = await loadUpdater({
        getStatus: vi.fn().mockResolvedValue({ state: 'idle' }),
        checkNow,
    });
    await module.initCarAppUpdater();
    await vi.advanceTimersByTimeAsync(3_622_999);
    expect(checkNow).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(checkNow).toHaveBeenCalledTimes(2);
});

it('keeps an explicit install request made during an automatic download', async () => {
    const release = { state: 'available', tag: 'v0.7.27-android.466' };
    let resolveDownload: (result: object) => void = () => undefined;
    const downloadAndInstall = vi.fn().mockImplementation(() => new Promise(resolve => {
        resolveDownload = resolve;
    }));
    const openInstaller = vi.fn().mockResolvedValue({ ...release, state: 'installing' });
    const module = await loadUpdater({
        getStatus: vi.fn().mockResolvedValue({ state: 'idle' }),
        checkNow: vi.fn().mockResolvedValue(release),
        downloadAndInstall,
        openInstaller,
    });
    await module.initCarAppUpdater();
    await vi.advanceTimersByTimeAsync(15_000);
    const manual = module.carAppUpdater.downloadAndInstall();
    resolveDownload({ ...release, state: 'permission-required' });
    await manual;
    expect(downloadAndInstall).toHaveBeenCalledExactlyOnceWith({ auto: true });
    expect(openInstaller).toHaveBeenCalledTimes(1);
    expect(module.carAppUpdater.getSnapshot().state).toBe('installing');
});

it('keeps restored ready events silent until the user requests installation', async () => {
    const ready = { state: 'ready', tag: 'v0.7.27-android.466' };
    let notify: (status: object) => void = () => undefined;
    const module = await loadUpdater({
        getStatus: vi.fn().mockResolvedValue({ state: 'idle' }),
        addListener: vi.fn((_event: string, listener: typeof notify) => {
            notify = listener;
            return Promise.resolve({ remove: () => undefined });
        }),
        checkNow: vi.fn().mockResolvedValue({ ...ready, skipped: true }),
        openInstaller: vi.fn().mockImplementation(() => {
            notify({ ...ready, state: 'permission-required' });
            return Promise.resolve({ ...ready, state: 'permission-required' });
        }),
    });
    await module.initCarAppUpdater();
    notify(ready);
    expect(module.carAppUpdater.getSnapshot().promptOpen).toBe(false);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(module.carAppUpdater.getSnapshot().promptOpen).toBe(false);
    await module.carAppUpdater.openInstaller();
    expect(module.carAppUpdater.getSnapshot().state).toBe('permission-required');
    expect(module.carAppUpdater.getSnapshot().promptOpen).toBe(true);
});

it('honors the remaining native check interval on restart', async () => {
    const checkNow = vi.fn()
        .mockResolvedValueOnce({ state: 'idle', skipped: true, retryAfterMs: 25_000 })
        .mockResolvedValue({ state: 'up-to-date' });
    const module = await loadUpdater({ getStatus: vi.fn().mockResolvedValue({ state: 'idle' }), checkNow });
    await module.initCarAppUpdater();
    await vi.advanceTimersByTimeAsync(39_999);
    expect(checkNow).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(checkNow).toHaveBeenCalledTimes(2);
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

    await module.initCarAppUpdater(false);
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

    await module.initCarAppUpdater(false);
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

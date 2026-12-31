import { afterEach, expect, it, vi } from 'vitest';
import { useTvVoicePlay } from '../../../src/tv/hooks/useTvVoicePlay';

// Drive the real voice request effect with delayed native bridge and provider responses.
const runtime = vi.hoisted(() => ({
    cleanup: undefined as (() => void) | undefined,
    searchSongs: vi.fn(),
}));

vi.mock('react', () => ({
    useRef: (current: unknown) => ({ current }),
    useEffect: (effect: () => (() => void) | undefined) => {
        runtime.cleanup = effect();
    },
}));

vi.mock('../../../src/services/onlineMusic/omni', () => ({ omni: { searchSongs: runtime.searchSongs } }));

afterEach(() => {
    runtime.cleanup?.();
    vi.unstubAllGlobals();
    vi.resetAllMocks();
});

it.each(['song', 'entry', 'bridge', 'resume', 'native-pause', 'native-seek'])('drops a delayed %s request after pause', async kind => {
    let revision = 0;
    let nativeAction: (event: { action: string }) => void = () => undefined;
    const request = kind === 'resume'
        ? { action: 'resume' }
        : kind === 'entry' ? { entry: 'music.daily_recommendations' } : { query: 'Song B' };
    let finishBridge: (value: typeof request) => void = () => undefined;
    let finishSearch: (value: unknown) => void = () => undefined;
    let finishEntry: () => void = () => undefined;
    const bridge = kind === 'resume' || kind === 'bridge'
        ? new Promise<typeof request>(resolve => { finishBridge = resolve; })
        : Promise.resolve(request);
    runtime.searchSongs.mockImplementation(() => new Promise(resolve => { finishSearch = resolve; }));
    vi.stubGlobal('window', { Capacitor: {
        getPlatform: () => 'android',
        Plugins: { FoliaNative: {
            addListener: (event: string, callback: typeof nativeAction) => {
                if (event === 'mediaAction') nativeAction = callback;
                return { remove: vi.fn() };
            },
            consumeVoicePlayRequest: () => bridge,
        } },
    } });
    const play = vi.fn();
    useTvVoicePlay({
        currentSongKey: 'Song A',
        readRevision: () => revision,
        onResume: play,
        onPlayTracks: play,
        onPlayEntry: async (_entry, _query, canPlay) => {
            await new Promise<void>(resolve => { finishEntry = resolve; });
            if (canPlay()) play();
            return true;
        },
    });

    await new Promise(resolve => setTimeout(resolve, 0));
    if (kind === 'native-pause') nativeAction({ action: 'carTransportPause' });
    else if (kind === 'native-seek') nativeAction({ action: 'carTransportIntent' });
    else revision += 1;
    finishBridge(request);
    finishSearch({ items: [{ id: 2, name: 'Song B', artists: [], album: { id: 0, name: '' } }] });
    finishEntry();
    await Promise.resolve();
    await Promise.resolve();

    expect(play).not.toHaveBeenCalled();
    expect(runtime.searchSongs).toHaveBeenCalledTimes(kind === 'song' || kind.startsWith('native-') ? 1 : 0);
});

it('supersedes the older search as soon as a new voice request arrives', async () => {
    let wake: () => void = () => undefined;
    let revision = 0;
    let finishFirst: (value: unknown) => void = () => undefined;
    let finishSecond: (value: { query: string }) => void = () => undefined;
    const first = new Promise(resolve => { finishFirst = resolve; });
    const second = new Promise<{ query: string }>(resolve => { finishSecond = resolve; });
    const songB = { id: 2, name: 'Song B', artists: [], album: { id: 0, name: '' } };
    runtime.searchSongs.mockReturnValueOnce(first).mockResolvedValueOnce({ items: [songB] });
    vi.stubGlobal('window', { Capacitor: {
        getPlatform: () => 'android',
        Plugins: { FoliaNative: {
            addListener: (event: string, callback: () => void) => {
                if (event === 'voicePlayRequest') wake = callback;
                return { remove: vi.fn() };
            },
            consumeVoicePlayRequest: vi.fn()
                .mockResolvedValueOnce({ query: 'Song A' })
                .mockReturnValueOnce(second),
        } },
    } });
    const play = vi.fn(() => { revision += 1; });
    useTvVoicePlay({
        readRevision: () => revision,
        onPlayTracks: play,
        onPlayEntry: () => false,
        onResume: vi.fn(),
    });
    await new Promise(resolve => setTimeout(resolve, 0));
    wake();
    finishFirst({ items: [{ ...songB, id: 1, name: 'Song A' }] });
    await Promise.resolve();
    finishSecond({ query: 'Song B' });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(play).toHaveBeenCalledExactlyOnceWith([songB], 0);
});

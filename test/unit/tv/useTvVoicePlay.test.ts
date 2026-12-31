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

it.each(['song', 'entry', 'bridge', 'resume'])('drops a delayed %s request after pause', async kind => {
    let revision = 0;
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
            addListener: () => ({ remove: vi.fn() }),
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

    await Promise.resolve();
    await Promise.resolve();
    revision += 1;
    finishBridge(request);
    finishSearch({ items: [{ id: 2, name: 'Song B', artists: [], album: { id: 0, name: '' } }] });
    finishEntry();
    await Promise.resolve();
    await Promise.resolve();

    expect(play).not.toHaveBeenCalled();
    expect(runtime.searchSongs).toHaveBeenCalledTimes(kind === 'song' ? 1 : 0);
});

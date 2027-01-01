import { describe, expect, it, vi } from 'vitest';
import type { TFunction } from 'i18next';
import {
    buildCarPlaylistRecommendationCards,
    CAR_GUESS_YOU_LIKE_STATION,
    carPlaylistsWithRecommendations,
    filterCarPlaylists,
    playCarRecommendTarget,
} from '../../../src/car/carDiscoverCards';
import {
    DAILY_RECOMMENDATIONS_CARD_ID,
    PERSONAL_FM_CARD_ID,
} from '../../../src/library/core/home/homeCards';
import type { LibraryHomeCard } from '../../../src/library/core/home/homeModel.contract';
import type { SongResult } from '../../../src/types';
import type { ProviderCollection } from '../../../src/types/onlineMusic';

const t = ((key: string) => key) as unknown as TFunction;

const sampleSong = (id: number): SongResult => ({
    id,
    name: `Song ${id}`,
    artists: [{ id: 1, name: 'Artist' }],
    album: { id: 1, name: 'Album' },
    durationMs: 180_000,
});

describe('carDiscoverCards', () => {
    it('filters out liked playlists while preserving regular and cloud playlists', () => {
        const playlists: ProviderCollection[] = [
            { id: 'liked-1', providerId: 'netease', type: 'playlist', name: '我喜欢的音乐', isLiked: true },
            { id: 'pl-1', providerId: 'netease', type: 'playlist', name: '驾车歌单' },
            { id: 'cloud-1', providerId: 'netease', type: 'cloud', name: '云盘' },
        ];
        expect(filterCarPlaylists(playlists).map(item => item.id)).toEqual(['pl-1', 'cloud-1']);
    });

    it('adds the personal collection to playlists once and leaves other recommendations out', () => {
        const exclusive: ProviderCollection = {
            id: 'exclusive', providerId: 'kugou', type: 'playlist', name: '私人专属好歌',
            recommendationKind: 'personal-exclusive',
        };
        const other: ProviderCollection = { id: 'other', providerId: 'kugou', type: 'playlist', name: 'Other' };
        const cards: LibraryHomeCard[] = [
            { id: other.id, name: other.name, raw: other },
            { id: exclusive.id, name: exclusive.name, raw: exclusive },
        ];
        expect(carPlaylistsWithRecommendations([other], cards)).toEqual([exclusive, other]);
        expect(carPlaylistsWithRecommendations([exclusive, other], cards)).toEqual([exclusive, other]);
    });

    it('builds guess-you-like, personal-fm, and daily cards in order with fallback', () => {
        const fallback = buildCarPlaylistRecommendationCards([], t);
        expect(fallback.map(item => item.target)).toEqual(['guess-you-like', 'personal-fm', 'daily']);
        expect(fallback[0].card.name).toBe('tv.car.recommendTargetGuessYouLike');
        expect(fallback[1].card.id).toBe(PERSONAL_FM_CARD_ID);
        expect(fallback[2].card.id).toBe(DAILY_RECOMMENDATIONS_CARD_ID);

        const radioCards: LibraryHomeCard[] = [
            {
                id: PERSONAL_FM_CARD_ID,
                name: '私人FM',
                coverUrl: 'https://example.com/fm.jpg',
                type: 'radio',
                raw: { id: PERSONAL_FM_CARD_ID },
            },
            {
                id: DAILY_RECOMMENDATIONS_CARD_ID,
                name: '每日推荐',
                coverUrl: 'https://example.com/daily.jpg',
                type: 'daily_recommendations',
                raw: { id: DAILY_RECOMMENDATIONS_CARD_ID },
            },
            {
                id: 'station-99',
                name: '猜你喜欢',
                coverUrl: 'https://example.com/guess.jpg',
                type: 'radio',
                raw: { personalFm: { mode: 'DEFAULT', scene: null, station: CAR_GUESS_YOU_LIKE_STATION } },
            },
        ];
        const matched = buildCarPlaylistRecommendationCards(radioCards, t);
        expect(matched.map(item => item.card.coverUrl)).toEqual([
            'https://example.com/guess.jpg',
            'https://example.com/fm.jpg',
            'https://example.com/daily.jpg',
        ]);
    });

    it('dispatches playback for guess-you-like, personal-fm, and daily targets', async () => {
        const songs = [sampleSong(1)];
        const playPersonalFm = vi.fn(async launch => ({
            songs,
            launch: launch ?? { mode: 'DEFAULT', scene: null },
        }));
        const playDailyRecommendations = vi.fn(async () => songs);
        const playRecommendedCollection = vi.fn(async () => songs);
        const onPlayPersonalFm = vi.fn();
        const onPlayTracks = vi.fn();

        await playCarRecommendTarget({
            target: 'guess-you-like',
            online: { radioCards: [], playPersonalFm, playDailyRecommendations, playRecommendedCollection },
            onPlayPersonalFm,
            onPlayTracks,
        });
        expect(playPersonalFm).toHaveBeenCalledWith({
            mode: 'DEFAULT',
            scene: null,
            station: CAR_GUESS_YOU_LIKE_STATION,
        });
        expect(onPlayPersonalFm).toHaveBeenCalledTimes(1);

        await playCarRecommendTarget({
            target: 'personal-fm',
            online: { radioCards: [], playPersonalFm, playDailyRecommendations, playRecommendedCollection },
            onPlayPersonalFm,
            onPlayTracks,
        });
        expect(playPersonalFm).toHaveBeenLastCalledWith();
        expect(onPlayPersonalFm).toHaveBeenCalledTimes(2);

        await playCarRecommendTarget({
            target: 'daily',
            online: { radioCards: [], playPersonalFm, playDailyRecommendations, playRecommendedCollection },
            onPlayPersonalFm,
            onPlayTracks,
        });
        expect(playDailyRecommendations).toHaveBeenCalledTimes(1);
        expect(onPlayTracks).toHaveBeenCalledWith(songs, 0);

        await playCarRecommendTarget({
            target: 'personal-exclusive',
            online: { radioCards: [], playPersonalFm, playDailyRecommendations, playRecommendedCollection },
            refresh: true,
            onPlayPersonalFm,
            onPlayTracks,
        });
        expect(playRecommendedCollection).toHaveBeenCalledWith('personal-exclusive', true);
        expect(onPlayTracks).toHaveBeenLastCalledWith(songs, 0);
    });
});

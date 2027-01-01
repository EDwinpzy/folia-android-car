import type { TFunction } from 'i18next';
import type { LibraryHomeCard } from '../library/core/home/homeModel.contract';
import {
    DAILY_RECOMMENDATIONS_CARD_ID,
    isStationCard,
    PERSONAL_FM_CARD_ID,
} from '../library/core/home/homeCards';
import type { CarRecommendTarget } from '../stores/useCarPlaybackSettingsStore';
import type { TvOnlineCardKind } from '../tv/components/TvOnlineCard';
import type { TvOnlineHomeModel } from '../tv/hooks/useTvOnlineHome';
import type { SongResult } from '../types';
import type { ProviderCollection } from '../types/onlineMusic';
import type { PersonalFmLaunch } from '../types/personalFm';

// Helpers for the car playlists leading recommendation cards and one-tap recommend playback.
export const CAR_GUESS_YOU_LIKE_STATION = 'guess-you-like';

export type CarPlaylistRecommendEntry = {
    target: CarRecommendTarget;
    kind: TvOnlineCardKind;
    focusKey: string;
    card: LibraryHomeCard;
};

export const isCarGuessYouLikeCard = (card: Pick<LibraryHomeCard, 'id' | 'raw'>): boolean => {
    const station = (card.raw as { personalFm?: PersonalFmLaunch } | undefined)?.personalFm?.station;
    return station === CAR_GUESS_YOU_LIKE_STATION || isStationCard(card);
};

export const filterCarPlaylists = (
    playlists: readonly ProviderCollection[],
): ProviderCollection[] => playlists.filter(collection => collection.isLiked !== true);

/** Find the playable personal collection without depending on a provider's raw card IDs. */
export const findCarPersonalExclusiveCollection = (
    radioCards: readonly LibraryHomeCard[],
): ProviderCollection | undefined => {
    for (const card of radioCards) {
        const collection = card.raw as ProviderCollection | undefined;
        if (collection?.recommendationKind === 'personal-exclusive' && collection.providerId) return collection;
    }
    return undefined;
};

/** Include the recommendation in the car playlist list once, while keeping the account playlists intact. */
export const carPlaylistsWithRecommendations = (
    playlists: readonly ProviderCollection[],
    radioCards: readonly LibraryHomeCard[],
): ProviderCollection[] => {
    const visible = filterCarPlaylists(playlists);
    const exclusive = findCarPersonalExclusiveCollection(radioCards);
    return exclusive && !visible.some(item => item.providerId === exclusive.providerId && item.id === exclusive.id)
        ? [exclusive, ...visible] : visible;
};

export const buildCarPlaylistRecommendationCards = (
    radioCards: readonly LibraryHomeCard[],
    t: TFunction,
): CarPlaylistRecommendEntry[] => {
    const guessCard = radioCards.find(isCarGuessYouLikeCard);
    const fmCard = radioCards.find(card => card.id === PERSONAL_FM_CARD_ID);
    const dailyCard = radioCards.find(card => card.id === DAILY_RECOMMENDATIONS_CARD_ID);

    return [
        {
            target: 'guess-you-like',
            kind: 'personal-fm',
            focusKey: 'playlist-rec-guess-you-like',
            card: guessCard ?? {
                id: 'car_guess_you_like',
                name: t('tv.car.recommendTargetGuessYouLike'),
                description: t('home.radio'),
                summary: '',
                type: 'radio',
                raw: {
                    personalFm: {
                        mode: 'DEFAULT',
                        scene: null,
                        station: CAR_GUESS_YOU_LIKE_STATION,
                    },
                },
            },
        },
        {
            target: 'personal-fm',
            kind: 'personal-fm',
            focusKey: 'playlist-rec-personal-fm',
            card: fmCard ?? {
                id: PERSONAL_FM_CARD_ID,
                name: t('tv.car.recommendTargetPersonalFm'),
                description: t('home.personalFm'),
                summary: '',
                type: 'radio',
                raw: { id: PERSONAL_FM_CARD_ID },
            },
        },
        {
            target: 'daily',
            kind: 'daily',
            focusKey: 'playlist-rec-daily',
            card: dailyCard ?? {
                id: DAILY_RECOMMENDATIONS_CARD_ID,
                name: t('tv.car.recommendTargetDaily'),
                description: t('home.dailyRecommendationsDescription'),
                summary: '',
                type: 'daily_recommendations',
                raw: { id: DAILY_RECOMMENDATIONS_CARD_ID },
            },
        },
    ];
};

export const playCarRecommendTarget = async ({
    target,
    online,
    refresh = false,
    onPlayPersonalFm,
    onPlayTracks,
}: {
    target: CarRecommendTarget;
    online: Pick<TvOnlineHomeModel, 'radioCards' | 'playPersonalFm' | 'playDailyRecommendations' | 'playRecommendedCollection'>;
    refresh?: boolean;
    onPlayPersonalFm: (songs: SongResult[], launch: PersonalFmLaunch) => void;
    onPlayTracks: (songs: SongResult[], startIndex: number) => void;
}): Promise<boolean> => {
    if (target === 'personal-exclusive') {
        const songs = await online.playRecommendedCollection('personal-exclusive', refresh);
        if (!songs) return false;
        onPlayTracks(songs, 0);
        return true;
    }
    if (target === 'daily') {
        const songs = await (refresh ? online.playDailyRecommendations(true) : online.playDailyRecommendations());
        if (!songs) return false;
        onPlayTracks(songs, 0);
        return true;
    }
    if (target === 'guess-you-like') {
        const guessCard = online.radioCards.find(isCarGuessYouLikeCard);
        const selection: PersonalFmLaunch = (
            guessCard?.raw as { personalFm?: PersonalFmLaunch } | undefined
        )?.personalFm ?? {
            mode: 'DEFAULT',
            scene: null,
            station: CAR_GUESS_YOU_LIKE_STATION,
        };
        const playback = await (refresh
            ? online.playPersonalFm(selection, { refresh: true }) : online.playPersonalFm(selection));
        if (!playback) return false;
        onPlayPersonalFm(playback.songs, playback.launch);
        return true;
    }
    const playback = await (refresh
        ? online.playPersonalFm(undefined, { refresh: true }) : online.playPersonalFm());
    if (!playback) return false;
    onPlayPersonalFm(playback.songs, playback.launch);
    return true;
};

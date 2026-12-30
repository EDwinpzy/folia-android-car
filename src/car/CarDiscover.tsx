import { useCallback, useMemo, type ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { TvRadioCards } from '../tv/components/TvHomeLibrarySection';
import { TvPlaylistCard } from '../tv/components/TvPlaylistCard';
import type { ProviderCollection } from '../types/onlineMusic';
import type { CarRecommendTarget } from '../stores/useCarPlaybackSettingsStore';
import {
    buildCarPlaylistRecommendationCards,
    filterCarPlaylists,
    playCarRecommendTarget,
} from './carDiscoverCards';

// Car library browsing uses the same account, recommendation and explore feeds as the app.
export type CarDiscoverProps = ComponentProps<typeof TvRadioCards> & {
    section: 'playlists' | 'radio';
    playlists: ProviderCollection[];
    onOpenAccount: () => void;
};

export const CarDiscover = (props: CarDiscoverProps) => {
    const { t } = useTranslation();
    const {
        account,
        section,
        playlists,
        online,
        onOpenAccount,
        onOpenCollection,
        onPlayPersonalFm,
        onPlayTracks,
    } = props;
    const radio = section === 'radio';
    const visiblePlaylists = useMemo(() => filterCarPlaylists(playlists), [playlists]);
    const leadingCards = useMemo(
        () => buildCarPlaylistRecommendationCards(online.radioCards, t),
        [online.radioCards, t],
    );
    const activateLeadingTarget = useCallback((target: CarRecommendTarget) => {
        void playCarRecommendTarget({
            target,
            online,
            onPlayPersonalFm,
            onPlayTracks,
        });
    }, [onPlayPersonalFm, onPlayTracks, online]);

    if (!account.isAuthenticated) return (
        <div className="car-empty-state">
            <p>{radio ? t('tv.home.loginForRadio') : t('tv.home.loginForPlaylists')}</p>
            <div className="car-actions">
                <button type="button" className="car-primary-pill" data-tv-focusable="true" data-tv-focus-key="car-online-login"
                    onClick={onOpenAccount}>{t('options.settingsWindowName')}</button>
            </div>
        </div>
    );
    return (
        <>
            {online.radioActionError && <p role="alert">{t('tv.home.radioPlaybackError')}</p>}
            <div className="car-grid">
                {radio ? <TvRadioCards {...props} /> : (
                    <>
                        {leadingCards.map(entry => (
                            <button
                                type="button"
                                key={entry.focusKey}
                                className={`tv-collection-card tv-online-card car-rec-icon-card is-${entry.kind}`}
                                data-tv-focusable="true"
                                data-tv-focus-key={entry.focusKey}
                                data-tv-online-kind={entry.kind}
                                aria-label={entry.card.name}
                                onClick={() => activateLeadingTarget(entry.target)}
                            >
                                <span className="tv-collection-cover">
                                    <img src={entry.iconUrl} alt="" decoding="async" />
                                </span>
                            </button>
                        ))}
                        {visiblePlaylists.map(collection => {
                            const id = `playlist-${collection.type}-${collection.id}`;
                            return <TvPlaylistCard key={id} focusKey={id} collection={collection}
                                onActivate={onOpenCollection} />;
                        })}
                    </>
                )}
            </div>
        </>
    );
};

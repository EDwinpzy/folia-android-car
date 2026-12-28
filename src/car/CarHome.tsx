import { AudioLines, FolderOpen, Heart, ListMusic, Play, Radio, RefreshCw, Search, Settings } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useEffect, useRef, type ReactNode } from 'react';
import type { SongResult } from '../types';
import { getPlaybackSongKey, isSamePlaybackSong } from '../utils/appPlaybackGuards';
import { formatTvTime } from '../tv/model/tvLyricFill';
import { TvSongCard } from '../tv/components/TvSongCard';
import type { TvAccountModel } from '../tv/hooks/useTvAccount';
import type { TvLibraryModel } from '../tv/hooks/useTvLibrary';
import { CAR_HOME_ROW_SIZE } from '../tv/model/tvCarHome';
import type { TvPlayerModel } from '../tv/model/tvTypes';
import { TvCarToolbar } from './TvCarToolbar';
import { CarDiscover, type CarDiscoverProps } from './CarDiscover';
import { CarSettings } from './CarSettings';
import { useCarLibraryActions } from './useCarLibraryActions';

// Keep transport within reach while the passenger browses local and online tracks.
const sections = [
    { id: 'radio', label: 'home.radioTab', icon: Radio },
    { id: 'liked', label: 'tv.home.liked', icon: Heart },
    { id: 'playlists', label: 'home.playlists', icon: ListMusic },
    { id: 'local', label: 'libraryTui.sourceLocal', icon: FolderOpen },
    { id: 'settings', label: 'options.settingsWindowName', icon: Settings },
] as const;

export type CarLibraryView = {
    section: typeof sections[number]['id'];
    limit: number;
};

export const initialCarView: CarLibraryView = { section: 'radio', limit: CAR_HOME_ROW_SIZE };

type CarHomeProps = Pick<CarDiscoverProps, 'online' | 'onOpenCollection' | 'onPlayPersonalFm'> & {
    onOpenEffects: () => void;
    account: TvAccountModel;
    library: TvLibraryModel;
    player: TvPlayerModel;
    view: CarLibraryView;
    onViewChange: (view: CarLibraryView) => void;
    onActivateHero: () => void;
    onOpenPlayer: () => void;
    detail?: ReactNode;
    searchActive?: boolean;
    hidden?: boolean;
    onOpenSearch: () => void;
    onOpenAccount: () => void;
    onPlayTracks: (songs: SongResult[], index: number) => void;
    inert: boolean;
};

export const CarHome = ({
    account, library, player, view, onViewChange, onActivateHero, onOpenPlayer,
    detail, searchActive, hidden, onOpenSearch, onOpenAccount, onPlayTracks, inert,
    online, onOpenCollection, onPlayPersonalFm, onOpenEffects,
}: CarHomeProps) => {
    const { t } = useTranslation();
    const { section, limit } = view;
    const openAccountSettings = () => onViewChange({ section: 'settings', limit: CAR_HOME_ROW_SIZE });
    const { busy, needsAllFilesAccess, scanDeviceMusic, scanAllFilesMusic } =
        useCarLibraryActions(library.refreshLocalSongs);
    const lastAutoSection = useRef<string | null>(null);
    useEffect(() => {
        if (section !== 'local') {
            lastAutoSection.current = null;
            return;
        }
        if (lastAutoSection.current === 'local') return;
        lastAutoSection.current = 'local';
        void scanDeviceMusic();
    }, [scanDeviceMusic, section]);

    const tracks = section === 'local' ? library.localSongs : library.likedSongs;
    const needsLogin = section === 'liked' && !account.isAuthenticated;
    const loading = section === 'local' ? library.isLoadingLocal && tracks.length === 0
        : section === 'liked' && library.isLoadingLiked;
    const scanning = section === 'local' && busy === 'scan';
    const emptyLabel = section === 'local' ? t('localMusic.noLocalMusic')
        : needsLogin ? t('tv.home.loginForLiked')
            : library.likedError ? t('tv.home.likedError') : t('tv.home.likedEmpty');
    const scanStatus = scanning ? t('tv.car.scanning')
        : needsAllFilesAccess && tracks.length === 0 ? t('tv.car.scanAllFilesHint')
            : tracks.length ? t('tv.common.trackCount', { count: tracks.length }) : emptyLabel;
    const title = sections.find(item => item.id === section) ?? sections[0];
    const SectionIcon = title.icon;
    const showPlayAll = (section === 'liked' || section === 'local') && tracks.length > 0;
    const showInlineActions = showPlayAll || section === 'local';

    return (
        <div id="tv-layer-home" data-tv-layer="home" className="tv-page car-cockpit" hidden={hidden} inert={inert || hidden || undefined}>
            <nav className="car-rail" data-tv-focus-group="car-sections" data-tv-focus-axis="vertical">
                <div className="car-rail-brand" aria-hidden="true">
                    <span className="car-rail-logo"><AudioLines size={20} /></span>
                    <span className="car-rail-brand-text">{t('tv.car.brand')}</span>
                </div>
                <button type="button" data-tv-focusable="true" data-tv-focus-key="home-search"
                    data-car-active={searchActive || undefined} aria-current={searchActive ? 'page' : undefined}
                    aria-label={t('tv.search.open')} onClick={onOpenSearch}>
                    <Search size={26} /><span>{t('tv.search.action')}</span>
                </button>
                {sections.map(({ id, label, icon: Icon }) => (
                    <button
                        key={id}
                        type="button"
                        data-tv-focusable="true"
                        data-tv-focus-key={`car-section-${id}`}
                        data-car-active={!searchActive && section === id ? true : undefined}
                        aria-current={!searchActive && section === id ? 'page' : undefined}
                        onClick={() => {
                            if (detail || id !== section) onViewChange({ section: id, limit: CAR_HOME_ROW_SIZE });
                        }}
                    >
                        <Icon size={26} />
                        <span>{t(label)}</span>
                    </button>
                ))}
            </nav>
            {detail ?? <main className="car-library-body" key={section} data-tv-focus-container="home-body">
                {section === 'settings' ? (
                    <CarSettings account={account} onOpenAccount={onOpenAccount} onOpenEffects={onOpenEffects} />
                ) : section === 'playlists' || section === 'radio' ? (
                    <CarDiscover
                        section={section}
                        account={account}
                        playlists={library.playlists}
                        online={online}
                        onOpenAccount={openAccountSettings}
                        onOpenCollection={onOpenCollection}
                        onPlayPersonalFm={onPlayPersonalFm}
                        onPlayTracks={onPlayTracks}
                    />
                ) : (
                    <>
                        {showInlineActions && (
                            <div className="car-inline-actions" data-tv-focus-group="home-header" data-tv-focus-axis="horizontal">
                                {showPlayAll && (
                                    <button type="button" className="car-primary-pill" data-tv-focusable="true"
                                        aria-label={t('tv.collection.playAll')} data-tv-focus-key="car-play-all"
                                        onClick={() => onPlayTracks(tracks, 0)}>
                                        <Play size={18} fill="currentColor" />{t('tv.collection.playAll')}
                                    </button>
                                )}
                                {section === 'local' && (
                                    <>
                                        {tracks.length > 0 && (
                                            <button type="button" className="car-secondary-action" data-tv-focusable="true"
                                                aria-label={t('tv.car.rescan')} data-tv-focus-key="car-rescan-local" aria-busy={scanning} disabled={scanning}
                                                onClick={() => void scanDeviceMusic()}>
                                                <RefreshCw size={18} />{t('tv.car.rescan')}
                                            </button>
                                        )}
                                        <button type="button" className="car-secondary-action" data-tv-focusable="true"
                                            aria-label={t('tv.car.scanAllFiles')} data-tv-focus-key="car-scan-all-files" aria-busy={scanning} disabled={scanning}
                                            onClick={() => void scanAllFilesMusic()}>
                                            {t('tv.car.scanAllFiles')}
                                        </button>
                                    </>
                                )}
                            </div>
                        )}
                        {tracks.length === 0 && (
                            <div className="car-empty-state" role="status">
                                <div className="car-empty-icon"><SectionIcon size={36} /></div>
                                <p>{loading ? t('tv.home.loading') : section === 'local' ? scanStatus : emptyLabel}</p>
                                {!loading && !scanning && (
                                    <button type="button" className="car-primary-pill" data-tv-focusable="true"
                                        data-tv-focus-key="car-empty-action"
                                        onClick={section === 'local' ? () => void scanDeviceMusic()
                                            : needsLogin ? openAccountSettings : onOpenSearch}>
                                        {section === 'local' && <RefreshCw />}
                                        {section === 'local' ? t('tv.car.rescan') : needsLogin ? t('options.settingsWindowName') : t('tv.search.action')}
                                    </button>
                                )}
                            </div>
                        )}
                        <div className="car-tracks" data-tv-focus-group={`home-${section}`} data-tv-focus-axis="vertical">
                            {tracks.slice(0, limit).map((song, index) => {
                                const key = getPlaybackSongKey(song);
                                const isCurrent = isSamePlaybackSong(player.currentSong, song);
                                return (
                                    <div className={`car-row${isCurrent ? ' is-current-row' : ''}`} key={key}>
                                        <TvSongCard
                                            focusKey={`home-${section}-${key}`}
                                            song={song}
                                            isCurrent={isCurrent}
                                            onActivate={() => onPlayTracks(tracks, index)}
                                        />
                                        <span>{song.durationMs > 0 ? formatTvTime(song.durationMs / 1000) : ''}</span>
                                    </div>
                                );
                            })}
                        </div>
                        {tracks.length > limit && (
                            <button
                                type="button"
                                className="car-load-more"
                                data-tv-focusable="true"
                                data-tv-focus-key="car-load-more"
                                onClick={() => onViewChange({ section, limit: limit + CAR_HOME_ROW_SIZE })}
                            >
                                {t('home.loadMore')}
                            </button>
                        )}
                    </>
                )}
            </main>}
            {!hidden && (
                <TvCarToolbar
                    onTransportAction={online.cancelRadioPlayback}
                    player={player}
                    onActivateHero={onActivateHero}
                    onOpenPlayer={player.currentSong ? onOpenPlayer : onOpenSearch}
                    onLikeChanged={library.applyLikedSongChange}
                />
            )}
        </div>
    );
};

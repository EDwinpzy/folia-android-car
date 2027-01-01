import { Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatTvTime } from '../tv/model/tvLyricFill';
import { TvSongCard } from '../tv/components/TvSongCard';
import type { SongResult } from '../types';
import type { CarRecommendTarget } from '../stores/useCarPlaybackSettingsStore';

// Right-pane queue view shown in the car home cockpit when the driver taps the recommend menu.
export const CAR_RECOMMEND_TARGET_LABEL_KEY: Record<CarRecommendTarget, string> = {
    'guess-you-like': 'tv.car.recommendTargetGuessYouLike',
    'personal-fm': 'tv.car.recommendTargetPersonalFm',
    daily: 'tv.car.recommendTargetDaily',
};

export const CarRecommendQueue = ({
    target,
    queue,
    currentIndex,
    loading,
    error,
    onPlayIndex,
}: {
    target: CarRecommendTarget;
    queue: SongResult[];
    currentIndex: number;
    loading: boolean;
    error?: boolean;
    onPlayIndex: (index: number) => void;
}) => {
    const { t } = useTranslation();
    return (
        <main className="car-library-body" data-tv-focus-container="home-body" data-car-recommend-queue={target}
            aria-busy={loading}>
            <div className="car-section-heading">
                <h2>{t(CAR_RECOMMEND_TARGET_LABEL_KEY[target])}</h2>
                <span role="status">{loading && queue.length > 0 ? t('tv.home.loading')
                    : queue.length > 0 ? t('tv.common.trackCount', { count: queue.length }) : ''}</span>
            </div>
            {error && queue.length > 0 && <p role="alert">{t('tv.home.radioPlaybackError')}</p>}
            {loading && queue.length === 0 ? (
                <div className="car-empty-state" role="status">
                    <Loader2 size={28} className="tv-spin" />
                    <p>{t('tv.home.loading')}</p>
                </div>
            ) : queue.length === 0 ? (
                <div className="car-empty-state" role={error ? 'alert' : 'status'}>
                    <p>{error ? t('tv.home.radioPlaybackError') : t('tv.player.queueEmpty')}</p>
                </div>
            ) : (
                <div className="car-tracks" data-tv-focus-group="car-recommend-queue" data-tv-focus-axis="vertical">
                    {queue.map((song, index) => (
                        <div className={`car-row${index === currentIndex ? ' is-current-row' : ''}`} key={`${song.id}-${index}`}>
                            <TvSongCard
                                focusKey={`recommend-queue-${index}`}
                                song={song}
                                isCurrent={index === currentIndex}
                                onActivate={() => onPlayIndex(index)}
                            />
                            <span>{song.durationMs > 0 ? formatTvTime(song.durationMs / 1000) : ''}</span>
                        </div>
                    ))}
                </div>
            )}
        </main>
    );
};

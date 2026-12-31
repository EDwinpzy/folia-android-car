// src/tv/components/TvControlDock.tsx

import { CarSeekBar } from '../../car/CarSeekBar';
import { motion, useMotionValueEvent, useTransform } from 'framer-motion';
import {
    Disc3,
    Heart,
    ListMusic,
    Pause,
    Play,
    Repeat,
    Repeat1,
    Shuffle,
    SkipBack,
    SkipForward,
    Sparkles,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useCallback, useEffect, useRef } from 'react';
import { getSongArtistLabel } from '../../services/onlineMusic/songMetadata';
import type { TvSongLikeModel } from '../hooks/useTvSongLike';
import { formatTvTime } from '../model/tvLyricFill';
import type { TvPlayerModel } from '../model/tvTypes';
import { resolveTvSongCoverUrl, TV_COVER_SIZE } from '../services/tvPlaybackSource';
import type { CarActiveSpectrumStyle } from '../../types/carPlayerLook';

const TvProgress = ({ player, constrained }: { player: TvPlayerModel; constrained: boolean }) => {
    const positionLabelRef = useRef<HTMLSpanElement>(null);
    const remainingLabelRef = useRef<HTMLSpanElement>(null);
    const lastClockBucketRef = useRef(Number.NaN);
    const clockStepSeconds = constrained ? 10 : 1;
    const progress = useTransform(player.currentTime, time => (
        player.duration > 0 ? Math.max(0, Math.min(1, time / player.duration)) : 0
    ));
    const writeClock = useCallback((time: number) => {
        const safeTime = Number.isFinite(time) ? Math.max(0, time) : 0;
        const bucket = Math.floor(safeTime / clockStepSeconds);
        if (bucket === lastClockBucketRef.current) return;
        lastClockBucketRef.current = bucket;
        if (positionLabelRef.current) {
            positionLabelRef.current.textContent = formatTvTime(safeTime);
        }
        if (remainingLabelRef.current) {
            remainingLabelRef.current.textContent = `-${formatTvTime(Math.max(0, player.duration - safeTime))}`;
        }
    }, [clockStepSeconds, player.duration]);

    useMotionValueEvent(player.currentTime, 'change', writeClock);
    useEffect(() => {
        lastClockBucketRef.current = Number.NaN;
        writeClock(player.currentTime.get());
    }, [player.currentTime, writeClock]);

    return (
        <div className="tv-control-progress">
            <span ref={positionLabelRef}>{formatTvTime(player.currentTime.get())}</span>
            <div className="tv-control-track">
                <motion.i style={{ scaleX: progress }} />
            </div>
            <span ref={remainingLabelRef}>
                -{formatTvTime(Math.max(0, player.duration - player.currentTime.get()))}
            </span>
        </div>
    );
};

export const TvControlDock = ({
    player,
    like,
    constrained,
    onOpenQueue,
    onOpenEffects,
    onSeekingChange,
    car = false,
    photonWave = false,
    spectrumStyle,
    capsuleTransport = false,
    showCoverMeta = true,
    hideUtilities = false,
    blocked = false,
    onPrevious = player.previous,
}: {
    player: TvPlayerModel;
    like: TvSongLikeModel;
    constrained: boolean;
    onOpenQueue: () => void;
    onOpenEffects?: () => void;
    onSeekingChange?: (seeking: boolean) => void;
    car?: boolean;
    photonWave?: boolean;
    spectrumStyle?: CarActiveSpectrumStyle;
    capsuleTransport?: boolean;
    showCoverMeta?: boolean;
    hideUtilities?: boolean;
    blocked?: boolean;
    onPrevious?: () => void;
}) => {
    const { t } = useTranslation();
    const song = player.currentSong;
    const coverUrl = resolveTvSongCoverUrl(song, TV_COVER_SIZE.row);
    const playModeLabel = player.playMode === 'single'
        ? t('tv.player.playModeSingle')
        : player.playMode === 'shuffle'
            ? t('tv.player.playModeShuffle')
            : t('tv.player.playModeList');
    const playModeButton = (
        <button
            type="button"
            className={`is-utility${player.playMode !== 'list' ? ' is-active-mode' : ''}`}
            data-tv-focusable="true"
            data-tv-focus-key="controls-play-mode"
            disabled={blocked}
            onClick={player.cyclePlayMode}
            aria-label={playModeLabel}
            title={playModeLabel}
        >
            {player.playMode === 'single'
                ? <Repeat1 size={21} />
                : player.playMode === 'shuffle'
                    ? <Shuffle size={21} />
                    : <Repeat size={21} />}
        </button>
    );
    const likeButton = (
        <button
            type="button"
            className={`is-utility${like.isLiked ? ' is-liked' : ''}`}
            data-tv-focusable="true"
            data-tv-focus-key="controls-like"
            onClick={like.toggle}
            aria-label={
                like.disabledReason
                || (like.isLiked ? t('player.unlike') : t('player.like'))
            }
            aria-pressed={like.isLiked}
            aria-busy={like.pending || undefined}
            title={like.disabledReason}
            disabled={like.disabled || blocked}
        >
            <Heart
                size={21}
                fill={like.isLiked ? 'currentColor' : 'none'}
            />
        </button>
    );
    return (
        <section id="tv-layer-controls" data-tv-layer="controls" className="tv-control-dock" data-tv-fixed-focus={car || undefined}>
            {car ? (
                <CarSeekBar
                    player={player}
                    onSeekingChange={onSeekingChange}
                    blocked={blocked}
                    photonWave={photonWave}
                    spectrumStyle={spectrumStyle}
                    showTimes
                />
            ) : (
                <TvProgress player={player} constrained={constrained} />
            )}
            <div className="tv-control-main">
                {(!car || showCoverMeta) && (
                <div className="tv-control-song">
                    {coverUrl ? (
                        <img src={coverUrl} alt="" loading="eager" decoding="async" />
                    ) : car ? (
                        <span className="tv-control-cover-fallback" aria-hidden="true">
                            <Disc3 size={26} />
                        </span>
                    ) : null}
                    <span>
                        <strong>{song?.name || t('tv.player.noSong')}</strong>
                        <small>{song ? getSongArtistLabel(song) : t('tv.home.chooseSong')}</small>
                    </span>
                </div>
                )}
                <div
                    className="tv-control-buttons"
                    data-tv-focus-group="controls-actions"
                    data-tv-focus-axis="horizontal"
                >
                    {car && !capsuleTransport && (
                        <span className="car-control-actions">
                            {playModeButton}
                            {likeButton}
                        </span>
                    )}
                    <span className="tv-control-transport">
                        <button
                            type="button"
                            data-tv-focusable="true"
                            data-tv-focus-key="controls-prev"
                            disabled={blocked}
                            onClick={onPrevious}
                            aria-label={t('tv.player.previous')}
                        >
                            <SkipBack size={24} fill="currentColor" />
                        </button>
                        <button
                            type="button"
                            className="is-primary"
                            data-tv-focusable="true"
                            data-tv-focus-key="controls-play"
                            disabled={blocked}
                            onClick={player.togglePlayback}
                            aria-label={(player.status === 'playing' || player.nativePlayPending || player.recovering || Boolean(player.skipSeconds)) ? t('tv.player.pause') : t('tv.player.play')}
                        >
                            {(player.status === 'playing' || player.nativePlayPending || player.recovering || Boolean(player.skipSeconds))
                                ? <Pause size={28} fill="currentColor" />
                                : <Play size={28} fill="currentColor" />}
                        </button>
                        <button
                            type="button"
                            data-tv-focusable="true"
                            data-tv-focus-key="controls-next"
                            disabled={blocked}
                            onClick={player.next}
                            aria-label={t('tv.player.next')}
                        >
                            <SkipForward size={24} fill="currentColor" />
                        </button>
                        {car && capsuleTransport && playModeButton}
                        {car && capsuleTransport && likeButton}
                    </span>
                    {!hideUtilities && (
                        <span className="tv-control-utilities">
                            {!car && likeButton}
                            <button
                                type="button"
                                className="is-utility"
                                data-tv-focusable="true"
                                data-tv-focus-key="controls-queue"
                                disabled={blocked}
                                onClick={onOpenQueue}
                                aria-label={t('tv.player.queue')}
                            >
                                <ListMusic size={21} />
                            </button>
                            {onOpenEffects && (
                                <button
                                    type="button"
                                    className="is-utility"
                                    data-tv-focusable="true"
                                    data-tv-focus-key="controls-effects"
                                    disabled={blocked}
                                    onClick={onOpenEffects}
                                    aria-label={t(car ? 'tv.carThemes.presets' : 'tv.effects.open')}
                                >
                                    <Sparkles size={21} />
                                </button>
                            )}
                        </span>
                    )}
                </div>
            </div>
        </section>
    );
};

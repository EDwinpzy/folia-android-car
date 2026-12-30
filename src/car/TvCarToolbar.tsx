// src/car/TvCarToolbar.tsx

import { useRef, type PointerEvent } from 'react';
import {
    Heart,
    Music2,
    Pause,
    Play,
    Repeat,
    Repeat1,
    Shuffle,
    SkipBack,
    SkipForward,
} from 'lucide-react';
import { carPlaybackNotice } from './carPlaybackNotice';
import { useTranslation } from 'react-i18next';
import { getSongArtistLabel } from '../services/onlineMusic/songMetadata';
import type { TvPlayerModel } from '../tv/model/tvTypes';
import { resolveTvSongCoverUrl, TV_COVER_SIZE } from '../tv/services/tvPlaybackSource';
import { useTvSongLike } from '../tv/hooks/useTvSongLike';
import { CarSeekBar } from './CarSeekBar';
import { captureCarPlayerOrigin } from './carMotion';

const COVER_SWIPE_THRESHOLD_PX = 48;
const COVER_SWIPE_DOMINANCE = 1.25;

export const TvCarToolbar = ({
    hidden,
    player,
    onTransportAction,
    onActivateHero,
    onOpenPlayer,
    onLikeChanged,
}: {
    hidden?: boolean;
    player: TvPlayerModel;
    onTransportAction: () => void;
    onActivateHero: () => void;
    onOpenPlayer: () => void;
    onLikeChanged: Parameters<typeof useTvSongLike>[1];
}) => {
    const { t } = useTranslation();
    const artRef = useRef<HTMLSpanElement>(null);
    const swipeStartRef = useRef<{ id: number; x: number; y: number } | null>(null);
    const suppressClickUntilRef = useRef(0);
    const song = player.currentSong;
    const like = useTvSongLike(song, onLikeChanged);
    const coverUrl = resolveTvSongCoverUrl(song, TV_COVER_SIZE.card);
    const isPlaying = (player.status === 'playing' || player.nativePlayPending || player.recovering || Boolean(player.skipSeconds));
    const transportLabel = isPlaying ? t('tv.player.pause') : t('tv.player.play');
    const playModeLabel = player.playMode === 'single'
        ? t('tv.player.playModeSingle')
        : player.playMode === 'shuffle'
            ? t('tv.player.playModeShuffle')
            : t('tv.player.playModeList');
    const detail = carPlaybackNotice(player, t) || (player.status === 'loading' ? t('tv.car.preparing')
        : song ? getSongArtistLabel(song) || t('localMusic.unknownArtist') : t('tv.home.chooseSong'));

    const togglePlayback = () => {
        if (song) player.togglePlayback();
        else onActivateHero();
    };

    const handleCoverPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
        if (!song || !event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
        swipeStartRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
        suppressClickUntilRef.current = 0;
    };

    const handleCoverPointerUp = (event: PointerEvent<HTMLButtonElement>) => {
        const start = swipeStartRef.current;
        swipeStartRef.current = null;
        if (!start || start.id !== event.pointerId || !song) return;
        const deltaX = event.clientX - start.x;
        const deltaY = event.clientY - start.y;
        const horizontal = Math.abs(deltaX);
        const vertical = Math.abs(deltaY);
        if (horizontal >= COVER_SWIPE_THRESHOLD_PX && horizontal > vertical * COVER_SWIPE_DOMINANCE) {
            suppressClickUntilRef.current = performance.now() + 350;
            onTransportAction();
            if (deltaX < 0) player.next();
            else player.skipPrevious();
        }
    };

    return (
        <section
            id="tv-layer-car-console"
            onClickCapture={onTransportAction}
            onPointerDownCapture={onTransportAction}
            className="tv-car-console"
            aria-label={t('tv.car.title')}
        >
            <button
                type="button"
                className="tv-car-now-playing"
                data-tv-focusable="true"
                data-tv-focus-key="car-open-player"
                onPointerDown={handleCoverPointerDown}
                onPointerUp={handleCoverPointerUp}
                onPointerCancel={() => { swipeStartRef.current = null; }}
                onClick={() => {
                    if (performance.now() < suppressClickUntilRef.current) {
                        suppressClickUntilRef.current = 0;
                        return;
                    }
                    if (song) captureCarPlayerOrigin(artRef.current);
                    onOpenPlayer();
                }}
            >
                <span ref={artRef} className="tv-car-art" aria-hidden="true">
                    {coverUrl ? <img key={coverUrl} src={coverUrl} alt="" decoding="async"
                        onError={event => { event.currentTarget.style.visibility = 'hidden'; }} /> : <Music2 size={48} />}
                </span>
                <span className="car-song-copy">
                    <strong>{song?.name || t('tv.car.noSong')}</strong>
                    <small aria-live="polite">{like.notice?.text ?? detail}</small>
                </span>
            </button>
            <div className="tv-car-transport" data-tv-focus-group="car-transport" data-tv-focus-axis="horizontal">
                <button
                    type="button"
                    data-tv-focusable="true"
                    data-tv-focus-key="car-previous"
                    disabled={!song}
                    onClick={player.skipPrevious}
                    aria-label={t('tv.player.previous')}
                >
                    <SkipBack size={28} fill="currentColor" />
                </button>
                <button
                    type="button"
                    className="is-primary"
                    data-tv-focusable="true"
                    data-tv-focus-key="car-play"
                    onClick={togglePlayback}
                    aria-label={transportLabel}
                >
                    {isPlaying
                        ? <Pause size={34} fill="currentColor" />
                        : <Play size={34} fill="currentColor" />}
                </button>
                <button
                    type="button"
                    data-tv-focusable="true"
                    data-tv-focus-key="car-next"
                    disabled={!song}
                    onClick={player.next}
                    aria-label={t('tv.player.next')}
                >
                    <SkipForward size={28} fill="currentColor" />
                </button>
            </div>
            {song && (
                <div className="car-song-actions">
                    <button
                        type="button"
                        className={`car-play-mode${player.playMode !== 'list' ? ' is-active' : ''}`}
                        data-tv-focusable="true"
                        data-tv-focus-key="car-play-mode"
                        aria-label={playModeLabel}
                        title={playModeLabel}
                        onClick={player.cyclePlayMode}
                    >
                        {player.playMode === 'single'
                            ? <Repeat1 size={24} />
                            : player.playMode === 'shuffle'
                                ? <Shuffle size={24} />
                                : <Repeat size={24} />}
                    </button>
                    <button type="button" className="car-favorite" data-tv-focusable="true" data-tv-focus-key="car-like"
                        aria-label={like.disabledReason || t(like.isLiked ? 'player.unlike' : 'player.like')}
                        aria-pressed={like.isLiked} aria-busy={like.pending} disabled={like.disabled} onClick={like.toggle}>
                        <Heart size={26} fill={like.isLiked ? 'currentColor' : 'none'} />
                    </button>
                </div>
            )}
            <CarSeekBar player={player} showTimes suspendProgress={hidden} />
        </section>
    );
};

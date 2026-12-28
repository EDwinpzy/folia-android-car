import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { useMotionValueEvent } from 'framer-motion';
import { Music2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getSongArtistLabel } from '../services/onlineMusic/songMetadata';
import { useCarPlayerSettingsStore } from '../stores/useCarPlayerSettingsStore';
import { TvControlDock } from '../tv/components/TvControlDock';
import { useTvSongLike } from '../tv/hooks/useTvSongLike';
import { findTvActiveLineIndex } from '../tv/model/tvLyricTimeline';
import { resolveTvTouchGesture } from '../tv/model/tvTouchGesture';
import type { TvPlayerModel } from '../tv/model/tvTypes';
import { resolveTvSongCoverUrl, TV_COVER_SIZE } from '../tv/services/tvPlaybackSource';
import type { SongResult } from '../types';
import { useCarBackgroundImage } from './useCarBackgroundImage';

// The eight themes share one lyric timeline and one fixed bottom control dock.
export const CarPlayer = ({
    player, inert, onOpenQueue, onOpenEffects, onSeekingChange, onSongLikeChanged,
}: {
    player: TvPlayerModel;
    inert: boolean;
    onOpenQueue: () => void;
    onOpenEffects: () => void;
    onSeekingChange: (seeking: boolean) => void;
    onSongLikeChanged: (song: SongResult, liked: boolean) => void;
}) => {
    const { t } = useTranslation();
    const theme = useCarPlayerSettingsStore(state => state.carPlayerTheme);
    const look = useCarPlayerSettingsStore(state => state.carPlayerLook);
    const revision = useCarPlayerSettingsStore(state => state.backgroundRevision);
    const photo = useCarBackgroundImage(look.background === 'custom', revision);
    const song = player.currentSong;
    const like = useTvSongLike(song, onSongLikeChanged);
    const cover = resolveTvSongCoverUrl(song, TV_COVER_SIZE.backdrop);
    const lines = player.status === 'error' ? undefined : player.lyrics?.lines;
    const [cursor, setCursor] = useState(() => ({
        lines, index: lines ? findTvActiveLineIndex(lines, player.currentTime.get()) : -1,
    }));
    const cursorRef = useRef(cursor);
    const updateCursor = (time: number) => {
        const index = lines ? findTvActiveLineIndex(lines, time) : -1;
        if (cursorRef.current.lines === lines && cursorRef.current.index === index) return;
        cursorRef.current = { lines, index };
        setCursor(cursorRef.current);
    };
    useMotionValueEvent(player.currentTime, 'change', updateCursor);
    useEffect(() => {
        const index = lines ? findTvActiveLineIndex(lines, player.currentTime.get()) : -1;
        if (cursorRef.current.lines === lines && cursorRef.current.index === index) return;
        cursorRef.current = { lines, index };
        setCursor(cursorRef.current);
    }, [lines, player.currentTime]);
    const index = cursor.lines === lines ? cursor.index : -1;
    const current = lines?.[index];
    const coverTheme = theme === 'obsidian' || theme === 'deepSea' || theme === 'glacier';
    const songName = song?.name || t('tv.player.noSong');
    const artist = song ? getSongArtistLabel(song) || t('localMusic.unknownArtist') : t('tv.home.chooseSong');
    const status = player.status === 'error' ? t('tv.player.playbackFailed')
        : player.status === 'loading' ? t('tv.player.loading')
            : song && player.isLyricsLoading ? t('tv.player.lyricsLoading') : '';
    const gestureStart = useRef<{ id: number; x: number; y: number } | null>(null);
    const startGesture = (event: PointerEvent<HTMLElement>) => {
        if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
        gestureStart.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    };
    const finishGesture = (event: PointerEvent<HTMLElement>) => {
        const start = gestureStart.current;
        gestureStart.current = null;
        if (!start || start.id !== event.pointerId) return;
        const gesture = resolveTvTouchGesture(event.clientX - start.x, event.clientY - start.y);
        if (gesture === 'next') player.next();
        if (gesture === 'previous') player.skipPrevious();
    };
    const showArtwork = (coverTheme || !lines?.length) && Boolean(song) && player.status !== 'error';
    const singleLine = theme === 'focus' || theme === 'copper';

    return (
        <div id="tv-layer-player" data-tv-layer="player" data-car-theme={theme}
            data-car-dock={look.dock} data-car-background={look.background}
            data-car-modal-blocked={inert || undefined}
            className="tv-page tv-player-page car-themed-player" inert={inert || undefined}>
            {photo && <img className="car-custom-background" src={photo} alt="" aria-hidden="true" />}
            {photo && <div className="car-custom-background-scrim" aria-hidden="true" />}
            <header className="car-theme-header">
                <strong>{songName}</strong>
                <small>{artist}</small>
                {(status || like.notice) && <p role="status">{status || like.notice?.text}</p>}
            </header>
            <section className="car-theme-stage" data-split={(showArtwork && Boolean(lines?.length)) || undefined}
                onPointerDown={startGesture} onPointerUp={finishGesture}
                onPointerCancel={() => { gestureStart.current = null; }}>
                {showArtwork && (
                    <div className={lines?.length ? 'car-theme-art' : 'car-theme-art car-player-artwork'}>
                        {cover ? <img src={cover} decoding="async" alt="" /> : <Music2 aria-hidden="true" />}
                        {!lines?.length && <strong>{songName}</strong>}
                    </div>
                )}
                {lines?.length ? (
                    <div className="car-theme-lyrics">
                        {!singleLine && <p className="car-theme-neighbor">{lines[index - 1]?.fullText}</p>}
                        <p className="car-theme-current">{current?.fullText}</p>
                        {current?.translation && <p className="car-theme-translation">{current.translation}</p>}
                        {!singleLine && <p className="car-theme-neighbor">{lines[index + 1]?.fullText}</p>}
                    </div>
                ) : null}
                {(theme === 'blueWave' || theme === 'tealSpectrum') && <div className="car-theme-wave" aria-hidden="true" />}
            </section>
            <TvControlDock player={player} like={like} constrained car
                onOpenQueue={onOpenQueue} onOpenEffects={onOpenEffects} onPrevious={player.skipPrevious}
                onSeekingChange={onSeekingChange} />
        </div>
    );
};

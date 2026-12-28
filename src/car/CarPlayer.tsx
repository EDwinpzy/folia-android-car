import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { useMotionValueEvent } from 'framer-motion';
import { ChevronLeft, Music2 } from 'lucide-react';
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

const LYRIC_WINDOW_BEFORE = 4;
const LYRIC_WINDOW_AFTER = 5;

const clampProgress = (value: number): number => Math.min(1, Math.max(0, value));

// The presets share one lyric timeline and one fixed bottom control dock.
export const CarPlayer = ({
    player, inert, onBack, onOpenQueue, onOpenEffects, onSeekingChange, onSongLikeChanged,
}: {
    player: TvPlayerModel;
    inert: boolean;
    onBack: () => void;
    onOpenQueue: () => void;
    onOpenEffects: () => void;
    onSeekingChange: (seeking: boolean) => void;
    onSongLikeChanged: (song: SongResult, liked: boolean) => void;
}) => {
    const { t } = useTranslation();
    const look = useCarPlayerSettingsStore(state => state.carPlayerLook);
    const song = player.currentSong;
    const like = useTvSongLike(song, onSongLikeChanged);
    const cover = resolveTvSongCoverUrl(song, TV_COVER_SIZE.backdrop);
    const lines = player.status === 'error' ? undefined : player.lyrics?.lines;
    const [cursor, setCursor] = useState(() => ({
        lines, index: lines ? findTvActiveLineIndex(lines, player.currentTime.get()) : -1,
    }));
    const cursorRef = useRef(cursor);
    const viewportRef = useRef<HTMLDivElement>(null);
    const trackRef = useRef<HTMLDivElement>(null);
    const activeRowRef = useRef<HTMLDivElement>(null);
    const activeTextRef = useRef<HTMLSpanElement>(null);

    const syncLyricProgress = useCallback((time: number, lineIndex: number) => {
        const activeText = activeTextRef.current;
        if (!activeText || !lines || lineIndex < 0 || lineIndex >= lines.length) return;
        const line = lines[lineIndex];
        const start = line.startTime;
        const nextStart = lines[lineIndex + 1]?.startTime;
        const rawEnd = line.endTime > start ? line.endTime : (nextStart && nextStart > start ? nextStart : start + 4);
        const ratio = clampProgress((time - start) / Math.max(0.25, rawEnd - start));
        activeText.style.setProperty('--car-lyric-progress', `${(ratio * 100).toFixed(1)}%`);
    }, [lines]);

    const updateCursor = (time: number) => {
        const nextIndex = lines ? findTvActiveLineIndex(lines, time) : -1;
        if (cursorRef.current.lines !== lines || cursorRef.current.index !== nextIndex) {
            cursorRef.current = { lines, index: nextIndex };
            setCursor(cursorRef.current);
        }
        syncLyricProgress(time, nextIndex);
    };
    useMotionValueEvent(player.currentTime, 'change', updateCursor);
    useEffect(() => {
        const time = player.currentTime.get();
        const nextIndex = lines ? findTvActiveLineIndex(lines, time) : -1;
        if (cursorRef.current.lines !== lines || cursorRef.current.index !== nextIndex) {
            cursorRef.current = { lines, index: nextIndex };
            setCursor(cursorRef.current);
        }
        syncLyricProgress(time, nextIndex);
    }, [lines, player.currentTime, syncLyricProgress]);
    const index = cursor.lines === lines ? cursor.index : -1;
    const safeIndex = index >= 0 ? index : 0;
    const windowStart = lines?.length ? Math.max(0, safeIndex - LYRIC_WINDOW_BEFORE) : 0;
    const windowEnd = lines?.length ? Math.min(lines.length - 1, safeIndex + LYRIC_WINDOW_AFTER) : -1;

    useLayoutEffect(() => {
        const viewport = viewportRef.current;
        const track = trackRef.current;
        if (!viewport || !track) return;
        const recenter = () => {
            const activeRow = activeRowRef.current;
            if (!activeRow) {
                track.style.transform = 'translate3d(0, 0, 0)';
                return;
            }
            const targetY = (viewport.clientHeight - activeRow.offsetHeight) * 0.46 - activeRow.offsetTop;
            track.style.transform = `translate3d(0, ${Math.round(targetY)}px, 0)`;
            syncLyricProgress(player.currentTime.get(), index);
        };
        recenter();
        if (typeof ResizeObserver === 'undefined') return;
        const observer = new ResizeObserver(recenter);
        observer.observe(viewport);
        return () => observer.disconnect();
    }, [index, lines, look.dock, player.currentTime, syncLyricProgress]);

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

    return (
        <div id="tv-layer-player" data-tv-layer="player" data-car-dock={look.dock}
            data-car-modal-blocked={inert || undefined}
            className="tv-page tv-player-page car-themed-player" inert={inert || undefined}>
            <button type="button" className="car-player-back" data-tv-focusable="true"
                data-tv-focus-key="car-player-back" disabled={inert}
                onClick={onBack} aria-label={t('ui.backToHome')}>
                <ChevronLeft size={22} />
            </button>
            <section className="car-theme-stage"
                onPointerDown={startGesture} onPointerUp={finishGesture}
                onPointerCancel={() => { gestureStart.current = null; }}>
                <div className="car-theme-art">
                    <div className="car-theme-cover">
                        {cover ? <img src={cover} decoding="async" alt="" /> : <Music2 aria-hidden="true" />}
                    </div>
                </div>
                <div className="car-theme-copy">
                    <h1>{songName}</h1>
                    <p className="car-theme-artist">{artist}</p>
                    {(status || like.notice) && <p className="car-theme-status" role="status">{status || like.notice?.text}</p>}
                    {lines?.length ? (
                        <div ref={viewportRef} className="car-theme-lyrics" aria-live="off">
                            <div ref={trackRef} className="car-lyric-track">
                                {lines.slice(windowStart, windowEnd + 1).map((line, sliceIdx) => {
                                    const lineIndex = windowStart + sliceIdx;
                                    const offset = index >= 0 ? lineIndex - index : lineIndex;
                                    const isActive = index >= 0 && offset === 0;
                                    const stateClass = isActive ? 'is-active'
                                        : Math.abs(offset) === 1 ? 'is-near'
                                            : offset < 0 ? 'is-past' : 'is-future';
                                    return (
                                        <div
                                            key={lineIndex}
                                            ref={isActive ? activeRowRef : undefined}
                                            className={`car-lyric-line ${stateClass}`}
                                        >
                                            <span
                                                ref={isActive ? activeTextRef : undefined}
                                                className={isActive ? 'car-theme-current' : undefined}
                                            >
                                                {line.fullText}
                                            </span>
                                            {isActive && line.translation && <small>{line.translation}</small>}
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    ) : null}
                </div>
            </section>
            <TvControlDock player={player} like={like} constrained car blocked={inert}
                onOpenQueue={onOpenQueue} onOpenEffects={onOpenEffects} onPrevious={player.skipPrevious}
                onSeekingChange={onSeekingChange} />
        </div>
    );
};

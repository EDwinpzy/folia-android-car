import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode, type RefObject } from 'react';
import { motion, useMotionValueEvent, useReducedMotion } from 'framer-motion';
import { ChevronLeft, Play } from 'lucide-react';
import { carPlaybackNotice } from './carPlaybackNotice';
import { useTranslation } from 'react-i18next';
import { getSongArtistLabel } from '../services/onlineMusic/songMetadata';
import { getOnlineProviderIdForSong, getPlaybackSongKey } from '../utils/appPlaybackGuards';
import { useCarPlayerSettingsStore } from '../stores/useCarPlayerSettingsStore';
import { TvControlDock } from '../tv/components/TvControlDock';
import { useTvSongLike, type TvSongLikeModel } from '../tv/hooks/useTvSongLike';
import { formatTvTime } from '../tv/model/tvLyricFill';
import { findTvActiveLineIndex } from '../tv/model/tvLyricTimeline';
import { resolveTvTouchGesture } from '../tv/model/tvTouchGesture';
import type { TvPlayerModel } from '../tv/model/tvTypes';
import { resolveTvSongCoverUrl, TV_COVER_SIZE } from '../tv/services/tvPlaybackSource';
import { getTvPlaybackErrorNotice } from '../tv/model/tvPlaybackNotice';
import type { SongResult } from '../types';
import type { CarPlayerLook } from '../types/carPlayerLook';
import type { OnlineProviderId } from '../types/onlineMusic';
import { useCarPlayerEntrance } from './carMotion';
import { CarCrossfadeImage, useCarDockSoftTransitions } from './CarCrossfadeCover';
import { CarPlayerCover } from './CarPlayerCover';
import { resolveCarPerformanceTier } from './carPerformance';
import { CarSpectrumCanvas } from './CarSpectrumCanvas';

const LYRIC_ANCHOR_RATIO = 0.45;
const SCRUB_SETTLE_MS = 280;
const DRAG_THRESHOLD_PX = 10;
const EDGE_QUEUE_SWIPE_MIN_PX = 48;
const EDGE_QUEUE_ZONE_MIN_PX = 72;
const EDGE_QUEUE_ZONE_RATIO = 0.12;

const clampProgress = (value: number): number => Math.min(1, Math.max(0, value));

const hasCarDockMetaLayout = (dock: CarPlayerLook['dock']): boolean => (
    dock === 'vinyl' || dock === 'violetLyrics' || dock === 'filmWidescreen'
);

// Both layouts share the same controls, focus keys and player model.
export const CarPlayer = ({
    player, like: sharedLike, inert, queueOpen = false, onBack, onOpenQueue, onSeekingChange, onSongLikeChanged, onOpenAccount,
}: {
    player: TvPlayerModel;
    like?: TvSongLikeModel;
    inert: boolean;
    queueOpen?: boolean;
    onBack: () => void;
    onOpenQueue: () => void;
    onSeekingChange: (seeking: boolean) => void;
    onSongLikeChanged: (song: SongResult, liked: boolean) => void;
    onOpenAccount?: (providerId?: OnlineProviderId) => void;
}) => {
    const { t } = useTranslation();
    const look = useCarPlayerSettingsStore(state => state.carPlayerLook);
    const song = player.currentSong;
    const localLike = useTvSongLike(sharedLike ? null : song, onSongLikeChanged);
    const like = sharedLike ?? localLike;
    const pageRef = useRef<HTMLDivElement>(null);
    const artRef = useRef<HTMLDivElement>(null);
    const copyRef = useRef<HTMLDivElement>(null);
    const edgeSwipeRef = useRef<{ id: number; x: number; y: number } | null>(null);
    const dockMetaLayout = hasCarDockMetaLayout(look.dock);
    const spectrumStyle = look.spectrum && look.spectrum !== 'off' ? look.spectrum : undefined;
    const bottomSpectrum = look.dock === 'liquidMesh' ? spectrumStyle : undefined;
    useCarPlayerEntrance(pageRef, artRef, copyRef);
    useCarDockSoftTransitions(pageRef, look.dock, song ? getPlaybackSongKey(song) : '');
    const status = carPlaybackNotice(player, t) || (player.status === 'loading' ? t('tv.player.loading')
        : song && player.isLyricsLoading ? t('tv.player.lyricsLoading') : '') || like.notice?.text;
    const errorNotice = getTvPlaybackErrorNotice(player, t);
    const errorActionLabel = errorNotice?.action === 'login'
        ? t('failure.openLogin')
        : errorNotice?.action === 'retry' ? t('tv.collection.retry') : '';
    const errorAction = errorActionLabel && !inert && (
        <button
            type="button"
            className="car-playback-error-action"
            data-tv-focusable="true"
            data-tv-focus-key="car-playback-error-action"
            onClick={() => {
                if (errorNotice?.action === 'login') {
                    onOpenAccount?.(song ? getOnlineProviderIdForSong(song) ?? undefined : undefined);
                } else {
                    player.resumeCurrent();
                }
            }}
        >
            {errorActionLabel}
        </button>
    );

    const handlePagePointerDown = (event: PointerEvent<HTMLDivElement>) => {
        if (inert || queueOpen || !event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
        const page = pageRef.current;
        if (!page) return;
        const rect = page.getBoundingClientRect();
        const edgeWidth = Math.max(EDGE_QUEUE_ZONE_MIN_PX, rect.width * EDGE_QUEUE_ZONE_RATIO);
        if (rect.right - event.clientX <= edgeWidth) {
            edgeSwipeRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
        } else {
            edgeSwipeRef.current = null;
        }
    };

    const handlePagePointerUp = (event: PointerEvent<HTMLDivElement>) => {
        const start = edgeSwipeRef.current;
        edgeSwipeRef.current = null;
        if (!start || start.id !== event.pointerId || inert || queueOpen) return;
        const deltaX = event.clientX - start.x;
        const deltaY = event.clientY - start.y;
        if (deltaX <= -EDGE_QUEUE_SWIPE_MIN_PX && Math.abs(deltaX) > Math.abs(deltaY) * 1.25) {
            onOpenQueue();
        }
    };

    return (
        <div ref={pageRef} id="tv-layer-player" data-tv-layer="controls" data-tv-car-controls
            data-car-dock={look.dock}
            data-liquid-palette={look.liquidMeshPalette}
            data-car-dock-meta={dockMetaLayout || undefined}
            data-car-spectrum={spectrumStyle || undefined}
            data-car-playing={player.status === 'playing' || undefined}
            data-car-modal-blocked={inert || undefined}
            className="tv-page tv-player-page car-themed-player" inert={inert || undefined}
            onPointerDownCapture={handlePagePointerDown}
            onPointerUpCapture={handlePagePointerUp}
            onPointerCancelCapture={() => { edgeSwipeRef.current = null; }}>
            <div className="car-player-topbar" data-tv-fixed-focus
                data-tv-focus-group="car-player-header" data-tv-focus-axis="horizontal">
                <button type="button" className="car-player-back" data-tv-focusable="true"
                    data-tv-focus-key="car-player-back" disabled={inert}
                    onClick={onBack} aria-label={t('ui.backToHome')}>
                    <ChevronLeft size={38} strokeWidth={2.9} />
                </button>
            </div>
            <CarThemedStage player={player} look={look} dockMetaLayout={dockMetaLayout}
                pageRef={pageRef} queueOpen={queueOpen}
                artRef={artRef} copyRef={copyRef} status={status} errorAction={errorAction} />
            <button
                type="button"
                className={`car-queue-edge-handle${queueOpen ? ' is-open' : ''}`}
                data-tv-focusable="true"
                data-tv-focus-key="controls-queue"
                data-tv-fixed-focus
                disabled={inert}
                onClick={onOpenQueue}
                aria-label={t('tv.player.queue')}
                aria-expanded={queueOpen}
            >
                <ChevronLeft size={22} strokeWidth={2.6} />
            </button>
            <TvControlDock player={player} like={like} constrained car blocked={inert}
                photonWave={look.spectrum === undefined && look.dock === 'violetLyrics'}
                spectrumStyle={bottomSpectrum ? undefined : spectrumStyle}
                showCoverMeta={look.dock !== 'liquidMesh'}
                hideUtilities
                onOpenQueue={onOpenQueue}
                onPrevious={player.skipPrevious} onSeekingChange={onSeekingChange} />
            {bottomSpectrum && (
                <CarSpectrumCanvas audioRef={player.audioRef} status={player.status} style={bottomSpectrum} />
            )}
        </div>
    );
};

const CarThemedStage = ({ player, look, dockMetaLayout, pageRef, queueOpen, artRef, copyRef, status, errorAction }: {
    player: TvPlayerModel;
    look: CarPlayerLook;
    dockMetaLayout: boolean;
    pageRef: RefObject<HTMLDivElement | null>;
    queueOpen: boolean;
    artRef: RefObject<HTMLDivElement | null>;
    copyRef: RefObject<HTMLDivElement | null>;
    status?: string;
    errorAction?: ReactNode;
}) => {
    const { t } = useTranslation();
    const song = player.currentSong;
    const cover = resolveTvSongCoverUrl(song,
        resolveCarPerformanceTier() === 'eco' ? TV_COVER_SIZE.card : TV_COVER_SIZE.backdrop);
    const coverPreview = resolveTvSongCoverUrl(song, TV_COVER_SIZE.card);
    const lines = player.status === 'error' ? undefined : player.lyrics?.lines;
    const isVinyl = look.dock === 'vinyl';
    const isLiquidMesh = look.dock === 'liquidMesh';
    const isFilmWidescreen = look.dock === 'filmWidescreen';
    const hasCoverBackdrop = isLiquidMesh || isFilmWidescreen;
    const backdropUrl = cover || coverPreview;
    const reducedMotion = useReducedMotion();
    const [cursor, setCursor] = useState(() => ({
        lines, index: lines ? findTvActiveLineIndex(lines, player.currentTime.get()) : -1,
    }));
    const [scrubIndex, setScrubIndex] = useState<number | null>(null);
    const cursorRef = useRef(cursor);
    const scrubIndexRef = useRef<number | null>(null);
    const viewportRef = useRef<HTMLDivElement>(null);
    const rowRefs = useRef<(HTMLButtonElement | null)[]>([]);
    const activeTextRef = useRef<HTMLSpanElement>(null);
    const userScrubbingRef = useRef(false);
    const pointerDownRef = useRef(false);
    const lyricDragRef = useRef<{ id: number; startY: number; startScrollTop: number; pointerType: string; moved: boolean } | null>(null);
    const settleTimerRef = useRef<number | null>(null);
    const lastLinesRef = useRef(lines);
    const lastDockRef = useRef<string | null>(null);
    const rowCentersRef = useRef<number[]>([]);
    const lastProgressCssRef = useRef<{ element: HTMLSpanElement; value: string } | null>(null);

    const clearSettleTimer = useCallback(() => {
        if (settleTimerRef.current !== null) {
            window.clearTimeout(settleTimerRef.current);
            settleTimerRef.current = null;
        }
    }, []);

    const syncLyricProgress = useCallback((time: number, lineIndex: number) => {
        const activeText = activeTextRef.current;
        if (!activeText || !lines || lineIndex < 0 || lineIndex >= lines.length) return;
        const line = lines[lineIndex];
        const start = line.startTime;
        const nextStart = lines[lineIndex + 1]?.startTime;
        const rawEnd = line.endTime > start ? line.endTime : (nextStart && nextStart > start ? nextStart : start + 4);
        const ratio = clampProgress((time - start) / Math.max(0.25, rawEnd - start));
        const nextValue = `${(ratio * 100).toFixed(1)}%`;
        if (lastProgressCssRef.current?.element !== activeText || lastProgressCssRef.current.value !== nextValue) {
            lastProgressCssRef.current = { element: activeText, value: nextValue };
            activeText.style.setProperty('--car-lyric-progress', nextValue);
        }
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
        if (lastLinesRef.current !== lines) {
            lastLinesRef.current = lines;
            lastProgressCssRef.current = null;
            userScrubbingRef.current = false;
            scrubIndexRef.current = null;
            setScrubIndex(null);
            clearSettleTimer();
        }
        syncLyricProgress(time, nextIndex);
    }, [clearSettleTimer, lines, player.currentTime, syncLyricProgress]);

    useEffect(() => () => clearSettleTimer(), [clearSettleTimer]);

    const refreshRowCenters = useCallback(() => {
        const count = lines?.length ?? 0;
        if (count === 0) {
            rowCentersRef.current = [];
            return;
        }
        const centers = new Array<number>(count);
        for (let lineIndex = 0; lineIndex < count; lineIndex += 1) {
            const row = rowRefs.current[lineIndex];
            centers[lineIndex] = row ? row.offsetTop + row.offsetHeight * 0.5 : Number.NaN;
        }
        rowCentersRef.current = centers;
    }, [lines]);

    useLayoutEffect(() => {
        refreshRowCenters();
        const viewport = viewportRef.current;
        if (!viewport || typeof ResizeObserver === 'undefined') return undefined;
        const observer = new ResizeObserver(refreshRowCenters);
        observer.observe(viewport);
        const track = viewport.firstElementChild;
        if (track) observer.observe(track);
        return () => observer.disconnect();
    }, [refreshRowCenters]);

    const index = cursor.lines === lines ? cursor.index : -1;
    const lyricAnchorRatio = isLiquidMesh ? 0.5 : LYRIC_ANCHOR_RATIO;

    const scrollToLine = useCallback((lineIndex: number, behavior: ScrollBehavior) => {
        const viewport = viewportRef.current;
        if (!viewport) return;
        const row = rowRefs.current[lineIndex];
        if (!row) {
            viewport.scrollTo({ top: 0, behavior: 'auto' });
            return;
        }
        const targetTop = Math.max(
            0,
            row.offsetTop - (viewport.clientHeight - row.offsetHeight) * lyricAnchorRatio,
        );
        viewport.scrollTo({ top: Math.round(targetTop), behavior });
    }, [lyricAnchorRatio]);

    const findCenteredLineIndex = useCallback((): number => {
        const viewport = viewportRef.current;
        if (!viewport || !lines?.length) return -1;
        const anchorY = viewport.scrollTop + viewport.clientHeight * lyricAnchorRatio;
        let centers = rowCentersRef.current;
        if (centers.length !== lines.length || Number.isNaN(centers[0])) {
            refreshRowCenters();
            centers = rowCentersRef.current;
        }
        let low = 0;
        let high = lines.length - 1;
        while (low < high) {
            const mid = (low + high) >>> 1;
            const center = centers[mid];
            if (Number.isNaN(center) || center < anchorY) {
                low = mid + 1;
            } else {
                high = mid;
            }
        }
        if (low > 0) {
            const prevCenter = centers[low - 1];
            const currCenter = centers[low];
            if (!Number.isNaN(prevCenter) && (Number.isNaN(currCenter) || Math.abs(prevCenter - anchorY) <= Math.abs(currCenter - anchorY))) {
                return low - 1;
            }
        }
        return low;
    }, [lines, lyricAnchorRatio, refreshRowCenters]);

    const commitScrubLine = useCallback((targetIndex: number) => {
        clearSettleTimer();
        userScrubbingRef.current = false;
        scrubIndexRef.current = null;
        setScrubIndex(null);
        if (!lines || targetIndex < 0 || targetIndex >= lines.length) return;
        const targetTime = Math.max(0, lines[targetIndex].startTime);
        player.seekTo(targetTime);
        scrollToLine(targetIndex, 'smooth');
    }, [clearSettleTimer, lines, player, scrollToLine]);

    const scheduleScrubSettle = useCallback(() => {
        clearSettleTimer();
        settleTimerRef.current = window.setTimeout(() => {
            settleTimerRef.current = null;
            if (pointerDownRef.current || !userScrubbingRef.current) return;
            const targetIndex = scrubIndexRef.current;
            if (targetIndex !== null) {
                commitScrubLine(targetIndex);
            } else {
                userScrubbingRef.current = false;
            }
        }, SCRUB_SETTLE_MS);
    }, [clearSettleTimer, commitScrubLine]);

    const handleLyricScroll = useCallback(() => {
        if (!userScrubbingRef.current) return;
        const centered = findCenteredLineIndex();
        if (centered >= 0 && centered !== scrubIndexRef.current) {
            scrubIndexRef.current = centered;
            setScrubIndex(centered);
        }
        if (!pointerDownRef.current) {
            scheduleScrubSettle();
        }
    }, [findCenteredLineIndex, scheduleScrubSettle]);

    const handleLyricPointerDown = useCallback((event: PointerEvent<HTMLDivElement>) => {
        if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
        const viewport = viewportRef.current;
        if (!viewport || !lines?.length) return;
        clearSettleTimer();
        pointerDownRef.current = true;
        lyricDragRef.current = {
            id: event.pointerId,
            startY: event.clientY,
            startScrollTop: viewport.scrollTop,
            pointerType: event.pointerType,
            moved: false,
        };
    }, [clearSettleTimer, lines?.length]);

    const handleLyricPointerMove = useCallback((event: PointerEvent<HTMLDivElement>) => {
        const drag = lyricDragRef.current;
        const viewport = viewportRef.current;
        if (!drag || !viewport || drag.id !== event.pointerId) return;
        const deltaY = event.clientY - drag.startY;
        if (!drag.moved && Math.abs(deltaY) >= DRAG_THRESHOLD_PX) {
            drag.moved = true;
            userScrubbingRef.current = true;
            const centered = findCenteredLineIndex();
            if (centered >= 0) {
                scrubIndexRef.current = centered;
                setScrubIndex(centered);
            }
        }
        if (drag.moved && drag.pointerType === 'mouse') {
            viewport.scrollTop = drag.startScrollTop - deltaY;
        }
    }, [findCenteredLineIndex]);

    const finishLyricPointer = useCallback((event: PointerEvent<HTMLDivElement>) => {
        const drag = lyricDragRef.current;
        if (!drag || drag.id !== event.pointerId) return;
        pointerDownRef.current = false;
        lyricDragRef.current = null;
        if (drag.moved && userScrubbingRef.current) {
            const centered = findCenteredLineIndex();
            if (centered >= 0) {
                scrubIndexRef.current = centered;
                setScrubIndex(centered);
            }
            scheduleScrubSettle();
        }
    }, [findCenteredLineIndex, scheduleScrubSettle]);

    const handleLyricTouchStart = useCallback(() => {
        if (!lines?.length) return;
        clearSettleTimer();
        pointerDownRef.current = true;
        userScrubbingRef.current = true;
    }, [clearSettleTimer, lines?.length]);

    const handleLyricTouchEnd = useCallback(() => {
        pointerDownRef.current = false;
        if (userScrubbingRef.current && scrubIndexRef.current !== null) {
            scheduleScrubSettle();
        }
    }, [scheduleScrubSettle]);

    const handleLyricWheel = useCallback(() => {
        if (!lines?.length) return;
        userScrubbingRef.current = true;
        const centered = findCenteredLineIndex();
        if (centered >= 0) {
            scrubIndexRef.current = centered;
            setScrubIndex(centered);
        }
        scheduleScrubSettle();
    }, [findCenteredLineIndex, lines?.length, scheduleScrubSettle]);

    useLayoutEffect(() => {
        const viewport = viewportRef.current;
        if (!viewport || userScrubbingRef.current) return;
        const dockChanged = lastDockRef.current !== look.dock;
        lastDockRef.current = look.dock;
        const behavior: ScrollBehavior = dockChanged ? 'auto' : 'smooth';
        const recenter = () => {
            if (userScrubbingRef.current) return;
            scrollToLine(index >= 0 ? index : 0, behavior);
            syncLyricProgress(player.currentTime.get(), index);
        };
        recenter();
        if (typeof ResizeObserver === 'undefined') return;
        const observer = new ResizeObserver(recenter);
        observer.observe(viewport);
        return () => observer.disconnect();
    }, [index, lines, look.dock, player.currentTime, scrollToLine, syncLyricProgress]);

    const songName = song?.name || t('tv.player.noSong');
    const artist = song ? getSongArtistLabel(song) || t('localMusic.unknownArtist') : t('tv.home.chooseSong');
    const gestureStart = useRef<{ id: number; x: number; y: number } | null>(null);
    const startGesture = (event: PointerEvent<HTMLElement>) => {
        if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
        const page = pageRef.current;
        if (page && !queueOpen) {
            const rect = page.getBoundingClientRect();
            const edgeWidth = Math.max(EDGE_QUEUE_ZONE_MIN_PX, rect.width * EDGE_QUEUE_ZONE_RATIO);
            if (rect.right - event.clientX <= edgeWidth) {
                gestureStart.current = null;
                return;
            }
        }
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
    const scrubLine = scrubIndex !== null && lines ? lines[scrubIndex] : undefined;
    const metaBlock = (
        <div className="car-player-meta">
            <h1 className="car-player-title">{songName}</h1>
            <span className="car-theme-artist">{artist}</span>
        </div>
    );

    return (
        <>
            {hasCoverBackdrop && (
                <div className="car-player-backdrop" aria-hidden="true">
                    <motion.div
                        className="car-backdrop-presence"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={{ duration: reducedMotion ? 0 : 0.46, ease: [0.22, 1, 0.36, 1] }}
                    >
                        {isFilmWidescreen ? (
                            <CarCrossfadeImage
                                src={backdropUrl}
                                fallbackSrc={cover && coverPreview !== cover ? coverPreview : null}
                                className="car-crossfade-backdrop-stack"
                                imgClassName="car-backdrop-img"
                                fadeMs={560}
                            />
                        ) : (
                            backdropUrl && <img className="car-backdrop-img" src={backdropUrl} alt="" decoding="async" />
                        )}
                        <div className="car-backdrop-tint" />
                    </motion.div>
                </div>
            )}
            <section className="car-theme-stage"
                onPointerDown={startGesture} onPointerUp={finishGesture}
                onPointerCancel={() => { gestureStart.current = null; }}>
                <div ref={artRef} className="car-theme-art">
                    {isVinyl ? (
                        <div className="car-vinyl-stage">
                            <div className="car-vinyl-glow" aria-hidden="true" />
                            <div className="car-vinyl-platter">
                                <div className="car-vinyl-grooves" aria-hidden="true" />
                                <CarPlayerCover preview={coverPreview} detail={cover} />
                                <span className="car-vinyl-spindle" aria-hidden="true" />
                            </div>
                            <div className="car-vinyl-sheen" aria-hidden="true" />
                            <div className="car-vinyl-tonearm" aria-hidden="true">
                                <svg viewBox="0 0 120 220" fill="none">
                                    <circle cx="88" cy="30" r="22" className="car-tonearm-base" />
                                    <circle cx="88" cy="30" r="10" className="car-tonearm-pivot" />
                                    <path d="M88 30 L74 134 L46 178" className="car-tonearm-shaft" />
                                    <rect x="31" y="170" width="22" height="32" rx="6" transform="rotate(30 42 186)" className="car-tonearm-head" />
                                </svg>
                            </div>
                        </div>
                    ) : (
                        <CarPlayerCover preview={coverPreview} detail={cover} />
                    )}
                    {isLiquidMesh && metaBlock}
                </div>
                <div ref={copyRef} className="car-theme-copy">
                    {!isLiquidMesh && !dockMetaLayout && metaBlock}
                    {status && <p className="car-theme-status" role="status">{status}</p>}
                    {errorAction}
                    {lines?.length ? (
                        <div className={scrubLine ? 'car-lyrics-shell is-scrubbing' : 'car-lyrics-shell'}>
                            {scrubLine && (
                                <div className="car-lyric-scrub-guide" aria-hidden="true">
                                    <span className="car-lyric-scrub-line" />
                                    <button
                                        type="button"
                                        className="car-lyric-scrub-pill"
                                        tabIndex={-1}
                                        onClick={() => {
                                            if (scrubIndex !== null) commitScrubLine(scrubIndex);
                                        }}
                                    >
                                        <Play size={13} fill="currentColor" />
                                        <span>{formatTvTime(scrubLine.startTime)}</span>
                                    </button>
                                </div>
                            )}
                            <div
                                ref={viewportRef}
                                className="car-theme-lyrics"
                                aria-live="off"
                                onScroll={handleLyricScroll}
                                onWheel={handleLyricWheel}
                                onTouchStart={handleLyricTouchStart}
                                onTouchEnd={handleLyricTouchEnd}
                                onTouchCancel={handleLyricTouchEnd}
                                onPointerDown={handleLyricPointerDown}
                                onPointerMove={handleLyricPointerMove}
                                onPointerUp={finishLyricPointer}
                                onPointerCancel={finishLyricPointer}
                            >
                                <div className="car-lyric-track">
                                    {lines.map((line, lineIndex) => {
                                        const focusIndex = scrubIndex !== null ? scrubIndex : index;
                                        const offset = focusIndex >= 0 ? lineIndex - focusIndex : lineIndex;
                                        const isActive = index >= 0 && lineIndex === index;
                                        const isScrubTarget = scrubIndex !== null && lineIndex === scrubIndex;
                                        const stateClass = isActive ? 'is-active'
                                            : isScrubTarget ? 'is-scrub-target'
                                                : Math.abs(offset) <= 1 ? 'is-near'
                                                    : offset < 0 ? 'is-past' : 'is-future';
                                        return (
                                            <button
                                                key={lineIndex}
                                                type="button"
                                                tabIndex={-1}
                                                ref={node => { rowRefs.current[lineIndex] = node; }}
                                                className={`car-lyric-line ${stateClass}`}
                                                onClick={() => {
                                                    if (lyricDragRef.current?.moved) return;
                                                    commitScrubLine(lineIndex);
                                                }}
                                            >
                                                <span
                                                    ref={isActive ? activeTextRef : undefined}
                                                    className={isActive ? 'car-theme-current' : undefined}
                                                >
                                                    {line.fullText}
                                                </span>
                                                {(isActive || isScrubTarget) && line.translation && <small>{line.translation}</small>}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        </div>
                    ) : null}
                </div>
            </section>
        </>
    );
};

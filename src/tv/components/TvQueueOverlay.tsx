// src/tv/components/TvQueueOverlay.tsx

import { useLayoutEffect, useRef, type PointerEvent } from 'react';
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from 'framer-motion';
import { ListMusic, Music2, Play } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useCarQueueWindow } from '../../car/useCarQueueWindow';
import { getSongArtistLabel } from '../../services/onlineMusic/songMetadata';
import type { SongResult } from '../../types';
import { resolveTvSongCoverUrl, TV_COVER_SIZE } from '../services/tvPlaybackSource';
import { TvOverlayCloseButton } from './TvOverlayCloseButton';
import { dismissTvOverlayOnBackdrop } from './tvOverlayDismiss';

type QueueProps = {
    queue: SongResult[];
    currentIndex: number;
    onPlay: (index: number) => void;
    onClose?: () => void;
    showCloseButton?: boolean;
    car?: boolean;
    isPlaying?: boolean;
};

const QueueContents = ({
    queue,
    currentIndex,
    onPlay,
    onClose,
    showCloseButton = true,
    car,
    isPlaying,
}: QueueProps) => {
    const { t } = useTranslation();
    const listRef = useRef<HTMLDivElement>(null);
    const positionedRef = useRef(false);

    useLayoutEffect(() => {
        if (!car || positionedRef.current || currentIndex < 0) return;
        const list = listRef.current;
        const current = list?.querySelector<HTMLElement>('[aria-current="true"]');
        if (!list || !current) return;
        const viewport = list.getBoundingClientRect();
        const row = current.getBoundingClientRect();
        if (row.top < viewport.top || row.bottom > viewport.bottom) {
            list.scrollTop += row.top - viewport.top - (list.clientHeight - row.height) / 2;
        }
        positionedRef.current = true;
    }, [car, currentIndex, queue]);

    const { trackRef, indices, onFocus, onBlur } = useCarQueueWindow(
        listRef,
        car ? queue.length : 0,
        currentIndex,
    );
    const windowed = indices !== null;
    const renderRow = (song: SongResult, index: number) => {
        const current = index === currentIndex;
        const coverUrl = resolveTvSongCoverUrl(song, TV_COVER_SIZE.row);
        const cover = coverUrl
            ? <img src={coverUrl} alt="" loading="lazy" decoding="async" />
            : <span className="tv-track-cover-fallback">{car && <Music2 size={20} />}</span>;
        return (
            <button
                key={`${song.id}-${index}`}
                type="button"
                className={`tv-track-row${current ? ' is-current' : ''}`}
                data-tv-focusable="true"
                data-car-queue-index={car ? index : undefined}
                style={windowed ? { top: `calc(${index} * var(--queue-row-step))` } : undefined}
                data-tv-focus-key={current ? 'queue-current' : `queue-${song.id}-${index}`}
                aria-current={current || undefined}
                onClick={() => onPlay(index)}
            >
                <span className="tv-track-index">
                    {current && !car ? <ListMusic size={18} /> : index + 1}
                </span>
                {car ? (
                    <span className="car-queue-cover" aria-hidden="true">
                        {cover}
                        {current && (
                            <span className="tv-playing-bars" data-playing={isPlaying}>
                                <Play size={18} fill="currentColor" />
                            </span>
                        )}
                    </span>
                ) : cover}
                <span className="tv-track-copy">
                    <strong>{song.name}</strong>
                    <small>{getSongArtistLabel(song) || '—'}</small>
                </span>
            </button>
        );
    };
    const rows = indices ? indices.map(index => renderRow(queue[index], index)) : queue.map(renderRow);

    return (
        <>
            {!car && (
                <header className="tv-overlay-header">
                    <div>
                        <span className="tv-overlay-icon"><ListMusic size={22} /></span>
                        <span>
                            <h2 id="tv-queue-title">{t('tv.player.queue')}</h2>
                        </span>
                    </div>
                    {onClose && showCloseButton && <TvOverlayCloseButton onClose={onClose} />}
                </header>
            )}
            <div
                ref={listRef}
                className={windowed ? 'tv-overlay-list is-windowed' : 'tv-overlay-list'}
                onFocus={car ? onFocus : undefined}
                onBlur={car ? onBlur : undefined}
                data-tv-focus-group="queue-list"
                data-tv-focus-axis="vertical"
            >
                {queue.length === 0 && (
                    <div className="tv-overlay-empty">{t('tv.player.queueEmpty')}</div>
                )}
                {car ? (
                    <div
                        ref={trackRef}
                        className={windowed ? 'car-queue-track is-windowed' : 'car-queue-track'}
                        style={windowed ? { height: `calc(${queue.length} * var(--queue-row-step))` } : undefined}
                    >
                        {rows}
                    </div>
                ) : rows}
            </div>
        </>
    );
};

// Keep the closing panel visible only for the slide, without intercepting player input.
const CarQueueSidebar = (props: QueueProps) => {
    const { t } = useTranslation();
    const present = useIsPresent();
    const reducedMotion = useReducedMotion();
    const swipeStartRef = useRef<{ id: number; x: number; y: number } | null>(null);
    const handlePointerDown = (event: PointerEvent<HTMLElement>) => {
        if (!props.onClose || !event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
        swipeStartRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    };
    const handlePointerUp = (event: PointerEvent<HTMLElement>) => {
        const start = swipeStartRef.current;
        swipeStartRef.current = null;
        if (!start || start.id !== event.pointerId || !props.onClose) return;
        const deltaX = event.clientX - start.x;
        const deltaY = event.clientY - start.y;
        if (deltaX >= 56 && Math.abs(deltaX) > Math.abs(deltaY) * 1.25) {
            props.onClose();
        }
    };
    return (
        <motion.aside
            id="tv-layer-queue"
            data-tv-layer="queue"
            className="tv-queue-panel car-queue-sidebar"
            aria-label={t('tv.player.queue')}
            inert={!present || undefined}
            aria-hidden={!present || undefined}
            initial={{ x: '100%' }}
            animate={{ x: '0%' }}
            exit={{ x: '100%' }}
            transition={{ duration: reducedMotion ? 0 : 0.26, ease: [0.2, 0.8, 0.2, 1] }}
            onPointerDown={handlePointerDown}
            onPointerUp={handlePointerUp}
            onPointerCancel={() => { swipeStartRef.current = null; }}
        >
            <QueueContents {...props} />
        </motion.aside>
    );
};

export const TvQueueOverlay = ({ open = true, ...props }: QueueProps & { open?: boolean }) => {
    const reducedMotion = useReducedMotion();
    if (props.car) {
        return (
            <AnimatePresence>
                {open && props.onClose && (
                    <motion.div
                        key="queue-backdrop"
                        className="car-queue-backdrop"
                        aria-hidden="true"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: reducedMotion ? 0 : 0.2 }}
                        onClick={props.onClose}
                    />
                )}
                {open && <CarQueueSidebar key="queue" {...props} />}
            </AnimatePresence>
        );
    }
    if (!open) return null;

    return (
        <section
            id="tv-layer-queue"
            data-tv-layer="queue"
            className="tv-overlay tv-queue-overlay"
            onClick={dismissTvOverlayOnBackdrop(props.onClose)}
        >
            <div
                className="tv-overlay-panel tv-queue-panel"
                role="dialog"
                aria-modal="true"
                aria-labelledby="tv-queue-title"
            >
                <QueueContents {...props} />
            </div>
        </section>
    );
};

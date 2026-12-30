// src/tv/components/TvQueueOverlay.tsx

import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from 'framer-motion';
import { BookmarkPlus, GripVertical, ListMusic, Music2, Play, Search, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useCarQueueWindow } from '../../car/useCarQueueWindow';
import {
    filterCarQueueIndices,
    formatCarQueueDuration,
    type CarQueueEdit,
} from '../../car/carQueueEdit';
import { getSongArtistLabel } from '../../services/onlineMusic/songMetadata';
import type { SongResult } from '../../types';
import { resolveTvSongCoverUrl, TV_COVER_SIZE } from '../services/tvPlaybackSource';
import { TvOverlayCloseButton } from './TvOverlayCloseButton';
import { dismissTvOverlayOnBackdrop } from './tvOverlayDismiss';

type QueueProps = {
    queue: SongResult[];
    currentIndex: number;
    onPlay: (index: number) => void;
    onEdit?: (edit: CarQueueEdit) => void;
    onSaveAsPlaylist?: (name: string) => Promise<{ kind: 'online' | 'local'; count: number }>;
    canScheduleNext?: boolean;
    onClose?: () => void;
    showCloseButton?: boolean;
    car?: boolean;
    isPlaying?: boolean;
};

const QueueContents = ({
    queue,
    currentIndex,
    onPlay,
    onEdit,
    onSaveAsPlaylist,
    canScheduleNext,
    onClose,
    showCloseButton = true,
    car,
    isPlaying,
}: QueueProps) => {
    const { t } = useTranslation();
    const listRef = useRef<HTMLDivElement>(null);
    const positionedRef = useRef(false);
    const editButtonRef = useRef<HTMLButtonElement>(null);
    const editActionsRef = useRef<HTMLDivElement>(null);
    const [editing, setEditing] = useState(false);
    const [selection, setSelection] = useState<{ queue: SongResult[]; index: number }>();
    const [searchQuery, setSearchQuery] = useState('');
    const [dragState, setDragState] = useState<{ from: number; over: number } | null>(null);
    const [savingOpen, setSavingOpen] = useState(false);
    const [playlistName, setPlaylistName] = useState('');
    const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
    const editMode = Boolean(car) && editing;
    const selected = selection?.queue === queue && selection.index > currentIndex ? selection.index : undefined;
    const isFiltering = Boolean(car) && searchQuery.trim().length > 0;
    const totalDuration = useMemo(() => (car ? formatCarQueueDuration(queue) : ''), [car, queue]);
    const filteredIndices = useMemo(
        () => (isFiltering ? filterCarQueueIndices(queue, searchQuery, getSongArtistLabel) : null),
        [isFiltering, queue, searchQuery],
    );
    const applyEdit = (action: CarQueueEdit) => {
        editButtonRef.current?.focus();
        onEdit?.(action);
        setSelection(undefined);
    };

    const openSavePlaylist = () => {
        setSavingOpen(value => !value);
        setSaveStatus('idle');
        if (!playlistName.trim()) {
            const stamp = new Date().toISOString().slice(0, 10);
            setPlaylistName(t('tv.car.queueSaveDefaultName', { date: stamp }));
        }
    };

    const submitSavePlaylist = async () => {
        if (!onSaveAsPlaylist || saveStatus === 'saving') return;
        const trimmed = playlistName.trim();
        if (!trimmed) return;
        setSaveStatus('saving');
        try {
            await onSaveAsPlaylist(trimmed);
            setSaveStatus('saved');
            setSavingOpen(false);
        } catch {
            setSaveStatus('error');
        }
    };

    const resolveDropIndex = (clientY: number, fallback: number): number => {
        const list = listRef.current;
        if (!list) return fallback;
        const firstEditable = currentIndex + 1;
        const maxIndex = queue.length - 1;
        if (firstEditable > maxIndex) return fallback;
        const rows = list.querySelectorAll<HTMLElement>('[data-car-queue-index]');
        let closestIndex = fallback;
        let closestDistance = Number.POSITIVE_INFINITY;
        rows.forEach(node => {
            const raw = Number(node.dataset.carQueueIndex);
            if (!Number.isInteger(raw) || raw < firstEditable || raw > maxIndex) return;
            const rect = node.getBoundingClientRect();
            const center = rect.top + rect.height / 2;
            const distance = Math.abs(clientY - center);
            if (distance < closestDistance) {
                closestDistance = distance;
                closestIndex = raw;
            }
        });
        return closestIndex;
    };

    useLayoutEffect(() => {
        if (!editMode || selected === undefined || !listRef.current?.contains(document.activeElement)) return;
        editActionsRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    }, [editMode, selected]);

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
        car && !isFiltering ? queue.length : 0,
        currentIndex,
    );
    const windowed = !isFiltering && indices !== null;
    const canDragRows = editMode && !isFiltering && Boolean(onEdit);
    const renderRow = (song: SongResult, index: number) => {
        const current = index === currentIndex;
        const canDragThis = canDragRows && index > currentIndex;
        const isDragging = dragState?.from === index;
        const isDropTarget = dragState !== null && dragState.from !== index && dragState.over === index;
        const coverUrl = resolveTvSongCoverUrl(song, TV_COVER_SIZE.row);
        const cover = coverUrl
            ? <img src={coverUrl} alt="" loading="lazy" decoding="async" />
            : <span className="tv-track-cover-fallback">{car && <Music2 size={20} />}</span>;
        return (
            <button
                key={`${song.id}-${index}`}
                type="button"
                className={`tv-track-row${current ? ' is-current' : ''}${isDragging ? ' is-dragging' : ''}${isDropTarget ? ' is-drop-target' : ''}`}
                data-tv-focusable="true"
                data-car-queue-index={car ? index : undefined}
                style={windowed ? { top: `calc(${index} * var(--queue-row-step))` } : undefined}
                data-tv-focus-key={current ? 'queue-current' : `queue-${song.id}-${index}`}
                aria-current={current || undefined}
                aria-pressed={editMode ? selected === index : undefined}
                onClick={() => {
                    if (!editMode) onPlay(index);
                    else if (index > currentIndex) setSelection({ queue, index });
                }}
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
                {canDragThis && (
                    <span
                        className="car-queue-drag-handle"
                        role="presentation"
                        aria-label={t('tv.car.queueDragReorder')}
                        onClick={event => event.stopPropagation()}
                        onPointerDown={event => {
                            event.stopPropagation();
                            if (typeof event.currentTarget.setPointerCapture === 'function') {
                                event.currentTarget.setPointerCapture(event.pointerId);
                            }
                            setSelection({ queue, index });
                            setDragState({ from: index, over: index });
                        }}
                        onPointerMove={event => {
                            if (!dragState || dragState.from !== index) return;
                            event.stopPropagation();
                            const nextOver = resolveDropIndex(event.clientY, dragState.over);
                            if (nextOver !== dragState.over) {
                                setDragState({ from: index, over: nextOver });
                            }
                        }}
                        onPointerUp={event => {
                            if (!dragState || dragState.from !== index) return;
                            event.stopPropagation();
                            const target = resolveDropIndex(event.clientY, dragState.over);
                            setDragState(null);
                            if (target !== index) applyEdit({ type: 'move', from: index, to: target });
                        }}
                        onPointerCancel={() => setDragState(null)}
                    >
                        <GripVertical size={18} />
                    </span>
                )}
            </button>
        );
    };
    const visibleIndices = filteredIndices ?? indices;
    const rows = visibleIndices
        ? visibleIndices.map(index => renderRow(queue[index], index))
        : queue.map(renderRow);

    return (
        <>
            <header className="tv-overlay-header">
                <div>
                    {!car && <span className="tv-overlay-icon"><ListMusic size={22} /></span>}
                    <span>
                        <h2 id="tv-queue-title">{t('tv.player.queue')}</h2>
                        {car && (
                            <small>
                                {totalDuration
                                    ? `${t('tv.common.trackCount', { count: queue.length })} · ${totalDuration}`
                                    : t('tv.common.trackCount', { count: queue.length })}
                            </small>
                        )}
                    </span>
                </div>
                {car && onSaveAsPlaylist && queue.length > 0 && (
                    <button
                        type="button"
                        className="car-queue-edit-button car-queue-save-button"
                        data-tv-focusable="true"
                        data-tv-focus-key="queue-save-playlist"
                        aria-pressed={savingOpen}
                        onClick={openSavePlaylist}
                    >
                        <BookmarkPlus size={16} />
                        <span>{t('tv.car.queueSavePlaylist')}</span>
                    </button>
                )}
                {(onEdit || editMode) && (
                    <button ref={editButtonRef} type="button" className="car-queue-edit-button"
                        data-tv-focusable="true" data-tv-focus-key="queue-edit" aria-pressed={editMode}
                        onClick={() => { setEditing(value => !value); setSelection(undefined); setDragState(null); }}>
                        {t(editMode ? 'tv.car.queueEditingDone' : 'tv.car.queueEditing')}
                    </button>
                )}
                {onClose && showCloseButton && <TvOverlayCloseButton onClose={onClose} />}
            </header>
            {car && savingOpen && onSaveAsPlaylist && (
                <div className="car-queue-save-bar">
                    <input
                        type="text"
                        value={playlistName}
                        onChange={event => setPlaylistName(event.target.value)}
                        onKeyDown={event => {
                            if (event.key === 'Enter') void submitSavePlaylist();
                            if (event.key === 'Escape') setSavingOpen(false);
                        }}
                        placeholder={t('tv.car.queueSaveNamePlaceholder')}
                        aria-label={t('tv.car.queueSaveNamePlaceholder')}
                    />
                    <button
                        type="button"
                        className="car-queue-edit-button"
                        disabled={!playlistName.trim() || saveStatus === 'saving'}
                        onClick={() => { void submitSavePlaylist(); }}
                    >
                        {t(saveStatus === 'saving' ? 'tv.car.queueSaving' : 'tv.car.queueSaveConfirm')}
                    </button>
                </div>
            )}
            {car && (saveStatus === 'saved' || saveStatus === 'error') && (
                <div className={`car-queue-save-feedback${saveStatus === 'error' ? ' is-error' : ''}`}>
                    {t(saveStatus === 'saved' ? 'tv.car.queueSaved' : 'tv.car.queueSaveFailed')}
                </div>
            )}
            {car && queue.length > 0 && (
                <div className="car-queue-search">
                    <Search size={16} aria-hidden="true" />
                    <input
                        type="search"
                        value={searchQuery}
                        onChange={event => setSearchQuery(event.target.value)}
                        placeholder={t('tv.car.queueSearchPlaceholder')}
                        aria-label={t('tv.car.queueSearchPlaceholder')}
                    />
                    {searchQuery && (
                        <button
                            type="button"
                            className="car-queue-search-clear"
                            aria-label={t('tv.car.queueSearchClear')}
                            onClick={() => setSearchQuery('')}
                        >
                            <X size={16} />
                        </button>
                    )}
                </div>
            )}
            {editMode && (
                <div ref={editActionsRef} className="car-queue-edit-actions" data-tv-focus-group="queue-edits">
                    {(['next', 'up', 'down', 'remove'] as const).map(type => (
                        type === 'next' && !canScheduleNext ? null :
                            <button type="button" key={type} className="car-queue-edit-button"
                                data-tv-focusable="true" data-tv-focus-key={`queue-edit-${type}`}
                                disabled={!onEdit || selected === undefined || (type === 'down' && selected === queue.length - 1)
                                    || ((type === 'up' || type === 'next') && selected === currentIndex + 1)}
                                onClick={() => { if (selected !== undefined) applyEdit({ type, index: selected }); }}>
                                {t(`tv.car.queueEditActions.${type}`)}
                            </button>
                    ))}
                    <button type="button" className="car-queue-edit-button"
                        data-tv-focusable="true" data-tv-focus-key="queue-edit-clear"
                        disabled={!onEdit}
                        onClick={() => applyEdit({ type: 'clear' })}>
                        {t('tv.car.queueEditActions.clear')}
                    </button>
                </div>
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
                {queue.length > 0 && isFiltering && rows.length === 0 && (
                    <div className="tv-overlay-empty">{t('tv.car.queueSearchEmpty')}</div>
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
            aria-labelledby="tv-queue-title"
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

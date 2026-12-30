import { useMotionValueEvent } from 'framer-motion';
import { useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { getSongArtistLabel } from '../services/onlineMusic/songMetadata';
import { findTvActiveLineIndex } from '../tv/model/tvLyricTimeline';
import { resolveTvTouchGesture } from '../tv/model/tvTouchGesture';
import type { TvPlayerModel } from '../tv/model/tvTypes';
import { resolveTvSongCoverUrl, TV_COVER_SIZE } from '../tv/services/tvPlaybackSource';
import { CarPlayerCover } from './CarPlayerCover';

// Display one lyric line at a time and reuse the existing car swipe directions.
export const CarDrivingStage = ({ player, status, errorAction }: {
    player: TvPlayerModel;
    status?: string;
    errorAction?: ReactNode;
}) => {
    const { t } = useTranslation();
    const { currentSong: song, currentTime } = player;
    const lines = player.status === 'error' ? undefined : player.lyrics?.lines;
    const [showLyrics, setShowLyrics] = useState(true);
    const getIndex = (time: number) => lines ? findTvActiveLineIndex(lines, time) : -1;
    const [cursor, setCursor] = useState(() => ({ lines, index: getIndex(currentTime.get()) }));
    const lastCursor = useRef(cursor);
    useMotionValueEvent(currentTime, 'change', time => {
        const index = getIndex(time);
        if (lastCursor.current.lines === lines && lastCursor.current.index === index) return;
        lastCursor.current = { lines, index };
        setCursor(lastCursor.current);
    });
    const activeLine = lines?.[cursor.lines === lines ? cursor.index : getIndex(currentTime.get())];
    const cover = resolveTvSongCoverUrl(song, TV_COVER_SIZE.card);
    const start = useRef<{ id: number; x: number; y: number } | null>(null);
    const moved = useRef(false);
    const onPointerDown = (event: PointerEvent<HTMLElement>) => {
        if (!event.isPrimary || event.button !== 0) return;
        moved.current = false;
        start.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    };
    const onPointerUp = (event: PointerEvent<HTMLElement>) => {
        const origin = start.current;
        if (origin?.id !== event.pointerId) return;
        start.current = null;
        const gesture = resolveTvTouchGesture(event.clientX - origin.x, event.clientY - origin.y);
        moved.current = gesture !== 'tap';
        if (gesture === 'next') player.next();
        if (gesture === 'previous') player.skipPrevious();
    };

    return (
        <section className="car-driving-stage" onPointerDown={onPointerDown} onPointerUp={onPointerUp}
            onPointerLeave={() => { start.current = null; }}
            onPointerCancel={() => { start.current = null; }}>
            {lines?.length ? (
                <button type="button" className="car-driving-cover" data-tv-focusable="true"
                    data-tv-focus-key="car-driving-lyrics" data-tv-fixed-focus
                    aria-label={t('tv.car.drivingLyrics')} aria-pressed={showLyrics}
                    onClick={event => {
                        if (event.detail === 0 || !moved.current) setShowLyrics(!showLyrics);
                    }}>
                    <CarPlayerCover preview={cover} detail={null} />
                </button>
            ) : (
                <div className="car-driving-cover"><CarPlayerCover preview={cover} detail={null} /></div>
            )}
            <div className="car-driving-copy">
                <h1>{song?.name || t('tv.player.noSong')}</h1>
                <p>{song ? getSongArtistLabel(song) || t('localMusic.unknownArtist') : t('tv.home.chooseSong')}</p>
                {showLyrics && activeLine && <div className="car-driving-line">{activeLine.fullText}</div>}
                {status && <p className="car-driving-status" role="status">{status}</p>}
                {errorAction}
            </div>
        </section>
    );
};

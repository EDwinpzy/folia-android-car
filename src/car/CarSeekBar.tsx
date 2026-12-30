import { useMotionValueEvent } from 'framer-motion';
import { useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { getPlaybackSongKey } from '../utils/appPlaybackGuards';
import { resolveTvRemoteAction } from '../tv/input/tvKeys';
import { formatTvTime } from '../tv/model/tvLyricFill';
import type { TvPlayerModel } from '../tv/model/tvTypes';
import type { CarActiveSpectrumStyle } from '../types/carPlayerLook';
import { CarPhotonWaveCanvas } from './CarPhotonWaveCanvas';
import { CarSpectrumCanvas } from './CarSpectrumCanvas';

// Preview locally during a drag and commit one seek on the native change event.
export const CarSeekBar = ({
    player,
    onSeekingChange,
    showTimes = false,
    blocked = false,
    photonWave = false,
    spectrumStyle,
    suspendProgress = false,
}: {
    player: Pick<TvPlayerModel, 'currentTime' | 'duration' | 'currentSong' | 'currentIndex' | 'seekTo'> & Partial<Pick<TvPlayerModel, 'audioRef' | 'status'>>;
    onSeekingChange?: (seeking: boolean) => void;
    showTimes?: boolean;
    blocked?: boolean;
    photonWave?: boolean;
    spectrumStyle?: CarActiveSpectrumStyle;
    suspendProgress?: boolean;
}) => {
    const { t } = useTranslation();
    const { currentTime, duration, seekTo } = player;
    const input = useRef<HTMLInputElement>(null);
    const elapsed = useRef<HTMLSpanElement>(null);
    const dragging = useRef(false);
    const lastTick = useRef(-1);
    const progressRef = useRef(0);
    const wakeWaveRef = useRef<(() => void) | null>(null);
    const fallbackAudioRef = useRef<HTMLAudioElement | null>(null);
    const track = player.currentSong ? getPlaybackSongKey(player.currentSong) : '';
    const sliderKey = `${player.currentIndex}:${track}`;
    const length = Number.isFinite(duration) && duration > 0 ? duration : 0;
    const paint = useCallback((seconds: number) => {
        if (suspendProgress || !input.current) return;
        const position = Math.min(length, Math.max(0, seconds));
        const ratio = length ? position / length : 0;
        progressRef.current = ratio;
        const tick = Math.floor(position * 4);
        if (!dragging.current && lastTick.current === tick) return;
        lastTick.current = tick;
        input.current.style.setProperty('--played', `${ratio * 100}%`);
        if (!dragging.current) input.current.value = String(position);
        const label = formatTvTime(position);
        if (elapsed.current && elapsed.current.textContent !== label) elapsed.current.textContent = label;
        if (photonWave) {
            wakeWaveRef.current?.();
        }
    }, [length, photonWave, suspendProgress]);

    useMotionValueEvent(currentTime, 'change', time => {
        if (!dragging.current) paint(time);
    });
    useEffect(() => {
        const slider = input.current;
        if (!slider) return;
        const commit = () => {
            dragging.current = false;
            if (length && slider === input.current) seekTo(slider.valueAsNumber);
        };
        slider.addEventListener('change', commit);
        return () => slider.removeEventListener('change', commit);
    }, [length, seekTo, sliderKey]);
    useEffect(() => {
        lastTick.current = -1;
        if (!dragging.current) paint(currentTime.get());
    }, [currentTime, paint, sliderKey]);
    useEffect(() => () => {
        dragging.current = false;
        onSeekingChange?.(false);
    }, [onSeekingChange, sliderKey]);

    const showPhotonWave = photonWave && !spectrumStyle;
    const seekClassName = [
        'car-seek',
        'car-seek-edge',
        showPhotonWave ? 'is-photon-wave' : '',
        spectrumStyle ? 'has-spectrum' : '',
    ].filter(Boolean).join(' ');

    return (
        <div className={seekClassName}>
            {showTimes && <span ref={elapsed}>{formatTvTime(currentTime.get())}</span>}
            <div className="car-seek-track-wrap">
                {spectrumStyle && (
                    <CarSpectrumCanvas
                        audioRef={player.audioRef ?? fallbackAudioRef}
                        status={player.status ?? 'idle'}
                        style={spectrumStyle}
                    />
                )}
                {showPhotonWave && (
                    <CarPhotonWaveCanvas
                        audioRef={player.audioRef ?? fallbackAudioRef}
                        status={player.status ?? 'idle'}
                        progressRef={progressRef}
                        wakeRef={wakeWaveRef}
                    />
                )}
                <input
                    key={sliderKey}
                    type="range"
                    data-tv-focusable="true"
                    data-tv-focus-key="car-progress"
                    data-tv-remote-input="true"
                    aria-label={t('ui.progress')}
                    ref={input}
                    disabled={!length || blocked}
                    min={0}
                    max={length}
                    step="any"
                    onPointerDown={event => {
                        event.currentTarget.setPointerCapture(event.pointerId);
                        onSeekingChange?.(true);
                    }}
                    onLostPointerCapture={() => onSeekingChange?.(false)}
                    onKeyDown={event => {
                        const action = resolveTvRemoteAction(event);
                        if (action !== 'left' && action !== 'right') return;
                        event.preventDefault();
                        const delta = action === 'left' ? -10 : 10;
                        seekTo(Math.max(0, Math.min(length, currentTime.get() + delta)));
                    }}
                    onInput={event => {
                        dragging.current = true;
                        paint(event.currentTarget.valueAsNumber);
                    }}
                    onPointerCancel={() => {
                        dragging.current = false;
                        onSeekingChange?.(false);
                        lastTick.current = -1;
                        paint(currentTime.get());
                    }}
                />
            </div>
            {showTimes && <span>{formatTvTime(length)}</span>}
        </div>
    );
};

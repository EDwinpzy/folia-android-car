import { useEffect, useRef, type RefObject } from 'react';
import { useTvAudioAnalyser } from '../tv/hooks/useTvAudioAnalyser';
import type { TvPlaybackStatus } from '../tv/model/tvTypes';
import { CAR_PERFORMANCE_CHANGE, getCarTargetFps } from './carPerformance';

// Sound-reactive wavy photon progress visualization for the violetLyrics car preset.

type PhotonParticle = {
    progress: number;
    speed: number;
    size: number;
    phase: number;
    drift: number;
    alpha: number;
};

const PARTICLE_COUNT = 26;
const WAVE_SAMPLES = 72;

const createParticles = (): PhotonParticle[] => Array.from({ length: PARTICLE_COUNT }, (_, index) => ({
    progress: (index + 0.5) / PARTICLE_COUNT,
    speed: 0.045 + (index % 5) * 0.014,
    size: 1.4 + (index % 4) * 0.65,
    phase: index * 1.37,
    drift: ((index % 7) - 3) * 0.24,
    alpha: 0.45 + (index % 4) * 0.14,
}));

const readAccentColor = (element: HTMLCanvasElement): string => {
    const raw = getComputedStyle(element).getPropertyValue('--car-accent').trim();
    return raw || '#ead5ff';
};

export const CarPhotonWaveCanvas = ({
    audioRef,
    status,
    progressRef,
    wakeRef,
}: {
    audioRef: RefObject<HTMLAudioElement | null>;
    status: TvPlaybackStatus;
    progressRef: RefObject<number>;
    wakeRef: { current: (() => void) | null };
}) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const particlesRef = useRef<PhotonParticle[] | null>(null);
    const smoothEnergyRef = useRef(0);
    const phaseRef = useRef(0);
    const { audioPower, audioBands } = useTvAudioAnalyser(audioRef, status);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return undefined;
        const context = canvas.getContext('2d');
        if (!context) return undefined;
        if (!particlesRef.current) {
            particlesRef.current = createParticles();
        }

        const reducedMotion = typeof window.matchMedia === 'function'
            && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        let width = 0;
        let height = 0;
        let dpr = 1;
        let accent = readAccentColor(canvas);
        let frameId = 0;
        let lastFrameAt = performance.now();
        let lastDrawAt = 0;
        let minFrameIntervalMs = 0;
        const updateFrameInterval = () => {
            const fps = getCarTargetFps();
            minFrameIntervalMs = fps >= 60 ? 0 : Math.floor(1000 / fps);
        };
        updateFrameInterval();

        const resize = (): boolean => {
            const rect = canvas.getBoundingClientRect();
            const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
            const nextWidth = Math.max(1, Math.round(rect.width));
            const nextHeight = Math.max(1, Math.round(rect.height));
            const pixelWidth = Math.round(nextWidth * nextDpr);
            const pixelHeight = Math.round(nextHeight * nextDpr);
            accent = readAccentColor(canvas);
            // Reassigning canvas.width clears the bitmap; only touch it when the size really changed.
            if (canvas.width === pixelWidth && canvas.height === pixelHeight && width > 0 && height > 0) {
                return false;
            }
            dpr = nextDpr;
            width = nextWidth;
            height = nextHeight;
            canvas.width = pixelWidth;
            canvas.height = pixelHeight;
            return true;
        };

        resize();
        const resizeObserver = typeof ResizeObserver !== 'undefined'
            ? new ResizeObserver(() => {
                resize();
                if (!frameId) frameId = window.requestAnimationFrame(draw);
            })
            : null;

        const draw = (now: number) => {
            frameId = 0;
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
                return;
            }
            if (minFrameIntervalMs > 0 && lastDrawAt > 0 && now - lastDrawAt < minFrameIntervalMs) {
                if (!reducedMotion && (status === 'playing' || smoothEnergyRef.current > 0.015)) {
                    frameId = window.requestAnimationFrame(draw);
                }
                return;
            }
            lastDrawAt = now;
            const dt = Math.min(0.05, Math.max(0.004, (now - lastFrameAt) / 1000));
            lastFrameAt = now;

            const isPlaying = status === 'playing';
            const spectrum = audioBands.spectrum?.get();
            let spectrumSum = 0;
            if (spectrum && spectrum.length > 0) {
                const probeStep = Math.max(1, Math.floor(spectrum.length / 24));
                for (let index = 0; index < spectrum.length; index += probeStep) {
                    spectrumSum += spectrum[index];
                }
            }

            const hasLiveSpectrum = isPlaying && spectrumSum > 12;
            const bassNorm = hasLiveSpectrum ? Math.min(1, audioBands.bass.get() / 255) : 0;
            const vocalNorm = hasLiveSpectrum ? Math.min(1, audioBands.vocal.get() / 255) : 0;
            const trebleNorm = hasLiveSpectrum ? Math.min(1, audioBands.treble.get() / 255) : 0;
            const powerNorm = hasLiveSpectrum ? Math.min(1, audioPower.get() / 255) : 0;

            const syntheticPulse = isPlaying
                ? 0.34
                    + 0.22 * Math.sin(now * 0.0042)
                    + 0.16 * Math.sin(now * 0.0091 + 1.4)
                    + 0.1 * Math.cos(now * 0.0155)
                : 0;
            const targetEnergy = hasLiveSpectrum
                ? Math.min(1, 0.22 + bassNorm * 0.52 + vocalNorm * 0.3 + powerNorm * 0.28)
                : syntheticPulse;

            smoothEnergyRef.current += (targetEnergy - smoothEnergyRef.current) * Math.min(1, dt * 11);
            const energy = smoothEnergyRef.current;

            if (!reducedMotion) {
                phaseRef.current += dt * (isPlaying ? 3.2 + energy * 4.4 : 0.9);
            }
            const phase = phaseRef.current;

            const progress = Math.min(1, Math.max(0, progressRef.current ?? 0));
            const centerY = height * 0.5;
            const maxAmp = Math.max(4, height * 0.34);
            const playedX = width * progress;

            context.save();
            context.scale(dpr, dpr);
            context.clearRect(0, 0, width, height);

            const sampleWaveY = (ratio: number, layerIndex: number): number => {
                const edgeFade = Math.sin(Math.min(1, Math.max(0, ratio)) * Math.PI);
                let binEnergy = energy;
                if (hasLiveSpectrum && spectrum && spectrum.length > 8) {
                    const usableBins = Math.min(spectrum.length - 1, 96);
                    const binIndex = Math.min(usableBins, Math.floor(ratio * usableBins * 0.72) + 2);
                    const rawBin = spectrum[binIndex] / 255;
                    binEnergy = rawBin * 0.72 + energy * 0.38;
                }
                const freqScale = layerIndex === 0 ? 11.5 : layerIndex === 1 ? 18.0 : 26.0;
                const layerPhase = phase * (layerIndex === 0 ? 1 : layerIndex === 1 ? -1.35 : 1.85) + layerIndex * 1.9;
                const primary = Math.sin(ratio * freqScale + layerPhase);
                const harmonic = Math.sin(ratio * (freqScale * 1.75) - layerPhase * 0.8 + trebleNorm * 3.2) * 0.42;
                const ampScale = layerIndex === 0 ? 0.92 : layerIndex === 1 ? 0.58 : 0.34;
                const idleAmp = isPlaying ? 0.14 : 0.04;
                return centerY + (primary + harmonic) * maxAmp * ampScale * (idleAmp + binEnergy * 0.86) * (0.28 + edgeFade * 0.72);
            };

            context.beginPath();
            context.lineWidth = 1.6;
            context.strokeStyle = 'rgba(234, 213, 255, 0.22)';
            const startRatio = Math.max(0, progress);
            for (let step = 0; step <= 32; step += 1) {
                const ratio = startRatio + (1 - startRatio) * (step / 32);
                const px = ratio * width;
                const py = centerY + Math.sin(ratio * 14 + phase * 0.5) * (isPlaying ? 1.8 + energy * 2.2 : 0.8);
                if (step === 0) context.moveTo(px, py);
                else context.lineTo(px, py);
            }
            context.stroke();

            if (playedX > 1) {
                const waveGradient = context.createLinearGradient(0, 0, Math.max(24, playedX), 0);
                waveGradient.addColorStop(0, 'rgba(168, 85, 247, 0.55)');
                waveGradient.addColorStop(0.55, accent);
                waveGradient.addColorStop(1, '#ffffff');

                const layers = [
                    { index: 2, width: 1.2, alpha: 0.35, blur: 6 },
                    { index: 1, width: 1.8, alpha: 0.58, blur: 10 },
                    { index: 0, width: 2.8, alpha: 0.96, blur: 14 },
                ];

                for (const layer of layers) {
                    context.save();
                    context.globalAlpha = layer.alpha;
                    context.strokeStyle = waveGradient;
                    context.lineWidth = layer.width;
                    context.lineCap = 'round';
                    context.lineJoin = 'round';
                    context.shadowColor = accent;
                    context.shadowBlur = layer.blur + energy * 8;
                    context.beginPath();
                    const steps = Math.max(12, Math.round(WAVE_SAMPLES * progress));
                    for (let step = 0; step <= steps; step += 1) {
                        const ratio = (step / steps) * progress;
                        const px = ratio * width;
                        const py = sampleWaveY(ratio, layer.index);
                        if (step === 0) context.moveTo(px, py);
                        else context.lineTo(px, py);
                    }
                    context.stroke();
                    context.restore();
                }

                const particles = particlesRef.current!;
                context.save();
                context.globalCompositeOperation = 'lighter';
                for (const particle of particles) {
                    if (!reducedMotion && isPlaying) {
                        particle.progress += dt * particle.speed * (0.65 + energy * 1.65);
                        if (particle.progress > 1) particle.progress -= 1;
                    }
                    const ratio = particle.progress * progress;
                    if (ratio <= 0.005 || ratio >= progress) continue;
                    const px = ratio * width;
                    const waveY = sampleWaveY(ratio, 0);
                    const offsetY = Math.sin(phase * 1.6 + particle.phase) * (3 + energy * 7) + particle.drift * maxAmp * 0.45;
                    const py = Math.min(height - 3, Math.max(3, waveY + offsetY));
                    const radius = particle.size * (0.75 + energy * 0.75);

                    context.beginPath();
                    context.fillStyle = particle.size > 2.2 ? '#ffffff' : accent;
                    context.globalAlpha = Math.min(1, particle.alpha * (0.4 + energy * 0.9));
                    context.shadowColor = accent;
                    context.shadowBlur = 8 + energy * 6;
                    context.arc(px, py, radius, 0, Math.PI * 2);
                    context.fill();
                }
                context.restore();
            }

            const headY = progress > 0.002 ? sampleWaveY(progress, 0) : centerY;
            const headX = Math.min(width - 7, Math.max(7, playedX));
            const orbRadius = 5.5 + energy * 2.4;

            context.save();
            const halo = context.createRadialGradient(headX, headY, 1, headX, headY, orbRadius * 2.8);
            halo.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
            halo.addColorStop(0.35, accent);
            halo.addColorStop(1, 'rgba(234, 213, 255, 0)');
            context.fillStyle = halo;
            context.beginPath();
            context.arc(headX, headY, orbRadius * 2.8, 0, Math.PI * 2);
            context.fill();

            context.fillStyle = '#ffffff';
            context.shadowColor = accent;
            context.shadowBlur = 12;
            context.beginPath();
            context.arc(headX, headY, Math.max(3.6, orbRadius * 0.56), 0, Math.PI * 2);
            context.fill();
            context.restore();

            context.restore();

            if (!reducedMotion && (isPlaying || smoothEnergyRef.current > 0.015)) {
                frameId = window.requestAnimationFrame(draw);
            }
        };

        const scheduleFrame = () => {
            if (frameId) return;
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
            frameId = window.requestAnimationFrame(draw);
        };

        const handleVisibilityChange = () => {
            if (document.visibilityState === 'hidden') {
                if (frameId) {
                    window.cancelAnimationFrame(frameId);
                    frameId = 0;
                }
                return;
            }
            lastFrameAt = performance.now();
            lastDrawAt = 0;
            scheduleFrame();
        };

        wakeRef.current = scheduleFrame;
        window.addEventListener(CAR_PERFORMANCE_CHANGE, updateFrameInterval);
        resizeObserver?.observe(canvas);
        if (typeof document !== 'undefined') {
            document.addEventListener('visibilitychange', handleVisibilityChange);
        }
        scheduleFrame();
        return () => {
            wakeRef.current = null;
            if (frameId) window.cancelAnimationFrame(frameId);
            resizeObserver?.disconnect();
            window.removeEventListener(CAR_PERFORMANCE_CHANGE, updateFrameInterval);
            if (typeof document !== 'undefined') {
                document.removeEventListener('visibilitychange', handleVisibilityChange);
            }
        };
    }, [audioBands, audioPower, audioRef, progressRef, status, wakeRef]);

    return <canvas ref={canvasRef} className="car-photon-wave-canvas" aria-hidden="true" />;
};

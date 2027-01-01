import { useEffect, useRef, type RefObject } from 'react';
import { useTvAudioAnalyser } from '../tv/hooks/useTvAudioAnalyser';
import type { TvPlaybackStatus } from '../tv/model/tvTypes';
import type { CarActiveSpectrumStyle } from '../types/carPlayerLook';
import { fft } from '../services/automix/signalAnalysis';
import { createCarFrameBudget, getCarTargetFps, resolveCarPerformanceTier } from './carPerformance';
import { hasCarNativeSpectrumSource, readCarNativeSpectrum } from './carNativeAudio';

// Real-time audio-reactive spectrum visualizer rendered flush above the car seek bar.

const BAND_COUNT = 64;
const HISTORY_ROWS = 28;

const SPECTRUM_PALETTES: Record<CarActiveSpectrumStyle, readonly string[]> = {
    neon: ['#6fcaae', '#69c8c0', '#6bc2d1', '#74b5de', '#82a9d4', '#a7b7c2', '#d1b78d'],
    mirror: ['#d1ad7e', '#d9b88a', '#8dc6ba', '#72bdbf', '#77b1cf'],
    matrix: ['#6fcaae', '#71c9bd', '#72c2ce', '#76b6d8', '#7ea9d1'],
    ribbon: ['#72c9b0', '#72c9c0', '#75c0d4', '#79b2d8', '#84a6d0', '#d0b486'],
    waterfall: ['#cda977', '#d2b783', '#a8c7a2', '#7ac9b2', '#6fc7c5', '#71bdd5', '#7aa9cf', '#829ac3'],
    stacks: ['#d4aa76', '#d2b184', '#adc5a2', '#82c9ae', '#70c6c1', '#70bed3'],
    terrain: ['#6e8fb5', '#6aa3ba', '#6ab5b6', '#6bc2ac', '#78c7a5', '#9dcaa1', '#c9bd91'],
    arches: ['#d8b17a', '#d4b68a', '#c5bb94', '#a9c3a0', '#8ac8aa', '#76c9b3', '#70c6be', '#70bfca', '#73b6d0', '#78aad1', '#7fa0ca', '#8398bd', '#7b9fb4'],
    scope: ['#78c9b6', '#72c2cb', '#78b4d1', '#cbb48b'],
    sparks: ['#7cc8a8', '#72c8b8', '#70c6c1', '#72c0cf', '#75b8d8'],
};

const hexToRgba = (hex: string, alpha: number): string => {
    const value = Number.parseInt(hex.slice(1), 16);
    return `rgba(${value >> 16},${(value >> 8) & 255},${value & 255},${alpha})`;
};

const fillRoundedRect = (
    context: CanvasRenderingContext2D,
    x: number,
    y: number,
    rectWidth: number,
    rectHeight: number,
    radius: number,
) => {
    if (typeof context.roundRect === 'function') {
        context.beginPath();
        context.roundRect(x, y, rectWidth, rectHeight, radius);
        context.fill();
        return;
    }
    const clampedRadius = Math.min(radius, rectWidth / 2, rectHeight / 2);
    context.beginPath();
    context.moveTo(x + clampedRadius, y);
    context.lineTo(x + rectWidth - clampedRadius, y);
    context.quadraticCurveTo(x + rectWidth, y, x + rectWidth, y + clampedRadius);
    context.lineTo(x + rectWidth, y + rectHeight - clampedRadius);
    context.quadraticCurveTo(x + rectWidth, y + rectHeight, x + rectWidth - clampedRadius, y + rectHeight);
    context.lineTo(x + clampedRadius, y + rectHeight);
    context.quadraticCurveTo(x, y + rectHeight, x, y + rectHeight - clampedRadius);
    context.lineTo(x, y + clampedRadius);
    context.quadraticCurveTo(x, y, x + clampedRadius, y);
    context.closePath();
    context.fill();
};

const SAMPLE_COUNT = 1024;
const FFT_WINDOW = Float64Array.from({ length: SAMPLE_COUNT }, (_, index) =>
    0.5 - 0.5 * Math.cos(2 * Math.PI * index / SAMPLE_COUNT));

export const CarSpectrumCanvas = ({
    audioRef,
    status,
    style,
}: {
    audioRef: RefObject<HTMLAudioElement | null>;
    status: TvPlaybackStatus;
    style: CarActiveSpectrumStyle;
}) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const bandsRef = useRef<Float32Array>(new Float32Array(BAND_COUNT));
    const peaksRef = useRef<Float32Array>(new Float32Array(BAND_COUNT));
    const historyRef = useRef<Float32Array[]>(
        Array.from({ length: HISTORY_ROWS }, () => new Float32Array(BAND_COUNT)),
    );
    const historyHeadRef = useRef(0);
    const waveform = useRef(new Uint8Array(SAMPLE_COUNT).fill(128));
    const { audioBands } = useTvAudioAnalyser(audioRef, status, waveform, getCarTargetFps());

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return undefined;
        const context = canvas.getContext('2d');
        if (!context) return undefined;

        const bands = bandsRef.current;
        const peaks = peaksRef.current;
        const history = historyRef.current;
        const reducedMotion = typeof window.matchMedia === 'function'
            && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const tier = resolveCarPerformanceTier();
        const budget = createCarFrameBudget(reducedMotion ? 8 : getCarTargetFps(tier));
        const maxDpr = tier === 'eco' ? 1 : tier === 'balanced' ? 1.5 : 2;

        let width = 0;
        let height = 0;
        let frameId = 0;
        let lastDrawAt: number | undefined;
        let lastFrameAt: number | undefined;
        let hidden = document.visibilityState === 'hidden';
        let colors: CanvasGradient | null = null;
        let railGlow: CanvasGradient | null = null;
        let disposed = false;
        let nativePending = false;
        let visibilityRevision = 0;
        let nextNativeRead = 0;
        let nativeFrameAt = -Infinity;
        const nativeBins = new Uint8Array(SAMPLE_COUNT / 2);
        const fftReal = new Float64Array(SAMPLE_COUNT);
        const fftImag = new Float64Array(SAMPLE_COUNT);
        waveform.current.fill(128);

        const sampleNative = (now: number) => {
            if (nativePending || now < nextNativeRead) return;
            const pending = readCarNativeSpectrum();
            if (!pending) return;
            nativePending = true;
            const revision = visibilityRevision;
            nextNativeRead = now + Math.max(80, budget.intervalMs * 2);
            void pending.then(encoded => {
                nativePending = false;
                if (disposed || hidden || revision !== visibilityRevision || !encoded || encoded.length !== 1368) return;
                const samples = atob(encoded);
                for (let index = 0; index < SAMPLE_COUNT; index += 1) {
                    const sample = samples.charCodeAt(index);
                    waveform.current[index] = sample;
                    fftReal[index] = (sample - 128) / 128 * FFT_WINDOW[index];
                }
                fftImag.fill(0);
                fft(fftReal, fftImag);
                for (let index = 0; index < nativeBins.length; index += 1) {
                    const db = 20 * Math.log10(Math.hypot(fftReal[index], fftImag[index]) * 4 / SAMPLE_COUNT);
                    nativeBins[index] = Math.min(255, Math.max(0, (db + 100) * 255 / 70));
                }
                nativeFrameAt = performance.now();
            }).catch(() => { nativePending = false; });
        };

        const stops = SPECTRUM_PALETTES[style];

        const strokePath = (color: string | CanvasGradient, opacity: number, lineWidth: number, trace: () => void) => {
            context.globalAlpha = opacity;
            context.strokeStyle = color;
            context.lineWidth = lineWidth;
            context.beginPath();
            trace();
            context.stroke();
        };

        const drawGrid = () => {
            strokePath('#b6c5d4', 0.11, 1, () => {
                for (let row = 1; row <= 4; row += 1) {
                    const y = Math.round((height * row) / 5) + 0.5;
                    context.moveTo(0, y);
                    context.lineTo(width, y);
                }
                for (let col = 1; col < 10; col += 1) {
                    const x = Math.round((width * col) / 10) + 0.5;
                    context.moveTo(x, 0);
                    context.lineTo(x, height);
                }
            });
        };

        const drawRidge = (
            levels: Float32Array,
            floor: number,
            scale: number,
            fill: string | CanvasGradient | null,
            opacity: number,
            strokeColor?: string,
        ) => {
            context.globalAlpha = opacity;
            context.beginPath();
            const points = Array.from(levels, (level, index) => [
                (index * width) / (levels.length - 1),
                floor - level * scale,
            ] as const);
            context.moveTo(points[0][0], points[0][1]);
            for (let index = 1; index < points.length; index += 1) {
                if (index < points.length - 1) {
                    const [x, y] = points[index];
                    const [nextX, nextY] = points[index + 1];
                    context.quadraticCurveTo(x, y, (x + nextX) / 2, (y + nextY) / 2);
                } else {
                    context.lineTo(points[index][0], points[index][1]);
                }
            }
            if (fill) {
                context.lineTo(width, floor);
                context.lineTo(0, floor);
                context.closePath();
                context.fillStyle = fill;
                context.fill();
            } else {
                context.strokeStyle = strokeColor || colors || stops[0];
                context.lineWidth = 1.4;
                context.stroke();
            }
        };

        const paintNeon = () => {
            if (!colors || !railGlow) return;
            context.clearRect(0, 0, width, height);
            context.strokeStyle = '#b8c8d41c';
            context.beginPath();
            for (let step = 1; step <= 4; step += 1) {
                const y = Math.round((height * step) / 5) + 0.5;
                context.moveTo(0, y);
                context.lineTo(width, y);
            }
            context.stroke();
            let bass = 0;
            for (let index = 0; index < 13; index += 1) bass += bands[index] / 13;
            context.globalAlpha = 0.1 + 0.72 * bass;
            context.fillStyle = railGlow;
            context.fillRect(0, Math.max(0, height - 32), width, Math.min(32, height));
            const count = width < 360 ? 40 : BAND_COUNT;
            const pitch = width / count;
            const barWidth = Math.max(2, pitch * 0.59);
            for (let index = 0; index < count; index += 1) {
                const bandIndex = Math.round((index * (BAND_COUNT - 1)) / (count - 1));
                const level = bands[bandIndex];
                const barHeight = 2 + level * Math.max(6, height - 11);
                const x = index * pitch + (pitch - barWidth) / 2;
                const y = height - barHeight;
                context.globalAlpha = 0.34 + level * 0.56;
                context.fillStyle = colors;
                fillRoundedRect(context, x, y, barWidth, barHeight, 1.5);
                if (level > 0.05) {
                    context.globalAlpha = 0.12 + level * 0.14;
                    context.fillRect(x - 1.5, y, barWidth + 3, barHeight);
                }
                if (peaks[bandIndex] > 0.08) {
                    const capY = Math.min(y - 2, height - 4 - peaks[bandIndex] * Math.max(6, height - 11));
                    context.globalAlpha = Math.min(0.82, peaks[bandIndex] * 1.6);
                    context.fillStyle = '#eee6d6';
                    context.fillRect(x, capY, barWidth, 1.5);
                }
            }
        };

        const paintMirror = () => {
            if (!colors) return;
            const center = height * 0.56;
            const pitch = width / BAND_COUNT;
            const topColors = context.createLinearGradient(0, center, 0, 0);
            topColors.addColorStop(0, '#b78d6e');
            topColors.addColorStop(0.48, '#c7a177');
            topColors.addColorStop(1, '#d8bd8b');
            const bottomColors = context.createLinearGradient(0, center, 0, height);
            bottomColors.addColorStop(0, '#5fa9a5');
            bottomColors.addColorStop(0.52, '#6faec0');
            bottomColors.addColorStop(1, '#779bc1');
            strokePath(colors, 0.44, 1, () => {
                context.moveTo(0, center);
                context.lineTo(width, center);
            });
            for (let index = 0; index < BAND_COUNT; index += 1) {
                const level = bands[index];
                const size = 1 + level * Math.max(4, center - 10);
                const x = index * pitch + pitch * 0.23;
                context.fillStyle = topColors;
                context.globalAlpha = 0.48 + level * 0.4;
                context.fillRect(x, center - size, pitch * 0.54, size);
                context.fillStyle = bottomColors;
                context.globalAlpha = 0.36 + level * 0.38;
                context.fillRect(x, center + 2, pitch * 0.54, Math.min(size, Math.max(0, height - center - 2)));
                if (peaks[index] > 0.08) {
                    const peakSize = 1 + peaks[index] * Math.max(4, center - 10);
                    const topCap = center - peakSize - 2;
                    const bottomCap = center + 2 + Math.min(peakSize, Math.max(0, height - center - 5)) + 1;
                    context.fillStyle = '#efe4d0';
                    context.globalAlpha = Math.min(0.78, peaks[index] * 1.3);
                    context.fillRect(x, topCap, pitch * 0.54, 1.3);
                    context.fillStyle = '#dceae8';
                    context.fillRect(x, bottomCap, pitch * 0.54, 1.1);
                }
            }
        };

        const paintCells = (matrix: boolean) => {
            if (!colors) return;
            if (matrix) {
                const cols = width < 360 ? 32 : 48;
                const rows = height < 56 ? 8 : 12;
                const dx = width / cols;
                const dy = height / rows;
                const cellWidth = dx * 0.56;
                const cellHeight = dy * 0.48;
                context.fillStyle = colors;
                for (let col = 0; col < cols; col += 1) {
                    const bandIndex = Math.round((col * (BAND_COUNT - 1)) / (cols - 1));
                    const active = Math.round(bands[bandIndex] * (rows - 1));
                    for (let row = 0; row < rows; row += 1) {
                        context.globalAlpha = row < active ? 0.44 + row * 0.038 : 0.105;
                        fillRoundedRect(
                            context,
                            col * dx + (dx - cellWidth) / 2,
                            height - row * dy - cellHeight,
                            cellWidth,
                            cellHeight,
                            1,
                        );
                    }
                }
                return;
            }
            const cols = width < 360 ? 20 : 26;
            const rows = height < 56 ? 7 : 9;
            const dx = width / cols;
            const dy = height / rows;
            const cellWidth = dx * 0.62;
            const cellHeight = dy * 0.64;
            for (let col = 0; col < cols; col += 1) {
                const hue = 32 + (145 * col) / (cols - 1);
                const bandIndex = Math.round((col * (BAND_COUNT - 1)) / (cols - 1));
                const active = Math.round(bands[bandIndex] * (rows - 1));
                for (let row = 0; row < rows; row += 1) {
                    const lit = row < active;
                    context.fillStyle = `hsl(${hue} 50% ${lit ? 64 + row * 1.5 : 58}%)`;
                    context.globalAlpha = lit ? 0.84 : 0.13;
                    context.shadowBlur = lit && row === active - 1 ? 4 : 0;
                    context.shadowColor = context.fillStyle;
                    fillRoundedRect(
                        context,
                        col * dx + (dx - cellWidth) / 2,
                        height - row * dy - cellHeight - dy * 0.12,
                        cellWidth,
                        cellHeight,
                        Math.min(3.2, cellWidth / 2),
                    );
                }
            }
            context.shadowBlur = 0;
            context.shadowColor = 'transparent';
        };

        const paintRibbon = () => {
            if (!colors) return;
            drawRidge(peaks, height, height * 0.81, colors, 0.12);
            drawRidge(bands, height, height * 0.86, colors, 0.22);
            context.save();
            context.shadowBlur = 8;
            context.shadowColor = '#69bdc3';
            drawRidge(bands, height, height * 0.86, null, 0.9);
            context.restore();
            context.save();
            context.shadowBlur = 4;
            context.shadowColor = '#d0ad82';
            drawRidge(peaks, height, height * 0.81, null, 0.52);
            context.restore();
        };

        const paintWaterfall = () => {
            if (!colors) return;
            const cellWidth = width / BAND_COUNT;
            const cellHeight = height / HISTORY_ROWS;
            const head = historyHeadRef.current;
            context.fillStyle = colors;
            for (let row = 0; row < HISTORY_ROWS; row += 1) {
                const levels = history[(head + row) % HISTORY_ROWS];
                for (let col = 0; col < BAND_COUNT; col += 1) {
                    const energy = levels[col];
                    context.globalAlpha = 0.055 + energy * (0.32 + (0.52 * row) / (HISTORY_ROWS - 1));
                    context.fillRect(
                        col * cellWidth,
                        height - (HISTORY_ROWS - row) * cellHeight,
                        cellWidth + 0.5,
                        Math.max(1, cellHeight - 0.7),
                    );
                }
            }
            const newest = history[(head + HISTORY_ROWS - 1) % HISTORY_ROWS];
            context.fillStyle = '#eee4d1';
            for (let col = 0; col < BAND_COUNT; col += 1) {
                const energy = newest[col];
                if (energy < 0.025) continue;
                context.globalAlpha = energy * 0.42;
                context.fillRect(col * cellWidth, height - cellHeight, cellWidth + 0.5, Math.max(1, cellHeight * 0.42));
            }
        };

        const paintTerrain = () => {
            const ridgeColors = SPECTRUM_PALETTES.terrain;
            const head = historyHeadRef.current;
            for (let layer = 6; layer >= 0; layer -= 1) {
                const recorded = history[(head + HISTORY_ROWS - 1 - layer * 3) % HISTORY_ROWS];
                const base = height - layer * height * 0.088;
                const color = ridgeColors[6 - layer];
                const fill = context.createLinearGradient(0, base - height * 0.45, 0, base);
                fill.addColorStop(0, hexToRgba(color, 0.22));
                fill.addColorStop(1, hexToRgba(color, 0));
                drawRidge(recorded, base, height * 0.45, fill, 0.62, color);
                context.save();
                if (layer < 2) {
                    context.shadowBlur = 5 - layer * 2;
                    context.shadowColor = color;
                }
                drawRidge(recorded, base, height * 0.45, null, 0.34 + (6 - layer) * 0.075, color);
                context.restore();
            }
        };

        const paintArches = () => {
            const center = width / 2;
            const archColors = SPECTRUM_PALETTES.arches;
            let bass = 0;
            for (let index = 0; index < 13; index += 1) bass += bands[index] / 13;
            context.save();
            const baseGlow = context.createRadialGradient(
                center,
                height,
                0,
                center,
                height,
                Math.max(width * 0.3, height * 0.7),
            );
            baseGlow.addColorStop(0, hexToRgba('#d8b17a', 0.12 + 0.25 * bass));
            baseGlow.addColorStop(0.4, hexToRgba('#72c6b4', 0.03 + 0.1 * bass));
            baseGlow.addColorStop(1, 'rgba(0,0,0,0)');
            context.fillStyle = baseGlow;
            context.fillRect(0, Math.max(0, height - 70), width, Math.min(70, height));
            context.restore();
            for (let index = 0; index < 13; index += 1) {
                const radius = (index + 1) / 13;
                const power = bands[index * 4];
                const color = archColors[index];
                context.save();
                context.shadowBlur = 2 + power * 6;
                context.shadowColor = color;
                strokePath(color, 0.22 + power * 0.62, 1.2 + power * 1.8, () => {
                    context.ellipse(center, height - 0.8, center * 0.95 * radius, height * 0.89 * radius, 0, Math.PI, Math.PI * 2);
                });
                if (power > 0.1) {
                    context.shadowBlur = 4 + power * 5;
                    context.shadowColor = '#efe3ce';
                    strokePath('#efe3ce', power * 0.58, 1.2 + power * 0.6, () => {
                        context.ellipse(
                            center,
                            height - 0.8,
                            center * 0.95 * radius,
                            height * 0.89 * radius,
                            0,
                            Math.PI * (1.5 - power * 0.21),
                            Math.PI * (1.5 + power * 0.21),
                        );
                    });
                }
                context.restore();
            }
        };

        const paintScope = () => {
            const center = height * 0.52;
            const trace = (shift: number, scale: number) => {
                const samples = waveform.current;
                for (let index = 0; index < 256; index += 1) {
                    const x = index * width / 255;
                    const y = center - (samples[(index * 4 + shift) % SAMPLE_COUNT] - 128) * center / 128 * scale;
                    if (index === 0) context.moveTo(x, y);
                    else context.lineTo(x, y);
                }
            };
            context.save();
            context.shadowBlur = 8;
            context.shadowColor = '#68b9c2';
            strokePath('#78c9b6', 0.86, 1.7, () => trace(0, 1));
            context.restore();
            context.save();
            context.shadowBlur = 5;
            context.shadowColor = '#5fa7c2';
            strokePath('#76b8d4', 0.5, 1.25, () => trace(192, 0.84));
            context.restore();
            context.save();
            context.shadowBlur = 4;
            context.shadowColor = '#b8a17a';
            strokePath('#ceb38a', 0.38, 1.1, () => trace(384, 0.66));
            context.restore();
        };

        const paintSparks = () => {
            const pitch = width / BAND_COUNT;
            for (let index = 0; index < BAND_COUNT; index += 1) {
                const level = bands[index];
                const hue = 155 + (58 * index) / (BAND_COUNT - 1);
                const x = (index + 0.5) * pitch;
                context.fillStyle = `hsl(${hue} 55% 68%)`;
                context.shadowBlur = 2;
                context.shadowColor = context.fillStyle;
                context.globalAlpha = 0.56 + level * 0.32;
                context.beginPath();
                context.arc(x, height - 2, 1.1 + level * 0.9, 0, Math.PI * 2);
                context.fill();
                context.shadowBlur = 0;
                const count = Math.floor(level * 14);
                for (let step = 1; step <= count; step += 1) {
                    const phase = index * 2.39 + step * 1.53;
                    const rise = step * height * 0.064;
                    const drift = Math.sin(phase) * pitch * step * 0.21;
                    const size = 1.2 + (1 - step / 15) * 1.7;
                    context.fillStyle = step > count - 2
                        ? '#e9dcc4'
                        : `hsl(${(hue + step * 0.55) % 360} 55% ${68 + step * 0.55}%)`;
                    context.globalAlpha = Math.min(0.92, 0.2 + (1 - step / 15) * level);
                    context.beginPath();
                    context.arc(x + drift, height - rise, size, 0, Math.PI * 2);
                    context.fill();
                }
            }
            context.shadowBlur = 0;
            context.shadowColor = 'transparent';
        };

        const paint = () => {
            if (!width || !height) return;
            if (style === 'neon') {
                paintNeon();
                context.globalAlpha = 1;
                return;
            }
            context.clearRect(0, 0, width, height);
            if (style !== 'waterfall') drawGrid();
            switch (style) {
                case 'mirror':
                    paintMirror();
                    break;
                case 'matrix':
                    paintCells(true);
                    break;
                case 'ribbon':
                    paintRibbon();
                    break;
                case 'waterfall':
                    paintWaterfall();
                    break;
                case 'stacks':
                    paintCells(false);
                    break;
                case 'terrain':
                    paintTerrain();
                    break;
                case 'arches':
                    paintArches();
                    break;
                case 'scope':
                    paintScope();
                    break;
                case 'sparks':
                    paintSparks();
                    break;
            }
            context.globalAlpha = 1;
        };

        const resize = () => {
            const rect = canvas.getBoundingClientRect();
            const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
            const nextWidth = Math.max(0, Math.round(rect.width));
            const nextHeight = Math.max(0, Math.round(rect.height));
            if (!nextWidth || !nextHeight) return;
            if (width === nextWidth && height === nextHeight
                && canvas.width === Math.round(width * dpr) && canvas.height === Math.round(height * dpr)) return;
            width = nextWidth;
            height = nextHeight;
            canvas.width = Math.round(width * dpr);
            canvas.height = Math.round(height * dpr);
            context.setTransform(dpr, 0, 0, dpr, 0, 0);
            const spectrumGradient = context.createLinearGradient(0, 0, width, 0);
            stops.forEach((color, index) => spectrumGradient.addColorStop(index / (stops.length - 1), color));
            colors = spectrumGradient;
            railGlow = context.createLinearGradient(0, Math.max(0, height - 32), 0, height);
            railGlow.addColorStop(0, hexToRgba(stops[0], 0));
            railGlow.addColorStop(1, hexToRgba(stops[0], 0.3));
            if (!hidden) paint();
        };

        const draw = (now: number) => {
            frameId = 0;
            if (hidden) return;
            const isPlaying = status === 'playing';
            const interval = budget.intervalMs;
            const elapsed = lastDrawAt === undefined ? interval : now - lastDrawAt;
            const frameMs = lastFrameAt === undefined ? 0 : now - lastFrameAt;
            lastFrameAt = now;
            if (elapsed >= interval - 0.75) {
                lastDrawAt = now;
                const drawStarted = performance.now();
                const native = hasCarNativeSpectrumSource();
                if (isPlaying && native) sampleNative(now);
                const spectrum = native
                    ? (now - nativeFrameAt < 350 ? nativeBins : undefined)
                    : audioBands.spectrum?.get();
                if (!isPlaying || (native && !spectrum)) waveform.current.fill(128);
                let maxPeak = 0;

                for (let index = 0; index < BAND_COUNT; index += 1) {
                    let target = 0;
                    if (isPlaying && spectrum && spectrum.length > 8) {
                        const usableBins = Math.min(spectrum.length, 320);
                        const startEdge = Math.pow(usableBins, index / BAND_COUNT);
                        const endEdge = Math.pow(usableBins, (index + 1) / BAND_COUNT);
                        const lowBin = Math.min(usableBins - 1, Math.max(1, Math.floor(startEdge)));
                        const highBin = Math.min(usableBins, Math.max(lowBin + 1, Math.ceil(endEdge)));
                        let peak = 0;
                        for (let bin = lowBin; bin < highBin; bin += 1) {
                            if (spectrum[bin] > peak) peak = spectrum[bin];
                        }
                        target = Math.pow(peak / 255, 1.45);
                    }

                    bands[index] += (target - bands[index]) * (target > bands[index] ? 0.72 : 0.24);
                    if (bands[index] < 0.005) bands[index] = 0;
                    peaks[index] = Math.max(bands[index], peaks[index] - 0.042);
                    if (peaks[index] > maxPeak) maxPeak = peaks[index];
                }

                const head = historyHeadRef.current;
                history[head].set(bands);
                historyHeadRef.current = (head + 1) % HISTORY_ROWS;

                if (!isPlaying && maxPeak === 0) {
                    for (let row = 0; row < HISTORY_ROWS; row += 1) history[row].fill(0);
                    paint();
                    return;
                }
                paint();
                budget.observe(performance.now() - drawStarted, frameMs);
            }

            if (isPlaying || peaks.some(value => value > 0.005)) {
                frameId = window.requestAnimationFrame(draw);
            }
        };

        resize();
        const resizeObserver = typeof ResizeObserver !== 'undefined'
            ? new ResizeObserver(() => resize())
            : null;
        resizeObserver?.observe(canvas);
        const updateVisibility = () => {
            visibilityRevision += 1;
            hidden = document.visibilityState === 'hidden';
            if (frameId) window.cancelAnimationFrame(frameId);
            frameId = 0;
            lastDrawAt = undefined;
            lastFrameAt = undefined;
            nativeFrameAt = -Infinity;
            if (!hidden) frameId = window.requestAnimationFrame(draw);
        };
        updateVisibility();
        document.addEventListener('visibilitychange', updateVisibility);

        return () => {
            document.removeEventListener('visibilitychange', updateVisibility);
            disposed = true;
            if (frameId) window.cancelAnimationFrame(frameId);
            resizeObserver?.disconnect();
        };
    }, [audioBands, audioRef, status, style]);

    return (
        <canvas
            ref={canvasRef}
            className="car-spectrum-canvas"
            data-car-spectrum-style={style}
            aria-hidden="true"
        />
    );
};

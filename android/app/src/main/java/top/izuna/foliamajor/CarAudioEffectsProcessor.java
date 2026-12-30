package top.izuna.foliamajor;

import androidx.media3.common.C;
import androidx.media3.common.audio.BaseAudioProcessor;
import androidx.media3.common.util.UnstableApi;

import java.nio.ByteBuffer;
import java.util.Arrays;

/**
 * 10-band peaking EQ, automatic anti-clipping headroom, loudness normalization gain,
 * and smooth fade-in ramp for Media3 car playback.
 */
@UnstableApi
final class CarAudioEffectsProcessor extends BaseAudioProcessor {
    static final double[] BAND_FREQUENCIES_HZ = {
        31.0, 62.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0
    };
    private static final double PEAKING_Q = 1.41;
    private static final double MIN_GAIN_DB = -12.0;
    private static final double MAX_GAIN_DB = 12.0;
    private static final double MIN_LOUDNESS_DB = -12.0;
    private static final double MAX_LOUDNESS_DB = 6.0;
    private static final double FADE_IN_SECONDS = 0.16;
    private static final int MAX_CHANNELS = 8;

    private final Object lock = new Object();
    private boolean eqEnabled = false;
    private final double[] gainsDb = new double[BAND_FREQUENCIES_HZ.length];
    private double loudnessGainDb = 0.0;
    private boolean fadeEnabled = true;
    private double preGainLinear = 1.0;
    private boolean coefficientsDirty = true;

    // Per-band normalized biquad coefficients (b0, b1, b2, a1, a2)
    private final double[] b0 = new double[BAND_FREQUENCIES_HZ.length];
    private final double[] b1 = new double[BAND_FREQUENCIES_HZ.length];
    private final double[] b2 = new double[BAND_FREQUENCIES_HZ.length];
    private final double[] a1 = new double[BAND_FREQUENCIES_HZ.length];
    private final double[] a2 = new double[BAND_FREQUENCIES_HZ.length];

    // Direct Form II Transposed filter states [band][channel]
    private final double[][] z1 = new double[BAND_FREQUENCIES_HZ.length][MAX_CHANNELS];
    private final double[][] z2 = new double[BAND_FREQUENCIES_HZ.length][MAX_CHANNELS];

    private float fadeGain = 1.0f;
    private float fadeStepPerFrame = 0.0f;

    void setEffects(boolean enabled, double[] nextGainsDb, double nextLoudnessGainDb, boolean nextFadeEnabled) {
        synchronized (lock) {
            eqEnabled = enabled;
            Arrays.fill(gainsDb, 0.0);
            if (nextGainsDb != null) {
                int count = Math.min(gainsDb.length, nextGainsDb.length);
                for (int i = 0; i < count; i++) {
                    double raw = nextGainsDb[i];
                    gainsDb[i] = Double.isFinite(raw) ? clamp(raw, MIN_GAIN_DB, MAX_GAIN_DB) : 0.0;
                }
            }
            loudnessGainDb = Double.isFinite(nextLoudnessGainDb)
                ? clamp(nextLoudnessGainDb, MIN_LOUDNESS_DB, MAX_LOUDNESS_DB)
                : 0.0;
            fadeEnabled = nextFadeEnabled;
            preGainLinear = dbToLinear(computeHeadroomDb(eqEnabled, gainsDb) + loudnessGainDb);
            coefficientsDirty = true;
        }
    }

    void triggerFadeIn() {
        synchronized (lock) {
            if (!fadeEnabled) {
                fadeGain = 1.0f;
                fadeStepPerFrame = 0.0f;
                return;
            }
            int rate = inputAudioFormat.sampleRate > 0 ? inputAudioFormat.sampleRate : 48000;
            fadeGain = 0.0f;
            fadeStepPerFrame = (float) (1.0 / Math.max(1.0, rate * FADE_IN_SECONDS));
        }
    }

    static double computeHeadroomDb(boolean enabled, double[] gains) {
        if (!enabled || gains == null) return 0.0;
        double maxPositive = 0.0;
        for (double gain : gains) {
            if (Double.isFinite(gain) && gain > maxPositive) {
                maxPositive = gain;
            }
        }
        return -maxPositive;
    }

    @Override
    protected AudioFormat onConfigure(AudioFormat inputFormat) throws UnhandledAudioFormatException {
        if (inputFormat.encoding != C.ENCODING_PCM_16BIT || inputFormat.channelCount <= 0
            || inputFormat.channelCount > MAX_CHANNELS || inputFormat.sampleRate <= 0) {
            return AudioFormat.NOT_SET;
        }
        synchronized (lock) {
            coefficientsDirty = true;
        }
        return inputFormat;
    }

    @Override
    protected void onFlush() {
        synchronized (lock) {
            for (int band = 0; band < BAND_FREQUENCIES_HZ.length; band++) {
                Arrays.fill(z1[band], 0.0);
                Arrays.fill(z2[band], 0.0);
            }
        }
    }

    @Override
    public void queueInput(ByteBuffer inputBuffer) {
        int remaining = inputBuffer.remaining();
        if (remaining <= 0) return;

        int channels = inputAudioFormat.channelCount;
        int sampleRate = inputAudioFormat.sampleRate;
        int frameBytes = channels * 2;
        int frameCount = remaining / frameBytes;
        if (frameCount <= 0) return;

        ByteBuffer out = replaceOutputBuffer(frameCount * frameBytes);
        synchronized (lock) {
            boolean applyEq = eqEnabled;
            boolean applyPreGain = Math.abs(preGainLinear - 1.0) > 1e-4;
            boolean applyFade = fadeGain < 0.9999f && fadeStepPerFrame > 0.0f;
            if (!applyEq && !applyPreGain && !applyFade) {
                int limit = inputBuffer.position() + frameCount * frameBytes;
                ByteBuffer slice = inputBuffer.duplicate();
                slice.limit(limit);
                out.put(slice);
                inputBuffer.position(limit);
                out.flip();
                return;
            }

            if (applyEq && coefficientsDirty) {
                recomputeCoefficients(sampleRate);
                coefficientsDirty = false;
            }

            for (int frame = 0; frame < frameCount; frame++) {
                double frameScale = preGainLinear;
                if (fadeGain < 1.0f && fadeStepPerFrame > 0.0f) {
                    frameScale *= fadeGain;
                    fadeGain = Math.min(1.0f, fadeGain + fadeStepPerFrame);
                }
                for (int ch = 0; ch < channels; ch++) {
                    double sample = inputBuffer.getShort() / 32768.0;
                    sample *= frameScale;
                    if (applyEq) {
                        for (int band = 0; band < BAND_FREQUENCIES_HZ.length; band++) {
                            if (Math.abs(gainsDb[band]) < 0.05) continue;
                            double y = b0[band] * sample + z1[band][ch];
                            z1[band][ch] = b1[band] * sample - a1[band] * y + z2[band][ch];
                            z2[band][ch] = b2[band] * sample - a2[band] * y;
                            sample = y;
                        }
                    }
                    // Soft ceiling near full scale to prevent harsh digital clipping.
                    if (sample > 0.98) sample = 0.98 + 0.02 * Math.tanh((sample - 0.98) / 0.02);
                    else if (sample < -0.98) sample = -0.98 + 0.02 * Math.tanh((sample + 0.98) / 0.02);
                    int pcm = (int) Math.round(clamp(sample, -1.0, 1.0) * 32767.0);
                    out.putShort((short) pcm);
                }
            }
        }
        out.flip();
    }

    private void recomputeCoefficients(int sampleRate) {
        double nyquist = sampleRate * 0.48;
        for (int band = 0; band < BAND_FREQUENCIES_HZ.length; band++) {
            double gain = gainsDb[band];
            double freq = Math.min(BAND_FREQUENCIES_HZ[band], nyquist);
            if (Math.abs(gain) < 0.05 || freq <= 0.0) {
                b0[band] = 1.0;
                b1[band] = 0.0;
                b2[band] = 0.0;
                a1[band] = 0.0;
                a2[band] = 0.0;
                continue;
            }
            double a = Math.pow(10.0, gain / 40.0);
            double w0 = 2.0 * Math.PI * freq / sampleRate;
            double cosW0 = Math.cos(w0);
            double alpha = Math.sin(w0) / (2.0 * PEAKING_Q);
            double rawA0 = 1.0 + alpha / a;
            b0[band] = (1.0 + alpha * a) / rawA0;
            b1[band] = (-2.0 * cosW0) / rawA0;
            b2[band] = (1.0 - alpha * a) / rawA0;
            a1[band] = (-2.0 * cosW0) / rawA0;
            a2[band] = (1.0 - alpha / a) / rawA0;
        }
    }

    private static double dbToLinear(double db) {
        return Math.pow(10.0, db / 20.0);
    }

    private static double clamp(double value, double min, double max) {
        return Math.max(min, Math.min(max, value));
    }
}

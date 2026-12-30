package top.izuna.foliamajor;

import android.content.Context;
import android.net.Uri;
import android.os.SystemClock;
import android.util.Base64;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;

import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.Player;
import androidx.media3.common.audio.AudioProcessor;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.audio.AudioSink;
import androidx.media3.exoplayer.audio.DefaultAudioSink;
import androidx.media3.exoplayer.audio.TeeAudioProcessor;

/** Main-thread audio engine for a car playback service with no dependency on an Activity. */
@UnstableApi
final class CarAudioEngine {
    private final ExoPlayer player;
    private final CarAudioEffectsProcessor effectsProcessor = new CarAudioEffectsProcessor();
    private final SpectrumTap spectrumTap = new SpectrumTap();

    CarAudioEngine(Context context, Player.Listener listener) {
        Context app = context.getApplicationContext();
        DefaultRenderersFactory renderers = new DefaultRenderersFactory(app) {
            @Override
            protected AudioSink buildAudioSink(Context environment, boolean floatOutput, boolean playbackParameters) {
                return new DefaultAudioSink.Builder(environment)
                    .setEnableFloatOutput(floatOutput)
                    .setEnableAudioTrackPlaybackParams(playbackParameters)
                    .setAudioProcessors(new AudioProcessor[] { effectsProcessor, new TeeAudioProcessor(spectrumTap) })
                    .build();
            }
        };
        player = new ExoPlayer.Builder(app, renderers)
            .setAudioAttributes(new AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                .build(), true)
            .setHandleAudioBecomingNoisy(true)
            .build();
        player.addListener(listener);
    }

    void load(Uri uri, String trackId, long positionMs, boolean play) {
        // Pause the old item before replacing it, including when the new item should stay paused.
        player.pause();
        player.setMediaItem(new MediaItem.Builder().setUri(uri).setMediaId(trackId).build(),
            Math.max(0L, positionMs));
        player.prepare();
        if (play) effectsProcessor.triggerFadeIn();
        player.setPlayWhenReady(play);
    }

    void play() {
        if (player.getPlaybackState() == Player.STATE_IDLE) player.prepare();
        if (player.getPlaybackState() == Player.STATE_ENDED) player.seekToDefaultPosition();
        effectsProcessor.triggerFadeIn();
        player.play();
    }

    void setEffects(boolean eqEnabled, double[] gainsDb, double loudnessGainDb, boolean fadeEnabled) {
        effectsProcessor.setEffects(eqEnabled, gainsDb, loudnessGainDb, fadeEnabled);
    }

    void pause() {
        player.pause();
    }

    void seekTo(long positionMs) {
        long duration = player.getDuration();
        long position = Math.max(0L, positionMs);
        player.seekTo(duration >= 0L ? Math.min(position, duration) : position);
    }

    void reset() {
        player.stop();
        player.clearMediaItems();
    }

    Player player() {
        return player;
    }

    String readSpectrumSamples() {
        return spectrumTap.read();
    }

    // Capture one short PCM window on demand, without changing the samples sent to the audio sink.
    private static final class SpectrumTap implements TeeAudioProcessor.AudioBufferSink {
        private final byte[] collecting = new byte[1024];
        private byte[] latest;
        private int bytesPerFrame;
        private int count;
        private volatile long requestedUntil;

        @Override
        public synchronized void flush(int sampleRateHz, int channelCount, int encoding) {
            bytesPerFrame = encoding == C.ENCODING_PCM_16BIT ? channelCount * 2 : 0;
            latest = null;
            count = 0;
        }

        @Override
        public void handleBuffer(ByteBuffer buffer) {
            if (SystemClock.elapsedRealtime() >= requestedUntil) return;
            synchronized (this) {
                if (bytesPerFrame <= 0) return;
                ByteBuffer samples = buffer.duplicate().order(ByteOrder.nativeOrder());
                for (int offset = samples.position(); offset <= samples.limit() - bytesPerFrame; offset += bytesPerFrame) {
                    int mixed = 0;
                    for (int channel = 0; channel < bytesPerFrame; channel += 2) {
                        mixed += samples.getShort(offset + channel);
                    }
                    collecting[count++] = (byte) ((mixed / (bytesPerFrame / 2) >> 8) + 128);
                    if (count == collecting.length) {
                        if (latest == null) latest = new byte[collecting.length];
                        System.arraycopy(collecting, 0, latest, 0, collecting.length);
                        count = 0;
                    }
                }
            }
        }

        synchronized String read() {
            long now = SystemClock.elapsedRealtime();
            if (now >= requestedUntil) {
                latest = null;
                count = 0;
            }
            requestedUntil = now + 400;
            return latest == null ? null : Base64.encodeToString(latest, Base64.NO_WRAP);
        }
    }

    void release() {
        player.release();
    }
}

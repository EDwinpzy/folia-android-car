package top.izuna.foliamajor;

import android.content.Context;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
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
    private final AudioManager audioManager;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final CarAudioEffectsProcessor effectsProcessor = new CarAudioEffectsProcessor();
    private final SpectrumTap spectrumTap = new SpectrumTap();
    private final CarAudioFocusController focusController;
    private final AudioManager.OnAudioFocusChangeListener focusListener;
    private AudioFocusRequest focusRequest;
    private boolean hasCustomFocus = false;

    private static final AudioAttributes MEDIA_AUDIO_ATTRIBUTES = new AudioAttributes.Builder()
        .setUsage(C.USAGE_MEDIA)
        .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
        .build();

    CarAudioEngine(Context context, Player.Listener listener) {
        Context app = context.getApplicationContext();
        audioManager = (AudioManager) app.getSystemService(Context.AUDIO_SERVICE);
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
            .setAudioAttributes(MEDIA_AUDIO_ATTRIBUTES, true)
            .setHandleAudioBecomingNoisy(true)
            .build();
        player.addListener(listener);
        focusController = new CarAudioFocusController(new CarAudioFocusController.Sink() {
            @Override
            public boolean isPlayingOrWillPlay() {
                return player.getPlayWhenReady() || player.isPlaying();
            }

            @Override
            public void pausePlayback() {
                player.pause();
            }

            @Override
            public void resumePlayback() {
                effectsProcessor.triggerFadeIn();
                player.play();
            }

            @Override
            public void setVolume(float volume) {
                player.setVolume(volume);
            }
        });
        focusListener = focusChange -> mainHandler.post(() -> focusController.onFocusChange(focusChange));
    }

    void load(Uri uri, String trackId, long positionMs, boolean play) {
        // Pause the old item before replacing it, including when the new item should stay paused.
        player.pause();
        player.setMediaItem(new MediaItem.Builder().setUri(uri).setMediaId(trackId).build(),
            Math.max(0L, positionMs));
        player.prepare();
        if (play) {
            focusController.onUserPlay();
            requestCustomFocusIfNeeded();
            effectsProcessor.triggerFadeIn();
        } else {
            focusController.onUserPause();
        }
        player.setPlayWhenReady(play);
    }

    void play() {
        focusController.onUserPlay();
        requestCustomFocusIfNeeded();
        if (player.getPlaybackState() == Player.STATE_IDLE) player.prepare();
        if (player.getPlaybackState() == Player.STATE_ENDED) player.seekToDefaultPosition();
        effectsProcessor.triggerFadeIn();
        player.play();
    }

    void setEffects(boolean eqEnabled, double[] gainsDb, double loudnessGainDb, boolean fadeEnabled) {
        effectsProcessor.setEffects(eqEnabled, gainsDb, loudnessGainDb, fadeEnabled);
    }

    void setNavigationAudioMode(String wireMode) {
        CarAudioFocusController.Mode nextMode = CarAudioFocusController.Mode.fromWire(wireMode);
        if (focusController.mode() == nextMode) return;
        abandonCustomFocus();
        focusController.setMode(nextMode);
        boolean custom = focusController.usesCustomFocus();
        player.setAudioAttributes(MEDIA_AUDIO_ATTRIBUTES, !custom);
        if (custom && (player.getPlayWhenReady() || player.isPlaying())) {
            requestCustomFocusIfNeeded();
        }
    }

    private void requestCustomFocusIfNeeded() {
        if (!focusController.usesCustomFocus() || audioManager == null || hasCustomFocus) return;
        int result;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (focusRequest == null) {
                android.media.AudioAttributes platformAttributes = new android.media.AudioAttributes.Builder()
                    .setUsage(android.media.AudioAttributes.USAGE_MEDIA)
                    .setContentType(android.media.AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build();
                focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(platformAttributes)
                    .setAcceptsDelayedFocusGain(false)
                    .setWillPauseWhenDucked(focusController.mode() == CarAudioFocusController.Mode.PAUSE)
                    .setOnAudioFocusChangeListener(focusListener, mainHandler)
                    .build();
            }
            result = audioManager.requestAudioFocus(focusRequest);
        } else {
            result = audioManager.requestAudioFocus(
                focusListener,
                AudioManager.STREAM_MUSIC,
                AudioManager.AUDIOFOCUS_GAIN
            );
        }
        hasCustomFocus = result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
    }

    private void abandonCustomFocus() {
        if (audioManager == null || !hasCustomFocus) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && focusRequest != null) {
            audioManager.abandonAudioFocusRequest(focusRequest);
            focusRequest = null;
        } else {
            audioManager.abandonAudioFocus(focusListener);
        }
        hasCustomFocus = false;
    }

    void pause() {
        focusController.onUserPause();
        player.pause();
    }

    void seekTo(long positionMs) {
        long duration = player.getDuration();
        long position = Math.max(0L, positionMs);
        player.seekTo(duration >= 0L ? Math.min(position, duration) : position);
    }

    void reset() {
        focusController.onUserPause();
        abandonCustomFocus();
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
        focusController.onUserPause();
        abandonCustomFocus();
        player.release();
    }
}

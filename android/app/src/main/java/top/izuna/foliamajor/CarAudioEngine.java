package top.izuna.foliamajor;

import android.content.Context;
import android.net.Uri;

import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.Player;
import androidx.media3.exoplayer.ExoPlayer;

/** Main-thread audio engine for a car playback service with no dependency on an Activity. */
final class CarAudioEngine {
    private final ExoPlayer player;

    CarAudioEngine(Context context, Player.Listener listener) {
        player = new ExoPlayer.Builder(context.getApplicationContext())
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
        player.setPlayWhenReady(play);
    }

    void play() {
        if (player.getPlaybackState() == Player.STATE_IDLE) player.prepare();
        if (player.getPlaybackState() == Player.STATE_ENDED) player.seekToDefaultPosition();
        player.play();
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

    void release() {
        player.release();
    }
}

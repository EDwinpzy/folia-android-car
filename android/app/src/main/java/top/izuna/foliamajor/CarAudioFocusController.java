package top.izuna.foliamajor;

import android.media.AudioManager;

/**
 * Manages navigation / call audio focus transitions for car playback without ever resuming
 * music that the driver had manually paused.
 */
final class CarAudioFocusController {
    enum Mode {
        SYSTEM,
        DUCK,
        PAUSE;

        static Mode fromWire(String value) {
            if ("duck".equals(value)) return DUCK;
            if ("pause".equals(value)) return PAUSE;
            return SYSTEM;
        }
    }

    interface Sink {
        boolean isPlayingOrWillPlay();
        void pausePlayback();
        void resumePlayback();
        void setVolume(float volume);
    }

    static final float NORMAL_VOLUME = 1.0f;
    static final float DUCK_VOLUME = 0.25f;

    private final Sink sink;
    private Mode mode = Mode.SYSTEM;
    private boolean resumeOnGain = false;
    private boolean ducked = false;

    CarAudioFocusController(Sink sink) {
        this.sink = sink;
    }

    void setMode(Mode nextMode) {
        mode = nextMode == null ? Mode.SYSTEM : nextMode;
        if (mode == Mode.SYSTEM && ducked) {
            ducked = false;
            sink.setVolume(NORMAL_VOLUME);
        }
    }

    Mode mode() {
        return mode;
    }

    boolean usesCustomFocus() {
        return mode != Mode.SYSTEM;
    }

    void onUserPlay() {
        resumeOnGain = false;
        if (ducked) {
            ducked = false;
            sink.setVolume(NORMAL_VOLUME);
        }
    }

    void onUserPause() {
        resumeOnGain = false;
        if (ducked) {
            ducked = false;
            sink.setVolume(NORMAL_VOLUME);
        }
    }

    void onFocusChange(int focusChange) {
        if (mode == Mode.SYSTEM) return;
        switch (focusChange) {
            case AudioManager.AUDIOFOCUS_LOSS:
                resumeOnGain = false;
                clearDuck();
                sink.pausePlayback();
                break;
            case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT:
                if (sink.isPlayingOrWillPlay()) {
                    resumeOnGain = true;
                    sink.pausePlayback();
                }
                break;
            case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK:
                if (mode == Mode.PAUSE) {
                    if (sink.isPlayingOrWillPlay()) {
                        resumeOnGain = true;
                        sink.pausePlayback();
                    }
                } else if (sink.isPlayingOrWillPlay()) {
                    ducked = true;
                    sink.setVolume(DUCK_VOLUME);
                }
                break;
            case AudioManager.AUDIOFOCUS_GAIN:
                clearDuck();
                if (resumeOnGain) {
                    resumeOnGain = false;
                    sink.resumePlayback();
                }
                break;
            default:
                break;
        }
    }

    private void clearDuck() {
        if (ducked) {
            ducked = false;
            sink.setVolume(NORMAL_VOLUME);
        }
    }
}

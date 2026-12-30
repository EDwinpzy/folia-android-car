package top.izuna.foliamajor;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.media.AudioManager;

import org.junit.Test;

public class CarAudioFocusControllerTest {
    private static final class FakeSink implements CarAudioFocusController.Sink {
        boolean playing = false;
        float volume = 1.0f;
        int pauses = 0;
        int resumes = 0;

        @Override
        public boolean isPlayingOrWillPlay() {
            return playing;
        }

        @Override
        public void pausePlayback() {
            playing = false;
            pauses++;
        }

        @Override
        public void resumePlayback() {
            playing = true;
            resumes++;
        }

        @Override
        public void setVolume(float volume) {
            this.volume = volume;
        }
    }

    @Test
    public void duckModeLowersAndRestoresVolumeDuringNavigationPrompt() {
        FakeSink sink = new FakeSink();
        sink.playing = true;
        CarAudioFocusController controller = new CarAudioFocusController(sink);
        controller.setMode(CarAudioFocusController.Mode.DUCK);

        controller.onFocusChange(AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK);
        assertTrue(sink.playing);
        assertEquals(CarAudioFocusController.DUCK_VOLUME, sink.volume, 1e-4f);

        controller.onFocusChange(AudioManager.AUDIOFOCUS_GAIN);
        assertTrue(sink.playing);
        assertEquals(CarAudioFocusController.NORMAL_VOLUME, sink.volume, 1e-4f);
    }

    @Test
    public void pauseModePausesForNavigationAndResumesOnlyWhenWasPlaying() {
        FakeSink sink = new FakeSink();
        sink.playing = true;
        CarAudioFocusController controller = new CarAudioFocusController(sink);
        controller.setMode(CarAudioFocusController.Mode.PAUSE);

        controller.onFocusChange(AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK);
        assertFalse(sink.playing);
        assertEquals(1, sink.pauses);

        controller.onFocusChange(AudioManager.AUDIOFOCUS_GAIN);
        assertTrue(sink.playing);
        assertEquals(1, sink.resumes);
    }

    @Test
    public void neverResumesWhenDriverManuallyPausedBeforeOrDuringNavigation() {
        FakeSink sink = new FakeSink();
        sink.playing = false;
        CarAudioFocusController controller = new CarAudioFocusController(sink);
        controller.setMode(CarAudioFocusController.Mode.PAUSE);

        // Already paused before navigation prompt.
        controller.onFocusChange(AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK);
        controller.onFocusChange(AudioManager.AUDIOFOCUS_GAIN);
        assertFalse(sink.playing);
        assertEquals(0, sink.resumes);

        // Playing when prompt starts, then driver explicitly pauses during prompt.
        sink.playing = true;
        controller.onFocusChange(AudioManager.AUDIOFOCUS_LOSS_TRANSIENT);
        assertFalse(sink.playing);
        controller.onUserPause();
        controller.onFocusChange(AudioManager.AUDIOFOCUS_GAIN);
        assertFalse(sink.playing);
        assertEquals(0, sink.resumes);
    }

    @Test
    public void permanentFocusLossDoesNotAutoResumeLater() {
        FakeSink sink = new FakeSink();
        sink.playing = true;
        CarAudioFocusController controller = new CarAudioFocusController(sink);
        controller.setMode(CarAudioFocusController.Mode.DUCK);

        controller.onFocusChange(AudioManager.AUDIOFOCUS_LOSS);
        assertFalse(sink.playing);
        controller.onFocusChange(AudioManager.AUDIOFOCUS_GAIN);
        assertFalse(sink.playing);
    }
}

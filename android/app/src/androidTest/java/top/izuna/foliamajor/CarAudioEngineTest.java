package top.izuna.foliamajor;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.content.Context;
import android.content.Intent;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.session.MediaController;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.os.Build;
import android.os.SystemClock;

import androidx.core.content.ContextCompat;
import androidx.lifecycle.Lifecycle;
import androidx.media3.common.Player;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import org.junit.Assume;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.BooleanSupplier;

@RunWith(AndroidJUnit4.class)
public class CarAudioEngineTest {
    @Test public void preparesPlaysSeeksAndReplacesLocalAudio() throws IOException {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        File first = silentClip(context, 8);
        File second = silentClip(context, 6);
        AtomicReference<CarAudioEngine> engine = new AtomicReference<>();
        try (ActivityScenario<CarActivity> scenario = ActivityScenario.launch(CarActivity.class)) {
            try {
                scenario.onActivity(activity -> {
                    CarAudioEngine audio = new CarAudioEngine(activity, new Player.Listener() {});
                    engine.set(audio);
                    audio.load(Uri.fromFile(first), "first", 2000L, false);
                });
                await(() -> engine.get().player().getPlaybackState() == Player.STATE_READY);
                onMain(() -> {
                    assertTrue(Math.abs(engine.get().player().getCurrentPosition() - 2000L) <= 150L);
                    engine.get().play();
                });
                await(() -> engine.get().player().isPlaying());
                onMain(() -> {
                    engine.get().pause();
                    engine.get().seekTo(5000L);
                    assertTrue(!engine.get().player().isPlaying());
                });
                await(() -> Math.abs(engine.get().player().getCurrentPosition() - 5000L) <= 150L);
                onMain(() -> engine.get().load(Uri.fromFile(second), "second", 0L, true));
                await(() -> engine.get().player().isPlaying());
                onMain(() -> {
                    Player player = engine.get().player();
                    assertNotNull(player.getCurrentMediaItem());
                    assertEquals("second", player.getCurrentMediaItem().mediaId);
                    assertTrue(player.getCurrentPosition() < 1500L);
                    engine.get().reset();
                    assertNull(player.getCurrentMediaItem());
                });
            } finally {
                if (engine.get() != null) onMain(() -> engine.get().release());
            }
        } finally {
            first.delete();
            second.delete();
        }
    }

    @Test public void resumesAfterTransientFocusUnlessPausedByTheUser() throws IOException {
        Assume.assumeTrue(Build.VERSION.SDK_INT >= Build.VERSION_CODES.O);
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        AudioManager manager = context.getSystemService(AudioManager.class);
        AudioFocusRequest interruption = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
            .setOnAudioFocusChangeListener(change -> {})
            .build();
        File file = silentClip(context, 40);
        AtomicReference<CarAudioEngine> engine = new AtomicReference<>();
        try (ActivityScenario<CarActivity> scenario = ActivityScenario.launch(CarActivity.class)) {
            try {
                scenario.onActivity(activity -> {
                    CarAudioEngine audio = new CarAudioEngine(activity, new Player.Listener() {});
                    engine.set(audio);
                    audio.load(Uri.fromFile(file), "focus", 1000L, true);
                });
                await(() -> engine.get().player().isPlaying());
                onMain(() -> assertEquals(AudioManager.AUDIOFOCUS_REQUEST_GRANTED,
                    manager.requestAudioFocus(interruption)));
                await(() -> !engine.get().player().isPlaying());
                onMain(() -> manager.abandonAudioFocusRequest(interruption));
                await(() -> engine.get().player().isPlaying());
                onMain(() -> assertEquals(AudioManager.AUDIOFOCUS_REQUEST_GRANTED,
                    manager.requestAudioFocus(interruption)));
                await(() -> !engine.get().player().isPlaying());
                onMain(() -> {
                    engine.get().pause();
                    manager.abandonAudioFocusRequest(interruption);
                });
                // Run the gain callback through the main message queue before checking intent.
                InstrumentationRegistry.getInstrumentation().waitForIdleSync();
                onMain(() -> {
                    assertTrue(!engine.get().player().getPlayWhenReady());
                    assertTrue(!engine.get().player().isPlaying());
                });
            } finally {
                onMain(() -> {
                    manager.abandonAudioFocusRequest(interruption);
                    if (engine.get() != null) engine.get().release();
                });
            }
        } finally {
            file.delete();
        }
    }

    @Test public void foregroundServiceKeepsPlayingAndHonorsSessionControlsInBackground() throws IOException {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        File file = silentClip(context, 30);
        Intent start = new Intent(context, FoliaPlaybackService.class)
            .putExtra("launchTarget", "car")
            .putExtra("songKey", "local:service-test")
            .putExtra("title", "Native service test");
        AtomicReference<MediaController> controller = new AtomicReference<>();
        try (ActivityScenario<CarActivity> scenario = ActivityScenario.launch(CarActivity.class)) {
            scenario.onActivity(activity -> {
                // This test owns the service metadata, so disconnect the normal WebView bridge.
                activity.getBridge().getWebView().stopLoading();
                activity.getBridge().getWebView().loadUrl("about:blank");
            });
            SystemClock.sleep(500L);
            scenario.onActivity(activity -> ContextCompat.startForegroundService(activity,
                FoliaPlaybackService.internalPlaybackUpdate(start)));
            await(() -> FoliaPlaybackService.foregroundInstance() != null);
            onMain(() -> {
                FoliaPlaybackService service = FoliaPlaybackService.foregroundInstance();
                // A nonempty key may now arrive before its metadata. Replacing it must retire the old request.
                assertTrue(!service.loadCarAudio(Uri.fromFile(file), "", "empty", 0L, true));
                assertTrue(service.loadCarAudio(Uri.fromFile(file), "local:before-metadata", "test1", 0L, false));
                assertNotNull(service.carAudioPlayer("test1"));
                assertTrue(service.loadCarAudio(Uri.fromFile(file), "local:service-test", "test2", 1000L, true));
                assertNull(service.carAudioPlayer("test1"));
                controller.set(new MediaController(context, service.getSessionToken()));
            });
            await(() -> mediaState(controller, PlaybackState.STATE_PLAYING));
            scenario.moveToState(Lifecycle.State.CREATED);
            await(() -> mediaState(controller, PlaybackState.STATE_PLAYING));
            onMain(() -> controller.get().getTransportControls().pause());
            await(() -> mediaState(controller, PlaybackState.STATE_PAUSED));
            onMain(() -> controller.get().getTransportControls().seekTo(7000L));
            await(() -> Math.abs(controller.get().getPlaybackState().getPosition() - 7000L) <= 150L);
            onMain(() -> controller.get().getTransportControls().play());
            await(() -> mediaState(controller, PlaybackState.STATE_PLAYING));
            onMain(FoliaPlaybackService::releaseCarAudioAfterRendererLoss);
            await(() -> mediaState(controller, PlaybackState.STATE_PAUSED));
            onMain(() -> assertNull(FoliaPlaybackService.foregroundInstance().carAudioPlayer("test2")));
        } finally {
            context.stopService(start);
            file.delete();
            await(() -> FoliaPlaybackService.foregroundInstance() == null);
        }
    }

    @Test public void corruptAudioReportsErrorAndCanBeReplaced() throws IOException {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        File broken = File.createTempFile("car-broken-", ".mp3", context.getCacheDir());
        File valid = silentClip(context, 10);
        AtomicReference<CarAudioEngine> engine = new AtomicReference<>();
        try {
            try (FileOutputStream out = new FileOutputStream(broken)) {
                out.write(new byte[65536]);
            }
            onMain(() -> {
                CarAudioEngine audio = new CarAudioEngine(context, new Player.Listener() {});
                engine.set(audio);
                audio.load(Uri.fromFile(broken), "broken", 0L, false);
            });
            await(() -> engine.get().player().getPlayerError() != null);
            onMain(() -> engine.get().load(Uri.fromFile(valid), "valid", 1000L, false));
            await(() -> engine.get().player().getPlaybackState() == Player.STATE_READY);
            onMain(() -> {
                Player player = engine.get().player();
                assertNull(player.getPlayerError());
                assertTrue(Math.abs(player.getCurrentPosition() - 1000L) <= 150L);
            });
        } finally {
            if (engine.get() != null) onMain(() -> engine.get().release());
            broken.delete();
            valid.delete();
        }
    }

    private static boolean mediaState(AtomicReference<MediaController> controller, int expected) {
        PlaybackState state = controller.get().getPlaybackState();
        return state != null && state.getState() == expected;
    }

    private static void onMain(Runnable work) {
        InstrumentationRegistry.getInstrumentation().runOnMainSync(work);
    }

    private static void await(BooleanSupplier condition) {
        AtomicReference<Boolean> done = new AtomicReference<>(false);
        for (int attempt = 0; attempt < 80; attempt++) {
            onMain(() -> done.set(condition.getAsBoolean()));
            if (done.get()) return;
            SystemClock.sleep(100);
        }
        assertTrue("Playback condition timed out", done.get());
    }

    private static File silentClip(Context context, int seconds) throws IOException {
        int sampleRate = 8000;
        byte[] samples = new byte[sampleRate * 2 * seconds];
        ByteBuffer header = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN);
        header.putInt(0x46464952).putInt(36 + samples.length);
        header.putInt(0x45564157).putInt(0x20746d66).putInt(16);
        header.putShort((short) 1).putShort((short) 1);
        header.putInt(sampleRate).putInt(sampleRate * 2);
        header.putShort((short) 2).putShort((short) 16);
        header.putInt(0x61746164).putInt(samples.length);
        File file = File.createTempFile("car-media3-", ".wav", context.getCacheDir());
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write(header.array());
            out.write(samples);
        }
        return file;
    }
}

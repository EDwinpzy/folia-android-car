package top.izuna.foliamajor;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.media.MediaMetadata;
import android.media.browse.MediaBrowser;
import android.media.session.MediaController;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.SystemClock;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.filters.SdkSuppress;
import androidx.test.platform.app.InstrumentationRegistry;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.Assume;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

/** Exercises the Android MediaBrowser binding without launching the WebView to supply rows. */
@RunWith(AndroidJUnit4.class)
@SdkSuppress(minSdkVersion = 28)
public class CarMediaCatalogTest {
    @Test public void coldBrowserProvidesResumeAndBothMusicLaunchIntents() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        for (android.content.Intent intent : new android.content.Intent[] {
            new android.content.Intent(android.content.Intent.ACTION_MAIN)
                .addCategory(android.content.Intent.CATEGORY_APP_MUSIC),
            new android.content.Intent("android.intent.action.MUSIC_PLAYER")
        }) {
            assertEquals(new ComponentName(context, EntryActivity.class),
                intent.setPackage(context.getPackageName()).resolveActivity(context.getPackageManager()));
        }
        try (BrowserClient client = new BrowserClient(context)) {
            assertTrue(client.children(client.root()).stream().anyMatch(item ->
                "car-resume".equals(item.getMediaId()) && item.isPlayable()));
            MediaController controller = new MediaController(context, client.token());
            assertTrue((controller.getPlaybackState().getActions() & PlaybackState.ACTION_PLAY) != 0);
        }
    }

    @Test public void browsesLibraryAndKeepsIdsStableWhenRowsMove() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        SharedPreferences preferences = context.getSharedPreferences("folia_car_media_catalog", Context.MODE_PRIVATE);
        String previous = preferences.getString("snapshot", null);
        publish(context, new JSONObject("{"
            + "\"liked\":[{\"key\":\"online:test:1\",\"title\":\"Liked\"}],"
            + "\"recent\":[{\"key\":\"local:2\",\"title\":\"Recent\"}],"
            + "\"local\":[{\"key\":\"local:1\",\"title\":\"First\"},{\"key\":\"local:2\",\"title\":\"Second\"}]}"));
        try (BrowserClient client = new BrowserClient(context)) {
            assertEquals(1, new JSONObject(preferences.getString("snapshot", "{}")).length());
            String root = client.root();
            List<MediaBrowser.MediaItem> folders = client.children(root);
            for (String folder : new String[] { "queue", "car-library:liked", "car-library:recent", "car-library:local" }) {
                assertTrue(folders.stream().anyMatch(item -> folder.equals(item.getMediaId()) && item.isBrowsable()));
            }
            assertEquals("Liked", client.children("car-library:liked").get(0).getDescription().getTitle());
            assertEquals("Recent", client.children("car-library:recent").get(0).getDescription().getTitle());
            List<MediaBrowser.MediaItem> local = client.children("car-library:local");
            assertEquals(2, local.size());
            assertTrue(local.get(1).isPlayable());
            String selectedId = local.get(1).getMediaId();

            publish(context, new JSONObject(
                "{\"local\":[{\"key\":\"local:2\",\"title\":\"Second\"}]}"));
            List<MediaBrowser.MediaItem> refreshed = client.children("car-library:local");
            assertEquals(1, refreshed.size());
            assertEquals(selectedId, refreshed.get(0).getMediaId());
            assertEquals(1, client.children("car-library:liked").size());
            onMain(() -> CarMediaCatalog.get(context).clearSessionGroups());
            assertTrue(client.children("car-library:liked").isEmpty());
            assertTrue(client.children("car-library:recent").isEmpty());
        } finally {
            JSONObject restore = new JSONObject(previous == null ? "{}" : previous);
            restore.put("liked", new JSONArray());
            restore.put("recent", new JSONArray());
            if (!restore.has("local")) restore.put("local", new JSONArray());
            publish(context, restore);
            preferences.edit().putString("snapshot", previous).apply();
        }
    }

    @Test public void playsPreviouslyImportedTrackFromColdBrowser() throws Exception {
        String title = InstrumentationRegistry.getArguments().getString("carCatalogTrack");
        Assume.assumeTrue("Requires an imported local song and a persisted snapshot", title != null);
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        try (BrowserClient client = new BrowserClient(context)) {
            MediaBrowser.MediaItem selection = client.children("car-library:local").stream()
                .filter(item -> title.contentEquals(item.getDescription().getTitle()))
                .findFirst().orElseThrow(() -> new AssertionError("Missing cached local song: " + title));
            MediaController controller = new MediaController(context, client.token());
            assertNotNull(controller.getPlaybackState());
            assertEquals(PlaybackState.STATE_NONE, controller.getPlaybackState().getState());
            assertTrue((controller.getPlaybackState().getActions() & PlaybackState.ACTION_PLAY_FROM_MEDIA_ID) != 0);
            controller.getTransportControls().playFromMediaId(selection.getMediaId(), null);
            long deadline = SystemClock.elapsedRealtime() + 30_000;
            do {
                MediaMetadata metadata = controller.getMetadata();
                PlaybackState state = controller.getPlaybackState();
                if (metadata != null && title.equals(metadata.getString(MediaMetadata.METADATA_KEY_TITLE))
                    && state != null && state.getState() == PlaybackState.STATE_PLAYING) return;
                SystemClock.sleep(100);
            } while (SystemClock.elapsedRealtime() < deadline);
            throw new AssertionError("Cold media-browser selection did not play " + title);
        }
    }

    private static void onMain(Runnable callback) {
        InstrumentationRegistry.getInstrumentation().runOnMainSync(callback);
    }

    private static void publish(Context context, JSONObject snapshot) {
        onMain(() -> {
            try {
                CarMediaCatalog.get(context).publish(snapshot);
            } catch (JSONException error) {
                throw new AssertionError(error);
            }
        });
    }

    private static final class BrowserClient implements AutoCloseable {
        private final CompletableFuture<MediaBrowser> connected = new CompletableFuture<>();
        private MediaBrowser browser;

        BrowserClient(Context context) {
            onMain(() -> {
                browser = new MediaBrowser(context, new ComponentName(context, FoliaPlaybackService.class),
                    new MediaBrowser.ConnectionCallback() {
                        @Override public void onConnected() {
                            connected.complete(browser);
                        }

                        @Override public void onConnectionFailed() {
                            connected.completeExceptionally(new AssertionError("Media browser connection failed"));
                        }
                    }, null);
                browser.connect();
            });
        }

        String root() throws Exception {
            return connected.get(5, TimeUnit.SECONDS).getRoot();
        }

        MediaSession.Token token() throws Exception {
            return connected.get(5, TimeUnit.SECONDS).getSessionToken();
        }

        List<MediaBrowser.MediaItem> children(String folder) throws Exception {
            assertNotNull(connected.get(5, TimeUnit.SECONDS));
            CompletableFuture<List<MediaBrowser.MediaItem>> result = new CompletableFuture<>();
            onMain(() -> browser.subscribe(folder, new MediaBrowser.SubscriptionCallback() {
                @Override public void onChildrenLoaded(String parentId, List<MediaBrowser.MediaItem> children) {
                    result.complete(children);
                }

                @Override public void onError(String parentId) {
                    result.completeExceptionally(new AssertionError("Could not load " + parentId));
                }
            }));
            try {
                return result.get(5, TimeUnit.SECONDS);
            } finally {
                onMain(() -> browser.unsubscribe(folder));
            }
        }

        @Override public void close() {
            onMain(browser::disconnect);
        }
    }
}

package top.izuna.foliamajor;

import android.content.Context;
import android.content.SharedPreferences;
import android.media.MediaDescription;
import android.media.browse.MediaBrowser;
import android.media.session.MediaSessionManager;
import android.os.Build;
import android.os.Process;
import android.service.media.MediaBrowserService;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Shares bounded, metadata-only car library snapshots with trusted media browsers. */
final class CarMediaCatalog {
    static final String PREFIX = "car-library:";
    private static final String SNAPSHOT = "snapshot";
    private static final int MAX_TRACKS = 100;
    private static CarMediaCatalog instance;
    private static final Group LIKED = new Group("liked", R.string.shortcut_liked);
    private static final Group RECENT = new Group("recent", R.string.car_catalog_recent);
    private static final Group LOCAL = new Group("local", R.string.car_catalog_local);
    private static final Group[] GROUPS = { LIKED, RECENT, LOCAL };

    private final Context context;
    private final SharedPreferences preferences;
    private final Map<String, List<Track>> tracks = new LinkedHashMap<>();
    private Runnable changed;

    private CarMediaCatalog(Context context) {
        this.context = context;
        preferences = context.getSharedPreferences("folia_car_media_catalog", Context.MODE_PRIVATE);
        try {
            JSONArray local = new JSONObject(preferences.getString(SNAPSHOT, "{}")).optJSONArray("local");
            if (local != null) setTracks(LOCAL, local);
        } catch (JSONException ignored) {
            // A malformed cache is rebuilt from the current library.
        }
    }

    // The service and bridge access catalog state on the Android main thread.
    static CarMediaCatalog get(Context context) {
        if (instance == null) instance = new CarMediaCatalog(context.getApplicationContext());
        return instance;
    }

    void publish(JSONObject snapshot) throws JSONException {
        Map<Group, JSONArray> updated = new LinkedHashMap<>();
        for (Group group : GROUPS) {
            JSONArray rows = snapshot.optJSONArray(group.name);
            if (rows == null) continue;
            JSONArray cleaned = new JSONArray();
            for (int i = 0; i < Math.min(rows.length(), MAX_TRACKS); i++) {
                JSONObject row = rows.optJSONObject(i);
                if (row == null) continue;
                String key = row.optString("key");
                String title = boundedText(row, "title");
                if (key.isEmpty() || key.length() > 1024 || title.isEmpty()) continue;
                cleaned.put(new JSONObject()
                    .put("key", key)
                    .put("title", title)
                    .put("artist", boundedText(row, "artist")));
            }
            updated.put(group, cleaned);
        }
        for (Map.Entry<Group, JSONArray> entry : updated.entrySet()) {
            Group group = entry.getKey();
            JSONArray rows = entry.getValue();
            setTracks(group, rows);
            if (group == LOCAL) {
                String saved = new JSONObject().put("local", rows).toString();
                preferences.edit().putString(SNAPSHOT, saved).apply();
            }
        }
        if (changed != null) changed.run();
    }

    private static String boundedText(JSONObject row, String key) {
        String value = row.optString(key).trim();
        return value.substring(0, Math.min(value.length(), 160));
    }

    void observe(Runnable listener) {
        changed = listener;
    }

    void stopObserving(Runnable listener) {
        if (changed == listener) changed = null;
    }

    private void setTracks(Group group, JSONArray rows) {
        List<Track> children = new ArrayList<>();
        for (int i = 0; i < Math.min(rows.length(), MAX_TRACKS); i++) {
            JSONObject row = rows.optJSONObject(i);
            if (row == null) continue;
            String key = row.optString("key");
            String id = group.id + ":" + UUID.nameUUIDFromBytes(key.getBytes(StandardCharsets.UTF_8));
            children.add(new Track(id, group.name, key, row));
        }
        tracks.put(group.id, children);
    }

    void clearSessionGroups() {
        tracks.remove(LIKED.id);
        tracks.remove(RECENT.id);
        if (changed != null) changed.run();
    }

    static boolean isTrusted(Context context, MediaSessionManager.RemoteUserInfo caller) {
        if (Build.VERSION.SDK_INT < 28 || caller == null) return false;
        MediaSessionManager manager = context.getSystemService(MediaSessionManager.class);
        return caller.getUid() == Process.myUid()
            || (manager != null && manager.isTrustedForMediaControl(caller));
    }

    void appendFolders(List<MediaBrowser.MediaItem> root) {
        for (Group group : GROUPS) {
            List<Track> children = tracks.get(group.id);
            if (children == null || children.isEmpty()) continue;
            root.add(new MediaBrowser.MediaItem(new MediaDescription.Builder()
                .setMediaId(group.id)
                .setTitle(context.getString(group.title))
                .build(), MediaBrowser.MediaItem.FLAG_BROWSABLE));
        }
    }

    List<MediaBrowser.MediaItem> children(String parentId) {
        List<Track> children = tracks.get(parentId);
        if (children == null) return Collections.emptyList();
        List<MediaBrowser.MediaItem> result = new ArrayList<>();
        for (Track track : children) result.add(track.item);
        return result;
    }

    void notifyFolders(MediaBrowserService service) {
        for (Group group : GROUPS) service.notifyChildrenChanged(group.id);
    }

    long offerSelection(String mediaId) {
        int separator = mediaId.lastIndexOf(':');
        List<Track> children = tracks.get(mediaId.substring(0, separator));
        if (children == null) return 0L;
        for (Track track : children) {
            if (!mediaId.equals(track.item.getMediaId())) continue;
            return FoliaNativePlugin.offerCarCatalogSelection(track.group, track.key);
        }
        return 0L;
    }

    private static final class Group {
        final String name;
        final String id;
        final int title;

        Group(String name, int title) {
            this.name = name;
            this.id = PREFIX + name;
            this.title = title;
        }
    }

    private static final class Track {
        final String group;
        final String key;
        final MediaBrowser.MediaItem item;

        Track(String id, String group, String key, JSONObject row) {
            this.group = group;
            this.key = key;
            item = new MediaBrowser.MediaItem(new MediaDescription.Builder()
                .setMediaId(id)
                .setTitle(row.optString("title"))
                .setSubtitle(row.optString("artist"))
                .build(), MediaBrowser.MediaItem.FLAG_PLAYABLE);
        }
    }
}

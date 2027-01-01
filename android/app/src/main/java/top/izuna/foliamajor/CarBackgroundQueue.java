package top.izuna.foliamajor;

import android.net.Uri;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

// A bounded window of already resolved sources for use only while the car page is gone.
final class CarBackgroundQueue {
    private final JSONArray items;
    private final int index;
    private final boolean repeat;
    private final boolean wrap;

    private CarBackgroundQueue(JSONArray items, int index, boolean repeat, boolean wrap) {
        this.items = items;
        this.index = index;
        this.repeat = repeat;
        this.wrap = wrap;
    }

    static CarBackgroundQueue fromBridge(LocalAudioServer server, JSONArray rows, int index,
                                         boolean repeat, boolean wrap, String key, String source) {
        if (rows == null || rows.length() > 16 || index < 0 || index >= rows.length()) return null;
        JSONArray items = new JSONArray();
        try {
            for (int i = 0; i < rows.length(); i++) {
                JSONObject row = rows.getJSONObject(i);
                String resolved = i == index ? source : server.recoverySource(Uri.parse(row.optString("url")));
                items.put(new JSONObject().put("source", resolved).put("key", row.getString("songKey"))
                    .put("title", row.optString("title")).put("artist", row.optString("artist"))
                    .put("album", row.optString("album")).put("duration", row.optLong("duration")));
            }
            return key.equals(items.getJSONObject(index).getString("key"))
                ? new CarBackgroundQueue(items, index, repeat, wrap) : null;
        } catch (JSONException invalid) {
            return null;
        }
    }

    JSONObject current() {
        return items.optJSONObject(index);
    }

    // Rebuilding the page loses its in-memory prefetch. Retain matching sources in this session only.
    void retainPrepared(CarBackgroundQueue previous) {
        if (previous == null) return;
        for (int i = 0; i < items.length(); i++) {
            JSONObject row = items.optJSONObject(i);
            if (row == null || i == index || row.has("source")) continue;
            for (int j = 0; j < previous.items.length(); j++) {
                JSONObject old = previous.items.optJSONObject(j);
                if (old == null || !old.has("source") || !row.optString("key").equals(old.optString("key"))) continue;
                try {
                    row.put("source", old.optString("source"));
                } catch (JSONException invalid) {
                    return;
                }
                break;
            }
        }
    }

    CarBackgroundQueue step(int direction, boolean ended) {
        int next = ended && repeat ? index : index + direction;
        if (wrap) next = (next + items.length()) % items.length();
        JSONObject item = items.optJSONObject(next);
        if (item == null || item.optString("source").isEmpty()) return null;
        return new CarBackgroundQueue(items, next, repeat, wrap);
    }

    String encode() {
        return new JSONArray().put(items).put(index).put(repeat).put(wrap).toString();
    }

    static CarBackgroundQueue decode(String value, String key) {
        if (value.isEmpty()) return null;
        try {
            JSONArray data = new JSONArray(value);
            CarBackgroundQueue queue = new CarBackgroundQueue(data.getJSONArray(0), data.getInt(1),
                data.getBoolean(2), data.getBoolean(3));
            return queue.current() != null && key.equals(queue.current().optString("key")) ? queue : null;
        } catch (JSONException invalid) {
            return null;
        }
    }
}

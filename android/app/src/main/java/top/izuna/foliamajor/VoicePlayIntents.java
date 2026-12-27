package top.izuna.foliamajor;

import android.app.SearchManager;
import android.content.Intent;
import android.os.Bundle;
import android.provider.MediaStore;

import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/** Standard and app-specific media-search intents accepted from voice assistants and helpers. */
final class VoicePlayIntents {
    static final String ACTION_VOICE_PLAY = "top.izuna.foliamajor.action.VOICE_PLAY";
    static final String ACTION_VOICE_COMMAND_V1 =
        "top.izuna.foliamajor.action.VOICE_COMMAND_V1";
    static final String EXTRA_QUERY = "query";
    static final String EXTRA_OPERATION = "operation";
    static final String EXTRA_ENTRY = "entry";
    static final String OPERATION_PLAY_ENTRY = "PLAY_ENTRY";
    private static final int MAX_QUERY_LENGTH = 80;
    private static final Set<String> MUSIC_ENTRIES = new HashSet<>(Arrays.asList(
        "music.resume",
        "music.liked",
        "music.personal_fm",
        "music.daily_recommendations",
        "music.local",
        "music.recent",
        "music.cloud",
        "music.playlist",
        "music.album",
        "music.radio"
    ));
    private static final Set<String> NAMED_MUSIC_ENTRIES = new HashSet<>(Arrays.asList(
        "music.playlist",
        "music.album",
        "music.radio"
    ));

    static final class Request {
        final String query;
        final String entry;

        private Request(String query, String entry) {
            this.query = query;
            this.entry = entry;
        }

        static Request query(String query) {
            return new Request(query, null);
        }

        static Request entry(String entry, String query) {
            return new Request(query, entry);
        }

        void offer() {
            if (entry != null) {
                FoliaNativePlugin.offerVoiceEntryRequest(entry, query);
            } else if (query == null) {
                FoliaNativePlugin.offerVoiceResumeRequest();
            } else {
                FoliaNativePlugin.offerVoicePlayRequest(query);
            }
        }
    }

    static Request readRequest(Intent intent) {
        if (intent == null) return null;
        String action = intent.getAction();
        if (ACTION_VOICE_COMMAND_V1.equals(action)) {
            String operation = normalizeOperation(intent.getStringExtra(EXTRA_OPERATION));
            if (!OPERATION_PLAY_ENTRY.equals(operation)) return null;
            String entry = normalizeEntry(intent.getStringExtra(EXTRA_ENTRY));
            if (entry == null) return null;
            String query = normalize(intent.getStringExtra(EXTRA_QUERY));
            if (NAMED_MUSIC_ENTRIES.contains(entry) && query == null) return null;
            return Request.entry(entry, query);
        }
        if (ACTION_VOICE_PLAY.equals(action)
            || MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH.equals(action)
            || MediaStore.INTENT_ACTION_MEDIA_SEARCH.equals(action)) {
            return readSearch(intent.getStringExtra(SearchManager.QUERY), intent.getExtras());
        }
        return null;
    }

    /** Some assistants send structured media fields with an empty search string. */
    static Request readSearch(String query, Bundle extras) {
        String text = normalize(query);
        if (extras == null) return Request.query(text);
        String focus = extras.getString(MediaStore.EXTRA_MEDIA_FOCUS);
        String playlist = field(extras, MediaStore.EXTRA_MEDIA_PLAYLIST);
        String album = field(extras, MediaStore.EXTRA_MEDIA_ALBUM);
        if (playlist != null && MediaStore.Audio.Playlists.ENTRY_CONTENT_TYPE.equals(focus)) {
            return Request.entry("music.playlist", playlist);
        }
        if (album != null && MediaStore.Audio.Albums.ENTRY_CONTENT_TYPE.equals(focus)
            && (text == null || album.equalsIgnoreCase(text))) {
            return Request.entry("music.album", album);
        }
        if (text != null) return Request.query(text);
        String title = field(extras, MediaStore.EXTRA_MEDIA_TITLE);
        String artist = field(extras, MediaStore.EXTRA_MEDIA_ARTIST);
        if (title != null) {
            return Request.query(artist == null ? title : normalize(title + " " + artist));
        }
        if (playlist != null) return Request.entry("music.playlist", playlist);
        if (artist != null && MediaStore.Audio.Artists.ENTRY_CONTENT_TYPE.equals(focus)) {
            return Request.query(artist);
        }
        if (album != null) return Request.entry("music.album", album);
        String radio = field(extras, MediaStore.EXTRA_MEDIA_RADIO_CHANNEL);
        if (radio != null) return Request.entry("music.radio", radio);
        if (artist != null) return Request.query(artist);
        String fallback = field(extras, Intent.EXTRA_TEXT);
        return Request.query(fallback != null ? fallback : field(extras, MediaStore.EXTRA_MEDIA_GENRE));
    }

    private static String field(Bundle extras, String key) {
        CharSequence value = extras.getCharSequence(key);
        return value == null ? null : normalize(value.toString());
    }

    /** Interpret a few exact spoken destinations, leaving song titles to the existing Omni search. */
    static Request readSpeech(String query) {
        switch (query.toLowerCase(java.util.Locale.ROOT)) {
            case "":
            case "音乐":
            case "继续播放":
            case "恢复播放":
            case "play":
            case "music":
            case "resume":
                return Request.query(null);
            case "我喜欢的音乐":
            case "我喜欢的歌":
            case "liked songs":
                return Request.entry("music.liked", null);
            case "私人电台":
            case "私人fm":
            case "私人 fm":
            case "personal fm":
                return Request.entry("music.personal_fm", null);
            case "每日推荐":
            case "daily recommendations":
                return Request.entry("music.daily_recommendations", null);
            case "本地音乐":
            case "local music":
                return Request.entry("music.local", null);
            case "最近播放":
            case "recently played":
                return Request.entry("music.recent", null);
            default:
                return Request.query(normalize(query));
        }
    }

    static String normalizeEntry(String entry) {
        if (entry == null) return null;
        String normalized = entry.trim().toLowerCase(java.util.Locale.ROOT);
        return MUSIC_ENTRIES.contains(normalized) ? normalized : null;
    }

    static String normalizeOperation(String operation) {
        if (operation == null) return null;
        String normalized = operation.trim().toUpperCase(java.util.Locale.ROOT);
        return OPERATION_PLAY_ENTRY.equals(normalized) ? normalized : null;
    }

    static String normalize(String query) {
        if (query == null) return null;
        String normalized = query.trim();
        if (normalized.isEmpty()) return null;
        return normalized.length() > MAX_QUERY_LENGTH
            ? normalized.substring(0, MAX_QUERY_LENGTH)
            : normalized;
    }

    static void clear(Intent intent) {
        if (intent == null) return;
        intent.removeExtra(EXTRA_QUERY);
        intent.removeExtra(EXTRA_OPERATION);
        intent.removeExtra(EXTRA_ENTRY);
        intent.removeExtra(SearchManager.QUERY);
        intent.removeExtra(Intent.EXTRA_TEXT);
        intent.removeExtra(MediaStore.EXTRA_MEDIA_FOCUS);
        intent.removeExtra(MediaStore.EXTRA_MEDIA_TITLE);
        intent.removeExtra(MediaStore.EXTRA_MEDIA_ARTIST);
        intent.removeExtra(MediaStore.EXTRA_MEDIA_ALBUM);
        intent.removeExtra(MediaStore.EXTRA_MEDIA_PLAYLIST);
        intent.removeExtra(MediaStore.EXTRA_MEDIA_RADIO_CHANNEL);
        intent.removeExtra(MediaStore.EXTRA_MEDIA_GENRE);
    }

    private VoicePlayIntents() {}
}

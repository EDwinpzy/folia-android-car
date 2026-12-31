package top.izuna.foliamajor;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.hardware.display.DisplayManager;
import android.os.Build;
import android.os.SystemClock;
import android.provider.Settings;
import android.view.KeyEvent;

import com.getcapacitor.JSObject;

import java.util.ArrayDeque;

// Main-thread car controls. Only fixed event names are retained, never queries or track details.
final class CarIntegration {
    private static final String[] OPTIONS = {"recovery", "keys", "metadata", "voice", "boot", "lyrics"};
    private static final ArrayDeque<String> events = new ArrayDeque<>();
    private static final CarControlPolicy buttons = new CarControlPolicy();
    private static boolean pendingBoot;

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("carIntegration", Context.MODE_PRIVATE);
    }

    static boolean enabled(Context context, String key) {
        if ("lyrics".equals(key)) return CarPresentationLyrics.approved(context);
        return prefs(context).getBoolean(key, !"boot".equals(key) && !"lyrics".equals(key));
    }

    static boolean set(Context context, String key, boolean value) {
        for (String option : OPTIONS) {
            if (!option.equals(key)) continue;
            if ("lyrics".equals(key)) {
                if (!value) CarPresentationLyrics.revoke();
                else if (!CarPresentationLyrics.approved(context)) return false;
            } else {
                prefs(context).edit().putBoolean(option, value).apply();
            }
            if ("boot".equals(key)) pendingBoot = false;
            FoliaPlaybackService service = FoliaPlaybackService.foregroundInstance();
            if (service != null) service.refreshCarOptions();
            return true;
        }
        return false;
    }

    static void note(String event) {
        if (events.size() == 16) events.removeFirst();
        events.addLast(SystemClock.elapsedRealtime() / 1000 + "s " + event);
    }

    static void launch(Context context, Intent intent) {
        boolean music = intent != null && (intent.hasCategory(Intent.CATEGORY_APP_MUSIC)
            || "android.intent.action.MUSIC_PLAYER".equals(intent.getAction()));
        boolean ordinary = intent != null && (Intent.ACTION_MAIN.equals(intent.getAction())
            || "android.intent.action.MUSIC_PLAYER".equals(intent.getAction()));
        note(music ? "open-music" : ordinary ? "launcher" : "external-open");
        int boot = Settings.Global.getInt(context.getContentResolver(), Settings.Global.BOOT_COUNT, -1);
        SharedPreferences settings = prefs(context);
        int previous = settings.getInt("lastBoot", -1);
        if (previous != boot) {
            settings.edit().putInt("lastBoot", boot).apply();
            pendingBoot = CarControlPolicy.resume(enabled(context, "boot"), previous, boot, ordinary);
        }
        if (!ordinary) pendingBoot = false;
    }

    static void cancelResumeOnStop(String action) {
        if ("pause".equals(action) || "stop".equals(action)) {
            pendingBoot = false;
            FoliaNativePlugin.cancelPendingResume();
        }
    }

    static boolean consumeBoot() {
        boolean resume = pendingBoot;
        pendingBoot = false;
        return resume;
    }

    static boolean accept(Context context, KeyEvent event, String source, String action) {
        if (event.getAction() != KeyEvent.ACTION_DOWN || event.getRepeatCount() != 0) return false;
        if (enabled(context, "keys")
            && !buttons.accept(event.getDeviceId(), event.getKeyCode(), event.getDownTime())) return false;
        note(source + action);
        return true;
    }

    // Only launch the implicit request if Android itself reports a chooser, never another player.
    static Intent musicChooser(Context context) {
        Intent intent = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_APP_MUSIC)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        ResolveInfo resolved = context.getPackageManager().resolveActivity(intent, PackageManager.MATCH_DEFAULT_ONLY);
        if (resolved == null || resolved.activityInfo == null
            || !"android".equals(resolved.activityInfo.packageName)
            || !resolved.activityInfo.name.endsWith(".ResolverActivity")) return null;
        return intent;
    }

    static JSObject snapshot(Context context) {
        JSObject result = new JSObject();
        for (String key : OPTIONS) result.put(key, enabled(context, key));
        Intent intent = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_APP_MUSIC);
        ResolveInfo resolved = context.getPackageManager().resolveActivity(intent, PackageManager.MATCH_DEFAULT_ONLY);
        boolean self = resolved != null && resolved.activityInfo != null
            && context.getPackageName().equals(resolved.activityInfo.packageName);
        DisplayManager displays = context.getSystemService(DisplayManager.class);
        FoliaPlaybackService service = FoliaPlaybackService.foregroundInstance();
        result.put("report", Build.MANUFACTURER + " " + Build.MODEL + " / Android " + Build.VERSION.RELEASE
            + "\nAPP_MUSIC=" + (self ? "Folia" : musicChooser(context) != null ? "chooser" : "other/unknown")
            + "\npresentationDisplays=" + (displays == null ? 0 :
                displays.getDisplays(DisplayManager.DISPLAY_CATEGORY_PRESENTATION).length)
            + "\n" + (service == null ? "foregroundPlayback=false" : service.carStatus())
            + "\n" + android.text.TextUtils.join("\n", events));
        return result;
    }
}

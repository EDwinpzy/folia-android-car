package top.izuna.foliamajor;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

// Receives system boot broadcasts to optionally auto-launch and resume car playback.
public final class CarBootReceiver extends BroadcastReceiver {
    static final String ACTION_QUICKBOOT = "android.intent.action.QUICKBOOT_POWERON";
    static final String ACTION_HTC_QUICKBOOT = "com.htc.intent.action.QUICKBOOT_POWERON";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(action)
            || ACTION_QUICKBOOT.equals(action)
            || ACTION_HTC_QUICKBOOT.equals(action)) {
            CarIntegration.onBootCompleted(context.getApplicationContext());
        }
    }
}

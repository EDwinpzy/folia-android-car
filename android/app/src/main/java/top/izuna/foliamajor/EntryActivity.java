package top.izuna.foliamajor;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;

/**
 * Dedicated launcher entry for folia-android-car. Always routes to CarActivity regardless of
 * device feature flags or OEM build strings.
 */
public class EntryActivity extends Activity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        launchTarget(getIntent());
        finish();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        launchTarget(intent);
        finish();
    }

    private void launchTarget(Intent source) {
        CarIntegration.launch(this, source);
        Intent launch = new Intent(this, CarActivity.class);
        if (source != null) {
            launch.putExtras(source);
            launch.setData(source.getData());
            launch.setAction(source.getAction());
        }
        startActivity(launch);
    }

    static boolean isTelevisionSurface(Context context) {
        return false;
    }

    static boolean isAutomotiveSurface(Context context) {
        return true;
    }
}

package com.bayke.kahvezamani;
import android.app.Activity;
import android.os.Bundle;
import android.content.Intent;
import android.content.ActivityNotFoundException;
import android.net.Uri;
import android.widget.Toast;

public final class MainActivity extends Activity {
    private static final String GAME_URL = "https://kahve-zamani.rockyalbatross5.chatgpt.site";
    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(GAME_URL));
        // Use the browser's authenticated session, WebRTC and verified HTTPS.
        Bundle customTabsExtras = new Bundle();
        customTabsExtras.putBinder("android.support.customtabs.extra.SESSION", null);
        intent.putExtras(customTabsExtras);
        intent.putExtra("android.support.customtabs.extra.TITLE_VISIBILITY", 1);
        try {
            startActivity(intent);
        } catch (ActivityNotFoundException ex) {
            Toast.makeText(this, "Kahve Zamanı için bir tarayıcı yükleyin.", Toast.LENGTH_LONG).show();
        }
        finish();
    }
}

package tr.academic.os;

import android.app.Activity;
import android.database.Cursor;
import android.os.Bundle;
import android.webkit.*;
import java.time.*;
import org.json.*;

public final class FinanceActivity extends Activity {
    private WebView web;
    private Updates updates;
    private SmsInbox inbox;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        updates = new Updates(this);
        inbox = new SmsInbox(this, () -> web.evaluateJavascript(
            "window.dispatchEvent(new Event('smschange'))", null));
        web = MobileView.create(this, inbox);
        var frame = new android.widget.FrameLayout(this);
        frame.addView(web);
        frame.setOnApplyWindowInsetsListener((v, i) -> {
            v.setPadding(i.getSystemWindowInsetLeft(), i.getSystemWindowInsetTop(),
                i.getSystemWindowInsetRight(), i.getSystemWindowInsetBottom());
            // WebView must not apply the same system/IME insets a second time.
            return android.os.Build.VERSION.SDK_INT >= 30
                ? android.view.WindowInsets.CONSUMED : i.consumeSystemWindowInsets();
        });
        setContentView(frame);
    }

    @JavascriptInterface public void checkUpdates() {
        runOnUiThread(() -> { if (!isDestroyed()) updates.show(); });
    }

    @JavascriptInterface public String version() {
        try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; }
        catch (android.content.pm.PackageManager.NameNotFoundException impossible) { return ""; }
    }

    @JavascriptInterface public boolean hasLegacy() {
        return getDatabasePath("expenses.db").exists() || getSharedPreferences("banks", 0).contains("updated");
    }

    // Called only after an explicit import in the local, packaged UI.
    @JavascriptInterface public String legacy(String account) {
        var prefs = getSharedPreferences("banks", 0);
        if (!hasLegacy() || !account.matches("[0-9a-f-]{36}") ||
            !prefs.getString("owner", account).equals(account)) return "null";
        try (Ledger ledger = new Ledger(this);
             Cursor c = ledger.getReadableDatabase().rawQuery(
                "SELECT id,bank,merchant,cents,occurred FROM expenses WHERE approved=1", null)) {
            JSONArray entries = new JSONArray();
            while (c.moveToNext()) {
                var when = Instant.ofEpochMilli(c.getLong(4)).atZone(Purchase.ZONE);
                entries.put(new JSONObject().put("id", "legacy-" + c.getLong(0) + "-" + c.getLong(4))
                    .put("bank", Purchase.BANKS[c.getInt(1)]).put("title", c.getString(2))
                    .put("cents", c.getLong(3)).put("date", when.toLocalDate().toString())
                    .put("time", when.toLocalTime().withSecond(0).withNano(0).toString()));
            }
            JSONObject bank = new JSONObject();
            for (String key : new String[]{"balance", "debt"})
                if (prefs.contains(key)) bank.put(key, prefs.getLong(key, 0));
            if (!prefs.edit().putString("owner", account).commit()) return "null";
            return new JSONObject().put("expenses", entries).put("bank", bank).toString();
        } catch (JSONException | RuntimeException ex) { return "null"; }
    }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        super.onRequestPermissionsResult(code, names, results);
        if (code == SmsInbox.REQUEST) inbox.permissionResult();
    }

    @Override protected void onResume() {
        super.onResume();
        updates.resume();
        inbox.refresh();
    }
    @Override protected void onDestroy() {
        inbox.close();
        updates.close();
        web.destroy();
        super.onDestroy();
    }
}

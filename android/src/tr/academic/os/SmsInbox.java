package tr.academic.os;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.os.Build;
import android.webkit.JavascriptInterface;
import java.time.Instant;
import org.json.*;

/** Only recognized purchases reach the UI. SMS bodies never leave the receiver. */
public final class SmsInbox {
    static final int REQUEST = 42;
    static final String CHANGED = "tr.academic.os.SMS_CHANGED";
    private final Activity activity;
    private final SharedPreferences settings;
    private final Runnable changed;
    private volatile String account = "";
    private String requesting = "";
    private final BroadcastReceiver receiver = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) { refresh(); }
    };

    SmsInbox(Activity activity, Runnable changed) {
        this.activity = activity;
        this.changed = changed;
        settings = activity.getSharedPreferences("banks", 0);
        IntentFilter filter = new IntentFilter(CHANGED);
        if (Build.VERSION.SDK_INT >= 33) activity.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED);
        else activity.registerReceiver(receiver, filter);
    }

    private boolean granted() {
        return activity.checkSelfPermission(Manifest.permission.RECEIVE_SMS) == PackageManager.PERMISSION_GRANTED;
    }

    @JavascriptInterface public void session(String id) {
        account = id != null && id.matches("[0-9a-f-]{36}") ? id : "";
        if (!account.equals(settings.getString("smsOwner", ""))) stop();
    }

    private void stop() {
        settings.edit().remove("smsOwner").apply();
    }

    @JavascriptInterface public boolean enabled() {
        return !account.isEmpty() && granted() && account.equals(settings.getString("smsOwner", ""));
    }

    @JavascriptInterface public void toggle() {
        final String owner = account;
        activity.runOnUiThread(() -> {
            if (owner.isEmpty() || !owner.equals(account) || activity.isDestroyed()) return;
            if (enabled()) { stop(); refresh(); return; }
            new AlertDialog.Builder(activity).setTitle("SMS takibi açılsın mı?")
                .setMessage("Android izni tüm yeni SMS’leri kapsar. Academic OS yalnızca YAPIKREDI göndereninin tanınan TLCard alışverişlerini bu hesap için cihazda bekletir. Geçmiş mesajları okumaz. Mesaj metni saklanmaz. Onayladığın işlemler hesabına eşitlenir.")
                .setNegativeButton("Vazgeç", null)
                .setPositiveButton("Devam et", (d, i) -> {
                    if (!owner.equals(account)) return;
                    requesting = owner;
                    if (granted()) permissionResult();
                    else activity.requestPermissions(new String[]{Manifest.permission.RECEIVE_SMS}, REQUEST);
                }).show();
        });
    }

    void permissionResult() {
        if (requesting.isEmpty() || !requesting.equals(account)) return;
        requesting = "";
        if (granted()) settings.edit().putString("smsOwner", account).apply();
        else {
            stop();
            new AlertDialog.Builder(activity).setTitle("Otomatik takip kapalı")
                .setMessage("Android SMS iznini vermedi. Alışveriş mesajını Finans ekranında elle yapıştırabilirsin.")
                .setPositiveButton("Tamam", null).show();
        }
        refresh();
    }

    void refresh() {
        if (!granted()) stop();
        changed.run();
    }

    @JavascriptInterface public String pending() {
        String owner = account;
        JSONArray entries = new JSONArray();
        if (owner.isEmpty()) return "[]";
        try (Ledger ledger = Ledger.inbox(activity, owner);
             Cursor c = ledger.getReadableDatabase().rawQuery(
                "SELECT delivery, merchant, cents, occurred FROM expenses WHERE approved=0 ORDER BY occurred DESC", null)) {
            while (c.moveToNext()) {
                var when = Instant.ofEpochMilli(c.getLong(3)).atZone(Purchase.ZONE);
                entries.put(new JSONObject().put("id", c.getString(0)).put("title", c.getString(1))
                    .put("cents", c.getLong(2)).put("bank", "Yapı Kredi").put("date", when.toLocalDate().toString())
                    .put("time", when.toLocalTime().withNano(0).withSecond(0).toString()));
            }
            return entries.toString();
        } catch (JSONException | RuntimeException failure) { return "null"; }
    }

    @JavascriptInterface public void dismiss(String id) {
        String owner = account;
        if (owner.isEmpty() || id == null || !id.matches("sms-[a-f0-9]{64}")) return;
        try (Ledger ledger = Ledger.inbox(activity, owner)) {
            ledger.getWritableDatabase().delete("expenses", "approved=0 AND delivery=?", new String[]{id});
        }
    }

    void close() { activity.unregisterReceiver(receiver); }
}

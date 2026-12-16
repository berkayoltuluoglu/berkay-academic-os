package tr.academic.os;

import android.Manifest;
import android.os.Build;
import android.webkit.JavascriptInterface;

public final class ReminderBridge {
    static final int PERMISSION = 51;
    private final FinanceActivity activity;

    ReminderBridge(FinanceActivity activity) { this.activity = activity; }

    @JavascriptInterface public boolean allowed() { return Reminders.allowed(activity); }

    @JavascriptInterface public void request() {
        activity.runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT >= 33 && !allowed())
                activity.requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},PERMISSION);
            else refresh();
        });
    }

    @JavascriptInterface public void replace(String owner, String rows) {
        if (owner.isEmpty() || owner.matches("[0-9a-f-]{36}")) Reminders.replace(activity,owner,rows);
    }

    @JavascriptInterface public String route(String owner) {
        var intent = activity.getIntent();
        String route = intent.getStringExtra("route");
        if (route == null || !owner.equals(intent.getStringExtra("owner"))) return "";
        intent.removeExtra("route");
        return route;
    }

    void refresh() { Reminders.schedule(activity); activity.notifyWeb(); }
}

package tr.academic.os;

import android.app.*;
import android.content.*;
import android.net.Uri;
import java.time.*;
import java.util.*;
import org.json.*;

/** One inexact alarm for the next batch. Only the signed-in device schedules it. */
public final class Reminders extends BroadcastReceiver {
    private static final String CHANNEL = "academic-reminders";
    private static final String FIRE = "tr.academic.os.REMIND";
    private static final int FLAGS = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;

    static SharedPreferences store(Context context) {
        return context.getSharedPreferences("reminders", Context.MODE_PRIVATE);
    }

    static boolean allowed(Context context) {
        var manager = context.getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel(CHANNEL, "Hatırlatmalar", NotificationManager.IMPORTANCE_DEFAULT));
        return manager.areNotificationsEnabled() && manager.getNotificationChannel(CHANNEL).getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    static long at(JSONObject item) throws JSONException {
        return LocalDateTime.parse(item.getString("when")).atZone(Purchase.ZONE).toInstant().toEpochMilli();
    }

    static synchronized void replace(Context context, String owner, String json) {
        var prefs = store(context);
        if (owner.equals(prefs.getString("owner","")) && json.equals(prefs.getString("rows",""))) return;
        try {
            var rows = new JSONArray(json);
            var old = new JSONArray(prefs.getString("rows","[]"));
            var next = new HashMap<String,String>();
            for (int i=0;i<rows.length();i++) {
                JSONObject item = rows.getJSONObject(i);
                at(item);
                next.put(item.getString("id"),item.toString());
            }
            var edit = prefs.edit();
            boolean switched = !owner.equals(prefs.getString("owner",""));
            var manager = context.getSystemService(NotificationManager.class);
            if (switched) { edit.clear(); manager.cancelAll(); }
            for (int i=0;i<old.length();i++) {
                JSONObject item = old.getJSONObject(i);
                String id = item.getString("id");
                if (!item.toString().equals(next.get(id))) {
                    manager.cancel(id,1);
                    edit.remove("sent-"+id);
                }
            }
            edit.putString("owner",owner).putString("rows",json).apply();
            schedule(context);
        } catch (JSONException | DateTimeException invalid) {
            throw new IllegalArgumentException(invalid);
        }
    }

    static synchronized void schedule(Context context) {
        var prefs = store(context);
        var alarm = context.getSystemService(AlarmManager.class);
        var fire = PendingIntent.getBroadcast(context, 1, new Intent(context,Reminders.class).setAction(FIRE), FLAGS);
        alarm.cancel(fire);
        if (!allowed(context)) return;
        long now = System.currentTimeMillis(), next = Long.MAX_VALUE;
        try {
            var rows = new JSONArray(prefs.getString("rows","[]"));
            for (int i=0;i<rows.length();i++) {
                var item = rows.getJSONObject(i);
                String id = item.getString("id");
                boolean daily = id.equals("daily");
                String start = item.optString("quietStart"), end = item.optString("quietEnd");
                long time = ReminderTime.next(item.getString("when"),start,end,daily,now,prefs.getLong("sent-"+id,0));
                if (time > now) { next = Math.min(time,next); continue; }
                if (daily) next = Math.min(next, ReminderTime.next(item.getString("when"),start,end,true,now,time));
                var open = new Intent(context,FinanceActivity.class)
                    .setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP)
                    .setData(Uri.fromParts("academic",id,null))
                    .putExtra("owner",prefs.getString("owner","")).putExtra("route",id);
                var notice = new Notification.Builder(context,CHANNEL)
                    .setSmallIcon(android.R.drawable.ic_popup_reminder)
                    .setContentTitle("Academic OS").setContentText(item.getString("text"))
                    .setVisibility(Notification.VISIBILITY_PRIVATE).setAutoCancel(true)
                    .setContentIntent(PendingIntent.getActivity(context,0,open,FLAGS)).build();
                context.getSystemService(NotificationManager.class).notify(id,1,notice);
                prefs.edit().putLong("sent-"+id,time).apply();
            }
            if (next != Long.MAX_VALUE) alarm.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,next,fire);
        } catch (JSONException | DateTimeException | SecurityException error) {
            // A revoked permission is rechecked on the next activity resume.
        }
    }

    @Override public void onReceive(Context context, Intent intent) { schedule(context); }
}

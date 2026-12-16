package tr.academic.os;

import android.Manifest;
import android.content.*;
import android.content.pm.PackageManager;
import android.provider.Telephony.Sms.Intents;
import android.telephony.SmsMessage;


public final class BankReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        if (!Intents.SMS_RECEIVED_ACTION.equals(intent.getAction()) ||
            context.checkSelfPermission(Manifest.permission.RECEIVE_SMS) != PackageManager.PERMISSION_GRANTED ||
            Purchase.RULES.length == 0) return;
        SmsMessage[] parts = Intents.getMessagesFromIntent(intent);
        if (parts == null || parts.length == 0 || parts[0] == null) return;
        SharedPreferences prefs = context.getSharedPreferences("banks", 0);
        String owner = prefs.getString("smsOwner", "");
        if (owner.isEmpty()) return;
        for (Purchase.Rule rule : Purchase.RULES) {
            String sender = rule.sender;
            if (sender.isEmpty() ||
                !sender.equals(parts[0].getOriginatingAddress())) continue;
            StringBuilder body = new StringBuilder();
            for (SmsMessage part : parts) {
                if (part == null || !sender.equals(part.getOriginatingAddress()) ||
                    part.getMessageBody() == null) return;
                body.append(part.getMessageBody());
                if (body.length() > 1200) return;
            }
            Purchase item = rule.parse(body.toString().trim());
            if (item == null) continue;
            try (Ledger ledger = Ledger.inbox(context, owner)) {
                ledger.save(0, rule.bank, item, Purchase.fingerprint(body.toString()), false);
            }
            context.sendBroadcast(new Intent(SmsInbox.CHANGED).setPackage(context.getPackageName()));
            return;
        }
    }
}

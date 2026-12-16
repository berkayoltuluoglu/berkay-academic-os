package tr.academic.os;

import android.Manifest;
import android.content.*;
import android.content.pm.PackageManager;
import android.provider.Telephony.Sms.Intents;
import android.telephony.SmsMessage;
import android.util.Base64;
import java.security.*;

public final class BankReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        if (!Intents.SMS_RECEIVED_ACTION.equals(intent.getAction()) ||
            context.checkSelfPermission(Manifest.permission.RECEIVE_SMS) != PackageManager.PERMISSION_GRANTED ||
            Purchase.RULES.length == 0) return;
        SmsMessage[] parts = Intents.getMessagesFromIntent(intent);
        if (parts == null || parts.length == 0 || parts[0] == null) return;
        SharedPreferences prefs = context.getSharedPreferences("banks", 0);
        for (Purchase.Rule rule : Purchase.RULES) {
            String sender = rule.sender;
            if (!prefs.getBoolean("bank" + rule.bank, false) || sender.isEmpty() ||
                !sender.equals(parts[0].getOriginatingAddress())) continue;
            MessageDigest digest;
            try { digest = MessageDigest.getInstance("SHA-256"); }
            catch (NoSuchAlgorithmException impossible) { throw new AssertionError(impossible); }
            StringBuilder body = new StringBuilder();
            for (SmsMessage part : parts) {
                if (part == null || !sender.equals(part.getOriginatingAddress()) ||
                    part.getMessageBody() == null || part.getPdu() == null) return;
                body.append(part.getMessageBody());
                digest.update(part.getPdu());
            }
            Purchase item = rule.parse(body.toString());
            if (item == null) continue;
            try (Ledger ledger = new Ledger(context)) {
                ledger.save(0, rule.bank, item, Base64.encodeToString(digest.digest(), Base64.NO_WRAP), false);
            }
            context.sendBroadcast(new Intent("tr.academic.os.REFRESH").setPackage(context.getPackageName()));
            return;
        }
    }
}

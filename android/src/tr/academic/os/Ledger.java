package tr.academic.os;

import android.content.ContentValues;
import android.content.Context;
import android.database.sqlite.*;

final class Ledger extends SQLiteOpenHelper {
    Ledger(Context context) { this(context, "expenses.db"); }
    private Ledger(Context context, String file) { super(context, file, null, 1); }

    static Ledger inbox(Context context, String owner) {
        if (!owner.matches("[0-9a-f-]{36}")) throw new IllegalArgumentException();
        return new Ledger(context, "inbox-" + owner + ".db");
    }

    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE expenses(id INTEGER PRIMARY KEY, bank INTEGER, merchant TEXT, cents INTEGER,"
            + " occurred INTEGER, approved INTEGER, delivery TEXT UNIQUE)");
        db.execSQL("CREATE TABLE seen(delivery TEXT PRIMARY KEY)");
    }
    @Override public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        throw new IllegalStateException();
    }

    boolean save(long id, int bank, Purchase item, String delivery, boolean approved) {
        ContentValues values = new ContentValues();
        values.put("merchant", item.merchant);
        values.put("cents", item.cents);
        values.put("bank", bank);
        values.put("approved", approved);
        SQLiteDatabase db = getWritableDatabase();
        if (id != 0) {
            db.update("expenses", values, "id=?", new String[]{Long.toString(id)});
            return true;
        }
        values.put("occurred", item.timestamp);
        values.put("delivery", delivery);
        db.beginTransaction();
        try {
            if (delivery != null) {
                ContentValues token = new ContentValues();
                token.put("delivery", delivery);
                if (db.insertWithOnConflict("seen", null, token, SQLiteDatabase.CONFLICT_IGNORE) == -1) return false;
            }
            db.insertOrThrow("expenses", null, values);
            db.setTransactionSuccessful();
            return true;
        } finally {
            db.endTransaction();
        }
    }
}

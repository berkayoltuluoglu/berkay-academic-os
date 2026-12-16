package tr.academic.os;

import java.time.LocalDateTime;

public class ReminderTimeTest {
    static long t(String s) { return LocalDateTime.parse(s).atZone(Purchase.ZONE).toInstant().toEpochMilli(); }
    public static void main(String[] args) {
        long now = t("2026-12-10T07:00");
        assert ReminderTime.next("2026-12-01T23:00","22:00","08:00",true,now,0)==t("2026-12-10T08:00");
        assert ReminderTime.next("2026-12-10T23:00","22:00","08:00",false,now,0)==t("2026-12-11T08:00");
        assert ReminderTime.next("2026-12-10T07:30","22:00","08:00",false,now,0)==t("2026-12-10T08:00");
        assert ReminderTime.next("2026-12-10T13:00","12:00","14:00",false,now,0)==t("2026-12-10T14:00");
        assert ReminderTime.next("2026-12-01T07:00","","",true,now,now)==t("2026-12-11T07:00");
        assert ReminderTime.next("2026-12-01T07:00","","",false,now,0)==Long.MAX_VALUE;
    }
}

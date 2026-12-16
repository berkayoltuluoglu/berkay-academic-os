package tr.academic.os;

import java.time.*;

final class ReminderTime {
    static LocalDateTime outsideQuiet(LocalDateTime time, String start, String end) {
        if (start.isEmpty() || end.isEmpty() || start.equals(end)) return time;
        LocalTime from = LocalTime.parse(start), to = LocalTime.parse(end), at = time.toLocalTime();
        if (from.isBefore(to))
            return !at.isBefore(from) && at.isBefore(to) ? time.with(to) : time;
        if (!at.isBefore(from)) return time.plusDays(1).with(to);
        return at.isBefore(to) ? time.with(to) : time;
    }

    static long next(String when, String start, String end, boolean daily, long now, long sent) {
        var current = Instant.ofEpochMilli(now).atZone(Purchase.ZONE).toLocalDateTime();
        var due = LocalDateTime.parse(when);
        if (daily) due = current.toLocalDate().atTime(due.toLocalTime());
        if (daily) {
            var previous = outsideQuiet(due.minusDays(1),start,end);
            long yesterday = previous.atZone(Purchase.ZONE).toInstant().toEpochMilli();
            if (previous.toLocalDate().equals(current.toLocalDate()) && now-yesterday < 3600000L && yesterday!=sent)
                return yesterday;
        }
        var scheduled = outsideQuiet(due,start,end);
        long millis = scheduled.atZone(Purchase.ZONE).toInstant().toEpochMilli();
        if (daily && (millis == sent || now - millis >= 3600000L))
            return scheduled.plusDays(1).atZone(Purchase.ZONE).toInstant().toEpochMilli();
        if (!daily && (sent == millis || now - millis >= 86400000L)) return Long.MAX_VALUE;
        if (millis <= now) {
            var wake = outsideQuiet(current,start,end);
            if (wake.isAfter(current)) return wake.atZone(Purchase.ZONE).toInstant().toEpochMilli();
        }
        return millis;
    }
}

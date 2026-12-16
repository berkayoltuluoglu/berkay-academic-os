package tr.academic.os;

import java.math.BigDecimal;
import java.time.*;
import java.time.format.*;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class Purchase {
    static final String[] BANKS = {"Diğer", "Yapı Kredi"};
    static final Rule[] RULES = {
        new Rule(1, "YAPIKREDI", "[0-9]{4} ile biten TLCard kartiniz ile "
            + "(?<time>[0-9]{2}\\.[0-9]{2}\\.[0-9]{4} [0-9]{2}:[0-9]{2}) tarihinde "
            + "(?<merchant>[^\\r\\n]{1,90}) firmasindan (?<amount>[0-9.]{1,13},[0-9]{2}) TL "
            + "islem yapilmistir\\. Harcamaniza ait dijital slibinize World Mobil, "
            + "Yapi Kredi Mobil veya Internet Subesi'nden ulasabilirsiniz\\. B001")
    };
    private static final Pattern TL = Pattern.compile("(?:[0-9]{1,10}|[0-9]{1,3}(?:\\.[0-9]{3}){1,3})(?:,[0-9]{1,2})?");
    final String merchant;
    final long cents;
    final long timestamp;
    static final ZoneId ZONE = ZoneId.of("Europe/Istanbul");
    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("dd.MM.uuuu HH:mm", Locale.ROOT)
        .withResolverStyle(ResolverStyle.STRICT);

    Purchase(String name, String amount) {
        this(name, amount, System.currentTimeMillis());
    }

    private Purchase(String name, String amount, long timestamp) {
        this.timestamp = timestamp;
        merchant = name.trim();
        if (merchant.isEmpty() || merchant.length() > 90)
            throw new IllegalArgumentException();
        cents = money(amount);
        if (cents == 0) throw new IllegalArgumentException();
    }

    static String fingerprint(String body) {
        try {
            byte[] hash = java.security.MessageDigest.getInstance("SHA-256")
                .digest(body.trim().getBytes(java.nio.charset.StandardCharsets.UTF_8));
            StringBuilder id = new StringBuilder("sms-");
            for (byte b : hash) id.append(String.format(Locale.ROOT, "%02x", b & 255));
            return id.toString();
        } catch (java.security.NoSuchAlgorithmException impossible) {
            throw new AssertionError(impossible);
        }
    }

    static long money(String amount) {
        if (!TL.matcher(amount).matches()) throw new IllegalArgumentException();
        long value = new BigDecimal(amount.replace(".", "").replace(',', '.')).movePointRight(2).longValueExact();
        if (value > 999999999999L) throw new IllegalArgumentException();
        return value;
    }

    static final class Rule {
        final int bank;
        final Pattern pattern;
        final String sender;
        Rule(int bank, String sender, String expression) {
            this.bank = bank;
            this.sender = sender;
            pattern = Pattern.compile(expression);
        }

        Purchase parse(String body) {
            if (body == null || body.length() > 1200) return null;
            Matcher m = pattern.matcher(body);
            if (!m.matches()) return null;
            try {
                long time = LocalDateTime.parse(m.group("time"), TIME).atZone(ZONE).toInstant().toEpochMilli();
                return new Purchase(m.group("merchant"), m.group("amount"), time);
            } catch (IllegalArgumentException | DateTimeException invalid) {
                return null;
            }
        }
    }
}

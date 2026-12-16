package tr.academic.os;

import java.time.Instant;

public class PurchaseTest {
    public static void main(String[] args) {
        Purchase.Rule rule = Purchase.RULES[0];
        String sms = "0000 ile biten TLCard kartiniz ile 30.11.2026 23:58 tarihinde "
            + "ORNEK MARKET firmasindan 1.234,50 TL islem yapilmistir. Harcamaniza ait dijital "
            + "slibinize World Mobil, Yapi Kredi Mobil veya Internet Subesi'nden ulasabilirsiniz. B001";
        assert Purchase.fingerprint(sms).equals(Purchase.fingerprint(" " + sms));
        assert !Purchase.fingerprint(sms).equals(Purchase.fingerprint(sms.replace("23:58", "23:59")));
        Purchase result = rule.parse(sms);
        assert result.merchant.equals("ORNEK MARKET");
        assert result.timestamp == Instant.parse("2026-11-30T20:58:00Z").toEpochMilli();
        assert result.cents == 123450;
        assert rule.parse(sms.replace("1.234,50", "24,00")).cents == 2400;
        assert rule.parse("Son 4 hanesi 0000 olan kredi kartinizin donem borcu 1.234,00TL, "
            + "asgari odeme tutari 246,80TL dir. Son odeme tarihi 14/11/2026 B001") == null;
        assert rule.parse(sms.replace("30.11", "31.11")) == null;
        assert rule.parse(sms.replace("islem yapilmistir", "islem reddedilmistir")) == null;
        assert rule.parse(sms.replace("islem yapilmistir", "iade yapilmistir")) == null;
        assert rule.parse(sms.replace("1.234,50", "1.23,50")) == null;
        assert rule.parse(sms.replace("1.234,50", "0,00")) == null;
        assert rule.parse("Dogrulama kodu 000000") == null;
        assert Purchase.money("0") == 0;
        assert Purchase.money("0,01") == 1;
        assert Purchase.money("50,5") == 5050;
    }
}

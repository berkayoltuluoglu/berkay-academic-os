package tr.academic.os;

import java.io.*;
import java.security.*;
import java.util.Locale;

final class Release {
    static final String REPO = "berkayoltuluoglu/berkay-academic-os";
    static final long LIMIT = 100L * 1024 * 1024;
    final long code;
    final String version, notes, url, digest;

    static long code(String tag, boolean draft, boolean preview) {
        if (draft || !preview || !tag.matches("android-[1-9][0-9]{0,9}")) return 0;
        return Long.parseLong(tag.substring(8));
    }

    Release(long code, String name, String notes, String hash) throws IOException {
        if (code <= 0 || !name.matches("AcademicOS-[0-9]+\\.[0-9]+\\.[0-9]+-preview\\.apk") ||
            !hash.matches("sha256:[0-9a-f]{64}")) throw new IOException("Android yayını eksik veya doğrulanamıyor.");
        this.code = code;
        version = name.substring("AcademicOS-".length(), name.length() - 4);
        this.notes = notes;
        url = "https://github.com/" + REPO + "/releases/download/android-" + code + "/" + name;
        digest = hash.substring(7);
    }

    void copyVerified(InputStream in, OutputStream out) throws IOException {
        MessageDigest md;
        try { md = MessageDigest.getInstance("SHA-256"); }
        catch (NoSuchAlgorithmException e) { throw new AssertionError(e); }
        byte[] buffer = new byte[32768];
        long total = 0;
        for (int n; (n = in.read(buffer)) != -1;) {
            if (Thread.currentThread().isInterrupted() || (total += n) > LIMIT) throw new IOException("İndirme durduruldu.");
            md.update(buffer, 0, n);
            out.write(buffer, 0, n);
        }
        StringBuilder hex = new StringBuilder();
        for (byte b : md.digest()) hex.append(String.format(Locale.ROOT, "%02x", b & 255));
        if (total == 0 || !digest.contentEquals(hex)) throw new IOException("APK doğrulanamadı.");
    }
}

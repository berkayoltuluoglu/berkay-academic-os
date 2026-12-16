package tr.academic.os;

import java.io.*;
import java.nio.charset.StandardCharsets;

public final class ReleaseTest {
    public static void main(String[] args) throws Exception {
        assert Release.code("v1.6.1", false, false) == 0;
        assert Release.code("android-4", true, true) == 0;
        assert Release.code("android-4", false, false) == 0;
        assert Release.code("android-4", false, true) == 4;
        assert Release.code("android-10", false, true) > Release.code("android-9", false, true);
        String sha = "sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
        Release next = new Release(4, "AcademicOS-0.2.1-preview.apk", "Test", sha);
        assert next.version.equals("0.2.1-preview");
        assert next.url.endsWith("/releases/download/android-4/AcademicOS-0.2.1-preview.apk");
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        next.copyVerified(new ByteArrayInputStream("abc".getBytes(StandardCharsets.UTF_8)), bytes);
        assert bytes.size() == 3;
        try {
            next.copyVerified(new ByteArrayInputStream(new byte[]{1,2,3}), bytes);
            throw new AssertionError("Modified download accepted");
        } catch (IOException expected) {}
        for (String name : new String[]{"../AcademicOS-0.2.1-preview.apk", "setup.exe", "AcademicOS-0.2.1.apk"}) {
            try {
                new Release(4, name, "", sha);
                throw new AssertionError(name);
            } catch (IOException expected) {}
        }
    }
}

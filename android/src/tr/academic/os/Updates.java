package tr.academic.os;

import android.app.*;
import android.content.*;
import android.content.pm.*;
import android.net.Uri;
import android.provider.Settings;
import android.widget.Toast;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.Arrays;
import java.util.concurrent.*;
import java.util.function.Consumer;
import javax.net.ssl.HttpsURLConnection;
import org.json.*;

final class Updates {
    private final Activity activity;
    private final PackageInfo current;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private AlertDialog dialog;
    private Release awaitingPermission;

    Updates(Activity activity) {
        this.activity = activity;
        try {
            current = activity.getPackageManager().getPackageInfo(activity.getPackageName(),
                PackageManager.GET_SIGNING_CERTIFICATES);
        } catch (PackageManager.NameNotFoundException impossible) { throw new AssertionError(impossible); }
    }

    void show() {
        prompt("Academic OS · " + current.versionName, "Kurulu sürüm kodu " + current.getLongVersionCode()
            + "\n\nGitHub Releases üzerinden Android güncellemelerini kontrol edebilirsin.",
            "Güncellemeleri kontrol et", () -> run("GitHub kontrol ediliyor…", this::latest, release -> {
                if (release == null) {
                    prompt("Sürüm " + current.versionName, "GitHub’da daha yeni bir Android yayını bulunamadı.", null, null);
                } else {
                    prompt("Yeni sürüm · " + release.version, release.notes, "İndir ve güncelle", () -> prepare(release));
                }
            }));
    }

    private void prompt(String title, String message, String action, Runnable click) {
        AlertDialog.Builder builder = new AlertDialog.Builder(activity).setTitle(title).setMessage(message)
            .setNegativeButton("Kapat", null);
        if (action != null) builder.setPositiveButton(action, (d, i) -> click.run());
        dialog = builder.show();
    }

    private <T> void run(String message, Callable<T> task, Consumer<T> done) {
        AlertDialog progress = new AlertDialog.Builder(activity).setMessage(message)
            .setNegativeButton("Vazgeç", null).show();
        dialog = progress;
        Future<?> future = worker.submit(() -> {
            try {
                T value = task.call();
                activity.runOnUiThread(() -> {
                    if (!progress.isShowing() || worker.isShutdown()) return;
                    progress.dismiss();
                    done.accept(value);
                });
            } catch (Exception failure) {
                activity.runOnUiThread(() -> {
                    if (!progress.isShowing() || worker.isShutdown()) return;
                    progress.dismiss();
                    prompt("Güncelleme tamamlanamadı", failure instanceof SecurityException
                        ? "Paket kimliği, sürümü veya imzası eşleşmedi."
                        : "Bağlantı veya GitHub yayını doğrulanamadı. Daha sonra tekrar dene.", null, null);
                });
            }
        });
        progress.setOnDismissListener(d -> future.cancel(true));
    }

    private static HttpsURLConnection connect(String address) throws IOException {
        URL url = new URL(address);
        for (int redirects = 0; redirects < 5; redirects++) {
            String host = url.getHost();
            if (!url.getProtocol().equals("https") || !(host.equals("api.github.com") ||
                host.equals("github.com") || host.equals("release-assets.githubusercontent.com") ||
                host.equals("objects.githubusercontent.com"))) throw new IOException();
            HttpsURLConnection connection = (HttpsURLConnection) url.openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(12000);
            connection.setReadTimeout(20000);
            connection.setUseCaches(false);
            connection.setRequestProperty("User-Agent", "AcademicOS-Android");
            int status = connection.getResponseCode();
            if (status == 200) return connection;
            String next = connection.getHeaderField("Location");
            connection.disconnect();
            if (status < 300 || status >= 400 || next == null) throw new IOException();
            url = new URL(url, next);
        }
        throw new IOException();
    }

    private Release latest() throws Exception {
        long highest = current.getLongVersionCode();
        JSONObject candidate = null;
        for (int page = 1; ; page++) {
            if (Thread.currentThread().isInterrupted() || page > 20) throw new IOException();
            HttpsURLConnection api = connect("https://api.github.com/repos/" + Release.REPO
                + "/releases?per_page=50&page=" + page);
            ByteArrayOutputStream json = new ByteArrayOutputStream();
            try (InputStream in = api.getInputStream()) {
                byte[] bytes = new byte[8192];
                for (int n; (n = in.read(bytes)) != -1;) {
                    if (json.size() + n > 5_000_000) throw new IOException();
                    json.write(bytes, 0, n);
                }
            } finally { api.disconnect(); }
            JSONArray list = new JSONArray(json.toString(StandardCharsets.UTF_8.name()));
            for (int i = 0; i < list.length(); i++) {
                JSONObject item = list.getJSONObject(i);
                long code = Release.code(item.getString("tag_name"), item.getBoolean("draft"), item.getBoolean("prerelease"));
                if (code > highest) { highest = code; candidate = item; }
            }
            if (list.length() < 50) break;
        }
        if (candidate == null) return null;
        JSONArray assets = candidate.getJSONArray("assets");
        Release result = null;
        for (int i = 0; i < assets.length(); i++) {
            JSONObject asset = assets.getJSONObject(i);
            String name = asset.getString("name");
            if (!name.endsWith(".apk")) continue;
            if (result != null || asset.getLong("size") > Release.LIMIT) throw new IOException();
            result = new Release(highest, name, candidate.optString("body", ""), asset.getString("digest"));
        }
        if (result == null) throw new IOException();
        return result;
    }

    private void prepare(Release release) {
        if (activity.getPackageManager().canRequestPackageInstalls()) {
            download(release);
            return;
        }
        prompt("Android kurulum izni", "İndirilen güncellemeyi açmak için Android ayarlarında Academic OS’a bu kaynaktan yükleme izni ver. Kurulumu ayrıca onaylayacaksın.",
            "Ayarları aç", () -> {
                awaitingPermission = release;
                try {
                    activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + activity.getPackageName())));
                } catch (ActivityNotFoundException | SecurityException error) {
                    awaitingPermission = null;
                    prompt("Kurulum izni", "Bu cihazda kurulum ayarları açılamadı.", null, null);
                }
            });
    }

    void resume() {
        if (awaitingPermission == null) return;
        Release release = awaitingPermission;
        awaitingPermission = null;
        if (activity.getPackageManager().canRequestPackageInstalls()) download(release);
        else Toast.makeText(activity, "İzin verilmedi. Güncelleme iptal edildi.", Toast.LENGTH_LONG).show();
    }

    private void download(Release release) {
        run("APK indiriliyor ve doğrulanıyor…", () -> {
            File temp = File.createTempFile("incoming", ".apk", activity.getCacheDir());
            try {
                HttpsURLConnection source = connect(release.url);
                try (InputStream in = source.getInputStream(); OutputStream out = new FileOutputStream(temp)) {
                    release.copyVerified(in, out);
                } finally { source.disconnect(); }
                PackageInfo apk = activity.getPackageManager().getPackageArchiveInfo(temp.getPath(),
                    PackageManager.GET_SIGNING_CERTIFICATES);
                if (apk == null || !current.packageName.equals(apk.packageName) ||
                    apk.getLongVersionCode() != release.code || release.code <= current.getLongVersionCode() ||
                    !release.version.equals(apk.versionName) || apk.signingInfo == null ||
                    !Arrays.equals(current.signingInfo.getApkContentsSigners(), apk.signingInfo.getApkContentsSigners()))
                    throw new SecurityException();
                Files.move(temp.toPath(), UpdateProvider.file(activity).toPath(), StandardCopyOption.REPLACE_EXISTING);
                return release;
            } finally { temp.delete(); }
        }, verified -> {
            try {
                activity.startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(UpdateProvider.URI, UpdateProvider.MIME)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
            } catch (ActivityNotFoundException | SecurityException error) {
                prompt("Kurulum başlatılamadı", "Android paket yükleyicisi açılamadı.", null, null);
            }
        });
    }

    void close() {
        worker.shutdownNow();
        if (dialog != null) dialog.dismiss();
    }
}

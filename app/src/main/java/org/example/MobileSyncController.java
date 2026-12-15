package org.example;

import java.io.IOException;
import java.nio.file.Path;
import java.time.LocalTime;
import java.util.List;
import java.util.concurrent.Executor;
import java.util.concurrent.atomic.AtomicBoolean;

/** One session per running desktop application, independent of tab navigation. */
final class MobileSyncController {
    @FunctionalInterface interface ClientFactory { SupabaseMobileApi open() throws IOException; }
    private final ClientFactory factory;
    private final Path root;
    private final Executor worker;
    private final Runnable notify, refresh;
    private final AtomicBoolean busy = new AtomicBoolean();
    private SupabaseMobileApi api;
    private MobileSync sync;
    private volatile String email = "", message = "";
    private volatile MobileSync.Preview preview;
    private volatile boolean enabled;
    private volatile List<MobileSync.Conflict> conflicts = List.of();

    MobileSyncController(Path root, Executor worker, Runnable notify, Runnable refresh) {
        this(root, worker, notify, refresh, SupabaseMobileApi::new);
    }

    MobileSyncController(Path root, Executor worker, Runnable notify, Runnable refresh, ClientFactory factory) {
        this.factory = factory;
        this.root = root;
        this.worker = worker;
        this.notify = notify;
        this.refresh = refresh;
    }

    String email() { return email; }
    String status() { return busy.get() ? "Bağlanıyor…" : message; }
    boolean busy() { return busy.get(); }
    MobileSync.Preview preview() { return preview; }
    List<MobileSync.Conflict> conflicts() { return conflicts; }

    void login(String address, String password) {
        run(() -> {
            var client = factory.open();
            client.signIn(address, password);
            var service = new MobileSync(root, client);
            try {
                preview = service.preview();
            } catch (Exception e) {
                try { client.signOut(); } catch (Exception ignored) {}
                throw e;
            }
            api = client;
            sync = service;
            email = api.email();
            message = "";
        });
    }

    void poll() {
        if (enabled) synchronize(null);
    }

    void synchronize(MobileSync.Decision choice) {
        run(() -> {
            if (sync == null) return;
            enabled = true;
            MobileSync.Result result;
            try {
                result = sync.synchronize(preview, choice);
            } catch (Exception e) {
                if (sync.committed()) {
                    // A download may have succeeded even if an upload lost its reply.
                    preview = null;
                    refresh.run();
                } else if (preview != null && !(e instanceof java.net.SocketException)
                        && !(e instanceof java.net.http.HttpTimeoutException)) {
                    enabled = false;
                    preview = sync.preview();
                }
                throw e;
            }
            preview = null;
            conflicts = result.conflicts();
            message = "Son eşitleme " + LocalTime.now().withNano(0);
            if (!conflicts.isEmpty()) message += " · " + conflicts.size() + " çakışma";
            if (result.changed()) refresh.run();
        });
    }

    void logout() {
        run(() -> {
            try { if (api != null) api.signOut(); }
            finally { clear(); }
            message = "Oturum kapandı. Yerel kayıtlar korundu.";
        });
    }

    private void clear() {
        enabled = false;
        email = "";
        api = null;
        sync = null;
        preview = null;
        conflicts = List.of();
    }

    @FunctionalInterface private interface Action { void execute() throws Exception; }

    private void run(Action action) {
        if (!busy.compareAndSet(false, true)) return;
        notify.run();
        worker.execute(() -> {
            try {
                action.execute();
            } catch (SupabaseMobileApi.SignedOut e) {
                clear();
                message = e.getMessage();
            } catch (Exception e) {
                // Never display HTTP bodies, JSON parsing diagnostics, or authentication secrets.
                message = e.getClass() == IOException.class && e.getMessage() != null ? e.getMessage()
                        : "Bağlantı veya veri hatası. Yerel kayıtlar korundu.";
            } finally {
                busy.set(false);
                notify.run();
            }
        });
    }
}

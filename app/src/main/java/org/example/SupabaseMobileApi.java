package org.example;

import com.fasterxml.jackson.databind.JsonNode;
import java.io.*;
import java.net.URI;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;
import java.util.regex.Pattern;

import static org.example.MobileProfile.check;
import static org.example.MobileSync.*;
import static org.example.PlanningFiles.JSON;

/** Session secrets live only in memory and never enter profile backups or diagnostics. */
final class SupabaseMobileApi implements Api {
    record Response(int status, JsonNode body) {}
    interface Transport { Response send(HttpRequest request) throws IOException, InterruptedException; }
    static final class SignedOut extends IOException {
        SignedOut() { super("Oturum sona erdi. Yeniden giriş gerekiyor."); }
    }
    private final String url, key;
    private final Transport transport;
    private String account, email, access, refresh;
    private Instant expires;

    SupabaseMobileApi() throws IOException { this(http()); }
    SupabaseMobileApi(Transport transport) throws IOException {
        this.transport = transport;
        try (var stream = getClass().getResourceAsStream("/mobile-config.js")) {
            check(stream != null, "Mobil bağlantı ayarları bulunamadı.");
            String config = new String(stream.readAllBytes(), StandardCharsets.UTF_8);
            url = field(config, "url", "https://[a-z0-9]+[.]supabase[.]co");
            key = field(config, "publishableKey", "sb_publishable_[a-zA-Z0-9_-]+");
        }
    }

    private static String field(String config, String name, String pattern) throws IOException {
        var match = Pattern.compile("(?m)^\\s*" + name + ":\\s*'(" + pattern + ")'").matcher(config);
        check(match.find(), "Mobil bağlantı ayarları geçersiz.");
        return match.group(1);
    }

    private static Transport http() {
        var client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
        return request -> {
            var response = client.send(request, HttpResponse.BodyHandlers.ofInputStream());
            try (var stream = response.body()) {
                int max = 16 * 1024 * 1024;
                var bytes = stream.readNBytes(max + 1);
                check(bytes.length <= max, "Sunucu yanıtı çok büyük.");
                return new Response(response.statusCode(), bytes.length == 0 ? JSON.nullNode() : JSON.readTree(bytes));
            }
        };
    }

    void signIn(String email, String password) throws Exception {
        authenticate("password", Map.of("email", email.trim(), "password", password));
    }

    private void authenticate(String grant, Map<String,String> body) throws Exception {
        var response = send("/auth/v1/token?grant_type=" + grant, body, false);
        if (response.status == 400 || response.status == 401 || response.status == 403) {
            if (account != null) throw new SignedOut();
            throw new IOException("E-posta veya şifre doğrulanamadı.");
        }
        check(response.status == 200, "Giriş servisine ulaşılamadı.");
        var data = response.body;
        String id = data.path("user").path("id").asText("");
        check(UUID.fromString(id).toString().equals(id) && (account == null || account.equals(id))
                && !data.path("user").path("email").asText("").isBlank()
                && !data.path("access_token").asText("").isBlank() && !data.path("refresh_token").asText("").isBlank()
                && data.path("expires_in").asLong() > 0, "Oturum bilgileri doğrulanamadı.");
        account = id;
        email = data.path("user").path("email").asText("");
        access = data.get("access_token").asText();
        refresh = data.get("refresh_token").asText();
        expires = Instant.now().plusSeconds(data.get("expires_in").asLong());
    }

    @Override public String account() { return account; }
    String email() { return email; }

    void signOut() throws Exception {
        try {
            if (access != null) {
                var response = send("/auth/v1/logout?scope=local", Map.of(), true);
                check(response.status / 100 == 2, "Yerel oturum kapandı. Sunucudan onay alınamadı.");
            }
        } finally {
            account = email = access = refresh = null;
        }
    }

    private Response send(String path, Object body, boolean authorized) throws Exception {
        var request = HttpRequest.newBuilder(URI.create(url + path)).timeout(Duration.ofSeconds(20))
                .header("apikey", key).header("Content-Type", "application/json");
        if (authorized) request.header("Authorization", "Bearer " + access);
        if (body != null) request.POST(HttpRequest.BodyPublishers.ofByteArray(JSON.writeValueAsBytes(body)));
        return transport.send(request.build());
    }

    private JsonNode call(String path, Object body) throws Exception {
        if (refresh == null) throw new SignedOut();
        if (Instant.now().plusSeconds(60).isAfter(expires)) authenticate("refresh_token", Map.of("refresh_token", refresh));
        var response = send(path, body, true);
        if (response.status == 401) {
            authenticate("refresh_token", Map.of("refresh_token", refresh));
            response = send(path, body, true);
            if (response.status == 401) throw new SignedOut();
        }
        if ("40001".equals(response.body.path("code").asText())) throw new VersionConflict();
        if ("22023".equals(response.body.path("code").asText())) throw new Rejected();
        if (response.status == 404 && path.startsWith("/rest/v1/aos_finance_feed?"))
            return call(path.replace("aos_finance_feed?", "aos_finance?"), null);
        if (response.status == 404 && path.startsWith("/rest/v1/aos_finance?"))
            return JSON.createArrayNode();
        check(response.status / 100 == 2, "Eşitleme başarısız (HTTP " + response.status + ").");
        return response.body;
    }

    @Override public List<Row> pull(long cursor) throws Exception {
        var data = call("/rest/v1/aos_records?select=*&change_seq=gt." + cursor + "&order=change_seq.asc&limit=200", null);
        check(data.isArray(), "Eşitleme yanıtı geçersiz.");
        List<Row> rows = new ArrayList<>();
        for (var item : data) rows.add(row(item));
        return rows;
    }

    @Override public List<Row> finance(long cursor) throws Exception {
        var data = call("/rest/v1/aos_finance_feed?select=*&change_seq=gt." + cursor + "&order=change_seq.asc&limit=200", null);
        check(data.isArray(), "Finans yanıtı geçersiz.");
        List<Row> rows = new ArrayList<>();
        for (var item : data) {
            String kind = item.path("entity_kind").asText(), id = item.path("entity_id").asText();
            check(account.equals(item.path("user_id").asText()) && JournalStore.id(id)
                && (kind.equals("expense") || (kind.equals("bank") && id.equals("ziraat"))
                    || (kind.equals("card_debt") && id.matches("(world|combo)-[0-9]{4}-(0[1-9]|1[0-2])")))
                && item.path("is_deleted").isBoolean() && item.path("payload").isObject()
                && item.path("row_version").asLong() > 0, "Finans kaydı geçersiz.");
            rows.add(new Row(kind + ":" + id, item.path("row_version").asLong(), item.path("change_seq").asLong(),
                item.get("is_deleted").asBoolean() ? null : item.get("payload")));
        }
        return rows;
    }

    @Override public Row apply(Operation op) throws Exception {
        String[] key = op.key().split(":", 2);
        return row(call("/rest/v1/rpc/aos_apply_change", Map.of(
                "p_entity_kind", key[0], "p_entity_id", key[1], "p_expected_version", op.expected(),
                "p_operation_id", op.operationId(), "p_is_deleted", op.value() == null,
                "p_payload", op.value() == null ? JSON.createObjectNode() : op.value())));
    }

    private Row row(JsonNode data) throws IOException {
        String kind = data.path("entity_kind").asText(""), id = data.path("entity_id").asText("");
        check(account.equals(data.path("user_id").asText()) && JournalStore.id(id)
                && Set.of("task_list", "task", "activity").contains(kind)
                && data.path("row_version").isIntegralNumber() && data.get("row_version").asLong() > 0
                && data.path("change_seq").isIntegralNumber() && data.get("change_seq").asLong() > 0
                && data.path("is_deleted").isBoolean(), "Kayıt veya hesap bilgisi geçersiz.");
        JsonNode value = data.get("is_deleted").asBoolean() ? null : MobileProfile.normalize(kind, id, data.get("payload"));
        return new Row(kind + ":" + id, data.get("row_version").asLong(), data.get("change_seq").asLong(), value);
    }
}

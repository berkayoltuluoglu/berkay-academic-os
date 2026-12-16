package org.example;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import java.io.*;
import java.net.http.HttpRequest;
import java.nio.ByteBuffer;
import java.nio.file.*;
import org.junit.jupiter.api.io.TempDir;
import java.util.*;
import java.util.concurrent.Flow;
import static org.example.PlanningFiles.JSON;
import static org.example.SupabaseMobileApi.Response;
import static org.junit.jupiter.api.Assertions.*;

class SupabaseMobileApiTest {
    private final String account = UUID.randomUUID().toString();

    private Response session(String token) {
        return new Response(200, JSON.valueToTree(Map.of("user", Map.of("id",account,"email","test@example.invalid"),
                "access_token",token,"refresh_token","fake-refresh","expires_in",3600)));
    }

    private JsonNode body(HttpRequest request) throws IOException {
        var bytes = new ByteArrayOutputStream();
        request.bodyPublisher().orElseThrow().subscribe(new Flow.Subscriber<>() {
            public void onSubscribe(Flow.Subscription s) { s.request(Long.MAX_VALUE); }
            public void onNext(ByteBuffer data) {
                byte[] part = new byte[data.remaining()];
                data.get(part);
                bytes.writeBytes(part);
            }
            public void onError(Throwable t) { fail(t); }
            public void onComplete() {}
        });
        return JSON.readTree(bytes.toByteArray());
    }

    @Test void samePublicConfigSessionRefreshRpcAndLocalLogout() throws Exception {
        var requests = new ArrayList<HttpRequest>();
        var operation = new MobileSync.Operation("task_list:genel",0,UUID.randomUUID().toString(),
                JSON.createObjectNode().put("id","genel").put("name","Genel"));
        var api = new SupabaseMobileApi(request -> {
            requests.add(request);
            assertEquals("https",request.uri().getScheme());
            assertTrue(request.headers().firstValue("apikey").orElseThrow().startsWith("sb_publishable_"));
            return switch (requests.size()) {
                case 1 -> {
                    assertEquals("grant_type=password",request.uri().getQuery());
                    assertFalse(request.uri().toString().contains("test-password"));
                    assertEquals("test-password",body(request).path("password").asText());
                    yield session("initial");
                }
                case 2 -> new Response(401,JSON.createObjectNode());
                case 3 -> {
                    assertEquals("grant_type=refresh_token",request.uri().getQuery());
                    assertEquals("fake-refresh",body(request).path("refresh_token").asText());
                    yield session("renewed");
                }
                case 4 -> {
                    assertEquals("Bearer renewed",request.headers().firstValue("Authorization").orElseThrow());
                    assertTrue(request.uri().getQuery().contains("change_seq=gt.42"));
                    yield new Response(200,JSON.createArrayNode());
                }
                case 5 -> {
                    assertEquals("/rest/v1/rpc/aos_apply_change",request.uri().getPath());
                    var op = body(request);
                    assertEquals(operation.operationId(),op.get("p_operation_id").asText());
                    assertEquals(0,op.get("p_expected_version").asInt());
                    assertFalse(op.get("p_is_deleted").asBoolean());
                    yield new Response(200,JSON.valueToTree(Map.of("user_id",account,"entity_kind","task_list",
                            "entity_id","genel","row_version",1,"change_seq",43,"is_deleted",false,"payload",op.get("p_payload"))));
                }
                case 6 -> new Response(409,JSON.createObjectNode().put("code","40001"));
                case 7 -> {
                    assertEquals("scope=local",request.uri().getQuery());
                    yield new Response(204,JSON.nullNode());
                }
                default -> throw new AssertionError();
            };
        });
        api.signIn("test@example.invalid","test-password");
        assertEquals(account,api.account());
        assertTrue(api.pull(42).isEmpty());
        assertEquals(operation.value(),api.apply(operation).value());
        assertThrows(MobileSync.VersionConflict.class, () -> api.apply(operation));
        api.signOut();
        assertNull(api.account());
        assertThrows(SupabaseMobileApi.SignedOut.class, () -> api.pull(0));
    }

    @Test void previewDoesNotSendAndPollRecoversAfterFirstUploadFails(@TempDir Path root) throws Exception {
        var requests = new ArrayList<HttpRequest>();
        var server = new LinkedHashMap<String,JsonNode>();
        var controller = new MobileSyncController(root, Runnable::run, () -> {}, () -> {}, () ->
                new SupabaseMobileApi(request -> {
                    requests.add(request);
                    String path = request.uri().getPath();
                    if (path.endsWith("/token")) return session("fake-access");
                    if (path.endsWith("/logout")) return new Response(204,JSON.nullNode());
                    if (path.endsWith("/aos_finance_feed") || path.endsWith("/aos_finance")) return new Response(404, JSON.createObjectNode());
                    if (path.endsWith("/aos_records")) return new Response(200,JSON.createArrayNode());
                    if (requests.stream().filter(r -> r.uri().getPath().endsWith("/aos_apply_change")).count() == 1) throw new java.net.ConnectException();
                    var op = body(request);
                    var row = JSON.valueToTree(Map.of("user_id",account,"entity_kind","task_list",
                            "entity_id",op.path("p_entity_id").asText(),"row_version",1,"change_seq",server.size()+1,
                            "is_deleted",false,"payload",op.get("p_payload")));
                    server.put(op.path("p_entity_id").asText(),row);
                    return new Response(200,row);
                }));
        controller.login("test@example.invalid","test-password");
        assertEquals("test@example.invalid", controller.email());
        assertEquals(3, controller.preview().lists());
        controller.poll();
        assertEquals(1,requests.size());
        assertFalse(Files.exists(root.resolve(MobileSync.FILE)));
        controller.synchronize(null);
        assertTrue(server.isEmpty());
        assertNull(controller.preview());
        controller.poll();
        assertEquals(3,server.size());
        var writes = requests.stream().filter(r -> r.uri().getPath().endsWith("/aos_apply_change")).toList();
        assertEquals(body(writes.get(0)), body(writes.get(1)));
        String index = Files.readString(root.resolve(MobileSync.FILE));
        for (String secret : List.of("fake-access","test-password","fake-refresh")) assertFalse(index.contains(secret));
        controller.logout();
        int count = requests.size();
        controller.poll();
        assertEquals(count, requests.size());
        assertEquals("",controller.email());
    }

    @Test void foreignAccountAndInvalidActivityRejected() throws Exception {
        var api = new SupabaseMobileApi(request -> request.uri().getPath().contains("token") ? session("access")
                : new Response(200, JSON.createArrayNode().add(JSON.valueToTree(Map.of("user_id",UUID.randomUUID().toString(),
                "entity_kind","task","entity_id","a","row_version",1,"change_seq",1,"is_deleted",true,"payload",Map.of())))));
        api.signIn("test@example.invalid","test");
        assertThrows(IOException.class, () -> api.pull(0));
        assertThrows(IOException.class, () -> MobileProfile.normalize("activity","a",
                JSON.valueToTree(Map.of("date","2025-10-20","title","İş","start","","end","","minutes",0,"taskId","","focusId","f"))));
    }
}

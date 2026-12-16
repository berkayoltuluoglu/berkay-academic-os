package org.example;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import java.io.IOException;
import java.nio.file.*;
import java.time.*;
import java.util.*;
import static org.example.MobileSync.*;
import static org.example.PlanningFiles.JSON;
import static org.junit.jupiter.api.Assertions.*;

class MobileSyncTest {
    @TempDir Path root;
    private final Server server = new Server();

    static class Server implements Api {
        String user = UUID.randomUUID().toString();
        final Map<String,Row> rows = new LinkedHashMap<>();
        final Map<Operation,Row> receipts = new HashMap<>();
        int sequence, calls;
        boolean loseReply, offline;
        Runnable race;
        @Override public String account() { return user; }
        @Override public List<Row> pull(long cursor) throws IOException {
            if (offline) throw new IOException("offline");
            return rows.values().stream().filter(r -> r.sequence() > cursor)
                    .sorted(Comparator.comparingLong(Row::sequence)).limit(200).toList();
        }
        Row write(String key, JsonNode value) {
            var row = new Row(key, rows.containsKey(key) ? rows.get(key).version()+1 : 1, ++sequence, value);
            rows.put(key,row);
            return row;
        }
        @Override public Row apply(Operation op) throws IOException {
            calls++;
            if (offline) throw new IOException("offline");
            if (race != null) { race.run(); race = null; }
            if (receipts.containsKey(op)) return receipts.get(op);
            if (op.expected() != (rows.containsKey(op.key()) ? rows.get(op.key()).version() : 0))
                throw new VersionConflict();
            Row saved = write(op.key(), op.value());
            receipts.put(op, saved);
            if (loseReply) { loseReply = false; throw new IOException("lost response"); }
            return saved;
        }
    }

    @Test void phoneFinanceIsCachedReadOnlyAndHonoursTombstones() throws Exception {
        var api = new Server() {
            @Override public List<Row> finance(long cursor) {
                return cursor == 0 ? List.of(new Row("expense:a",1,1,JSON.createObjectNode().put("cents",1200)))
                    : cursor == 1 ? List.of(new Row("expense:a",2,2,null)) : List.of();
            }
        };
        var sync = new MobileSync(root, api);
        sync.synchronize(sync.preview(), null);
        assertEquals(1200, phoneFinance(root).get("expense:a").get("cents").asInt());
        new MobileSync(root, api).synchronize(null, null);
        assertTrue(phoneFinance(root).isEmpty());
        assertTrue(api.rows.keySet().stream().noneMatch(k -> k.startsWith("expense:")));
        assertFalse(Files.exists(root.resolve("data/finance/ledger.json")));
    }

    private ObjectNode phoneTask(String title) throws IOException {
        var p = JSON.createObjectNode().put("description", "").put("title", title).putNull("date")
                .put("listId","genel").put("priority","Normal").put("status","Bekliyor")
                .put("estimatedMinutes",0).put("loggedMinutes",0).putNull("dueTime");
        p.putArray("subtasks");
        return (ObjectNode) MobileProfile.normalize("task", "a", p);
    }

    private List<TaskItem> tasks() { return new TaskStorageService(root.resolve("data/tasks.json")).loadTasks(); }
    private void save(TaskItem task) { new TaskStorageService(root.resolve("data/tasks.json")).saveTasks(List.of(task)); }
    private MobileSync connect() throws Exception {
        var service = new MobileSync(root,server);
        service.synchronize(service.preview(),null);
        return service;
    }

    @Test void reviewRequiredAndAccountCannotChange() throws Exception {
        var service = new MobileSync(root,server);
        var preview = service.preview();
        assertEquals(3,preview.lists());
        assertFalse(Files.exists(root.resolve(FILE)));
        assertThrows(IOException.class, () -> service.synchronize(null,null));
        save(new TaskItem("a","Bir",null,"","Bekliyor"));
        assertThrows(IOException.class, () -> service.synchronize(preview,null));
        assertTrue(server.rows.isEmpty());
        service.synchronize(service.preview(),null);
        server.user = UUID.randomUUID().toString();
        assertThrows(IOException.class, service::preview);
        assertThrows(IOException.class, () -> service.synchronize(null,null));
    }

    @Test void twoProfilesExchangeListsTasksAndJournalIncludingOfflineChanges() throws Exception {
        var task = new TaskItem("a","Sunum",LocalDate.of(2027,1,20),"not","Bekliyor");
        task.setSubtasks(List.of(new TaskItem.Subtask("s","Özet",true)));
        task.setDueTime(LocalTime.of(17,15));
        save(task);
        var record = new JournalStore.Activity("e","2025-01-01","Araştırma","09:00","09:30",30,"a","");
        var doc = JournalStore.empty().withPlacements(Map.of("a",new JournalStore.Placement("dersler","private-course")))
                .withActivities(List.of(record,new JournalStore.Activity("o","2025-01-01","Özel","","",0,"a","focus")));
        JournalStore.save(root,doc);
        var a = connect();
        assertFalse(server.rows.containsKey("activity:o"));
        assertFalse(server.rows.get("task:a").value().toString().contains("private-course"));
        Path other = root.resolve("other");
        var b = new MobileSync(other,server);
        b.synchronize(b.preview(),null);
        assertEquals(record,JournalStore.load(other).activities().getFirst());
        var second = new TaskStorageService(other.resolve("data/tasks.json"));
        var copy = second.loadTasks().getFirst();
        assertEquals(task.getSubtasks(),copy.getSubtasks());
        assertEquals(task.getDueTime(),copy.getDueTime());
        copy.setStatus("Tamamlandı");
        second.saveTasks(List.of(copy));
        server.offline = true;
        assertThrows(IOException.class, () -> b.synchronize(null,null));
        server.offline = false;
        new MobileSync(other,server).synchronize(null,null);
        a.synchronize(null,null);
        assertEquals("Tamamlandı",tasks().getFirst().getStatus());
        assertEquals(doc,JournalStore.load(root));
        int sent = server.calls;
        a.synchronize(null,null);
        b.synchronize(null,null);
        assertEquals(sent,server.calls);
    }

    @Test void lostResponseAndLocalEditDuringRestartDoNotDuplicate() throws Exception {
        var service = connect();
        save(new TaskItem("a","İlk",null,"","Bekliyor"));
        server.loseReply = true;
        assertThrows(IOException.class, () -> service.synchronize(null,null));
        save(new TaskItem("a","Yeni",null,"","Bekliyor"));
        new MobileSync(root,server).synchronize(null,null);
        assertEquals(2,server.rows.get("task:a").version());
        assertEquals("Yeni",server.rows.get("task:a").value().path("title").asText());
        assertEquals(5,server.receipts.size());
    }

    @Test void deletedOperationReplaysWithItsOriginalIdAfterRestart() throws Exception {
        save(new TaskItem("a","İlk",null,"","Bekliyor"));
        var service = connect();
        new TaskStorageService(root.resolve("data/tasks.json")).saveTasks(List.of());
        server.loseReply = true;
        assertThrows(IOException.class, () -> service.synchronize(null,null));
        new MobileSync(root,server).synchronize(null,null);
        assertNull(server.rows.get("task:a").value());
        assertEquals(2,server.rows.get("task:a").version());
        assertEquals(5,server.receipts.size());
        assertTrue(tasks().isEmpty());
    }

    @Test void raceAtWriteIsAConflictAndStaleDecisionNeverOverwrites() throws Exception {
        save(new TaskItem("a","İlk",null,"","Bekliyor"));
        var service = connect();
        save(new TaskItem("a","Yerel",null,"","Bekliyor"));
        var phone = phoneTask("Telefon");
        server.race = () -> server.write("task:a",phone);
        var conflict = service.synchronize(null,null).conflicts().getFirst();
        assertEquals("Yerel",tasks().getFirst().getTitle());
        server.write("task:a",phoneTask("Yeni sürüm"));
        var next = new MobileSync(root,server).synchronize(null,new Decision(conflict,true)).conflicts().getFirst();
        assertEquals("Yeni sürüm",next.remote().value().path("title").asText());
        assertTrue(service.synchronize(null,new Decision(next,false)).conflicts().isEmpty());
        assertEquals("Yeni sürüm",tasks().getFirst().getTitle());
        save(new TaskItem("a","Son",null,"","Bekliyor"));
        server.write("task:a",null);
        var deleted = service.synchronize(null,null).conflicts().getFirst();
        service.synchronize(null,new Decision(deleted,true));
        assertEquals("Son",server.rows.get("task:a").value().path("title").asText());
    }

    @Test void mobileTombstoneDetachesLinkedBlocksAndKeepsJournalMinutes() throws Exception {
        save(new TaskItem("a","İş",null,"","Bekliyor"));
        var sessions = new StudyStorageService(root.resolve("data/study/sessions.json"));
        sessions.load();
        sessions.save(List.of(new StudySession("block","İş","2025-01-01","08:00","09:00","",false,"a","",0)));
        JournalStore.save(root,JournalStore.empty().withActivities(List.of(
                new JournalStore.Activity("e","2025-01-01","Etkinlik","","",10,"a",""))));
        var service = connect();
        server.write("task:a",null);
        service.synchronize(null,null);
        assertTrue(tasks().isEmpty());
        assertEquals("",sessions.load().getFirst().taskId());
        assertEquals("",JournalStore.load(root).activities().getFirst().taskId());
        service.synchronize(null,null);
        assertNull(server.rows.get("task:a").value());
        assertEquals(10,server.rows.get("activity:e").value().get("minutes").asInt());
        JournalStore.save(root, JournalStore.empty());
        service.synchronize(null,null);
        assertNull(server.rows.get("activity:e").value());
    }

    @Test void nextPageAndInvalidDataCannotAdvanceCursorOrPartiallyCommit() throws Exception {
        var service = connect();
        for (int i=0;i<201;i++) server.write("task:k"+i,phoneTask("Kayıt " + i));
        var bytes = Files.readAllBytes(root.resolve(FILE));
        server.write("activity:bad",JSON.valueToTree(new JournalStore.Activity("bad","2025-01-01","İş","10:00","09:00",4,"","")));
        assertThrows(IOException.class, () -> service.synchronize(null,null));
        assertArrayEquals(bytes,Files.readAllBytes(root.resolve(FILE)));
        assertTrue(tasks().isEmpty());
        server.write("activity:bad",null);
        service.synchronize(null,null);
        assertEquals(201,tasks().size());
        assertEquals(3,server.calls);
    }

    @Test void mobilePayloadsKeepPlacementAndActivityLinkAndRejectNameCollision() throws Exception {
        var list = JSON.createObjectNode().put("name","Dersler").put("id","phone");
        server.write("task_list:phone",MobileProfile.normalize("task_list","phone",list));
        server.write("task:a",phoneTask("Okuma").put("listId","phone"));
        server.write("activity:e",MobileProfile.normalize("activity","e",JSON.valueToTree(Map.of(
                "title","Okuma","date","2025-01-01","start","","end","","minutes",30,"taskId","a","focusId",""))));
        assertThrows(IOException.class, this::connect);
        assertTrue(tasks().isEmpty());
        assertTrue(server.receipts.isEmpty());
        assertFalse(Files.exists(root.resolve(FILE)));
        server.write("task_list:phone",MobileProfile.normalize("task_list","phone",list.put("name","Mobil")));
        var service = connect();
        assertEquals("phone",JournalStore.load(root).placement("a").listId());
        assertEquals("a",JournalStore.load(root).activities().getFirst().taskId());
        assertEquals(3,server.calls);
        service.synchronize(null,null);
        assertEquals(3,server.calls);
    }

    @Test void concurrentDesktopSavePreventsCommitAndMissingFileIsNotMassDeletion() throws Exception {
        save(new TaskItem("a","Bir",null,"","Bekliyor"));
        var service = connect();
        byte[] state = Files.readAllBytes(root.resolve(FILE));
        try (var staged = new MobileProfile(root,state)) {
            save(new TaskItem("a","İki",null,"","Bekliyor"));
            assertThrows(IOException.class, () -> staged.commit(Map.of("task:a",phoneTask("Üç")),state));
        }
        assertEquals("İki",tasks().getFirst().getTitle());
        Files.delete(root.resolve("data/tasks.json"));
        assertThrows(IOException.class, () -> service.synchronize(null,null));
        assertNotNull(server.rows.get("task:a").value());
    }
}

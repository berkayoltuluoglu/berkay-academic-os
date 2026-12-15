package org.example;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.IOException;
import java.nio.file.*;
import java.time.*;
import java.util.*;
import static org.example.PlanningFiles.JSON;

/** Only portable fields cross this boundary. Course links and focus notes stay in the profile. */
final class MobileProfile implements AutoCloseable {
    private static final String TASKS = "data/tasks.json";
    private static final String SESSIONS = "data/study/sessions.json";
    private final Path root, stage;
    private final Map<String,byte[]> before;
    private final Map<String,JsonNode> local = new LinkedHashMap<>();
    private final Set<String> focusNotes = new HashSet<>();

    MobileProfile(Path root, byte[] expectedState) throws IOException {
        this.root = root;
        var files = new ArrayList<>(PlannerService.DOMAIN);
        files.addAll(List.of("data/time/focus-log.json", "data/focus.properties", MobileSync.FILE));
        before = PlanningFiles.consistentCapture(root, files);
        check(Arrays.equals(expectedState, before.get(MobileSync.FILE)), "Eşitleme başka bir yerde değişti.");
        stage = Files.createTempDirectory("academic-mobile-");
        try {
            for (var file : files) {
                if (file.equals(MobileSync.FILE) || before.get(file) == null) continue;
                Path path = stage.resolve(file);
                Files.createDirectories(path.getParent());
                Files.write(path, before.get(file));
            }
            var journal = JournalStore.load(stage);
            for (var list : journal.lists()) local.put("task_list:" + list.id(), JSON.valueToTree(list));
            for (var task : new TaskStorageService(stage.resolve(TASKS)).loadTasks()) {
                var payload = taskPayload(task, journal.placement(task.getId()).listId());
                task(task.getId(), payload);
                local.put("task:" + task.getId(), payload);
            }
            for (var activity : journal.activities()) {
                if (activity.focusId().isEmpty()) local.put("activity:" + activity.id(), JSON.valueToTree(activity));
                else focusNotes.add(activity.id());
            }
        } catch (IOException | RuntimeException e) {
            close();
            throw e;
        }
    }

    Map<String,JsonNode> records() { return Collections.unmodifiableMap(local); }

    void guardMissingFiles(Map<String,MobileSync.Base> bases) throws IOException {
        for (var entry : bases.entrySet()) {
            if (entry.getValue().hash().isEmpty()) continue;
            String key = entry.getKey();
            if (key.startsWith("task:")) check(before.get(TASKS) != null, "Görev dosyası bulunamadı. Eşitleme durdu.");
            if (key.startsWith("activity:") || (key.startsWith("task_list:") && !local.containsKey(key)))
                check(before.get(JournalStore.FILE) != null, "Günlük dosyası bulunamadı. Eşitleme durdu.");
        }
    }

    private static ObjectNode taskPayload(TaskItem t, String listId) {
        var node = JSON.createObjectNode().put("title", t.getTitle())
                .put("date", t.getDate() == null ? null : t.getDate().toString())
                .put("description", t.getDescription()).put("status", t.getStatus())
                .put("dueTime", t.getDueTime() == null ? null : t.getDueTime().toString())
                .put("priority", t.getPriority()).put("estimatedMinutes", t.getEstimatedMinutes())
                .put("loggedMinutes", t.getLoggedMinutes()).put("listId", listId);
        return node.set("subtasks", JSON.valueToTree(t.getSubtasks()));
    }

    private static TaskItem task(String id, JsonNode p) throws IOException {
        String date = p.path("date").asText(""), due = p.path("dueTime").asText("");
        check(p.path("title").isTextual() && !p.path("title").asText().isBlank() && p.path("title").asText().length() <= 1000
                && p.path("description").isTextual() && p.path("description").asText().length() <= 10000
                && p.path("status").isTextual() && !p.path("status").asText().isBlank() && p.path("status").asText().length() <= 80
                && p.path("priority").isTextual() && p.path("estimatedMinutes").isInt() && p.path("loggedMinutes").isInt()
                && p.path("subtasks").isArray() && JournalStore.id(p.path("listId").asText("")), "Görev bilgileri geçersiz.");
        TaskItem value = new TaskItem(id, p.get("title").asText(), date.isEmpty() ? null : LocalDate.parse(date),
                p.get("description").asText(), p.get("status").asText());
        if (!due.isEmpty()) value.setDueTime(LocalTime.parse(due));
        value.setPriority(p.get("priority").asText());
        value.setEstimatedMinutes(p.get("estimatedMinutes").intValue());
        value.setLoggedMinutes(p.get("loggedMinutes").intValue());
        value.setSubtasks(Arrays.asList(JSON.treeToValue(p.get("subtasks"), TaskItem.Subtask[].class)));
        TaskStorageService.validateDetails(value);
        return value;
    }

    // Canonical field order keeps fingerprints independent of PostgreSQL jsonb key ordering.
    static JsonNode normalize(String kind, String id, JsonNode p) throws IOException {
        check(JournalStore.id(id) && p != null && p.isObject() && (!p.has("id") || id.equals(p.get("id").textValue())),
                "Sunucudaki kayıt kimliği geçersiz.");
        try {
            return switch (kind) {
                case "task_list" -> {
                    check(p.path("name").isTextual() && !p.get("name").asText().isBlank()
                            && p.get("name").asText().length() <= 80, "Liste adı geçersiz.");
                    yield JSON.valueToTree(new JournalStore.TaskList(id, p.get("name").asText()));
                }
                case "task" -> taskPayload(task(id, p), p.get("listId").asText());
                case "activity" -> {
                    check(p.path("minutes").isInt() && p.path("focusId").asText("!").isEmpty(),
                            "Mobil faaliyet bilgisi geçersiz.");
                    var a = JSON.treeToValue(((ObjectNode)p).deepCopy().put("id", id), JournalStore.Activity.class);
                    JournalStore.validate(JournalStore.empty().withActivities(List.of(a)));
                    yield JSON.valueToTree(a);
                }
                default -> throw new IOException("Bilinmeyen mobil kayıt türü.");
            };
        } catch (RuntimeException invalid) {
            throw new IOException("Mobil kayıt doğrulanamadı.", invalid);
        }
    }

    void commit(Map<String,JsonNode> changes, byte[] state) throws Exception {
        var after = new LinkedHashMap<String,byte[]>();
        if (!changes.isEmpty()) {
            // Reuse desktop deletion rules for active timers, linked blocks and credited work.
            for (var e : changes.entrySet()) {
                if (e.getKey().startsWith("task:") && e.getValue() == null)
                    JournalCommands.apply(stage, new PlannerCommand.DeleteTask(e.getKey().substring(5)));
            }
            var journal = JournalStore.load(stage);
            var lists = new LinkedHashMap<String,JournalStore.TaskList>();
            journal.lists().forEach(l -> lists.put(l.id(), l));
            var placements = new LinkedHashMap<>(journal.placements());
            var activities = new LinkedHashMap<String,JournalStore.Activity>();
            journal.activities().forEach(a -> activities.put(a.id(), a));
            var store = new TaskStorageService(stage.resolve(TASKS));
            var tasks = new LinkedHashMap<String,TaskItem>();
            store.loadTasks().forEach(t -> tasks.put(t.getId(), t));
            var today = LocalDate.now(ZoneId.of(PlanningPreferences.load(stage).timezone()));
            for (var e : changes.entrySet()) {
                String[] key = e.getKey().split(":", 2);
                String id = key[1];
                var p = e.getValue();
                switch (key[0]) {
                    case "task_list" -> {
                        if (p == null) lists.remove(id);
                        else lists.put(id, new JournalStore.TaskList(id, p.get("name").asText()));
                    }
                    case "task" -> {
                        if (p == null) continue;
                        tasks.put(id, task(id, p));
                        placements.put(id, new JournalStore.Placement(p.get("listId").asText(), journal.placement(id).courseId()));
                    }
                    case "activity" -> {
                        check(!focusNotes.contains(id), "Sayaç kaydı mobil faaliyetle değiştirilemez.");
                        if (p == null) activities.remove(id);
                        else {
                            var a = JSON.treeToValue(p, JournalStore.Activity.class);
                            check(!LocalDate.parse(a.date()).isAfter(today), "Gelecek tarihli faaliyet alınamadı.");
                            activities.put(id, a);
                        }
                    }
                    default -> throw new IOException("Geçersiz kayıt türü.");
                }
            }
            for (var placement : placements.entrySet()) {
                var p = placement.getValue();
                if (!lists.containsKey(p.listId())) {
                    check(changes.containsKey("task_list:" + p.listId()), "Görevin listesi henüz eşitlenmedi.");
                    placement.setValue(new JournalStore.Placement("genel", p.courseId()));
                }
            }
            for (var e : activities.entrySet()) {
                var a = e.getValue();
                if (a.focusId().isEmpty() && !a.taskId().isEmpty() && !tasks.containsKey(a.taskId()))
                    e.setValue(new JournalStore.Activity(a.id(), a.date(), a.title(), a.start(), a.end(), a.minutes(), "", ""));
            }
            if (changes.keySet().stream().anyMatch(k -> k.startsWith("task:")))
                store.saveTasks(List.copyOf(tasks.values()));
            var names = new HashSet<String>();
            for (var list : lists.values()) {
                check(names.add(list.name().trim().toLowerCase(Locale.forLanguageTag("tr"))),
                        "İki farklı liste aynı adı taşıyor (" + list.name() + "). Masaüstünde liste adını değiştirip tekrar eşitle.");
            }
            JournalStore.save(stage, new JournalStore.Document(1, List.copyOf(lists.values()), placements, List.copyOf(activities.values())));
            PlannerService.validateDomain(PlanningFiles.capture(stage, PlannerService.DOMAIN));
            after.putAll(PlanningFiles.capture(stage, List.of(TASKS, SESSIONS, JournalStore.FILE)));
        }
        after.put(MobileSync.FILE, state);
        PlanningFiles.commit(root, before, after);
    }

    static void check(boolean valid, String message) throws IOException {
        if (!valid) throw new IOException(message);
    }

    @Override public void close() throws IOException {
        try (var paths = Files.walk(stage)) {
            for (var path : paths.sorted(Comparator.reverseOrder()).toList()) Files.deleteIfExists(path);
        }
    }
}

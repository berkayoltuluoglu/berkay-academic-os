package org.example;

import com.fasterxml.jackson.databind.JsonNode;
import java.io.IOException;
import java.nio.file.Path;
import java.util.*;

import static org.example.MobileProfile.check;
import static org.example.PlanningFiles.JSON;

/** Three-way merge using the last acknowledged content hash, never the device clock. */
final class MobileSync {
    static final String FILE = "data/sync/mobile.json";
    interface Api {
        String account();
        List<Row> pull(long cursor) throws Exception;
        default List<Row> finance(long cursor) throws Exception { return List.of(); }
        Row apply(Operation operation) throws Exception;
    }
    static final class VersionConflict extends IOException {}
    static final class Rejected extends IOException {}
    // Jackson reads a JSON null into NullNode for JsonNode record components.
    // Keep a deletion identical before and after writing the queue to disk.
    record Row(String key, long version, long sequence, JsonNode value) {
        Row { if (value != null && value.isNull()) value = null; }
    }
    record Operation(String key, long expected, String operationId, JsonNode value) {
        Operation { if (value != null && value.isNull()) value = null; }
    }
    record Base(long version, String hash) {}
    record Conflict(Row remote, JsonNode local) {}
    record Decision(Conflict conflict, boolean keepLocal) {}
    record Preview(String account, int tasks, int lists, int activities, String fingerprint) {}
    record Result(boolean changed, List<Conflict> conflicts) {}
    private record State(int schema, String account, long cursor, Map<String,Base> bases,
                         Map<String,Row> conflicts, List<Operation> pending, long financeCursor, Map<String, JsonNode> finance) {
        State { if (finance == null) finance = new LinkedHashMap<>(); }
    }

    static Map<String,JsonNode> phoneFinance(Path root) throws IOException {
        byte[] data = PlanningFiles.bytes(root, FILE);
        return data == null ? Map.of() : JSON.readValue(data, State.class).finance;
    }

    private final Path root;
    private final Api api;
    private byte[] baseline;
    private State state;
    private boolean committed;
    boolean committed() { return committed; }

    MobileSync(Path root, Api api) { this.root = root; this.api = api; }

    private void load() throws IOException {
        baseline = PlanningFiles.bytes(root, FILE);
        state = baseline == null ? new State(1, api.account(), 0, new LinkedHashMap<>(), new LinkedHashMap<>(), new ArrayList<>(), 0, new LinkedHashMap<>())
                : JSON.readValue(baseline, State.class);
        check(state.schema == 1 && state.cursor >= 0 && state.bases != null && state.conflicts != null && state.pending != null,
                "Mobil eşitleme dosyası geçersiz.");
        check(api.account().equals(state.account), "Bu profil başka bir mobil hesaba bağlı.");
    }

    Preview preview() throws IOException {
        load();
        try (var profile = new MobileProfile(root, baseline)) {
            profile.guardMissingFiles(state.bases);
            return preview(profile.records());
        }
    }

    private Preview preview(Map<String,JsonNode> records) throws IOException {
        int lists = 0, tasks = 0, activities = 0;
        for (var key : records.keySet()) {
            if (key.startsWith("task_list:")) lists++;
            else if (key.startsWith("task:")) tasks++;
            else activities++;
        }
        return new Preview(state.account, tasks, lists, activities, hash(JSON.valueToTree(records)));
    }

    private static String hash(JsonNode value) throws IOException {
        return value == null ? "" : PlanningFiles.hash(JSON.writeValueAsBytes(value));
    }

    // A new connection must present the preview the user approved. Subsequent polls
    // are permitted only while the same profile binding still exists.
    Result synchronize(Preview approval, Decision decision) throws Exception {
        committed = false;
        load();
        check(baseline != null || approval != null, "İlk bağlantı onayı gerekiyor.");
        if (approval != null) check(approval.equals(preview()), "Kayıtlar değişti. Yeni önizleme için tekrar onay gerekiyor.");
        if (!state.pending.isEmpty()) drain();
        boolean changed = false;
        List<Conflict> conflicts = new ArrayList<>();
        for (int attempt = 0; attempt < 2; attempt++) {
            long financeCursor = state.financeCursor;
            while (true) {
                var page = api.finance(financeCursor);
                for (Row row : page) {
                    check(row.sequence > financeCursor, "Finans değişiklik sırası geçersiz.");
                    financeCursor = row.sequence;
                    if (row.value == null) state.finance.remove(row.key);
                    else state.finance.put(row.key, row.value);
                }
                if (page.size() < 200) break;
            }
            var incoming = new LinkedHashMap<>(state.conflicts);
            long cursor = state.cursor;
            while (true) {
                var page = api.pull(cursor);
                for (Row row : page) {
                    check(row.sequence > cursor && row.version > 0, "Sunucu değişiklik sırası geçersiz.");
                    cursor = row.sequence;
                    var base = state.bases.get(row.key);
                    if (base == null || row.version > base.version) incoming.put(row.key, row);
                }
                if (page.size() < 200) break;
            }
            try (var profile = new MobileProfile(root, baseline)) {
                profile.guardMissingFiles(state.bases);
                var local = profile.records();
                if (baseline == null) check(approval.equals(preview(local)), "Kayıtlar değişti. Yeni önizleme için tekrar onay gerekiyor.");
                var keys = new LinkedHashSet<>(local.keySet());
                keys.addAll(state.bases.keySet());
                keys.addAll(incoming.keySet());
                var changes = new LinkedHashMap<String,JsonNode>();
                conflicts.clear();
                state.conflicts.clear();
                for (String key : keys) {
                    var here = local.get(key);
                    var base = state.bases.getOrDefault(key, new Base(0, ""));
                    var remote = incoming.get(key);
                    String localHash = hash(here);
                    if (remote != null) {
                        String remoteHash = hash(remote.value);
                        boolean same = remoteHash.equals(localHash);
                        boolean edited = !localHash.equals(base.hash) && (base.version == 0 || !remoteHash.equals(base.hash));
                        var conflict = new Conflict(remote, here);
                        if (!same && edited && (decision == null || !conflict.equals(decision.conflict))) {
                            conflicts.add(conflict);
                            state.conflicts.put(key, remote);
                            continue;
                        }
                        base = new Base(remote.version, remoteHash);
                        state.bases.put(key, base);
                        if (same) continue;
                        if (!edited || !decision.keepLocal) {
                            changes.put(key, remote.value);
                            continue;
                        }
                    }
                    if (!localHash.equals(base.hash))
                        state.pending.add(new Operation(key, base.version, UUID.randomUUID().toString(), here));
                }
                // Create lists before tasks, tasks before activities. Reverse for removals.
                state.pending.sort(Comparator.comparingInt(MobileSync::order));
                state = new State(1, state.account, cursor, state.bases, state.conflicts, state.pending, financeCursor, state.finance);
                byte[] next = JSON.writeValueAsBytes(state);
                if (!changes.isEmpty() || !Arrays.equals(baseline, next)) profile.commit(changes, next);
                baseline = next;
                committed = true;
                changed |= !changes.isEmpty();
            }
            if (!drain()) return new Result(changed, List.copyOf(conflicts));
            decision = null;
        }
        throw new IOException("Kayıtlar yeniden değişti. Eşitleme tekrar denenecek.");
    }

    private static int order(Operation op) {
        int order = op.key.startsWith("task_list:") ? 0 : op.key.startsWith("task:") ? 1 : 2;
        return op.value == null ? 5 - order : order;
    }

    // Persist requests before the first send. A lost response reuses the exact same
    // operation ID and body, even if the local record has since changed or disappeared.
    private boolean drain() throws Exception {
        boolean retry = false;
        int completed = 0;
        try {
            for (var op : state.pending) {
                check(api.account().equals(state.account), "Mobil hesap değişti.");
                try {
                    Row saved = api.apply(op);
                    check(saved.key.equals(op.key) && saved.version == op.expected + 1 && Objects.equals(saved.value, op.value),
                            "İşlem onayı doğrulanamadı.");
                    state.bases.put(op.key, new Base(saved.version, hash(op.value)));
                } catch (VersionConflict race) {
                    retry = true;
                } catch (Rejected rejected) {
                    // A definitive validation failure cannot have committed. Rebuild
                    // from the editable source next time instead of replaying it forever.
                    completed++;
                    throw new IOException("Sunucu kaydı kabul etmedi (" + op.key + ").", rejected);
                }
                completed++;
            }
        } finally {
            if (completed > 0) {
                state.pending.subList(0, completed).clear();
                byte[] next = JSON.writeValueAsBytes(state);
                PlanningFiles.commit(root, Map.of(FILE, baseline), Map.of(FILE, next));
                baseline = next;
            }
        }
        return retry;
    }
}

package org.example;

import com.fasterxml.jackson.databind.JsonNode;
import javafx.geometry.Insets;
import javafx.scene.control.*;
import javafx.scene.layout.*;
import java.util.*;

final class MobileSyncPane {
    private final MobileSyncController controller;
    private final VBox pane = new VBox(14);
    private final TextField email = new TextField();
    private final PasswordField password = new PasswordField();
    private final Label account = new Label(), preview = new Label(), status = new Label();
    private final Button connect = new Button("Giriş yap"), sync = new Button(), logout = new Button("Çıkış");
    private final VBox login = new VBox(10, email, password, connect);
    private final VBox session = new VBox(10, account, preview, new FlowPane(8, 8, sync, logout));
    private final ListView<MobileSync.Conflict> differences = new ListView<>();
    private final Button local = new Button("Bilgisayardaki kalsın"), remote = new Button("Sunucudaki kalsın");
    private final VBox conflicts = new VBox(8, new Label("Çakışmalar"), differences, new FlowPane(8, 8, local, remote));

    MobileSyncPane(MobileSyncController controller) {
        this.controller = controller;
        email.setId("mobile-email");
        email.setPromptText("Academic OS e-postası");
        password.setId("mobile-password");
        password.setPromptText("Şifre");
        password.setOnAction(e -> connect.fire());
        connect.setId("mobile-login");
        connect.disableProperty().bind(email.textProperty().isEmpty().or(password.textProperty().isEmpty()));
        connect.setOnAction(e -> {
            controller.login(email.getText(), password.getText());
            password.clear();
        });
        login.setMaxWidth(380);
        account.getStyleClass().add("sayfa-baslik");
        preview.setWrapText(true);
        status.setWrapText(true);
        status.setId("mobile-status");
        sync.setId("mobile-sync");
        sync.setOnAction(e -> controller.synchronize(null));
        logout.setOnAction(e -> controller.logout());
        logout.setId("mobile-logout");
        local.setOnAction(e -> resolve(true));
        remote.setOnAction(e -> resolve(false));
        local.disableProperty().bind(differences.getSelectionModel().selectedItemProperty().isNull());
        remote.disableProperty().bind(differences.getSelectionModel().selectedItemProperty().isNull());
        differences.setCellFactory(v -> new ListCell<>() {
            @Override protected void updateItem(MobileSync.Conflict c, boolean empty) {
                super.updateItem(c, empty);
                setText(empty || c == null ? null : "Bilgisayar · " + describe(c.local(), c.remote().value())
                        + "\nSunucu · " + describe(c.remote().value(), c.local()));
            }
        });
        pane.setPadding(new Insets(18));
        pane.getChildren().addAll(login, session, status, conflicts);
        VBox.setVgrow(conflicts, Priority.ALWAYS);
        VBox.setVgrow(differences, Priority.ALWAYS);
        render();
    }

    private static String describe(JsonNode p, JsonNode other) {
        if (p == null) return "Silinmiş";
        var result = new StringJoiner(" · ").add(p.path("title").asText(p.path("name").asText()));
        Map<String,String> labels = Map.ofEntries(Map.entry("date","Tarih"), Map.entry("status","Durum"),
                Map.entry("dueTime","Saat"), Map.entry("minutes","Dakika"), Map.entry("start","Başlangıç"),
                Map.entry("end","Bitiş"), Map.entry("description","Not"), Map.entry("priority","Öncelik"),
                Map.entry("estimatedMinutes","Tahmin"), Map.entry("loggedMinutes","Çalışma"),
                Map.entry("listId","Liste"), Map.entry("taskId","Görev"), Map.entry("subtasks","Alt görevler"));
        labels.forEach((field, label) -> {
            var value = p.path(field);
            if (!value.isMissingNode() && (other == null || !value.equals(other.path(field))))
                result.add(label + " " + (value.isArray() ? value.toString() : value.asText("—")));
        });
        return result.toString();
    }

    private void resolve(boolean keepLocal) {
        var chosen = differences.getSelectionModel().getSelectedItem();
        if (chosen != null) controller.synchronize(new MobileSync.Decision(chosen, keepLocal));
    }

    VBox build() { return pane; }

    void render() {
        boolean signedIn = !controller.email().isEmpty();
        var info = controller.preview();
        pane.setDisable(controller.busy());
        login.setVisible(!signedIn); login.setManaged(!signedIn);
        session.setVisible(signedIn); session.setManaged(signedIn);
        account.setText(controller.email());
        preview.setText(info == null ? "Otomatik eşitleme · 30 saniye" :
                "Bu hesapla iki yönlü eşitlenecek masaüstü verileri\n" + info.tasks() + " görev · "
                + info.lists() + " liste · " + info.activities() + " faaliyet\nGörev notları ve alt görevler dahil.");
        sync.setText(info == null ? "Şimdi eşitle" : "Eşitlemeyi başlat");
        status.setText(controller.status());
        if (!differences.getItems().equals(controller.conflicts())) differences.getItems().setAll(controller.conflicts());
        conflicts.setVisible(!differences.getItems().isEmpty()); conflicts.setManaged(conflicts.isVisible());
    }
}

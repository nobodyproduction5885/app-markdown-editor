fn main() {
    tauri_build::try_build(tauri_build::Attributes::new()
        .app_manifest(tauri_build::AppManifest::new().commands(&["new_document", "open_document_dialog", "reload_document", "release_document", "save_document", "check_external_change", "read_preview_asset", "write_recovery", "list_recovery", "discard_recovery", "restore_recovery", "read_settings", "write_settings", "open_external_url", "pending_launch_requests", "open_launch_request"])))
        .expect("Failed to generate the document command ACL");
}

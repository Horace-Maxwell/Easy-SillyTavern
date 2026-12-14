// Cardsmith as a desktop app: a window around the standalone page (standalone/), plus the few things a
// web page cannot do well: call any model without CORS (http), and save files where the user picks (dialog, fs).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .run(tauri::generate_context!())
        .expect("Cardsmith could not start");
}

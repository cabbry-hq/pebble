fn main() {
    // tauri-build watches tauri.conf.json and capabilities only: without this,
    // a new icon never reaches the exe's resources or the default window icon.
    println!("cargo:rerun-if-changed=icons");
    tauri_build::build()
}

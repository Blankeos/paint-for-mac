// Prevents an additional console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::{AboutMetadata, CustomMenuItem, Manager, Menu, MenuItem, Submenu};

fn action(id: &str, label: &str, accelerator: &str) -> CustomMenuItem {
    CustomMenuItem::new(id, label).accelerator(accelerator)
}

fn build_menu() -> Menu {
    let mut menu = Menu::new();

    // On macOS the first submenu is the application menu.
    #[cfg(target_os = "macos")]
    {
        menu = menu.add_submenu(Submenu::new(
            "Paint for Mac",
            Menu::new()
                .add_native_item(MenuItem::About(
                    "Paint for Mac".to_string(),
                    AboutMetadata::default(),
                ))
                .add_native_item(MenuItem::Separator)
                .add_native_item(MenuItem::Services)
                .add_native_item(MenuItem::Separator)
                .add_native_item(MenuItem::Hide)
                .add_native_item(MenuItem::HideOthers)
                .add_native_item(MenuItem::ShowAll)
                .add_native_item(MenuItem::Separator)
                .add_native_item(MenuItem::Quit),
        ));
    }

    let file_menu = Submenu::new(
        "File",
        Menu::new()
            .add_item(action("new", "New Canvas", "CmdOrCtrl+N"))
            .add_item(action("open", "Open Image…", "CmdOrCtrl+O"))
            .add_item(action("export", "Export PNG…", "CmdOrCtrl+S"))
            .add_native_item(MenuItem::Separator)
            .add_native_item(MenuItem::CloseWindow),
    );
    menu = menu.add_submenu(file_menu);

    // Canvas actions use custom items and are forwarded to the webview. Paste stays a native
    // item so WKWebView delivers a real paste event (with clipboard image data) to the page and
    // keeps normal text-field pasting working.
    let edit_menu = Submenu::new(
        "Edit",
        Menu::new()
            .add_item(action("undo", "Undo", "CmdOrCtrl+Z"))
            .add_item(action("redo", "Redo", "CmdOrCtrl+Shift+Z"))
            .add_native_item(MenuItem::Separator)
            .add_item(action("cut", "Cut", "CmdOrCtrl+X"))
            .add_item(action("copy", "Copy", "CmdOrCtrl+C"))
            .add_native_item(MenuItem::Paste)
            .add_item(action("select-all", "Select All", "CmdOrCtrl+A"))
            .add_native_item(MenuItem::Separator)
            .add_item(CustomMenuItem::new("clear", "Clear Canvas")),
    );
    menu = menu.add_submenu(edit_menu);

    let view_menu = Submenu::new(
        "View",
        Menu::new()
            .add_item(action("zoom-in", "Zoom In", "CmdOrCtrl+="))
            .add_item(action("zoom-out", "Zoom Out", "CmdOrCtrl+-"))
            .add_item(action("actual-size", "Actual Size", "CmdOrCtrl+1"))
            .add_item(action("fit", "Fit to Window", "CmdOrCtrl+0"))
            .add_native_item(MenuItem::Separator)
            .add_native_item(MenuItem::EnterFullScreen),
    );
    menu = menu.add_submenu(view_menu);

    #[cfg(target_os = "macos")]
    {
        let window_menu = Submenu::new(
            "Window",
            Menu::new()
                .add_native_item(MenuItem::Minimize)
                .add_native_item(MenuItem::Zoom),
        );
        menu = menu.add_submenu(window_menu);
    }

    menu
}

fn main() {
    tauri::Builder::default()
        .menu(build_menu())
        .on_menu_event(|event| {
            let id = event.menu_item_id().to_string();
            if let Err(error) = event.window().emit_all("paint://menu", id) {
                eprintln!("failed to forward menu action: {error}");
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Paint for Mac");
}

use tauri::ipc::Origin;

// The installed update flow replaces the binary and then calls relaunch, which
// invokes plugin:process|restart. A missing grant fails only after the install
// already ran, so the compiled capability is checked directly here.
#[test]
fn the_main_window_may_restart_the_process_for_an_update() {
    let mut context: tauri::Context<tauri::Wry> = tauri::generate_context!();
    let authority = context.runtime_authority_mut();

    assert!(
        authority
            .resolve_access("plugin:process|restart", "main", "main", &Origin::Local)
            .is_some(),
        "plugin:process|restart is not allowed for the main window; the update relaunch is denied by the ACL"
    );
}

#[test]
fn the_update_commands_are_allowed() {
    let mut context: tauri::Context<tauri::Wry> = tauri::generate_context!();
    let authority = context.runtime_authority_mut();

    for command in [
        "plugin:updater|check",
        "plugin:updater|download_and_install",
    ] {
        assert!(
            authority
                .resolve_access(command, "main", "main", &Origin::Local)
                .is_some(),
            "{command} is not allowed for the main window"
        );
    }
}

#[test]
fn the_process_plugin_grants_no_more_than_the_restart() {
    let mut context: tauri::Context<tauri::Wry> = tauri::generate_context!();
    let authority = context.runtime_authority_mut();

    assert!(
        authority
            .resolve_access("plugin:process|exit", "main", "main", &Origin::Local)
            .is_none(),
        "plugin:process|exit is granted but the app only needs restart"
    );
}

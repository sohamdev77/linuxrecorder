use crate::models::{DisplayServer, ShortcutBindingStatus, ShortcutSettings};
use crate::system::detect_display_server;
use anyhow::{anyhow, Result};
use ashpd::desktop::global_shortcuts::{
    BindShortcutsOptions, GlobalShortcuts, NewShortcut,
};
use futures_util::StreamExt;
use std::collections::HashSet;
use std::str::FromStr;
use std::sync::Arc;
use tauri::{AppHandle, Emitter};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
use tokio::sync::Mutex;

pub fn parse_shortcut_str(raw: &str) -> Result<Shortcut> {
    let normalized_tokens: Vec<String> = raw
        .split('+')
        .map(|part| {
            let p = part.trim();
            if p.eq_ignore_ascii_case("return") {
                "Enter".to_string()
            } else if p.len() == 1 && p.chars().next().is_some_and(|c| c.is_ascii_digit()) {
                format!("Digit{p}")
            } else {
                p.to_string()
            }
        })
        .collect();
    let norm = normalized_tokens.join("+");
    Shortcut::from_str(&norm).map_err(|e| anyhow!("{e:?}"))
}

pub fn validate_shortcuts(s: &ShortcutSettings) -> Result<()> {
    let entries = [
        ("Show/Hide Controller", &s.toggle_controller),
        ("Start Recording", &s.start_recording),
        ("Pause/Resume", &s.pause_resume),
        ("Stop Recording", &s.stop_recording),
        ("Take Screenshot", &s.take_screenshot),
    ];

    let mut seen = HashSet::new();
    for (label, raw) in entries {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            return Err(anyhow!("{label} shortcut cannot be empty"));
        }
        let parsed = parse_shortcut_str(trimmed).map_err(|_| {
            anyhow!(
                "Invalid shortcut '{trimmed}' for {label}. Use format like Ctrl+Shift+R."
            )
        })?;
        let key_sig = format!("{:?}+{:?}", parsed.mods, parsed.key);
        if !seen.insert(key_sig) {
            return Err(anyhow!(
                "Shortcut conflict: '{trimmed}' is assigned to multiple actions."
            ));
        }
    }
    Ok(())
}

pub struct ShortcutManager {
    statuses: Arc<Mutex<Vec<ShortcutBindingStatus>>>,
}

impl ShortcutManager {
    pub fn new() -> Arc<Self> {
        Arc::new(Self {
            statuses: Arc::new(Mutex::new(Vec::new())),
        })
    }

    pub async fn get_statuses(&self) -> Vec<ShortcutBindingStatus> {
        self.statuses.lock().await.clone()
    }

    pub async fn apply(&self, app: &AppHandle, settings: &ShortcutSettings) -> Result<Vec<ShortcutBindingStatus>> {
        validate_shortcuts(settings)?;

        let display_server = detect_display_server();
        let bindings = [
            ("toggle_controller", "Show/Hide Floating Controller", &settings.toggle_controller),
            ("start_recording", "Start Recording", &settings.start_recording),
            ("pause_resume", "Pause / Resume Recording", &settings.pause_resume),
            ("stop_recording", "Stop Recording", &settings.stop_recording),
            ("take_screenshot", "Take Screenshot", &settings.take_screenshot),
        ];

        // Always unregister previous X11 plugin bindings cleanly
        let _ = app.global_shortcut().unregister_all();

        let mut results = Vec::new();

        if display_server == DisplayServer::Wayland {
            // Try XDG Desktop Portal GlobalShortcuts first
            let mut portal_ok = false;
            if let Ok(gs) = GlobalShortcuts::new().await {
                if let Ok(session) = gs.create_session(Default::default()).await {
                    let portal_shortcuts: Vec<NewShortcut> = bindings
                        .iter()
                        .map(|(id, desc, trig)| {
                            NewShortcut::new(*id, *desc).preferred_trigger(trig.as_str())
                        })
                        .collect();
                    if gs
                        .bind_shortcuts(
                            &session,
                            &portal_shortcuts,
                            None,
                            BindShortcutsOptions::default(),
                        )
                        .await
                        .is_ok()
                    {
                        portal_ok = true;
                        let app_c = app.clone();
                        tauri::async_runtime::spawn(async move {
                            let _keep_session = session;
                            if let Ok(mut stream) = gs.receive_activated().await {
                                while let Some(act) = stream.next().await {
                                    let _ = app_c.emit("shortcut-triggered", act.shortcut_id().to_string());
                                }
                            }
                        });
                    }
                }
            }

            for (id, label, sc) in bindings {
                results.push(ShortcutBindingStatus {
                    id: id.to_string(),
                    label: label.to_string(),
                    shortcut: sc.to_string(),
                    registered: portal_ok,
                    backend: if portal_ok {
                        "XDG GlobalShortcuts Portal".into()
                    } else {
                        "In-App Fallback (Wayland)".into()
                    },
                    note: if portal_ok {
                        "Registered via Wayland GlobalShortcuts portal".into()
                    } else {
                        "Wayland compositor restricted silent global hotkeys; bind via Desktop Settings or use in-app shortcuts when focused."
                            .into()
                    },
                });
            }
        } else {
            for (id, label, sc) in bindings {
                let parsed = parse_shortcut_str(sc)?;
                let action_id = id.to_string();
                let res = app.global_shortcut().on_shortcut(parsed, move |app_h, _, event| {
                    if event.state == ShortcutState::Pressed {
                        let _ = app_h.emit("shortcut-triggered", action_id.clone());
                    }
                });
                match res {
                    Ok(_) => results.push(ShortcutBindingStatus {
                        id: id.to_string(),
                        label: label.to_string(),
                        shortcut: sc.to_string(),
                        registered: true,
                        backend: "X11 Global Hotkey".into(),
                        note: "Active globally on X11".into(),
                    }),
                    Err(e) => results.push(ShortcutBindingStatus {
                        id: id.to_string(),
                        label: label.to_string(),
                        shortcut: sc.to_string(),
                        registered: false,
                        backend: "X11 Global Hotkey".into(),
                        note: format!("Could not bind: {e} (may be claimed by WM)"),
                    }),
                }
            }
        }

        *self.statuses.lock().await = results.clone();
        Ok(results)
    }
}

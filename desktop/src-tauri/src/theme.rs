//! System theme (docs/SYSTEM-THEME.md): paint every Codekin window in the
//! desktop's palette, whatever server it shows, and retint open windows when
//! the desktop theme changes.
//!
//! The palette is a JSON file in Codekin's theme format. Where it comes from:
//! - `CODEKIN_DESKTOP_THEME_FILE`, if set (any platform);
//! - on Linux, `$XDG_STATE_HOME/omarchy/current/theme/codekin.json`: Omarchy
//!   renders it from a template on every theme change
//!   (desktop/linux/omarchy/codekin.json.tpl, installed by install-linux.sh).
//!
//! Each window gets, before its own scripts run, the palette as
//! `window.__CODEKIN_SYSTEM_THEME__` and `theme-inject.js` (generated from
//! src/themes/system.ts by desktop/scripts/build-theme-inject.mjs), which
//! overrides the page's color variables. The palette is set again after every
//! page load, and with a `codekin:system-theme` event whenever the file
//! changes. The file is polled: it is replaced by a directory rename on every
//! theme switch, which a watch on the file itself would miss.
//!
//! Native parts (dialogs, and the GTK widgets on Linux) follow the palette's
//! dark/light scheme.

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Manager, Theme, WebviewWindowBuilder, Wry};

/// The page-side half: src/themes/system-inject.ts, bundled.
const INJECT: &str = include_str!("theme-inject.js");

/// Larger files are not palettes.
const MAX_BYTES: u64 = 64 * 1024;
const POLL_EVERY: Duration = Duration::from_secs(1);

/// The palette file to follow, from the environment.
pub fn theme_file(
    explicit: Option<&str>,
    xdg_state_home: Option<&str>,
    home: Option<&Path>,
) -> Option<PathBuf> {
    if let Some(p) = explicit.filter(|p| !p.is_empty()) {
        return Some(PathBuf::from(p));
    }
    if !cfg!(target_os = "linux") {
        return None;
    }
    let state = match xdg_state_home.filter(|p| p.starts_with('/')) {
        Some(p) => PathBuf::from(p),
        None => home?.join(".local/state"),
    };
    Some(state.join("omarchy/current/theme/codekin.json"))
}

/// The palette as compact JSON, if the file holds a JSON object of a sane
/// size. The UI validates the colors; this only guarantees that what is
/// spliced into a script is serde's own serialization of an object.
pub fn read_palette(path: &Path) -> Option<String> {
    let meta = std::fs::metadata(path).ok()?;
    if !meta.is_file() || meta.len() > MAX_BYTES {
        return None;
    }
    let text = std::fs::read_to_string(path).ok()?;
    let value: serde_json::Value = serde_json::from_str(&text).ok()?;
    value.is_object().then(|| value.to_string())
}

/// Set the palette (or clear it) and tell the page.
pub fn update_script(palette: Option<&str>) -> String {
    format!(
        "window.__CODEKIN_SYSTEM_THEME__ = {};\nwindow.dispatchEvent(new Event('codekin:system-theme'));",
        palette.unwrap_or("null")
    )
}

/// Runs before the page's own scripts, so the first paint already has it.
fn init_script(palette: Option<&str>) -> String {
    format!(
        "window.__CODEKIN_SYSTEM_THEME__ = {};\n{INJECT}",
        palette.unwrap_or("null")
    )
}

/// The palette's scheme as a native window theme; `None` follows the OS.
pub fn native_theme(palette: Option<&str>) -> Option<Theme> {
    let value: serde_json::Value = serde_json::from_str(palette?).ok()?;
    match value.get("scheme")?.as_str()? {
        "dark" => Some(Theme::Dark),
        "light" => Some(Theme::Light),
        _ => None,
    }
}

/// The followed file and its last palette.
pub(crate) struct SystemTheme {
    file: Option<PathBuf>,
    current: Mutex<Option<String>>,
}

impl SystemTheme {
    pub(crate) fn from_env(app: &AppHandle) -> SystemTheme {
        let file = theme_file(
            std::env::var("CODEKIN_DESKTOP_THEME_FILE").ok().as_deref(),
            std::env::var("XDG_STATE_HOME").ok().as_deref(),
            app.path().home_dir().ok().as_deref(),
        );
        let current = file.as_deref().and_then(read_palette);
        SystemTheme {
            file,
            current: Mutex::new(current),
        }
    }

    fn current(&self) -> Option<String> {
        self.current.lock().unwrap().clone()
    }
}

/// Give a window the palette: before its scripts, and after each page load
/// (a reload after a theme switch would otherwise see the palette its window
/// was created with).
pub(crate) fn attach<'a>(
    app: &AppHandle,
    builder: WebviewWindowBuilder<'a, Wry, AppHandle>,
) -> WebviewWindowBuilder<'a, Wry, AppHandle> {
    let Some(theme) = app.try_state::<SystemTheme>() else {
        return builder;
    };
    if theme.file.is_none() {
        return builder;
    }
    let initial = theme.current();
    builder
        .theme(native_theme(initial.as_deref()))
        .initialization_script(init_script(initial.as_deref()))
        .on_page_load(|window, payload| {
            if payload.event() != PageLoadEvent::Finished {
                return;
            }
            if let Some(theme) = window.app_handle().try_state::<SystemTheme>() {
                let _ = window.eval(update_script(theme.current().as_deref()));
            }
        })
}

/// Follow the file: on a change, retint every window that has the palette.
pub(crate) fn watch(app: &AppHandle) {
    let Some(theme) = app.try_state::<SystemTheme>() else {
        return;
    };
    let Some(file) = theme.file.clone() else {
        return;
    };
    let app = app.clone();
    let _ = std::thread::Builder::new()
        .name("system-theme".into())
        .spawn(move || loop {
            std::thread::sleep(POLL_EVERY);
            let next = read_palette(&file);
            let theme = app.state::<SystemTheme>();
            {
                let mut current = theme.current.lock().unwrap();
                if *current == next {
                    continue;
                }
                current.clone_from(&next);
            }
            let script = update_script(next.as_deref());
            let native = native_theme(next.as_deref());
            for window in app.webview_windows().into_values() {
                let _ = window.eval(&script);
                let _ = window.set_theme(native);
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tempdir() -> PathBuf {
        let d = std::env::temp_dir().join(format!(
            "codekin-theme-test-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn the_environment_variable_wins() {
        assert_eq!(
            theme_file(
                Some("/x/p.json"),
                Some("/state"),
                Some(Path::new("/home/u"))
            ),
            Some(PathBuf::from("/x/p.json"))
        );
    }

    #[test]
    fn linux_follows_omarchy_by_default() {
        let expected = |p: &str| {
            if cfg!(target_os = "linux") {
                Some(PathBuf::from(p))
            } else {
                None
            }
        };
        assert_eq!(
            theme_file(None, None, Some(Path::new("/home/u"))),
            expected("/home/u/.local/state/omarchy/current/theme/codekin.json")
        );
        assert_eq!(
            theme_file(Some(""), Some("/st"), Some(Path::new("/home/u"))),
            expected("/st/omarchy/current/theme/codekin.json")
        );
        // A relative XDG_STATE_HOME is invalid per the spec: use the default.
        assert_eq!(
            theme_file(None, Some("rel"), Some(Path::new("/home/u"))),
            expected("/home/u/.local/state/omarchy/current/theme/codekin.json")
        );
    }

    #[test]
    fn only_json_objects_are_palettes() {
        let dir = tempdir();
        let f = dir.join("p.json");
        assert_eq!(read_palette(&f), None);
        std::fs::write(&f, "{ \"scheme\": \"dark\",\n \"name\": \"</script>\" }").unwrap();
        let p = read_palette(&f).unwrap();
        assert!(p.starts_with('{') && !p.contains('\n'), "{p}");
        std::fs::write(&f, "[1,2]").unwrap();
        assert_eq!(read_palette(&f), None);
        std::fs::write(&f, "{not json").unwrap();
        assert_eq!(read_palette(&f), None);
        std::fs::write(&f, format!("{{\"x\":\"{}\"}}", "a".repeat(70_000))).unwrap();
        assert_eq!(read_palette(&f), None);
        assert_eq!(read_palette(&dir), None);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn scripts_set_the_global_and_notify() {
        assert_eq!(
            update_script(None),
            "window.__CODEKIN_SYSTEM_THEME__ = null;\nwindow.dispatchEvent(new Event('codekin:system-theme'));"
        );
        assert!(update_script(Some("{\"a\":1}"))
            .starts_with("window.__CODEKIN_SYSTEM_THEME__ = {\"a\":1};"));
        let init = init_script(None);
        assert!(init.starts_with("window.__CODEKIN_SYSTEM_THEME__ = null;\n"));
        assert!(
            init.contains("codekin:system-theme"),
            "the injected follower is included"
        );
    }

    #[test]
    fn native_parts_follow_the_scheme() {
        assert_eq!(
            native_theme(Some(r#"{"scheme":"dark"}"#)),
            Some(Theme::Dark)
        );
        assert_eq!(
            native_theme(Some(r#"{"scheme":"light"}"#)),
            Some(Theme::Light)
        );
        assert_eq!(native_theme(Some(r#"{"scheme":"dim"}"#)), None);
        assert_eq!(native_theme(Some("{}")), None);
        assert_eq!(native_theme(None), None);
    }
}

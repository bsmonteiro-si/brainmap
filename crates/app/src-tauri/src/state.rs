use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock, RwLock};

use brainmap_core::workspace::Workspace;

use crate::tex_build::TexBuildRegistry;

/// Per-workspace state: the workspace itself and its expected-writes set.
pub struct WorkspaceSlot {
    pub workspace: Workspace,
    /// Paths that the app itself has written — the file watcher checks this
    /// set and skips events for matching paths to avoid re-processing
    /// self-triggered changes.
    pub expected_writes: HashSet<PathBuf>,
}

/// Outcome of a load in progress, shared by every caller waiting for it.
type OpenCell = Arc<OnceLock<Result<(), String>>>;

/// Application state shared across Tauri commands and the file watcher.
///
/// Supports multiple simultaneously-open workspaces (segments). Each workspace
/// gets its own `WorkspaceSlot` behind an independent `Mutex`, so operations on
/// different segments never contend. The outer `RwLock` is held briefly for
/// HashMap lookups (read) or insert/remove (write).
pub struct AppState {
    /// Keyed by canonicalized root path.
    slots: Arc<RwLock<HashMap<String, Arc<Mutex<WorkspaceSlot>>>>>,
    /// Loads in progress, keyed by canonicalized root path.
    opening: Arc<Mutex<HashMap<String, OpenCell>>>,
    /// The currently active workspace root (canonicalized).
    active_root: Arc<Mutex<Option<String>>>,
    /// Per-workspace file watchers. Dropping a debouncer stops its watcher.
    watchers:
        Arc<Mutex<HashMap<String, notify_debouncer_mini::Debouncer<notify::RecommendedWatcher>>>>,
    /// LaTeX builds in progress, across all workspaces.
    tex_builds: TexBuildRegistry,
}

impl AppState {
    pub fn new() -> Self {
        Self {
            slots: Arc::new(RwLock::new(HashMap::new())),
            opening: Arc::new(Mutex::new(HashMap::new())),
            active_root: Arc::new(Mutex::new(None)),
            watchers: Arc::new(Mutex::new(HashMap::new())),
            tex_builds: TexBuildRegistry::default(),
        }
    }

    /// A handle to the registry of running LaTeX builds.
    pub fn tex_builds(&self) -> TexBuildRegistry {
        self.tex_builds.clone()
    }

    // ── Slot access ─────────────────────────────────────────────────────

    /// Get a cloned Arc to a specific slot. The outer RwLock read guard is
    /// released immediately, so callers can lock the inner Mutex independently.
    pub fn get_slot(&self, root: &str) -> Result<Arc<Mutex<WorkspaceSlot>>, String> {
        let map = self.slots.read().unwrap_or_else(|p| p.into_inner());
        map.get(root)
            .cloned()
            .ok_or_else(|| format!("No workspace open at {root}"))
    }

    /// Read access to a specific slot's workspace.
    pub fn with_slot<F, T>(&self, root: &str, f: F) -> Result<T, String>
    where
        F: FnOnce(&WorkspaceSlot) -> Result<T, String>,
    {
        let slot_arc = self.get_slot(root)?;
        let guard = slot_arc.lock().unwrap_or_else(|p| p.into_inner());
        f(&guard)
    }

    /// Mutable access to a specific slot's workspace.
    pub fn with_slot_mut<F, T>(&self, root: &str, f: F) -> Result<T, String>
    where
        F: FnOnce(&mut WorkspaceSlot) -> Result<T, String>,
    {
        let slot_arc = self.get_slot(root)?;
        let mut guard = slot_arc.lock().unwrap_or_else(|p| p.into_inner());
        f(&mut guard)
    }

    // ── Active root ─────────────────────────────────────────────────────

    /// Resolve which workspace root to operate on. If `explicit` is provided,
    /// use it; otherwise fall back to the active root.
    pub fn resolve_root(&self, explicit: Option<&str>) -> Result<String, String> {
        if let Some(r) = explicit {
            return Ok(r.to_string());
        }
        let guard = self.active_root.lock().unwrap_or_else(|p| p.into_inner());
        guard.clone().ok_or_else(|| "No workspace open".to_string())
    }

    pub fn set_active_root(&self, root: Option<String>) {
        let mut guard = self.active_root.lock().unwrap_or_else(|p| p.into_inner());
        *guard = root;
    }

    pub fn get_active_root(&self) -> Option<String> {
        let guard = self.active_root.lock().unwrap_or_else(|p| p.into_inner());
        guard.clone()
    }

    // ── Slot lifecycle ──────────────────────────────────────────────────

    /// Run `load` and store its slot under `root`, unless a slot is already
    /// there. Callers that arrive while a load of the same root is running wait
    /// for it and get its result, error included.
    ///
    /// Returns true to the one caller whose `load` ran.
    pub fn open_once<F>(&self, root: &str, load: F) -> Result<bool, String>
    where
        F: FnOnce() -> Result<WorkspaceSlot, String>,
    {
        let cell = {
            let mut opening = self.opening.lock().unwrap_or_else(|p| p.into_inner());
            opening.entry(root.to_string()).or_default().clone()
        };

        let mut loaded_here = false;
        let result = cell
            .get_or_init(|| {
                // Another load may have ended after this caller last looked.
                if self.has_slot(root) {
                    return Ok(());
                }
                loaded_here = true;
                reject_overlap(&self.list_roots(), root)?;
                let slot = load()?;
                self.insert_slot(root, slot)
            })
            .clone();

        // Only this load's own cell: a late waiter must not drop a newer one.
        let mut opening = self.opening.lock().unwrap_or_else(|p| p.into_inner());
        if opening.get(root).is_some_and(|c| Arc::ptr_eq(c, &cell)) {
            opening.remove(root);
        }
        result.map(|()| loaded_here)
    }

    /// Checks the overlap again under the write lock: two loads of nested
    /// folders can both pass the check made before loading.
    fn insert_slot(&self, root: &str, slot: WorkspaceSlot) -> Result<(), String> {
        let mut map = self.slots.write().unwrap_or_else(|p| p.into_inner());
        let roots: Vec<String> = map.keys().cloned().collect();
        reject_overlap(&roots, root)?;
        map.insert(root.to_string(), Arc::new(Mutex::new(slot)));
        Ok(())
    }

    /// Remove a workspace slot. Returns true if the slot existed.
    pub fn remove_slot(&self, root: &str) -> bool {
        let mut map = self.slots.write().unwrap_or_else(|p| p.into_inner());
        map.remove(root).is_some()
    }

    /// Check if a slot exists for the given root.
    pub fn has_slot(&self, root: &str) -> bool {
        let map = self.slots.read().unwrap_or_else(|p| p.into_inner());
        map.contains_key(root)
    }

    /// List all open workspace roots.
    pub fn list_roots(&self) -> Vec<String> {
        let map = self.slots.read().unwrap_or_else(|p| p.into_inner());
        map.keys().cloned().collect()
    }

    // ── Expected writes (per-slot) ──────────────────────────────────────

    /// Register a path as an expected self-write for a specific workspace.
    pub fn register_expected_write(&self, root: &str, path: PathBuf) {
        if let Ok(slot_arc) = self.get_slot(root) {
            let mut guard = slot_arc.lock().unwrap_or_else(|p| p.into_inner());
            guard.expected_writes.insert(path);
        }
    }

    /// Check if a path is an expected self-write and remove it from the set.
    /// Returns true if the path was expected (and should be skipped by the watcher).
    pub fn consume_expected_write(&self, root: &str, path: &Path) -> bool {
        if let Ok(slot_arc) = self.get_slot(root) {
            let mut guard = slot_arc.lock().unwrap_or_else(|p| p.into_inner());
            return guard.expected_writes.remove(path);
        }
        false
    }

    // ── Watchers ────────────────────────────────────────────────────────

    /// Store a watcher for a workspace root.
    pub fn set_watcher(
        &self,
        root: String,
        watcher: notify_debouncer_mini::Debouncer<notify::RecommendedWatcher>,
    ) {
        let mut map = self.watchers.lock().unwrap_or_else(|p| p.into_inner());
        map.insert(root, watcher);
    }

    /// Remove and drop a watcher for a workspace root.
    pub fn remove_watcher(&self, root: &str) {
        let mut map = self.watchers.lock().unwrap_or_else(|p| p.into_inner());
        map.remove(root);
    }

    // ── Backward-compat helpers (operate on active root) ────────────────

    /// Convenience: read access to the active workspace.
    pub fn with_active<F, T>(&self, f: F) -> Result<T, String>
    where
        F: FnOnce(&Workspace) -> Result<T, String>,
    {
        let root = self.resolve_root(None)?;
        self.with_slot(&root, |slot| f(&slot.workspace))
    }

    /// Convenience: mutable access to the active workspace.
    pub fn with_active_mut<F, T>(&self, f: F) -> Result<T, String>
    where
        F: FnOnce(&mut Workspace) -> Result<T, String>,
    {
        let root = self.resolve_root(None)?;
        self.with_slot_mut(&root, |slot| f(&mut slot.workspace))
    }
}

/// Canonicalize a workspace path. Falls back to the original path if
/// canonicalization fails (e.g., path doesn't exist yet).
pub fn canonicalize_root(path: &str) -> String {
    std::fs::canonicalize(path)
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|_| {
            // Strip trailing slash for consistency
            path.trim_end_matches('/').to_string()
        })
}

/// Fails when one of `roots` contains `new_root` or is inside it.
fn reject_overlap(roots: &[String], new_root: &str) -> Result<(), String> {
    let new_path = Path::new(new_root);
    let overlapping = roots.iter().find(|existing| {
        let existing_path = Path::new(existing);
        existing.as_str() != new_root
            && (new_path.starts_with(existing_path) || existing_path.starts_with(new_path))
    });
    match overlapping {
        Some(existing) => Err(format!(
            "Cannot open workspace: path overlaps with already-open workspace at {existing}"
        )),
        None => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::mpsc;
    use tempfile::TempDir;

    fn slot(dir: &Path) -> WorkspaceSlot {
        WorkspaceSlot {
            workspace: Workspace::open_or_init(dir).unwrap(),
            expected_writes: HashSet::new(),
        }
    }

    /// Starts a load of `root` that ends only when `release` is sent, and a
    /// second caller that arrives while it runs. Returns both results.
    fn open_twice_at_once(
        state: &AppState,
        root: &str,
        load: impl Fn() -> Result<WorkspaceSlot, String> + Sync,
    ) -> (Result<bool, String>, Result<bool, String>) {
        let (started, wait_started) = mpsc::channel();
        let (release, wait_release) = mpsc::channel::<()>();
        std::thread::scope(|scope| {
            let load = &load;
            let first = scope.spawn(move || {
                state.open_once(root, || {
                    started.send(()).unwrap();
                    wait_release.recv().unwrap();
                    load()
                })
            });
            wait_started.recv().unwrap();
            let second = scope.spawn(move || state.open_once(root, load));
            // The cell is held by the map, the first caller and, once it
            // waits, the second one.
            while state
                .opening
                .lock()
                .unwrap()
                .get(root)
                .map_or(0, Arc::strong_count)
                < 3
            {
                std::thread::yield_now();
            }
            release.send(()).unwrap();
            (first.join().unwrap(), second.join().unwrap())
        })
    }

    #[test]
    fn concurrent_opens_of_one_root_share_one_load() {
        let dir = TempDir::new().unwrap();
        let state = AppState::new();
        let loads = AtomicUsize::new(0);

        let results = open_twice_at_once(&state, "/w", || {
            loads.fetch_add(1, Ordering::SeqCst);
            Ok(slot(dir.path()))
        });

        assert_eq!(results, (Ok(true), Ok(false)));
        assert_eq!(loads.load(Ordering::SeqCst), 1);
        assert!(state.has_slot("/w"));
        assert!(state.opening.lock().unwrap().is_empty());
    }

    #[test]
    fn concurrent_opens_share_an_error_and_a_later_open_loads_again() {
        let dir = TempDir::new().unwrap();
        let state = AppState::new();

        let (first, second) = open_twice_at_once(&state, "/w", || Err("disk".to_string()));

        assert_eq!(first, Err("disk".to_string()));
        assert_eq!(second, Err("disk".to_string()));
        assert_eq!(state.open_once("/w", || Ok(slot(dir.path()))), Ok(true));
    }

    #[test]
    fn an_open_root_is_not_loaded_again() {
        let dir = TempDir::new().unwrap();
        let state = AppState::new();
        state.open_once("/w", || Ok(slot(dir.path()))).unwrap();

        assert_eq!(state.open_once("/w", || panic!("loaded twice")), Ok(false));
    }

    #[test]
    fn opening_does_not_change_the_active_root() {
        let dir = TempDir::new().unwrap();
        let state = AppState::new();
        state.set_active_root(Some("/shown".to_string()));

        state.open_once("/w", || Ok(slot(dir.path()))).unwrap();

        assert_eq!(state.get_active_root().as_deref(), Some("/shown"));
    }

    #[test]
    fn nested_roots_are_rejected_before_and_after_loading() {
        let dir = TempDir::new().unwrap();
        let state = AppState::new();
        state.open_once("/w", || Ok(slot(dir.path()))).unwrap();

        let result = state.open_once("/w/sub", || panic!("loaded an overlapping root"));
        assert!(result.unwrap_err().contains("overlaps"));

        // "/x" is opened while "/x/sub" loads.
        let result = state.open_once("/x/sub", || {
            state.open_once("/x", || Ok(slot(dir.path()))).unwrap();
            Ok(slot(dir.path()))
        });
        assert!(result.unwrap_err().contains("overlaps"));
        assert!(!state.has_slot("/x/sub"));
        assert!(!state.list_roots().contains(&"/x/sub".to_string()));
    }
}

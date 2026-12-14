use std::ffi::OsStr;
use std::path::{Component, Path};

use serde::{Deserialize, Serialize};
use tracing::warn;

use crate::error::{BrainMapError, Result};

/// Directory names never descended into, at any depth. Only names that tools
/// generate and that are not plausible note folders belong here: a wrong entry
/// hides a user's notes.
pub const DEFAULT_IGNORED_DIRS: &[&str] = &[
    ".git",
    ".hg",
    ".svn",
    "node_modules",
    ".venv",
    "venv",
    "site-packages",
    "__pycache__",
    ".mypy_cache",
    ".pytest_cache",
    ".ruff_cache",
    ".tox",
];

fn is_dir_name(name: &str) -> bool {
    !name.is_empty() && !name.contains('/') && !name.contains('\\')
}

/// The effective set of ignored directory names for one workspace.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DirIgnore {
    names: Vec<String>,
}

impl DirIgnore {
    /// Defaults plus `extra`, minus `unignore`. `unignore` wins over both.
    /// Entries that cannot name a directory are skipped (see `invalid_entries`).
    pub fn from_config(extra: &[String], unignore: &[String]) -> Self {
        let mut names: Vec<String> = DEFAULT_IGNORED_DIRS.iter().map(|s| s.to_string()).collect();
        for name in extra {
            if is_dir_name(name) && !names.contains(name) {
                names.push(name.clone());
            }
        }
        names.retain(|name| !unignore.contains(name));
        Self { names }
    }

    /// Entries that `from_config` skips because they cannot name a directory
    /// (empty, or containing a path separator).
    pub fn invalid_entries(entries: &[String]) -> Vec<&str> {
        entries
            .iter()
            .map(String::as_str)
            .filter(|entry| !is_dir_name(entry))
            .collect()
    }

    pub fn names(&self) -> &[String] {
        &self.names
    }

    pub fn is_ignored_dir_name(&self, name: &OsStr) -> bool {
        self.names.iter().any(|n| OsStr::new(n) == name)
    }

    /// True when a directory above the last component of `rel` is ignored.
    /// Use for file paths: a file may itself carry an ignored name.
    pub fn has_ignored_ancestor(&self, rel: &Path) -> bool {
        match rel.parent() {
            Some(parent) => self.has_ignored_component(parent),
            None => false,
        }
    }

    /// True when any component of `rel` is ignored. Use for directory paths.
    pub fn has_ignored_component(&self, rel: &Path) -> bool {
        rel.components().any(|c| match c {
            Component::Normal(name) => self.is_ignored_dir_name(name),
            _ => false,
        })
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FederatedWorkspace {
    pub name: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkspaceConfig {
    pub name: String,
    pub version: u32,
    pub note_types: Vec<String>,
    pub edge_types: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub federation: Vec<FederatedWorkspace>,
    /// Directory names ignored in addition to `DEFAULT_IGNORED_DIRS`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ignore_dirs: Option<Vec<String>>,
    /// Directory names taken out of the effective ignore list. Wins over
    /// `DEFAULT_IGNORED_DIRS` and `ignore_dirs`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unignore_dirs: Option<Vec<String>>,
}

impl WorkspaceConfig {
    pub fn new(name: &str) -> Self {
        Self {
            name: name.to_string(),
            version: 1,
            note_types: default_note_types(),
            edge_types: default_edge_types(),
            federation: Vec::new(),
            ignore_dirs: None,
            unignore_dirs: None,
        }
    }

    pub fn dir_ignore(&self) -> DirIgnore {
        DirIgnore::from_config(
            self.ignore_dirs.as_deref().unwrap_or(&[]),
            self.unignore_dirs.as_deref().unwrap_or(&[]),
        )
    }

    pub fn register_note_type(&mut self, note_type: &str) -> bool {
        if self.note_types.iter().any(|t| t == note_type) {
            return false;
        }
        self.note_types.push(note_type.to_string());
        true
    }

    pub fn register_edge_type(&mut self, edge_type: &str) -> bool {
        if self.edge_types.iter().any(|t| t == edge_type) {
            return false;
        }
        self.edge_types.push(edge_type.to_string());
        true
    }

    pub fn add_federation(&mut self, name: &str, path: &str) {
        self.federation.retain(|f| f.name != name);
        self.federation.push(FederatedWorkspace {
            name: name.to_string(),
            path: path.to_string(),
        });
    }

    pub fn remove_federation(&mut self, name: &str) -> bool {
        let before = self.federation.len();
        self.federation.retain(|f| f.name != name);
        self.federation.len() < before
    }
}

pub fn load_config(brainmap_dir: &Path) -> Result<WorkspaceConfig> {
    let config_path = brainmap_dir.join("config.yaml");
    let content = std::fs::read_to_string(&config_path).map_err(|_| {
        BrainMapError::InvalidWorkspace(format!(
            "config.yaml not found in {}",
            brainmap_dir.display()
        ))
    })?;
    let config: WorkspaceConfig = serde_yaml::from_str(&content)?;
    for (key, entries) in [
        ("ignore_dirs", &config.ignore_dirs),
        ("unignore_dirs", &config.unignore_dirs),
    ] {
        for entry in DirIgnore::invalid_entries(entries.as_deref().unwrap_or(&[])) {
            warn!(key, entry = %entry, "config entry is not a directory name, skipped");
        }
    }
    Ok(config)
}

pub fn save_config(config: &WorkspaceConfig, brainmap_dir: &Path) -> Result<()> {
    let config_path = brainmap_dir.join("config.yaml");
    let yaml = serde_yaml::to_string(config)?;
    std::fs::write(config_path, yaml)?;
    Ok(())
}

fn default_note_types() -> Vec<String> {
    vec![
        "concept",
        "book-note",
        "question",
        "reference",
        "index",
        "argument",
        "evidence",
        "experiment",
        "person",
        "project",
    ]
    .into_iter()
    .map(String::from)
    .collect()
}

fn default_edge_types() -> Vec<String> {
    vec![
        "contains",
        "part-of",
        "causes",
        "supports",
        "contradicts",
        "extends",
        "depends-on",
        "exemplifies",
        "precedes",
        "leads-to",
        "evolved-from",
        "related-to",
        "authored-by",
        "sourced-from",
        "mentioned-in",
    ]
    .into_iter()
    .map(String::from)
    .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn test_default_config() {
        let config = WorkspaceConfig::new("test");
        assert_eq!(config.name, "test");
        assert_eq!(config.version, 1);
        assert_eq!(config.note_types.len(), 10);
        assert_eq!(config.edge_types.len(), 15);
    }

    #[test]
    fn test_round_trip() {
        let dir = TempDir::new().unwrap();
        let config = WorkspaceConfig::new("round-trip");
        save_config(&config, dir.path()).unwrap();
        let loaded = load_config(dir.path()).unwrap();

        assert_eq!(loaded.name, "round-trip");
        assert_eq!(loaded.note_types.len(), 10);
    }

    #[test]
    fn test_register_new_type() {
        let mut config = WorkspaceConfig::new("test");
        assert!(config.register_note_type("custom-type"));
        assert!(!config.register_note_type("custom-type"));
        assert_eq!(config.note_types.len(), 11);
    }

    fn config_from_yaml(extra_yaml: &str) -> WorkspaceConfig {
        let yaml = format!(
            "name: t\nversion: 1\nnote_types: []\nedge_types: []\n{}",
            extra_yaml
        );
        serde_yaml::from_str(&yaml).unwrap()
    }

    #[test]
    fn config_without_ignore_dirs_uses_defaults() {
        let ignore = config_from_yaml("").dir_ignore();

        assert!(ignore.is_ignored_dir_name(OsStr::new("node_modules")));
        assert!(ignore.is_ignored_dir_name(OsStr::new(".venv")));
        assert!(!ignore.is_ignored_dir_name(OsStr::new("target")));
        assert_eq!(ignore.names().len(), DEFAULT_IGNORED_DIRS.len());
    }

    #[test]
    fn ignore_dirs_with_no_value_uses_defaults() {
        let ignore = config_from_yaml("ignore_dirs:\n").dir_ignore();

        assert_eq!(ignore.names().len(), DEFAULT_IGNORED_DIRS.len());
    }

    #[test]
    fn ignore_dirs_entries_extend_the_defaults() {
        let ignore = config_from_yaml("ignore_dirs:\n- target\n- node_modules\n").dir_ignore();

        assert!(ignore.is_ignored_dir_name(OsStr::new("target")));
        assert!(ignore.is_ignored_dir_name(OsStr::new(".venv")));
        assert_eq!(ignore.names().len(), DEFAULT_IGNORED_DIRS.len() + 1);
    }

    #[test]
    fn unignore_dirs_removes_a_default() {
        let ignore = config_from_yaml("unignore_dirs:\n- venv\n").dir_ignore();

        assert!(!ignore.is_ignored_dir_name(OsStr::new("venv")));
        assert!(ignore.is_ignored_dir_name(OsStr::new(".venv")));
        assert_eq!(ignore.names().len(), DEFAULT_IGNORED_DIRS.len() - 1);
    }

    #[test]
    fn unignore_dirs_wins_over_ignore_dirs() {
        let ignore =
            config_from_yaml("ignore_dirs:\n- target\n- build\nunignore_dirs:\n- target\n")
                .dir_ignore();

        assert!(!ignore.is_ignored_dir_name(OsStr::new("target")));
        assert!(ignore.is_ignored_dir_name(OsStr::new("build")));
    }

    #[test]
    fn number_like_directory_names_keep_their_spelling() {
        let ignore = config_from_yaml("ignore_dirs:\n- 3.10\n- 0x10\n").dir_ignore();

        assert!(ignore.is_ignored_dir_name(OsStr::new("3.10")));
        assert!(ignore.is_ignored_dir_name(OsStr::new("0x10")));
    }

    #[test]
    fn entries_that_are_not_directory_names_are_skipped() {
        let ignore = config_from_yaml("ignore_dirs:\n- a/b\n- ''\n- 'c\\d'\n").dir_ignore();

        assert_eq!(ignore.names().len(), DEFAULT_IGNORED_DIRS.len());
    }

    #[test]
    fn invalid_entries_lists_what_from_config_skips() {
        let entries: Vec<String> = ["a/b", "", "target", "c\\d"]
            .iter()
            .map(|s| s.to_string())
            .collect();

        assert_eq!(
            DirIgnore::invalid_entries(&entries),
            vec!["a/b", "", "c\\d"]
        );
    }

    #[test]
    fn empty_list_items_do_not_break_the_config() {
        let ignore = config_from_yaml("ignore_dirs:\n- ~\n-\n- target\n").dir_ignore();

        assert!(ignore.is_ignored_dir_name(OsStr::new("target")));
        assert!(!ignore.is_ignored_dir_name(OsStr::new("")));
    }

    #[test]
    fn ignore_dirs_is_serialized_only_when_set() {
        let mut config = WorkspaceConfig::new("t");
        assert!(!serde_yaml::to_string(&config)
            .unwrap()
            .contains("ignore_dirs"));

        config.ignore_dirs = Some(vec!["target".to_string()]);
        let reloaded: WorkspaceConfig =
            serde_yaml::from_str(&serde_yaml::to_string(&config).unwrap()).unwrap();
        assert_eq!(reloaded.ignore_dirs, Some(vec!["target".to_string()]));
    }

    #[test]
    fn ancestor_match_excludes_the_last_component() {
        let ignore = WorkspaceConfig::new("t").dir_ignore();

        assert!(ignore.has_ignored_ancestor(Path::new("a/node_modules/x.js")));
        assert!(ignore.has_ignored_ancestor(Path::new("node_modules/pkg/x.js")));
        assert!(!ignore.has_ignored_ancestor(Path::new("a/node_modules")));
        assert!(!ignore.has_ignored_ancestor(Path::new("a/my_node_modules/x.js")));
        assert!(!ignore.has_ignored_ancestor(Path::new("x.md")));
    }

    #[test]
    fn component_match_includes_the_last_component() {
        let ignore = WorkspaceConfig::new("t").dir_ignore();

        assert!(ignore.has_ignored_component(Path::new("a/node_modules")));
        assert!(!ignore.has_ignored_component(Path::new("a/node_modules_backup")));
    }
}

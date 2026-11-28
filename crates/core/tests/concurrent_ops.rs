use std::path::Path;
use std::sync::{Arc, Mutex};

use brainmap_core::workspace::Workspace;

fn seed_path() -> std::path::PathBuf {
    std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap()
        .join("seed")
}

fn copy_dir_recursive(src: &Path, dst: &Path) {
    std::fs::create_dir_all(dst).unwrap();
    for entry in std::fs::read_dir(src).unwrap() {
        let entry = entry.unwrap();
        let dest_path = dst.join(entry.file_name());
        let ftype = entry.file_type().unwrap();
        if ftype.is_symlink() {
            continue;
        }
        if ftype.is_dir() {
            copy_dir_recursive(&entry.path(), &dest_path);
        } else {
            std::fs::copy(entry.path(), &dest_path).unwrap();
        }
    }
}

fn temp_workspace() -> (tempfile::TempDir, Workspace) {
    let tmp = tempfile::tempdir().unwrap();
    copy_dir_recursive(&seed_path(), tmp.path());
    let ws = Workspace::open(tmp.path()).unwrap();
    (tmp, ws)
}

/// Helper: create a minimal valid note file on disk.
fn write_note(root: &Path, rel_path: &str, title: &str) {
    let full = root.join(rel_path);
    if let Some(parent) = full.parent() {
        std::fs::create_dir_all(parent).unwrap();
    }
    let content = format!(
        "---\nid: \"00000000-0000-0000-0000-000000000000\"\ntitle: \"{}\"\ntype: concept\ncreated: 2025-01-15\nmodified: 2025-01-15\n---\nBody of {}.\n",
        title, title
    );
    std::fs::write(&full, content).unwrap();
}

// ── Test 1: Multi-threaded reload_file on same file ─────────────
// Note: Workspace requires &mut self, so all access is serialized via Mutex.
// These tests verify that operations from arbitrary thread orderings don't
// corrupt state — not true lock-free concurrency.

#[test]
fn multithread_reload_same_file_no_panic() {
    let (_tmp, ws) = temp_workspace();
    let ws = Arc::new(Mutex::new(ws));
    let rel_path = "Concepts/Confounding.md";

    std::thread::scope(|s| {
        for _ in 0..10 {
            let ws = Arc::clone(&ws);
            s.spawn(move || {
                let mut ws = ws.lock().unwrap();
                let _ = ws.reload_file(rel_path);
            });
        }
    });

    // Verify workspace is still consistent
    let ws = ws.lock().unwrap();
    ws.graph.assert_invariants();
    // The note should still be readable
    let note = ws.read_note(rel_path).unwrap();
    assert_eq!(note.frontmatter.title, "Confounding");
}

// ── Test 2: add_file + remove_file interleaving ─────────────────

#[test]
fn multithread_interleaved_add_remove_no_panic() {
    let (tmp, ws) = temp_workspace();
    let ws = Arc::new(Mutex::new(ws));
    let root = tmp.path().to_path_buf();

    // Pre-create files for add operations
    for i in 0..10 {
        let rel = format!("concurrent-test-{}.md", i);
        write_note(&root, &rel, &format!("Concurrent Note {}", i));
    }

    std::thread::scope(|s| {
        // Thread group 1: add files
        for i in 0..10 {
            let ws = Arc::clone(&ws);
            let rel = format!("concurrent-test-{}.md", i);
            s.spawn(move || {
                let mut ws = ws.lock().unwrap();
                let _ = ws.add_file(&rel);
            });
        }

        // Thread group 2: remove some files (existing seed files)
        let remove_targets = ["Concepts/Seeing vs Doing.md", "Concepts/Confounding.md"];
        for path in remove_targets {
            let ws = Arc::clone(&ws);
            s.spawn(move || {
                let mut ws = ws.lock().unwrap();
                let _ = ws.remove_file(path);
            });
        }
    });

    // Verify workspace is consistent after all operations
    let ws = ws.lock().unwrap();
    ws.graph.assert_invariants();
}

// ── Test 3: Rapid sequential reload on different files ──────────

#[test]
fn rapid_sequential_reloads_no_corruption() {
    let (_tmp, mut ws) = temp_workspace();

    let paths = [
        "Concepts/Confounding.md",
        "Concepts/Structural Causal Models.md",
        "Concepts/Seeing vs Doing.md",
        "People/Judea Pearl.md",
        "People/Ronald Fisher.md",
    ];

    // Reload each file multiple times in rapid succession
    for _ in 0..5 {
        for path in &paths {
            let result = ws.reload_file(path);
            assert!(
                result.is_ok(),
                "reload_file({}) failed: {:?}",
                path,
                result.err()
            );
        }
    }

    // Verify graph invariants hold after all reloads
    ws.graph.assert_invariants();

    // Verify all notes are still readable with correct data
    for path in &paths {
        let note = ws.read_note(path).unwrap();
        assert!(
            !note.frontmatter.title.is_empty(),
            "title should not be empty for {}",
            path
        );
    }
}

// ── Test 4: Multi-threaded reload on different files ────────────

#[test]
fn multithread_reload_different_files_no_panic() {
    let (_tmp, ws) = temp_workspace();
    let ws = Arc::new(Mutex::new(ws));

    let paths = vec![
        "Concepts/Confounding.md",
        "Concepts/Structural Causal Models.md",
        "People/Judea Pearl.md",
        "People/Ronald Fisher.md",
    ];

    std::thread::scope(|s| {
        for path in &paths {
            let ws = Arc::clone(&ws);
            let path = path.to_string();
            s.spawn(move || {
                for _ in 0..5 {
                    let mut ws = ws.lock().unwrap();
                    let _ = ws.reload_file(&path);
                }
            });
        }
    });

    let ws = ws.lock().unwrap();
    ws.graph.assert_invariants();

    for path in &paths {
        let note = ws.read_note(path).unwrap();
        assert!(!note.frontmatter.title.is_empty());
    }
}

// ── Test 5: Add then remove the same file from multiple threads ─

#[test]
fn multithread_add_then_remove_same_file() {
    let (tmp, ws) = temp_workspace();
    let ws = Arc::new(Mutex::new(ws));

    // Create the file
    let rel = "ephemeral-note.md";
    write_note(tmp.path(), rel, "Ephemeral");

    std::thread::scope(|s| {
        // Multiple threads try to add and remove the same file
        for i in 0..8 {
            let ws = Arc::clone(&ws);
            s.spawn(move || {
                let mut ws = ws.lock().unwrap();
                if i % 2 == 0 {
                    let _ = ws.add_file(rel);
                } else {
                    let _ = ws.remove_file(rel);
                }
            });
        }
    });

    // Final state is consistent regardless of operation order
    let ws = ws.lock().unwrap();
    ws.graph.assert_invariants();
}

//! Loading, refreshing and protecting files the workspace could not read.
//! Unreadable files are made with `chmod`, so these tests are unix only.
#![cfg(unix)]

use std::collections::HashMap;
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::Path;

use brainmap_core::load::ReadFailure;
use brainmap_core::model::RelativePath;
use brainmap_core::workspace::Workspace;
use brainmap_core::BrainMapError;
use tempfile::TempDir;

fn note(id: u32, title: &str, links: &[&str]) -> String {
    let links: String = links
        .iter()
        .map(|target| format!("  - target: {target}\n    type: supports\n"))
        .collect();
    let links = if links.is_empty() {
        links
    } else {
        format!("links:\n{links}")
    };
    format!(
        "---\nid: 550e8400-e29b-41d4-a716-{id:012}\ntitle: {title}\ntype: concept\ncreated: 2025-01-15\nmodified: 2025-01-15\n{links}---\nbody of {title}\n"
    )
}

fn write(root: &Path, rel: &str, content: &str) {
    let path = root.join(rel);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, content).unwrap();
}

fn set_mode(root: &Path, rel: &str, mode: u32) {
    fs::set_permissions(root.join(rel), fs::Permissions::from_mode(mode)).unwrap();
}

fn open(root: &Path) -> Workspace {
    Workspace::open_or_init(root).unwrap()
}

fn has(ws: &Workspace, rel: &str) -> bool {
    ws.notes.contains_key(&RelativePath::new(rel))
}

fn title(ws: &Workspace, rel: &str) -> String {
    ws.read_note(rel).unwrap().frontmatter.title.clone()
}

fn failures(ws: &Workspace) -> Vec<(&str, bool)> {
    ws.read_failures()
        .iter()
        .map(|f: &ReadFailure| (f.path.as_str(), f.stale))
        .collect()
}

fn update_body(ws: &mut Workspace, rel: &str) -> brainmap_core::Result<()> {
    ws.update_note(
        rel,
        None,
        None,
        None,
        None,
        None,
        None,
        None,
        Some("edited".into()),
    )
}

fn create(ws: &mut Workspace, rel: &str) -> brainmap_core::Result<RelativePath> {
    ws.create_note(
        rel,
        "New",
        "concept",
        vec![],
        None,
        None,
        None,
        HashMap::new(),
        String::new(),
    )
}

fn retry(ws: &mut Workspace) {
    let reread = ws.reread_request().run();
    ws.apply_reread(reread).unwrap();
}

fn edges(ws: &Workspace) -> Vec<String> {
    let mut edges: Vec<String> = ws
        .graph
        .edges_for_all()
        .iter()
        .map(|e| format!("{} {} {}", e.source, e.rel, e.target))
        .collect();
    edges.sort();
    edges
}

fn assert_read_failed<T: std::fmt::Debug>(result: brainmap_core::Result<T>) {
    assert_eq!(result.unwrap_err().error_code(), "READ_FAILED");
}

/// A workspace whose `a.md` changed on disk to a version it could not read.
/// The file is readable again, so only the guard protects it.
fn workspace_with_stale_note(root: &Path, extra: &[(&str, String)]) -> Workspace {
    write(root, "a.md", &note(1, "Old", &[]));
    for (rel, content) in extra {
        write(root, rel, content);
    }
    let ws = open(root);
    write(root, "a.md", &note(1, "Newer on disk", &[]));
    set_mode(root, "a.md", 0o000);
    let ws = ws.reopen().unwrap();
    set_mode(root, "a.md", 0o644);
    assert_eq!(failures(&ws), vec![("a.md", true)]);
    ws
}

#[test]
fn files_known_not_to_be_notes_are_not_read_again() {
    let dir = TempDir::new().unwrap();
    write(dir.path(), "plain.md", "no frontmatter\n");
    write(dir.path(), "review.md", "---\nreviewer: x\n---\ntext\n");
    write(dir.path(), "note.md", &note(1, "Note", &[]));
    open(dir.path());

    // Reading either of them would now be reported as a failure.
    set_mode(dir.path(), "plain.md", 0o000);
    set_mode(dir.path(), "review.md", 0o000);
    let ws = open(dir.path());

    assert!(failures(&ws).is_empty());
    assert_eq!(ws.notes.len(), 1);
}

#[test]
fn a_plain_file_that_becomes_a_note_is_loaded() {
    let dir = TempDir::new().unwrap();
    write(dir.path(), "a.md", "no frontmatter\n");
    assert!(!has(&open(dir.path()), "a.md"));

    write(dir.path(), "a.md", &note(1, "A", &[]));

    assert!(has(&open(dir.path()), "a.md"));
}

#[test]
fn broken_frontmatter_is_read_on_every_open() {
    let dir = TempDir::new().unwrap();
    write(dir.path(), "broken.md", "---\ntitle: [unclosed\n---\n");
    write(
        dir.path(),
        "no-id.md",
        "---\ntitle: T\ntype: concept\n---\n",
    );
    open(dir.path());

    set_mode(dir.path(), "broken.md", 0o000);
    set_mode(dir.path(), "no-id.md", 0o000);

    assert_eq!(
        failures(&open(dir.path())),
        vec![("broken.md", false), ("no-id.md", false)]
    );
}

#[test]
fn an_unreadable_file_is_listed_and_not_cached() {
    let dir = TempDir::new().unwrap();
    write(dir.path(), "a.md", &note(1, "A", &[]));
    set_mode(dir.path(), "a.md", 0o000);

    let ws = open(dir.path());
    assert_eq!(failures(&ws), vec![("a.md", false)]);
    assert!(ws.read_failures()[0].error.contains("Permission denied"));
    assert_read_failed(ws.read_note("a.md"));
    assert!(ws
        .validate()
        .iter()
        .any(|issue| issue.path.as_deref() == Some("a.md")
            && issue.message.contains("could not read")));

    set_mode(dir.path(), "a.md", 0o644);
    let ws = open(dir.path());
    assert!(failures(&ws).is_empty());
    assert!(has(&ws, "a.md"));
}

#[test]
fn a_note_that_is_not_utf8_is_a_failure_and_a_plain_file_is_not() {
    let dir = TempDir::new().unwrap();
    let mut bytes = note(1, "A", &[]).into_bytes();
    bytes.push(0xFF);
    fs::write(dir.path().join("a.md"), bytes).unwrap();
    fs::write(dir.path().join("plain.md"), [b'x', 0xFF]).unwrap();

    assert_eq!(failures(&open(dir.path())), vec![("a.md", false)]);
}

#[test]
fn an_unlistable_directory_keeps_its_notes_on_refresh() {
    let dir = TempDir::new().unwrap();
    write(dir.path(), "cloud/a.md", &note(1, "A", &[]));
    write(dir.path(), "cloud-other/b.md", &note(2, "B", &[]));
    let ws = open(dir.path());

    set_mode(dir.path(), "cloud", 0o000);
    let mut ws = ws.reopen().unwrap();
    let first_open = open(dir.path());
    set_mode(dir.path(), "cloud", 0o755);

    assert_eq!(failures(&ws), vec![("cloud", true)]);
    assert!(has(&ws, "cloud/a.md"));
    assert_read_failed(update_body(&mut ws, "cloud/a.md"));
    assert!(update_body(&mut ws, "cloud-other/b.md").is_ok());

    assert_eq!(failures(&first_open), vec![("cloud", false)]);
    assert!(!has(&first_open, "cloud/a.md"));

    let ws = ws.reopen().unwrap();
    assert!(failures(&ws).is_empty());
}

#[test]
fn refresh_does_not_read_notes_that_did_not_change() {
    let dir = TempDir::new().unwrap();
    write(dir.path(), "a.md", &note(1, "A", &[]));
    let ws = open(dir.path());

    set_mode(dir.path(), "a.md", 0o000);
    let mut ws = ws.reopen().unwrap();
    set_mode(dir.path(), "a.md", 0o644);

    assert!(failures(&ws).is_empty());
    assert_eq!(title(&ws, "a.md"), "A");
    assert!(update_body(&mut ws, "a.md").is_ok());
}

#[test]
fn refresh_after_changes_made_here_equals_a_new_open() {
    let dir = TempDir::new().unwrap();
    for (id, rel) in [(1, "a.md"), (2, "b.md"), (3, "dir/c.md")] {
        write(dir.path(), rel, &note(id, rel, &[]));
    }
    let mut ws = open(dir.path());
    ws.update_note(
        "a.md",
        None,
        None,
        None,
        None,
        None,
        None,
        None,
        Some("see [b](b.md)".into()),
    )
    .unwrap();
    ws.create_link("b.md", "dir/c.md", "supports", None)
        .unwrap();
    ws.move_note("dir/c.md", "moved/c.md").unwrap();
    ws.move_folder("moved", "again").unwrap();

    let refreshed = ws.reopen().unwrap();

    let fresh = open(dir.path());
    assert_eq!(edges(&refreshed), edges(&fresh));
    assert!(edges(&fresh).contains(&"a.md mentioned-in b.md".to_string()));
    assert!(edges(&fresh).contains(&"b.md supports again/c.md".to_string()));
}

#[test]
fn refresh_drops_a_change_that_could_not_be_written() {
    let dir = TempDir::new().unwrap();
    write(dir.path(), "a.md", &note(1, "A", &[]));
    let mut ws = open(dir.path());
    set_mode(dir.path(), "a.md", 0o444);
    assert!(update_body(&mut ws, "a.md").is_err());

    let ws = ws.reopen().unwrap();

    assert_eq!(ws.read_note("a.md").unwrap().body, "body of A\n");
}

#[test]
fn a_symlinked_directory_that_cannot_be_listed_is_a_failure() {
    let outside = TempDir::new().unwrap();
    let dir = TempDir::new().unwrap();
    write(outside.path(), "cloud/a.md", &note(1, "A", &[]));
    write(outside.path(), "cloud/plain.md", "plain\n");
    write(dir.path(), "b.md", &note(2, "B", &[]));
    std::os::unix::fs::symlink(outside.path().join("cloud"), dir.path().join("cloud")).unwrap();
    let ws = open(dir.path());
    assert!(has(&ws, "cloud/a.md"));

    set_mode(outside.path(), "cloud", 0o000);
    let mut ws = ws.reopen().unwrap();
    set_mode(outside.path(), "cloud", 0o755);

    assert_eq!(failures(&ws), vec![("cloud", true)]);
    assert!(has(&ws, "cloud/a.md"));
    assert!(update_body(&mut ws, "b.md").is_ok());

    // What the cache knew about the directory is still there.
    set_mode(outside.path(), "cloud/plain.md", 0o000);
    assert!(failures(&open(dir.path())).is_empty());
}

#[test]
fn links_that_lead_nowhere_are_not_failures() {
    let dir = TempDir::new().unwrap();
    write(dir.path(), "file.txt", "x");
    for (target, link) in [
        ("loop.md", "loop.md"),
        ("missing.md", "gone.md"),
        ("file.txt/x.md", "through-file.md"),
    ] {
        std::os::unix::fs::symlink(target, dir.path().join(link)).unwrap();
    }

    assert!(failures(&open(dir.path())).is_empty());
}

#[test]
fn refresh_applies_changes_additions_and_removals() {
    let dir = TempDir::new().unwrap();
    write(dir.path(), "a.md", &note(1, "A", &[]));
    write(dir.path(), "gone.md", &note(2, "Gone", &[]));
    let ws = open(dir.path());

    write(dir.path(), "a.md", &note(1, "A changed", &[]));
    write(dir.path(), "new.md", &note(3, "New", &[]));
    fs::remove_file(dir.path().join("gone.md")).unwrap();
    let ws = ws.reopen().unwrap();

    assert_eq!(title(&ws, "a.md"), "A changed");
    assert!(has(&ws, "new.md"));
    assert!(!has(&ws, "gone.md"));
}

#[test]
fn a_changed_note_that_cannot_be_read_keeps_the_loaded_version() {
    let dir = TempDir::new().unwrap();
    let ws = workspace_with_stale_note(dir.path(), &[]);
    assert_eq!(title(&ws, "a.md"), "Old");

    let ws = ws.reopen().unwrap();

    assert!(failures(&ws).is_empty());
    assert_eq!(title(&ws, "a.md"), "Newer on disk");
}

#[test]
fn a_stale_note_is_never_written() {
    let dir = TempDir::new().unwrap();
    let mut ws = workspace_with_stale_note(
        dir.path(),
        &[
            ("target.md", note(2, "Target", &[])),
            ("linked.md", note(3, "Linked", &["a.md"])),
        ],
    );
    let on_disk = fs::read_to_string(dir.path().join("a.md")).unwrap();
    assert!(has(&ws, "linked.md"));

    assert_read_failed(update_body(&mut ws, "a.md"));
    assert_read_failed(ws.create_link("a.md", "target.md", "supports", None));
    assert_read_failed(ws.delete_link("a.md", "target.md", "supports"));
    assert_read_failed(ws.move_note("a.md", "sub/b.md"));

    assert_eq!(
        fs::read_to_string(dir.path().join("a.md")).unwrap(),
        on_disk
    );
    assert_eq!(ws.read_note("a.md").unwrap().body, "body of Old\n");
    assert!(ws.read_note("a.md").unwrap().frontmatter.links.is_empty());
    assert!(!dir.path().join("sub").exists());
}

#[test]
fn moves_that_would_rewrite_a_stale_note_change_nothing() {
    let dir = TempDir::new().unwrap();
    write(dir.path(), "a.md", &note(1, "Old", &["dir/t.md"]));
    write(dir.path(), "dir/t.md", &note(2, "Target", &[]));
    let ws = open(dir.path());
    write(dir.path(), "a.md", &note(1, "Newer on disk", &["dir/t.md"]));
    set_mode(dir.path(), "a.md", 0o000);
    let mut ws = ws.reopen().unwrap();
    set_mode(dir.path(), "a.md", 0o644);
    assert_eq!(failures(&ws), vec![("a.md", true)]);

    assert_read_failed(ws.move_note("dir/t.md", "elsewhere/t.md"));
    assert_read_failed(ws.move_folder("dir", "elsewhere"));

    assert!(dir.path().join("dir/t.md").exists());
    assert!(!dir.path().join("elsewhere").exists());
    assert!(fs::read_to_string(dir.path().join("a.md"))
        .unwrap()
        .contains("Newer on disk"));
}

#[test]
fn a_folder_with_an_unread_file_is_not_moved() {
    let dir = TempDir::new().unwrap();
    write(dir.path(), "dir/a.md", &note(1, "A", &[]));
    set_mode(dir.path(), "dir/a.md", 0o000);
    let mut ws = open(dir.path());

    assert_read_failed(ws.move_folder("dir", "elsewhere"));

    assert!(dir.path().join("dir/a.md").exists());
}

#[test]
fn a_new_note_never_replaces_an_existing_file() {
    let dir = TempDir::new().unwrap();
    write(dir.path(), "unread.md", &note(1, "Unread", &[]));
    set_mode(dir.path(), "unread.md", 0o000);
    write(dir.path(), "plain.md", "plain text\n");
    write(dir.path(), "note.md", &note(2, "Note", &[]));
    let mut ws = open(dir.path());
    set_mode(dir.path(), "unread.md", 0o644);

    assert_read_failed(create(&mut ws, "unread.md"));
    assert_read_failed(ws.move_note("note.md", "unread.md"));
    for result in [
        create(&mut ws, "plain.md").map(|_| ()),
        ws.move_note("note.md", "plain.md").map(|_| ()),
    ] {
        assert!(matches!(result, Err(BrainMapError::DuplicatePath(_))));
    }

    assert!(fs::read_to_string(dir.path().join("unread.md"))
        .unwrap()
        .contains("title: Unread"));
    assert_eq!(
        fs::read_to_string(dir.path().join("plain.md")).unwrap(),
        "plain text\n"
    );
    assert!(dir.path().join("note.md").exists());
}

#[test]
fn a_note_can_be_renamed_to_another_case() {
    let dir = TempDir::new().unwrap();
    write(dir.path(), "note.md", &note(1, "Note", &[]));
    let mut ws = open(dir.path());

    ws.move_note("note.md", "Note.md").unwrap();

    assert!(has(&ws, "Note.md"));
}

/// Only a case-sensitive filesystem can hold both, so elsewhere it does nothing.
#[test]
fn a_rename_to_another_case_does_not_replace_a_different_note() {
    let dir = TempDir::new().unwrap();
    write(dir.path(), "note.md", &note(1, "Lower", &[]));
    if dir.path().join("NOTE.md").exists() {
        return;
    }
    write(dir.path(), "NOTE.md", &note(2, "Upper", &[]));
    let mut ws = open(dir.path());

    assert!(ws.move_note("note.md", "NOTE.md").is_err());

    assert_eq!(title(&ws, "NOTE.md"), "Upper");
}

#[test]
fn a_failed_reload_marks_the_note_only_when_the_file_changed() {
    let dir = TempDir::new().unwrap();
    write(dir.path(), "a.md", &note(1, "A", &[]));
    let mut ws = open(dir.path());

    set_mode(dir.path(), "a.md", 0o000);
    assert_read_failed(ws.reload_file("a.md"));
    assert!(failures(&ws).is_empty());

    set_mode(dir.path(), "a.md", 0o644);
    write(dir.path(), "a.md", &note(1, "A changed", &[]));
    set_mode(dir.path(), "a.md", 0o000);
    assert_read_failed(ws.reload_file("a.md"));
    assert_eq!(failures(&ws), vec![("a.md", true)]);

    set_mode(dir.path(), "a.md", 0o644);
    ws.reload_file("a.md").unwrap();
    assert!(failures(&ws).is_empty());
    assert_eq!(title(&ws, "a.md"), "A changed");
}

#[test]
fn a_change_event_for_a_file_that_does_not_answer_keeps_the_note() {
    let dir = TempDir::new().unwrap();
    write(dir.path(), "cloud/a.md", &note(1, "A", &[]));
    let mut ws = open(dir.path());

    set_mode(dir.path(), "cloud", 0o000);
    let reloaded = ws.reload_file("cloud/a.md");
    retry(&mut ws);
    set_mode(dir.path(), "cloud", 0o755);

    assert_read_failed(reloaded);
    assert_eq!(failures(&ws), vec![("cloud/a.md", true)]);
    assert!(has(&ws, "cloud/a.md"));
}

#[test]
fn a_plain_file_that_is_not_utf8_is_not_a_failure_when_it_changes() {
    let dir = TempDir::new().unwrap();
    let mut ws = open(dir.path());
    fs::write(dir.path().join("plain.md"), [b'x', 0xFF]).unwrap();

    assert!(ws.add_file("plain.md").is_err());

    assert!(failures(&ws).is_empty());
}

#[test]
fn retrying_reads_applies_what_it_finds() {
    let dir = TempDir::new().unwrap();
    for (id, rel) in [(1, "note.md"), (2, "gone.md"), (3, "still.md")] {
        write(dir.path(), rel, &note(id, rel, &[]));
    }
    write(dir.path(), "plain.md", "plain text\n");
    for rel in ["gone.md", "note.md", "plain.md", "still.md"] {
        set_mode(dir.path(), rel, 0o000);
    }
    let mut ws = open(dir.path());
    assert_eq!(failures(&ws).len(), 4);

    set_mode(dir.path(), "note.md", 0o644);
    set_mode(dir.path(), "plain.md", 0o644);
    fs::remove_file(dir.path().join("gone.md")).unwrap();
    retry(&mut ws);

    assert_eq!(failures(&ws), vec![("still.md", false)]);
    assert!(has(&ws, "note.md"));
}

#[test]
fn a_late_retry_does_not_undo_what_file_events_did_meanwhile() {
    let dir = TempDir::new().unwrap();
    for (id, rel) in [(1, "back.md"), (2, "gone.md"), (3, "still.md")] {
        write(dir.path(), rel, &note(id, rel, &[]));
        set_mode(dir.path(), rel, 0o000);
    }
    let mut ws = open(dir.path());
    let reread = ws.reread_request().run();

    set_mode(dir.path(), "back.md", 0o644);
    ws.add_file("back.md").unwrap();
    fs::remove_file(dir.path().join("gone.md")).unwrap();
    ws.remove_file("gone.md").unwrap();
    ws.apply_reread(reread).unwrap();

    assert_eq!(failures(&ws), vec![("still.md", false)]);
    assert!(update_body(&mut ws, "back.md").is_ok());
}

#[test]
fn a_plain_file_leaves_the_list_when_an_event_shows_it_can_be_read() {
    let dir = TempDir::new().unwrap();
    write(dir.path(), "plain.md", "plain\n");
    set_mode(dir.path(), "plain.md", 0o000);
    let mut ws = open(dir.path());
    assert_eq!(failures(&ws), vec![("plain.md", false)]);

    set_mode(dir.path(), "plain.md", 0o644);
    assert!(ws.add_file("plain.md").is_err());

    assert!(failures(&ws).is_empty());
}

#[test]
fn a_path_that_now_leads_nowhere_is_gone_and_not_unreadable() {
    let dir = TempDir::new().unwrap();
    write(dir.path(), "dir/a.md", &note(1, "A", &[]));
    let mut ws = open(dir.path());
    fs::remove_dir_all(dir.path().join("dir")).unwrap();
    fs::write(dir.path().join("dir"), "a file now").unwrap();
    std::os::unix::fs::symlink("loop.md", dir.path().join("loop.md")).unwrap();

    for rel in ["dir/a.md", "loop.md"] {
        assert_eq!(ws.add_file(rel).unwrap_err().error_code(), "FILE_NOT_FOUND");
        assert!(!brainmap_core::load::file_exists(&dir.path().join(rel)).unwrap());
    }

    assert!(failures(&ws).is_empty());
}

#[test]
fn retrying_a_directory_does_not_read_files_already_known() {
    let dir = TempDir::new().unwrap();
    write(dir.path(), "cloud/a.md", &note(1, "A", &[]));
    write(dir.path(), "cloud/plain.md", "plain\n");
    let ws = open(dir.path());
    set_mode(dir.path(), "cloud", 0o000);
    let mut ws = ws.reopen().unwrap();

    // Reading either of them would now be reported as a failure.
    set_mode(dir.path(), "cloud", 0o755);
    set_mode(dir.path(), "cloud/a.md", 0o000);
    set_mode(dir.path(), "cloud/plain.md", 0o000);
    retry(&mut ws);

    assert!(failures(&ws).is_empty());
    assert!(has(&ws, "cloud/a.md"));
}

#[test]
fn retrying_a_directory_loads_its_files_and_lists_the_ones_that_fail() {
    let dir = TempDir::new().unwrap();
    write(dir.path(), "cloud/a.md", &note(1, "A", &[]));
    write(dir.path(), "cloud/b.md", &note(2, "B", &[]));
    set_mode(dir.path(), "cloud", 0o000);
    let mut ws = open(dir.path());

    set_mode(dir.path(), "cloud", 0o755);
    set_mode(dir.path(), "cloud/b.md", 0o000);
    retry(&mut ws);

    assert!(has(&ws, "cloud/a.md"));
    assert_eq!(failures(&ws), vec![("cloud/b.md", false)]);
}

#[test]
fn retrying_a_directory_that_was_deleted_removes_its_notes() {
    let dir = TempDir::new().unwrap();
    write(dir.path(), "cloud/a.md", &note(1, "A", &[]));
    let ws = open(dir.path());
    set_mode(dir.path(), "cloud", 0o000);
    let mut ws = ws.reopen().unwrap();
    assert!(has(&ws, "cloud/a.md"));

    set_mode(dir.path(), "cloud", 0o755);
    fs::remove_dir_all(dir.path().join("cloud")).unwrap();
    retry(&mut ws);

    assert!(failures(&ws).is_empty());
    assert!(!has(&ws, "cloud/a.md"));
}

#[test]
fn an_older_version_stays_protected_when_the_file_becomes_invalid() {
    let dir = TempDir::new().unwrap();
    let mut ws = workspace_with_stale_note(dir.path(), &[]);
    write(dir.path(), "a.md", "---\ntitle: [unclosed\n---\n");

    retry(&mut ws);

    assert_eq!(failures(&ws), vec![("a.md", true)]);
    assert_read_failed(update_body(&mut ws, "a.md"));
}

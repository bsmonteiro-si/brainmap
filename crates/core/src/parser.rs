use std::io::{self, ErrorKind};
use std::path::Path;

use regex::Regex;
use tracing::debug;

use crate::error::{BrainMapError, Result};
use crate::model::{Frontmatter, InlineLink, Note, NoteId, RelativePath};

pub fn parse_note(content: &str, path: &RelativePath) -> Result<Note> {
    let (raw_yaml, body) = split_frontmatter(content)?;
    let mut frontmatter: Frontmatter = serde_yaml::from_str(&raw_yaml)
        .map_err(|e| BrainMapError::InvalidYaml(format!("{}: {}", path, e)))?;

    if frontmatter.id.0.is_nil() {
        frontmatter.id = NoteId::new();
    }

    let inline_links = extract_inline_links(&body, path);

    Ok(Note {
        path: path.clone(),
        frontmatter,
        body,
        inline_links,
    })
}

pub fn serialize_note(note: &Note) -> Result<String> {
    let yaml = serde_yaml::to_string(&note.frontmatter)?;
    Ok(format!("---\n{}---\n{}", yaml, note.body))
}

/// Text of a `.md` file, by what `declares_note` says about it.
pub(crate) enum Source {
    DeclaresNote(String),
    NotANote(String),
}

/// A note that is not valid UTF-8 is an error, because saving it would lose
/// the bytes that do not decode. In a file that is not a note it does not matter.
pub(crate) fn read_source(path: &Path) -> io::Result<Source> {
    let (content, is_utf8) = match String::from_utf8(std::fs::read(path)?) {
        Ok(content) => (content, true),
        Err(e) => (String::from_utf8_lossy(e.as_bytes()).into_owned(), false),
    };
    match (declares_note(&content), is_utf8) {
        (false, _) => Ok(Source::NotANote(content)),
        (true, true) => Ok(Source::DeclaresNote(content)),
        (true, false) => Err(io::Error::new(ErrorKind::InvalidData, "not valid UTF-8")),
    }
}

pub fn parse_file(workspace_root: &Path, file_path: &Path) -> Result<Note> {
    let relative = file_path.strip_prefix(workspace_root).map_err(|_| {
        BrainMapError::InvalidWorkspace(format!(
            "{} is not under {}",
            file_path.display(),
            workspace_root.display()
        ))
    })?;

    let rel_path = RelativePath::new(&relative.to_string_lossy());
    let source = read_source(file_path).map_err(|e| match e.kind() {
        ErrorKind::NotFound => BrainMapError::FileNotFound(file_path.display().to_string()),
        _ => BrainMapError::ReadFailed {
            path: rel_path.as_str().to_string(),
            reason: e.to_string(),
        },
    })?;
    let (Source::DeclaresNote(content) | Source::NotANote(content)) = source;

    debug!(path = %rel_path, "parsing file");
    parse_note(&content, &rel_path)
}

/// False only when the content is certain not to be a BrainMap note: it has no
/// frontmatter, or its frontmatter is valid YAML that does not describe a note.
/// Broken frontmatter counts as a note, so that it is reported.
///
/// The answer is cached across sessions (`non_note_cache`), so whenever this is
/// false `parse_note` must fail. Bump `CACHE_VERSION` when a change here, in
/// `split_frontmatter` or in the required `Frontmatter` fields makes a rejected
/// file acceptable.
pub(crate) fn declares_note(content: &str) -> bool {
    if !content.trim_start().starts_with("---") {
        return false;
    }
    let Ok((raw_yaml, _)) = split_frontmatter(content) else {
        return true;
    };
    let value = serde_yaml::from_str(&raw_yaml).map(|value| match value {
        serde_yaml::Value::Tagged(tagged) => tagged.value,
        value => value,
    });
    match value {
        Ok(serde_yaml::Value::Mapping(fields)) => {
            // Without `id` but with the other identifying fields, it is a note
            // someone wrote by hand and forgot the `id` of.
            fields.contains_key("id")
                || (fields.contains_key("title") && fields.contains_key("type"))
        }
        Ok(_) => false,
        Err(_) => true,
    }
}

fn split_frontmatter(content: &str) -> Result<(String, String)> {
    let trimmed = content.trim_start();
    if !trimmed.starts_with("---") {
        return Err(BrainMapError::InvalidYaml(
            "file does not start with ---".to_string(),
        ));
    }

    let after_first = &trimmed[3..];
    let after_first = after_first.strip_prefix('\n').unwrap_or(after_first);

    let end = after_first
        .find("\n---")
        .ok_or_else(|| BrainMapError::InvalidYaml("no closing --- found".to_string()))?;

    let yaml = after_first[..end].to_string();
    let body_start = end + 4; // skip \n---
    let body = if body_start < after_first.len() {
        let rest = &after_first[body_start..];
        rest.strip_prefix('\n').unwrap_or(rest).to_string()
    } else {
        String::new()
    };

    Ok((yaml, body))
}

fn extract_inline_links(body: &str, note_path: &RelativePath) -> Vec<InlineLink> {
    let re = Regex::new(r"\[([^\]]*)\]\(([^)]+\.md)\)").unwrap();
    re.captures_iter(body)
        .map(|cap| {
            let label = cap.get(1).map(|m| m.as_str().to_string());
            let raw_target = cap[2].to_string();
            let resolved = note_path.resolve_relative(&raw_target);

            InlineLink {
                target: resolved.as_str().to_string(),
                label: label.filter(|l| !l.is_empty()),
                position: cap.get(0).unwrap().start(),
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_note(yaml: &str, body: &str) -> String {
        format!("---\n{}\n---\n{}", yaml, body)
    }

    #[test]
    fn test_parse_minimal_concept() {
        let content = make_note(
            r#"id: "550e8400-e29b-41d4-a716-446655440000"
title: "Causality"
type: concept
tags: [causality, philosophy]
status: draft
created: 2025-01-15
modified: 2025-01-15
domain: philosophy
maturity: seed"#,
            "Some body content.\n",
        );

        let path = RelativePath::new("Concepts/Causality.md");
        let note = parse_note(&content, &path).unwrap();

        assert_eq!(note.frontmatter.title, "Causality");
        assert_eq!(note.frontmatter.note_type, "concept");
        assert_eq!(note.frontmatter.tags.len(), 2);
        assert!(note.frontmatter.tags.contains(&"causality".to_string()));
        assert!(note.frontmatter.tags.contains(&"philosophy".to_string()));
        assert_eq!(note.body, "Some body content.\n");
        assert!(note.frontmatter.extra.contains_key("domain"));
        assert!(note.frontmatter.extra.contains_key("maturity"));
    }

    #[test]
    fn test_parse_with_links() {
        let content = make_note(
            r#"id: "550e8400-e29b-41d4-a716-446655440001"
title: "Test"
type: concept
created: 2025-01-15
modified: 2025-01-15
links:
  - target: Concepts/SCM.md
    type: related-to
    annotation: "see also""#,
            "Body text.\n",
        );

        let path = RelativePath::new("test.md");
        let note = parse_note(&content, &path).unwrap();

        assert_eq!(note.frontmatter.links.len(), 1);
        assert_eq!(note.frontmatter.links[0].target, "Concepts/SCM.md");
        assert_eq!(note.frontmatter.links[0].rel, "related-to");
        assert_eq!(
            note.frontmatter.links[0].annotation.as_deref(),
            Some("see also")
        );
    }

    #[test]
    fn test_extract_inline_links() {
        let body = "Read about [structural causal models](../Concepts/SCM.md) and [RCTs](../Concepts/RCT.md).";
        let path = RelativePath::new("Chapter 1/intro.md");
        let links = extract_inline_links(body, &path);

        assert_eq!(links.len(), 2);
        assert_eq!(links[0].target, "Concepts/SCM.md");
        assert_eq!(links[0].label.as_deref(), Some("structural causal models"));
        assert_eq!(links[1].target, "Concepts/RCT.md");
    }

    #[test]
    fn test_no_frontmatter_delimiter() {
        let result = parse_note("no frontmatter here", &RelativePath::new("test.md"));
        assert!(result.is_err());
    }

    #[test]
    fn test_round_trip_preserves_extra_fields() {
        let content = make_note(
            r#"id: "550e8400-e29b-41d4-a716-446655440002"
title: "Person Note"
type: person
created: 2025-01-15
modified: 2025-01-15
affiliation: "MIT"
field: "Computer Science"
era: modern"#,
            "Bio goes here.\n",
        );

        let path = RelativePath::new("People/Person.md");
        let note = parse_note(&content, &path).unwrap();

        assert!(note.frontmatter.extra.contains_key("affiliation"));
        assert!(note.frontmatter.extra.contains_key("field"));
        assert!(note.frontmatter.extra.contains_key("era"));

        let serialized = serialize_note(&note).unwrap();
        let reparsed = parse_note(&serialized, &path).unwrap();

        assert_eq!(reparsed.frontmatter.title, note.frontmatter.title);
        assert_eq!(reparsed.frontmatter.note_type, note.frontmatter.note_type);
        assert!(reparsed.frontmatter.extra.contains_key("affiliation"));
        assert!(reparsed.frontmatter.extra.contains_key("field"));
        assert!(reparsed.frontmatter.extra.contains_key("era"));
        assert_eq!(reparsed.body, note.body);
    }

    #[test]
    fn test_inline_links_skip_non_md() {
        let body = "See [image](photo.png) and [note](Concepts/X.md).";
        let path = RelativePath::new("test.md");
        let links = extract_inline_links(body, &path);

        assert_eq!(links.len(), 1);
        assert_eq!(links[0].target, "Concepts/X.md");
    }

    // --- Phase 2c: parser error path tests ---

    #[test]
    fn test_missing_closing_delimiter() {
        let content = "---\ntitle: \"Test\"\ntype: concept\n";
        let result = parse_note(content, &RelativePath::new("test.md"));
        assert!(result.is_err());
        let err_msg = result.unwrap_err().to_string();
        assert!(
            err_msg.contains("no closing ---"),
            "expected 'no closing ---' error, got: {}",
            err_msg
        );
    }

    #[test]
    fn test_empty_frontmatter() {
        // Empty YAML between delimiters — serde fails on missing required fields
        let content = "---\n---\nbody text\n";
        let result = parse_note(content, &RelativePath::new("test.md"));
        assert!(
            result.is_err(),
            "empty frontmatter should fail due to missing required fields"
        );
    }

    #[test]
    fn test_invalid_yaml_syntax() {
        let content = make_note("invalid: [unclosed", "body");
        let result = parse_note(&content, &RelativePath::new("test.md"));
        assert!(
            result.is_err(),
            "unclosed YAML sequence should cause a parse error"
        );
    }

    #[test]
    fn test_missing_title_errors() {
        // title is a required field on Frontmatter (no serde default)
        let content = make_note(
            r#"id: "550e8400-e29b-41d4-a716-446655440010"
type: concept
created: 2025-01-15
modified: 2025-01-15"#,
            "body\n",
        );
        let result = parse_note(&content, &RelativePath::new("test.md"));
        assert!(
            result.is_err(),
            "missing title should cause a deserialization error"
        );
    }

    #[test]
    fn test_missing_type_errors() {
        // type (note_type) is a required field on Frontmatter (no serde default)
        let content = make_note(
            r#"id: "550e8400-e29b-41d4-a716-446655440011"
title: "Test"
created: 2025-01-15
modified: 2025-01-15"#,
            "body\n",
        );
        let result = parse_note(&content, &RelativePath::new("test.md"));
        assert!(
            result.is_err(),
            "missing type should cause a deserialization error"
        );
    }

    #[test]
    fn test_missing_id_errors() {
        // id is a required field on Frontmatter (no #[serde(default)] on the field)
        // The nil-UUID check in parse_note handles explicit zero UUIDs, not missing ids
        let content = make_note(
            r#"title: "Test"
type: concept
created: 2025-01-15
modified: 2025-01-15"#,
            "body\n",
        );
        let result = parse_note(&content, &RelativePath::new("test.md"));
        assert!(
            result.is_err(),
            "missing id should cause a deserialization error"
        );
    }

    #[test]
    fn test_nil_id_generates_uuid() {
        // When id is an explicit nil UUID, parse_note replaces it with a fresh UUID
        let content = make_note(
            r#"id: "00000000-0000-0000-0000-000000000000"
title: "Test"
type: concept
created: 2025-01-15
modified: 2025-01-15"#,
            "body\n",
        );
        let note = parse_note(&content, &RelativePath::new("test.md")).unwrap();
        assert!(
            !note.frontmatter.id.0.is_nil(),
            "nil UUID should be replaced with a generated one"
        );
    }

    #[test]
    fn test_empty_tags_is_empty_vec() {
        let content = make_note(
            r#"id: "550e8400-e29b-41d4-a716-446655440012"
title: "Test"
type: concept
tags: []
created: 2025-01-15
modified: 2025-01-15"#,
            "body\n",
        );
        let note = parse_note(&content, &RelativePath::new("test.md")).unwrap();
        assert!(note.frontmatter.tags.is_empty());
    }

    #[test]
    fn test_missing_tags_is_empty_vec() {
        let content = make_note(
            r#"id: "550e8400-e29b-41d4-a716-446655440013"
title: "Test"
type: concept
created: 2025-01-15
modified: 2025-01-15"#,
            "body\n",
        );
        let note = parse_note(&content, &RelativePath::new("test.md")).unwrap();
        assert!(note.frontmatter.tags.is_empty());
    }

    #[test]
    fn test_inline_link_with_special_chars() {
        // URL-encoded paths are NOT decoded — %20 stays as %20 in the resolved target
        let body = "[my note](../Concepts/Some%20Note.md)";
        let path = RelativePath::new("Chapter 1/intro.md");
        let links = extract_inline_links(body, &path);

        assert_eq!(links.len(), 1);
        assert!(
            links[0].target.contains("Some%20Note.md"),
            "URL-encoded chars should be preserved, got: {}",
            links[0].target
        );
        assert_eq!(links[0].label.as_deref(), Some("my note"));
    }

    #[test]
    fn test_inline_link_unclosed_bracket() {
        // Malformed link syntax — no ] before ( — regex should not match
        let body = "[broken link(path.md)";
        let path = RelativePath::new("test.md");
        let links = extract_inline_links(body, &path);
        assert!(
            links.is_empty(),
            "unclosed bracket should not produce any links"
        );
    }

    #[test]
    fn declares_note_is_false_only_for_files_that_are_not_notes() {
        for content in [
            "",
            "plain text",
            "---\nreviewer: x\n---\n",
            "---\ntitle: only a title\n---\n",
            "---\n- a list\n---\n",
            "---\njust a line\n---\n",
        ] {
            assert!(!declares_note(content), "{content:?}");
        }
        for content in [
            "---\nid: x\n---\n",
            "---\ntitle: T\ntype: concept\n---\n",
            "---\ntitle: [unclosed\n---\n",
            "---\ntitle: never closed\n",
            "---\n---\n",
        ] {
            assert!(declares_note(content), "{content:?}");
        }
    }

    proptest::proptest! {
        /// The non-note cache relies on this: a rejected file is not read again.
        #[test]
        fn a_file_that_declares_no_note_never_parses(
            lead in "[ \n]{0,2}",
            lines in proptest::sample::subsequence(vec![
                "id: 550e8400-e29b-41d4-a716-446655440000",
                "title: T",
                "type: concept",
                "created: 2025-01-15",
                "modified: 2025-01-15",
                "other: 1",
                "- item",
                "!tag",
                "---",
            ], 0..=8),
        ) {
            let content = format!("{lead}---\n{}\n---\nbody", lines.join("\n"));
            if !declares_note(&content) {
                proptest::prop_assert!(parse_note(&content, &RelativePath::new("a.md")).is_err());
            }
        }
    }

    #[test]
    fn test_body_with_no_links() {
        let body = "Just some plain text with no markdown links at all.";
        let path = RelativePath::new("test.md");
        let links = extract_inline_links(body, &path);
        assert!(links.is_empty());
    }
}

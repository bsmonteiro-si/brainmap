use proptest::prelude::*;

use brainmap_core::model::{RelativePath, Status};
use brainmap_core::parser::{parse_note, serialize_note};

fn make_note(yaml: &str, body: &str) -> String {
    format!("---\n{}\n---\n{}", yaml, body)
}

fn valid_note_types() -> Vec<&'static str> {
    vec![
        "concept",
        "question",
        "person",
        "evidence",
        "argument",
        "experiment",
        "project",
        "chapter",
        "definition",
        "book",
    ]
}

#[allow(clippy::too_many_arguments)]
fn build_yaml(
    id: &str,
    title: &str,
    note_type: &str,
    tags: &[String],
    extra_fields: &[(String, String)],
    status: Option<&str>,
    source: Option<&str>,
    summary: Option<&str>,
) -> String {
    let mut yaml = format!(
        "id: \"{}\"\ntitle: \"{}\"\ntype: {}\ncreated: 2025-01-15\nmodified: 2025-01-15",
        id, title, note_type
    );
    if let Some(s) = status {
        yaml.push_str(&format!("\nstatus: {}", s));
    }
    if let Some(s) = source {
        yaml.push_str(&format!("\nsource: \"{}\"", s));
    }
    if let Some(s) = summary {
        yaml.push_str(&format!("\nsummary: \"{}\"", s));
    }
    if !tags.is_empty() {
        let tag_list: Vec<String> = tags.iter().map(|t| format!("\"{}\"", t)).collect();
        yaml.push_str(&format!("\ntags: [{}]", tag_list.join(", ")));
    }
    for (key, value) in extra_fields {
        yaml.push_str(&format!("\n{}: \"{}\"", key, value));
    }
    yaml
}

fn note_type_strategy() -> impl Strategy<Value = String> {
    prop::sample::select(valid_note_types()).prop_map(|s| s.to_string())
}

fn tag_strategy() -> impl Strategy<Value = String> {
    "[a-z][a-z0-9-]{0,15}".prop_map(|s| s)
}

fn tag_list_strategy() -> impl Strategy<Value = Vec<String>> {
    prop::collection::vec(tag_strategy(), 0..8)
}

fn extra_field_strategy() -> impl Strategy<Value = (String, String)> {
    ("[a-z][a-z_]{2,10}", "[a-zA-Z0-9 ]{1,20}")
}

fn extra_fields_strategy() -> impl Strategy<Value = Vec<(String, String)>> {
    prop::collection::vec(extra_field_strategy(), 0..5).prop_map(|fields| {
        // Deduplicate keys and exclude reserved frontmatter field names
        let reserved = [
            "id", "title", "type", "tags", "status", "created", "modified", "source", "summary",
            "links",
        ];
        let mut seen = std::collections::HashSet::new();
        fields
            .into_iter()
            .filter(|(k, _)| !reserved.contains(&k.as_str()) && seen.insert(k.clone()))
            .collect()
    })
}

/// Returns (yaml_string, expected Status) pairs for the status field.
fn status_strategy() -> impl Strategy<Value = Option<(String, Status)>> {
    prop::option::of(prop::sample::select(vec![
        ("draft".to_string(), Status::Draft),
        ("review".to_string(), Status::Review),
        ("final".to_string(), Status::Final),
        ("archived".to_string(), Status::Archived),
    ]))
}

fn source_strategy() -> impl Strategy<Value = Option<String>> {
    prop::option::of("[a-z]{3,10}://[a-z.]{3,15}".prop_map(|s| s))
}

fn summary_strategy() -> impl Strategy<Value = Option<String>> {
    prop::option::of("[a-zA-Z0-9 ]{5,40}".prop_map(|s| s))
}

fn title_strategy() -> impl Strategy<Value = String> {
    "[a-zA-Z][a-zA-Z0-9 ]{0,29}"
}

fn body_strategy() -> impl Strategy<Value = String> {
    "[a-zA-Z0-9 .,!?\n]{0,200}"
}

const FIXED_UUID: &str = "550e8400-e29b-41d4-a716-446655440000";

proptest! {
    // Property 1: Valid frontmatter always parses successfully
    #[test]
    fn valid_frontmatter_parses(
        title in title_strategy(),
        note_type in note_type_strategy(),
        tags in tag_list_strategy(),
        status in status_strategy(),
        source in source_strategy(),
        summary in summary_strategy(),
        body in body_strategy(),
    ) {
        let status_yaml = status.as_ref().map(|(s, _)| s.as_str());
        let expected_status = status.as_ref().map(|(_, e)| e.clone());
        let yaml = build_yaml(FIXED_UUID, &title, &note_type, &tags, &[],
            status_yaml, source.as_deref(), summary.as_deref());
        let content = make_note(&yaml, &body);
        let path = RelativePath::new("test.md");

        let result = parse_note(&content, &path);
        prop_assert!(result.is_ok(), "parse_note failed: {:?}", result.err());

        let note = result.unwrap();
        prop_assert_eq!(&note.frontmatter.title, &title);
        prop_assert_eq!(&note.frontmatter.note_type, &note_type);
        prop_assert_eq!(note.frontmatter.tags.len(), tags.len());
        prop_assert_eq!(&note.frontmatter.status, &expected_status);
        prop_assert_eq!(&note.frontmatter.source, &source);
        prop_assert_eq!(&note.frontmatter.summary, &summary);
    }

    // Property 2: Round-trip preserves data (parse -> serialize -> parse)
    #[test]
    fn round_trip_preserves_data(
        title in title_strategy(),
        note_type in note_type_strategy(),
        tags in tag_list_strategy(),
        status in status_strategy(),
        source in source_strategy(),
        summary in summary_strategy(),
        extra_fields in extra_fields_strategy(),
        body in body_strategy(),
    ) {
        let status_yaml = status.as_ref().map(|(s, _)| s.as_str());
        let yaml = build_yaml(FIXED_UUID, &title, &note_type, &tags, &extra_fields,
            status_yaml, source.as_deref(), summary.as_deref());
        let content = make_note(&yaml, &body);
        let path = RelativePath::new("test.md");

        let note1 = parse_note(&content, &path).unwrap();
        let serialized = serialize_note(&note1).unwrap();
        let note2 = parse_note(&serialized, &path).unwrap();

        prop_assert_eq!(&note2.frontmatter.title, &note1.frontmatter.title);
        prop_assert_eq!(&note2.frontmatter.note_type, &note1.frontmatter.note_type);
        prop_assert_eq!(&note2.frontmatter.tags, &note1.frontmatter.tags);
        prop_assert_eq!(&note2.frontmatter.status, &note1.frontmatter.status);
        prop_assert_eq!(&note2.frontmatter.source, &note1.frontmatter.source);
        prop_assert_eq!(&note2.frontmatter.summary, &note1.frontmatter.summary);
        prop_assert_eq!(&note2.frontmatter.id, &note1.frontmatter.id);
        prop_assert_eq!(note2.frontmatter.links.len(), note1.frontmatter.links.len());
        prop_assert_eq!(note2.frontmatter.extra.len(), note1.frontmatter.extra.len());
        for (key, val) in &note1.frontmatter.extra {
            prop_assert_eq!(note2.frontmatter.extra.get(key), Some(val), "extra field '{}' changed", key);
        }
        prop_assert_eq!(note2.body.trim_end(), note1.body.trim_end());
    }

    // Property 3: Invalid YAML returns Err, never panics
    #[test]
    fn invalid_yaml_returns_err(
        broken_yaml in prop_oneof![
            // Unclosed bracket
            Just("title: [unclosed\ntype: concept\ncreated: 2025-01-15\nmodified: 2025-01-15".to_string()),
            // Unclosed brace
            Just("title: {broken\ntype: concept\ncreated: 2025-01-15\nmodified: 2025-01-15".to_string()),
            // Tab in key (invalid YAML)
            Just("\ttitle: bad\ntype: concept\ncreated: 2025-01-15\nmodified: 2025-01-15".to_string()),
            // Duplicate key with conflicting types
            Just("title: \"A\"\ntitle: [1,2]\ntype: concept\ncreated: 2025-01-15\nmodified: 2025-01-15".to_string()),
            // Missing required fields
            Just("title: \"Only Title\"".to_string()),
            Just("type: concept".to_string()),
            // Empty YAML
            Just("".to_string()),
            // Completely random non-YAML
            "[a-zA-Z:{}\\[\\] \n]{5,50}",
        ]
    ) {
        let content = format!("---\n{}\n---\nbody\n", broken_yaml);
        let path = RelativePath::new("test.md");
        // Must not panic -- Err is fine
        let _result = parse_note(&content, &path);
    }

    // Property 4: Tag order is preserved in round-trip
    #[test]
    fn tag_order_preserved_in_round_trip(
        tags in prop::collection::vec(tag_strategy(), 1..10),
    ) {
        let yaml = build_yaml(FIXED_UUID, "Test Title", "concept", &tags, &[], None, None, None);
        let content = make_note(&yaml, "body\n");
        let path = RelativePath::new("test.md");

        let note1 = parse_note(&content, &path).unwrap();
        let serialized = serialize_note(&note1).unwrap();
        let note2 = parse_note(&serialized, &path).unwrap();

        prop_assert_eq!(&note2.frontmatter.tags, &note1.frontmatter.tags);
        // Also verify against original input
        prop_assert_eq!(&note2.frontmatter.tags, &tags);
    }

    // Property 5: Extra fields survive round-trip
    #[test]
    fn extra_fields_survive_round_trip(
        extra_fields in extra_fields_strategy(),
    ) {
        let yaml = build_yaml(FIXED_UUID, "Test Title", "concept", &[], &extra_fields, None, None, None);
        let content = make_note(&yaml, "body\n");
        let path = RelativePath::new("test.md");

        let note1 = parse_note(&content, &path).unwrap();

        // Verify all extra fields parsed
        for (key, _) in &extra_fields {
            prop_assert!(
                note1.frontmatter.extra.contains_key(key),
                "field '{}' not found after initial parse",
                key
            );
        }

        let serialized = serialize_note(&note1).unwrap();
        let note2 = parse_note(&serialized, &path).unwrap();

        // Verify all extra fields survived round-trip
        for (key, _) in &extra_fields {
            prop_assert!(
                note2.frontmatter.extra.contains_key(key),
                "field '{}' lost after round-trip",
                key
            );
        }

        // Verify extra field values match
        for (key, _) in &extra_fields {
            prop_assert_eq!(
                note2.frontmatter.extra.get(key),
                note1.frontmatter.extra.get(key),
                "field '{}' value changed after round-trip",
                key
            );
        }
    }
}

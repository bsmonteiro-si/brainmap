use serde::Serialize;

use crate::error::{BrainMapError, Result};
use crate::graph::Subgraph;
use crate::model::{Edge, EdgeKind, NodeData};
use crate::workspace::Workspace;

#[derive(Serialize)]
struct GraphJson {
    nodes: Vec<NodeJsonEntry>,
    edges: Vec<EdgeJsonEntry>,
}

#[derive(Serialize)]
struct NodeJsonEntry {
    path: String,
    title: String,
    note_type: String,
}

#[derive(Serialize)]
struct EdgeJsonEntry {
    source: String,
    target: String,
    rel: String,
    kind: String,
}

fn edge_kind_str(kind: &EdgeKind) -> &'static str {
    match kind {
        EdgeKind::Explicit => "explicit",
        EdgeKind::Implicit => "implicit",
        EdgeKind::Inline => "inline",
    }
}

fn nodes_to_json(nodes: &[NodeData]) -> Vec<NodeJsonEntry> {
    nodes
        .iter()
        .map(|n| NodeJsonEntry {
            path: n.path.as_str().to_string(),
            title: n.title.clone(),
            note_type: n.note_type.clone(),
        })
        .collect()
}

fn edges_to_json(edges: &[Edge]) -> Vec<EdgeJsonEntry> {
    edges
        .iter()
        .map(|e| EdgeJsonEntry {
            source: e.source.as_str().to_string(),
            target: e.target.as_str().to_string(),
            rel: e.rel.clone(),
            kind: edge_kind_str(&e.kind).to_string(),
        })
        .collect()
}

pub fn export_json(workspace: &Workspace, subgraph: Option<&Subgraph>) -> Result<String> {
    match subgraph {
        Some(sg) => {
            let graph = GraphJson {
                nodes: nodes_to_json(&sg.nodes),
                edges: edges_to_json(&sg.edges),
            };
            serde_json::to_string_pretty(&graph)
                .map_err(|e| BrainMapError::ConfigError(e.to_string()))
        }
        None => {
            let nodes: Vec<NodeData> = workspace
                .graph
                .all_nodes()
                .map(|(_, d)| d.clone())
                .collect();
            let edges: Vec<Edge> = workspace
                .graph
                .edges_for_all()
                .into_iter()
                .cloned()
                .collect();
            let graph = GraphJson {
                nodes: nodes_to_json(&nodes),
                edges: edges_to_json(&edges),
            };
            serde_json::to_string_pretty(&graph)
                .map_err(|e| BrainMapError::ConfigError(e.to_string()))
        }
    }
}

fn dot_escape(s: &str) -> String {
    s.replace('\\', "\\\\").replace('"', "\\\"")
}

pub fn export_dot(workspace: &Workspace, subgraph: Option<&Subgraph>) -> String {
    let mut out = String::from("digraph brainmap {\n  rankdir=LR;\n  node [shape=box];\n\n");

    let (nodes, edges): (Vec<&NodeData>, Vec<&Edge>) = match subgraph {
        Some(sg) => (sg.nodes.iter().collect(), sg.edges.iter().collect()),
        None => {
            let nodes: Vec<&NodeData> = workspace.graph.all_nodes().map(|(_, d)| d).collect();
            let edges: Vec<&Edge> = workspace.graph.edges_for_all();
            (nodes, edges)
        }
    };

    for node in &nodes {
        out.push_str(&format!(
            "  \"{}\" [label=\"{}\"];\n",
            dot_escape(node.path.as_str()),
            dot_escape(&node.title)
        ));
    }

    out.push('\n');

    for edge in &edges {
        out.push_str(&format!(
            "  \"{}\" -> \"{}\" [label=\"{}\"];\n",
            dot_escape(edge.source.as_str()),
            dot_escape(edge.target.as_str()),
            dot_escape(&edge.rel)
        ));
    }

    out.push_str("}\n");
    out
}

pub fn export_graphml(workspace: &Workspace, subgraph: Option<&Subgraph>) -> String {
    let mut out = String::new();
    out.push_str("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n");
    out.push_str("<graphml xmlns=\"http://graphml.graphdrawing.org/xmlns\">\n");
    out.push_str("  <key id=\"title\" for=\"node\" attr.name=\"title\" attr.type=\"string\"/>\n");
    out.push_str(
        "  <key id=\"note_type\" for=\"node\" attr.name=\"note_type\" attr.type=\"string\"/>\n",
    );
    out.push_str("  <key id=\"rel\" for=\"edge\" attr.name=\"rel\" attr.type=\"string\"/>\n");
    out.push_str("  <graph id=\"G\" edgedefault=\"directed\">\n");

    let (nodes, edges): (Vec<&NodeData>, Vec<&Edge>) = match subgraph {
        Some(sg) => (sg.nodes.iter().collect(), sg.edges.iter().collect()),
        None => {
            let nodes: Vec<&NodeData> = workspace.graph.all_nodes().map(|(_, d)| d).collect();
            let edges: Vec<&Edge> = workspace.graph.edges_for_all();
            (nodes, edges)
        }
    };

    for node in &nodes {
        let escaped_title = xml_escape(&node.title);
        out.push_str(&format!(
            "    <node id=\"{}\">\n",
            xml_escape(node.path.as_str())
        ));
        out.push_str(&format!(
            "      <data key=\"title\">{}</data>\n",
            escaped_title
        ));
        out.push_str(&format!(
            "      <data key=\"note_type\">{}</data>\n",
            xml_escape(&node.note_type)
        ));
        out.push_str("    </node>\n");
    }

    for (i, edge) in edges.iter().enumerate() {
        out.push_str(&format!(
            "    <edge id=\"e{}\" source=\"{}\" target=\"{}\">\n",
            i,
            xml_escape(edge.source.as_str()),
            xml_escape(edge.target.as_str())
        ));
        out.push_str(&format!(
            "      <data key=\"rel\">{}</data>\n",
            xml_escape(&edge.rel)
        ));
        out.push_str("    </edge>\n");
    }

    out.push_str("  </graph>\n");
    out.push_str("</graphml>\n");
    out
}

fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::TempDir;

    #[test]
    fn test_xml_escape() {
        assert_eq!(xml_escape("a & b"), "a &amp; b");
        assert_eq!(xml_escape("<tag>"), "&lt;tag&gt;");
    }

    #[test]
    fn test_dot_escape() {
        assert_eq!(dot_escape("a\"b"), "a\\\"b");
        assert_eq!(dot_escape("a\\b"), "a\\\\b");
    }

    // --- Phase 2d: export format validation tests ---

    /// Create a temp workspace with a few notes and at least one link.
    fn test_workspace() -> (TempDir, Workspace) {
        let tmp = TempDir::new().unwrap();

        // Create Concepts subdirectory
        fs::create_dir_all(tmp.path().join("Concepts")).unwrap();

        let note_a = r#"---
id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
title: "Note A"
type: concept
tags: [alpha]
created: 2025-01-01
modified: 2025-01-01
links:
  - target: Concepts/NoteB.md
    type: related-to
---
Body of note A.
"#;
        fs::write(tmp.path().join("NoteA.md"), note_a).unwrap();

        let note_b = r#"---
id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"
title: "Note B"
type: concept
created: 2025-01-01
modified: 2025-01-01
---
Body of note B with [inline link](../NoteA.md).
"#;
        fs::write(tmp.path().join("Concepts/NoteB.md"), note_b).unwrap();

        let ws = Workspace::open_or_init(tmp.path()).unwrap();
        (tmp, ws)
    }

    #[test]
    fn test_export_json_structure() {
        let (_tmp, ws) = test_workspace();
        let json_str = export_json(&ws, None).unwrap();
        let val: serde_json::Value = serde_json::from_str(&json_str).unwrap();

        // nodes array
        let nodes = val["nodes"].as_array().expect("nodes should be an array");
        // 2 notes + folder nodes (Concepts/)
        assert!(
            nodes.len() >= 2,
            "should have at least 2 nodes, got {}",
            nodes.len()
        );

        for node in nodes {
            assert!(node.get("path").is_some(), "node missing 'path'");
            assert!(node.get("title").is_some(), "node missing 'title'");
            assert!(node.get("note_type").is_some(), "node missing 'note_type'");
        }

        // edges array — at least the explicit link from A -> B
        let edges = val["edges"].as_array().expect("edges should be an array");
        assert!(!edges.is_empty(), "should have at least one edge");

        for edge in edges {
            assert!(edge.get("source").is_some(), "edge missing 'source'");
            assert!(edge.get("target").is_some(), "edge missing 'target'");
            assert!(edge.get("rel").is_some(), "edge missing 'rel'");
            assert!(edge.get("kind").is_some(), "edge missing 'kind'");
        }
    }

    #[test]
    fn test_export_json_round_trip() {
        let (_tmp, ws) = test_workspace();
        let json_str = export_json(&ws, None).unwrap();
        let val: serde_json::Value = serde_json::from_str(&json_str).unwrap();

        let exported_paths: Vec<&str> = val["nodes"]
            .as_array()
            .unwrap()
            .iter()
            .map(|n| n["path"].as_str().unwrap())
            .collect();

        // Every workspace note path should appear in the export
        for rel_path in ws.notes.keys() {
            assert!(
                exported_paths.contains(&rel_path.as_str()),
                "note {} not found in exported JSON",
                rel_path
            );
        }
    }

    #[test]
    fn test_export_dot_valid_syntax() {
        let (_tmp, ws) = test_workspace();
        let dot = export_dot(&ws, None);

        assert!(
            dot.starts_with("digraph brainmap {"),
            "DOT should start with digraph declaration"
        );
        assert!(dot.ends_with("}\n"), "DOT should end with closing brace");
        assert!(dot.contains("[label="), "DOT should contain node labels");
        assert!(dot.contains("->"), "DOT should contain edge declarations");
    }

    #[test]
    fn test_export_graphml_valid_xml() {
        let (_tmp, ws) = test_workspace();
        let graphml = export_graphml(&ws, None);

        assert!(
            graphml.starts_with("<?xml"),
            "GraphML should start with XML declaration"
        );
        assert!(
            graphml.contains("<graphml xmlns="),
            "GraphML should contain graphml namespace"
        );
        assert!(
            graphml.contains("<node id="),
            "GraphML should contain node elements"
        );
        assert!(
            graphml.contains("<edge"),
            "GraphML should contain edge elements"
        );
        assert!(
            graphml.contains("source=") && graphml.contains("target="),
            "edges should have source and target attributes"
        );
        assert!(
            graphml.contains("</graphml>"),
            "GraphML should close the root element"
        );
    }

    #[test]
    fn test_export_dot_escapes_quotes() {
        let tmp = TempDir::new().unwrap();
        let content = r#"---
id: "cccccccc-cccc-cccc-cccc-cccccccccccc"
title: 'He said "hello"'
type: concept
created: 2025-01-01
modified: 2025-01-01
---
Body.
"#;
        fs::write(tmp.path().join("quoted.md"), content).unwrap();
        let ws = Workspace::open_or_init(tmp.path()).unwrap();

        let dot = export_dot(&ws, None);
        // The quote in the title should be escaped as \"
        assert!(
            dot.contains(r#"He said \"hello\""#),
            "quotes in title should be escaped in DOT output, got:\n{}",
            dot
        );
    }

    #[test]
    fn test_export_graphml_escapes_ampersand() {
        let tmp = TempDir::new().unwrap();
        let content = r#"---
id: "dddddddd-dddd-dddd-dddd-dddddddddddd"
title: "Rock & Roll"
type: concept
created: 2025-01-01
modified: 2025-01-01
---
Body.
"#;
        fs::write(tmp.path().join("ampersand.md"), content).unwrap();
        let ws = Workspace::open_or_init(tmp.path()).unwrap();

        let graphml = export_graphml(&ws, None);
        assert!(
            graphml.contains("Rock &amp; Roll"),
            "ampersand in title should be escaped to &amp; in GraphML, got:\n{}",
            graphml
        );
    }
}

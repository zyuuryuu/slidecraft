//! #979: an existing config keeps every other byte; a config we cannot read is never edited.

use super::*;
use serde_json::json;

fn ours() -> Value {
    json!({"command": "alledito-mcp"})
}

const EXISTING: &str = "{\r\n\t\"zeta\": 1.0,\r\n\t\"big\": 123456789012345678901234567890,\r\n\t\"mcpServers\": {\r\n\t\t\"other\": { \"command\": \"x\", \"args\": [\"}\", \"\\\"mcpServers\\\"\"] }\r\n\t},\r\n\t\"preferences\": {\"mcpServers\": \"not this one\"}\r\n}\r\n";

#[test]
fn adding_keeps_every_other_byte() {
    let out = set_entry(EXISTING, "alledito", &ours()).unwrap();
    let inserted = "\n    \"alledito\": {\n      \"command\": \"alledito-mcp\"\n    },";
    assert_eq!(out.replacen(inserted, "", 1), EXISTING);
    assert_eq!(find_entry(&out, "alledito").unwrap(), Some(ours()));
    assert_eq!(find_entry(&out, "other").unwrap(), find_entry(EXISTING, "other").unwrap());
}

#[test]
fn a_config_without_mcp_servers_keeps_its_own_items() {
    let src = "{\n  \"theme\": \"dark\"\n}\n";
    let out = set_entry(src, "alledito", &ours()).unwrap();
    assert!(out.ends_with(",\n  \"theme\": \"dark\"\n}\n"), "{out}");
    assert_eq!(serde_json::from_str::<Value>(&out).unwrap(), json!({"theme": "dark", "mcpServers": {"alledito": ours()}}));
}

#[test]
fn empty_file_empty_root_and_empty_servers() {
    for src in ["", " \n", "{}", "{ }\n", "{\"mcpServers\": {}}", "{\n  \"mcpServers\": {\n  }\n}\n"] {
        let out = set_entry(src, "alledito", &ours()).unwrap();
        assert_eq!(serde_json::from_str::<Value>(&out).unwrap(), json!({"mcpServers": {"alledito": ours()}}), "{src:?}");
    }
}

#[test]
fn an_older_entry_of_ours_is_replaced_in_place() {
    let src = r#"{"mcpServers":{"a":{"command":"a"},"alledito":{"command":"/old/node","args":["/old/cli.cjs"]},"b":{"command":"b"}},"x":[1,2]}"#;
    let out = set_entry(src, "alledito", &ours()).unwrap();
    assert!(out.starts_with(r#"{"mcpServers":{"a":{"command":"a"},"alledito":{"#) && out.ends_with(r#","b":{"command":"b"}},"x":[1,2]}"#), "{out}");
    assert_eq!(set_entry(&out, "alledito", &ours()).unwrap(), out); // again = no change
}

#[test]
fn an_escaped_key_is_still_recognised() {
    let src = r#"{"mcp\u0053ervers":{"other":{"command":"x"}}}"#;
    let out = set_entry(src, "alledito", &ours()).unwrap();
    assert_eq!(serde_json::from_str::<Value>(&out).unwrap(), json!({"mcpServers": {"other": {"command": "x"}, "alledito": ours()}}));
}

#[test]
fn what_cannot_be_read_is_refused() {
    for src in ["{ broken", "// comment\n{}", "{\"a\":1,}", "[]", "null", "{\"mcpServers\": []}", "{\"mcpServers\": null}", "\u{feff}{}"] {
        assert!(set_entry(src, "alledito", &ours()).is_err(), "{src:?}");
        assert!(find_entry(src, "alledito").is_err(), "{src:?}");
    }
}

#[test]
fn renaming_keeps_every_other_byte_and_refuses_what_it_cannot_do() {
    let src = EXISTING.replace("\"other\":", "\"old\": {\"command\": \"o\", \"args\": [\"{\\\"old\\\": 1}\"]},\r\n\t\t\"other\":");
    let out = rename_entry(&src, "old", "alledito", &ours()).unwrap();
    let renamed = "\"alledito\": {\n      \"command\": \"alledito-mcp\"\n    },\r\n\t\t";
    assert_eq!(out.replacen(renamed, "", 1), EXISTING);
    assert!(rename_entry(EXISTING, "old", "alledito", &ours()).is_err()); // not there
    assert!(rename_entry(&out, "other", "alledito", &ours()).is_err()); // the new name is taken
    assert!(rename_entry("{ broken", "old", "alledito", &ours()).is_err());
}

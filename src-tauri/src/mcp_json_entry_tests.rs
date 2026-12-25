//! #979: an existing config keeps every other byte; a config we cannot read is never edited.

use super::*;
use serde_json::json;

fn ours() -> Value {
    json!({"command": "slidecraft-mcp"})
}

const EXISTING: &str = "{\r\n\t\"zeta\": 1.0,\r\n\t\"big\": 123456789012345678901234567890,\r\n\t\"mcpServers\": {\r\n\t\t\"other\": { \"command\": \"x\", \"args\": [\"}\", \"\\\"mcpServers\\\"\"] }\r\n\t},\r\n\t\"preferences\": {\"mcpServers\": \"not this one\"}\r\n}\r\n";

#[test]
fn adding_keeps_every_other_byte() {
    let out = set_entry(EXISTING, "slidecraft", &ours()).unwrap();
    let inserted = "\n    \"slidecraft\": {\n      \"command\": \"slidecraft-mcp\"\n    },";
    assert_eq!(out.replacen(inserted, "", 1), EXISTING);
    assert_eq!(find_entry(&out, "slidecraft").unwrap(), Some(ours()));
    assert_eq!(find_entry(&out, "other").unwrap(), find_entry(EXISTING, "other").unwrap());
}

#[test]
fn a_config_without_mcp_servers_keeps_its_own_items() {
    let src = "{\n  \"theme\": \"dark\"\n}\n";
    let out = set_entry(src, "slidecraft", &ours()).unwrap();
    assert!(out.ends_with(",\n  \"theme\": \"dark\"\n}\n"), "{out}");
    assert_eq!(serde_json::from_str::<Value>(&out).unwrap(), json!({"theme": "dark", "mcpServers": {"slidecraft": ours()}}));
}

#[test]
fn empty_file_empty_root_and_empty_servers() {
    for src in ["", " \n", "{}", "{ }\n", "{\"mcpServers\": {}}", "{\n  \"mcpServers\": {\n  }\n}\n"] {
        let out = set_entry(src, "slidecraft", &ours()).unwrap();
        assert_eq!(serde_json::from_str::<Value>(&out).unwrap(), json!({"mcpServers": {"slidecraft": ours()}}), "{src:?}");
    }
}

#[test]
fn an_older_entry_of_ours_is_replaced_in_place() {
    let src = r#"{"mcpServers":{"a":{"command":"a"},"slidecraft":{"command":"/old/node","args":["/old/cli.cjs"]},"b":{"command":"b"}},"x":[1,2]}"#;
    let out = set_entry(src, "slidecraft", &ours()).unwrap();
    assert!(out.starts_with(r#"{"mcpServers":{"a":{"command":"a"},"slidecraft":{"#) && out.ends_with(r#","b":{"command":"b"}},"x":[1,2]}"#), "{out}");
    assert_eq!(set_entry(&out, "slidecraft", &ours()).unwrap(), out); // again = no change
}

#[test]
fn an_escaped_key_is_still_recognised() {
    let src = r#"{"mcp\u0053ervers":{"other":{"command":"x"}}}"#;
    let out = set_entry(src, "slidecraft", &ours()).unwrap();
    assert_eq!(serde_json::from_str::<Value>(&out).unwrap(), json!({"mcpServers": {"other": {"command": "x"}, "slidecraft": ours()}}));
}

#[test]
fn what_cannot_be_read_is_refused() {
    for src in ["{ broken", "// comment\n{}", "{\"a\":1,}", "[]", "null", "{\"mcpServers\": []}", "{\"mcpServers\": null}", "\u{feff}{}"] {
        assert!(set_entry(src, "slidecraft", &ours()).is_err(), "{src:?}");
        assert!(find_entry(src, "slidecraft").is_err(), "{src:?}");
    }
}

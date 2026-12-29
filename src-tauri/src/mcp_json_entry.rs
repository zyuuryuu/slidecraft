//! mcp_json_entry.rs — #979: add (or replace) ONE server under `mcpServers` in an AI app's JSON config, as a TEXT
//! edit: every other byte of the user's file (key order, indentation, line endings, number spelling) stays as it
//! was. Pure — no file IO (ai_app_register.rs reads, backs up and writes).
//!
//! Refuses (Err, nothing to write) anything it cannot read as plain JSON with an object root — comments, a broken
//! file, `mcpServers` that is not an object. After editing it parses the result and checks that removing our entry
//! from both sides gives the same document, so a bug here ends as a refusal, never as a damaged config.

use serde_json::{Map, Value};

const SERVERS: &str = "mcpServers";

/// The entry named `name` in `text`, if any. Err = not a config we can read.
pub fn find_entry(text: &str, name: &str) -> Result<Option<Value>, String> {
    if text.trim().is_empty() {
        return Ok(None);
    }
    Ok(servers_of(&parse_root(text)?)?.and_then(|s| s.get(name)).cloned())
}

/// `text` with `mcpServers.<name>` set to `entry`. An empty file becomes a new document.
pub fn set_entry(text: &str, name: &str, entry: &Value) -> Result<String, String> {
    if text.trim().is_empty() {
        return Ok(format!("{{\n  \"{SERVERS}\": {{\n    {}\n  }}\n}}\n", member(name, entry, 4)));
    }
    let before = parse_root(text)?;
    servers_of(&before)?;
    let root = skip_ws(text, 0);
    let out = match find_member(text, root, SERVERS)? {
        Some((servers, _)) => match find_member(text, servers, name)? {
            Some((from, to)) => format!("{}{}{}", &text[..from], pretty(entry, 4), &text[to..]),
            None => insert_first(text, servers, &member(name, entry, 4), 4),
        },
        None => insert_first(text, root, &format!("\"{SERVERS}\": {{\n    {}\n  }}", member(name, entry, 4)), 2),
    };
    let after = parse_root(&out)?;
    if servers_of(&after)?.and_then(|s| s.get(name)) != Some(entry) || without(&before, name) != without(&after, name) {
        return Err("編集後の内容が元の設定と一致しません".into());
    }
    Ok(out)
}

/// `text` with the entry `old` replaced, in its place, by `name`: `entry` (the app was renamed). `old` must be there and
/// `name` must not.
pub fn rename_entry(text: &str, old: &str, name: &str, entry: &Value) -> Result<String, String> {
    let before = parse_root(text)?;
    if servers_of(&before)?.is_some_and(|s| s.contains_key(name)) {
        return Err(format!("{name} の項目がすでにあります"));
    }
    let missing = || format!("{old} の項目がありません");
    let (servers, _) = find_member(text, skip_ws(text, 0), SERVERS)?.ok_or_else(missing)?;
    let (from, to) = find_member(text, servers, old)?.ok_or_else(missing)?;
    let key = member_key(text, servers, from)?;
    let out = format!("{}{}{}", &text[..key], member(name, entry, 4), &text[to..]);
    let after = parse_root(&out)?;
    if servers_of(&after)?.and_then(|s| s.get(name)) != Some(entry) || without(&before, old) != without(&after, name) {
        return Err("編集後の内容が元の設定と一致しません".into());
    }
    Ok(out)
}

fn parse_root(text: &str) -> Result<Map<String, Value>, String> {
    match serde_json::from_str::<Value>(text) {
        Ok(Value::Object(m)) => Ok(m),
        Ok(_) => Err("JSON のオブジェクトではありません".into()),
        Err(e) => Err(e.to_string()),
    }
}

fn servers_of(root: &Map<String, Value>) -> Result<Option<&Map<String, Value>>, String> {
    match root.get(SERVERS) {
        None => Ok(None),
        Some(Value::Object(m)) => Ok(Some(m)),
        Some(_) => Err(format!("{SERVERS} がオブジェクトではありません")),
    }
}

/// The document without our entry (an absent and an empty `mcpServers` count as the same).
fn without(root: &Map<String, Value>, name: &str) -> Map<String, Value> {
    let mut m = root.clone();
    if let Some(Value::Object(s)) = m.get_mut(SERVERS) {
        s.remove(name);
        if s.is_empty() {
            m.remove(SERVERS);
        }
    }
    m
}

fn pretty(v: &Value, indent: usize) -> String {
    let s = serde_json::to_string_pretty(v).unwrap_or_else(|_| v.to_string());
    s.replace('\n', &format!("\n{}", " ".repeat(indent)))
}

fn member(name: &str, entry: &Value, indent: usize) -> String {
    format!("{}: {}", Value::from(name), pretty(entry, indent))
}

/// Insert `item` as the first member of the object that opens at `obj`.
fn insert_first(text: &str, obj: usize, item: &str, indent: usize) -> String {
    let (head, rest) = text.split_at(obj + 1);
    if text.as_bytes()[skip_ws(text, obj + 1)] == b'}' {
        let close = " ".repeat(indent - 2);
        return format!("{head}\n{}{item}\n{close}{}", " ".repeat(indent), rest.trim_start());
    }
    format!("{head}\n{}{item},{rest}", " ".repeat(indent))
}

// ── A minimal scanner over text that already parsed as JSON ────────────────────────────────

fn skip_ws(t: &str, mut i: usize) -> usize {
    let b = t.as_bytes();
    while i < b.len() && matches!(b[i], b' ' | b'\t' | b'\r' | b'\n') {
        i += 1;
    }
    i
}

/// `i` at the opening quote → just past the closing one.
fn skip_string(t: &str, mut i: usize) -> usize {
    let b = t.as_bytes();
    i += 1;
    while i < b.len() && b[i] != b'"' {
        i += if b[i] == b'\\' { 2 } else { 1 };
    }
    i + 1
}

fn skip_value(t: &str, mut i: usize) -> usize {
    let b = t.as_bytes();
    match b.get(i) {
        Some(b'"') => skip_string(t, i),
        Some(b'{' | b'[') => {
            let mut depth = 0usize;
            while i < b.len() {
                match b[i] {
                    b'"' => {
                        i = skip_string(t, i);
                        continue;
                    }
                    b'{' | b'[' => depth += 1,
                    b'}' | b']' => {
                        depth -= 1;
                        if depth == 0 {
                            return i + 1;
                        }
                    }
                    _ => {}
                }
                i += 1;
            }
            i
        }
        _ => {
            while i < b.len() && !matches!(b[i], b',' | b'}' | b']' | b' ' | b'\t' | b'\r' | b'\n') {
                i += 1;
            }
            i
        }
    }
}

/// The value span of `key` in the object that opens at `obj` (the last one if duplicated, as serde_json reads it).
fn find_member(t: &str, obj: usize, key: &str) -> Result<Option<(usize, usize)>, String> {
    let b = t.as_bytes();
    let mut found = None;
    let mut i = skip_ws(t, obj + 1);
    while i < b.len() && b[i] == b'"' {
        let key_end = skip_string(t, i);
        let k: String = serde_json::from_str(&t[i..key_end]).map_err(|e| e.to_string())?;
        let from = skip_ws(t, skip_ws(t, key_end) + 1); // past ':'
        let to = skip_value(t, from);
        if k == key {
            found = Some((from, to));
        }
        i = skip_ws(t, to);
        if b.get(i) == Some(&b',') {
            i = skip_ws(t, i + 1);
        }
    }
    Ok(found)
}

/// Where the key of the member whose value starts at `value` begins, in the object that opens at `obj`.
fn member_key(t: &str, obj: usize, value: usize) -> Result<usize, String> {
    let b = t.as_bytes();
    let mut i = skip_ws(t, obj + 1);
    while i < b.len() && b[i] == b'"' {
        let from = skip_ws(t, skip_ws(t, skip_string(t, i)) + 1); // past ':'
        if from == value {
            return Ok(i);
        }
        i = skip_ws(t, skip_value(t, from));
        if b.get(i) == Some(&b',') {
            i = skip_ws(t, i + 1);
        }
    }
    Err("設定の項目の位置を特定できません".into())
}

#[cfg(test)]
#[path = "mcp_json_entry_tests.rs"]
mod tests;

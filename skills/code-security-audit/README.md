# Code Security Audit Skill

A self-contained, offline, **zero-dependency** FinChip Studio Skill: a
rule-based SAST-lite scanner. It flags dangerous code patterns, insecure
configuration, weak crypto, insecure randomness, and a missing LICENSE across a
set of inline source files, and returns a `block` / `review` / `pass` verdict.

> **Heuristic static checks, not a full SAST; human review required.** Matching
> is regex-based and line-oriented, so it may over-flag. Findings are advisory.

The files are always supplied **inline** (`files` = an array of
`{path, content}`), so the Skill runs completely offline: no network, no API
keys, no filesystem writes.

## Install

No installation and no `pip` are needed — the Skill uses only the Python
standard library (`json`, `argparse`, `re`, `sys`).

Just confirm you have Python 3.9 or newer:

```bash
python3 --version   # expect Python 3.9+
```

Then clone the repo and run `code_audit.py`. On EC2 (Amazon Linux) the system
`python3` is sufficient; there is nothing else to provision.

## Invocation

Pass a JSON file path, or pipe the JSON object on stdin:

```bash
python3 code_audit.py examples/audit.json
```

```bash
echo '{"mode":"audit","files":[{"path":"a.py","content":"eval(x)"}]}' | python3 code_audit.py
```

### Input shape

```jsonc
{
  "mode": "audit",
  "files": [
    {"path": "app/server.py", "content": "..."},
    {"path": "config/settings.yaml", "content": "..."}
  ]
}
```

Include the repository's `LICENSE` file (if it has one) so the repo-level
missing-license check is accurate.

## Rules

| rule_id                     | category            | severity |
|-----------------------------|---------------------|----------|
| dangerous_eval              | code_execution      | high     |
| shell_injection             | command_injection   | high     |
| unsafe_deserialization      | deserialization     | high     |
| sql_injection               | injection           | high     |
| tls_verification_disabled   | transport           | high     |
| weak_hash                   | crypto              | medium   |
| debug_enabled               | config              | medium   |
| cors_wildcard               | config              | medium   |
| bind_all_interfaces         | config              | low      |
| insecure_random_for_token   | crypto              | low      |
| missing_license             | compliance          | low      |

`missing_license` is a repo-level finding (`path="<repo>"`, `line=0`) emitted
when none of the input paths is a `LICENSE` / `LICENSE.*` file.

## Success output example

Running `python3 code_audit.py examples/audit.json` prints a single JSON object
on stdout and exits `0`:

```json
{
  "ok": true,
  "skill": "code-security-audit",
  "version": "0.1.0",
  "mode": "audit",
  "data": {
    "findings": [
      {
        "path": "app/server.py",
        "line": 18,
        "rule_id": "dangerous_eval",
        "category": "code_execution",
        "severity": "high",
        "excerpt": "result = eval(payload)",
        "recommendation": "Avoid eval/exec on dynamic input; use explicit parsing (e.g. ast.literal_eval) or a dispatch table instead."
      }
    ],
    "summary": {
      "files_scanned": 2,
      "total": 14,
      "by_severity": {"high": 7, "medium": 4, "low": 3},
      "by_category": {"code_execution": 1, "command_injection": 2}
    },
    "verdict": "block"
  }
}
```

(Findings are sorted by severity high>medium>low, then path, then line. The
snippet above is abbreviated.)

## Error handling

The whole program is wrapped so a Python traceback is never printed. On any
failure the Skill prints a structured envelope and exits `1`:

```json
{
  "ok": false,
  "skill": "code-security-audit",
  "version": "0.1.0",
  "error": {"code": "UNKNOWN_MODE", "message": "Unknown mode 'x'. Expected one of: audit."}
}
```

Error codes:

- `BAD_INPUT` — input is not valid JSON, is missing required fields, or has a
  malformed `files` array.
- `UNKNOWN_MODE` — `mode` is not `audit`.
- `INTERNAL` — any unexpected failure (still returned as a clean envelope).

Success is `ok:true` + exit `0`; every error is `ok:false` + exit `1`.

## GitHub repo naming suggestion

`finchip-code-security-audit-skill`

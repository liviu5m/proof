# Datasets

A dataset is a CSV file plus a row in `datasets`. The file lives in Supabase Storage under `<user_id>/<uuid8>_<filename>.csv`.

## Columns

`input` is the only required column. Header names are matched case-insensitively and trimmed.

| Column | Required | Meaning |
| --- | --- | --- |
| `input` | yes | The prompt sent to the model |
| `expected` | no | Reference answer; compared for semantic similarity |
| `regex` | no | Pattern the response must match; must compile |
| `min_words` | no | Lower bound on answer length |
| `max_words` | no | Upper bound on answer length |
| `required_keywords` | no | Comma-separated terms that must appear |
| `forbidden_keywords` | no | Comma-separated terms that must not appear |
| `requires_json` | no | Response must parse as JSON |

Unknown columns are rejected, not ignored — a typo in a header is a validation error rather than a silently unscored column.

## Example

```csv
input,expected,min_words,max_words,required_keywords,requires_json
What is 2+2?,4,1,5,four,false
Return {"ok": true} as JSON,,"","",,true
```

## Validation

Validation runs on upload and again in the worker before a run starts, so a file edited directly in storage cannot bypass it.

- Empty file, missing `input`, or an unknown column → `400` with the header errors.
- A bad row (uncompilable regex, `min_words > max_words`, non-integer count) → `400` with row errors that carry the line number.
- Formula-injection guard: cells starting with `=`, `+`, `-`, `@` are escaped on export.
- Uploads are scanned through ClamAV when the socket is available.

## Limits and lifecycle

- Deletes are soft: `datasets.deleted_at` is set, the row stays for referential integrity, and runs pointing at it fail with a clear error.
- Re-uploading identical content is detected by `hash`; the row keeps its `hash` for dedupe reporting.
- Per-dataset scorer weights (`PATCH /api/dataset/{id}/scorer-weights`) are the default for runs on that dataset; a run can override them.

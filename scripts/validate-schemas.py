#!/usr/bin/env python3
"""Validate every checked-in v1 schema against its golden fixture."""
import json
from pathlib import Path

from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[1]
PAIRS = (
    ("schemas/world-package-v1.schema.json", "fixtures/world-package-v1.json"),
    ("schemas/world-event-log-v1.schema.json", "fixtures/world-events-v1.json"),
    ("schemas/world-replay-result-v1.schema.json", "fixtures/world-replay-result-v1.json"),
    ("schemas/sensorgraft-strata-source-evidence-v1.schema.json", "fixtures/sensorgraft-strata-source-evidence-v1.json"),
    ("schemas/graph-event-envelope-v1.schema.json", "fixtures/graph-event-envelope-v1.json"),
    ("schemas/graph-snapshot-vector-v1.schema.json", "fixtures/graph-snapshot-vector-v1.json"),
    ("schemas/graph-capability-v1.schema.json", "fixtures/graph-capability-v1.json"),
)

for schema_path, fixture_path in PAIRS:
    schema = json.loads((ROOT / schema_path).read_text(encoding="utf-8"))
    fixture = json.loads((ROOT / fixture_path).read_text(encoding="utf-8"))
    Draft202012Validator.check_schema(schema)
    Draft202012Validator(schema).validate(fixture)
    print(f"PASS {schema_path} <- {fixture_path}")

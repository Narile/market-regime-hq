"""Check a full settlement CSV independently, including its handoff and Core links."""
import argparse
import csv
import hashlib
import io
import json
from pathlib import Path


def verify(stream, head=None):
    rows = csv.reader(stream, strict=True)
    fields = next(rows)
    extension = ["raw_features", "data_vintage", "app_version", "frozen_forecasts", "matured_outcomes"]
    extra = fields[-5:] == extension
    # Month-end status is a dated read model outside the hash. Both the old
    # unannotated exports and new downloads use the same sealed prefix.
    status_column = extra and fields[-6] == "month_end_verification"
    digest = fields.index("row_sha256")
    parent = "0" * 64
    count = 0
    parallel = False
    for values in rows:
        if len(values) != len(fields):
            raise ValueError(f"Wrong column count at {count}")
        row = dict(zip(fields, values))
        if extra:
            # These columns join the separately immutable research log. Their
            # shape is checked here. The settlement seal only covers the original prefix.
            for name in extension:
                if name != "app_version" and not isinstance(json.loads(row[name]), (type(None), dict)):
                    raise ValueError("Malformed research field " + name)
            values = values[:-len(extension)]
            if status_column and values.pop() not in ("", "Final verification pending",
                                                       "Final verification complete", "Withheld"):
                raise ValueError(f"Invalid month-end status at {count}")
        if (row["chainVersion"] not in ("HQ/ledger/2", "HQ/ledger/3") or row["row_id"] != str(count)
                or row["previous_sha256"] != parent):
            raise ValueError(f"Broken link at {count}")
        if count == 0 and (row["entryType"], row["reading_date_et"], row["source"],
                           row["share_in_force_pct"], row["effectiveFrom"]) != (
                "GENESIS_HANDOFF", "2026-11-30", "manual_genesis_handoff", "0", "2026-12-01"):
            raise ValueError("Invalid root")
        if count and row["entryType"] == "GENESIS_HANDOFF":
            if parallel or count%2 != 1 or (row["mode"],row["decision_date"],row["effective_date"],row["confirmed_share"],row["provenance"],row["version"]) != ("extra_patient_me","2026-11-30","2026-12-01","50","manual_handoff","v4.6.5"):
                raise ValueError("Bad parallel handoff")
            parallel = True
        elif count and (not row["coreRowId"] or len(row["coreSha256"]) != 64):
            raise ValueError(f"Missing Core reference at {count}")
        if row["chainVersion"] == "HQ/ledger/2":
            end = fields.index("write_timestamp_et")+1
            if parallel or any(values[end:]):
                raise ValueError("Unexpected legacy extension")
            values = values[:end]
        values.pop(digest)
        canonical = io.StringIO(newline="")
        csv.writer(canonical).writerow(values)
        parent = hashlib.sha256(canonical.getvalue()[:-2].encode("utf-8")).hexdigest()
        if parent != row["row_sha256"]:
            raise ValueError(f"Digest mismatch at {count}")
        count += 1
    if not count or ("confirmed_share" in fields and not parallel) or (count-int(parallel)) % 2 == 0 or (head and head != parent):
        raise ValueError("Missing root, incomplete pair or unexpected head")
    return count, parent


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("ledger", type=Path)
    parser.add_argument("--head", help="Expected SHA-256 from a trusted dated export")
    args = parser.parse_args()
    with args.ledger.open(encoding="utf-8", newline="") as f:
        total, digest = verify(f, args.head)
    print(f"{total}/{total} entries verified · {digest}")

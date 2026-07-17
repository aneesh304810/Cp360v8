"""Legacy E2E Lineage router — backward lineage (SRC->STG1->STG2->DWH) plus
per-stage proof/variance, grouped by table then field. Powers the
'Legacy E2E Lineage' tab in Interface 360."""
from __future__ import annotations
import json, logging
from fastapi import APIRouter
from .db import query

log = logging.getLogger("cp.api.legacy_lineage")
router = APIRouter(prefix="/legacy-lineage", tags=["legacy-lineage"])


def _safe(sql, params=None):
    try:
        return query(sql, params or {})
    except Exception as e:  # noqa: BLE001
        log.warning("legacy_lineage query failed: %s", e)
        return []


def _variance(proof_rows):
    """Given a field's proof rows (one per stage), decide a variance verdict by
    comparing values across stages. Returns (status, detail)."""
    by_stage = {p["stage"]: (p.get("field_value") or "") for p in proof_rows}
    order = [s for s in ("SRC", "STG1", "STG2", "DWH") if s in by_stage]
    vals = [by_stage[s] for s in order if by_stage[s] != ""]
    if not vals:
        return ("no_data", "no sample values")
    uniq = set(v.strip() for v in vals)
    if len(uniq) == 1:
        return ("clean", "value consistent across stages")
    # case-only difference?
    if len(set(v.strip().lower() for v in vals)) == 1:
        return ("changed", "case differs across stages")
    return ("changed", "value differs across stages")


@router.get("/tables")
def tables():
    """Distinct DWH target tables with summary counts."""
    rows = _safe("""
        SELECT dwh_target_table AS table_name,
               COUNT(*) AS field_count,
               SUM(CASE WHEN LOWER(lineage_status) = 'mapped' THEN 1 ELSE 0 END) AS mapped,
               SUM(CASE WHEN LOWER(lineage_status) LIKE 'not applicable%' THEN 1 ELSE 0 END) AS not_applicable,
               SUM(CASE WHEN is_ud = 'Y' THEN 1 ELSE 0 END) AS ud_count
        FROM legacy_lineage
        WHERE dwh_target_table IS NOT NULL
        GROUP BY dwh_target_table
        ORDER BY dwh_target_table""")
    return {"tables": rows}


@router.get("/fields")
def fields(table: str):
    """All fields for a table, each with its lineage chain + a variance verdict.
    UD attributes are included (is_ud='Y') alongside the original CLOB field."""
    lin = _safe("""
        SELECT lineage_id, dwh_target_table, dwh_target_column, dwh_type, dwh_length, dwh_precision,
               stg2_source_table, stg2_source_column, stg2_to_dwh_transform, stg2_type, stg2_length, stg2_precision,
               stg1_source_table, stg1_source_column, stg1_type, stg1_length, stg1_precision,
               src_source_table, src_source_column, src_to_stg1_transform, stg1_to_stg2_transform,
               lineage_status, lineage_status_detail, is_ud, ud_key
        FROM legacy_lineage
        WHERE dwh_target_table = :t
        ORDER BY is_ud, dwh_target_column""", {"t": table})

    # pull all proof rows for this table once, group by field
    proof = _safe("""
        SELECT field_name, stage, field_value, is_ud, ud_key
        FROM legacy_proof
        WHERE proof_table = :t
        ORDER BY field_name, stage""", {"t": table})
    by_field = {}
    for p in proof:
        by_field.setdefault(p["field_name"], []).append(p)

    out = []
    for f in lin:
        col = f["dwh_target_column"]
        pr = by_field.get(col, [])
        status, detail = _variance(pr)
        f["variance_status"] = status
        f["variance_detail"] = detail
        f["proof"] = pr
        out.append(f)
    return {"table": table, "fields": out}


@router.get("/proof")
def proof(table: str, field: str):
    """Per-stage proof/variance for one field (used when a field is expanded)."""
    rows = _safe("""
        SELECT stage, field_value, is_ud, ud_key
        FROM legacy_proof
        WHERE proof_table = :t AND field_name = :f
        ORDER BY CASE stage WHEN 'SRC' THEN 0 WHEN 'STG1' THEN 1
                            WHEN 'STG2' THEN 2 WHEN 'DWH' THEN 3 ELSE 4 END""",
        {"t": table, "f": field})
    status, detail = _variance(rows)
    return {"table": table, "field": field, "stages": rows,
            "variance_status": status, "variance_detail": detail}


# ---------------------------------------------------------------------------
# Business definitions (legacy_dictionary) — resolved by normalized field code.
# The SRC column in the lineage (e.g. BI_2_L1) is normalized the same way the
# dictionary stores its code, so the two meet. Added for the standalone Lineage
# page's field-click popup and Datapoint 360 (Non-SEI).
# ---------------------------------------------------------------------------
import re as _re


def _norm_code(code: str) -> str:
    """BI/54 -> BI_54 ; ST.SEC.01 -> ST_SEC_01 (mirror of the connector)."""
    if not code:
        return ""
    c = _re.sub(r"[\s/.\-]+", "_", str(code).strip())
    c = _re.sub(r"_{2,}", "_", c).strip("_")
    return c.upper()


@router.get("/business-def")
def business_def(code: str, system: str | None = None):
    """Business definition for a (normalized) field code, optionally scoped to a
    source system (ADDVANTAGE / CRD / STAR). `code` may be passed in either the
    authored form (BI/54) or the normalized form (BI_54)."""
    norm = _norm_code(code)
    params = {"c": norm}
    sql = """
        SELECT source_system, field_code, field_code_norm, asset_name, business_term,
               business_function, short_desc, long_desc, privacy_class, regulatory_class,
               operational_class, status, is_pii
        FROM legacy_dictionary
        WHERE field_code_norm = :c"""
    if system:
        sql += " AND source_system = :s"
        params["s"] = system.upper()
    rows = _safe(sql + " ORDER BY source_system", params)
    return {"code": code, "code_norm": norm, "system": system,
            "definition": rows[0] if rows else None,
            "others": rows[1:] if len(rows) > 1 else []}


@router.get("/systems")
def systems():
    """Legacy source systems present in the dictionary, with counts — drives the
    AddVantage / CRD / STAR badge row on the Lineage page."""
    return {"systems": _safe("""
        SELECT source_system,
               COUNT(*) AS asset_count,
               SUM(CASE WHEN is_pii = 'Y' THEN 1 ELSE 0 END) AS pii_count,
               SUM(CASE WHEN LOWER(status) = 'deprecated' THEN 1 ELSE 0 END) AS deprecated_count
        FROM legacy_dictionary
        GROUP BY source_system ORDER BY source_system""")}


@router.get("/dictionary")
def dictionary(system: str, q: str | None = None):
    """Browse/search one system's definitions (Datapoint 360 Non-SEI list).
    Each row carries lineage_count / lineage_target so the UI can offer a
    'View in Lineage' jump only for fields that map into legacy_lineage."""
    params = {"s": system.upper()}
    where = "d.source_system = :s"
    if q:
        where += (" AND (UPPER(d.business_term) LIKE :q OR UPPER(d.field_code) LIKE :q"
                  " OR UPPER(d.field_code_norm) LIKE :q OR UPPER(d.business_function) LIKE :q)")
        params["q"] = f"%{q.upper()}%"
    return {"system": system, "definitions": _safe(f"""
        SELECT d.field_code, d.field_code_norm, d.business_term, d.business_function,
               d.short_desc, d.privacy_class, d.regulatory_class, d.operational_class,
               d.status, d.is_pii,
               (SELECT COUNT(*) FROM legacy_lineage l
                 WHERE UPPER(TRIM('_' FROM REGEXP_REPLACE(l.src_source_column,
                       '[[:space:]/.-]+', '_'))) = d.field_code_norm) AS lineage_count,
               (SELECT MIN(l.dwh_target_table || '.' || l.dwh_target_column)
                  FROM legacy_lineage l
                 WHERE UPPER(TRIM('_' FROM REGEXP_REPLACE(l.src_source_column,
                       '[[:space:]/.-]+', '_'))) = d.field_code_norm) AS lineage_target
        FROM legacy_dictionary d
        WHERE {where}
        ORDER BY d.business_term""", params)}

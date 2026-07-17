"""
Legacy business dictionary connector.

Reads one or more legacy business-definition workbooks (AddVantage, CRD, STAR)
and loads them into legacy_dictionary. Each row is a business definition keyed
by its field code; the code is stored both as authored (BI/54) and normalized
(BI_54), the normalized form being the join key back to
legacy_lineage.src_source_column.

Configure one workbook per source system via env (any subset may be set):

  CP_LEGACY_DICT_ADDVANTAGE   path to the AddVantage dictionary .xlsx
  CP_LEGACY_DICT_CRD          path to the CRD dictionary .xlsx
  CP_LEGACY_DICT_STAR         path to the STAR dictionary .xlsx

  (optional) CP_LEGACY_DICT_SHEET  sheet name if not the first sheet

Or point at a single combined workbook whose rows carry a Source System column:

  CP_LEGACY_DICT_XLSX         path to a combined dictionary .xlsx

Column headers are resolved tolerantly (case/space/punctuation-insensitive), so
the workbook can use the AddVantage column names you already have:
  Asset Name | Business Term | Business Function | Short Description |
  Long Description | AddVantage Field Code | Data Privacy Classification |
  Regulatory Classification | Operational Classification | Status
CRD/STAR sheets in the same shape work unchanged; their field-code column may be
named "Field Code", "CRD Field Code", "STAR Field Code", etc.
"""
from __future__ import annotations

import os
import re
import logging
from openpyxl import load_workbook

log = logging.getLogger("cp.legacy_dictionary")

# per-system env var -> canonical source_system value
SYSTEM_ENV = {
    "ADDVANTAGE": "CP_LEGACY_DICT_ADDVANTAGE",
    "CRD": "CP_LEGACY_DICT_CRD",
    "STAR": "CP_LEGACY_DICT_STAR",
}

# tolerant header matching: canonical field -> list of accepted header spellings
HEADER_ALIASES = {
    "asset_name":        ["asset name", "assetname"],
    "business_term":     ["business term", "term"],
    "business_function": ["business function", "function"],
    "short_desc":        ["short description", "short desc", "short"],
    "long_desc":         ["long description", "long desc", "description", "long"],
    "field_code":        ["field code", "addvantage field code", "crd field code",
                          "star field code", "legacy field code", "code"],
    "privacy_class":     ["data privacy classification", "privacy classification",
                          "data privacy", "privacy"],
    "regulatory_class":  ["regulatory classification", "regulatory", "reg classification"],
    "operational_class": ["operational classification", "operational", "ops classification"],
    "status":            ["status"],
    "source_system":     ["source system", "system", "legacy system"],
}


def _s(v):
    if v is None:
        return None
    s = str(v).strip()
    return s or None


def _norm_header(h):
    return re.sub(r"[\s_\-./]+", " ", str(h or "").strip().lower()).strip()


def normalize_code(code):
    """BI/54 -> BI_54 ; ST.SEC.01 -> ST_SEC_01 ; CR-1042 -> CR_1042.
    Also used at query time on legacy_lineage.src_source_column so the two sides
    meet. Collapses any run of / . - space _ into a single underscore."""
    if not code:
        return None
    c = re.sub(r"[\s/.\-]+", "_", str(code).strip())
    c = re.sub(r"_{2,}", "_", c).strip("_")
    return c.upper()


def _is_pii(privacy):
    return "Y" if (privacy or "").strip().lower() in ("pii", "restricted", "sensitive") else "N"


class LegacyDictionaryConnector:
    name = "legacy_dictionary"

    def __init__(self, sources, sheet=None):
        # sources: list of (source_system, xlsx_path)
        self.sources = sources
        self.sheet = sheet

    @classmethod
    def from_env(cls):
        sheet = os.environ.get("CP_LEGACY_DICT_SHEET")
        sources = []
        for system, env in SYSTEM_ENV.items():
            path = os.environ.get(env)
            if path:
                sources.append((system, path))
        # combined workbook (source system carried in a column) — system=None
        combined = os.environ.get("CP_LEGACY_DICT_XLSX")
        if combined:
            sources.append((None, combined))
        if not sources:
            # default sample path so the step is a no-op-with-warning rather than error
            sources.append(("ADDVANTAGE",
                            "sample-artifacts/LEGACY-DICTIONARY/addvantage_dictionary.xlsx"))
        return cls(sources, sheet)

    # ---- parse ----
    def parse(self):
        rows = []
        for system, path in self.sources:
            rows.extend(self._parse_one(system, path))
        log.info("legacy_dictionary: %d definitions parsed from %d source(s)",
                 len(rows), len(self.sources))
        return {"dict": rows}

    def _parse_one(self, system, path):
        if not os.path.exists(path):
            log.warning("legacy dictionary workbook not found: %s (skipping)", path)
            return []
        wb = load_workbook(path, data_only=True, read_only=True)
        ws = wb[self.sheet] if self.sheet and self.sheet in wb.sheetnames else wb[wb.sheetnames[0]]

        # map canonical field -> column index by tolerant header match
        hdr = []
        for r in ws.iter_rows(min_row=1, max_row=1, values_only=True):
            hdr = [_norm_header(c) for c in r]
            break
        idx = {}
        for canon, aliases in HEADER_ALIASES.items():
            for i, h in enumerate(hdr):
                if h in aliases:
                    idx[canon] = i
                    break
        if "field_code" not in idx:
            log.warning("legacy dictionary %s: no field-code column found in %s (skipping)",
                        system or "combined", path)
            return []

        def g(row, canon):
            i = idx.get(canon)
            return _s(row[i]) if i is not None and i < len(row) else None

        out = []
        for row in ws.iter_rows(min_row=2, values_only=True):
            if row is None or all(c is None for c in row):
                continue
            code = g(row, "field_code")
            if not code:
                continue
            sys_val = (system or g(row, "source_system") or "ADDVANTAGE").strip().upper()
            norm = normalize_code(code)
            privacy = g(row, "privacy_class")
            out.append({
                "dict_key": f"{sys_val}:{norm}"[:200],
                "source_system": sys_val[:40],
                "field_code": code[:120],
                "field_code_norm": norm[:120],
                "asset_name": (g(row, "asset_name") or None),
                "business_term": (g(row, "business_term") or g(row, "asset_name")),
                "business_function": g(row, "business_function"),
                "short_desc": (g(row, "short_desc") or "")[:1990] or None,
                "long_desc": g(row, "long_desc"),
                "privacy_class": privacy,
                "regulatory_class": g(row, "regulatory_class"),
                "operational_class": g(row, "operational_class"),
                "status": g(row, "status"),
                "is_pii": _is_pii(privacy),
            })
        log.info("legacy_dictionary: %s -> %d rows from %s", sys_val if out else system, len(out), path)
        return out

    # ---- load ----
    def load(self, loader, bundle):
        for r in bundle["dict"]:
            loader._merge("legacy_dictionary", ("dict_key",), r)
        loader.commit()
        log.info("legacy_dictionary: %d definitions loaded", len(bundle["dict"]))

-- =====================================================================
-- sql/27_legacy_dictionary.sql
-- Legacy business dictionary — one row per (source_system, field_code_norm).
-- Ingested from the AddVantage / CRD / STAR business-definition workbooks.
-- The field code is stored normalized (/ . - -> _) because "/" etc. are not
-- valid in an Oracle column reference; this normalized code is the join key
-- back to legacy_lineage.src_source_column (also normalized at query time).
-- Idempotent guarded DDL, matching the style of 20_search_index.sql.
-- =====================================================================
SET DEFINE OFF;

DECLARE
  PROCEDURE ddl(p VARCHAR2) IS
  BEGIN EXECUTE IMMEDIATE p;
  EXCEPTION WHEN OTHERS THEN IF SQLCODE NOT IN (-955, -1430, -1442) THEN RAISE; END IF; END;
BEGIN
  ddl('CREATE TABLE legacy_dictionary (
        dict_key         VARCHAR2(200) NOT NULL,   -- source_system:field_code_norm
        source_system    VARCHAR2(40)  NOT NULL,   -- ADDVANTAGE | CRD | STAR
        field_code       VARCHAR2(120),            -- original code as authored, e.g. BI/54
        field_code_norm  VARCHAR2(120) NOT NULL,   -- BI_54  (join key)
        asset_name       VARCHAR2(400),
        business_term    VARCHAR2(400),
        business_function VARCHAR2(400),
        short_desc       VARCHAR2(2000),
        long_desc        CLOB,
        privacy_class    VARCHAR2(60),             -- Public/Internal/Confidential/PII
        regulatory_class VARCHAR2(60),             -- Low/Medium/High
        operational_class VARCHAR2(60),            -- Low/Medium/High
        status           VARCHAR2(60),             -- Active/Deprecated/...
        is_pii           CHAR(1) DEFAULT ''N'',
        updated_at       TIMESTAMP DEFAULT SYSTIMESTAMP,
        CONSTRAINT pk_legacy_dictionary PRIMARY KEY (dict_key))');

  -- lookup by normalized code within a system (the lineage join)
  ddl('CREATE INDEX ix_legacy_dict_code ON legacy_dictionary (source_system, field_code_norm)');
  -- lookup by normalized code across systems (search / fallback)
  ddl('CREATE INDEX ix_legacy_dict_norm ON legacy_dictionary (field_code_norm)');
END;
/

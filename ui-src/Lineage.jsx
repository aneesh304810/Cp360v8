import React, { useState, useEffect, useCallback } from "react";
import { api } from "./api.js";

// Lineage — standalone top-level page (moved out of Interface 360).
//   SEI | Non-SEI scope. Non-SEI reveals the legacy-system badges
//   (AddVantage / CRD / STAR) from /legacy-lineage/systems. Drill
//   table -> field -> SRC<-STG1<-STG2<-DWH backward chain. Clicking a
//   field name (or the SRC node) opens the business definition from
//   /legacy-lineage/business-def (joined on normalized field code).
//   A search deep-link arrives as selection={tab:<system>, id:<field_code_norm>}.

const STAGE_COLOR = { SRC: "#6d3ac0", STG1: "#0b7d7d", STG2: "#0091bf", DWH: "#0f4775" };
const SYS_COLOR = {
  ADDVANTAGE: { c: "#6d3ac0", bg: "#efe6fb", label: "AddVantage" },
  CRD: { c: "#0b7d7d", bg: "#e6f6f6", label: "CRD" },
  STAR: { c: "#b5651d", bg: "#f6ecdf", label: "STAR" },
};
const sysLabel = (s) => (SYS_COLOR[s] && SYS_COLOR[s].label) || s;

export default function Lineage({ t, selection }) {
  const [scope, setScope] = useState("sei");
  const [systems, setSystems] = useState([]);
  const [curSys, setCurSys] = useState(null);

  const [tables, setTables] = useState([]);
  const [open, setOpen] = useState({});
  const [fieldsByTable, setFieldsByTable] = useState({});
  const [openField, setOpenField] = useState({});
  const [q, setQ] = useState("");

  const [pop, setPop] = useState(null);        // business-def popup payload
  const [popLoading, setPopLoading] = useState(false);

  // load systems + tables once
  useEffect(() => {
    api.legacySystems().then((r) => {
      const sys = r.systems || [];
      setSystems(sys);
      if (sys.length && !curSys) setCurSys(sys[0].source_system);
    });
    api.legacyLineageTables().then((r) => setTables(r.tables || []));
  }, []); // eslint-disable-line

  // honor a search deep-link: {tab:<system>, id:<field_code_norm>}
  useEffect(() => {
    if (!selection) return;
    setScope("nonsei");
    if (selection.tab) setCurSys(String(selection.tab).toUpperCase());
    if (selection.id) {
      // open the popup for the searched field code straight away
      openDef(selection.id, String(selection.tab || "").toUpperCase());
    }
  }, [selection]); // eslint-disable-line

  const toggleTable = (name) => {
    const willOpen = !open[name];
    setOpen((o) => ({ ...o, [name]: willOpen }));
    if (willOpen && !fieldsByTable[name]) {
      api.legacyLineageFields(name).then((r) =>
        setFieldsByTable((m) => ({ ...m, [name]: r.fields || [] })));
    }
  };
  const toggleField = (id) => setOpenField((o) => ({ ...o, [id]: !o[id] }));

  const openDef = useCallback((code, system) => {
    if (!code) return;
    setPop({ loading: true });
    setPopLoading(true);
    api.legacyBusinessDef(code, system || curSys).then((r) => {
      setPop(r.definition ? r : { definition: null, code });
      setPopLoading(false);
    });
  }, [curSys]);

  const varChip = (status, detail) => {
    const map = {
      clean: { bg: "#d0ebd9", c: "#159943", label: "CLEAN" },
      changed: { bg: "#fae5d3", c: "#a8560f", label: "CHANGED" },
      no_data: { bg: "#f0f0f2", c: "#888", label: "NO DATA" },
    };
    const s = map[status] || map.no_data;
    return <span title={detail} style={{ fontSize: 10, fontWeight: 700, padding: "2px 8px",
      borderRadius: 999, background: s.bg, color: s.c, whiteSpace: "nowrap" }}>{s.label}</span>;
  };

  const scopeBtn = (k, label) => (
    <button onClick={() => setScope(k)} style={{ fontSize: 12, fontWeight: 700, padding: "7px 20px",
      border: `1px solid ${scope === k ? t.accent : t.disabled}`, borderLeft: k === "sei" ? undefined : 0,
      borderRadius: k === "sei" ? `${t.radius}px 0 0 ${t.radius}px` : `0 ${t.radius}px ${t.radius}px 0`,
      background: scope === k ? t.accent : "#fff", color: scope === k ? "#fff" : t.textSub, cursor: "pointer" }}>
      {label}</button>
  );

  const sc = SYS_COLOR[curSys] || { c: t.accent, bg: t.infoBg, label: curSys };

  return (
    <div>
      <h1 style={{ fontSize: 22, fontWeight: 600, color: t.navy }}>
        Lineage <span style={{ fontSize: 12, fontWeight: 400, color: t.textMuted }}>SRC → STG1 → STG2 → DWH</span>
      </h1>

      <div style={{ display: "flex", margin: "12px 0" }}>
        {scopeBtn("sei", "SEI")}{scopeBtn("nonsei", "Non-SEI")}
      </div>

      {/* legacy-system badges (Non-SEI) */}
      {scope === "nonsei" && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 16, padding: "10px 14px",
          background: "#fbfcfe", border: `1px solid ${t.disabled}`, borderRadius: t.radius }}>
          <span style={{ fontSize: 9, fontWeight: 800, textTransform: "uppercase", letterSpacing: ".5px",
            color: t.textMuted, marginRight: 4 }}>Legacy system</span>
          {systems.map((s) => {
            const col = SYS_COLOR[s.source_system] || { c: t.accent, bg: t.infoBg };
            const on = curSys === s.source_system;
            return (
              <span key={s.source_system} onClick={() => setCurSys(s.source_system)}
                style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12, fontWeight: 700,
                  padding: "6px 14px", borderRadius: 999, cursor: "pointer",
                  border: `1.5px solid ${on ? col.c : t.disabled}`,
                  background: on ? col.c : "#fff", color: on ? "#fff" : t.textSub }}>
                <span style={{ width: 9, height: 9, borderRadius: "50%", background: on ? "#fff" : col.c }} />
                {sysLabel(s.source_system)}
                <span style={{ fontSize: 9, opacity: .8 }}>{s.asset_count}</span>
              </span>
            );
          })}
          {systems.length === 0 && <span style={{ fontSize: 11, color: t.textMuted }}>
            No legacy dictionary loaded yet — run the <code>legacy_dictionary</code> ingest step.</span>}
        </div>
      )}

      {/* SEI scope: empty-for-now */}
      {scope === "sei" && (
        <div style={{ background: t.panel, border: `1px solid ${t.disabled}`, borderRadius: t.radius,
          padding: 40, textAlign: "center", color: t.textMuted, fontSize: 13 }}>
          🧬 SEI lineage — arriving with the SWP program build-out.<br />
          <span style={{ fontSize: 11 }}>Non-SEI legacy lineage (AddVantage · CRD · STAR) is available now.</span>
        </div>
      )}

      {/* Non-SEI lineage */}
      {scope === "nonsei" && (
        <>
          <div style={{ fontSize: 12.5, color: t.textSub, margin: "0 0 14px", maxWidth: 900, lineHeight: 1.5 }}>
            <b style={{ color: sc.c }}>{sysLabel(curSys)}</b>. Drill table → field → the SRC → STG1 → STG2 → DWH
            trace. <b>Click a field name</b> (or the SRC node) for its business definition, resolved by field code.
          </div>

          <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search table…"
              style={{ flex: 1, maxWidth: 320, height: 32, border: `1px solid ${t.disabled}`,
                borderRadius: t.radius, padding: "0 10px", fontSize: 12 }} />
          </div>

          {tables.filter((tb) => !q.trim() || tb.table_name.toLowerCase().includes(q.toLowerCase()))
            .map((tb) => (
            <div key={tb.table_name} style={{ background: t.panel, border: `1px solid ${t.disabled}`,
              borderRadius: t.radius, marginBottom: 10, overflow: "hidden" }}>
              <div onClick={() => toggleTable(tb.table_name)} style={{ display: "flex", alignItems: "center",
                gap: 10, padding: "10px 15px", cursor: "pointer", background: "#f2f5f7" }}>
                <span style={{ color: t.textMuted, fontSize: 10 }}>{open[tb.table_name] ? "▾" : "▶"}</span>
                <span style={{ fontFamily: "monospace", fontSize: 13, fontWeight: 700, color: t.navy }}>
                  {tb.table_name}</span>
                <span style={{ marginLeft: "auto", fontSize: 10.5, color: t.textMuted }}>
                  {tb.field_count} fields · {tb.mapped} mapped</span>
              </div>

              {open[tb.table_name] && (
                <div>
                  <div style={{ display: "grid", gridTemplateColumns: "16px 1fr 120px 90px 90px",
                    gap: 10, padding: "6px 15px", background: "#f7f9fa", fontSize: 8.5, fontWeight: 700,
                    textTransform: "uppercase", letterSpacing: ".4px", color: t.textMuted }}>
                    <span></span><span>Field (click for business def)</span><span>DWH Type</span>
                    <span>Length</span><span>Variance</span>
                  </div>
                  {(fieldsByTable[tb.table_name] || []).map((f) => {
                    const isOpen = openField[f.lineage_id];
                    const srcCode = f.src_source_column;
                    return (
                      <div key={f.lineage_id} style={{ borderTop: `1px solid ${t.disabled}` }}>
                        <div style={{ display: "grid", gridTemplateColumns: "16px 1fr 120px 90px 90px",
                          gap: 10, alignItems: "center", padding: "9px 15px", fontSize: 12 }}>
                          <span onClick={() => toggleField(f.lineage_id)}
                            style={{ cursor: "pointer", color: t.textMuted, fontSize: 10 }}>
                            {isOpen ? "▾" : "▶"}</span>
                          <span onClick={() => openDef(srcCode, curSys)} title="Show business definition"
                            style={{ fontFamily: "monospace", fontWeight: 600, color: t.accent, cursor: "pointer",
                              textDecoration: "underline dotted", textUnderlineOffset: 3 }}>
                            {f.dwh_target_column}</span>
                          <span style={{ fontFamily: "monospace", color: t.textSub }}>{f.dwh_type || "—"}</span>
                          <span style={{ fontFamily: "monospace", color: t.textSub }}>{f.dwh_length || "—"}</span>
                          <span>{varChip(f.variance_status, f.variance_detail)}</span>
                        </div>
                        {isOpen && (
                          <div style={{ padding: "6px 15px 16px 40px", background: "#fbfdfe",
                            borderTop: `1px dashed ${t.disabled}` }}>
                            <div style={{ fontSize: 9, fontWeight: 700, textTransform: "uppercase",
                              color: t.textSub, letterSpacing: ".4px", margin: "10px 0 8px" }}>
                              Backward lineage — click SRC or the field name for the business definition</div>
                            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                              <StageNode t={t} stage="SRC" col={f.src_source_column} tbl={f.src_source_table}
                                type={null} onClick={() => openDef(srcCode, curSys)} sysColor={sc.c} clickable />
                              <Xf t={t} label={f.src_to_stg1_transform} />
                              <StageNode t={t} stage="STG1" col={f.stg1_source_column} tbl={f.stg1_source_table}
                                type={f.stg1_type} />
                              <Xf t={t} label={f.stg1_to_stg2_transform} />
                              <StageNode t={t} stage="STG2" col={f.stg2_source_column} tbl={f.stg2_source_table}
                                type={f.stg2_type} />
                              <Xf t={t} label={f.stg2_to_dwh_transform} />
                              <StageNode t={t} stage="DWH" col={f.dwh_target_column} tbl={f.dwh_target_table}
                                type={f.dwh_type} />
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </>
      )}

      {/* business-definition popup */}
      {pop && (
        <div onClick={(e) => { if (e.target === e.currentTarget) setPop(null); }}
          style={{ position: "fixed", inset: 0, background: "rgba(16,25,59,.45)", display: "flex",
            alignItems: "center", justifyContent: "center", zIndex: 50 }}>
          <div style={{ background: "#fff", borderRadius: 8, width: 640, maxWidth: "92vw", maxHeight: "88vh",
            overflowY: "auto", boxShadow: "0 20px 60px rgba(0,0,0,.3)" }}>
            {popLoading || pop.loading ? (
              <div style={{ padding: 40, textAlign: "center", color: t.textMuted }}>Loading…</div>
            ) : !pop.definition ? (
              <div style={{ padding: 30 }}>
                <div style={{ display: "flex" }}>
                  <h3 style={{ fontSize: 16, color: t.navy }}>No business definition found</h3>
                  <span onClick={() => setPop(null)} style={{ marginLeft: "auto", cursor: "pointer",
                    color: t.textMuted, fontSize: 20 }}>✕</span>
                </div>
                <p style={{ fontSize: 12, color: t.textSub, marginTop: 8 }}>
                  No dictionary entry matched field code <b style={{ fontFamily: "monospace" }}>
                  {pop.code_norm || pop.code}</b>{curSys ? ` in ${sysLabel(curSys)}` : ""}.</p>
              </div>
            ) : (
              <DefBody t={t} d={pop.definition} code={pop.code_norm || pop.code}
                sysColor={sc} onClose={() => setPop(null)} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function StageNode({ t, stage, col, tbl, type, onClick, sysColor, clickable }) {
  const color = stage === "SRC" ? (sysColor || STAGE_COLOR.SRC) : STAGE_COLOR[stage];
  return (
    <div onClick={clickable ? onClick : undefined} style={{ border: `1.5px solid ${clickable ? color : t.disabled}`,
      borderRadius: 8, padding: "8px 11px", minWidth: 150, background: "#fff",
      cursor: clickable ? "pointer" : "default", position: "relative" }}>
      <span style={{ fontSize: 8.5, fontWeight: 800, textTransform: "uppercase", padding: "2px 6px",
        borderRadius: 3, color: "#fff", background: color }}>{stage}</span>
      {clickable && <span style={{ position: "absolute", top: 6, right: 8, fontSize: 8, fontWeight: 800,
        color, background: "#fff" }}>ⓘ biz def</span>}
      <div style={{ fontFamily: "monospace", fontSize: 12, color: t.navy, fontWeight: 600, marginTop: 4 }}>
        {col || "—"}</div>
      <div style={{ fontSize: 10, color: t.textSub }}>{tbl || ""}</div>
      {type && <div style={{ fontSize: 9, color: t.textMuted, fontFamily: "monospace", marginTop: 2 }}>{type}</div>}
    </div>
  );
}

function Xf({ t, label }) {
  return (
    <span style={{ fontSize: 9.5, color: t.warning, fontFamily: "monospace", textAlign: "center",
      maxWidth: 90, whiteSpace: "normal" }}>→<br />{label ? String(label).slice(0, 22) : "N/A"}</span>
  );
}

function DefBody({ t, d, code, sysColor, onClose }) {
  const clsPill = (v) => {
    const map = {
      Public: ["#e6f6f6", "#0b7d7d"], Internal: ["#e0f5fd", "#0091bf"],
      Confidential: ["#fae5d3", "#e67e22"], PII: ["#f3d2d7", "#c1113a"],
      Low: ["#e0f5fd", "#0091bf"], Medium: ["#fae5d3", "#e67e22"], High: ["#f3d2d7", "#c1113a"],
      Active: ["#d0ebd9", "#159943"], Deprecated: ["#eee", "#888"],
    };
    const [bg, c] = map[v] || ["#f0f0f2", "#777"];
    return <span style={{ fontSize: 9, fontWeight: 800, padding: "2px 8px", borderRadius: 999,
      background: bg, color: c, marginRight: 5 }}>{v}</span>;
  };
  const Row = ({ k, children }) => (
    <div style={{ display: "grid", gridTemplateColumns: "150px 1fr", gap: 10, padding: "9px 20px",
      borderTop: `1px solid #f0f3f6`, fontSize: 12 }}>
      <div style={{ fontSize: 9, fontWeight: 700, textTransform: "uppercase", color: t.textMuted,
        letterSpacing: ".4px", paddingTop: 2 }}>{k}</div>
      <div style={{ lineHeight: 1.55, color: t.text }}>{children}</div>
    </div>
  );
  return (
    <>
      <div style={{ padding: "16px 20px", borderBottom: `1px solid ${t.disabled}`, display: "flex",
        alignItems: "flex-start", gap: 12 }}>
        <span style={{ fontFamily: "monospace", fontSize: 13, fontWeight: 700, color: "#fff",
          padding: "3px 10px", borderRadius: t.radius, background: sysColor.c }}>{d.field_code}</span>
        <div>
          <h3 style={{ fontSize: 17, color: t.navy }}>{d.business_term || d.asset_name}</h3>
          <div style={{ fontSize: 11, color: t.textSub, marginTop: 2 }}>
            {d.business_function || ""} · {sysLabel(d.source_system)} business definition</div>
        </div>
        <span onClick={onClose} style={{ marginLeft: "auto", fontSize: 20, color: t.textMuted,
          cursor: "pointer" }}>✕</span>
      </div>
      <Row k="DB field code"><span style={{ fontFamily: "monospace" }}>{code}{" "}
        <span style={{ color: t.textMuted }}>(from {d.field_code})</span></span></Row>
      {d.short_desc && <Row k="Short description">{d.short_desc}</Row>}
      {d.long_desc && <Row k="Long description">{d.long_desc}</Row>}
      <Row k="Data privacy">{clsPill(d.privacy_class)}</Row>
      <Row k="Regulatory">{clsPill(d.regulatory_class)}</Row>
      <Row k="Operational">{clsPill(d.operational_class)}</Row>
      <Row k="Status">{clsPill(d.status)}</Row>
      <div style={{ fontSize: 10, color: t.textMuted, padding: "10px 20px", background: "#f7f9fa",
        borderTop: `1px solid ${t.disabled}` }}>
        Resolved by field code <b style={{ fontFamily: "monospace", color: sysColor.c }}>{code}</b> ←{" "}
        {sysLabel(d.source_system)} <b style={{ fontFamily: "monospace", color: sysColor.c }}>{d.field_code}</b>{" "}
        · legacy_lineage.src_source_column ⋈ legacy_dictionary
      </div>
    </>
  );
}

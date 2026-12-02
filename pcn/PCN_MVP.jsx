// PCN — Porsche Club Nürburgring · Digitale Clubplattform v3
// Vollständig neu geschrieben — alle Bugs behoben

import React, { useState, useEffect, useRef, useCallback } from "react";

// ─── Error Boundary — catches crashes, shows message instead of black screen ──
class ErrorBoundary extends React.Component {
  constructor(props){ super(props); this.state={hasError:false,error:null}; }
  static getDerivedStateFromError(error){ return {hasError:true,error}; }
  componentDidCatch(error,info){
    console.error("[PCN]",error,info);
    try {
      if(window.Sentry) window.Sentry.captureException(error,{extra:info});
      // Lightweight beacon fallback
      const p={error:error?.message,url:window.location.href,ts:new Date().toISOString()};
      navigator.sendBeacon&&navigator.sendBeacon("/log",JSON.stringify(p));
    } catch(e2){}
  }
  render(){
    if(!this.state.hasError) return this.props.children;
    return (
      <div className="vh-screen" style={{background:"#0a0a0a",display:"flex",alignItems:"center",justifyContent:"center",padding:24,fontFamily:"sans-serif"}}>
        <div style={{background:"#191919",border:"1px solid #e3061344",borderRadius:18,padding:"28px 24px",maxWidth:380,textAlign:"center"}}>
          <div style={{fontSize:44,marginBottom:14}}>⚠️</div>
          <div style={{fontSize:17,fontWeight:800,color:"#fff",marginBottom:8}}>Etwas ist schiefgelaufen</div>
          <div style={{fontSize:14,color:"#999",marginBottom:6,lineHeight:1.6,fontFamily:"monospace",wordBreak:"break-word"}}>{this.state.error?.message||"Unbekannter Fehler"}</div>
          <div style={{fontSize:12,color:"#555",marginBottom:10}}>
            Version {(()=>{ try{ const s=[...document.querySelectorAll("script[src]")].find(x=>x.src.includes("PCN_MVP")); return (s?.src.match(/v=(\d+)/)||[])[1] || "?"; }catch(e){ return "?"; } })()}
          </div>
          <div style={{fontSize:13,color:"#666",marginBottom:20}}>Deine Daten sind sicher gespeichert.</div>
          <button onClick={async()=>{
              try {
                if(window.caches?.keys){
                  const ks = await caches.keys();
                  await Promise.all(ks.map(k=>caches.delete(k)));
                }
                sessionStorage.clear();
              } catch(e){}
              window.location.reload(true);
            }}
            style={{background:"#e30613",color:"#fff",border:"none",borderRadius:10,padding:"12px 28px",fontWeight:800,fontSize:14,cursor:"pointer",width:"100%"}}>
            🔄 Neu laden
          </button>
        </div>
      </div>
    );
  }
}

// ─── Utils ────────────────────────────────────────────────────────────────────
const uid = () => Math.random().toString(36).slice(2,9).toUpperCase();
const today = () => new Date().toISOString().split("T")[0];
const fmtDate = d => d ? new Date(d).toLocaleDateString("de-DE",{day:"2-digit",month:"short",year:"numeric"}) : "–";
const fmtTime = () => new Date().toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit"});
const daysUntil = d => Math.ceil((new Date(d)-new Date())/86400000);

// ── Einzelnes Event als .ics-Datei — gleiche Logik wie der serverseitige
// Sammel-Feed (ical-feed Edge Function), damit beide Wege konsistente
// Kalendereinträge erzeugen. ──
const escapeICalText = (text) => {
  if(!text) return "";
  return String(text).replace(/\\/g,"\\\\").replace(/;/g,"\\;").replace(/,/g,"\\,").replace(/\n/g,"\\n");
};
const icalDateOnly = (dateStr) => dateStr.replace(/-/g,"");
const icalAddOneDay = (dateStr) => {
  const d = new Date(dateStr+"T00:00:00Z");
  d.setUTCDate(d.getUTCDate()+1);
  return d.toISOString().slice(0,10);
};
const buildEventICS = (ev) => {
  const dtStart = icalDateOnly(ev.date);
  const dtEnd = icalDateOnly(icalAddOneDay(ev.endDate||ev.date));
  const lines = [
    "BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//QAR.Gallery//PCN Events//DE","CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${ev.id}@qar.gallery`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g,"").split(".")[0]}Z`,
    `DTSTART;VALUE=DATE:${dtStart}`,
    `DTEND;VALUE=DATE:${dtEnd}`,
    `SUMMARY:${escapeICalText(ev.name||"PCN Event")}`,
    ev.location?`LOCATION:${escapeICalText(ev.location)}`:"",
    ev.description?`DESCRIPTION:${escapeICalText(ev.description)}`:"",
    `URL:https://qar.gallery/pcn/?event=${ev.id}`,
    "END:VEVENT","END:VCALENDAR",
  ];
  return lines.filter(l=>l!=="").join("\r\n");
};
const downloadEventICS = (ev) => {
  const blob = new Blob([buildEventICS(ev)], {type:"text/calendar;charset=utf-8"});
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = `${(ev.name||"event").replace(/[^a-z0-9]/gi,"_")}.ics`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
};
// Google-Calendar-Weblink — oeffnet Googles "Termin hinzufuegen"-Formular
// direkt vorausgefuellt, komplett ohne eigene Serverinfrastruktur.
const googleCalendarLink = (ev) => {
  const dtStart = icalDateOnly(ev.date);
  const dtEnd = icalDateOnly(icalAddOneDay(ev.endDate||ev.date));
  const params = new URLSearchParams({
    action:"TEMPLATE", text: ev.name||"PCN Event",
    dates:`${dtStart}/${dtEnd}`,
    details: ev.description||"", location: ev.location||"",
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
};

const QAR_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const genQARId = () => { let id="QAR-"; for(let i=0;i<8;i++) id+=QAR_CHARS[Math.floor(Math.random()*QAR_CHARS.length)]; return id; };
const isH = (baujahr) => baujahr && (new Date().getFullYear()-parseInt(baujahr)>=30);
const fmtKz = (kz, baujahr) => isH(baujahr) ? (kz||"").replace(/\s*H\s*$/,"").trim()+" H" : (kz||"");

// ─── Brand ───────────────────────────────────────────────────────────────────
const LOGO_URL = "data:image/jpeg;base64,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REBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEQ8FHTVL6qQwUnm/Kk9yDJU1jjJ1FKNuTmeTV56ivxntTc92P8ARfOsp7eBEA58hGTgbyskNwikeGEOY4nADgqMfUV7z5dS1o/NH+i+i2tcczyySHx3Lf3AZyMBR89TJUyGCj3/AJUnIIPEzooHdRRRNdOd2cZwtiio2042nHalPF3uXulpWUzMN3uPFx5rYUBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREHxw2mkd4wo6lc6jm7LKPJc7LHjmpJR1Se010ULP6I7TndyD7cIXMJq4ZNh7BvzzC1TVNqKhksxDGRDOObitmpLqyr7O0kRR73kc/BbTaOnDtsQtyqNQ9fcDzip+fe5b0MLIYwyNuAP2rIAigIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiIMdRIIYXyH5I3KLppH09NJUBof1nygd7T4rZur8xshYfLkdwHcvU1A2Rpa15aHAeSOGRwKD1bYeqpw473SeUSVtrRo55Wy9mqANto3OHMLeQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBalXVOicIom7czuA7ltqOnjqIa108MQl224Hggxkmnm62pPW1LvMY35KyiOvqP4yQQN7m8Vko6V7JDPUO2pXd3yVuKjWpaNkDzIXGSQjG05bKIoCIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIg//Z";
const LOGO_SMALL = "data:image/png;base64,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";
const C = {
  // ─── Ueberarbeitet nach recherchierten Porsche Design System Tokens ───
  // (designsystem.porsche.com) — gedaempftere, weniger harte Kontraste
  // als reines #000/#fff, konsistent mit --pds-theme-*-primary/-surface.
  black:"#0d0d0f", dark:"#161618e0", card:"#1c1c1fe0", border:"#2c2c30",
  red:"#D5001C",   // Authentic Porsche Guards Red
  gold:"#c8a96e", white:"#eceef0", muted:"#8b8d90",
  green:"#1c9a4a", amber:"#bb6f02",
  blue:"#178BFF",  // "Aktiv"-Farbe im System (geöffnete Reiter usw.) — PDS Info-Blau, dunkles Theme
  surface:"#eeeff2", // Porsche --pds-theme-light-background-surface
};

// Kooperationspartner für rechtliche Ersteinschätzung nach Verkehrsunfällen
// (gleicher Partner wie in QAR.Gallery). Drittservice – kein Teil von PCN/QAR.Gallery.
const LEGAL_CASE_PARTNER = {
  slug: "debug-anwaelte",
  name: "debug Rechtsanwälte",
  disclosure: "Drittservice: debug Rechtsanwälte ist ein unabhängiger Kooperationspartner, kein Teil von QAR.Gallery. QAR.Gallery vermittelt lediglich den Kontakt – die rechtliche Beratung erfolgt eigenständig durch die Kanzlei.",
};
const LEGAL_OWN_ROLES = [
  { id:"geschaedigter", label:"Ich bin Geschädigte/r" },
  { id:"verursacher",   label:"Ich bin Unfallverursacher/in" },
  { id:"unklar",        label:"Noch unklar" },
];
const legalCaseEmpty = () => ({draftId:"D"+Date.now().toString(36),accidentDate:new Date().toISOString().slice(0,10),accidentLocation:"",ownRole:"geschaedigter",description:"",policeInvolved:false,policeReference:"",injuries:false,injuriesDescription:"",otherPartyName:"",otherPartyLicensePlate:"",otherPartyInsurance:"",photos:[],witnesses:[],europeanReport:false,faultAdmission:null,step:0,callbackPhone:"",callbackPreferredTime:"",notes:"",consentGiven:false,settlementChoice:"offen",settlementInfoSeen:false});
const LEGAL_MAX_PHOTOS = 15;

// Geführter Ablauf nach einem Unfall (Reihenfolge nach Empfehlung von debug
// Rechtsanwälte für Geschädigte). Der Schritt "schuld" entfällt, wenn das
// Mitglied selbst Verursacher ist.
const LEGAL_STEPS = [
  { id:"start",      title:"Erst die Sicherheit" },
  { id:"kennzeichen",title:"Kennzeichen des Unfallgegners" },
  { id:"fotos",      title:"Fotos von der Unfallstelle" },
  { id:"polizei",    title:"Polizei oder Unfallbericht" },
  { id:"schuld",     title:"Schuldanerkenntnis (optional)" },
  { id:"zeugen",     title:"Zeugen" },
  { id:"hergang",    title:"Was ist passiert?" },
  { id:"regulierung",title:"Wie soll reguliert werden?" },
  { id:"absenden",   title:"Prüfen und absenden" },
];
// "schuld" und "regulierung" nur, wenn das Mitglied nicht selbst Verursacher ist
// (dann geht es um Ansprüche gegen die Versicherung des Unfallgegners).
const legalStepsFor = f => LEGAL_STEPS.filter(s => !["schuld","regulierung"].includes(s.id) || f.ownRole!=="verursacher");

// ── Regulierungsweg: neutrale Hinweise, Entscheidung liegt beim Mitglied ──
// Keine Rechtsberatung (RDG). TEXTE: rechtliche Prüfung durch debug
// Rechtsanwälte ausstehend (Dashboard B15).
const SETTLEMENT_OPTIONS = [
  { id:"gutachter",         icon:"🔎", label:"Unabhängiger Kfz-Sachverständiger", sub:"Hält Schaden, verdeckte Schäden und Wertminderung unabhängig fest." },
  { id:"kostenvoranschlag", icon:"🧾", label:"Kostenvoranschlag der Werkstatt", sub:"Schneller – erfasst in der Regel nur die Reparaturkosten." },
  { id:"versicherer",       icon:"🏢", label:"Angebot der Versicherung", sub:"Z. B. schnelle Abwicklung ohne Gutachter oder Anwalt." },
  { id:"offen",             icon:"💬", label:"Noch offen – Kanzlei soll mich beraten", sub:"debug Rechtsanwälte besprechen die Wege mit dir." },
];
const SETTLEMENT_LABEL = Object.fromEntries(SETTLEMENT_OPTIONS.map(o=>[o.id,o.label]));
const SETTLEMENT_FACTS = [
  ["Gutachter","Bei einem unverschuldeten Unfall trägt in der Regel die Haftpflichtversicherung des Unfallgegners die Kosten eines unabhängigen Sachverständigen. Bei kleineren Schäden (Bagatellschäden) kann ein Kostenvoranschlag ausreichen."],
  ["Wertminderung","Ein Kostenvoranschlag erfasst in der Regel nur die Reparaturkosten. Ob dein Fahrzeug nach dem Unfall weniger wert ist (merkantile Wertminderung), wird dabei meist nicht ermittelt."],
  ["Verdeckte Schäden","Manche Schäden zeigen sich erst beim Zerlegen. Ein Gutachten hält den Schadensumfang unabhängig fest – das hilft, wenn später Mehrkosten entstehen."],
  ["Anwalt","Bei einem unverschuldeten Unfall trägt in der Regel auch die Anwaltskosten die Versicherung des Unfallgegners."],
  ["Schnelle Abwicklung","Angebote der Versicherung zur schnellen Abwicklung können bequem sein. Prüfe vorher, ob dabei Ansprüche wie Wertminderung oder Nutzungsausfall unberücksichtigt bleiben."],
];
const SETTLEMENT_DISCLAIMER = "Allgemeine Informationen, keine Rechtsberatung. Die Entscheidung liegt bei dir – du kannst sie mit der Kanzlei besprechen.";
// Klassiker / hochwertig: Wertminderung und Vorzustand besonders relevant
const vehicleValueSensitive = v => {
  if(!v) return false;
  const y = parseInt(v.baujahr,10);
  const plate = String(v.kennzeichen||"").replace(/\s|-/g,"");
  const value = parseFloat(String(v.marktwert||"").replace(/\./g,"").replace(",","."));
  return (y && new Date().getFullYear()-y>=30) || /\dH$/i.test(plate) || (Number.isFinite(value) && value>=50000);
};
const LEGAL_PHOTO_LABEL = {
  gegner:"Fahrzeug des Unfallgegners (mit Kennzeichen)", unfallstelle:"Unfallstelle",
  unfallbericht:"Europäischer Unfallbericht", schuldanerkenntnis:"Schuldanerkenntnis (Papier)",
  unterschrift:"Schuldanerkenntnis – Unterschrift", sonstiges:"Weitere Fotos",
};
const legalUserPhoto = p => p.category!=="unterschrift" && !/^eu_/.test(p.category||"");
const LEGAL_PHOTO_ORDER = ["gegner","unfallstelle","unfallbericht","schuldanerkenntnis","unterschrift","sonstiges"];
const legalFaultText = f => `Ich, ${f.faultAdmission?.name||"[Name]"}, erkenne an, den Verkehrsunfall am ${f.accidentDate?new Date(f.accidentDate).toLocaleDateString("de-DE"):"[Datum]"}${f.accidentLocation?" in "+f.accidentLocation:""} als Fahrer/in des Fahrzeugs mit dem Kennzeichen ${f.otherPartyLicensePlate||"[Kennzeichen]"} allein verschuldet zu haben.`;

// Unterschriftenfeld (Finger/Maus) – liefert ein JPEG mit weißem Hintergrund.
// Auch als Zeichenfläche für die Unfallskizze (color, initial = vorhandenes Bild).
function SignaturePad({ onChange, height=150, color="#111", lineWidth=4, initial=null, clearLabel="Unterschrift löschen" }) {
  const ref = useRef(null);
  const drawing = useRef(false);
  const dirty = useRef(false);
  const colorRef = useRef(color); colorRef.current = color;
  useEffect(()=>{
    const c = ref.current; if(!c) return;
    const r = c.getBoundingClientRect();
    c.width = Math.round(r.width*2); c.height = Math.round(height*2);
    const ctx = c.getContext("2d");
    ctx.fillStyle="#fff"; ctx.fillRect(0,0,c.width,c.height);
    ctx.lineWidth=lineWidth; ctx.lineCap="round"; ctx.lineJoin="round"; ctx.strokeStyle=colorRef.current;
    if(initial){ const im=new Image(); im.onload=()=>{ ctx.drawImage(im,0,0,c.width,c.height); dirty.current=true; }; im.src=initial; }
  },[height]);
  const pos = e => { const r=ref.current.getBoundingClientRect(); return [(e.clientX-r.left)*2,(e.clientY-r.top)*2]; };
  const down = e => { e.preventDefault(); ref.current.setPointerCapture?.(e.pointerId); drawing.current=true; const ctx=ref.current.getContext("2d"); ctx.strokeStyle=colorRef.current; ctx.lineWidth=lineWidth; const [x,y]=pos(e); ctx.beginPath(); ctx.moveTo(x,y); };
  const move = e => { if(!drawing.current) return; e.preventDefault(); const ctx=ref.current.getContext("2d"); const [x,y]=pos(e); ctx.lineTo(x,y); ctx.stroke(); dirty.current=true; };
  const up = () => { if(!drawing.current) return; drawing.current=false; if(dirty.current) onChange(ref.current.toDataURL("image/jpeg",0.85)); };
  const clear = () => { const c=ref.current, ctx=c.getContext("2d"); ctx.fillStyle="#fff"; ctx.fillRect(0,0,c.width,c.height); dirty.current=false; onChange(null); };
  return (
    <div>
      <canvas ref={ref} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up}
        style={{width:"100%",height,background:"#fff",borderRadius:8,touchAction:"none",display:"block"}}/>
      <button type="button" onClick={clear} style={{background:"none",border:"none",color:"#8b8d90",fontSize:12,textDecoration:"underline",cursor:"pointer",padding:"4px 0"}}>{clearLabel}</button>
    </div>
  );
}

// ── Europäischer Unfallbericht – digital ausgefüllt ──
// Eigene Umsetzung mit der Nummerierung 1–15 des Europäischen Unfallberichts
// (das Original-Formular von Insurance Europe wird nicht reproduziert).
// Fahrzeug A = Mitglied, Fahrzeug B = Unfallgegner. Bilder (Skizze,
// Unterschriften) laufen als Fotos mit den Kategorien eu_skizze/eu_sig_a/eu_sig_b.
const EU_CIRCUMSTANCES = [
  "parkte / hielt",
  "verließ einen Parkplatz / öffnete eine Wagentür",
  "parkte ein",
  "verließ einen Parkplatz, ein privates Grundstück, einen Weg",
  "begann, in einen Parkplatz, ein privates Grundstück, einen Weg einzufahren",
  "fuhr in einen Kreisverkehr ein",
  "fuhr in einem Kreisverkehr",
  "prallte beim Fahren in der gleichen Richtung und in der gleichen Kolonne auf das Heck auf",
  "fuhr in der gleichen Richtung und in einer anderen Kolonne",
  "wechselte die Kolonne",
  "überholte",
  "bog nach rechts ab",
  "bog nach links ab",
  "setzte zurück",
  "wechselte auf die Gegenfahrbahn",
  "kam von rechts (auf einer Kreuzung)",
  "hatte ein Vorfahrtszeichen oder eine rote Ampel missachtet",
];
// Anstoßstelle (Ziff. 10) – Raster um das Fahrzeug, Blick von oben, Front oben
const EU_IMPACT = [
  ["vl","vorne links","↖"],["v","vorne","↑"],["vr","vorne rechts","↗"],
  ["l","links","←"],null,["r","rechts","→"],
  ["hl","hinten links","↙"],["h","hinten","↓"],["hr","hinten rechts","↘"],
];
const EU_IMPACT_LABEL = Object.fromEntries(EU_IMPACT.filter(Boolean).map(([id,l])=>[id,l]));
const EU_SIDE = { A:{color:"#2f6fdb",rgb:[47,111,219],sig:"eu_sig_a"}, B:{color:"#e8a317",rgb:[232,163,23],sig:"eu_sig_b"} };
const euPartyEmpty = () => ({
  holderName:"",holderFirst:"",holderAddress:"",holderZip:"",holderCountry:"D",holderContact:"",
  make:"",plate:"",regCountry:"D",trailerPlate:"",
  insurer:"",policyNo:"",greenCard:"",validFrom:"",validTo:"",agencyName:"",agencyAddress:"",agencyContact:"",kasko:null,
  driverSame:true,driverName:"",driverFirst:"",driverBirth:"",driverAddress:"",driverCountry:"D",driverContact:"",
  licenseNo:"",licenseClass:"",licenseValid:"",
  impact:[],damage:"",circ:[],remarks:"",
});
// Vorbelegung: A aus Mitglied + Fahrzeugakte (+ Versicherung), B aus dem Kennzeichen-Schritt
const euReportInit = (f, av, member, insurance) => {
  const name=(member?.name||"").trim().split(/\s+/);
  const ins=(insurance||[]).find(i=>i.status==="aktiv")||(insurance||[])[0]||{};
  const opName=(f.otherPartyName||"").trim().split(/\s+/);
  return {
    time:"", injured:!!f.injuries, dmgVehicles:false, dmgObjects:false, sig:{},
    A:{...euPartyEmpty(), holderFirst:name.length>1?name.slice(0,-1).join(" "):"", holderName:name[name.length-1]||"",
      holderContact:[member?.phone,member?.email].filter(Boolean).join(" · "),
      make:[av?.hersteller,av?.modell].filter(Boolean).join(" "), plate:av?.kennzeichen||"",
      insurer:ins.provider||"", policyNo:ins.nr||"", validFrom:ins.since||"", validTo:ins.until||"",
      kasko:ins.type?/kasko/i.test(ins.type):null},
    B:{...euPartyEmpty(), plate:f.otherPartyLicensePlate||"", insurer:f.otherPartyInsurance||"",
      holderFirst:opName.length>1?opName.slice(0,-1).join(" "):"", holderName:opName.length?opName[opName.length-1]:""},
  };
};
// Fingerabdruck dessen, was unterschrieben wurde — Änderungen danach machen die Unterschrift ungültig
const euStrHash = str => { let h=5381; for(let i=0;i<str.length;i++) h=((h<<5)+h+str.charCodeAt(i))|0; return (h>>>0).toString(36); };
const euHash = f => {
  const {sig,...d}=f.europeanReportData||{};
  const sketch=(f.photos||[]).find(p=>p.category==="eu_skizze");
  return euStrHash(JSON.stringify([d,f.accidentDate,f.accidentLocation,(f.witnesses||[]).map(w=>[w.name,w.address,w.phone]),sketch?euStrHash(sketch.dataUrl||sketch.url||""):""]));
};
const euSigState = (f, side) => {
  const s=(f.europeanReportData?.sig||{})[side];
  const img=(f.photos||[]).some(p=>p.category===EU_SIDE[side].sig);
  if(!s||!img) return "offen";
  return s.hash===euHash(f) ? "ok" : "veraltet";
};
const euComplete = f => !!f.europeanReportData && euSigState(f,"A")==="ok" && euSigState(f,"B")==="ok";
const EU_PAGES = ["Allgemein (1–5)","Fahrzeug A – du (6–9)","Fahrzeug B – Unfallgegner (6–9)","Unfallumstände (12)","Anstoßstelle & Schäden (10–11)","Skizze (13)","Bemerkungen & Unterschriften (14–15)"];

function EuReportEditor({ f, set, setEdit, onClose, onSkip, onPdf, pdfBusy }) {
  const [page,setPage] = useState(0);
  const [skColor,setSkColor] = useState("#111");
  const d=f.europeanReportData;
  const setD=patch=>set({europeanReportData:{...d,...patch}});
  const setP=(side,patch)=>setD({[side]:{...d[side],...patch}});
  const lbl={fontSize:12,fontWeight:700,color:C.muted,marginBottom:4,display:"block"};
  const inpS={padding:"9px 12px",fontSize:15,borderRadius:8,minWidth:0,maxWidth:"100%",display:"block",width:"100%",marginBottom:8};
  const grid2={display:"grid",gridTemplateColumns:"minmax(0,1fr) minmax(0,1fr)",gap:8};
  const box={background:C.card,border:`1px solid ${C.border}`,borderRadius:10,padding:"10px 12px",marginBottom:12};
  const h={fontSize:14,fontWeight:800,color:C.white,margin:"6px 0 8px"};
  const yn=(val,on)=>(
    <div style={{display:"flex",gap:6,marginBottom:10}}>
      {[[false,"nein"],[true,"ja"]].map(([b,l])=>(
        <button key={l} type="button" onClick={()=>on(b)} style={{flex:1,padding:"8px",borderRadius:8,fontSize:13,fontWeight:700,cursor:"pointer",
          background:val===b?`${C.blue}22`:C.card,color:val===b?C.white:C.muted,border:`1.5px solid ${val===b?C.blue:C.border}`}}>{l}</button>
      ))}
    </div>
  );
  const fld=(side,key,label,extra={})=>(
    <div style={{minWidth:0}}>
      <label style={lbl}>{label}</label>
      <input className="inp" maxLength={160} style={{...inpS,...(extra.type==="date"?{WebkitAppearance:"none",appearance:"none",minHeight:40}:{})}} type={extra.type}
        value={d[side][key]||""} onChange={e=>setP(side,{[key]:extra.upper?e.target.value.toUpperCase():e.target.value})}/>
    </div>
  );
  const sigOf=side=>(f.photos||[]).find(p=>p.category===EU_SIDE[side].sig);
  const setImage=(cat,dataUrl,extra)=>{
    if(!dataUrl){ setEdit(p=>p&&({...p,photos:(p.photos||[]).filter(x=>x.category!==cat),...(extra?extra(p,false):{})})); return; }
    const img=new Image();
    img.onload=()=>setEdit(p=>{
      if(!p) return p;
      const next={...p,photos:[...(p.photos||[]).filter(x=>x.category!==cat),{dataUrl,w:img.width,h:img.height,name:cat+".jpg",category:cat}]};
      return {...next,...(extra?extra(next,true):{})};
    });
    img.src=dataUrl;
  };
  const sign=(side,dataUrl)=>setImage(EU_SIDE[side].sig,dataUrl,(p,on)=>({europeanReportData:{...p.europeanReportData,
    sig:{...(p.europeanReportData.sig||{}),[side]:on?{at:new Date().toISOString(),hash:euHash(p)}:undefined}}}));

  const party=side=>{
    const P=d[side];
    return (
      <>
        <div style={h}>6. Versicherungsnehmer / Versicherter</div>
        <div style={grid2}>{fld(side,"holderName","Name")}{fld(side,"holderFirst","Vorname")}</div>
        {fld(side,"holderAddress","Anschrift")}
        <div style={grid2}>{fld(side,"holderZip","Postleitzahl")}{fld(side,"holderCountry","Land")}</div>
        {fld(side,"holderContact","Telefon oder E-Mail")}
        <div style={h}>7. Fahrzeug</div>
        {fld(side,"make","Marke, Typ")}
        <div style={grid2}>{fld(side,"plate","Amtl. Kennzeichen",{upper:true})}{fld(side,"regCountry","Land der Zulassung")}</div>
        {fld(side,"trailerPlate","Anhänger – Kennzeichen (falls vorhanden)",{upper:true})}
        <div style={h}>8. Versicherungsunternehmen</div>
        {fld(side,"insurer","Name")}
        <div style={grid2}>{fld(side,"policyNo","Vertragsnummer")}{fld(side,"greenCard","Nr. der Grünen Karte")}</div>
        <div style={grid2}>{fld(side,"validFrom","Gültig vom",{type:"date"})}{fld(side,"validTo","bis",{type:"date"})}</div>
        {fld(side,"agencyName","Geschäftsstelle (Büro oder Makler)")}
        {fld(side,"agencyAddress","Anschrift Geschäftsstelle")}
        {fld(side,"agencyContact","Telefon oder E-Mail Geschäftsstelle")}
        <label style={lbl}>Sind die Sachschäden am Fahrzeug aufgrund des Vertrags versichert?</label>
        {yn(P.kasko,b=>setP(side,{kasko:b}))}
        <div style={h}>9. Fahrer (siehe Führerschein)</div>
        <label style={{display:"flex",alignItems:"center",gap:8,fontSize:14,color:C.white,marginBottom:10}}>
          <input type="checkbox" checked={P.driverSame} onChange={e=>setP(side,{driverSame:e.target.checked})}/> Fahrer ist der Versicherungsnehmer
        </label>
        {!P.driverSame&&(
          <>
            <div style={grid2}>{fld(side,"driverName","Name")}{fld(side,"driverFirst","Vorname")}</div>
            {fld(side,"driverAddress","Anschrift")}
            <div style={grid2}>{fld(side,"driverCountry","Land")}{fld(side,"driverContact","Telefon oder E-Mail")}</div>
          </>
        )}
        <div style={grid2}>{fld(side,"driverBirth","Geburtsdatum",{type:"date"})}{fld(side,"licenseNo","Führerschein-Nr.")}</div>
        <div style={grid2}>{fld(side,"licenseClass","Klasse (A, B, …)")}{fld(side,"licenseValid","Gültig bis",{type:"date"})}</div>
      </>
    );
  };
  const toggleIn=(arr,v)=>arr.includes(v)?arr.filter(x=>x!==v):[...arr,v];

  const body=[
    <>
      <div style={{fontSize:13,color:C.muted,lineHeight:1.5,marginBottom:12}}>Gemeinsam mit dem Unfallgegner auf einem Handy ausfüllen. Am Ende unterschreiben beide — jede Seite bekommt das PDF. <b style={{color:C.white}}>Der Bericht ist kein Schuldanerkenntnis.</b></div>
      <div style={grid2}>
        <div style={{minWidth:0}}><label style={lbl}>1. Datum des Unfalls</label><input className="inp" type="date" style={{...inpS,WebkitAppearance:"none",appearance:"none",minHeight:40}} value={f.accidentDate} onChange={e=>set({accidentDate:e.target.value})}/></div>
        <div style={{minWidth:0}}><label style={lbl}>Zeit</label><input className="inp" type="time" style={{...inpS,WebkitAppearance:"none",appearance:"none",minHeight:40}} value={d.time} onChange={e=>setD({time:e.target.value})}/></div>
      </div>
      <label style={lbl}>2. PLZ / Ort</label>
      <input className="inp" style={inpS} placeholder="z.B. 53520 Nürburg, B258" value={f.accidentLocation} onChange={e=>set({accidentLocation:e.target.value})}/>
      <label style={lbl}>3. Verletzte, einschl. Leichtverletzte</label>
      {yn(d.injured,b=>{ setD({injured:b}); })}
      <label style={lbl}>4. Sachschäden an anderen Fahrzeugen als A und B</label>
      {yn(d.dmgVehicles,b=>setD({dmgVehicles:b}))}
      <label style={lbl}>… an anderen Gegenständen als Fahrzeugen</label>
      {yn(d.dmgObjects,b=>setD({dmgObjects:b}))}
      <label style={lbl}>5. Zeugen: Namen, Anschriften, Telefon</label>
      {(f.witnesses||[]).map((w,i)=>{
        const setW=patch=>set({witnesses:f.witnesses.map((x,j)=>j===i?{...x,...patch}:x)});
        return (
          <div key={i} style={{...box,position:"relative"}}>
            <button type="button" aria-label="Zeuge entfernen" onClick={()=>set({witnesses:f.witnesses.filter((_,j)=>j!==i)})}
              style={{position:"absolute",top:6,right:8,background:"none",border:"none",color:C.muted,fontSize:18,cursor:"pointer"}}>×</button>
            <input className="inp" style={inpS} placeholder="Vor- und Nachname" value={w.name||""} onChange={e=>setW({name:e.target.value})}/>
            <input className="inp" style={inpS} placeholder="Straße, PLZ, Ort" value={w.address||""} onChange={e=>setW({address:e.target.value})}/>
            <input className="inp" style={{...inpS,marginBottom:0}} type="tel" placeholder="Telefon (optional)" value={w.phone||""} onChange={e=>setW({phone:e.target.value})}/>
          </div>
        );
      })}
      {(f.witnesses||[]).length<10&&<button type="button" className="btn ghost" style={{width:"100%",padding:"9px",fontSize:14}} onClick={()=>set({witnesses:[...(f.witnesses||[]),{name:"",address:"",phone:""}]})}>+ Zeuge hinzufügen</button>}
    </>,
    party("A"),
    party("B"),
    <>
      <div style={{fontSize:13,color:C.muted,lineHeight:1.5,marginBottom:10}}>Zutreffendes für jedes Fahrzeug antippen.</div>
      <div style={{display:"grid",gridTemplateColumns:"44px minmax(0,1fr) 44px",gap:6,alignItems:"center",marginBottom:6}}>
        <div style={{textAlign:"center",fontWeight:800,color:EU_SIDE.A.color}}>A</div><div/>
        <div style={{textAlign:"center",fontWeight:800,color:EU_SIDE.B.color}}>B</div>
        {EU_CIRCUMSTANCES.map((t,i)=>{
          const n=i+1, tog=side=>(
            <button type="button" aria-label={`${side} ${n}`} onClick={()=>setP(side,{circ:toggleIn(d[side].circ,n)})}
              style={{height:36,borderRadius:8,cursor:"pointer",fontWeight:800,fontSize:15,
                background:d[side].circ.includes(n)?EU_SIDE[side].color:C.card,color:d[side].circ.includes(n)?"#fff":C.muted,
                border:`1.5px solid ${d[side].circ.includes(n)?EU_SIDE[side].color:C.border}`}}>{d[side].circ.includes(n)?"✕":n}</button>
          );
          return [<React.Fragment key={n}>{tog("A")}<div style={{fontSize:12.5,color:C.white,lineHeight:1.35}}>{t}</div>{tog("B")}</React.Fragment>];
        })}
        <div style={{textAlign:"center",fontWeight:800,color:C.white}}>{d.A.circ.length}</div>
        <div style={{fontSize:12,color:C.muted,textAlign:"center"}}>Anzahl angekreuzter Felder</div>
        <div style={{textAlign:"center",fontWeight:800,color:C.white}}>{d.B.circ.length}</div>
      </div>
    </>,
    <>
      {["A","B"].map(side=>(
        <div key={side} style={{...box,borderColor:EU_SIDE[side].color+"88"}}>
          <div style={{...h,marginTop:0,color:EU_SIDE[side].color}}>Fahrzeug {side}{d[side].plate?" · "+d[side].plate:""}</div>
          <label style={lbl}>10. Ursprüngliche Anstoßstelle (Front oben)</label>
          <div style={{display:"grid",gridTemplateColumns:"repeat(3,52px)",gap:4,justifyContent:"center",marginBottom:10}}>
            {EU_IMPACT.map((z,i)=>z?(
              <button key={z[0]} type="button" title={z[1]} aria-label={z[1]} onClick={()=>setP(side,{impact:toggleIn(d[side].impact,z[0])})}
                style={{height:44,borderRadius:8,fontSize:20,cursor:"pointer",
                  background:d[side].impact.includes(z[0])?EU_SIDE[side].color:C.card,color:d[side].impact.includes(z[0])?"#fff":C.muted,
                  border:`1.5px solid ${d[side].impact.includes(z[0])?EU_SIDE[side].color:C.border}`}}>{z[2]}</button>
            ):(
              <div key={i} style={{height:44,borderRadius:"14px 14px 8px 8px",background:C.border,display:"flex",alignItems:"center",justifyContent:"center",fontSize:20}}>🚗</div>
            ))}
          </div>
          <div style={{fontSize:12,color:C.muted,textAlign:"center",marginBottom:8}}>{d[side].impact.map(x=>EU_IMPACT_LABEL[x]).join(", ")||"nichts markiert"}</div>
          <label style={lbl}>11. Sichtbare Schäden am Fahrzeug {side}</label>
          <textarea className="inp" rows={2} maxLength={600} style={inpS} value={d[side].damage} onChange={e=>setP(side,{damage:e.target.value})}/>
        </div>
      ))}
    </>,
    <>
      <div style={{fontSize:13,color:C.muted,lineHeight:1.5,marginBottom:10}}>Skizze zum Zeitpunkt des Aufpralls: 1. Verlauf der Fahrspuren · 2. Fahrtrichtung von A und B (Pfeile) · 3. Position beim Aufprall · 4. Verkehrszeichen · 5. Straßennamen</div>
      <div style={{display:"flex",gap:6,marginBottom:8}}>
        {[["#111","Straße"],[EU_SIDE.A.color,"Fahrzeug A"],[EU_SIDE.B.color,"Fahrzeug B"]].map(([c,l])=>(
          <button key={c} type="button" onClick={()=>setSkColor(c)} style={{flex:1,padding:"8px 4px",borderRadius:8,fontSize:12,fontWeight:700,cursor:"pointer",
            background:skColor===c?c:C.card,color:skColor===c?"#fff":C.muted,border:`1.5px solid ${skColor===c?c:C.border}`}}>{l}</button>
        ))}
      </div>
      <SignaturePad height={300} lineWidth={5} color={skColor} clearLabel="Skizze löschen"
        initial={(f.photos||[]).find(p=>p.category==="eu_skizze")?.dataUrl||null}
        onChange={url=>setImage("eu_skizze",url)}/>
    </>,
    <>
      {["A","B"].map(side=>(
        <div key={side}>
          <label style={{...lbl,color:EU_SIDE[side].color}}>14. Bemerkungen Fahrer {side}</label>
          <textarea className="inp" rows={2} maxLength={600} style={inpS} value={d[side].remarks} onChange={e=>setP(side,{remarks:e.target.value})}/>
        </div>
      ))}
      <div style={{...box,fontSize:12.5,color:C.white,lineHeight:1.5}}>
        <b>15. Unterschrift beider Fahrer.</b> Stellt keine Anerkennung der Haftung dar, sondern eine Feststellung der Identität und der Umstände, die der Beschleunigung der Regulierung dient. Vor dem Unterschreiben alles gemeinsam prüfen — Änderungen danach machen die Unterschriften ungültig.
      </div>
      {["A","B"].map(side=>{
        const st=euSigState(f,side), img=sigOf(side);
        return (
          <div key={side} style={{marginBottom:12}}>
            <label style={{...lbl,color:EU_SIDE[side].color}}>Unterschrift Fahrer {side}{side==="B"&&d.B.holderName?" ("+[d.B.holderFirst,d.B.holderName].filter(Boolean).join(" ")+")":""}</label>
            {st==="ok"?(
              <div>
                <img src={img.dataUrl||img.url} alt="" style={{width:"100%",maxHeight:120,objectFit:"contain",background:"#fff",borderRadius:8,display:"block"}}/>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginTop:4}}>
                  <span style={{fontSize:12,color:C.green}}>✓ unterschrieben</span>
                  <button type="button" onClick={()=>sign(side,null)} style={{background:"none",border:"none",color:"#8b8d90",fontSize:12,textDecoration:"underline",cursor:"pointer"}}>Neu unterschreiben</button>
                </div>
              </div>
            ):(
              <>
                {st==="veraltet"&&<div style={{fontSize:12,color:C.amber,marginBottom:6}}>Angaben wurden nach der Unterschrift geändert — bitte neu unterschreiben.</div>}
                <SignaturePad key={side+st} onChange={url=>url&&sign(side,url)}/>
              </>
            )}
          </div>
        );
      })}
      {euComplete(f)
        ? <button type="button" className="btn ghost" style={{width:"100%",padding:"10px",fontSize:14,marginBottom:6}} disabled={pdfBusy} onClick={onPdf}>{pdfBusy?"PDF wird erstellt…":"📤 Unfallbericht als PDF teilen (Exemplar für B)"}</button>
        : <div style={{fontSize:12,color:C.muted,marginBottom:6}}>Sobald beide unterschrieben haben, kannst du dem Unfallgegner sein Exemplar als PDF schicken.</div>}
    </>,
  ][page];

  const last=page===EU_PAGES.length-1;
  return (
    <div className="overlay">
      <div className="sheet legal-wizard" style={{paddingBottom:0}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8}}>
          <div style={{fontSize:12,fontWeight:700,color:C.muted}}>📝 Europäischer Unfallbericht · {page+1} von {EU_PAGES.length}</div>
          <button aria-label="Unfallbericht schließen" onClick={onClose}
            style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1}}>✕</button>
        </div>
        <div style={{display:"flex",gap:3,marginBottom:12}}>
          {EU_PAGES.map((t,i)=>(
            <button key={i} aria-label={t} onClick={()=>setPage(i)}
              style={{flex:1,height:4,borderRadius:2,border:"none",padding:0,cursor:"pointer",background:i<=page?C.blue:C.border}}/>
          ))}
        </div>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline",gap:8,marginBottom:10}}>
          <div style={{fontFamily:"'Inter',sans-serif",fontSize:20,fontWeight:800,color:C.white}}>{EU_PAGES[page]}</div>
          {onSkip&&<button type="button" onClick={onSkip} style={{background:"none",border:"none",color:C.muted,fontSize:12,textDecoration:"underline",cursor:"pointer",flexShrink:0,padding:0}}>Überspringen</button>}
        </div>
        {body}
        <div style={{position:"sticky",bottom:0,background:C.dark,margin:"14px -16px 0",padding:"12px 16px 16px",borderTop:`1px solid ${C.border}`,display:"flex",gap:8}}>
          {page>0&&<button type="button" className="btn ghost" style={{flex:1,padding:"12px",fontSize:15}} onClick={()=>{setPage(page-1);document.querySelector(".legal-wizard")?.scrollTo?.(0,0);}}>‹ Zurück</button>}
          {!last&&<button type="button" className="btn" style={{flex:2,padding:"12px",fontSize:15}} onClick={()=>{setPage(page+1);document.querySelector(".legal-wizard")?.scrollTo?.(0,0);}}>Weiter →</button>}
          {last&&<button type="button" className="btn" style={{flex:2,padding:"12px",fontSize:15}} onClick={onClose}>{euComplete(f)?"Fertig ✓":"Speichern & zurück"}</button>}
        </div>
      </div>
    </div>
  );
}

// PDF-Seiten des Unfallberichts — werden an die Unfallmappe angehängt oder als
// eigenes PDF (Exemplar für den Unfallgegner) erzeugt.
const addEuReportPages = (doc, c, pdfPhotos, newPage=true) => {
  const d=c.europeanReportData; if(!d) return;
  const W=210, M=12, CW=W-2*M; let y;
  const dark=[22,22,24], gray=[110,112,116], black=[20,20,22];
  const fmt = v => { if(!v) return ""; if(/^\d{4}-\d{2}-\d{2}$/.test(v)){ const x=new Date(v); return isNaN(x)?v:x.toLocaleDateString("de-DE"); } return String(v); };
  const ensure = hh => { if(y+hh>284){ doc.addPage(); y=M+4; } };
  if(newPage) doc.addPage();
  doc.setFillColor(...dark); doc.rect(0,0,W,22,"F");
  doc.setFont("helvetica","bold"); doc.setFontSize(15); doc.setTextColor(255,255,255);
  doc.text("Europäischer Unfallbericht",M,11);
  doc.setFont("helvetica","normal"); doc.setFontSize(8); doc.setTextColor(200,200,205);
  doc.text("Digital erfasst mit QAR.Gallery · Nummerierung entspricht dem Europäischen Unfallbericht",M,17);
  y=29;
  const kv=(x,w,k,v)=>{ // Label + Wert in einer Spalte, gibt Höhe zurück
    const lines=doc.splitTextToSize(String(v||"–"),w);
    doc.setFont("helvetica","normal"); doc.setFontSize(6.5); doc.setTextColor(...gray); doc.text(k,x,y);
    doc.setFontSize(8.5); doc.setTextColor(...black); doc.text(lines,x,y+3.4);
    return 3.4+lines.length*3.6+1.2;
  };
  const head=(x,w,t,rgb=dark)=>{ doc.setFont("helvetica","bold"); doc.setFontSize(8.5); doc.setTextColor(...rgb); doc.text(t,x,y); doc.setDrawColor(...rgb); doc.setLineWidth(.3); doc.line(x,y+1,x+w,y+1); };
  const yn=b=>b===true?"ja":b===false?"nein":"–";
  // 1–5
  const c4=CW/4;
  let hh=Math.max(kv(M,c4-3,"1. Datum / Zeit",[fmt(c.accidentDate),d.time].filter(Boolean).join(" · ")), kv(M+c4,2*c4-3,"2. PLZ / Ort",c.accidentLocation), kv(M+3*c4,c4,"3. Verletzte",yn(d.injured)));
  y+=hh;
  const wit=(c.witnesses||[]).filter(w=>w.name).map(w=>[w.name,w.address,w.phone].filter(Boolean).join(", ")).join(" | ");
  hh=Math.max(kv(M,c4-3,"4. Sachschäden andere Fahrzeuge",yn(d.dmgVehicles)), kv(M+c4,c4-3,"… andere Gegenstände",yn(d.dmgObjects)), kv(M+2*c4,2*c4,"5. Zeugen",wit||"keine"));
  y+=hh+3;
  // 6–9 + 10/11/14 in zwei Spalten
  const colW=(CW-6)/2, top=y; let yEnd=y;
  ["A","B"].forEach((side,si)=>{
    const P=d[side], x=M+si*(colW+6), rgb=EU_SIDE[side].rgb; y=top;
    doc.setFillColor(...rgb); doc.rect(x,y-4,colW,6,"F");
    doc.setFont("helvetica","bold"); doc.setFontSize(9.5); doc.setTextColor(255,255,255); doc.text(`FAHRZEUG ${side}`,x+2,y);
    y+=6;
    const half=(colW-3)/2;
    const pair=(k1,v1,k2,v2)=>{ y+=Math.max(kv(x,half,k1,v1),kv(x+half+3,half,k2,v2)); };
    const one=(k,v)=>{ y+=kv(x,colW,k,v); };
    head(x,colW,"6. Versicherungsnehmer/Versicherter",rgb); y+=4.5;
    pair("Name",P.holderName,"Vorname",P.holderFirst);
    one("Anschrift",[P.holderAddress,[P.holderZip,P.holderCountry].filter(Boolean).join(" ")].filter(Boolean).join(", "));
    one("Telefon oder E-Mail",P.holderContact);
    head(x,colW,"7. Fahrzeug",rgb); y+=4.5;
    pair("Marke, Typ",P.make,"Amtl. Kennzeichen / Land",[P.plate,P.regCountry].filter(Boolean).join(" / "));
    if(P.trailerPlate) one("Anhänger – Kennzeichen",P.trailerPlate);
    head(x,colW,"8. Versicherungsunternehmen",rgb); y+=4.5;
    pair("Name",P.insurer,"Vertragsnummer",P.policyNo);
    pair("Nr. der Grünen Karte",P.greenCard,"Gültig vom – bis",[fmt(P.validFrom),fmt(P.validTo)].filter(Boolean).join(" – "));
    one("Geschäftsstelle (Büro oder Makler)",[P.agencyName,P.agencyAddress,P.agencyContact].filter(Boolean).join(", "));
    one("Sachschäden am Fahrzeug aufgrund des Vertrags versichert?",yn(P.kasko));
    head(x,colW,"9. Fahrer",rgb); y+=4.5;
    if(P.driverSame) one("Fahrer","wie Versicherungsnehmer");
    else { pair("Name",P.driverName,"Vorname",P.driverFirst); one("Anschrift / Land",[P.driverAddress,P.driverCountry].filter(Boolean).join(", ")); one("Telefon oder E-Mail",P.driverContact); }
    pair("Geburtsdatum",fmt(P.driverBirth),"Führerschein-Nr.",P.licenseNo);
    pair("Klasse",P.licenseClass,"Gültig bis",fmt(P.licenseValid));
    head(x,colW,"10. Ursprüngliche Anstoßstelle",rgb); y+=3;
    // Fahrzeug von oben, markierte Anstoßstellen als Punkte
    const cx=x+14, cy=y+1, cw=12, ch=22;
    doc.setDrawColor(...gray); doc.setLineWidth(.3); doc.roundedRect(cx,cy,cw,ch,3,3,"S"); doc.line(cx+1,cy+6,cx+cw-1,cy+6);
    const pos={vl:[0,0],v:[.5,0],vr:[1,0],l:[0,.5],r:[1,.5],hl:[0,1],h:[.5,1],hr:[1,1]};
    doc.setFillColor(...rgb);
    (P.impact||[]).forEach(z=>{ const p=pos[z]; if(p) doc.circle(cx+p[0]*cw,cy+p[1]*ch,1.8,"F"); });
    doc.setFont("helvetica","normal"); doc.setFontSize(8.5); doc.setTextColor(...black);
    doc.text(doc.splitTextToSize((P.impact||[]).map(z=>EU_IMPACT_LABEL[z]).join(", ")||"–",colW-36),x+34,y+4);
    doc.setFontSize(6.5); doc.setTextColor(...gray); doc.text("Front",cx+cw/2,cy-1,{align:"center"});
    y+=ch+5;
    head(x,colW,"11. Sichtbare Schäden",rgb); y+=4.5; one("",P.damage);
    yEnd=Math.max(yEnd,y);
  });
  // 12 Unfallumstände
  doc.addPage(); y=M+4;
  doc.setFont("helvetica","bold"); doc.setFontSize(10); doc.setTextColor(...dark); doc.text("12. Unfallumstände",M,y); y+=6;
  const cA=M+4, cB=W-M-4, tx=M+14, tw=CW-28;
  doc.setFontSize(9); doc.setTextColor(...EU_SIDE.A.rgb); doc.text("A",cA,y,{align:"center"}); doc.setTextColor(...EU_SIDE.B.rgb); doc.text("B",cB,y,{align:"center"}); y+=3;
  EU_CIRCUMSTANCES.forEach((t,i)=>{
    const n=i+1, lines=doc.splitTextToSize(`${n}. ${t}`,tw), rh=Math.max(6,lines.length*3.8+2.2);
    doc.setDrawColor(200,200,205); doc.setLineWidth(.2); doc.line(M,y,W-M,y);
    [["A",cA],["B",cB]].forEach(([side,cx])=>{
      doc.setDrawColor(...gray); doc.rect(cx-2.2,y+1.2,4.4,4.4,"S");
      if(d[side].circ.includes(n)){ doc.setFont("helvetica","bold"); doc.setFontSize(9); doc.setTextColor(...EU_SIDE[side].rgb); doc.text("X",cx,y+4.7,{align:"center"}); }
    });
    doc.setFont("helvetica","normal"); doc.setFontSize(8.5); doc.setTextColor(...black); doc.text(lines,tx,y+4.3);
    y+=rh;
  });
  doc.line(M,y,W-M,y); y+=5;
  doc.setFont("helvetica","bold"); doc.setFontSize(9); doc.setTextColor(...black);
  doc.text(String(d.A.circ.length),cA,y,{align:"center"}); doc.text(String(d.B.circ.length),cB,y,{align:"center"});
  doc.setFont("helvetica","normal"); doc.setFontSize(8); doc.text("Anzahl der angekreuzten Felder",W/2,y,{align:"center"}); y+=8;
  // 13 Skizze
  const sk=pdfPhotos.find(p=>p.category==="eu_skizze");
  doc.setFont("helvetica","bold"); doc.setFontSize(10); doc.setTextColor(...dark); doc.text("13. Skizze des Unfalls zum Zeitpunkt des Aufpralls",M,y); y+=3;
  if(sk){ doc.setFont("helvetica","normal"); doc.setFontSize(7.5); doc.setTextColor(...gray); doc.text("Blau = Fahrzeug A · Orange = Fahrzeug B",W-M,y-3,{align:"right"}); const sc=Math.min(CW/sk.w,68/sk.h), w=sk.w*sc, h2=sk.h*sc; doc.setDrawColor(...gray); doc.rect(M,y,CW,h2+2,"S"); doc.addImage(sk.dataUrl,"JPEG",M+(CW-w)/2,y+1,w,h2); y+=h2+7; }
  else { doc.setFont("helvetica","normal"); doc.setFontSize(9); doc.setTextColor(...gray); y+=4; doc.text("Keine Skizze erstellt.",M,y); y+=6; }
  // 14 Bemerkungen
  ["A","B"].forEach(side=>{
    const lines=doc.splitTextToSize(d[side].remarks||"–",CW-30);
    ensure(lines.length*3.8+4);
    doc.setFont("helvetica","bold"); doc.setFontSize(8.5); doc.setTextColor(...EU_SIDE[side].rgb); doc.text(`14. Bemerkungen ${side}`,M,y);
    doc.setFont("helvetica","normal"); doc.setTextColor(...black); doc.text(lines,M+30,y); y+=lines.length*3.8+2.5;
  });
  y+=3;
  // 15 Unterschriften
  ensure(50);
  doc.setFont("helvetica","bold"); doc.setFontSize(10); doc.setTextColor(...dark); doc.text("15. Unterschrift der Fahrer",M,y); y+=4;
  doc.setFont("helvetica","normal"); doc.setFontSize(7.5); doc.setTextColor(...gray);
  doc.text(doc.splitTextToSize("Stellt keine Anerkennung der Haftung dar, sondern eine Feststellung der Identität und der Umstände, die der Beschleunigung der Regulierung dient.",CW),M,y); y+=8;
  const sw=(CW-6)/2, sy=y;
  ["A","B"].forEach((side,si)=>{
    const x=M+si*(sw+6), img=pdfPhotos.find(p=>p.category===EU_SIDE[side].sig), s=(d.sig||{})[side];
    doc.setDrawColor(...EU_SIDE[side].rgb); doc.setLineWidth(.4); doc.rect(x,sy,sw,32,"S");
    if(img){ const sc=Math.min((sw-4)/img.w,24/img.h); doc.addImage(img.dataUrl,"JPEG",x+2,sy+2,img.w*sc,img.h*sc); }
    doc.setFontSize(7.5); doc.setTextColor(...EU_SIDE[side].rgb);
    doc.text(`Fahrer ${side}${s?.at?" · unterschrieben "+new Date(s.at).toLocaleString("de-DE"):" · nicht unterschrieben"}`,x+2,sy+30);
  });
  y=sy+38;
};
const buildEuReportPdf = async c => {
  const jsPDF = await loadJsPdf();
  const doc = new jsPDF({unit:"mm",format:"a4"});
  const pdfPhotos = (await Promise.all((c.photos||[]).filter(p=>/^eu_/.test(p.category||"")).map(async ph=>{
    const img = ph.dataUrl ? ph : await remotePhotoForPdf(ph.url).catch(()=>null);
    return img ? {...img, category: ph.category} : null;
  }))).filter(Boolean);
  addEuReportPages(doc, c, pdfPhotos, false);
  const pages=doc.internal.getNumberOfPages();
  for(let i=1;i<=pages;i++){ doc.setPage(i); doc.setFontSize(7.5); doc.setTextColor(110,112,116); doc.text(`Seite ${i} / ${pages}`,198,291,{align:"right"}); }
  return doc;
};
const LEGAL_ROLE_LABEL = id => (LEGAL_OWN_ROLES.find(r=>r.id===id)||{}).label||id;

// Unfallfoto verkleinern: 1600px / JPEG 0.8 – Schäden bleiben gut erkennbar,
// die Unfallmappe bleibt trotzdem per Mail verschickbar.
const compressAccidentPhoto = file => new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onerror=reject;
  reader.onload=e=>{
    const img=new Image();
    img.onerror=reject;
    img.onload=()=>{
      const MAX=1600, sc=Math.min(1,MAX/img.width,MAX/img.height);
      const cv=document.createElement("canvas");
      cv.width=Math.round(img.width*sc); cv.height=Math.round(img.height*sc);
      const ctx=cv.getContext("2d");
      ctx.imageSmoothingEnabled=true; ctx.imageSmoothingQuality="high";
      ctx.drawImage(img,0,0,cv.width,cv.height);
      resolve({dataUrl:cv.toDataURL("image/jpeg",0.78),w:cv.width,h:cv.height,name:file.name||"Foto.jpg"});
    };
    img.src=e.target.result;
  };
  reader.readAsDataURL(file);
});

const loadJsPdf = async () => {
  if(window.jspdf?.jsPDF) return window.jspdf.jsPDF;
  await new Promise((res,rej)=>{
    const s=document.createElement("script");
    s.src="https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js";
    s.onload=res; s.onerror=()=>rej(new Error("PDF-Bibliothek konnte nicht geladen werden"));
    document.head.appendChild(s);
  });
  return window.jspdf.jsPDF;
};

// Unfallmappe als PDF: Fahrzeugdaten, Unfallangaben, Einwilligung, Fotos.
const buildLegalCasePdf = async (c, member) => {
  const jsPDF = await loadJsPdf();
  const doc = new jsPDF({unit:"mm",format:"a4"});
  const W=210, M=16, CW=W-2*M; let y=0;
  const dark=[22,22,24], red=[213,0,28], gray=[110,112,116], black=[20,20,22];
  const fmtDate = d => { if(!d) return "–"; const x=new Date(d); return isNaN(x)?d:x.toLocaleDateString("de-DE"); };
  const ensure = h => { if(y+h>280){ doc.addPage(); y=M; } };
  const section = title => {
    ensure(14); y+=4;
    doc.setFont("helvetica","bold"); doc.setFontSize(11); doc.setTextColor(...dark); doc.text(title,M,y);
    y+=2; doc.setDrawColor(...red); doc.setLineWidth(0.4); doc.line(M,y,W-M,y); y+=5;
  };
  const row = (k,v) => {
    if(v===undefined||v===null||v==="") return;
    const lines=doc.splitTextToSize(String(v),CW-48);
    ensure(lines.length*5+1);
    doc.setFont("helvetica","bold"); doc.setFontSize(9); doc.setTextColor(...gray); doc.text(k,M,y);
    doc.setFont("helvetica","normal"); doc.setFontSize(10); doc.setTextColor(...black); doc.text(lines,M+48,y);
    y+=lines.length*5+1;
  };
  const para = text => {
    const lines=doc.splitTextToSize(String(text||"–"),CW);
    doc.setFont("helvetica","normal"); doc.setFontSize(10); doc.setTextColor(...black);
    lines.forEach(l=>{ ensure(5); doc.text(l,M,y); y+=5; });
  };

  doc.setFillColor(...dark); doc.rect(0,0,W,26,"F");
  doc.setFont("helvetica","bold"); doc.setFontSize(17); doc.setTextColor(255,255,255); doc.text("Unfallmappe",M,13);
  doc.setFont("helvetica","normal"); doc.setFontSize(9); doc.setTextColor(200,200,205);
  doc.text("QAR.Gallery · Rechtliche Ersteinschätzung",M,20);
  doc.text("Erstellt: "+new Date().toLocaleString("de-DE"),W-M,20,{align:"right"});
  y=34;

  section("Fahrzeug");
  Object.entries(c.vehicleData||{}).forEach(([k,v])=>row(k,v));
  section("Mitglied / Kontakt");
  row("Name",member?.name); row("E-Mail",member?.email);
  row("Rückruf-Telefon",c.callbackPhone); row("Rückruf-Zeit",c.callbackPreferredTime);
  section("Unfall");
  row("Datum",fmtDate(c.accidentDate)); row("Ort",c.accidentLocation); row("Eigene Rolle",LEGAL_ROLE_LABEL(c.ownRole));
  row("Polizei vor Ort",c.policeInvolved?"Ja":"Nein"); if(c.policeInvolved) row("Aktenzeichen",c.policeReference);
  if(!c.policeInvolved) row("Europ. Unfallbericht",c.europeanReportData?(euComplete(c)?"Digital ausgefüllt, von beiden unterschrieben (siehe Anhang)":"Digital erfasst, nicht vollständig unterschrieben (siehe Anhang)"):c.europeanReport?"Ausgefüllt (Foto anbei)":"Nein");
  row("Verletzungen",c.injuries?"Ja":"Nein"); if(c.injuries) row("Verletzungen (Beschr.)",c.injuriesDescription);
  row("Fotos",(c.photos||[]).filter(legalUserPhoto).length+" angehängt");
  if(c.settlementChoice) row("Gewünschte Regulierung",SETTLEMENT_LABEL[c.settlementChoice]||c.settlementChoice);
  section("Unfallhergang"); para(c.description);
  if(c.otherPartyName||c.otherPartyLicensePlate||c.otherPartyInsurance){
    section("Unfallgegner");
    row("Name",c.otherPartyName); row("Kennzeichen",c.otherPartyLicensePlate); row("Versicherung",c.otherPartyInsurance);
  }
  const wit=(c.witnesses||[]).filter(w=>w.name||w.address||w.phone);
  if(wit.length){
    section(`Zeugen (${wit.length})`);
    wit.forEach((w,i)=>row(`Zeuge ${i+1}`,[w.name,w.address,w.phone].filter(Boolean).join(" · ")));
  }
  // Fotos vorab laden — die Unterschrift gehört in den Abschnitt Schuldanerkenntnis
  const pdfPhotos = (await Promise.all((c.photos||[]).map(async ph=>{
    const img = ph.dataUrl ? ph : await remotePhotoForPdf(ph.url).catch(()=>null);
    return img ? {...img, category: ph.category||"sonstiges"} : null;
  }))).filter(Boolean);
  const fa=c.faultAdmission;
  if(fa){
    section("Schuldanerkenntnis des Unfallgegners");
    if(fa.mode==="digital"){
      para(fa.text||"");
      row("Unterschrieben von",fa.name); row("Zeitpunkt",fa.signedAt?new Date(fa.signedAt).toLocaleString("de-DE"):"");
      const sig=pdfPhotos.find(p=>p.category==="unterschrift");
      if(sig){ const w=70, h=w*sig.h/sig.w; ensure(h+4); doc.addImage(sig.dataUrl,"JPEG",M,y,w,h); y+=h+4; }
    } else {
      para("Schriftliches Schuldanerkenntnis auf Papier — siehe Foto im Anhang.");
    }
  }
  if(c.notes){ section("Anmerkungen"); para(c.notes); }
  section("Einwilligung");
  para(`Erteilt am ${c.consentGivenAt?new Date(c.consentGivenAt).toLocaleString("de-DE"):"–"}:`);
  para(LEGAL_CONSENT_TEXT(LEGAL_CASE_PARTNER.name));
  y+=2; doc.setFontSize(8); doc.setTextColor(...gray);
  doc.splitTextToSize(LEGAL_CASE_PARTNER.disclosure,CW).forEach(l=>{ ensure(4); doc.text(l,M,y); y+=4; });

  // Fotos nach Kategorie (Gegner mit Kennzeichen zuerst), je Seite max. 2
  const ordered = LEGAL_PHOTO_ORDER.flatMap(cat=>pdfPhotos.filter(p=>p.category===cat && cat!=="unterschrift"));
  let onPage=2;
  ordered.forEach((ph,i,arr)=>{
    if(onPage>=2){ doc.addPage(); y=M; onPage=0; doc.setFont("helvetica","bold"); doc.setFontSize(11); doc.setTextColor(...dark); doc.text("Unfallfotos",M,y); y+=6; }
    const maxH=115, sc=Math.min(CW/ph.w, maxH/ph.h), w=ph.w*sc, h=ph.h*sc;
    doc.addImage(ph.dataUrl,"JPEG",M+(CW-w)/2,y,w,h);
    y+=h+3; doc.setFont("helvetica","normal"); doc.setFontSize(8); doc.setTextColor(...gray);
    doc.text(`Foto ${i+1} von ${arr.length} · ${LEGAL_PHOTO_LABEL[ph.category]||""}`,M,y); y+=9; onPage++;
  });
  if(c.europeanReportData) addEuReportPages(doc, c, pdfPhotos);

  const pages=doc.internal.getNumberOfPages();
  for(let i=1;i<=pages;i++){
    doc.setPage(i); doc.setFontSize(8); doc.setTextColor(...gray);
    doc.text(`Fall ${c.id} · ${(c.vehicleData||{}).Kennzeichen||""}`,M,291);
    doc.text(`Seite ${i} / ${pages}`,W-M,291,{align:"right"});
  }
  return doc;
};
// Fotos gespeicherter Fälle kommen als kurzlebige signierte URL vom Server.
const remotePhotoForPdf = async url => {
  const blob = await (await fetch(url)).blob();
  const dataUrl = await new Promise((res,rej)=>{ const r=new FileReader(); r.onload=()=>res(r.result); r.onerror=rej; r.readAsDataURL(blob); });
  const {w,h} = await new Promise((res,rej)=>{ const im=new Image(); im.onload=()=>res({w:im.width,h:im.height}); im.onerror=rej; im.src=dataUrl; });
  return {dataUrl,w,h};
};

// ── Server: Edge Function "accident-report" (Daten liegen gesperrt in Supabase,
// Zugriff nur mit dem Fall-Token, das ausschließlich auf diesem Gerät liegt) ──
const LEGAL_REFS_KEY = "pcn_accident_reports_v1";
const LEGAL_CONSENT_TEXT = name => `Ich willige ausdrücklich ein, dass meine Angaben zu diesem Unfall einschließlich der Angaben zu Verletzungen (Gesundheitsdaten, Art. 9 DSGVO), der Angaben zum Unfallgegner und der Fotos gespeichert und an ${name} als unabhängigen Kooperationspartner zur rechtlichen Ersteinschätzung übermittelt werden. Die Einwilligung ist freiwillig und kann jederzeit mit Wirkung für die Zukunft widerrufen werden (Fall löschen).`;
const accidentApi = async body => {
  const base=(window.PCN_CONFIG||{}).supabaseUrl, key=(window.PCN_CONFIG||{}).supabaseKey;
  if(!base) throw new Error("Server nicht konfiguriert");
  const r = await fetch(base+"/functions/v1/accident-report",{method:"POST",
    headers:{"Content-Type":"application/json",apikey:key,Authorization:"Bearer "+key},body:JSON.stringify(body)});
  const d = await r.json().catch(()=>({}));
  if(!r.ok) throw new Error(d.error||"Server nicht erreichbar");
  return d;
};
const newCaseToken = () => {
  const b=new Uint8Array(32); crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
};
// Sitzungs-Token der Anmeldung (pcn-secure) — ordnet Fälle dem Mitgliedskonto zu
const legalSt = () => { try { return JSON.parse(store.getItem("pcn_session")||"null")?.st || null; } catch { return null; } };
// Entwurf des Unfall-Ablaufs auf dem Gerät (IndexedDB, weil Fotos/Unterschriften
// für localStorage zu groß sind). Ein Entwurf pro Mitglied; bleibt bis zum
// erfolgreichen Absenden oder bis er verworfen wird.
const legalDraftKey = memberId => "legal_draft:"+memberId;
const draftStore = async (mode, fn) => {
  const db = await new Promise((res,rej)=>{ const r=indexedDB.open("pcn_drafts",1); r.onupgradeneeded=()=>r.result.createObjectStore("d"); r.onsuccess=()=>res(r.result); r.onerror=()=>rej(r.error); });
  return new Promise((res,rej)=>{ const tx=db.transaction("d",mode); const req=fn(tx.objectStore("d")); tx.oncomplete=()=>{ db.close(); res(req.result); }; tx.onerror=()=>{ db.close(); rej(tx.error); }; });
};
const draftGet = k => draftStore("readonly", s=>s.get(k)).catch(()=>null);
const draftSet = (k,v) => draftStore("readwrite", s=>s.put(v,k)).catch(()=>{});
const draftDel = k => draftStore("readwrite", s=>s.delete(k)).catch(()=>{});
const loadLegalRefs = () => { try { return JSON.parse(store.getItem(LEGAL_REFS_KEY)||"[]"); } catch { return []; } };
const saveLegalRefs = refs => store.setItem(LEGAL_REFS_KEY, JSON.stringify(refs));
const caseFromServer = (ref, d) => {
  const r=d.report||{}, op=r.other_party||{};
  const lawyer=(d.dispatches||[]).find(x=>x.recipient_type==="lawyer")||{};
  return {
    id:r.id, serverId:r.id, vehicleId:r.vehicle_id||ref.vehicleId, vehicleData:r.vehicle_data||{},
    accidentDate:r.accident_date||"", accidentLocation:r.accident_location||"", ownRole:r.own_role,
    description:r.description||"", policeInvolved:!!r.police_involved, policeReference:r.police_reference||"",
    injuries:!!r.injuries, injuriesDescription:r.injuries_description||"",
    otherPartyName:op.name||"", otherPartyLicensePlate:op.licensePlate||"", otherPartyInsurance:op.insurance||"",
    callbackPhone:r.callback_phone||"", callbackPreferredTime:r.callback_preferred_time||"", notes:r.notes||"",
    photos:(d.photos||[]).map((url,i)=>({url, category:(r.photo_categories||[])[i]||"sonstiges"})).filter(p=>p.url),
    witnesses:r.witnesses||[], settlementChoice:r.settlement_choice||null, europeanReport:!!r.european_report, europeanReportData:r.european_report_data||null, faultAdmission:r.fault_admission||null,
    consentGivenAt:r.consent_given_at, createdAt:r.created_at,
    status:"server", dispatchStatus:lawyer.status||"queued", dispatchSentAt:lawyer.sent_at||null,
  };
};
const legalStatusText = c =>
  c.status==="demo" ? "Demo – nicht übermittelt" :
  c.status==="error" ? "Noch nicht gespeichert – bitte erneut senden" :
  c.dispatchStatus==="sent" ? `An ${LEGAL_CASE_PARTNER.name} übermittelt${c.dispatchSentAt?" am "+new Date(c.dispatchSentAt).toLocaleDateString("de-DE"):""}` :
  c.dispatchStatus==="failed" ? "Übermittlung fehlgeschlagen – wird erneut versucht" :
  `Sicher gespeichert · Weiterleitung an ${LEGAL_CASE_PARTNER.name} vorgemerkt`;

const legalCasePdfName = c => `Unfallmappe_${((c.vehicleData||{}).Kennzeichen||"Fahrzeug").replace(/[^A-Za-z0-9]+/g,"-")}_${c.accidentDate||""}.pdf`;

// ── Mängel & Feststellungen am eigenen Fahrzeug ──
// Gespeichert über pcn-secure (Tabelle vehicle_findings, nur Eigentümer).
const FINDING_CATS = [
  {id:"lack",      icon:"🎨", label:"Lack / Kratzer",   hint:"z.B. Kratzer Heckklappe"},
  {id:"delle",     icon:"🔨", label:"Delle / Beule",    hint:"z.B. Parkdelle Tür rechts"},
  {id:"felge",     icon:"⭕", label:"Felge / Bordstein",hint:"z.B. Bordsteinschramme Felge vorne links"},
  {id:"reifen",    icon:"🛞", label:"Reifen",           hint:"z.B. Profil vorne 3 mm, Reifenwechsel fällig"},
  {id:"glas",      icon:"🪟", label:"Glas / Scheibe",   hint:"z.B. Steinschlag Frontscheibe"},
  {id:"innenraum", icon:"💺", label:"Innenraum",        hint:"z.B. Riss Fahrersitz Wange"},
  {id:"technik",   icon:"⚙️", label:"Technik",          hint:"z.B. Ölverlust, Geräusch beim Bremsen"},
  {id:"sonstiges", icon:"📝", label:"Sonstiges",        hint:"Was ist dir aufgefallen?"},
];
const FINDING_CAT = Object.fromEntries(FINDING_CATS.map(c=>[c.id,c]));
const FINDING_POSITIONS = ["vorne links","vorne","vorne rechts","links","rechts","hinten links","hinten","hinten rechts","Dach","Innenraum","Motorraum","Unterboden"];
const FINDING_STATUS = {
  offen:      {label:"Offen",      color:"#e5484d"},
  beobachten: {label:"Beobachten", color:"#f5a524"},
  behoben:    {label:"Behoben",    color:"#30a46c"},
};
const findingEmpty = () => ({category:"lack",title:"",position:"",description:"",foundAt:new Date().toISOString().slice(0,10),km:"",status:"offen",fixedAt:"",fixNote:"",cost:"",photos:[],videos:[]});
// Fotos klein halten (max. 4 je Eintrag, ca. 100–200 KB)
const compressFindingPhoto = file => compressAccidentPhoto(file).then(p=>new Promise((res,rej)=>{
  const img=new Image(); img.onerror=rej;
  img.onload=()=>{ const sc=Math.min(1,1000/img.width,1000/img.height), cv=document.createElement("canvas");
    cv.width=Math.round(img.width*sc); cv.height=Math.round(img.height*sc);
    cv.getContext("2d").drawImage(img,0,0,cv.width,cv.height); res(cv.toDataURL("image/jpeg",0.72)); };
  img.src=p.dataUrl;
}));

// Video direkt in den gesperrten Speicher hochladen (signierte Upload-URL
// von pcn-secure) — mit Fortschritt, gleiches Format wie supabase-js.
const uploadFindingVideo = (signedUrl, file, onProgress) => new Promise((resolve,reject)=>{
  const key=(window.PCN_CONFIG||{}).supabaseKey;
  const fd=new FormData(); fd.append("cacheControl","3600"); fd.append("",file);
  const xhr=new XMLHttpRequest();
  xhr.open("PUT", signedUrl);
  if(key){ xhr.setRequestHeader("apikey",key); xhr.setRequestHeader("Authorization","Bearer "+key); }
  xhr.setRequestHeader("x-upsert","false");
  xhr.upload.onprogress=e=>{ if(e.lengthComputable) onProgress?.(Math.round(e.loaded/e.total*100)); };
  xhr.onload=()=> xhr.status>=200&&xhr.status<300 ? resolve() : reject(new Error("Upload fehlgeschlagen ("+xhr.status+")"));
  xhr.onerror=()=>reject(new Error("Upload fehlgeschlagen — Verbindung prüfen"));
  xhr.send(fd);
});
const FINDING_MAX_VIDEOS = 2, FINDING_MAX_VIDEO_MB = 50;
// Freigabe-Text — muss wörtlich dem Server (repair-briefing, approvalText) entsprechen,
// dort wird er beim Freigeben eingefroren. Formulierung mit debug Rechtsanwälte abstimmen.
const eurDE = n => Number(n).toLocaleString("de-DE",{style:"currency",currency:"EUR"});
const APPROVAL_TEXT = (workshop, title, limit) =>
  `Ich beauftrage ${workshop} kostenpflichtig mit folgender Leistung: ${title}. Kostenrahmen bis maximal ${eurDE(limit)} inkl. MwSt. Darüber hinausgehende Kosten nur nach erneuter Freigabe.`;
const APPROVAL_NOTICE = "Der Vertrag kommt direkt zwischen dir und der Werkstatt zustande. QAR.Gallery übermittelt und dokumentiert deine Freigabe nur.";
const DIALOG_NOTICE = "Nachrichten dienen der Klärung. Verbindlich beauftragt wird nur über „Kostenpflichtig freigeben“.";
// Reparatur-Briefing: Link-Token liegt nur auf diesem Gerät (Server kennt den Hash)
const BRIEFING_TOKENS_KEY = "pcn_briefing_tokens_v1";
const briefingTokens = () => { try { return JSON.parse(store.getItem(BRIEFING_TOKENS_KEY)||"{}"); } catch { return {}; } };
const briefingLink = (id, token) => `${location.origin}/pcn/briefing.html#b=${id}.${token}`;

// Vorerst ausgeblendet (Entscheidung 13.10.2026) — Code bleibt für später erhalten.
const VOICE_ENABLED = false;
// ── Sprachsteuerung (Stufe 1): Navigation + Diktat ins aktive Feld ──
// Spracherkennung des Browsers (Chrome/Android: Google, Safari: Apple).
// Kein KI-Dienst. Sprache füllt nur aus bzw. navigiert — Speichern, Senden,
// Löschen und Unterschreiben bleiben immer ein bewusster Tipp.
const SpeechRec = typeof window!=="undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
const VOICE_OK_KEY = "pcn_voice_ok_v1";
const VOICE_HELP = [
  ["Navigation", ["„Startseite“, „Events“, „Community“, „Nachrichten“, „Profil“","„QR scannen“","„Öffne den 964“ – Fahrzeugakte öffnen","„Zurück“"]],
  ["Fahrzeug", ["„Neues Fahrzeug“","„Unfall melden“ (auch „Unfall mit dem 964“)","„Pannenhilfe“ / „Notfall“","„Mangel erfassen“ / „Kratzer melden“","„Logbuch-Eintrag“","„Reparatur-Briefing“"]],
  ["Diktieren", ["Erst ins Feld tippen, dann Mikrofon: Gesagtes wird eingefügt","„Punkt“, „Komma“, „Fragezeichen“, „neue Zeile“","Kennzeichen: „K Bindestrich AB 1234“ → K-AB 1234"]],
];
const voiceNorm = t => String(t||"").toLowerCase().replace(/[.,!?;:]/g," ").replace(/\s+/g," ").trim();
// Befehl erkennen (rein, ohne Seiteneffekte — testbar)
const parseVoiceCommand = (text, vehicles) => {
  const t = " "+voiceNorm(text)+" ";
  const has = re => re.test(t);
  // Fahrzeug im Satz finden (Modell, Hersteller-Modell, Kennzeichen)
  let vehicle = null, best = 0;
  (vehicles||[]).forEach(v=>{
    const words = [v.modell, v.hersteller&&v.modell?v.hersteller+" "+v.modell:null].filter(Boolean).map(voiceNorm);
    const tokens = voiceNorm(v.modell||"").split(" ").filter(w=>w.length>=2);
    const plate = (v.kennzeichen||"").toLowerCase().replace(/[^a-z0-9]/g,"");
    let score = 0;
    words.forEach(w=>{ if(w && t.includes(" "+w+" ")) score = Math.max(score, 10+w.length); });
    tokens.forEach(w=>{ if(t.includes(" "+w+" ")) score = Math.max(score, w.length + (/\d/.test(w)?5:0)); });
    if(plate && plate.length>=4 && t.replace(/[^a-z0-9]/g,"").includes(plate)) score = Math.max(score, 30);
    if(score>best){ best=score; vehicle=v; }
  });
  if(has(/ (hilfe|was kann ich sagen|befehle) /)) return {type:"help"};
  if(has(/ (unfall|unfallbericht|crash|zusammenstoß) /)) return {type:"accident", vehicle};
  if(has(/ (pannenhilfe|panne|abschleppen|adac|avd|notfall|notfallprofil) /)) return {type:"emergency", vehicle};
  if(has(/ (briefing|reparaturbriefing|reparatur briefing|an (die )?werkstatt) /)) return {type:"briefing", vehicle};
  if(has(/ (mangel|mängel|kratzer|delle|beule|schramme|steinschlag|feststellung|bordstein) /)) return {type:"finding", vehicle};
  if(has(/ (logbuch|service eintrag|serviceeintrag|wartung eintragen) /)) return {type:"logbook", vehicle};
  if(has(/ (neues|neuen|weiteres) (fahrzeug|auto) | fahrzeug (anlegen|hinzufügen) | auto (anlegen|hinzufügen) /)) return {type:"addVehicle"};
  if(has(/ (scannen|scanner|qr code|qr-code|qr) /)) return {type:"scan"};
  if(has(/ (zurück|schließen|zur übersicht) /)) return {type:"back"};
  if(has(/ (event|events|termine|termin|veranstaltung|veranstaltungen|ausfahrt|ausfahrten) /)) return {type:"tab", tab:"events"};
  if(has(/ (community|mitglieder|club mitglieder) /)) return {type:"tab", tab:"community"};
  if(has(/ (nachricht|nachrichten|chat|chats|postfach) /)) return {type:"tab", tab:"messages"};
  if(has(/ (profil|einstellungen|mein konto|punkte|punktestand) /)) return {type:"tab", tab:"profile"};
  if(vehicle && best>=3) return {type:"openVehicle", vehicle};
  if(has(/ (start|startseite|home|übersicht|dashboard|news|neuigkeiten|meine fahrzeuge|garage|fahrzeuge) /)) return {type:"tab", tab:"dashboard"};
  return {type:"unknown"};
};
// Diktat: Satzzeichen-Wörter umsetzen, Kennzeichen normalisieren
const voiceDictation = (text, el) => {
  let out = String(text||"").trim()
    .replace(/\s*\b(neue zeile|neuer absatz)\b\s*/gi, el?.tagName==="TEXTAREA" ? "\n" : " ")
    .replace(/\s*\bpunkt\b/gi, ".").replace(/\s*\bkomma\b/gi, ",")
    .replace(/\s*\bfragezeichen\b/gi, "?").replace(/\s*\bausrufezeichen\b/gi, "!")
    .replace(/\s*\bdoppelpunkt\b/gi, ":")
    .replace(/([.!?]\s+)([a-zäöü])/g, (m,p1,p2)=>p1+p2.toUpperCase());
  const ph = (el?.placeholder||"")+" "+(el?.getAttribute?.("aria-label")||"");
  if(/kennzeichen|K-AB/i.test(ph) || el?.dataset?.voice==="plate"){
    out = out.toUpperCase().replace(/\s*(BINDESTRICH|STRICH|MINUS)\s*/g, "-").replace(/\s*-\s*/g, "-").replace(/\s+/g, " ");
  }
  return out;
};
const voiceInsert = (el, text) => {
  const proto = el.tagName==="TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
  const v = el.value||"";
  let start = el.selectionStart ?? v.length, end = el.selectionEnd ?? v.length;
  if(start==null){ start=v.length; end=v.length; }
  const before = v.slice(0,start), after = v.slice(end);
  const sep = before && !/[\s\n-]$/.test(before) && !/^[.,!?:]/.test(text) ? " " : "";
  let ins = text;
  if(!before.trim() || /[.!?]\s*$/.test(before)) ins = ins.charAt(0).toUpperCase()+ins.slice(1);
  const nv = before + sep + ins + after;
  const max = Number(el.getAttribute("maxlength")) || 0;
  setter.call(el, max>0 ? nv.slice(0,max) : nv);
  el.dispatchEvent(new Event("input", {bubbles:true}));
  const pos = (before+sep+ins).length;
  try { el.setSelectionRange(pos,pos); } catch {}
};
const voiceTarget = el => {
  if(!el) return null;
  if(el.tagName==="TEXTAREA") return el;
  if(el.tagName==="INPUT" && ["text","search","tel","email","url",""].includes((el.getAttribute("type")||"").toLowerCase())) return el;
  return null;
};

function VoiceControl({ onCommand, bottom=76, toast }) {
  const [listening, setListening] = useState(false);
  const [text, setText] = useState("");
  const [askConsent, setAskConsent] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const recRef = useRef(null);
  const targetRef = useRef(null);
  const finalRef = useRef("");
  if(!SpeechRec) return null;

  const start = () => {
    let ok = false; try { ok = localStorage.getItem(VOICE_OK_KEY)==="1"; } catch {}
    if(!ok){ setAskConsent(true); return; }
    const rec = new SpeechRec();
    rec.lang = "de-DE"; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
    finalRef.current = ""; setText("");
    rec.onresult = e => {
      let interim = "", fin = "";
      for(let i=0;i<e.results.length;i++){ const r=e.results[i]; if(r.isFinal) fin += r[0].transcript; else interim += r[0].transcript; }
      finalRef.current = fin || finalRef.current;
      setText(fin || interim);
    };
    rec.onerror = e => {
      if(e.error==="not-allowed"||e.error==="service-not-allowed") toast?.("Mikrofon-Zugriff ist blockiert — bitte in den Browser-Einstellungen erlauben","err");
      else if(e.error==="no-speech") toast?.("Nichts gehört — bitte nochmal");
      else if(e.error!=="aborted") toast?.("Spracherkennung nicht verfügbar ("+e.error+")","err");
    };
    rec.onend = () => {
      setListening(false); recRef.current = null;
      const said = (finalRef.current||"").trim();
      if(!said) return;
      const el = targetRef.current;
      if(el && document.body.contains(el)){
        voiceInsert(el, voiceDictation(said, el)); el.focus?.();
      } else {
        const r = onCommand(said);
        if(r==="help") setShowHelp(true);
      }
      setTimeout(()=>setText(""), 1500);
    };
    recRef.current = rec;
    try { rec.start(); setListening(true); } catch { setListening(false); }
  };
  const stop = () => { try { recRef.current?.stop(); } catch {} };

  return (
    <>
      {(listening||text)&&(
        <div className="voice-panel" style={{position:"fixed",right:12,left:12,bottom:bottom+64,zIndex:1200,background:C.dark,border:`1px solid ${listening?C.red:C.border}`,borderRadius:14,padding:"10px 14px",boxShadow:"0 8px 30px rgba(0,0,0,.5)"}}>
          <div style={{fontSize:11,fontWeight:700,color:listening?C.red:C.muted,marginBottom:3}}>
            {listening ? (targetRef.current ? "🎙️ Diktat ins Feld …" : "🎙️ Ich höre … (z. B. „Unfall melden“)") : "Erkannt"}
          </div>
          <div style={{fontSize:16,color:C.white,minHeight:22,overflowWrap:"anywhere"}}>{text||"…"}</div>
        </div>
      )}
      <button type="button" className="voice-fab" aria-label={listening?"Spracheingabe beenden":"Sprachsteuerung"}
        onPointerDown={e=>{ e.preventDefault(); targetRef.current = voiceTarget(document.activeElement); }}
        onClick={()=>{ listening ? stop() : start(); }}
        onContextMenu={e=>{ e.preventDefault(); setShowHelp(true); }}
        style={{position:"fixed",right:14,bottom,zIndex:1200,width:54,height:54,borderRadius:27,cursor:"pointer",
          background:listening?C.red:C.dark,color:"#fff",fontSize:24,boxShadow:listening?`0 0 0 6px ${C.red}44, 0 6px 20px rgba(0,0,0,.5)`:"0 6px 20px rgba(0,0,0,.5)",
          border:`2px solid ${listening?C.red:C.gold}`,transition:"box-shadow .2s, border-color .2s"}}>
        {listening?"■":"🎙️"}
      </button>
      {askConsent&&(
        <div className="overlay" style={{zIndex:1300}} onClick={e=>{if(e.target===e.currentTarget)setAskConsent(false);}}>
          <div className="sheet">
            <div style={{fontFamily:"'Inter',sans-serif",fontSize:20,fontWeight:800,color:C.white,marginBottom:8}}>🎙️ Sprachsteuerung</div>
            <div style={{fontSize:14,color:C.white,lineHeight:1.55,marginBottom:10}}>
              Tippe aufs Mikrofon und sprich: zum Navigieren („Öffne den 964“, „Unfall melden“) oder — wenn du vorher in ein Feld tippst — zum Diktieren.
            </div>
            <div style={{fontSize:13,color:C.muted,lineHeight:1.55,marginBottom:12}}>
              <b style={{color:C.white}}>Datenschutz:</b> Die Spracherkennung übernimmt dein Browser. Dabei wird die Aufnahme an den Dienst des Browser-Herstellers übertragen (Chrome/Android: Google, Safari/iPhone: Apple) und dort in Text umgewandelt. QAR.Gallery speichert keine Aufnahmen. Die Sprache füllt nur aus oder navigiert — Speichern, Senden und Löschen tippst du immer selbst.
            </div>
            <button className="btn" style={{width:"100%",padding:"12px",fontSize:15,marginBottom:8}}
              onClick={()=>{ try{ localStorage.setItem(VOICE_OK_KEY,"1"); }catch{} setAskConsent(false); setTimeout(start,50); }}>Verstanden, Mikrofon starten</button>
            <button className="btn ghost" style={{width:"100%",padding:"10px",fontSize:14}} onClick={()=>{ setAskConsent(false); setShowHelp(true); }}>Was kann ich sagen?</button>
          </div>
        </div>
      )}
      {showHelp&&(
        <div className="overlay" style={{zIndex:1300}} onClick={e=>{if(e.target===e.currentTarget)setShowHelp(false);}}>
          <div className="sheet" style={{maxHeight:"85vh",overflowY:"auto"}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:10}}>
              <div style={{fontFamily:"'Inter',sans-serif",fontSize:20,fontWeight:800,color:C.white}}>🎙️ Was kann ich sagen?</div>
              <button aria-label="Schließen" onClick={()=>setShowHelp(false)} style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer"}}>✕</button>
            </div>
            {VOICE_HELP.map(([h,items])=>(
              <div key={h} style={{marginBottom:12}}>
                <div style={{fontSize:12,fontWeight:700,color:C.muted,marginBottom:4}}>{h}</div>
                {items.map(i=><div key={i} style={{fontSize:14,color:C.white,lineHeight:1.5,padding:"2px 0"}}>› {i}</div>)}
              </div>
            ))}
            <div style={{fontSize:12,color:C.muted,lineHeight:1.5}}>Sprache füllt nur aus oder navigiert. Speichern, Senden, Löschen und Unterschreiben bleiben immer ein bewusster Tipp.</div>
          </div>
        </div>
      )}
    </>
  );
}

// Zeilenhoehen-Skala, orientiert an Porsche Design System Typografie-
// Verhaeltnissen (durchgehend 1.3–1.5, nicht die knappe 1.0–1.15, die
// zuvor bei vielen Ueberschriften genutzt wurde).
const LH = { tight:1.15, base:1.3, relaxed:1.5 };

// ─── Persönliche Hintergrund-Themes ────────────────────────────────────────
// Drei vorgegebene, bewusst dunkle Themes (kein freier Foto-Upload — damit
// Lesbarkeit garantiert bleibt, unabhängig davon was der Nutzer wählt).
// Werden bei 30% Deckkraft hinter der gesamten App nach der Anmeldung
// angezeigt (siehe applyBackgroundTheme / BACKGROUND_LAYER_STYLE unten).
const BACKGROUND_THEMES = {
  none: { id:"none", label:"Kein Hintergrund", preview:C.black,
    css: "none", opacity:1 },
  schwarz: { id:"schwarz", label:"Schwarz", preview:"#000000",
    css: "#000000", opacity:1 },
  // Vier echte Porsche-Fotos (verifiziert: tatsächlich Porsche 911,
  // kostenlose Unsplash-Lizenz). Ein dunkler Verlauf liegt zusätzlich über
  // dem Foto, als Sicherheitsnetz für die Lesbarkeit.
  klassiker: { id:"klassiker", label:"Klassiker",
    preview:"url(https://images.unsplash.com/photo-1609007647726-d49243581398?w=200&q=60&fm=jpg&fit=crop)",
    css: `linear-gradient(180deg,#0a0a0aee,#0a0a0acc),url(https://images.unsplash.com/photo-1609007647726-d49243581398?w=1600&q=70&fm=jpg&fit=crop)`, opacity:.65 },
  strecke: { id:"strecke", label:"Nachtfahrt",
    preview:"url(https://images.unsplash.com/photo-1756990637536-714b76296a30?w=200&q=60&fm=jpg&fit=crop)",
    css: `linear-gradient(180deg,#0a0a0aee,#0a0a0acc),url(https://images.unsplash.com/photo-1756990637536-714b76296a30?w=1600&q=70&fm=jpg&fit=crop)`, opacity:.65 },
  gt3: { id:"gt3", label:"GT3 Trackday",
    preview:"url(https://images.unsplash.com/photo-1626966368420-fa2079743ad2?w=200&q=60&fm=jpg&fit=crop)",
    css: `linear-gradient(180deg,#0a0a0aee,#0a0a0acc),url(https://images.unsplash.com/photo-1626966368420-fa2079743ad2?w=1600&q=70&fm=jpg&fit=crop)`, opacity:.65 },
  rennstrecke: { id:"rennstrecke", label:"Rennstrecke",
    preview:"url(https://images.unsplash.com/photo-1604041691651-41036ea08789?w=200&q=60&fm=jpg&fit=crop)",
    css: `linear-gradient(180deg,#0a0a0aee,#0a0a0acc),url(https://images.unsplash.com/photo-1604041691651-41036ea08789?w=1600&q=70&fm=jpg&fit=crop)`, opacity:.65 },
  // Drei reine Farbverlaufs-Themes ohne Foto — für Nutzer, die Abwechslung
  // ohne Bildmotiv möchten. Bewusst unterschiedliche Farbrichtungen statt
  // nur Grautoene, aber dunkel genug, dass heller Text durchgehend lesbar
  // bleibt (kein WCAG-Risiko, keine reinen Hellfarben im Verlauf).
  racing: { id:"racing", label:"Racing Red",
    preview:"linear-gradient(135deg,#3a0a10,#0a0a0a)",
    css: "linear-gradient(135deg,#3a0a10,#0a0a0a 60%)", opacity:.65 },
  midnight: { id:"midnight", label:"Midnight Blue",
    preview:"linear-gradient(135deg,#0a1830,#0a0a0a)",
    css: "linear-gradient(135deg,#0a1830,#0a0a0a 60%)", opacity:.65 },
  bronze: { id:"bronze", label:"Bronze",
    preview:"linear-gradient(135deg,#2e2410,#0a0a0a)",
    css: "linear-gradient(135deg,#2e2410,#0a0a0a 60%)", opacity:.65 },
};


// ─── Privacy defaults ─────────────────────────────────────────────────────────
// ═══════════════════════════════════════════════════════════════════════════
// PRIVACY BY DEFAULT (DSGVO Art. 25)
//
// Grundsatz: Nichts ist öffentlich, bis der Eigentümer es freigibt.
// Ausnahme sind nur Angaben, die das Fahrzeug identifizieren ohne die Person
// zu identifizieren — Hersteller, Modell, Baujahr. Ohne diese wäre eine
// gescannte Akte leer und die Funktion sinnlos.
//
// NICHT per Default sichtbar — auch wenn es die Akte "leerer" macht:
//   • kennzeichen  → personenbezogen, über Halterabfrage rückführbar
//   • fin          → eindeutige Fahrzeug-ID, Missbrauchsrisiko
//   • marktwert    → Einbruchsanreiz
//   • pub_phone    → direkter Personenbezug
//   • pub_gallery  → Fotos können Standort/Umfeld verraten
//   • pub_logbook  → Bewegungs- und Werkstattprofil
// ═══════════════════════════════════════════════════════════════════════════
const DEF_PRIVACY = {
  // Fahrzeug-Basisdaten — ohne Personenbezug, für die Akte notwendig
  hersteller:true, modell:true, baujahr:true, farbe:true,
  kraftstoff:true, getriebe:true,
  // Alles Weitere: erst nach bewusster Freigabe durch den Eigentümer
  kennzeichen:false, fin:false, marktwert:false,
  kilometerstand:false, zustand:false, tuev_faelligkeit:false,
  besonderheiten:false,
  pub_logbook:false, pub_events:false, pub_phone:false, pub_gallery:false,
  // ICE-Notfallzugang (Blutgruppe, Allergien, Notfallkontakte) — trotz des
  // Sicherheits-/Fürsorge-Zwecks standardmäßig AUS: Gesundheitsdaten sind
  // besonders sensibel (Art. 9 DSGVO), der Eigentümer muss bewusst
  // zustimmen, dass der Button am Fahrzeug überhaupt sichtbar ist.
  pub_ice:false,
  // Live-Status (inkl. "Zu verkaufen") — Standard: sichtbar, damit sich für
  // bestehende Nutzer nichts Unerwartetes ändert. Bewusst EIN Schalter für
  // alle Status-Typen, nicht nur für den Verkaufsstatus.
  pub_status:true,
};

// ─── QR Code (Real, scannable — uses bundled qrcode.js library) ──────────────
// Fully defensive: never throws, always falls back gracefully
function QRCodeCanvas({value, size=140}) {
  const ref = useRef(null);
  const [status, setStatus] = useState(window.QRCodeLib ? "ready" : "loading");

  useEffect(()=>{
    if(window.QRCodeLib){ setStatus("ready"); return; }
    let cancelled = false;
    const s = document.createElement("script");
    s.src = "qrcode_bundle.js";
    s.onload = () => { if(!cancelled) setStatus(window.QRCodeLib ? "ready" : "error"); };
    s.onerror = () => { if(!cancelled) setStatus("error"); };
    document.head.appendChild(s);
    // Fallback timeout — if script never loads, show fallback after 3s
    const timer = setTimeout(()=>{ if(!cancelled && !window.QRCodeLib) setStatus("error"); }, 3000);
    return () => { cancelled = true; clearTimeout(timer); };
  },[]);

  useEffect(()=>{
    if(status !== "ready" || !ref.current || !window.QRCodeLib) return;
    try {
      const QR = window.QRCodeLib;
      QR.toCanvas(ref.current, value, {
        width: size, margin: 1, errorCorrectionLevel: "M",
        color: { dark: "#111111", light: "#ffffff" },
      }, (err) => { if(err){ console.error("QR render error:", err); setStatus("error"); } });
    } catch(e) {
      console.error("QR exception:", e);
      setStatus("error");
    }
  },[status, value, size]);

  if(status === "loading") return (
    <div style={{width:size,height:size,background:"#fff",borderRadius:4,display:"flex",alignItems:"center",justifyContent:"center"}}>
      <span style={{fontSize:12,color:"#999",fontFamily:"sans-serif"}}>Lädt…</span>
    </div>
  );

  if(status === "error") return (
    <div style={{width:size,height:size,background:"#fff",borderRadius:4,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",padding:8,gap:4}}>
      <span style={{fontSize:20}}>📱</span>
      <span style={{fontSize:9,color:"#666",fontFamily:"sans-serif",textAlign:"center",wordBreak:"break-all"}}>{value}</span>
    </div>
  );

  return <canvas ref={ref} style={{borderRadius:4,display:"block",width:size,height:size}}/>;
}

// ─── Demo Data ────────────────────────────────────────────────────────────────
// ═══════════════════════════════════════════════════════════════════════════
// SICHERER SPEICHER — Safari Privat wirft bei localStorage.setItem
// einen QuotaExceededError. Ungeschützt bricht dadurch der Login ab.
// Fallback: Arbeitsspeicher. Überlebt kein Neuladen, aber die App läuft.
// ═══════════════════════════════════════════════════════════════════════════
const _mem = {};
let _lsOk = null;
const lsAvailable = () => {
  if(_lsOk !== null) return _lsOk;
  try { localStorage.setItem("__t__","1"); localStorage.removeItem("__t__"); _lsOk = true; }
  catch(e){ console.warn("[Speicher] Privates Fenster? Nutze Arbeitsspeicher."); _lsOk = false; }
  return _lsOk;
};
const store = {
  getItem: (k) => { if(lsAvailable()){ try { return localStorage.getItem(k); } catch(e){} } return _mem[k] ?? null; },
  setItem: (k,v) => { _mem[k] = String(v); if(lsAvailable()){ try { localStorage.setItem(k,v); } catch(e){} } },
  removeItem: (k) => { delete _mem[k]; if(lsAvailable()){ try { localStorage.removeItem(k); } catch(e){} } },
};

const CLUB_CODE = "PCN2026";
const ICAL_FEED_URL = "https://xsyuhfleesstrchcwspg.supabase.co/functions/v1/ical-feed";
// Sponsor config — set in pcn_config.js: window.PCN_SPONSOR = {name:"Porschezentrum Koblenz", url:"https://...", logo:"https://..."}
const SPONSOR = {
  name: "Porsche Zentrum Koblenz",
  subtitle: "Löhr Sportfahrzeuge GmbH",
  url: "https://www.porsche-koblenz.de",
  logo: "data:image/png;base64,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t4a/oy1hpnyUl5pLqObO30+YQwpflBPNA0cvFVk2c2HfiRK5WKR4q1I9REAEqx6+VDVJCAgBISAEhIAQ+GwR4JZHSQgIASEgBISAEBACQiBBBESwEgRTWQkBISAEhIAQEAJCgAiIYKkfCAEhIASEgBAQAkIgYQREsBIGVNkJASEgBISAEBACQkAES31ACAgBISAEhIAQEAIJIyCClTCgyk4ICAEhIASEgBAQAiJY6gNCQAgIASEgBISAEEgYARGshAFVdkJACAgBISAEhIAQEMFSHxACQkAICAEhIASEQMIIiGAlDKiyEwJCQAgIASEgBISACJb6gBAQAkJACAgBISAEEkZABCthQJWdEBACQkAICAEhIAREsNQHhIAQEAJCQAgIASGQMAIiWAkDquyEgBAQAkJACAgBISCCpT4gBISAEBACQkAICIGEERDBShhQZScEhIAQEAJCQAgIAREs9QEhIASEgBAQAkJACCSMgAhWwoAqOyEgBISAEBACQkAIiGCpDwgBISAEhIAQEAJCIGEERLASBlTZCQEhIASEgBAQAkJABEt9QAgIASEgBISAEBACCSMggpUwoMpOCAgBISAEhIAQEAIiWOoDQkAICAEhIASEgBBIGAERrIQBVXZCQAgIASEgBISAEBDBUh8QAkJACAgBISAEhEDCCIhgJQyoshMCQkAICAEhIASEgAiW+oAQEAJCQAgIASEgBBJGQAQrYUCVnRAQAkJACAgBISAERLDUB4SAEBACQkAICAEhkDACIlgJA6rshIAQEAJCQAgIASEggqU+IASEgBAQAkJACAiBhBEQwUoYUGUnBISAEBACQkAICAERLPUBISAEhIAQEAJCQAgkjIAIVsKAKjshIASEgBAQAkJACIhgqQ8IASEgBISAEBACQiBhBESwEgZU2QkBISAEhIAQEAJCQARLfUAICAEhIASEgBAQAgkjIIKVMKDKTggIASEgBISAEBACIljqA0JACAgBISAEhIAQSBgBEayEAVV2QkAICAEhIASEgBAQwVIfEAJCQAgIASEgBIRAwgiIYCUMqLITAkJACAgBISAEhIAIlvqAEBACQkAICAEhIAQSRkAEK2FAlZ0QEAJCQAgIASEgBESw1AeEgBAQAkJACAgBIZAwAiJYCQOq7ISAEBACQkAICAEhIIKlPiAEhIAQEAJCQAgIgYQREMFKGFBlJwSEgBAQAkJACAgBESz1ASEgBISAEBACQkAIJIyACFbCgCo7ISAEhIAQEAJCQAiIYKkPCAEhIASEgBAQAkIgYQREsBIGVNkJASEgBISAEBACQuD/AcrpEGFxN0PmAAAAAElFTkSuQmCC",
  tagline: "Offizieller Partner des PCN"
};

// Demo group channel messages
const DEMO_GROUP = {
  id:"GROUP_PCN",
  name:"PCN Mitglieder",
  vehicleName:"PCN Club-Kanal",
  icon:"🏎️",
  isGroup:true,
  anonymous:false,
  participants:["u1","u2","u3"],
  messages:[
    {id:"GM1",from:"u2",text:"Hat jemand schon Startnummern für den TrackDay bekommen?",ts:"09:14",read:true,isSystem:false},
    {id:"GM2",from:"u3",text:"Ja! Ich bin #03 in der Race-Klasse 🏁",ts:"09:22",read:true,isSystem:false},
    {id:"GM3",from:"u1",text:"Ich fahre #07 Sport — freue mich schon!",ts:"09:31",read:true,isSystem:false},
    {id:"GM4",from:"u2",text:"Wer fährt mit dem Anhänger? Kann jemanden mitnehmen",ts:"10:05",read:false,isSystem:false},
    {id:"GM5",from:"system",text:"PCN TrackDay Nürburgring — in 12 Tagen 🏁",ts:"10:00",read:true,isSystem:true},
  ]
};

const DEMO_NEWS = [
  { id:"N0", type:"newsletter", icon:"📬", pinned:true,
    title:"Newsletter Juli 2026 — Termine & Veranstaltungen",
    date:"2026-07-09",
    author:"PCN Vorstand",
    body:"Liebe Mitglieder und Freunde des Porsche Club Nürburgring,\n\nvielen Dank für die zahlreiche Teilnahme an der Nürburgring Classic. Unser Stand war ein großer Erfolg und eine tolle Visitenkarte für unseren Club.\n\nNachfolgend die anstehenden Termine für Juli und August, sowie zwei Hinweise für September und Oktober.\n\n7.–9. August: 53. Bellmot Oldtimer Grand Prix. Wie immer haben wir unser Zelt und die Stellfläche für Ausstellungsfahrzeuge (mit H-Kennzeichen) im Bereich des Vorstarts im Fahrerlager. Aufgrund des besonderen Status, den wir beim Veranstalter und dem Nürburgring genießen, wurde unserer Bitte nach der Vergrößerung unserer Stellfläche berücksichtigt, so dass wir nun über 10×30 Meter Platz verfügen.\n\nVergünstigte Tickets:\n• Wochenendtickets: 49 EUR\n• Wochenendtickets inkl. Parkplatz Mercedes-Arena: 120 EUR\nDie Tickets können ab Ende nächster Woche auf der Homepage bestellt werden.\n\n10. September: PCN TrackDay Grand Prix Strecke. Auch in diesem Jahr werden wir wieder unseren TrackDay auf der Grand Prix Strecke durchführen. Nach dem erfolgreichen TrackDay 2025 hoffen wir auch in diesem Jahr auf eine rege Teilnahme. Wie immer werden noch Helfer für den Tag gesucht, die bei der Zufahrtskontrolle / Boxengasse helfen und auch gerne beim Auf- und Abbau zur Verfügung stehen.\n\n22.–25. Oktober: Saisonabschluss-Fahrt Bodensee-Region. Geplant ist ein mehrtägiger Ausflug in die Bodensee-Region. Abfahrt wäre, bei ausreichendem Interesse, wahrscheinlich der 22. Oktober, Rückfahrt am 25. Oktober. Vorgesehen ist die Unterbringung in einem Hotel am Bodensee. Die Streckenplanung übernimmt der Präsident des Porsche Club Bodensee-Oberschwaben.\n\nWeitere Termine im September und Oktober sind bereits auf der Homepage eingepflegt."},
  { id:"N1", type:"news", icon:"📰", title:"Neue Kooperation: PCN × Porsche Zentrum Koblenz",
    body:"Mitglieder erhalten ab sofort 10% Rabatt auf alle Serviceleistungen beim Porsche Zentrum Koblenz. Einfach die PCN-Mitgliedsnummer angeben.",
    date:"2026-06-28", pinned:true },
  { id:"N2", type:"tip", icon:"🏁", title:"Nordschleife-Tipp: Touristenfahrten im Juli",
    body:"Die Nordschleife ist an folgenden Terminen für Touristenfahrten geöffnet: 5., 12., 19. und 26. Juli. Früh buchen — Plätze sind begrenzt.",
    date:"2026-06-25", eventId:"E001" },
  { id:"N3", type:"welcome", icon:"🎉", title:"Willkommen im PCN",
    body:"Deine digitale Fahrzeugakte, dein Club, deine Community — alles an einem Ort. Leg dein Fahrzeug an, tausch dich mit anderen Mitgliedern aus und entdecke Events. Mit jeder Aktivität sammelst du Punkte, die du bald gegen Prämien und Vorteile eintauschen kannst.",
    date:"2026-06-01" },
];
const dPlus = days => new Date(Date.now()+days*86400000).toISOString().split("T")[0];
const dMinus = days => new Date(Date.now()-days*86400000).toISOString().split("T")[0];

const DEMO_USERS = {
  "u1":{id:"a0000000-0000-0000-0000-000000000001",name:"Max Mustermann",email:"max@pcn.de",role:"member",memberNr:"PCN-0847",city:"Adenau",beitragBezahlt:true,joinedAt:"2021-03-15",avatar:null},
  "u2":{id:"u2",name:"Thomas Weber",email:"thomas@pcn.de",role:"member",memberNr:"PCN-0312"},
  "u3":{id:"u3",name:"Anna Fischer",email:"anna@pcn.de",role:"member",memberNr:"PCN-0561"},
};

// ── Verkaufsbörse: Gesuche ("Ich suche") ──
const WANTED_CATEGORY_LABELS = {auto:"🚗 Fahrzeug", felgen_reifen:"⚙️ Felgen/Reifen", teile:"🔩 Teile", sonstiges:"📦 Sonstiges"};
const WANTED_FORM_EMPTY = {category:"teile", description:"", budget:"", vehicleId:""};
const DEMO_WANTED = [
  {id:"demo_w1",userId:"u2",userName:"Thomas Weber",category:"felgen_reifen",description:"Suche Fuchsfelgen 7J/8J x 16 für 911 G-Modell, gerne mit Gutachten.",budget:2500,vehicleId:null,createdAt:"2026-11-20T10:00:00Z"},
  {id:"demo_w2",userId:"u3",userName:"Anna Fischer",category:"auto",description:"Suche 964 Carrera 2 oder 4, Handschalter, scheckheftgepflegt, gerne aus Clubhand.",budget:85000,vehicleId:null,createdAt:"2026-11-18T09:00:00Z"},
];

const DEMO_VEHICLES = {
  // ── Max: Porsche 911 Carrera 4S, GT-Silbermetallic ──────────────────────────
  // Alle Bilder zeigen denselben silbernen 911 aus verschiedenen Perspektiven
  "V001":{id:"V001",qarId:"QAR-R4T8W3NX",userId:"u1",owner:"max@pcn.de",
    hersteller:"Porsche",modell:"911 GTS",baujahr:"2019",
    kraftstoff:"Benzin",getriebe:"PDK",farbe:"GT-Silbermetallic",
    kennzeichen:"AW-PC 911",fin:"WP0ZZZ99ZLS100001",phone:"+49 171 9110911",
    kilometerstand:"32.400",tuev_faelligkeit:"02/2027",marktwert:"138.000",zustand:"1",
    besonderheiten:"Sport-Chrono, PASM, Sportabgasanlage, PCCB",
    image:"https://photos.prestigeimports.net/prestige-imports-content/uploads/2021/11/2019-Porsche-911-Carrera-GTS-WP0AB2A93KS114265-01-1024x683.jpg",
    images:[
      "https://photos.prestigeimports.net/prestige-imports-content/uploads/2021/11/2019-Porsche-911-Carrera-GTS-WP0AB2A93KS114265-01-1024x683.jpg",
      "https://photos.prestigeimports.net/prestige-imports-content/uploads/2021/11/2019-Porsche-911-Carrera-GTS-WP0AB2A93KS114265-02-1024x683.jpg",
      "https://photos.prestigeimports.net/prestige-imports-content/uploads/2021/11/2019-Porsche-911-Carrera-GTS-WP0AB2A93KS114265-03-1024x683.jpg",
      "https://photos.prestigeimports.net/prestige-imports-content/uploads/2021/11/2019-Porsche-911-Carrera-GTS-WP0AB2A93KS114265-04-1024x683.jpg",
      "https://photos.prestigeimports.net/prestige-imports-content/uploads/2021/11/2019-Porsche-911-Carrera-GTS-WP0AB2A93KS114265-05-1024x683.jpg",
      "https://photos.prestigeimports.net/prestige-imports-content/uploads/2021/11/2019-Porsche-911-Carrera-GTS-WP0AB2A93KS114265-07-1024x683.jpg",
      "https://photos.prestigeimports.net/prestige-imports-content/uploads/2021/11/2019-Porsche-911-Carrera-GTS-WP0AB2A93KS114265-06-1024x683.jpg",
      "https://photos.prestigeimports.net/prestige-imports-content/uploads/2021/11/2019-Porsche-911-Carrera-GTS-WP0AB2A93KS114265-10-1024x683.jpg",
      "https://photos.prestigeimports.net/prestige-imports-content/uploads/2021/11/2019-Porsche-911-Carrera-GTS-WP0AB2A93KS114265-12-1024x683.jpg",
    ],
    privacy:{...DEF_PRIVACY, pub_phone:true, pub_gallery:true, pub_events:true}},

  // ── Max: Porsche 718 Boxster GTS 4.0, Karminrot ─────────────────────────────
  "V002":{id:"V002",qarId:"QAR-K9P2M7RW",userId:"7701c779-1568-4c42-aa2d-b8506bc3e988",owner:"business@gear7.de",
    hersteller:"Porsche",modell:"718 Boxster GTS 4.0",baujahr:"2021",
    kraftstoff:"Benzin",getriebe:"PDK",farbe:"Karminrot",
    kennzeichen:"MYK-PC 718",phone:"+49 171 9110718",
    kilometerstand:"17056",tuev_faelligkeit:"06/2028",
    marktwert:"85000",zustand:"1",
    besonderheiten:"Sport Chrono Plus, PDLS+, Bose, Carbon-Zierleisten, Leder/Alcantara, 400 PS Saugmotor 4.0L, Erstbesitz",
    image:"https://cdn.elferspot.com/wp-content/uploads/2023/02/10/unnamed-file.jpg?class=xl",
    images:[
      "https://cdn.elferspot.com/wp-content/uploads/2023/02/10/unnamed-file.jpg?class=xl",
      "https://cdn.elferspot.com/wp-content/uploads/2023/02/14/DSC03430-groot.jpeg?class=xl",
      "https://cdn.elferspot.com/wp-content/uploads/2023/02/14/DSC03379-groot.jpeg?class=xl",
      "https://cdn.elferspot.com/wp-content/uploads/2023/02/14/DSC03371-groot.jpeg?class=xl",
      "https://cdn.elferspot.com/wp-content/uploads/2023/02/14/DSC03434-groot.jpeg?class=xl",
      "https://cdn.elferspot.com/wp-content/uploads/2023/02/14/DSC03424-groot.jpeg?class=xl",
      "https://cdn.elferspot.com/wp-content/uploads/2023/02/10/Boxster-GTS.jpg?class=xl",
    ],
    privacy:{...DEF_PRIVACY, pub_phone:true, pub_gallery:true, pub_events:true}},

  // ── Thomas: Porsche 992 GT3, Riviera Blau ───────────────────────────────────
  "V003":{id:"V003",qarId:"QAR-T7M3N9PX",userId:"7701c779-1568-4c42-aa2d-b8506bc3e988",owner:"business@gear7.de",
    hersteller:"Porsche",modell:"992 GT3",baujahr:"2022",
    kraftstoff:"Benzin",getriebe:"PDK",farbe:"Riviera Blau",
    kennzeichen:"MYK-PC 992",fin:"WP0AC2A92NS230001",phone:"+49 172 5550992",
    kilometerstand:"8200",tuev_faelligkeit:"06/2027",marktwert:"195000",zustand:"1",
    besonderheiten:"Clubsport-Paket, Liftsystem, Carbon-Dach, PDK, Weissach-Paket",
    image:"https://images.unsplash.com/photo-1614162692292-7ac56d7f7f1e?w=900&q=85",
    images:[
      "https://images.unsplash.com/photo-1614162692292-7ac56d7f7f1e?w=900&q=85",
      "https://images.unsplash.com/photo-1580274455191-1c62238fa333?w=900&q=85",
    ],
    privacy:{...DEF_PRIVACY, pub_events:true, pub_gallery:true, pub_phone:true}},

  // ── Max: Porsche 904 Carrera GTS, Oldtimer ───────────────────────────────────
  "V004":{id:"V004",qarId:"QAR-W2L8X4KR",userId:"7701c779-1568-4c42-aa2d-b8506bc3e988",owner:"business@gear7.de",
    hersteller:"Porsche",modell:"904 Carrera GTS",baujahr:"1964",
    kraftstoff:"Benzin",getriebe:"5-Gang manuell",farbe:"Irischgrün",
    kennzeichen:"MYK-PC 904",fin:"904012",phone:"+49 172 5550904",
    kilometerstand:"42800",tuev_faelligkeit:"12/2026",marktwert:"1400000",zustand:"1",
    besonderheiten:"FIN 904012 · Ehem. Robert Redford · Glasfaser-Karosserie · Rally Monte Carlo 1965 · Bonhams Paris 2022 ~1,4 Mio EUR",
    image:"https://www.secret-classics.com/wp-content/uploads/2022/02/image-3.jpeg",
    images:[
      "https://www.secret-classics.com/wp-content/uploads/2022/02/image-3.jpeg",
      "https://www.secret-classics.com/wp-content/uploads/2023/10/image-4.jpeg",
      "https://www.secret-classics.com/wp-content/uploads/2023/10/image-5-1024x683.jpeg",
      "https://www.secret-classics.com/wp-content/uploads/2023/10/image-6-1024x683.jpeg",
      "https://www.secret-classics.com/wp-content/uploads/2023/10/image-1.jpeg",
      "https://www.secret-classics.com/wp-content/uploads/2023/10/image-2.jpeg",
      "https://www.secret-classics.com/wp-content/uploads/2023/10/image-8-edited.jpeg",
      "https://www.secret-classics.com/wp-content/uploads/2023/10/image-1-1-1024x683.jpeg",
    ],
    privacy:{...DEF_PRIVACY, pub_events:true, pub_gallery:true, pub_phone:true, marktwert:true}},
  "V005":{id:"V005",qarId:"QAR-B5H2N8QT",userId:"c2000000-0000-0000-0000-000000000005",owner:"community5@pcn.de",
    hersteller:"Porsche",modell:"911 Carrera RS 2.7",baujahr:"1973",
    kraftstoff:"Benzin",getriebe:"5-Gang manuell",farbe:"Grand Prix Weiß",
    kennzeichen:"AW-RS 273",fin:"9113600123",phone:"",
    kilometerstand:"89400",tuev_faelligkeit:"08/2026",marktwert:"780000",zustand:"2",
    besonderheiten:"Leichtbau · Entenbürzel · Matching Numbers · Ori-Lack",
    image:"https://images.unsplash.com/photo-1611821064430-0d40291d0f0b?w=800&q=80",
    images:["https://images.unsplash.com/photo-1611821064430-0d40291d0f0b?w=800&q=80"],
    ownerName:"Andreas W.",
    privacy:{...DEF_PRIVACY, pub_events:true, pub_gallery:true}},
  "V006":{id:"V006",qarId:"QAR-J7K4L1MW",userId:"c2000000-0000-0000-0000-000000000006",owner:"community6@pcn.de",
    hersteller:"Porsche",modell:"356 Speedster",baujahr:"1957",
    kraftstoff:"Benzin",getriebe:"4-Gang manuell",farbe:"Silbermetallic",
    kennzeichen:"MYK-56 S",fin:"84001456",phone:"",
    kilometerstand:"112300",tuev_faelligkeit:"05/2027",marktwert:"320000",zustand:"2",
    besonderheiten:"Vollrestauration 2019 · Nummerngleich · Historie lückenlos",
    image:"https://images.unsplash.com/photo-1503376780353-7e6692767b70?w=800&q=80",
    images:["https://images.unsplash.com/photo-1503376780353-7e6692767b70?w=800&q=80"],
    ownerName:"Sabine H.",
    privacy:{...DEF_PRIVACY, pub_events:true, pub_gallery:true}},
  "V007":{id:"V007",qarId:"QAR-D9F6G3XP",userId:"c2000000-0000-0000-0000-000000000007",owner:"community7@pcn.de",
    hersteller:"Porsche",modell:"Cayman GT4 RS",baujahr:"2023",
    kraftstoff:"Benzin",getriebe:"PDK",farbe:"Arktisgrau",
    kennzeichen:"NR-GT 4",fin:"WP0ZZZ98 ...",phone:"",
    kilometerstand:"8900",tuev_faelligkeit:"03/2027",marktwert:"185000",zustand:"1",
    besonderheiten:"Weissach-Paket · Clubsport · Trackday-Setup Nordschleife",
    image:"https://images.unsplash.com/photo-1614162692292-7ac56d7f7f1e?w=800&q=80",
    images:["https://images.unsplash.com/photo-1614162692292-7ac56d7f7f1e?w=800&q=80"],
    ownerName:"Thomas R.",
    privacy:{...DEF_PRIVACY, pub_events:true, pub_gallery:true}},
};

const DEMO_LOGBOOK = {
  "V001":[
    {id:"L1",vehicleId:"V001",date:dMinus(60),type:"Ölwechsel",km:"31200",notes:"Mobil 1 5W-50",workshop:"Porsche Zentrum Koblenz"},
    {id:"L2",vehicleId:"V001",date:dMinus(120),type:"Inspektion",km:"27800",notes:"Großer Service — Bremsflüssigkeit, Luftfilter",workshop:"Porsche Zentrum Koblenz"},
    {id:"L3",vehicleId:"V001",date:dMinus(200),type:"Reifenwechsel",km:"24100",notes:"Pirelli P Zero Sommer",workshop:"Eigene Werkstatt"},
  ],
  "V002":[
    {id:"L4",vehicleId:"V002",date:dMinus(90),type:"Inspektion",km:"18200",notes:"Jahresinspektion i.O.",workshop:"Porsche Zentrum Koblenz"},
  ],
};

const DEMO_PARTICIPANTS = {
  "E010":[
    {id:"P1",eventId:"E010",vehicleId:"V001",userId:"u1",class:"Sport",startNr:"07",status:"confirmed"},
    {id:"P2",eventId:"E010",vehicleId:"V003",userId:"u2",class:"Race",startNr:"03",status:"confirmed"},
  ],
  "E006":[
    {id:"P3",eventId:"E006",vehicleId:"V004",userId:"u1",class:"H-Kennzeichen",startNr:"12",status:"confirmed"},
  ],
};

const DEMO_HISTORY = [
  {id:"H1",vehicleId:"V001",eventName:"PCN TrackDay 2025",date:dMinus(280),startNr:"05",class:"Sport",result:"Finisher",note:"Bestzeit 9:43 min Nordschleife"},
  {id:"H2",vehicleId:"V001",eventName:"After Work Classics Sep 2025",date:dMinus(310),startNr:"11",class:"Alle Modelle",result:"Teilnahme",note:""},
  {id:"H3",vehicleId:"V003",eventName:"PCN TrackDay 2025",date:dMinus(280),startNr:"02",class:"Race",result:"Schnellste Zeit",note:"7:58 min — Clubrekord"},
];

// Events now live in Supabase — loaded on login
const DEMO_EVENTS = {};
const DEMO_INSURANCE = {
  "V001":[
    {id:"I1",vehicleId:"V001",type:"Vollkasko",provider:"Allianz Classic",nr:"ALZ-2024-911GTS",since:"2024-01-01",until:"2024-12-31",premium:"€ 1.840/Jahr",note:"Agreed Value € 138.000. Saisonkennzeichen 03-11.",status:"aktiv"},
  ],
  "V002":[
    {id:"I2",vehicleId:"V002",type:"Vollkasko Sport",provider:"Hiscox Motorsport",nr:"HX-2024-718GTS",since:"2024-03-01",until:"2025-02-28",premium:"€ 1.290/Jahr",note:"Track-Day mitversichert. Fahrzeugwert: € 85.000",status:"aktiv"},
  ],
  "V003":[
    {id:"I3",vehicleId:"V003",type:"Vollkasko Sport",provider:"HDI Motorsport",nr:"HDI-MS-2024-449871",since:"2024-03-01",until:"2025-02-28",premium:"€ 2.890/Jahr",note:"Track-Day mitversichert bis 150 km/h. Fahrzeugwert: € 198.000",status:"aktiv"},
  ],
  "V004":[
    {id:"I4",vehicleId:"V004",type:"Oldtimer Vollkasko",provider:"Allianz Classic",nr:"ALZ-2024-904GTS",since:"2024-01-01",until:"2024-12-31",premium:"€ 4.200/Jahr",note:"Agreed Value € 1.400.000. Nur Oldtimer-Veranstaltungen mitversichert.",status:"aktiv"},
  ],
};

const DEMO_GUTACHTEN = {
  "V001":[
    {id:"G1",vehicleId:"V001",date:dMinus(45),type:"Wertgutachten",gutachter:"DEKRA Koblenz — Dipl.-Ing. Martin Kraft",wert:"€ 138.000",km:"32.100",zustand:"1–2 (sehr gut)",note:"Keine Vorschäden. Servicehistorie lückenlos. Originalzustand bis auf Sport-Chrono-Nachrüstung (wertsteigernd).",signiert:true},
    {id:"G2",vehicleId:"V001",date:dMinus(380),type:"Schadensgutachten",gutachter:"KFZ-Sachverständigenbüro Müller",wert:"Reparaturkosten: € 4.300",km:"28.400",zustand:"Heckschaden links",note:"Parkrempler auf dem PCN-Herbstausfahrt Parkplatz. Lackschaden Stossfänger hinten links + Nebelleuchte. Vollständig repariert, keine Wertminderung.",signiert:true},
  ],
  "V003":[
    {id:"G3",vehicleId:"V003",date:dMinus(15),type:"Wertgutachten",gutachter:"TÜV Rheinland — Dr. Stefan Berger",wert:"€ 195.000",km:"8.100",zustand:"1 (neuwertig)",note:"Fahrzeug in absolutem Neuzustand. Alle Originalteile. Seltene Konfiguration (Riviera Blau mit Weissach-Paket). Wertsteigerungspotential vorhanden.",signiert:true},
  ],
};

const DEMO_THREADS = {
  "a1b2c3d4-e5f6-7890-abcd-ef1234567890":{
    id:"a1b2c3d4-e5f6-7890-abcd-ef1234567890",
    participants:["a0000000-0000-0000-0000-000000000001","7701c779-1568-4c42-aa2d-b8506bc3e988"],
    vehicleId:"V004",vehicleName:"Porsche 904 Carrera GTS",anonymous:false,
    messages:[
      {id:"DM1",from:"a0000000-0000-0000-0000-000000000001",text:"Hallo! Ich habe gerade Ihren 904 Carrera GTS via QR-Code gescannt — was für ein beeindruckendes Fahrzeug. Ist das wirklich das Exemplar von Monte Carlo 1965?",created_at:"2026-07-12T11:23:00+00:00",read:true},
      {id:"DM2",from:"7701c779-1568-4c42-aa2d-b8506bc3e988",text:"Ja, genau! FIN 904012, einer von 16 werksseitig eingesetzten Rennwagen. Das Fahrzeug war 1965 in Monaco am Start. Die Provenienz ist lückenlos dokumentiert.",created_at:"2026-07-12T11:24:15+00:00",read:true},
      {id:"DM3",from:"a0000000-0000-0000-0000-000000000001",text:"Unglaublich. Ich bin selbst PCN-Mitglied — Max Mustermann, PCN-0847. Bringen Sie den 904 zum Bellmot Grand Prix im August? Das wäre ein Highlight auf unserer Stellfläche.",created_at:"2026-07-12T11:25:30+00:00",read:true},
      {id:"DM4",from:"7701c779-1568-4c42-aa2d-b8506bc3e988",text:"Das ist geplant! Als Ausstellungsfahrzeug ist er natürlich dabei. Freue mich auf den Austausch beim Clubabend.",created_at:"2026-07-12T11:26:45+00:00",read:true},
      {id:"DM5",from:"a0000000-0000-0000-0000-000000000001",text:"Perfekt — dann sehen wir uns am 7. August! Ich bringe meinen 911 GTS mit. Falls Sie die Fahrzeugakte teilen möchten, wäre das für unser Clubarchiv fantastisch.",created_at:"2026-07-12T11:27:50+00:00",read:true},
    ]},
};

// ─── Milestones ───────────────────────────────────────────────────────────────
const MILESTONES = [
  {id:"logbook3",label:"3 Logbuch-Einträge",
    check:s=>Object.values(s.logbook).flat().length>=3,unlocks:["marktwert"]},
  {id:"events1",label:"Erste Event-Teilnahme",
    check:s=>Object.values(s.participants).flat().filter(p=>p.userId===s.me?.id).length>=1,unlocks:["history"]},
  {id:"vehicles2",label:"2 Fahrzeuge erfasst",
    check:s=>Object.values(s.vehicles).filter(v=>v.owner===s.me?.email).length>=2,unlocks:["fleet"]},
];

const LOCKED_FEATURES = [
  {id:"marktwert",icon:"💶",label:"KI-Marktwertanalyse",milestone:"3 Logbuch-Einträge",
    desc:"KI-gestützte Bewertung anhand deiner Fahrzeughistorie und aktueller Marktrecherche.",
    detail:"Die KI analysiert deine Fahrzeughistorie, das Logbuch und führt eine aktuelle Marktrecherche auf Plattformen wie Elferspot, Mobile.de und Autoscout24 durch.\n\nEinbezogen werden: Kilometerstand, Baujahr, Ausstattung, Farbe, Pflegezustand und Vollständigkeit der Dokumentation.\n\nDas Ergebnis: ein realistischer Marktwert mit Spanne (konservativ / optimistisch) — ideal für Versicherungsverträge, Verkaufsgespräche oder die eigene Planung.\n\nWird automatisch aktualisiert wenn neue Logbuch-Einträge hinzukommen."},
  {id:"history",icon:"⏱️",label:"Rundenzeiten",milestone:"Erste Event-Teilnahme",
    desc:"Nordschleife-Bestzeiten tracken und mit Clubmitgliedern vergleichen.",
    detail:"Nach deiner ersten Event-Teilnahme wird das Rundenzeiten-Modul freigeschaltet. Du kannst eigene Zeiten auf der Nordschleife und Grand-Prix-Strecke eintragen, mit Fahrzeug und Setup verknüpfen und im Clubranking vergleichen.\n\nDie Zeiten werden automatisch mit dem passenden Event aus deiner Veranstaltungshistorie verknüpft — so entsteht eine vollständige Performance-Dokumentation."},
  {id:"fleet",icon:"📊",label:"Fuhrpark-Analyse",milestone:"2 Fahrzeuge",
    desc:"Kosten pro Kilometer und Wertverlauf über alle Fahrzeuge im Überblick.",
    detail:"Ab zwei Fahrzeugen in der Akte berechnet die Fuhrpark-Analyse automatisch: Kosten pro Kilometer (Betriebskosten, Service, Versicherung), Wertverlauf über Zeit, und eine Gegenüberstellung beider Fahrzeuge.\n\nBesonders hilfreich für Mitglieder mit Alltagsfahrzeug und Porsche — der direkte Vergleich zeigt den tatsächlichen Aufwand pro Kilometer."},
  {id:"workshop",icon:"🔧",label:"Werkstatt-Zugang",milestone:"Partnerschaft aktiv",
    desc:"PCN-Partnerwerkstätten greifen direkt auf die digitale Akte zu.",
    detail:"Mit aktivierter Werkstatt-Partnerschaft kann dein bevorzugter Betrieb (z.B. Porsche Zentrum Koblenz) die digitale Fahrzeugakte direkt einsehen — inklusive Servicehistorie, Logbuch und letzten Einträgen.\n\nDu entscheidest per Toggle welche Daten sichtbar sind. Der Werkstatt-Zugang wird per QR-Code oder Link aktiviert und kann jederzeit widerrufen werden."},
  {id:"insurer",icon:"🛡️",label:"Versicherer-Zugang",milestone:"Club-Partner",
    desc:"Allianz Classic sieht deine vollständige Dokumentation für bessere Konditionen.",
    detail:"Als PCN-Clubmitglied profitierst du vom direkten Versicherer-Zugang für Allianz Classic. Deine lückenlose Dokumentation — Logbuch, Servicehistorie, Gutachten — wird direkt übermittelt.\n\nMögliche Vorteile: bessere Einstufung, schnellere Schadensabwicklung, günstigere Agreed-Value-Prämien. Die Datenweitergabe erfolgt nur mit deiner ausdrücklichen Freigabe."},
  {id:"token",icon:"🪙",label:"Digitaler Fahrzeugpass",milestone:"Beta-Programm",
    desc:"Blockchain-basierter Eigentumsnachweis für deinen Porsche.",
    detail:"Der digitale Fahrzeugpass ist ein QAR-zertifiziertes Dokument auf Blockchain-Basis — fälschungssicher, dauerhaft und übertragbar.\n\nBeim Verkauf des Fahrzeugs kann der neue Besitzer die komplette Dokumentation direkt übernehmen: Servicehistorie, Logbuch, Events, Fotos. Ein echtes Alleinstellungsmerkmal das den Verkaufswert nachweisbar steigert.\n\nDerzeit im Beta-Programm — Teilnahme für PCN-Mitglieder auf Anfrage."},
];

// ─── Status Presets ──────────────────────────────────────────────────────────
// ═══════════════════════════════════════════════════════════════════════════
// PUNKTESYSTEM — zentrale Werte-Definition
// Kurs: 911 Punkte = 3 € 🏁
//
// MARKTPLATZ-MODELL: Die Prämie trägt der Einlösepartner —
//   Porsche Store, Eventorganisator oder Drittanbieter.
//   Für sie ist die Einlösung ein Neukundenkanal, kein Zuschuss.
//   Der Club trägt nur einen kleinen Beitrag (Club-eigene Prämien).
//   QAR.Gallery stellt die Infrastruktur und haftet nicht für Prämien —
//   steuert aber eigene Awards mit selbst bestimmtem Budget.
//
// Priorisierung: 1. Community · 2. Fahrzeugpflege · 3. Aktivität · 4. Treue
// ═══════════════════════════════════════════════════════════════════════════
const PTS_PER_UNIT = 911;                      // 911 Punkte
const EUR_PER_UNIT = 3;                        // = 3 €
const POINT_RATE = EUR_PER_UNIT/PTS_PER_UNIT;  // € pro Punkt ≈ 0,329 ct
const ptsToEur = (p) => p * POINT_RATE;
const eurToPts = (e) => Math.round(e / POINT_RATE);

// Wo Punkte eingelöst werden können — und wer die Prämie trägt
const REDEEM_PARTNERS = [
  {icon:"🏢", name:"Porsche Store", desc:"Cap, Merchandise, Modellautos, Zubehör", who:"Porsche"},
  {icon:"🏁", name:"Event-Rabatte", desc:"Startgebühr TrackDay, Ausfahrten", who:"Veranstalter"},
  {icon:"🔧", name:"Partner", desc:"Werkstatt, Versicherung, Reifen", who:"Drittanbieter"},
  {icon:"👕", name:"Club-Shop", desc:"PCN-Merch, QR-Sticker, Plaketten", who:"Club"},
];

const POINTS = {
  // ── PRIO 1: Community fördern ──
  qr_scan:          150,   // QR-Scan bestätigt — echte Begegnung, höchster Wert
  view_akte:         25,   // fremde Fahrzeugakte angesehen (einmalig je Fahrzeug)

  // ── PRIO 2: Fahrzeugpflege belohnen ──
  vehicle_added:    911,   // Fahrzeug angelegt — einmaliger Wert, ersetzt die
                           // frühere Aufteilung in "angelegt" (500) + separaten
                           // "Akte vollständig"-Bonus (750)
  vehicle_added_registration_bonus_mult: 2, // Verdopplung, wenn direkt nach der
                           // Registrierung (derselben Sitzung) das erste
                           // Fahrzeug angelegt wird — siehe justRegistered
  logbook:          150,   // Logbuch-Eintrag
  photo:             50,   // Foto hochgeladen (max. 10 zählen)

  // ── PRIO 3: Aktivität belohnen ──
  event_confirmed: 1000,   // bestätigte Event-Teilnahme
  message:           50,   // Konversation geführt
  news_read:         25,   // Club-News gelesen

  // ── PRIO 4: Treue belohnen ──
  member_year:      500,   // pro vollem Mitgliedsjahr
  beitrag_paid:     300,   // Beitrag des Jahres bezahlt

  // ── Geschenke des Clubs ──
  birthday:         200,   // Geburtstag
  birthday_round:   911,   // runder Geburtstag (18, 25, 30, 40, 50…) 🏁

  // ── Einführung nach der Registrierung ──
  onboarding_step:   50,   // je bestätigter Erklär-Schritt ("Verstanden")
  onboarding_done:  150,   // Bonus für die komplette Einführung
};

// Geführte Einführung (wie der Unfall-Ablauf): jeder Schritt muss mit
// "Verstanden" bestätigt werden, jede Bestätigung bringt Punkte
// (point_events, event_type "onboarding", ref_id = Schritt-ID).
const ONBOARDING_STEPS = [
  {id:"willkommen", icon:"🏁", title:"Willkommen im Club", points:[
    "QAR.Gallery ist die digitale Heimat für deinen Porsche und den Club.",
    "Hier liegen Fahrzeugakte, Logbuch, Events und die Club-Community an einem Ort.",
    "Für vieles, was du hier tust, bekommst du Punkte — die ersten gleich jetzt."]},
  {id:"akte", icon:"🚗", title:"Deine Fahrzeugakte & QAR-ID", points:[
    "Lege dein Fahrzeug an — am schnellsten, indem du den Fahrzeugschein scannst.",
    "Jedes Fahrzeug bekommt eine QAR-ID, die wie die FIN ein Leben lang am Auto bleibt.",
    "Über den QR-Code können andere deine Akte ansehen — du bestimmst, was sichtbar ist. Die FIN wird nie geteilt."]},
  {id:"logbuch", icon:"📋", title:"Logbuch & Dokumente", points:[
    "Trage Service, Reparaturen und Umbauten ins Logbuch ein.",
    "Rechnungen einfach fotografieren — die KI liest Datum, Werkstatt und Betrag aus.",
    "Eine lückenlose Historie macht dein Fahrzeug wertvoller. Ab 3 Einträgen gibt es eine KI-Marktwert-Einschätzung."]},
  {id:"maengel", icon:"🔍", title:"Mängel & Feststellungen", points:[
    "Kratzer, Bordsteinschrammen, Reifen oder Steinschläge mit Foto und Datum festhalten.",
    "Status: offen, beobachten oder behoben — Behobenes kommt auf Wunsch ins Logbuch.",
    "Diese Liste siehst nur du."]},
  {id:"notfall", icon:"🆘", title:"Notfall-, Pannen- & Unfallhilfe", points:[
    "Pannenhilfe von ADAC und AvD mit einem Tipp erreichbar.",
    "Notfallprofil für Ersthelfer: nur mit deinem 4-stelligen Code abrufbar.",
    "Nach einem Unfall führt dich die App Schritt für Schritt: Kennzeichen, Fotos, Unfallbericht, Zeugen — auf Wunsch mit rechtlicher Ersteinschätzung durch unseren Partner."]},
  {id:"community", icon:"🤝", title:"Events & Community", points:[
    "Melde dich zu Club-Events an und schreib anderen Mitgliedern.",
    "Triffst du jemanden, scannt einen QR-Code — das bringt die meisten Punkte.",
    "Club-News lesen lohnt sich auch."]},
  {id:"punkte", icon:"🏆", title:"Punkte & Stufen", points:[
    "Mit Punkten steigst du auf: Bronze ab 1.000, Silber 5.000, Gold 12.000, Platin 25.000, Legend 50.000.",
    "Tipp: Legst du dein erstes Fahrzeug heute an, gibt es doppelte Punkte.",
    "Deinen Stand siehst du jederzeit im Profil."]},
  {id:"daten", icon:"🔒", title:"Deine Daten", points:[
    "Du entscheidest, was andere von deinem Fahrzeug sehen.",
    "Sensible Daten — Notfallprofil, Unfälle, Mängel — sind gesperrt gespeichert und nur für dich sichtbar.",
    "Fragen? Schreib dem Vorstand direkt über Nachrichten."]},
];
const ONBOARDING_TOTAL = ONBOARDING_STEPS.length*POINTS.onboarding_step + POINTS.onboarding_done;

// Tier-Schwellen — an neue Punktehöhe angepasst
const TIERS = [
  {name:"Bronze", pts:1000,  icon:"🥉", color:"#CD7F32"},
  {name:"Silber", pts:5000,  icon:"🥈", color:"#C0C0C0"},
  {name:"Gold",   pts:12000, icon:"🥇", color:"#C8A96E"},
  {name:"Platin", pts:25000, icon:"💎", color:"#E5E4E2"},
  {name:"Legend", pts:50000, icon:"🏁", color:"#D5001C"},
];

// ── Admin-Thread: deterministische UUID pro Mitglied ─────────────────────────
// threads.id ist ein UUID-Feld — ein Präfix wie "admin-xyz" wird von der DB
// abgelehnt. Diese Funktion erzeugt eine gültige, stabile UUID je User.
// ── Supabase-Direktzugriff (für Stellen ohne Storage-Layer) ─────────────────
const sbUrl  = () => (window.PCN_CONFIG||{}).supabaseUrl || "";
const sbKey  = () => (window.PCN_CONFIG||{}).supabaseKey || "";
const sbHead = () => ({
  "apikey": sbKey(),
  "Authorization": "Bearer " + sbKey(),
  "Content-Type": "application/json",
});

const ADMIN_UUID = "00000000-0000-0000-0000-000000000000";
const adminThreadId = (userId) => {
  // Nur Hex-Zeichen behalten — Aliase wie "u1" würden sonst ungültige UUIDs erzeugen
  const hex = String(userId||"").toLowerCase().replace(/[^0-9a-f]/g,"");
  const tail = hex.slice(-12).padStart(12,"0");
  return `ad000000-0000-4000-8000-${tail}`;
};
const isAdminThreadId = (id) => String(id||"").startsWith("ad000000-0000-4000-8000-");
const CLUB_CHANNEL_ID = "c1b00000-0000-4000-8000-000000000001";

const STATUS_PRESETS = [
  {icon:"🏁", text:"Komme gleich zurück",  mins:15},
  {icon:"⏱️", text:"Bin in 5 Min zurück",  mins:5},
  {icon:"⏱️", text:"Bin in 10 Min zurück", mins:10},
  {icon:"⏱️", text:"Bin in 15 Min zurück", mins:15},
  {icon:"⏱️", text:"Bin in 30 Min zurück", mins:30},
  {icon:"💰", text:"Zu verkaufen"},
];

// ─── Sub-components (proper React components — no hooks-in-render) ─────────────

// ═══════════════════════════════════════════════════════════════════════════
// KARUSSELL — horizontal wischbar mit Einrastpunkten
//
// Auf dem Handy ist Wischen natürlicher als Scrollen und zeigt mehr auf
// weniger Fläche. Die Punkte unten sagen, wie viel noch kommt — ohne sie
// weiß niemand, dass es weitergeht.
// ═══════════════════════════════════════════════════════════════════════════
function Carousel({items, renderItem, cardWidth=150, gap=10, emptyState=null}) {
  const boxRef = useRef(null);
  const [active, setActive] = useState(0);

  if(!items || !items.length) return emptyState;

  const onScroll = () => {
    const el = boxRef.current; if(!el) return;
    const i = Math.round(el.scrollLeft / (cardWidth + gap));
    setActive(Math.max(0, Math.min(items.length-1, i)));
  };
  const scrollTo = (i) => {
    const el = boxRef.current; if(!el) return;
    el.scrollTo({ left: i*(cardWidth+gap), behavior:"smooth" });
  };

  const showDots = items.length > 2;

  return (
    <div>
      <div ref={boxRef} onScroll={onScroll}
        style={{display:"flex",gap,overflowX:"auto",scrollbarWidth:"none",
          msOverflowStyle:"none",WebkitOverflowScrolling:"touch",
          scrollSnapType:"x mandatory",paddingBottom:2,
          // Rand rechts andeuten, dass es weitergeht
          maskImage: items.length>2 ? "linear-gradient(90deg,#000 92%,transparent)" : "none",
          WebkitMaskImage: items.length>2 ? "linear-gradient(90deg,#000 92%,transparent)" : "none"}}>
        {items.map((item,i)=>(
          <div key={item.id||i} style={{flexShrink:0,width:cardWidth,scrollSnapAlign:"start"}}>
            {renderItem(item,i)}
          </div>
        ))}
      </div>
      {showDots&&(
        <div style={{display:"flex",gap:5,justifyContent:"center",marginTop:9}}>
          {items.map((_,i)=>(
            <button key={i} onClick={()=>scrollTo(i)}
              aria-label={`Zu Element ${i+1}`}
              style={{width:active===i?16:5,height:5,borderRadius:99,border:"none",padding:0,
                background:active===i?C.blue:"#333",cursor:"pointer",
                transition:"width .25s, background .25s"}}/>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Einheitlicher Zurück-Button ───────────────────────────────────────────
// Regel: Jede Unterseite hat genau einen Zurück-Button, immer oben links, als
// Pill "‹ Ziel" (Ziel = Seite, zu der er führt). In Kopfleisten inline;
// auf Seiten ohne Kopfleiste schwebend (floating), damit er beim Scrollen
// erreichbar bleibt. Schritt-Zurück in Assistenten bleibt unten.
function BackButton({onClick, label="Zurück", tone="dark", compact=false, floating=false, shell=false}){
  const light = tone==="light", glass = floating || tone==="glass";
  const btn = (
    <button type="button" onClick={onClick} aria-label={label&&label!=="Zurück"?`Zurück zu ${label}`:"Zurück"}
      className="hov back-btn"
      style={{display:"inline-flex",alignItems:"center",justifyContent:"center",gap:4,height:40,minWidth:40,
        padding:compact?0:"0 14px 0 10px",borderRadius:20,flexShrink:0,cursor:"pointer",
        fontFamily:"'Inter',sans-serif",fontSize:15,fontWeight:700,whiteSpace:"nowrap",
        background:light?"#f1f1f3":glass?"rgba(10,10,12,.62)":C.card,
        backdropFilter:glass?"blur(8px)":undefined,WebkitBackdropFilter:glass?"blur(8px)":undefined,
        border:`1px solid ${light?"#dcdce0":glass?"rgba(255,255,255,.22)":C.border}`,
        color:light?"#111":"#fff",boxShadow:floating?"0 4px 14px rgba(0,0,0,.35)":"none"}}>
      <span aria-hidden="true" style={{fontSize:24,lineHeight:1,marginTop:-3}}>‹</span>
      {!compact&&<span>{label}</span>}
    </button>
  );
  return floating ? <div className={`back-float${shell?" back-float-shell":""}`}>{btn}</div> : btn;
}

function EventDetail({ev, me, myVehicles, vehicles, participants, onBack, onJoin, onCancel, onViewVehicle, toast_}) {
  const [showCalMenu, setShowCalMenu] = useState(false);
  const [selV, setSelV] = useState(myVehicles[0]?.id||"");
  const [selC, setSelC] = useState((ev.classes||["Alle Modelle"])[0]);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const evParts = (participants[ev.id]||[]).filter(p=>p.status!=="cancelled"||p.cancelledBy!=="member");
  const confirmedParts = evParts.filter(p=>p.status==="confirmed");
  // Wichtig: Eine vom VORSTAND abgelehnte Anmeldung soll weiterhin als
  // "meine Registrierung" gelten (damit "✗ Abgelehnt" sichtbar wird) —
  // nur eine Anmeldung, die das Mitglied SELBST zurückgezogen hat, soll
  // wieder das leere Anmeldeformular zeigen (siehe cancelEvent).
  const myReg = (participants[ev.id]||[]).find(p=>
    p.userId===me?.id && !(p.status==="cancelled" && p.cancelledBy==="member"));
  const days = daysUntil(ev.date);
  const spotsLeft = (ev.maxParticipants||100) - confirmedParts.length;
  const isPast = new Date(ev.date) < new Date();

  const statusColor = myReg?.status==="confirmed" ? C.green : myReg?.status==="pending" ? C.amber : "#ef4444";
  const statusLabel = myReg?.status==="confirmed"
    ? `✓ Bestätigt${myReg.startNr?" — #"+myReg.startNr:""}`
    : myReg?.status==="pending" ? "🟡 Anmeldung eingegangen" : "✗ Leider abgelehnt";

  return (
    <div className="vh-screen" style={{background:"transparent",paddingBottom:40,animation:"fadeIn .2s"}}>
      {/* Header */}
      <BackButton floating label="Events" onClick={onBack}/>
      <div style={{background:C.dark,borderBottom:`1px solid ${C.border}`,padding:"64px 16px 14px"}}>
        <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap",marginBottom:6}}>
          <span style={{background:`${C.red}22`,color:C.red,borderRadius:6,padding:"2px 8px",fontSize:12,fontWeight:700}}>{ev.category||"Event"}</span>
          <span style={{background:isPast?"#33333322":days<=7?`${C.amber}22`:`${C.border}22`,
            color:isPast?C.muted:days<=7?C.amber:C.muted,borderRadius:6,padding:"2px 8px",fontSize:12,fontWeight:700}}>
            {isPast?"Abgeschlossen":days<=0?"Heute":days===1?"Morgen":`in ${days} T.`}
          </span>
          {!isPast&&<span style={{background:spotsLeft<=5?`${C.red}22`:`${C.green}11`,color:spotsLeft<=5?C.red:C.green,
            borderRadius:6,padding:"2px 8px",fontSize:12,fontWeight:700}}>
            {spotsLeft<=0?"Ausgebucht":`${spotsLeft} Plätze frei`}
          </span>}
        </div>
        <h1 style={{fontFamily:"'Inter',sans-serif",fontSize:24,fontWeight:900,color:C.white,lineHeight:1.1}}>{ev.name}</h1>
        <div style={{display:"flex",gap:8,marginTop:10}}>
          <div style={{position:"relative",flex:1}}>
            <button onClick={()=>setShowCalMenu(s=>!s)}
              style={{width:"100%",background:C.card,border:`1px solid ${C.border}`,borderRadius:8,
                padding:"8px 10px",color:C.white,fontSize:13,fontWeight:700,cursor:"pointer",
                display:"flex",alignItems:"center",justifyContent:"center",gap:6}}>
              📅 Zum Kalender
            </button>
            {showCalMenu&&(
              <div style={{position:"absolute",top:"110%",left:0,right:0,background:C.dark,
                border:`1px solid ${C.border}`,borderRadius:10,overflow:"hidden",zIndex:20,
                boxShadow:"0 4px 16px rgba(0,0,0,.4)"}}>
                <button onClick={()=>{downloadEventICS(ev);setShowCalMenu(false);}}
                  style={{width:"100%",background:"none",border:"none",padding:"10px 12px",
                    color:C.white,fontSize:13,textAlign:"left",cursor:"pointer",display:"block"}}>
                  📥 Als .ics herunterladen (iCal/Outlook)
                </button>
                <a href={googleCalendarLink(ev)} target="_blank" rel="noopener noreferrer"
                  onClick={()=>setShowCalMenu(false)}
                  style={{display:"block",padding:"10px 12px",color:C.white,fontSize:13,
                    textDecoration:"none",borderTop:`1px solid ${C.border}`}}>
                  🌐 Zu Google Kalender hinzufügen
                </a>
              </div>
            )}
          </div>
          <button onClick={async()=>{
              const shareUrl = `https://qar.gallery/pcn/?event=${ev.id}`;
              const shareData = {title:ev.name, text:`${ev.name} — ${fmtDate(ev.date)}`, url:shareUrl};
              if(navigator.share){ try{ await navigator.share(shareData); }catch(e){} }
              else { await navigator.clipboard.writeText(shareUrl); toast_("Link kopiert ✓"); }
            }}
            style={{flex:1,background:C.card,border:`1px solid ${C.border}`,borderRadius:8,
              padding:"8px 10px",color:C.white,fontSize:13,fontWeight:700,cursor:"pointer",
              display:"flex",alignItems:"center",justifyContent:"center",gap:6}}>
            🔗 Teilen
          </button>
        </div>
      </div>

      <div style={{padding:"16px",maxWidth:520,margin:"0 auto"}}>
        {/* Event Info */}
        <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:14,padding:16,marginBottom:14}}>
          {(()=>{
            const raw = String(ev.entryFee||ev.price||"").trim();
            const free = !raw || /^(kostenlos|frei|gratis|0|0\s*€|€\s*0)$/i.test(raw);
            const rows = [
              ["📅", fmtDate(ev.date), "Datum", null],
              ["📍", ev.location, "Ort", null],
              ["💶", free?"Kostenlos":raw, "Eintritt", free?C.green:C.gold],
              ["👥", `${confirmedParts.length} / ${ev.maxParticipants||100}`, "Bestätigte Teilnehmer", null],
              ["⚡", `+${POINTS.event_confirmed} Punkte`, "Bei Teilnahme", C.gold],
            ];
            return rows.filter(([,v])=>v).map(([icon,val,label,col])=>(
              <div key={label} style={{display:"flex",gap:10,marginBottom:8,alignItems:"center"}}>
                <span style={{width:20,textAlign:"center"}}>{icon}</span>
                <span style={{fontSize:13,color:C.muted,minWidth:60}}>{label}</span>
                <span style={{fontSize:15,color:col||C.white,fontWeight:col?800:600}}>{val}</span>
              </div>
            ));
          })()}
          {ev.description&&<p style={{fontSize:14,color:"#bbb",lineHeight:1.75,marginTop:10,paddingTop:10,borderTop:`1px solid ${C.border}`}}>{ev.description}</p>}
        </div>

        {/* ── Mein Anmeldestatus ── */}
        {myReg&&(
          <div style={{background:`${statusColor}11`,border:`2px solid ${statusColor}33`,borderRadius:14,padding:"16px",marginBottom:14}}>
            <div style={{fontWeight:800,fontSize:16,color:statusColor,marginBottom:4}}>{statusLabel}</div>
            <div style={{fontSize:14,color:C.muted,marginBottom:12}}>
              {vehicles[myReg.vehicleId]&&`${vehicles[myReg.vehicleId].hersteller} ${vehicles[myReg.vehicleId].modell}`}
              {myReg.class&&` · ${myReg.class}`}
            </div>
            {myReg.status==="pending"&&(
              <div style={{background:`${C.amber}18`,borderRadius:8,padding:"10px 12px",marginBottom:12,fontSize:14,color:C.amber,lineHeight:1.6}}>
                ⏳ Deine Anmeldung wird vom Admin geprüft und bestätigt.<br/>
                Nach Bestätigung erhältst du <b>+1.000 Punkte</b> und eine Startnummer.
              </div>
            )}
            {myReg.status==="confirmed"&&(
              <div style={{display:"flex",gap:8,marginBottom:12}}>
                <button onClick={()=>generateICS({title:ev.name,date:ev.date,location:ev.location||"",
                    description:`PCN Event · Klasse: ${myReg.class||""}${myReg.startNr?" · Startnr: #"+myReg.startNr:""}`,alarmMinutes:1440})}
                  style={{flex:1,background:"#fff",border:"none",borderRadius:8,padding:"9px",fontSize:14,fontWeight:700,
                    cursor:"pointer",fontFamily:"'Inter',sans-serif",color:"#111",display:"flex",alignItems:"center",justifyContent:"center",gap:4}}>
                  📅 Kalender
                </button>
                <button onClick={()=>{
                    const t=encodeURIComponent(ev.name),d=(ev.date||"").replace(/-/g,""),loc=encodeURIComponent(ev.location||"");
                    window.open(`https://calendar.google.com/calendar/render?action=TEMPLATE&text=${t}&dates=${d}/${d}&location=${loc}`,"_blank");
                  }}
                  style={{flex:1,background:"#4285F4",border:"none",borderRadius:8,padding:"9px",fontSize:14,fontWeight:700,
                    cursor:"pointer",fontFamily:"'Inter',sans-serif",color:"#fff",display:"flex",alignItems:"center",justifyContent:"center",gap:4}}>
                  🗓 Google
                </button>
              </div>
            )}
            {/* Abmelden — nur sinnvoll, solange die Anmeldung noch aktiv ist */}
            {!isPast && myReg.status!=="cancelled" && (
              confirmCancel?(
                <div style={{background:"#ef444418",border:"1px solid #ef444433",borderRadius:10,padding:"12px"}}>
                  <div style={{fontSize:15,color:"#ef4444",marginBottom:10,fontWeight:600}}>Anmeldung wirklich stornieren?</div>
                  <div style={{display:"flex",gap:8}}>
                    <button onClick={()=>{ onCancel(ev.id, myReg.id); setConfirmCancel(false); }}
                      style={{flex:1,background:"#ef4444",border:"none",borderRadius:8,padding:"10px",color:"#fff",fontSize:15,fontWeight:700,cursor:"pointer",fontFamily:"'Inter',sans-serif"}}>
                      Ja, abmelden
                    </button>
                    <button onClick={()=>setConfirmCancel(false)}
                      style={{flex:1,background:C.card,border:`1px solid ${C.border}`,borderRadius:8,padding:"10px",color:C.muted,fontSize:15,cursor:"pointer",fontFamily:"'Inter',sans-serif"}}>
                      Abbrechen
                    </button>
                  </div>
                </div>
              ):(
                <button onClick={()=>setConfirmCancel(true)}
                  style={{background:"none",border:`1px solid #ef444433`,borderRadius:8,padding:"8px 14px",
                    color:"#ef4444",fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:"'Inter',sans-serif"}}>
                  ✕ Anmeldung stornieren
                </button>
              )
            )}
            {/* Nach einer Ablehnung: klarer Weg zur Neuanmeldung, statt Sackgasse */}
            {!isPast && myReg.status==="cancelled" && myReg.cancelledBy==="admin" && (
              <button onClick={()=>{
                  setParticipants(prev=>({...prev,[ev.id]:(prev[ev.id]||[]).filter(p=>p.id!==myReg.id)}));
                }}
                style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:8,padding:"9px 14px",
                  color:C.white,fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:"'Inter',sans-serif"}}>
                Erneut anmelden →
              </button>
            )}
          </div>
        )}

        {/* ── Anmeldung — nur wenn noch nicht angemeldet ── */}
        {!myReg&&!isPast&&me&&myVehicles.length>0&&spotsLeft>0&&(
          <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:14,padding:16,marginBottom:14}}>
            <div style={{fontFamily:"'Inter',sans-serif",fontSize:20,fontWeight:800,color:C.white,marginBottom:4}}>Jetzt anmelden</div>
            {(()=>{
              const raw = String(ev.entryFee||ev.price||"").trim();
              const free = !raw || /^(kostenlos|frei|gratis|0|0\s*€|€\s*0)$/i.test(raw);
              return (
                <div style={{background:free?`${C.green}12`:`${C.gold}12`,
                  border:`1px solid ${free?C.green:C.gold}33`,borderRadius:8,
                  padding:"9px 12px",marginBottom:12,display:"flex",gap:9,alignItems:"center"}}>
                  <span style={{fontSize:15}}>{free?"✓":"💶"}</span>
                  <div style={{flex:1}}>
                    <div style={{fontSize:15,fontWeight:800,color:free?C.green:C.gold}}>
                      {free?"Teilnahme kostenlos":`Startgebühr: ${raw}`}
                    </div>
                    {!free&&(
                      <div style={{fontSize:12,color:"#888",marginTop:1}}>
                        Zahlung direkt beim Veranstalter vor Ort
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}
            <div style={{fontSize:13,color:C.muted,marginBottom:14}}>
              Nach Anmeldung wird deine Teilnahme vom Admin bestätigt.
            </div>
            <label style={{fontSize:15,fontWeight:700,color:C.muted,letterSpacing:.4,display:"block",marginBottom:5}}>Fahrzeug</label>
            <select value={selV} onChange={e=>setSelV(e.target.value)}
              style={{width:"100%",background:"#191919",border:`1px solid ${C.border}`,borderRadius:9,padding:"12px 14px",
                color:C.white,fontSize:14,fontFamily:"'Inter',sans-serif",marginBottom:10,appearance:"none"}}>
              {myVehicles.map(v=><option key={v.id} value={v.id}>{v.hersteller} {v.modell} · {v.kennzeichen}</option>)}
            </select>
            {(ev.classes||[]).length>1&&(
              <>
                <label style={{fontSize:15,fontWeight:700,color:C.muted,letterSpacing:.4,display:"block",marginBottom:5}}>Klasse</label>
                <select value={selC} onChange={e=>setSelC(e.target.value)}
                  style={{width:"100%",background:"#191919",border:`1px solid ${C.border}`,borderRadius:9,padding:"12px 14px",
                    color:C.white,fontSize:14,fontFamily:"'Inter',sans-serif",marginBottom:14,appearance:"none"}}>
                  {(ev.classes||[]).map(c=><option key={c}>{c}</option>)}
                </select>
              </>
            )}
            <button className="btn" onClick={()=>onJoin(ev.id,selV,selC)} style={{width:"100%",padding:"14px",fontSize:15,display:"flex",alignItems:"center",justifyContent:"center",gap:8}}>
              <span>Anmelden →</span>
              <span style={{fontSize:12,opacity:.7,fontWeight:600}}>+1.000 Pkt bei Bestätigung</span>
            </button>
          </div>
        )}
        {!myReg&&!isPast&&spotsLeft<=0&&(
          <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,padding:"14px 16px",marginBottom:14,textAlign:"center"}}>
            <div style={{fontSize:14,fontWeight:700,color:"#ef4444",marginBottom:4}}>Ausgebucht</div>
            <div style={{fontSize:14,color:C.muted}}>Keine freien Plätze mehr.</div>
          </div>
        )}
        {!myReg&&!isPast&&me&&myVehicles.length===0&&(
          <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,padding:"14px 16px",marginBottom:14,textAlign:"center",color:C.muted,fontSize:15}}>
            Zuerst ein Fahrzeug anlegen um dich anzumelden.
          </div>
        )}

        {/* ── Teilnehmerliste (nur Bestätigte) ── */}
        {confirmedParts.length>0&&(
          <div style={{marginTop:8}}>
            <div style={{fontSize:18,fontWeight:800,color:C.white,letterSpacing:.2,paddingBottom:8,borderBottom:`1px solid ${C.gold}66`,marginBottom:16,lineHeight:1.3,display:"block"}}>
              Bestätigte Teilnehmer ({confirmedParts.length})
            </div>
            {confirmedParts.map(p=>{
              const pv=vehicles[p.vehicleId||p.vehicle_id];
              return (
                <div key={p.id} style={{display:"flex",gap:10,alignItems:"center",padding:"10px 0",
                  borderBottom:`1px solid ${C.border}`,cursor:pv?"pointer":"default"}}
                  onClick={()=>pv&&onViewVehicle(pv)}>
                  <div style={{background:`${C.red}22`,border:`1px solid ${C.red}44`,borderRadius:7,padding:"3px 8px",
                    fontWeight:800,fontSize:15,color:C.red,flexShrink:0,minWidth:32,textAlign:"center"}}>
                    {p.startNr?"#"+p.startNr:"·"}
                  </div>
                  <div style={{flex:1,minWidth:0}}>
                    <div style={{fontSize:15,fontWeight:600,color:C.white,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>
                      {pv?`${pv.hersteller} ${pv.modell}`:"Fahrzeug"}
                    </div>
                    <div style={{fontSize:13,color:C.muted}}>{p.class||p.klasse||""}{pv?.kennzeichen?" · "+pv.kennzeichen:""}</div>
                  </div>
                  {pv&&<span style={{color:C.muted,fontSize:16}}>›</span>}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function ChatScreen({thread, me, allUsers, vehicles, onBack, onSend, onMarkRead, onViewVehicle, onUpgrade, onDeleteMessage, onDeleteThread, onConfirmScan, reactions, onReact, bgTheme}) {
  const [msg, setMsg] = useState("");
  const [selectedMsg, setSelectedMsg] = useState(null); // for delete menu / reaction picker
  const endRef = useRef(null);
  const rootRef = useRef(null);
  const threadParticipants = thread.participants||[];
  const isClubChannel = thread.id === CLUB_CHANNEL_ID || thread.isGroup;
  const isAdminThread = isAdminThreadId(thread.id);
  const other = isAdminThread
    ? {name:"PCN Vorstand"}
    : Object.values(allUsers).find(u=>threadParticipants.includes(u.id)&&u.id!==me?.id)||{name:isClubChannel?(thread.name||"PCN Mitglieder"):"Mitglied"};
  const v = vehicles[thread.vehicleId];
  const isGuest = me?.role === "guest";
  const longPressTimer = useRef(null);

  // ── Scroll-Verhalten wie in WhatsApp ──────────────────────────────────────
  // Nur automatisch nach unten springen, wenn der Nutzer ohnehin unten ist.
  // Wer nach oben gescrollt hat, um ältere Nachrichten zu lesen, wird nicht
  // weggerissen — bekommt stattdessen einen Pfeil-Button.
  const scrollBoxRef = useRef(null);
  const [atBottom, setAtBottom] = useState(true);
  const [newBelow, setNewBelow] = useState(0);
  const lastCountRef = useRef(thread.messages.length);

  const checkAtBottom = () => {
    const el = scrollBoxRef.current;
    if(!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    setAtBottom(nearBottom);
    if(nearBottom) setNewBelow(0);
  };

  const jumpToBottom = () => {
    endRef.current?.scrollIntoView({behavior:"smooth"});
    setNewBelow(0);
  };

  useEffect(()=>{
    const count = thread.messages.length;
    const grew = count > lastCountRef.current;
    lastCountRef.current = count;
    if(!grew){
      // Erstes Öffnen: ohne Animation ans Ende
      endRef.current?.scrollIntoView({block:"end"});
      return;
    }
    if(atBottom) endRef.current?.scrollIntoView({behavior:"smooth"});
    else setNewBelow(n => n + 1);   // oben am Lesen → nur zählen
  },[thread.messages.length]);
  useEffect(()=>{ if(onMarkRead) onMarkRead(thread.id); },[thread.id]);

  const startLongPress = (m) => {
    longPressTimer.current = setTimeout(()=>{ setSelectedMsg(m); }, 500);
  };
  const cancelLongPress = () => { clearTimeout(longPressTimer.current); };

  useEffect(()=>{ return ()=>clearTimeout(longPressTimer.current); },[]);

  // ── iOS keyboard fix: resize root to visualViewport height ─────────────────
  useEffect(()=>{
    if(!window.visualViewport) return;
    const onResize = () => {
      if(rootRef.current){
        rootRef.current.style.height = window.visualViewport.height + "px";
      }
    };
    window.visualViewport.addEventListener("resize", onResize);
    window.visualViewport.addEventListener("scroll", onResize);
    onResize();
    return ()=>{
      window.visualViewport.removeEventListener("resize", onResize);
      window.visualViewport.removeEventListener("scroll", onResize);
    };
  },[]);

  return (
    <div ref={rootRef} className="vh-screen-exact" style={{background:"transparent",display:"flex",flexDirection:"column",position:"fixed",inset:0}}>
      {bgTheme!=="none"&&BACKGROUND_THEMES[bgTheme]&&<div aria-hidden="true" style={{position:"fixed",inset:0,zIndex:-1,pointerEvents:"none",opacity:BACKGROUND_THEMES[bgTheme].opacity??.65,background:BACKGROUND_THEMES[bgTheme].css,backgroundSize:"cover",backgroundPosition:"center",backgroundRepeat:"no-repeat"}}/>}
      {/* ── Chat Header ── */}
      <div style={{background:C.dark,borderBottom:`1px solid ${C.border}`,padding:"12px 16px",flexShrink:0}}>
        <div style={{display:"flex",gap:12,alignItems:"center",marginBottom:isClubChannel?6:0}}>
          <BackButton compact label="Chats" onClick={onBack}/>
          {/* Avatar */}
          <div style={{width:44,height:44,borderRadius:isClubChannel?"12px":"50%",
            background:isAdminThread?`${C.gold}22`:isClubChannel?C.red:thread.anonymous?"#1a1a2e":`${C.red}22`,
            color:"#fff",display:"flex",alignItems:"center",justifyContent:"center",
            fontWeight:800,fontSize:isClubChannel?22:17,flexShrink:0}}>
{isAdminThread?"📣":isClubChannel?"🏎️":thread.anonymous?"🔒":other.name[0]?.toUpperCase()}
          </div>
          <div style={{flex:1,minWidth:0}}>
            <div style={{fontWeight:800,fontSize:16,color:C.white,lineHeight:1.2}}>
              {isAdminThread?"📣 PCN Vorstand":isClubChannel?(thread.name||"PCN Mitglieder"):thread.anonymous?"🔒 Anonyme Nachricht":other.name}
            </div>
            <div style={{fontSize:14,color:C.muted,marginTop:2}}>
              {isClubChannel
                ? `${threadParticipants.filter(p=>p!==ADMIN_UUID).length} Mitglieder`
                : isAdminThread ? "Offizielle Mitteilung"
                : v?`Re: ${v.hersteller} ${v.modell}`:(thread.vehicleName?`Re: ${thread.vehicleName}`:"Direktnachricht")}
            </div>
          </div>
          {!isClubChannel&&v&&(
            <button className="btn sm ghost" onClick={()=>onViewVehicle(v)} style={{fontSize:14,flexShrink:0}}>Akte →</button>
          )}
          {onDeleteThread&&(
            <button onClick={()=>onDeleteThread(thread.id)} style={{background:"none",border:"none",color:"#555",cursor:"pointer",fontSize:18,padding:"0 4px",flexShrink:0}}>🗑</button>
          )}
        </div>
        {/* Group member avatars */}
        {isClubChannel&&(
          <div style={{display:"flex",gap:6,paddingLeft:56,alignItems:"center"}}>
            {threadParticipants.slice(0,5).map(uid=>{
              const u=allUsers[uid]||{name:"?"};
              return (
                <div key={uid} style={{width:26,height:26,borderRadius:"50%",
                  background:`${C.red}33`,border:`1.5px solid ${C.border}`,
                  display:"flex",alignItems:"center",justifyContent:"center",
                  fontSize:15,fontWeight:800,color:C.white}}>
                  {u.name[0]?.toUpperCase()}
                </div>
              );
            })}
            {threadParticipants.length>5&&(
              <div style={{fontSize:12,color:C.muted}}>+{threadParticipants.length-5}</div>
            )}
          </div>
        )}
      </div>

      {isGuest && (
        <div style={{background:`${C.gold}14`,borderBottom:`1px solid ${C.gold}33`,padding:"10px 16px",display:"flex",alignItems:"center",gap:10,flexShrink:0}}>
          <span style={{fontSize:16,flexShrink:0}}>👋</span>
          <div style={{flex:1,fontSize:13,color:C.white,lineHeight:1.4}}>
            Du schreibst als <strong>Gast</strong>. Mitglieder bekommen eigene Fahrzeugakte & Event-Zugang.
          </div>
          <button onClick={onUpgrade}
            style={{background:C.gold,border:"none",borderRadius:7,padding:"6px 11px",color:"#0a0a0a",fontWeight:800,fontSize:13,cursor:"pointer",flexShrink:0,fontFamily:"'Inter',sans-serif"}}>
            Mitglied werden
          </button>
        </div>
      )}

      <div ref={scrollBoxRef} onScroll={checkAtBottom}
        style={{flex:1,overflowY:"auto",padding:"14px 16px",display:"flex",flexDirection:"column",gap:8,position:"relative"}}>
        {thread.messages.map(m=>{
          const mine = m.from===me?.id || m.from_id===me?.id;
          const fromAdmin = m.from===ADMIN_UUID || m.from_id===ADMIN_UUID;
          // Nur echte System-Hinweise zentriert — Admin-Nachrichten bekommen eine Blase
          if(m.isSystem && !fromAdmin) return (
            <div key={m.id} style={{textAlign:"center",fontSize:14,color:"#666",margin:"6px 0",lineHeight:1.5}}>— {m.text} —</div>
          );
          const isAdminMsg = fromAdmin || (isAdminThreadId(thread.id) && !mine);
          // Parse payload for scan requests
          let scanPayload = null;
          try { const p=JSON.parse(m.payload||"{}"); if(p.type==="scan_request") scanPayload=p; } catch(e){}
          const senderUser = !mine ? Object.values(allUsers).find(u=>u.id===m.from) : null;
          // Absendername: bei Gruppen immer, bei Admin-Nachrichten "PCN Vorstand"
          const senderName = isAdminMsg && !mine
            ? "📣 PCN Vorstand"
            : isClubChannel ? (mine?"Du":senderUser?.name||"Mitglied") : null;
          const rawTs = m.created_at||m.createdAt||"";
          const tsDate = rawTs ? new Date(rawTs) : null;
          const today = new Date();
          const isToday = tsDate && tsDate.toDateString()===today.toDateString();
          const isYesterday = tsDate && new Date(today-86400000).toDateString()===tsDate.toDateString();
          const timeStr = tsDate ? tsDate.toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit"}) : m.ts||"";
          const dateStr = tsDate ? (isToday?"Heute":isYesterday?"Gestern":tsDate.toLocaleDateString("de-DE",{day:"2-digit",month:"short"})) : "";
          const fullTs = dateStr ? `${dateStr} · ${timeStr}` : timeStr;
          return (
            <div key={m.id} style={{display:"flex",flexDirection:"column",alignItems:mine?"flex-end":"flex-start",marginBottom:2}}>
              {senderName&&(
                <div style={{fontSize:14,fontWeight:700,color:isAdminMsg?C.gold:C.muted,marginBottom:3,paddingLeft:4}}>
                  {senderName}
                </div>
              )}
              <div
                onMouseDown={()=>startLongPress(m)}
                onMouseUp={cancelLongPress}
                onMouseLeave={cancelLongPress}
                onTouchStart={()=>startLongPress(m)}
                onTouchEnd={cancelLongPress}
                onTouchMove={cancelLongPress}
                style={{maxWidth:isAdminMsg?"95%":"82%",
                  background:isAdminMsg?`${C.gold}15`:mine?C.red:"#1e1e1e",
                  border:isAdminMsg?`1px solid ${C.gold}44`:mine?"none":`1px solid ${C.border}`,
                  borderRadius:isAdminMsg?"12px":mine?"18px 18px 4px 18px":"18px 18px 18px 4px",
                  padding:"12px 16px",userSelect:"none",WebkitUserSelect:"none",cursor:"pointer",
                  opacity:selectedMsg?.id===m.id?0.7:1,transition:"opacity .1s"}}>
                <div style={{fontSize:17,color:"#fff",lineHeight:1.6,whiteSpace:"pre-wrap",wordBreak:"break-word"}}>{m.text}</div>
                {scanPayload&&me&&(
                  <button onClick={()=>onConfirmScan&&onConfirmScan(scanPayload.scannerId,scanPayload.vehicleId,scanPayload.scannerName)}
                    style={{marginTop:10,background:C.green,border:"none",borderRadius:8,padding:"11px 14px",
                      color:"#fff",fontWeight:800,fontSize:15,cursor:"pointer",fontFamily:"'Inter',sans-serif",width:"100%",display:"flex",alignItems:"center",justifyContent:"center",gap:6}}>
                    ✅ Scan bestätigen — {scanPayload.scannerName||"Nutzer"} erhält +{POINTS.qr_scan} Punkte
                  </button>
                )}
                <div style={{fontSize:13,color:mine?"rgba(255,255,255,.55)":C.muted,marginTop:5,textAlign:"right",display:"flex",alignItems:"center",justifyContent:"flex-end",gap:4}}>
                  <span>{fullTs}</span>
                  {mine&&!isAdminMsg&&(
                    // Graues Doppelhäkchen = gesendet, blaues = gelesen — wie bei WhatsApp.
                    // Beruht auf dem bereits vorhandenen m.read-Feld (wird beim Öffnen
                    // des Chats durch den Empfänger automatisch gesetzt, siehe onMarkRead).
                    <span style={{color:m.read?"#53bdeb":"rgba(255,255,255,.55)",fontSize:15,lineHeight:1}}>✓✓</span>
                  )}
                </div>
              </div>
              {/* Reaktionen — kleine Badges unterhalb der Blase, wie bei WhatsApp */}
              {reactions?.[m.id]?.length>0&&(
                <div style={{display:"flex",gap:4,marginTop:-8,marginBottom:6,
                  paddingLeft:mine?0:8,paddingRight:mine?8:0,alignSelf:mine?"flex-end":"flex-start"}}>
                  {(()=>{
                    const grouped = {};
                    reactions[m.id].forEach(r=>{ grouped[r.emoji]=(grouped[r.emoji]||0)+1; });
                    return Object.entries(grouped).map(([emo,count])=>(
                      <div key={emo}
                        onClick={()=>{
                          const mineReaction=reactions[m.id].find(r=>r.userId===me?.id);
                          if(onReact) onReact(m.id, mineReaction?.emoji===emo?null:emo);
                        }}
                        style={{background:C.dark,border:`1px solid ${C.border}`,borderRadius:99,
                          padding:"2px 7px",fontSize:14,cursor:"pointer",display:"flex",gap:3,alignItems:"center"}}>
                        <span>{emo}</span>
                        {count>1&&<span style={{fontSize:12,color:C.muted}}>{count}</span>}
                      </div>
                    ));
                  })()}
                </div>
              )}
            </div>
          );
        })}
        <div ref={endRef}/>
      </div>

      {/* ── Springen-Button — erscheint nur wenn man oben liest ── */}
      {!atBottom&&(
        <button onClick={jumpToBottom}
          style={{position:"absolute",right:16,bottom:96,zIndex:20,
            width:46,height:46,borderRadius:"50%",
            background:newBelow>0?C.red:"rgba(30,30,30,.95)",
            border:`1px solid ${newBelow>0?C.red:C.border}`,
            color:"#fff",fontSize:20,cursor:"pointer",
            display:"flex",alignItems:"center",justifyContent:"center",
            boxShadow:"0 4px 14px rgba(0,0,0,.5)",
            backdropFilter:"blur(8px)",transition:"background .2s",
            fontFamily:"'Inter',sans-serif"}}>
          ↓
          {newBelow>0&&(
            <span style={{position:"absolute",top:-5,right:-5,background:"#fff",color:C.red,
              borderRadius:99,minWidth:20,height:20,fontSize:13,fontWeight:900,
              display:"flex",alignItems:"center",justifyContent:"center",padding:"0 5px",
              border:`2px solid ${C.dark}`}}>
              {newBelow>9?"9+":newBelow}
            </span>
          )}
        </button>
      )}

      {/* ── Message delete menu (WhatsApp style) ── */}
      {selectedMsg&&(
        <div style={{position:"fixed",inset:0,zIndex:200,display:"flex",alignItems:"flex-end",justifyContent:"center",padding:"0 0 0"}}
          onClick={()=>setSelectedMsg(null)}>
          <div style={{background:C.dark,border:`1px solid ${C.border}`,borderRadius:"16px 16px 0 0",
            padding:"16px",width:"100%",maxWidth:480}}
            onClick={e=>e.stopPropagation()}>
            <div style={{fontSize:14,color:C.muted,marginBottom:12,textAlign:"center"}}>
              „{selectedMsg.text.slice(0,40)}{selectedMsg.text.length>40?"…":""}"
            </div>
            {/* Schnellreaktionen — Long-Press-Menü, wie bei WhatsApp */}
            {onReact&&(
              <div style={{display:"flex",justifyContent:"space-around",background:C.card,
                border:`1px solid ${C.border}`,borderRadius:99,padding:"8px 6px",marginBottom:12}}>
                {["👍","❤️","😂","😮","😢","🙏"].map(emo=>{
                  const myReaction = (reactions?.[selectedMsg.id]||[]).find(r=>r.userId===me?.id);
                  const isMine = myReaction?.emoji===emo;
                  return (
                    <button key={emo}
                      onClick={()=>{
                        if(isMine) onReact(selectedMsg.id, null); // erneutes Tippen entfernt die eigene Reaktion
                        else onReact(selectedMsg.id, emo);
                        setSelectedMsg(null);
                      }}
                      style={{background:isMine?`${C.red}22`:"none",border:"none",fontSize:22,
                        cursor:"pointer",padding:"4px 6px",borderRadius:99,transform:isMine?"scale(1.15)":"scale(1)"}}>
                      {emo}
                    </button>
                  );
                })}
              </div>
            )}
            {selectedMsg.from===me?.id&&onDeleteMessage&&(
              <button onClick={()=>{ onDeleteMessage(thread.id, selectedMsg.id); setSelectedMsg(null); }}
                style={{width:"100%",background:"#ef444422",border:"1px solid #ef444444",borderRadius:10,
                  padding:"13px",color:"#ef4444",fontSize:14,fontWeight:700,cursor:"pointer",
                  fontFamily:"'Inter',sans-serif",marginBottom:8}}>
                🗑 Nachricht löschen
              </button>
            )}
            <button onClick={async()=>{ await navigator.clipboard.writeText(selectedMsg.text).catch(()=>{}); setSelectedMsg(null); }}
              style={{width:"100%",background:C.card,border:`1px solid ${C.border}`,borderRadius:10,
                padding:"13px",color:C.white,fontSize:14,fontWeight:700,cursor:"pointer",
                fontFamily:"'Inter',sans-serif",marginBottom:8}}>
              📋 Kopieren
            </button>
            <button onClick={()=>setSelectedMsg(null)}
              style={{width:"100%",background:"none",border:"none",color:C.muted,fontSize:15,cursor:"pointer",fontFamily:"'Inter',sans-serif",padding:"8px"}}>
              Abbrechen
            </button>
          </div>
        </div>
      )}

      <div style={{padding:"10px 12px",background:C.dark,borderTop:`1px solid ${C.border}`,display:"flex",gap:8,flexShrink:0,paddingBottom:"calc(10px + env(safe-area-inset-bottom,0))"}}>
        <input placeholder="Nachricht…" value={msg} onChange={e=>setMsg(e.target.value)}
          onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey&&msg.trim()){e.preventDefault();onSend(thread.id,msg);setMsg("");}}}
          style={{flex:1,background:"#191919",border:`1px solid ${C.border}`,borderRadius:9,padding:"10px 14px",color:C.white,fontSize:14,fontFamily:"'Inter',sans-serif"}}/>
        <button className="btn" style={{padding:"10px 18px",flexShrink:0}}
          onClick={()=>{if(msg.trim()){onSend(thread.id,msg);setMsg("");}}} >↑</button>
      </div>
    </div>
  );
}

// ─── MAIN APP ─────────────────────────────────────────────────────────────────
// ═══════════════════════════════════════════════════════════════════════════
// APP-SELBSTTEST
//
// Warum: Klammer-Zählen und Funktionsnamen prüfen findet Syntaxfehler, aber
// keine undefinierten Variablen. Genau so ist "Can't find variable: news"
// durchgerutscht und hat die App lahmgelegt.
//
// Dieser Test rendert jeden Screen und jedes Modal wirklich, fängt Fehler ab
// und listet auf, was kaputt ist. Erreichbar über ?selftest in der URL.
// ═══════════════════════════════════════════════════════════════════════════

class TestBoundary extends React.Component {
  constructor(p){ super(p); this.state = {err:null}; }
  static getDerivedStateFromError(err){ return {err}; }
  componentDidCatch(err){ this.props.onError?.(err); }
  render(){
    if(this.state.err) return null;
    return this.props.children;
  }
}

function SelfTest({onClose}) {
  const [results, setResults] = useState([]);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(false);

  // Prüfungen, die ohne Rendern auskommen — finden die häufigsten Fehler
  const staticChecks = () => {
    const out = [];
    const check = (label, fn, hint) => {
      try {
        const r = fn();
        out.push({ ok: r !== false, label, detail: typeof r === "string" ? r : "" });
      } catch(e) {
        out.push({ ok:false, label, detail: e.message, hint });
      }
    };

    // Globale Abhängigkeiten
    check("Konfiguration geladen", () => {
      const c = window.PCN_CONFIG;
      if(!c) throw new Error("PCN_CONFIG fehlt — pcn_config.js lädt nicht");
      if(!c.supabaseUrl || !c.supabaseKey) throw new Error("supabaseUrl/Key leer");
      return c.supabaseUrl.replace("https://","").split(".")[0];
    }, "pcn_config.js prüfen");

    check("Datenbank-Schicht", () => {
      const db = window.PCN_DB;
      if(!db) throw new Error("PCN_DB fehlt — pcn_storage.js hat einen Syntaxfehler");
      const need = ["auth","vehicles","threads","events","reminders","logbook"];
      const miss = need.filter(k => !db[k]);
      if(miss.length) throw new Error("fehlt: " + miss.join(", "));
      return need.length + " Bereiche";
    }, "pcn_storage.js prüfen");

    check("Fahrzeug-Funktionen", () => {
      const v = window.PCN_DB?.vehicles;
      const need = ["list","listClub","save","delete","getPublic","getStatus","setStatus"];
      const miss = need.filter(k => typeof v?.[k] !== "function");
      if(miss.length) throw new Error("fehlt: " + miss.join(", "));
      return need.length + " Funktionen";
    });

    check("Chat-Funktionen", () => {
      const t = window.PCN_DB?.threads;
      const need = ["list","get","create","send","read","delete"];
      const miss = need.filter(k => typeof t?.[k] !== "function");
      if(miss.length) throw new Error("fehlt: " + miss.join(", "));
      return need.length + " Funktionen";
    });

    check("QR-Bibliothek", () => {
      if(typeof window.jsQR !== "function") throw new Error("jsQR nicht geladen — Scan geht nicht");
      return "bereit";
    }, "jsQR.js prüfen");

    check("QR-Erzeugung", () => {
      // qrcode_bundle.js setzt window.QRCodeLib (nicht "qrcode" oder "QRCode").
      // Wird in index.html vorab geladen, QRCodeCanvas lädt sonst bei Bedarf nach.
      if(!window.QRCodeLib){
        const tag = [...document.querySelectorAll("script[src]")]
          .find(s => s.src.includes("qrcode_bundle"));
        if(!tag) throw new Error("qrcode_bundle.js nicht eingebunden — index.html prüfen");
        throw new Error("Script eingebunden, aber QRCodeLib nicht gesetzt — Ladefehler");
      }
      if(typeof window.QRCodeLib.toCanvas !== "function") throw new Error("toCanvas fehlt");
      return "bereit";
    }, "qrcode_bundle.js prüfen");

    // Konstanten, die überall gebraucht werden
    check("Punktesystem", () => {
      const need = ["qr_scan","vehicle_added","event_confirmed","news_read","birthday"];
      const miss = need.filter(k => typeof POINTS?.[k] !== "number");
      if(miss.length) throw new Error("fehlt: " + miss.join(", "));
      return Object.keys(POINTS).length + " Werte · Kurs " + PTS_PER_UNIT + ":" + EUR_PER_UNIT;
    });

    check("Stufen", () => {
      if(!Array.isArray(TIERS) || !TIERS.length) throw new Error("TIERS leer");
      return TIERS.map(t=>t.name).join(", ");
    });

    check("Privacy-Standard", () => {
      if(DEF_PRIVACY.kennzeichen !== false) throw new Error("Kennzeichen ist öffentlich — DSGVO Art. 25!");
      if(DEF_PRIVACY.fin !== false) throw new Error("FIN ist öffentlich!");
      const öffentlich = Object.entries(DEF_PRIVACY).filter(([,v])=>v).map(([k])=>k);
      return öffentlich.length + " Felder sichtbar: " + öffentlich.join(", ");
    });

    check("Speicher verfügbar", () => {
      store.setItem("__t__","1");
      const ok = store.getItem("__t__") === "1";
      store.removeItem("__t__");
      if(!ok) throw new Error("Weder localStorage noch Speicher-Fallback");
      return lsAvailable() ? "localStorage" : "Arbeitsspeicher (privates Fenster)";
    });

    check("Admin-Thread-IDs", () => {
      const id = adminThreadId("7701c779-1568-4c42-aa2d-b8506bc3e988");
      const valid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);
      if(!valid) throw new Error("Ungültige UUID: " + id);
      // Auch Demo-Aliase prüfen
      if(!/^[0-9a-f-]+$/.test(adminThreadId("u1"))) throw new Error("Demo-Alias erzeugt ungültige UUID");
      return "gültig";
    });

    check("Club-Kanal-ID", () => {
      const valid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(CLUB_CHANNEL_ID);
      if(!valid) throw new Error("Ungültige UUID: " + CLUB_CHANNEL_ID);
      return "gültig";
    });

    check("Demo-Daten", () => {
      const n = Object.keys(DEMO_VEHICLES||{}).length;
      if(!n) throw new Error("Keine Demo-Fahrzeuge");
      return n + " Fahrzeuge, " + (DEMO_NEWS||[]).length + " News";
    });

    return out;
  };

  // Rendert eine Komponente isoliert und meldet Fehler
  const renderCheck = (label, el) => new Promise(resolve => {
    let failed = null;
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;left:-99999px;top:0;width:390px;height:800px;pointer-events:none";
    document.body.appendChild(host);
    try {
      const RD = window.ReactDOM;
      if(!RD?.createRoot){ host.remove(); return resolve({ ok:false, label, detail:"ReactDOM nicht verfügbar" }); }
      const root = RD.createRoot(host);
      root.render(
        React.createElement(TestBoundary, { onError: (e)=>{ failed = e; } }, el)
      );
      setTimeout(() => {
        try { root.unmount(); } catch(e){}
        host.remove();
        resolve({ ok: !failed, label, detail: failed ? failed.message : "" });
      }, 120);
    } catch(e) {
      host.remove();
      resolve({ ok:false, label, detail: e.message });
    }
  });

  const run = async () => {
    setRunning(true); setDone(false);
    const out = [];

    // 1. Statische Prüfungen
    out.push({ section: "Grundlagen" });
    staticChecks().forEach(r => out.push(r));
    setResults([...out]);

    // 2. Komponenten wirklich rendern
    out.push({ section: "Komponenten rendern" });
    setResults([...out]);

    const demoV = Object.values(DEMO_VEHICLES)[0];
    const demoUser = DEMO_USERS["u1"] || Object.values(DEMO_USERS)[0];
    const demoEv = { id:"T1", name:"Test-Event", date:new Date().toISOString().slice(0,10),
                     location:"Nürburgring", category:"Trackday", entryFee:"€ 95",
                     maxParticipants:50, classes:["Alle"] };
    const demoThread = { id: adminThreadId("u1"), participants:["u1", ADMIN_UUID],
                         messages:[{id:"m1",from:ADMIN_UUID,text:"Test",isSystem:true,created_at:new Date().toISOString()}],
                         anonymous:false };

    const tests = [
      ["Karussell (leer)", React.createElement(Carousel, {
        items: [], renderItem: ()=>null, emptyState: React.createElement("div",null,"leer") })],
      ["Karussell (mit Fahrzeugen)", React.createElement(Carousel, {
        items: Object.values(DEMO_VEHICLES).slice(0,3),
        renderItem: (v)=>React.createElement("div",null,v.modell) })],
      ["Event-Detail", React.createElement(EventDetail, {
        ev: demoEv, me: demoUser, myVehicles:[demoV], vehicles: DEMO_VEHICLES,
        participants: {}, onBack:()=>{}, onJoin:()=>{}, onCancel:()=>{}, onViewVehicle:()=>{} })],
      ["Chat-Fenster", React.createElement(ChatScreen, {
        thread: demoThread, me: demoUser, allUsers: DEMO_USERS, vehicles: DEMO_VEHICLES,
        onBack:()=>{}, onSend:()=>{}, onMarkRead:()=>{}, onViewVehicle:()=>{},
        onUpgrade:()=>{}, onDeleteMessage:()=>{}, onDeleteThread:()=>{}, onConfirmScan:()=>{} })],
      ["QR-Code", React.createElement(QRCodeCanvas, { value:"QAR-TEST1234", size:120 })],
    ];

    for(const [label, el] of tests){
      const r = await renderCheck(label, el);
      out.push(r);
      setResults([...out]);
    }

    // 3. Datenbank erreichbar?
    out.push({ section: "Datenbank" });
    setResults([...out]);
    try {
      const t0 = Date.now();
      const { data, error } = await window.PCN_DB.events.list();
      const ms = Date.now() - t0;
      if(error) out.push({ ok:false, label:"Events laden", detail: String(error).slice(0,60) });
      else out.push({ ok:true, label:"Events laden", detail: (data?.length||0) + " Events · " + ms + "ms" });
    } catch(e){ out.push({ ok:false, label:"Events laden", detail:e.message }); }

    try {
      const { data, error } = await window.PCN_DB.vehicles.listClub(5);
      if(error) out.push({ ok:false, label:"Community-Fahrzeuge", detail: String(error).slice(0,60) });
      else out.push({ ok:true, label:"Community-Fahrzeuge", detail: (data?.length||0) + " geladen" });
    } catch(e){ out.push({ ok:false, label:"Community-Fahrzeuge", detail:e.message }); }

    try {
      const r = await fetch(`${sbUrl()}/rest/v1/news?select=id&limit=1`, { headers: sbHead() });
      if(r.ok) out.push({ ok:true, label:"News-Tabelle", detail:"erreichbar" });
      else out.push({ ok:false, label:"News-Tabelle", detail:"HTTP " + r.status + " — Newsletter erscheinen nicht" });
    } catch(e){ out.push({ ok:false, label:"News-Tabelle", detail:e.message }); }

    setResults([...out]);
    setRunning(false); setDone(true);
  };

  useEffect(()=>{ run(); },[]);

  const checks = results.filter(r => !r.section);
  const failed = checks.filter(r => !r.ok);

  return (
    <div style={{position:"fixed",inset:0,background:C.black,zIndex:9999,overflowY:"auto",
      padding:"20px 16px",fontFamily:"'Inter',sans-serif"}}>
      <div style={{maxWidth:520,margin:"0 auto"}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:6}}>
          <div style={{fontFamily:"'Inter',sans-serif",fontSize:26,fontWeight:900,color:C.white}}>
            🔬 App-Selbsttest
          </div>
          <button onClick={onClose}
            style={{background:"none",border:"none",color:"#666",fontSize:22,cursor:"pointer",padding:"0 4px"}}>✕</button>
        </div>
        <div style={{fontSize:14,color:C.muted,marginBottom:18,lineHeight:1.5}}>
          Prüft Abhängigkeiten, rendert Komponenten und testet die Datenbank.
        </div>

        {running&&(
          <div style={{display:"flex",gap:10,alignItems:"center",marginBottom:14,
            background:C.card,borderRadius:10,padding:"12px 14px"}}>
            <div style={{width:15,height:15,border:`2px solid ${C.red}44`,borderTopColor:C.red,
              borderRadius:"50%",animation:"spin .7s linear infinite"}}/>
            <span style={{fontSize:15,color:C.muted}}>Test läuft…</span>
          </div>
        )}

        {done&&(
          <div style={{background: failed.length ? "#ef44440d" : `${C.green}0d`,
            border:`1px solid ${failed.length ? "#ef444433" : C.green+"33"}`,
            borderRadius:12,padding:"14px",marginBottom:16}}>
            <div style={{fontSize:15,fontWeight:800,color: failed.length ? "#ef4444" : C.green,marginBottom:4}}>
              {failed.length
                ? `${failed.length} von ${checks.length} Prüfungen fehlgeschlagen`
                : `Alle ${checks.length} Prüfungen bestanden ✓`}
            </div>
            <div style={{fontSize:13,color:"#888",lineHeight:1.5}}>
              {failed.length
                ? "Die roten Punkte unten zeigen, was kaputt ist."
                : "Alle Komponenten rendern, Datenbank erreichbar."}
            </div>
          </div>
        )}

        {results.map((r,i)=>
          r.section ? (
            <div key={i} style={{fontSize:12,fontWeight:800,color:"#555",letterSpacing:.2,
              margin:"16px 0 7px"}}>{r.section}</div>
          ) : (
            <div key={i} style={{display:"flex",gap:9,padding:"8px 0",
              borderBottom:`1px solid ${C.border}`,alignItems:"flex-start"}}>
              <span style={{flexShrink:0,fontSize:15,width:16}}>{r.ok ? "✅" : "❌"}</span>
              <div style={{flex:1,minWidth:0}}>
                <div style={{fontSize:15,color: r.ok ? "#ccc" : "#ef4444",fontWeight: r.ok?400:600}}>
                  {r.label}
                </div>
                {r.detail&&(
                  <div style={{fontSize:13,color:"#666",marginTop:2,lineHeight:1.45,wordBreak:"break-word"}}>
                    {r.detail}
                  </div>
                )}
                {r.hint&&!r.ok&&(
                  <div style={{fontSize:12,color:C.gold,marginTop:3}}>→ {r.hint}</div>
                )}
              </div>
            </div>
          )
        )}

        {done&&(
          <div style={{display:"flex",gap:8,marginTop:20}}>
            <button onClick={run} className="btn ghost" style={{flex:1,fontSize:15}}>
              ↻ Nochmal prüfen
            </button>
            <button onClick={onClose} className="btn" style={{flex:1,fontSize:15}}>
              Schließen
            </button>
          </div>
        )}

        <div style={{fontSize:12,color:"#444",textAlign:"center",marginTop:16,lineHeight:1.5}}>
          Aufrufbar über qar.gallery/pcn/?selftest
        </div>
      </div>
    </div>
  );
}

export default function PCN() {
  // Selbsttest über ?selftest in der URL — findet Fehler, die Klammer-Zählen
  // nicht sieht. Genau so ist "Can't find variable: news" durchgerutscht.
  const [selfTest, setSelfTest] = useState(()=>{
    try { return new URLSearchParams(window.location.search).has("selftest"); }
    catch(e){ return false; }
  });
  if(selfTest) return <SelfTest onClose={()=>{
    setSelfTest(false);
    try {
      const u = new URL(window.location.href);
      u.searchParams.delete("selftest");
      window.history.replaceState({}, "", u.toString());
    } catch(e){}
  }}/>;

  return <ErrorBoundary><PCNInner/></ErrorBoundary>;
}

// ─── Live-Ausfahrt: Multi-Marker-Karte mit Routenplanung ───────────────
// Leaflet ist eine imperative DOM-Bibliothek (kein natives React) — daher
// useRef für den Karten-Container und useEffect für Aufbau/Aufräumen.
// Ein Marker pro Teilnehmer, farblich unterschieden. Für den Organisator:
// Tippen auf die Karte setzt Wegpunkte, Route wird über die kostenlose
// OSRM-Demo-Routing-API berechnet und eingezeichnet.
const LIVE_MAP_COLORS = ["#D5001C","#2563EB","#16A34A","#D97706","#7C3AED","#0891B2","#DB2777"];
// ─── Provenienz-Siegel — dezentes Abzeichen für vollständig dokumentierte
// Fahrzeuge. Zwei Größen: "sm" für Listen/Karussells, "lg" für die eigentliche
// Fahrzeugakte. Rein informativ zur Dokumentationsvollständigkeit — kein
// Echtheits- oder Wertgutachten, das wird im begleitenden Infotext klar.
// Gezackte Medaillenform statt einfachem Kreis — bewusst KEINE Wappen- oder
// Markenanlehnung, sondern eine generische, mathematisch erzeugte
// Sternenkranz-Silhouette wie bei klassischen Gütesiegeln/Münzen.
const SEAL_EDGE_PATH = "M50,2 L60.4,11.4 L74,8.4 L78.3,21.7 L91.6,26 L88.6,39.6 L98,50 L88.6,60.4 L91.6,74 L78.3,78.3 L74,91.6 L60.4,88.6 L50,98 L39.6,88.6 L26,91.6 L21.7,78.3 L8.4,74 L11.4,60.4 L2,50 L11.4,39.6 L8.4,26 L21.7,21.7 L26,8.4 L39.6,11.4 Z";
function SealBadge({size="sm", onClick}){
  const dims = size==="lg" ? {box:32,font:15} : {box:20,font:10};
  return (
    <span onClick={onClick} title="Vollständig dokumentiertes Fahrzeug"
      style={{display:"inline-flex",alignItems:"center",justifyContent:"center",
        width:dims.box,height:dims.box,flexShrink:0,cursor:onClick?"pointer":"default",
        position:"relative"}}>
      <svg viewBox="0 0 100 100" width={dims.box} height={dims.box} style={{position:"absolute",inset:0}}>
        <defs>
          <linearGradient id={`sealGrad-${size}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#e8cd94"/>
            <stop offset="100%" stopColor="#c8a96e"/>
          </linearGradient>
        </defs>
        <path d={SEAL_EDGE_PATH} fill={`url(#sealGrad-${size})`} stroke="#a3854f" strokeWidth="1.5"
          style={{filter:"drop-shadow(0 1px 2px rgba(0,0,0,.35))"}}/>
      </svg>
      <span style={{fontSize:dims.font,lineHeight:1,position:"relative",color:"#4a3a1f"}}>✓</span>
    </span>
  );
}

// ─── Einzelner Standort-Marker (z.B. "Zuletzt geparkt") ──────────────────
// Einfachere Variante von LiveGroupMap für einen einzigen, statischen
// Punkt — nutzt denselben zuverlässigen Leaflet-Ansatz statt des
// vorherigen iframe-Embeds, der auf manchen Geräten nicht zuverlässig lud.
function SingleMarkerMap({lat, lng}){
  const mapDivRef = useRef(null);
  useEffect(()=>{
    if(!window.L || !mapDivRef.current || lat==null || lng==null) return;
    const map = window.L.map(mapDivRef.current, {zoomControl:false, dragging:false, scrollWheelZoom:false, doubleClickZoom:false, touchZoom:false});
    window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{
      attribution:'&copy; OpenStreetMap', maxZoom:19,
    }).addTo(map);
    map.setView([lat,lng], 16);
    const icon = window.L.divIcon({
      className:"", html:`<div style="width:22px;height:22px;border-radius:50%;background:${C.gold};border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4)"></div>`,
      iconSize:[22,22], iconAnchor:[11,11],
    });
    window.L.marker([lat,lng],{icon}).addTo(map);
    return ()=>map.remove();
  },[lat,lng]);
  return <div ref={mapDivRef} style={{width:"100%",height:"100%",position:"relative",zIndex:0,isolation:"isolate"}}/>;
}

function LiveGroupMap({members, organizerId, meId, isOrganizer, routeMode, onMapReady}){
  const mapDivRef = useRef(null);
  const mapRef = useRef(null);
  const markersRef = useRef({});
  const routingRef = useRef(null);
  const waypointsRef = useRef([]);

  useEffect(()=>{
    if(!window.L || !mapDivRef.current) return;
    const map = window.L.map(mapDivRef.current, {zoomControl:true});
    window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{
      attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>', maxZoom:19,
    }).addTo(map);
    mapRef.current = map;
    if(onMapReady) onMapReady(map);
    return ()=>{ map.remove(); mapRef.current=null; };
  },[]);

  // Marker aktualisieren, wenn sich Teilnehmer-Positionen ändern
  useEffect(()=>{
    const map = mapRef.current; if(!map || !window.L) return;
    const joined = (members||[]).filter(m=>m.status==="joined"&&m.lat!=null);
    const seenIds = new Set();
    joined.forEach((m,i)=>{
      seenIds.add(m.userId);
      const color = LIVE_MAP_COLORS[i % LIVE_MAP_COLORS.length];
      const isMe = m.userId===meId;
      const icon = window.L.divIcon({
        className:"", html:`<div style="width:${isMe?26:20}px;height:${isMe?26:20}px;border-radius:50%;background:${color};border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4)"></div>`,
        iconSize:[isMe?26:20,isMe?26:20], iconAnchor:[isMe?13:10,isMe?13:10],
      });
      if(markersRef.current[m.userId]){
        markersRef.current[m.userId].setLatLng([m.lat,m.lng]);
      } else {
        markersRef.current[m.userId] = window.L.marker([m.lat,m.lng],{icon}).addTo(map)
          .bindTooltip(m.userId===organizerId?"👑 Organisator":"Teilnehmer");
      }
    });
    // Marker von Teilnehmern entfernen, die nicht mehr "joined"+lat sind
    Object.keys(markersRef.current).forEach(uid=>{
      if(!seenIds.has(uid)){ map.removeLayer(markersRef.current[uid]); delete markersRef.current[uid]; }
    });
    // Ansicht auf alle sichtbaren Marker zoomen (nur beim ersten Erscheinen von Positionen)
    if(joined.length>0){
      const bounds = window.L.latLngBounds(joined.map(m=>[m.lat,m.lng]));
      map.fitBounds(bounds,{padding:[40,40],maxZoom:16});
    }
  },[members]);

  // Routenplanung: Organisator tippt auf die Karte, um Wegpunkte zu setzen
  useEffect(()=>{
    const map = mapRef.current; if(!map || !window.L) return;
    if(!routeMode || !isOrganizer){
      if(routingRef.current){ map.removeControl(routingRef.current); routingRef.current=null; }
      waypointsRef.current = [];
      return;
    }
    const addWaypoint = (latlng) => {
      waypointsRef.current = [...waypointsRef.current, latlng];
      if(waypointsRef.current.length<2) return; // erst ab 2 Punkten gibt es eine Route
      if(routingRef.current) map.removeControl(routingRef.current);
      routingRef.current = window.L.Routing.control({
        waypoints: waypointsRef.current,
        routeWhileDragging: true,
        addWaypoints: true,
        show: false, // eigenes Turn-by-Turn-Panel ausgeblendet, nur die Linie zählt
        lineOptions: { styles: [{color:C.gold, weight:5, opacity:.85}] },
      }).addTo(map);
      map.panTo(latlng);
    };
    map.__addRouteWaypoint = addWaypoint; // von der Adresssuche außerhalb dieses Effects nutzbar
    const onClick = (e) => addWaypoint(e.latlng);
    map.on("click", onClick);
    return ()=>{ map.off("click", onClick); delete map.__addRouteWaypoint; };
  },[routeMode, isOrganizer]);

  return <div ref={mapDivRef} style={{width:"100%",height:"100%",position:"relative",zIndex:0,isolation:"isolate"}}/>;
}

// ── Adresssuche für die Routenplanung (Nominatim/OSM Geocoding) ──
// Nutzergesteuert (Klick auf "Suchen"), kein automatisches/Batch-Geocoding —
// das entspricht der Nominatim-Nutzungsrichtlinie für "direkt vom Nutzer
// ausgelöste" Anfragen. Eigener, aussagekräftiger User-Agent-Header ist im
// Browser nicht setzbar, daher zumindest ein eindeutiger Referer-Kontext
// über die Anfrage-URL selbst (App-Name als "email"-Parameter laut Policy-
// Empfehlung für Kontaktierbarkeit).
async function geocodeAddress(query){
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}&email=support@qar.gallery`;
  const res = await fetch(url, { headers: { "Accept-Language":"de" } });
  if(!res.ok) return null;
  const data = await res.json();
  if(!data?.length) return null;
  return { lat: parseFloat(data[0].lat), lng: parseFloat(data[0].lon), label: data[0].display_name };
}

function PCNInner() {
  // ── Core state ──────────────────────────────────────────────────────────────
  const [screen, setScreen]       = useState(()=>window.__PCN_PRELOAD_SESSION__ ? "app" : "splash");
  // Öffentliche Akte: merken, von wo sie geöffnet wurde (Community, Start, eigene Akte …),
  // damit "Zurück" genau dorthin führt — nicht in eine zuletzt geöffnete eigene Akte.
  const [publicReturn, setPublicReturn] = useState("app");
  const prevScreenRef = useRef(screen);
  useEffect(()=>{
    if(screen==="public" && prevScreenRef.current!=="public") setPublicReturn(prevScreenRef.current==="vehicle"?"vehicle":"app");
    prevScreenRef.current = screen;
  },[screen]);
  const [tab, setTab]             = useState("dashboard");
  const [favorites, setFavorites] = useState(()=>{
    try{ return JSON.parse(store.getItem("pcn_favorites")||"[]"); }catch(e){ return []; }
  });
  const [me, setMe]               = useState(()=>window.__PCN_PRELOAD_SESSION__||null);
  // Verfolgt, ob die Realtime-WebSocket-Verbindung gerade aktiv ist — damit
  // das Chat-Fast-Polling (3s) nur als Rückfallebene läuft, statt dauerhaft
  // parallel zum WebSocket dieselbe Aktualisierung zu wiederholen.
  const realtimeActiveRef = useRef(false);
  const [allUsers, setAllUsers]   = useState({...DEMO_USERS});
  const [vehicles, setVehicles]   = useState({});
  const [logbook, setLogbook]     = useState({});
  // Verkaufsboerse: { [vehicleId]: [{id,category,description,...}, ...] }
  const [listings, setListings]   = useState({});
  const [showAddListing, setShowAddListing] = useState(null); // vehicleId, oder {vehicleId, editId} beim Bearbeiten
  const [listingForm, setListingForm] = useState({category:"auto", description:"", price:"", images:[], linkedVehicleId:""});
  // Gesuche "Ich suche": [{id,userId,userName,category,description,budget,vehicleId,...}]
  const [wantedAds, setWantedAds] = useState([]);
  const [showWantedForm, setShowWantedForm] = useState(null); // null | {editId?}
  const [wantedForm, setWantedForm] = useState(WANTED_FORM_EMPTY);
  const [reminders, setReminders] = useState([]);
  const [participants, setParticipants] = useState({});
  const [events, setEvents]       = useState({});
  const [eventHistory]            = useState(DEMO_HISTORY);
  const [threads, setThreads]     = useState({});
  // Reaktionen je Nachricht: { [messageId]: [{userId, emoji}, ...] }
  const [reactions, setReactions] = useState({});
  const [activeThread, setActiveThread] = useState(null);

  // Reaktionen für den geöffneten Chat laden — bei jedem Thread-Wechsel neu,
  // damit man beim Zurückkommen die aktuellen Reaktionen sieht.
  useEffect(()=>{
    if(!activeThread || activeThread==="GROUP_PCN") return;
    const DB = window.PCN_DB; if(!DB?.threads?.getReactions) return;
    (async()=>{
      const {data} = await DB.threads.getReactions(activeThread);
      if(!data) return;
      const grouped = {};
      data.forEach(r=>{ (grouped[r.message_id]=grouped[r.message_id]||[]).push({userId:r.user_id, emoji:r.emoji}); });
      setReactions(prev=>({...prev, ...grouped}));
    })();
  },[activeThread]);
  const [guestThreads, setGuestThreads] = useState(() => {
    try { return JSON.parse(store.getItem("pcn_guest_threads")||"[]"); } catch(e){ return []; }
  });
  const [deletedThreadIds, setDeletedThreadIds] = useState(() => {
    try { return JSON.parse(store.getItem("pcn_deleted_threads")||"[]"); } catch(e){ return []; }
  });
  const [viewV, setViewV]         = useState(null);
  const [photoManagerVehicle, setPhotoManagerVehicle] = useState(null); // vehicleId für screen==="photos"
  const [viewEv, setViewEv]       = useState(null);
  const [publicV, setPublicV]     = useState(null);
  const [recentVehicles, setRecentVehicles] = useState(() => {
    try { return JSON.parse(store.getItem("pcn_recent_vehicles")||"[]"); } catch(e){ return []; }
  });

  // ── Form state ──────────────────────────────────────────────────────────────
  const [loginForm, setLoginForm] = useState({mode:"login",code:"",email:"",name:""});
  const [showWorkshopSignup, setShowWorkshopSignup] = useState(false);
  const [workshopSignupForm, setWorkshopSignupForm] = useState({workshopName:"",workshopAddress:"",contactName:"",email:"",password:"",phone:"",tradeRegisterNumber:""});
  const [workshopSignupBusy, setWorkshopSignupBusy] = useState(false);
  const [consent, setConsent] = useState(false);
  const [showPrivacyInfo, setShowPrivacyInfo] = useState(false);
  const [showContactPrivacyInfo, setShowContactPrivacyInfo] = useState(false);
  const [showPwChange, setShowPwChange] = useState(false);
  // Nur für diese Sitzung — beim nächsten Login/Neuladen erscheint der
  // Willkommens-Block wieder, bewusst kein dauerhaftes Speichern.
  const [welcomeDismissed, setWelcomeDismissed] = useState(false);
  useEffect(()=>{
    if(me?.welcomeSeen) setWelcomeDismissed(true);
  },[me?.welcomeSeen]);
  // Nur für diese Sitzung — true genau dann, wenn sich das Mitglied gerade
  // eben registriert hat (nicht bei einem späteren Login). Bestimmt, ob das
  // Anlegen des ersten Fahrzeugs den doppelten Punktebonus auslöst.
  const [justRegistered, setJustRegistered] = useState(false);
  const [pwNew, setPwNew] = useState("");
  const [pwConfirm, setPwConfirm] = useState("");
  const [pwSaving, setPwSaving] = useState(false);
  const [loginPassword, setLoginPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authStep, setAuthStep] = useState(""); // status message during auth
  const [addVForm, setAddVForm]   = useState({hersteller:"Porsche",modell:"",baujahr:"",kennzeichen:"",farbe:"",kraftstoff:"Benzin",getriebe:"",images:[],phone:""});
  const [addLogForm, setAddLogForm] = useState({type:"Ölwechsel",km:"",notes:"",workshop:""});
  const [remForm, setRemForm]     = useState({vehicleId:"",title:"",date:""});

  // ── UI state ─────────────────────────────────────────────────────────────────
  const [toast, setToast]         = useState(null);
  // Offline-Erkennung: sichtbarer Hinweis bei Verbindungsverlust, wichtig
  // fuer eine App, die oft an Orten mit schlechtem Empfang genutzt wird
  // (Parkplaetze, Tiefgaragen, laendliche Treffen).
  const [isOffline, setIsOffline] = useState(typeof navigator!=="undefined" && !navigator.onLine);
  useEffect(()=>{
    const goOffline = () => setIsOffline(true);
    const goOnline  = () => setIsOffline(false);
    window.addEventListener("offline", goOffline);
    window.addEventListener("online", goOnline);
    return () => {
      window.removeEventListener("offline", goOffline);
      window.removeEventListener("online", goOnline);
    };
  }, []);
  // Persönlicher Hintergrund — 3 vorgegebene dunkle Themes, kein freier Foto-
  // Upload (Lesbarkeit soll unabhängig von der Wahl garantiert bleiben).
  // localStorage als sofortiger Fallback, DB-Sync erfolgt separat pro Nutzer.
  const [bgTheme, setBgTheme] = useState(()=>{
    try { return store.getItem("pcn_bg_theme") || "none"; } catch(e){ return "none"; }
  });
  const [showBgPicker, setShowBgPicker] = useState(false);
  // Eigentumsübertragung: QAR-ID bleibt am Fahrzeug wie eine FIN, nur der
  // Eigentümer wechselt. Zwei Wege: Weg A (Direktübertragung vor Ort per
  // Doppel-Scan) und Weg B (Antrag ohne gemeinsame Anwesenheit).
  const [pendingTransfer, setPendingTransfer] = useState(null); // {id, code, expiresAt, mode, status, requestedByUserId}
  const [transferBusy, setTransferBusy] = useState(false);
  const [workshopRequestBusy, setWorkshopRequestBusy] = useState(false);
  const [pendingWorkshopVehicleIds, setPendingWorkshopVehicleIds] = useState(new Set()); // Fahrzeuge mit offener Werkstatt-Anfrage — roter Punkt
  const [showWorkshopDecision, setShowWorkshopDecision] = useState(null); // {id,vehicleId,workshopUserId,...} — Eigentümer-Bestätigungsdialog
  const [workshopDecisionScope, setWorkshopDecisionScope] = useState("once");
  const [showWorkshopGrants, setShowWorkshopGrants] = useState(null); // vehicleId — Übersicht aktiver Werkstatt-Zugänge zum Widerrufen
  const [workshopGrants, setWorkshopGrants] = useState({}); // vehicleId -> [{id,workshopUserId,scope,...}]
  const [myWorkshopGrants, setMyWorkshopGrants] = useState([]); // für die Werkstatt selbst: eigene aktive/offene Zugänge
  const [showWorkshopVehicleView, setShowWorkshopVehicleView] = useState(null); // grant-Objekt — eingeschränkte Fahrzeugansicht für Werkstatt
  const [workshopVehicleEntries, setWorkshopVehicleEntries] = useState([]); // nur die eigenen Logbuch-Einträge dieser Werkstatt
  const [showWorkshopEntryForm, setShowWorkshopEntryForm] = useState(null); // grant-Objekt — Service-Eintrag-Formular für die Werkstatt
  const [showTransferPanel, setShowTransferPanel] = useState(null); // vehicleId — Verkäufer-Sicht am eigenen Fahrzeug
  const [pendingTransferVehicleIds, setPendingTransferVehicleIds] = useState(new Set()); // Fahrzeuge mit offenem, eingehendem Übertragungsantrag
  const [showForeignTransferStart, setShowForeignTransferStart] = useState(null); // fremdes vehicleId nach QR-Scan
  const [showSellerConfirm, setShowSellerConfirm] = useState(null); // transfer-Objekt, das der Verkäufer bestätigen soll
  const [showBuyerConfirm, setShowBuyerConfirm] = useState(null); // transfer-Objekt, das der Käufer bestätigen soll
  const [buyerVisibilityChoice, setBuyerVisibilityChoice] = useState({gallery:false, logbook:false, events:false});
  const [qarIdRequestInput, setQarIdRequestInput] = useState("");
  const [adacNrInput, setAdacNrInput] = useState("");
  const [avdNrInput, setAvdNrInput] = useState("");
  const [breakdownBusy, setBreakdownBusy] = useState(false);
  // Notfallprofile (ICE)
  const [showEmergencyAccess, setShowEmergencyAccess] = useState(null); // vehicleId
  const [emergencyRoleConfirmed, setEmergencyRoleConfirmed] = useState(false);
  const [emergencyCodeInput, setEmergencyCodeInput] = useState("");
  const [emergencyResult, setEmergencyResult] = useState(null); // Array von Profilen, oder null
  const [emergencyBusy, setEmergencyBusy] = useState(false);
  const [emergencyProfiles, setEmergencyProfiles] = useState([]); // Eigentümer-Verwaltung
  const [showEmergencyEdit, setShowEmergencyEdit] = useState(null); // Profil-Objekt oder {} für neu
  // Rechtliche Ersteinschätzung: { vehicleId, ...Formular } oder null.
  // Fälle liegen gesperrt in Supabase (Edge Function "accident-report");
  // dieses Gerät kennt pro Fall ein Token (LEGAL_REFS_KEY). Mailversand folgt.
  const [legalCaseEdit, setLegalCaseEdit] = useState(null);
  const [legalSubmitBusy, setLegalSubmitBusy] = useState(false);
  const [legalCases, setLegalCases] = useState({});
  const [legalPdfBusy, setLegalPdfBusy] = useState(null); // Fall-ID während PDF erzeugt wird
  const addLegalCase = c => setLegalCases(p=>({...p,[c.vehicleId]:[...(p[c.vehicleId]||[]).filter(x=>x.id!==c.id),c]}));
  const dropLegalCase = c => setLegalCases(p=>({...p,[c.vehicleId]:(p[c.vehicleId]||[]).filter(x=>x.id!==c.id)}));

  // Gespeicherte Fälle dieses Mitglieds vom Server holen (nach Login / Neuladen)
  useEffect(()=>{
    if(!me?.id || isDemo) return;
    const refs = loadLegalRefs().filter(r=>r.memberId===me.id);
    const st = legalSt();
    (async ()=>{
      // 1) alle Fälle des Kontos (geräteübergreifend)
      let known = new Set();
      if(st){
        try {
          const {cases} = await accidentApi({action:"list",st});
          cases.forEach(d=>{ const ref=refs.find(r=>r.id===d.report?.id)||{}; known.add(d.report?.id); addLegalCase(caseFromServer(ref,d)); });
        } catch {}
      }
      // 2) ältere Fälle, die nur über das Fall-Token auf diesem Gerät erreichbar sind
      refs.filter(ref=>!known.has(ref.id)).forEach(ref=>{
      accidentApi({action:"get",id:ref.id,token:ref.token})
        .then(d=>addLegalCase(caseFromServer(ref,d)))
        .catch(e=>{ if(/nicht gefunden/i.test(e.message)) saveLegalRefs(loadLegalRefs().filter(r=>r.id!==ref.id)); });
      });
    })();
  }, [me?.id]);

  // Entwurf laden und während der Eingabe laufend sichern
  const [legalDraft, setLegalDraft] = useState(null);
  useEffect(()=>{ if(me?.id) draftGet(legalDraftKey(me.id)).then(d=>setLegalDraft(d||null)); else setLegalDraft(null); }, [me?.id]);
  useEffect(()=>{
    if(!legalCaseEdit || !me?.id) return;
    const t = setTimeout(()=>{
      const d = {...legalCaseEdit, euOpen:false, savedAt:new Date().toISOString()};
      draftSet(legalDraftKey(me.id), d); setLegalDraft(d);
    }, 600);
    return ()=>clearTimeout(t);
  }, [legalCaseEdit, me?.id]);
  // Schließen ohne Absenden: Stand sofort sichern (nicht auf den Timer warten)
  const closeLegalWizard = () => {
    if(legalCaseEdit && me?.id){
      const d = {...legalCaseEdit, euOpen:false, savedAt:new Date().toISOString()};
      draftSet(legalDraftKey(me.id), d); setLegalDraft(d);
      toast_("Entwurf gespeichert – du kannst jederzeit weitermachen");
    }
    setLegalCaseEdit(null);
  };
  const discardLegalDraft = () => { if(me?.id) draftDel(legalDraftKey(me.id)); setLegalDraft(null); };

  const submitLegalCase = async c => {
    if(isDemo){ addLegalCase({...c,status:"demo"}); toast_("Demo: Fall nur lokal gespeichert, nicht übermittelt"); return true; }
    setLegalSubmitBusy(true);
    try {
      const token = newCaseToken();
      const {photos, ...rest} = c;
      const res = await accidentApi({action:"submit", token, st:legalSt(),
        report:{...rest, source:"pcn", memberId:me?.id, memberEmail:me?.email, memberName:me?.name,
          consentText:LEGAL_CONSENT_TEXT(LEGAL_CASE_PARTNER.name)},
        photos:(photos||[]).map(ph=>({dataUrl:ph.dataUrl, category:ph.category||"sonstiges"}))});
      saveLegalRefs([...loadLegalRefs(), {id:res.id, token, memberId:me?.id, vehicleId:c.vehicleId}]);
      dropLegalCase(c);
      addLegalCase({...c, id:res.id, serverId:res.id, status:"server", dispatchStatus:"queued", createdAt:res.createdAt});
      if(me?.id && c.draftId){
        const d = await draftGet(legalDraftKey(me.id));
        if(d?.draftId===c.draftId){ draftDel(legalDraftKey(me.id)); setLegalDraft(null); }
      }
      toast_("Fall sicher gespeichert ✓ – Weiterleitung an "+LEGAL_CASE_PARTNER.name+" vorgemerkt");
      return true;
    } catch(e){
      addLegalCase({...c, status:"error"});
      toast_("Senden fehlgeschlagen: "+e.message+" – Fall bleibt auf diesem Gerät, bitte erneut senden","err");
      return false;
    } finally { setLegalSubmitBusy(false); }
  };

  const deleteLegalCase = async c => {
    if(!window.confirm("Fall endgültig löschen? Damit widerrufst du auch die Einwilligung zur Weitergabe.")) return;
    if(c.serverId){
      const ref = loadLegalRefs().find(r=>r.id===c.serverId);
      try { await accidentApi(ref ? {action:"delete",id:ref.id,token:ref.token,st:legalSt()} : {action:"delete",id:c.serverId,st:legalSt()}); }
      catch(e){ toast_("Löschen fehlgeschlagen: "+e.message,"err"); return; }
      saveLegalRefs(loadLegalRefs().filter(r=>r.id!==c.serverId));
    }
    dropLegalCase(c);
    toast_("Fall gelöscht");
  };

  const legalCasePdf = async (c, mode) => {
    setLegalPdfBusy(c.id);
    try {
      const eu = mode==="eu" || mode==="eu-download";
      const doc = eu ? await buildEuReportPdf(c) : await buildLegalCasePdf(c, me);
      const name = eu ? legalCasePdfName(c).replace("Unfallmappe","Unfallbericht") : legalCasePdfName(c);
      if(mode==="eu"){
        const file = new File([doc.output("blob")], name, {type:"application/pdf"});
        if(navigator.canShare && navigator.canShare({files:[file]})){
          await navigator.share({files:[file], title:"Europäischer Unfallbericht", text:"Unfallbericht – dein Exemplar"});
          return;
        }
      }
      if(mode==="share"){
        const file = new File([doc.output("blob")], name, {type:"application/pdf"});
        if(navigator.canShare && navigator.canShare({files:[file]})){
          await navigator.share({files:[file], title:"Unfallmappe", text:"Unfallmappe zur rechtlichen Ersteinschätzung"});
          return;
        }
        toast_("Teilen wird hier nicht unterstützt – PDF wird heruntergeladen");
      }
      doc.save(name);
    } catch(e){
      if(e?.name!=="AbortError") toast_(e?.message||"PDF konnte nicht erstellt werden","err");
    } finally { setLegalPdfBusy(null); }
  };
  const [emergencyEditBusy, setEmergencyEditBusy] = useState(false);
  const [scanLocations, setScanLocations] = useState({}); // vehicleId -> array
  const [showCheckInPrompt, setShowCheckInPrompt] = useState(null); // vehicleId
  const [checkInNoteInput, setCheckInNoteInput] = useState("");
  const [showCheckInNoteDialog, setShowCheckInNoteDialog] = useState(null); // vehicleId
  const [showSealDetail, setShowSealDetail] = useState(null); // vehicleId
  const [checkInBusy, setCheckInBusy] = useState(false);
  // Live-Standort-Gruppen für gemeinsame Ausfahrten
  const [showCreateLiveGroup, setShowCreateLiveGroup] = useState(false);
  const [liveGroupName, setLiveGroupName] = useState("");
  const [liveGroupInvitees, setLiveGroupInvitees] = useState([]);
  const [myLiveGroups, setMyLiveGroups] = useState([]);
  const [activeLiveGroup, setActiveLiveGroup] = useState(null); // {id,name,organizerId,status,members}
  const [liveGroupBusy, setLiveGroupBusy] = useState(false);
  const liveGroupPollRef = useRef(null);
  // Route bereits beim Erstellen der Ausfahrt planen — Start, beliebig viele
  // Zwischenstopps, Ziel. label ist nur fuer die Anzeige, coords wird beim
  // Geocoding befuellt.
  const [routeStops, setRouteStops] = useState([
    { label: "Start", address: "", coords: null },
    { label: "Ziel", address: "", coords: null },
  ]);
  const [routeStopBusy, setRouteStopBusy] = useState(null); // Index des gerade geocodierten Stopps
  const [routePlanMode, setRoutePlanMode] = useState(false);
  const [pendingPreplannedRoute, setPendingPreplannedRoute] = useState(null);
  const liveMapInstanceRef = useRef(null);
  useEffect(()=>{
    if(!pendingPreplannedRoute) return;
    setRoutePlanMode(true); // aktiviert den Modus, der map.__addRouteWaypoint registriert
    let cancelled = false;
    let attempts = 0;
    const tryApply = () => {
      if(cancelled) return;
      const map = liveMapInstanceRef.current;
      if(map && map.__addRouteWaypoint){
        pendingPreplannedRoute.forEach(coord => {
          map.__addRouteWaypoint(window.L.latLng(coord.lat, coord.lng));
        });
        setPendingPreplannedRoute(null);
        setRoutePlanMode(false); // Route ist bereits fertig geplant und eingezeichnet —
        // der Planungsmodus (Adresseingabe, Hinweistext) soll danach nicht
        // dauerhaft ueber der Karte liegen bleiben.
        return;
      }
      attempts++;
      if(attempts<20) setTimeout(tryApply, 200); // bis zu 4s warten, bis Karte+Helfer bereit sind
    };
    tryApply();
    return ()=>{ cancelled = true; };
  },[pendingPreplannedRoute]);
  const [routeAddressInput, setRouteAddressInput] = useState("");
  const [routeAddressBusy, setRouteAddressBusy] = useState(false);
  const [showAddV, setShowAddV]   = useState(false);
  const [showAddLog, setShowAddLog] = useState(null);
  const [showAddRem, setShowAddRem] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(null);
  const [showEditVehicle, setShowEditVehicle] = useState(null); // vehicleId
  const [showEditProfile, setShowEditProfile] = useState(false);
  const [openSections, setOpenSections] = useState({}); // {vehicleId_section: bool}
  const toggleSection = (vid, section) => {
    setOpenSections(p=>({...p,[vid+"_"+section]:!p[vid+"_"+section]}));
    if(section==="findings"){ loadFindings(vid); loadBriefings(vid); }
  };
  const isOpen = (vid, section) => !!openSections[vid+"_"+section];
  const [profileImgUploading, setProfileImgUploading] = useState(false);
  const [newsState, setNewsState] = useState(()=>{
    try { return JSON.parse(store.getItem("pcn_news_state")||"{}"); } catch(e){ return {}; }
  });
  const [viewNews, setViewNews] = useState(null);
  const [showNewsArchive, setShowNewsArchive] = useState(false);
  const [newsTick, setNewsTick] = useState(0);   // erzwingt Re-Render wenn window._dbNews sich ändert
  const markNewsRead = async (id) => {
    setNewsState(p=>{
      const updated = {...p,[id]:"read"};
      store.setItem("pcn_news_state", JSON.stringify(updated));
      return updated;
    });
    // Punkte fürs Lesen — jetzt serverseitig in point_events statt localStorage
    if(me?.id && !isDemo){
      const DB = window.PCN_DB;
      const {alreadyRecorded} = await DB.pointEvents.record(me.id, "news_read", id, POINTS.news_read).catch(()=>({}));
      if(!alreadyRecorded){
        setDbPointEvents(prev=>[...prev, {eventType:"news_read", refId:String(id), points:POINTS.news_read}]);
        toast_(`✓ Gelesen · +${POINTS.news_read} Punkte 🏆`);
      } else {
        toast_("✓ Als gelesen markiert");
      }
    }
  }; // full newsletter detail // {id: "read"|"remind"}
  const [showInfoModal, setShowInfoModal] = useState(false);
  const [showFeatureDetail, setShowFeatureDetail] = useState(null); // false | 'features' | 'points'
  const [eventsView, setEventsView] = useState("calendar"); // "list" | "calendar"
  const [showEventFilters, setShowEventFilters] = useState(false);
  const [eventFilters, setEventFilters] = useState({
    onlyMine: false, category: "", price: "", period: "", onlySpotsLeft: false,
  });
  const [showCalHelp, setShowCalHelp] = useState(false);
  const [showPlatformFeatures, setShowPlatformFeatures] = useState(false);
  const [demoBannerClosed, setDemoBannerClosed] = useState(false);
  const [demoBannerVisible, setDemoBannerVisible] = useState(false);
  const [communitySearch, setCommunitySearch] = useState("");
  const [communityFilter, setCommunityFilter] = useState("all");
  const [calMonth, setCalMonth] = useState(new Date());
  const [profileForm, setProfileForm]         = useState({});
  const [showContactAuth, setShowContactAuth] = useState(null); // vehicleId — triggers login/register/guest sheet
  const [contactAuthMode, setContactAuthMode] = useState("guest"); // "guest" | "login" | "register"
  const [contactAuthForm, setContactAuthForm] = useState({name:"",email:"",code:"",password:""});
  // Getrennte Einwilligungen — Kopplungsverbot Art. 7 Abs. 4 DSGVO:
  // Kontakt-Zustimmung ist Pflicht (Zweck: Nachrichtenzustellung),
  // Marketing-Opt-in ist freiwillig (Zweck: eigene Werbung/Leads) und
  // darf die Kontaktaufnahme nicht blockieren, wenn abgelehnt.
  const [contactAgbAccepted, setContactAgbAccepted] = useState(false);
  const [contactMarketingOptIn, setContactMarketingOptIn] = useState(false);
  const [editForm, setEditForm] = useState({});
  const [imgUploading, setImgUploading] = useState(false);
  const [lightbox, setLightbox]       = useState(null); // {images:[], index:0}
  const [vehicleStatus, setVehicleStatus] = useState({}); // {vehicleId: [{id,text,icon,expiresAt}]}
  const [showStatusPicker, setShowStatusPicker] = useState(null); // vehicleId
  const [statusCustom, setStatusCustom]   = useState("");
  const [statusPresetIcon, setStatusPresetIcon] = useState(null); // icon from preset selection
  const [statusTick, setStatusTick]        = useState(0); // increments every 30s to force re-render
  const [statusCustomMins, setStatusCustomMins] = useState(30);
  const [statusUseDate, setStatusUseDate] = useState(false);  // true = exact datetime, false = duration
  const [statusDateTime, setStatusDateTime] = useState("");    // ISO datetime for exact end
  const [statusEditSlot, setStatusEditSlot] = useState(null);  // slot id being edited
  const [gallerySwipe, setGallerySwipe] = useState({}); // {vehicleId: currentIndex}
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerError, setScannerError] = useState(null);
  const [scannerStatus, setScannerStatus] = useState("idle");
  const videoRef = useRef(null);
  const canvasRef = useRef(null);

  // ── Derived ──────────────────────────────────────────────────────────────────
  const isGuest = me?.role === "guest";
  const isDemo = me?.id==="a0000000-0000-0000-0000-000000000001"||me?.id==="u2";
  const myVehicles = Object.values(vehicles).filter(v=>v.owner===me?.email||v.userId===me?.id||(isDemo&&v.id==="V001"));
  // In demo mode show all demo vehicles as "Neueste Fahrzeuge"
  // "Neueste Mitglieder-Fahrzeuge" auf der Startseite — fremde Fahrzeuge,
  // im Demo die festen Beispiele, sonst die zuletzt angelegten aus dem Club.
  const displayVehicles = isDemo
    ? Object.values(vehicles).filter(v=>["V001","V002","V003","V004"].includes(v.id))
    : Object.values(vehicles)
        .filter(v => v.userId!==me?.id && v.owner!==me?.id && v.owner!==me?.email)
        .sort((a,b)=> new Date(b.createdAt||0) - new Date(a.createdAt||0));
  const myReminders = reminders.filter(r=>!r.done).sort((a,b)=>new Date(a.date)-new Date(b.date));
  const myParticipations = Object.values(participants).flat().filter(p=>p.userId===me?.id);
  const myThreads = Object.values(threads).filter(t=>(t.participants||[]).includes(me?.id) && !deletedThreadIds.includes(t.id));
  // Ungelesene Chats — Admin-Nachrichten sind isSystem, müssen aber zählen
  const unreadCount = myThreads.filter(t =>
    t.messages.some(m => m.from!==me?.id && !m.read && (!m.isSystem || m.from===ADMIN_UUID))
  ).length;

  // Ungelesene News/Newsletter — sonst merkt niemand, dass etwas da ist
  const unreadNews = (() => {
    try {
      const read = new Set(JSON.parse(store.getItem("pcn_news_seen")||"[]"));
      const all = [...(window._dbNews||[]), ...DEMO_NEWS];
      return all.filter(n => n && !read.has(String(n.id))).length;
    } catch(e){ return 0; }
  })();
  const appState = {logbook,participants,vehicles,me};
  const unlockedFeatures = new Set(MILESTONES.filter(m=>m.check(appState)).flatMap(m=>m.unlocks));

  // ── Catch-all: buendelt alle bestehenden Benachrichtigungsquellen (Chat,
  // News, Werkstatt-Anfragen, Uebertragungsantraege) zu einer einzigen
  // Liste fuer das Info-Icon im Profil. Dupliziert keine Logik — jeder
  // Eintrag fuehrt zur bereits bestehenden, funktionsfaehigen Stelle. ──
  const catchAllItems = [
    ...(unreadCount>0?[{
      id:"messages", icon:"💬", label:"Ungelesene Nachrichten",
      detail:`${unreadCount} ${unreadCount===1?"Chat wartet":"Chats warten"} auf Antwort`,
      action:()=>{setShowInfoModal(null); setTab("messages"); setScreen("app");},
    }]:[]),
    ...(unreadNews>0?[{
      id:"news", icon:"📰", label:"Neuigkeiten",
      detail:`${unreadNews} ${unreadNews===1?"neuer Beitrag":"neue Beiträge"} im Club-Newsfeed`,
      action:()=>{setShowInfoModal(null); setTab("dashboard"); setScreen("app");},
    }]:[]),
    ...(pendingTransferVehicleIds.size>0?[{
      id:"transfers", icon:"🔑", label:"Übertragungsanträge",
      detail:`${pendingTransferVehicleIds.size} ${pendingTransferVehicleIds.size===1?"Fahrzeug wartet":"Fahrzeuge warten"} auf deine Bestätigung`,
      action:()=>{setShowInfoModal(null); setTab("dashboard"); setScreen("app");},
    }]:[]),
    ...(pendingWorkshopVehicleIds.size>0?[{
      id:"workshop", icon:"🔧", label:"Werkstatt-Anfragen",
      detail:`${pendingWorkshopVehicleIds.size} ${pendingWorkshopVehicleIds.size===1?"Fahrzeug wartet":"Fahrzeuge warten"} auf deine Bestätigung`,
      action:()=>{setShowInfoModal(null); setTab("dashboard"); setScreen("app");},
    }]:[]),
    ...(isOffline?[{
      id:"offline", icon:"📡", label:"Keine Verbindung",
      detail:"Änderungen werden gespeichert, sobald du wieder online bist",
      action:()=>setShowInfoModal(null),
    }]:[]),
  ];

  // Punkte-Berechnung: Basis-Aktivitäten + Events
  // ── View/Scan points — serverseitig in point_events, ersetzt localStorage ──
  const [dbPointEvents, setDbPointEvents] = useState([]);
  // ── Geführte Einführung ──
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [onboardingIdx, setOnboardingIdx] = useState(0);
  const [onboardingBusy, setOnboardingBusy] = useState(false);
  const onboardingConfirmed = new Set(dbPointEvents.filter(e=>e.eventType==="onboarding").map(e=>String(e.refId)));
  const onboardingDone = onboardingConfirmed.has("done");
  const confirmOnboarding = async (refId, pts) => {
    if(onboardingConfirmed.has(refId)) return true;
    if(me?.id && !isDemo){
      const res = await window.PCN_DB?.pointEvents.record(me.id, "onboarding", refId, pts).catch(e=>({error:e?.message}));
      if(res?.error && !res?.alreadyRecorded){ toast_("Konnte nicht gespeichert werden — bitte erneut versuchen","err"); return false; }
    }
    setDbPointEvents(prev=>[...prev, {eventType:"onboarding", refId, points:pts}]);
    toast_(`✓ Verstanden · +${pts} Punkte 🏆`);
    return true;
  };
  const openOnboarding = () => {
    const first = ONBOARDING_STEPS.findIndex(st=>!onboardingConfirmed.has(st.id));
    setOnboardingIdx(first<0 ? ONBOARDING_STEPS.length : first);
    setShowOnboarding(true);
  };
  const getViewedVehicles = () => dbPointEvents.filter(e=>e.eventType==="view_akte").map(e=>e.refId);
  const getScanConfirmed  = () => dbPointEvents.filter(e=>e.eventType==="qr_scan").map(e=>e.refId);
  const loadPointEvents = async () => {
    const DB = window.PCN_DB; if(!DB || !me?.id || isDemo) return;
    const {data} = await DB.pointEvents.list(me.id);
    setDbPointEvents(data||[]);
  };
  useEffect(()=>{
    if(me?.id && !isDemo) loadPointEvents();
  }, [me?.id]);

  // Award +2 pts for viewing a foreign vehicle (once per vehicle) — jetzt
  // serverseitig, die UNIQUE-Constraint in point_events verhindert Duplikate.
  const awardViewPoints = async (vehicleId) => {
    if(!vehicleId || !me?.id || isDemo) return;
    const DB = window.PCN_DB; if(!DB) return;
    const {data,alreadyRecorded} = await DB.pointEvents.record(me.id, "view_akte", vehicleId, POINTS.view_akte).catch(()=>({}));
    if(data && !alreadyRecorded) setDbPointEvents(prev=>[...prev, {eventType:"view_akte", refId:vehicleId, points:POINTS.view_akte}]);
  };

  // Request scan confirmation from owner — sends admin message
  const requestScanConfirm = async (vehicle) => {
    const ownerId = vehicle.userId || vehicle.user_id;
    if(!ownerId || !me?.id || ownerId===me.id) return;
    const DB = window.PCN_DB;
    if(!DB) return;
    // Create a pending scan request in threads
    const threadId = adminThreadId(ownerId);
    const reqText = `🔍 QR-Scan-Bestätigung: ${me.name||"Ein Mitglied"} hat deinen ${vehicle.hersteller||""} ${vehicle.modell||""} (${vehicle.qarId||vehicle.qar_id||""}) gescannt. Bitte bestätige den Scan — der Nutzer erhält dann ${POINTS.qr_scan} Punkte.`;
    // Send via DB
    try {
      const ex = await DB.threads.list(ownerId);
      const hasThread = ex.data?.some(t=>t.id===threadId);
      if(!hasThread) {
        await fetch(`${sbUrl()}/rest/v1/threads`,{
          method:"POST",
          headers: sbHead(),
          body:JSON.stringify({id:threadId,participants:[ownerId,ADMIN_UUID],vehicle_name:"PCN Vorstand",anonymous:false,created_at:new Date().toISOString()})
        });
      }
      // Include scan requester ID in payload so owner can confirm
      await fetch(`${sbUrl()}/rest/v1/messages`,{
        method:"POST",
        headers: sbHead(),
        body:JSON.stringify({
          thread_id:threadId,
          from_id:"00000000-0000-0000-0000-000000000000",
          text:reqText,
          is_system:true,
          payload:JSON.stringify({type:"scan_request",scannerId:me.id,scannerName:me.name,vehicleId:vehicle.id,vehicleName:`${vehicle.hersteller||""} ${vehicle.modell||""}`,qarId:vehicle.qarId||vehicle.qar_id}),
          created_at:new Date().toISOString()
        })
      });
      toast_("Bestätigung angefragt — Fahrzeugbesitzer wird benachrichtigt 📨");
    } catch(e) { console.log("Scan req err:", e); }
  };

  // Confirm scan — called when owner taps confirm (from their admin thread)
  const confirmScan = async (scannerId, vehicleId, scannerName) => {
    const DB = window.PCN_DB;
    if(!DB){ toast_("Nicht verfügbar","err"); return; }
    // WICHTIG: Punkte gehen an den SCANNER (scannerId), nicht an den
    // aktuellen Nutzer (der Eigentümer, der hier nur bestätigt). Vorher
    // lag das faelschlich im localStorage des Eigentuemer-Geraets, wodurch
    // der Scanner es nie sehen konnte — jetzt korrekt serverseitig unter
    // dem Scanner selbst gespeichert.
    const refId = `${scannerId}:${vehicleId}`;
    const {alreadyRecorded} = await DB.pointEvents.record(scannerId, "qr_scan", refId, POINTS.qr_scan).catch(()=>({}));
    if(alreadyRecorded){ toast_("Scan bereits bestätigt"); return; }
    // Bestätigung an den Scanner — Demo-Modus schreibt nicht in die echte DB,
    // Zugangsdaten kommen aus der Config statt hardcoded im Quelltext.
    if(!isDemo){
      const threadId = adminThreadId(scannerId);
      const cfg = (window.PCN_CONFIG||{});
      try {
        await fetch(`${cfg.supabaseUrl}/rest/v1/messages`,{
          method:"POST",
          headers:{
            "apikey": cfg.supabaseKey,
            "Authorization": "Bearer " + cfg.supabaseKey,
            "Content-Type":"application/json",
          },
          body:JSON.stringify({
            thread_id:threadId, from_id:ADMIN_UUID,
            text:`✅ Dein QR-Scan wurde bestätigt! Du erhältst +${POINTS.qr_scan} Punkte. 🏎️`,
            is_system:true,
            payload:JSON.stringify({type:"scan_confirmed",vehicleId,scannerId}),
            created_at:new Date().toISOString()
          })
        });
      } catch(e) { console.warn("Scan-Bestätigung nicht zugestellt:", e); }
    }
    toast_(`✓ Scan bestätigt — Nutzer erhält +${POINTS.qr_scan} Punkte`);
  };

  // Prüft ob eine Fahrzeugakte vollständig gepflegt ist
  const isVehicleComplete = (v) => {
    if(!v) return false;
    const required = ["hersteller","modell","baujahr","kennzeichen","farbe","kraftstoff","getriebe"];
    const hasFields = required.every(f => v[f] && String(v[f]).trim());
    const hasImage = !!(v.image || (v.images||[]).length);
    const hasStory = !!(v.besonderheiten && v.besonderheiten.trim());
    return hasFields && hasImage && hasStory;
  };

  // ── Provenienz-Siegel — deutlich höhere Schwelle als isVehicleComplete:
  // nicht nur einmalig ausgefüllte Stammdaten, sondern aktive, laufende
  // Dokumentation über Zeit. Kriterien bewusst auf tatsächlich vorhandene
  // Datenfelder gestützt (kein Eigentümerhistorie-Tracking existiert aktuell,
  // daher hier nicht als Kriterium nutzbar).
  const SEAL_CRITERIA = { minPhotos: 5, minLogbookEntries: 3, minEvents: 1 };
  const getVehicleSealStatus = (v) => {
    if(!v) return { earned:false, criteria:[] };
    const photoCount = (v.images||[]).length || (v.image?1:0);
    const logbookCount = (logbook[v.id]||[]).length;
    const eventCount = Object.values(participants).flat()
      .filter(p=>p.vehicleId===v.id && p.status==="confirmed").length;
    const criteria = [
      { label:`Stammdaten & Beschreibung vollständig`, met: isVehicleComplete(v) },
      { label:`Mindestens ${SEAL_CRITERIA.minPhotos} Fotos`, met: photoCount>=SEAL_CRITERIA.minPhotos, progress:`${Math.min(photoCount,SEAL_CRITERIA.minPhotos)}/${SEAL_CRITERIA.minPhotos}` },
      { label:`Mindestens ${SEAL_CRITERIA.minLogbookEntries} Logbuch-Einträge`, met: logbookCount>=SEAL_CRITERIA.minLogbookEntries, progress:`${Math.min(logbookCount,SEAL_CRITERIA.minLogbookEntries)}/${SEAL_CRITERIA.minLogbookEntries}` },
      { label:`Mindestens ${SEAL_CRITERIA.minEvents} bestätigte Event-Teilnahme`, met: eventCount>=SEAL_CRITERIA.minEvents, progress:`${Math.min(eventCount,SEAL_CRITERIA.minEvents)}/${SEAL_CRITERIA.minEvents}` },
    ];
    return { earned: criteria.every(c=>c.met), criteria };
  };

  const calcPoints = () => {
    let pts = 0;
    const V = POINTS;

    // ── PRIO 1: Community (Scans, Kontakte) — jetzt serverseitig ──
    pts += dbPointEvents.filter(e=>e.eventType==="qr_scan").length * V.qr_scan;
    pts += dbPointEvents.filter(e=>e.eventType==="view_akte").length * V.view_akte;

    // ── PRIO 2: Fahrzeugpflege (Akte, Doku) ──
    myVehicles.forEach(v=>{
      pts += v.registrationBonus ? V.vehicle_added*V.vehicle_added_registration_bonus_mult : V.vehicle_added;
      const imgs = (v.images||[]).length || (v.image?1:0);
      pts += Math.min(imgs, 10) * V.photo;   // max 10 Fotos zählen
    });
    pts += Object.values(logbook).flat().length * V.logbook;

    // ── PRIO 3: Aktivität (Events, Nachrichten, News) ──
    pts += myParticipations.filter(p=>p.status==="confirmed").length * V.event_confirmed;
    pts += myThreads.length * V.message;
    pts += dbPointEvents.filter(e=>e.eventType==="news_read").length * V.news_read;

    // ── PRIO 4: Treue (Mitgliedsjahre, Beitrag) ──
    if(me?.createdAt){
      const years = Math.floor((Date.now()-new Date(me.createdAt))/(365.25*864e5));
      pts += Math.max(0, years) * V.member_year;
    }
    if(me?.beitrag_bezahlt) pts += V.beitrag_paid;

    // ── Einführung (je Schritt + Abschluss-Bonus) ──
    pts += dbPointEvents.filter(e=>e.eventType==="onboarding").reduce((sum,e)=>sum+(e.points||0), 0);

    // ── Bonus: Geburtstag (einmal pro Jahr, automatisch, jetzt serverseitig) ──
    pts += dbPointEvents.filter(e=>e.eventType==="birthday"||e.eventType==="birthday_round")
      .reduce((sum,e)=>sum+(e.points||0), 0);

    return pts;
  };
  const myPoints = calcPoints();

  // ── Punktezähler-Animation: erkennt Zuwachs und zeigt +X ──────────────────
  const [pointsPulse, setPointsPulse] = useState(false);
  const [pointsDelta, setPointsDelta] = useState(0);
  const prevPointsRef = useRef(null);
  useEffect(()=>{
    if(prevPointsRef.current === null){ prevPointsRef.current = myPoints; return; }
    const diff = myPoints - prevPointsRef.current;
    prevPointsRef.current = myPoints;
    if(diff <= 0) return;
    setPointsDelta(diff);
    setPointsPulse(true);
    const t1 = setTimeout(()=>setPointsPulse(false), 900);
    const t2 = setTimeout(()=>setPointsDelta(0), 1800);
    return ()=>{ clearTimeout(t1); clearTimeout(t2); };
  },[myPoints]);

  // ── Gesamt-Punktestand synchronisieren — bei Login und bei jeder
  // Änderung wird der von der App berechnete Wert in die Datenbank
  // geschrieben. Die Admin-Console liest NUR diesen Wert, rechnet nicht
  // mehr selbst nach — eine einzige Quelle der Wahrheit, kein
  // Auseinanderlaufen mehr möglich. Schreibt nur bei tatsächlicher
  // Änderung, um unnötige Datenbank-Aufrufe zu vermeiden.
  const lastSyncedPointsRef = useRef(null);
  useEffect(()=>{
    if(!me?.id || isDemo) return;
    if(lastSyncedPointsRef.current === myPoints) return; // schon synchron
    const DB = window.PCN_DB; if(!DB) return;
    lastSyncedPointsRef.current = myPoints;
    DB.pointEvents.syncTotal(me.id, myPoints).catch(()=>{});
  },[myPoints, me?.id]);

  // ── Geburtstags-Punkte automatisch gutschreiben — jetzt serverseitig ──────
  useEffect(()=>{
    if(!me?.geburtstag || isDemo) return;
    const bd = new Date(me.geburtstag);
    if(isNaN(bd)) return;
    const today = new Date();
    const isBirthday = bd.getDate()===today.getDate() && bd.getMonth()===today.getMonth();
    if(!isBirthday) return;

    const year = today.getFullYear();
    const alreadyAwarded = dbPointEvents.some(e=>(e.eventType==="birthday"||e.eventType==="birthday_round")&&e.refId===String(year));
    if(alreadyAwarded) return; // schon gutgeschrieben

    const age = year - bd.getFullYear();
    const isRound = age%10===0 || age===18 || age===25;
    const pts = isRound ? POINTS.birthday_round : POINTS.birthday;
    const eventType = isRound ? "birthday_round" : "birthday";

    const DB = window.PCN_DB; if(!DB || !me?.id) return;
    DB.pointEvents.record(me.id, eventType, year, pts).then(({alreadyRecorded})=>{
      if(alreadyRecorded) return;
      setDbPointEvents(prev=>[...prev, {eventType, refId:String(year), points:pts}]);
      setTimeout(()=>{
        toast_(isRound
          ? `🎂 Alles Gute zum ${age}. Geburtstag! +${pts} Punkte vom PCN 🎉`
          : `🎂 Herzlichen Glückwunsch! +${pts} Punkte vom PCN`);
      }, 1200);
    }).catch(()=>{});
  },[me?.geburtstag, me?.id, dbPointEvents]);

  const isFavorite = (vehicleId) => favorites.includes(vehicleId);
  const toggleFavorite = (vehicleId) => {
    setFavorites(prev => {
      const next = prev.includes(vehicleId)
        ? prev.filter(id=>id!==vehicleId)
        : [...prev, vehicleId];
      store.setItem("pcn_favorites", JSON.stringify(next));
      if(!prev.includes(vehicleId)) toast_("❤️ Gespeichert");
      return next;
    });
  };
  const currentTier = TIERS.filter(t=>myPoints>=t.pts).slice(-1)[0]||null;
  const nextTier = TIERS.find(t=>myPoints<t.pts)||{name:"Legend",pts:50000};
  const prevTierPts = currentTier?.pts||0;
  const pointsToNext = nextTier.pts;
  const pointsProgress = Math.min(100, Math.round(((myPoints-prevTierPts)/(nextTier.pts-prevTierPts))*100));

  // ── Toast ────────────────────────────────────────────────────────────────────
  // ── Status helpers — now wired to DB layer (works across devices via Supabase) ──
  const setStatus = async (vehicleId, preset, customText="") => {
    const text = customText || preset.text;
    let expiresAt = null;
    if(statusUseDate && statusDateTime) {
      expiresAt = new Date(statusDateTime).getTime();
    } else if(preset.mins || statusCustomMins) {
      expiresAt = Date.now() + (statusCustomMins||preset.mins||30)*60*1000;
    }
    const slot = {id:"s"+Date.now(), text, icon:preset.icon||"💬", expiresAt, setAt:Date.now()};
    setVehicleStatus(prev=>{
      const raw = prev[vehicleId];
      const arr = Array.isArray(raw) ? raw : (raw ? [raw] : []);
      const slots = arr.filter(s=>s.expiresAt===null||Date.now()<s.expiresAt);
      // Replace slot being edited, or add new (max 3)
      let updated;
      if(statusEditSlot) {
        updated = slots.map(s=>s.id===statusEditSlot?{...slot,id:statusEditSlot}:s);
      } else {
        updated = slots.length>=3 ? [...slots.slice(1),slot] : [...slots,slot];
      }
      return {...prev,[vehicleId]:updated};
    });
    broadcastStatus(vehicleId, slot);
    const DB = window.PCN_DB;
    let dbError = null;
    if(DB) {
      const res = await DB.vehicles.setStatus(vehicleId, slot).catch(e=>({error:e?.message||"Unbekannter Fehler"}));
      // Der Demo-Guard antwortet absichtlich mit {data:null, demo:true} und
      // OHNE error-Feld — das ist kein Fehlschlag, sondern gewolltes
      // Verhalten (Demo darf nie in die echte DB schreiben). Nur ein
      // echtes error-Feld ist ein tatsächlicher Fehlschlag.
      if(res?.error) dbError = res.error;
    }
    // Standort NUR privat für den Eigentümer speichern — der Status-TEXT
    // bleibt öffentlich wie bisher, der Standort wird Besuchern nie
    // angezeigt. Blockiert nie das Setzen des Status selbst; wird nach-
    // gereicht, sobald GPS verfügbar ist.
    if(DB && !isDemo && !dbError && navigator.geolocation){
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          DB.vehicles.setStatusLocation?.(vehicleId, slot.id, pos.coords.latitude, pos.coords.longitude).catch(()=>{});
          setVehicleStatus(prev=>{
            const raw = prev[vehicleId];
            const arr = Array.isArray(raw) ? raw : (raw ? [raw] : []);
            return {...prev,[vehicleId]:arr.map(s=>s.id===slot.id?{...s,lat:pos.coords.latitude,lng:pos.coords.longitude}:s)};
          });
        },
        () => {}, { timeout: 6000, maximumAge: 30000 }
      );
    }
    setShowStatusPicker(null); setStatusCustom(""); setStatusEditSlot(null); setStatusPresetIcon(null); setStatusDateTime(""); setStatusUseDate(false);
    if(dbError) {
      console.error("[Live-Status] Speichern in Datenbank fehlgeschlagen:", dbError);
      toast_(`⚠️ Status nur lokal sichtbar — Speichern fehlgeschlagen`);
    } else {
      toast_(`Status gesetzt: "${text}"`);
      // Synchronisation: "Zu verkaufen"-Status legt automatisch ein "Auto"-
      // Angebot in der Verkaufsbörse an, falls noch keins existiert — siehe
      // saveListing() für die umgekehrte Richtung.
      if(text==="Zu verkaufen" && DB && !isDemo){
        const existing = (listings[vehicleId]||[]).some(l=>l.category==="auto");
        if(!existing){
          const {data} = await DB.listings.add(vehicleId, "auto", "", null, []).catch(()=>({data:null}));
          if(data) setListings(prev=>({...prev,[vehicleId]:[data,...(prev[vehicleId]||[])]}));
        }
      }
    }
  };

  const clearStatus = async (vehicleId, slotId=null) => {
    setVehicleStatus(prev=>{
      if(slotId) {
        const raw = prev[vehicleId];
        const arr = Array.isArray(raw) ? raw : (raw ? [raw] : []);
        const slots = arr.filter(s=>s.id!==slotId);
        if(slots.length===0){const n={...prev};delete n[vehicleId];return n;}
        return {...prev,[vehicleId]:slots};
      }
      const n={...prev};delete n[vehicleId];return n;
    });
    broadcastStatus(vehicleId, null);
    const DB = window.PCN_DB;
    if(DB) {
      const res = await DB.vehicles.clearStatus(vehicleId).catch(e=>({error:e?.message||"Unbekannter Fehler"}));
      if(res?.error) console.error("[Live-Status] Löschen in Datenbank fehlgeschlagen:", res.error);
    }
  };

  const getActiveStatus = (vehicleId) => {
    const slots = vehicleStatus[vehicleId];
    if(!slots || slots.length===0) return null;
    if(Array.isArray(slots)) {
      const active = slots.filter(s=>!s.expiresAt||Date.now()<s.expiresAt);
      if(active.length===0){clearStatus(vehicleId);return null;}
      return active; // returns array
    }
    // legacy single object
    if(slots.expiresAt && Date.now()>slots.expiresAt){clearStatus(vehicleId);return null;}
    return [slots];
  };
  const getFirstStatus = (vehicleId) => {
    const s = getActiveStatus(vehicleId);
    return s ? s[0] : null;
  };

  // Load status fresh when viewing a vehicle (public or detail) — ensures cross-device sync
  const loadStatusFor = async (vehicleId) => {
    const DB = window.PCN_DB;
    if(!DB) return;
    const {data} = await DB.vehicles.getStatus(vehicleId);
    // getStatus() liefert jetzt immer ein Array aktiver Status (mehrere
    // gleichzeitige Status pro Fahrzeug, seit dem vehicle_status-Multi-Slot-
    // Fix). Der Array.isArray-Check bleibt als Absicherung für den lokalen/
    // Demo-Pfad, der ggf. noch ein einzelnes Objekt liefern könnte.
    if(data) {
      const slot = Array.isArray(data) ? data : [{...data, id: data.id || ("s"+(data.setAt||Date.now()))}];
      setVehicleStatus(prev=>({...prev,[vehicleId]:slot}));
    } else if(!isDemo) {
      // Im Demo-Modus wird NIE in die echte Datenbank geschrieben (siehe
      // guard() in pcn_storage.js) — ein leeres DB-Ergebnis heißt dort NICHT
      // "kein Status gesetzt", sondern nur "die Demo-Aktion wurde absichtlich
      // nicht gespeichert". Einen bereits lokal gesetzten Demo-Status hier zu
      // löschen, würde ihn in der öffentlichen Vorschau fälschlich
      // verschwinden lassen, obwohl er im Browser weiterhin aktiv ist.
      setVehicleStatus(prev=>{const n={...prev};delete n[vehicleId];return n;});
    }
  };

  const toast_ = useCallback((msg,type="ok")=>{
    setToast({msg,type}); setTimeout(()=>setToast(null),3500);
  },[]);

  // ── Gallery helpers ──────────────────────────────────────────────────────────
  const getImages = (v) => {
    // Support both single image and images array
    const imgs = v.images || (v.image ? [v.image] : []);
    return imgs.filter(Boolean);
  };
  // Einzige Quelle der Wahrheit für das Titelbild — immer images[0] (mit
  // Fallback auf das ältere Einzelfeld v.image für Altdaten). Wird überall
  // verwendet, wo bisher inkonsistent mal v.image, mal images[0] direkt
  // gelesen wurde — das war die eigentliche Ursache dafür, dass ein neu
  // gesetztes Titelbild nicht überall gleichzeitig ankam.
  const getCoverImage = (v) => v ? (getImages(v)[0] || null) : null;

  const MAX_VEHICLE_IMAGES = 12;
  const addImageToVehicle = async (vehicleId, dataUrlOrUrls) => {
    const v = vehicles[vehicleId]; if(!v) return;
    const newUrls = Array.isArray(dataUrlOrUrls) ? dataUrlOrUrls : [dataUrlOrUrls];
    const images = getImages(v);
    if(images.length + newUrls.length > MAX_VEHICLE_IMAGES){
      const free = Math.max(0, MAX_VEHICLE_IMAGES - images.length);
      toast_(free>0
        ? `Maximal ${MAX_VEHICLE_IMAGES} Fotos — es passen noch ${free}. Bitte erst ältere entfernen.`
        : `Maximal ${MAX_VEHICLE_IMAGES} Fotos erreicht — bitte erst ein Foto entfernen.`,
        "err");
      return;
    }
    const updated = {...v, images:[...images, ...newUrls], image:images[0]||newUrls[0]};
    setVehicles(prev=>({...prev,[vehicleId]:updated}));
    if(viewV?.id===vehicleId) setViewV(updated);
    const DB=window.PCN_DB; await DB.vehicles.save(updated);
  };

  const removeImageFromVehicle = async (vehicleId, index) => {
    const v = vehicles[vehicleId]; if(!v) return;
    const images = getImages(v).filter((_,i)=>i!==index);
    const updated = {...v, images, image:images[0]||""};
    setVehicles(prev=>({...prev,[vehicleId]:updated}));
    if(viewV?.id===vehicleId) setViewV(updated);
    const DB=window.PCN_DB; await DB.vehicles.save(updated);
  };

  // ── Image upload ─────────────────────────────────────────────────────────────
  const handleImageUpload = (file, onDone, onHighRes) => {
    if(!file) return;
    setImgUploading(true);
    const reader = new FileReader();
    reader.onload = e => {
      const img = new Image();
      img.onload = () => {
        // Speicherversion: klein (600px) — spart Platz und Ladezeit
        const MAX=600, scale=Math.min(1,MAX/img.width,MAX/img.height);
        const canvas=document.createElement("canvas");
        canvas.width=Math.round(img.width*scale);
        canvas.height=Math.round(img.height*scale);
        const ctx=canvas.getContext("2d");
        ctx.imageSmoothingEnabled=true; ctx.imageSmoothingQuality="high";
        ctx.drawImage(img,0,0,canvas.width,canvas.height);
        const dataUrl=canvas.toDataURL("image/jpeg",0.72);

        // Analyseversion: groß (2000px, Q92) — Kennzeichen und Schein-Felder bleiben lesbar
        if(onHighRes){
          const HMAX=2000, hs=Math.min(1,HMAX/img.width,HMAX/img.height);
          const hc=document.createElement("canvas");
          hc.width=Math.round(img.width*hs);
          hc.height=Math.round(img.height*hs);
          const hctx=hc.getContext("2d");
          hctx.imageSmoothingEnabled=true; hctx.imageSmoothingQuality="high";
          hctx.drawImage(img,0,0,hc.width,hc.height);
          onHighRes(hc.toDataURL("image/jpeg",0.92));
        }

        onDone(dataUrl); setImgUploading(false);
        toast_(`Bild geladen ✓ (${Math.round(dataUrl.length*.75/1024)} KB)`);
      };
      img.src=e.target.result;
    };
    reader.readAsDataURL(file);
  };

  // Verarbeitet mehrere Dateien parallel über dieselbe Konvertierung wie
  // handleImageUpload, liefert das Ergebnis aber gebündelt als ein Array,
  // damit die 12-Bilder-Obergrenze gegen den gesamten Stapel geprüft wird,
  // statt Datei für Datei inkonsistent Teile durchzulassen.
  const MAX_MULTI_UPLOAD = 3;
  const handleMultiImageUpload = (files, onDoneAll) => {
    const list = Array.from(files||[]).slice(0, MAX_MULTI_UPLOAD);
    if(list.length===0) return;
    if((files||[]).length > MAX_MULTI_UPLOAD){
      toast_(`Nur die ersten ${MAX_MULTI_UPLOAD} Bilder werden verwendet — bitte in kleineren Gruppen hochladen`);
    }
    setImgUploading(true);
    let remaining = list.length;
    const results = new Array(list.length);
    list.forEach((file, i) => {
      const reader = new FileReader();
      reader.onload = e => {
        const img = new Image();
        img.onload = () => {
          const MAX=600, scale=Math.min(1,MAX/img.width,MAX/img.height);
          const canvas=document.createElement("canvas");
          canvas.width=Math.round(img.width*scale);
          canvas.height=Math.round(img.height*scale);
          const ctx=canvas.getContext("2d");
          ctx.imageSmoothingEnabled=true; ctx.imageSmoothingQuality="high";
          ctx.drawImage(img,0,0,canvas.width,canvas.height);
          results[i] = canvas.toDataURL("image/jpeg",0.72);
          remaining--;
          if(remaining===0){
            setImgUploading(false);
            onDoneAll(results.filter(Boolean));
          }
        };
        img.src=e.target.result;
      };
      reader.readAsDataURL(file);
    });
  };

  // ── DB refresh ───────────────────────────────────────────────────────────────
  const refreshAll = async (user) => {
    if(!user) return;
    const DB=window.PCN_DB; if(!DB) return;
    const [vRes,clubRes,remRes,evRes,thRes,membersRes] = await Promise.all([
      DB.vehicles.list(user.id||user.email),
      DB.vehicles.listClub ? DB.vehicles.listClub(200) : Promise.resolve({data:[]}),
      DB.reminders.list(user.id),
      DB.events.list(),
      DB.threads.list(user.id),
      DB.members?.listClub ? DB.members.listClub() : Promise.resolve({data:[]}),
    ]);
    // Echte Mitgliedernamen (+ Vorstands-Status) laden — ohne das bleibt
    // allUsers nur bei den Demo-Platzhaltern, und Community-Fahrzeuge
    // fremder Mitglieder zeigen keinen echten Namen an.
    if(membersRes.data && membersRes.data.length){
      setAllUsers(prev=>{
        const next={...prev};
        membersRes.data.forEach(m=>{ next[m.id]={...(next[m.id]||{}), ...m}; });
        return next;
      });
    }
    // Eigene Fahrzeuge zuletzt einfügen — sie haben die vollständigen Daten,
    // die Club-Liste liefert bewusst nur die unkritischen Felder.
    const vMap={};
    (clubRes.data||[]).forEach(v=>vMap[v.id]=v);
    (vRes.data||[]).forEach(v=>vMap[v.id]=v);
    setVehicles(vMap);
    const lMap={};
    await Promise.all((vRes.data||[]).map(async v=>{
      const r=await DB.logbook.list(v.id); lMap[v.id]=r.data||[];
    }));
    setLogbook(lMap);
    // Verkaufsboerse: alle Angebote auf einmal laden (fuer Community-Uebersicht
    // UND einzelne Fahrzeugakten), statt pro Fahrzeug einzeln nachzufragen.
    if(DB.listings?.listAll){
      const {data:allListings} = await DB.listings.listAll();
      if(allListings){
        const listMap={};
        allListings.forEach(l=>{ (listMap[l.vehicleId]=listMap[l.vehicleId]||[]).push(l); });
        setListings(listMap);
      }
    }
    // Gesuche ("Ich suche") — nur über die Server-Funktion lesbar
    if(DB.wanted?.list){
      const {data:wAds} = await DB.wanted.list().catch(()=>({data:null}));
      if(Array.isArray(wAds)) setWantedAds(wAds);
    }
    setReminders(remRes.data||[]);
    // Merge saved events with demo events
    const savedEvs=evRes.data||[];
    const evMap={};
    savedEvs.forEach(e=>evMap[e.id]=e);
    setEvents(evMap);
    const pMap={};
    // Load participants for all known events (from DB + demo)
    const allEventIds = [...Object.keys(evMap)];
    await Promise.all(allEventIds.map(async eid=>{
      const r=await DB.events.participants(eid); 
      if(r.data&&r.data.length>0) pMap[eid]=r.data;
    }));
    setParticipants(pMap);
    const tMap={}; (thRes.data||[]).forEach(t=>tMap[t.id]=t); setThreads(tMap);
    // Load each vehicle's live status from DB — im Demo-Modus liefert die DB
    // absichtlich NIE Daten (siehe guard() in pcn_storage.js). Den gesamten
    // vehicleStatus-State hier trotzdem komplett zu ersetzen, würde jeden
    // lokal gesetzten Demo-Status sofort wieder löschen — das war die
    // eigentliche, dritte und schwerwiegendste Fundstelle desselben Bugs,
    // weil refreshAll() bei jedem Neuladen/Realtime-Sync läuft, nicht nur
    // beim 5s-Poll der öffentlichen Ansicht. isDemo direkt aus dem
    // übergebenen user-Parameter ableiten, nicht aus der Komponenten-Variable
    // isDemo — die hängt an me, das an dieser Stelle noch nicht aktualisiert ist.
    const userIsDemo = user?.id==="a0000000-0000-0000-0000-000000000001"||user?.id==="u2"||user?.isDemo===true;
    if(!userIsDemo){
      const sMap={};
      await Promise.all((vRes.data||[]).map(async v=>{
        const r=await DB.vehicles.getStatus(v.id);
        if(r.data) sMap[v.id]=r.data;
      }));
      setVehicleStatus(sMap);
    }
    setMe(user);
  };

  // ── Session restore + Magic Link token handler ───────────────────────────────
  useEffect(()=>{
    (async()=>{
      const params=new URLSearchParams(window.location.search);
      // Handle magic link token from URL hash
      const hash=window.location.hash;
      if(hash.includes("access_token=")){
        const token=hash.split("access_token=")[1]?.split("&")[0];
        if(token){
          const DB=window.PCN_DB;
          const {data:u,error}=await DB.auth.exchangeToken(token);
          if(!error&&u){
            window.history.replaceState(null,"",window.location.pathname);
            await refreshAll(u); setScreen("app"); toast_("Willkommen zurück! 🏁");
            return;
          }
        }
      }
      const qarId=params.get("v");
      if(qarId&&/^QAR-[A-Z2-9]{8}$/.test(qarId)){
        const DB=window.PCN_DB;
        // First check demo data (works offline / before DB configured)
        let v=Object.values(DEMO_VEHICLES).find(v=>v.qarId===qarId);
        // Then check real database — this is the real QR scan path for user-created vehicles
        if(!v&&DB){
          const {data:realV}=await DB.vehicles.getPublic(qarId);
          if(realV) v=realV;
        }
        if(v){
          const vWithPrivacy = {...v, privacy:{...DEF_PRIVACY,...(v.privacy||{})}};
          setPublicV(vWithPrivacy);
          setScreen("public");
          // Load status immediately — essential for cross-device status display
          if(DB) {
            DB.vehicles.getStatus(v.id).then(({data})=>{
              if(data && data.length) setVehicleStatus(prev=>({...prev,[v.id]:data}));
            });
          }
          return;
        } else {
          toast_("Fahrzeug nicht gefunden: "+qarId,"err");
        }
      }
      const DB=window.PCN_DB; if(!DB) return;
      // refresh() liest frisch aus der DB (Beitragsstatus, Rolle) statt nur localStorage
      const {data:session}=await (DB.auth.refresh?DB.auth.refresh():DB.auth.session());
      if(session){ await refreshAll(session); setScreen("app"); }
    })();
  },[]);

  // ── Offene, eingehende Übertragungsanträge — für den roten Punkt am
  // betroffenen Fahrzeug in "Meine Fahrzeuge". ──
  useEffect(()=>{
    if(!me?.id || isDemo) return;
    const DB=window.PCN_DB; if(!DB) return;
    (async()=>{
      const {data} = await DB.vehicles.getPendingTransfersForOwner(me.id).catch(()=>({data:[]}));
      setPendingTransferVehicleIds(new Set((data||[]).map(t=>t.vehicleId)));
    })();
  },[me?.id]);

  // ── Eigene, ausstehende Käufer-Bestätigung — der Verkäufer hat bereits
  // zugestimmt, jetzt muss der Käufer final bestätigen. Öffnet den
  // Bestätigungsdialog automatisch, konsequente Fortsetzung der Chat-
  // Benachrichtigung, die ihn bereits informiert hat. ──
  useEffect(()=>{
    if(!me?.id || isDemo) return;
    const DB=window.PCN_DB; if(!DB) return;
    (async()=>{
      const {data} = await DB.vehicles.getPendingBuyerConfirmations(me.id).catch(()=>({data:[]}));
      if(data?.length) setShowBuyerConfirm(data[0]);
    })();
  },[me?.id]);

  // ── Offene Werkstatt-Anfragen — roter Punkt am betroffenen Fahrzeug in
  // "Meine Fahrzeuge", analog zu den Übertragungsanträgen. ──
  useEffect(()=>{
    if(!me?.id || isDemo || me?.role==="workshop") return;
    const DB=window.PCN_DB; if(!DB) return;
    (async()=>{
      const {data} = await DB.workshopAccess.getPendingForOwner(me.id).catch(()=>({data:[]}));
      setPendingWorkshopVehicleIds(new Set((data||[]).map(r=>r.vehicleId)));
    })();
  },[me?.id]);

  // ── Für Werkstattkonten: eigene aktive/offene Zugänge laden, damit
  // erkennbar ist, bei welchen Fahrzeugen bereits ein Eintrag erstellt
  // werden darf. ──
  useEffect(()=>{
    if(!me?.id || isDemo || me?.role!=="workshop") return;
    const DB=window.PCN_DB; if(!DB) return;
    (async()=>{
      const {data} = await DB.workshopAccess.getMyGrants(me.id).catch(()=>({data:[]}));
      setMyWorkshopGrants(data||[]);
    })();
  },[me?.id]);

  // ── Aktive Werkstatt-Zugänge für das gerade geöffnete Fahrzeug laden —
  // auf oberster Komponentenebene (nicht im bedingten Screen-Block), um
  // die React-Hooks-Regeln nicht zu verletzen. ──
  useEffect(()=>{
    if(!viewV?.id || !me?.id || isDemo) return;
    const isOwnV = viewV.owner===me?.email || viewV.userId===me?.id || viewV.userId===me?.email;
    if(!isOwnV) return;
    const DB=window.PCN_DB; if(!DB) return;
    (async()=>{
      const {data} = await DB.workshopAccess.getActiveGrantsForVehicle(viewV.id).catch(()=>({data:[]}));
      setWorkshopGrants(prev=>({...prev, [viewV.id]: data||[]}));
    })();
  },[viewV?.id, me?.id]);

  // ── Live-Sync: Nachrichten, News, Profil, Fahrzeuge ─────────────────────────
  // Ohne das merkt ein Mitglied nichts von Newslettern, Beitragsfreigaben oder
  // Admin-Nachrichten, bis es die App neu lädt.
  useEffect(()=>{
    if(!me?.id || isDemo) return;
    const DB=window.PCN_DB; if(!DB) return;
    let cleanup=null;

    const refreshThreads = async () => {
      const {data:liveThreads}=await DB.threads.list(me.id);
      if(!liveThreads) return;
      setThreads(prev=>{
        const next={...prev};
        liveThreads.forEach(t=>{next[t.id]=t;});
        return next;
      });
      // Verwaiste guestThreads-Eintraege bereinigen: nur Eintraege behalten,
      // deren Thread tatsaechlich noch serverseitig existiert. Vorher
      // konnten sich veraltete localStorage-Eintraege ansammeln (z.B. aus
      // frueheren Test-Sessions), die als "Geister-Chats" mit "Noch keine
      // Nachricht" angezeigt wurden, obwohl der zugehoerige Thread gar
      // nicht mehr existiert.
      const liveIds = new Set(liveThreads.map(t=>t.id));
      setGuestThreads(prev=>{
        const cleaned = prev.filter(g=>liveIds.has(g.id));
        if(cleaned.length !== prev.length) store.setItem("pcn_guest_threads", JSON.stringify(cleaned));
        return cleaned;
      });
    };

    // News/Newsletter — erscheinen sonst erst nach Neuladen.
    // Die App hält sie in window._dbNews (kein React-State), deshalb
    // stoßen wir danach ein Re-Render über newsTick an.
    const refreshNews = async () => {
      try {
        const r = await fetch(`${sbUrl()}/rest/v1/news?select=*&order=created_at.desc&limit=20`,
          { headers: sbHead() });
        if(!r.ok) return;
        const rows = await r.json();
        if(!Array.isArray(rows)) return;
        const mapped = rows.map(n=>({
          id:n.id, type:n.type||"news", icon:n.icon||"📰",
          title:n.title, body:n.body||"", date:n.created_at?.slice(0,10)||"",
          author:n.author, pinned:n.pinned||false,
        }));
        const before = (window._dbNews||[]).length;
        const known = new Set((window._dbNews||[]).map(n=>String(n.id)));
        const fresh = mapped.filter(n=>!known.has(String(n.id)));
        window._dbNews = mapped;
        if(fresh.length && before>0){
          toast_(`📰 ${fresh.length} neue${fresh.length>1?" Beiträge":"r Beitrag"} im Club-Feed`);
        }
        if(fresh.length || before!==mapped.length) setNewsTick(t=>t+1);
      } catch(e){}
    };

    // Profil — Beitragsstatus, Rolle, Freischaltung durch den Vorstand
    const refreshProfile = async () => {
      if(!DB.auth.refresh) return;
      try {
        const {data} = await DB.auth.refresh();
        if(!data) return;
        setMe(prev => {
          if(!prev) return prev;
          const paidChanged = !!data.beitrag_bezahlt !== !!prev.beitrag_bezahlt;
          const roleChanged = data.role !== prev.role;
          if(paidChanged && data.beitrag_bezahlt) toast_("💳 Dein Beitrag wurde als bezahlt verbucht");
          if(roleChanged && data.role === "member") toast_("🎉 Du wurdest als Mitglied freigeschaltet!");
          return (paidChanged || roleChanged) ? {...prev, ...data} : prev;
        });
      } catch(e){}
    };

    // Fahrzeuge — falls der Vorstand etwas ändert oder von anderem Gerät gepflegt wird
    const refreshVehicles = async () => {
      try {
        const {data} = await DB.vehicles.list(me.id);
        if(!data) return;
        setVehicles(prev => {
          const next = {...prev};
          data.forEach(v => { next[v.id] = v; });
          return next;
        });
      } catch(e){}
    };

    // Event-Anmeldungen: bestätigt/abgelehnt soll sofort sichtbar sein,
    // ohne dass das Mitglied die App neu laden muss ("live is King").
    const refreshParticipants = async () => {
      try {
        const r = await fetch(`${sbUrl()}/rest/v1/participants?user_id=eq.${me.id}&select=*`,
          { headers: sbHead() });
        if(!r.ok) return;
        const rows = await r.json();
        if(!Array.isArray(rows)) return;

        setParticipants(prev => {
          const next = {...prev};
          // Vorherige Status merken, um bei einer Änderung eine Benachrichtigung zu zeigen
          const prevById = {};
          Object.values(prev).flat().forEach(p => { prevById[p.id] = p; });

          rows.forEach(row => {
            const mapped = {
              id: row.id, eventId: row.event_id, userId: row.user_id, vehicleId: row.vehicle_id,
              class: row.class, startNr: row.start_nr||"01",
              status: row.status||"confirmed", registeredAt: row.registered_at,
              cancelledBy: row.cancelled_by||null,
            };
            const before = prevById[mapped.id];
            if(before && before.status !== mapped.status){
              const ev = events[mapped.eventId];
              const evName = ev?.name || "einem Event";
              if(mapped.status==="confirmed") toast_(`✅ Anmeldung für ${evName} bestätigt!`);
              else if(mapped.status==="cancelled" && mapped.cancelledBy==="admin"){
                // War die Teilnahme bereits bestätigt (=Punkte gutgeschrieben),
                // macht die Meldung transparent, dass diese jetzt entfallen —
                // die Punktzahl selbst wird automatisch neu berechnet (siehe
                // getPoints: filtert auf status==="confirmed"), hier geht es
                // nur um die ehrliche Nutzer-Kommunikation.
                const hadPoints = before.status === "confirmed";
                toast_(hadPoints
                  ? `❌ Anmeldung für ${evName} storniert — ${POINTS.event_confirmed} Punkte entfallen`
                  : `❌ Anmeldung für ${evName} wurde abgelehnt`);
              }
            }
            const evId = mapped.eventId;
            const list = next[evId] ? [...next[evId]] : [];
            const idx = list.findIndex(p => p.id === mapped.id);
            if(idx >= 0) list[idx] = mapped; else list.push(mapped);
            next[evId] = list;
          });
          return next;
        });
      } catch(e){}
    };

    const refreshAllLive = () => {
      refreshThreads();
      refreshNews();
      refreshProfile();
      refreshVehicles();
    };

    const startPolling = () => {
      // Nachrichten häufiger, Rest gemächlicher — spart Anfragen
      const ivMsg = setInterval(refreshThreads, 15000);
      const ivRest = setInterval(()=>{ refreshNews(); refreshProfile(); refreshVehicles(); }, 45000);
      cleanup=()=>{ clearInterval(ivMsg); clearInterval(ivRest); };
    };

    // Beim Zurückkommen in den Tab sofort aktualisieren
    const onVisible = () => { if(!document.hidden) refreshAllLive(); };
    document.addEventListener("visibilitychange", onVisible);
    const origCleanup = () => document.removeEventListener("visibilitychange", onVisible);

    const tryRealtime = () => {
      try {
        const cfg=window.PCN_CONFIG||{};
        if(!cfg.supabaseUrl) return false;
        const wsUrl=cfg.supabaseUrl
          .replace("https://","wss://").replace("http://","ws://")
          +"/realtime/v1/websocket?apikey="+cfg.supabaseKey+"&vsn=1.0.0";
        const ws=new WebSocket(wsUrl);
        let alive=true, hb=null;
        ws.onopen=()=>{
          realtimeActiveRef.current = true;
          // Auf alles lauschen, was das Mitglied betrifft — nicht nur Nachrichten
          ws.send(JSON.stringify({
            topic:"realtime:public", event:"phx_join",
            payload:{config:{broadcast:{ack:false},presence:{key:""},
              postgres_changes:[
                {event:"INSERT", schema:"public", table:"messages"},
                {event:"INSERT", schema:"public", table:"news"},
                {event:"UPDATE", schema:"public", table:"users"},
                {event:"*",      schema:"public", table:"vehicles"},
                {event:"*",      schema:"public", table:"participants"}, // Event-Anmeldungen: bestätigt/abgelehnt
                {event:"INSERT", schema:"public", table:"threads"},      // neue Konversation eines Gasts/Mitglieds
              ]}},
            ref:"1"
          }));
          // Heartbeat — sonst trennt Supabase nach ~60s
          hb = setInterval(()=>{
            if(ws.readyState===1) ws.send(JSON.stringify({topic:"phoenix",event:"heartbeat",payload:{},ref:"hb"}));
          }, 30000);
        };
        ws.onmessage=(e)=>{
          try{
            const d=JSON.parse(e.data);
            if(d.event!=="postgres_changes") return;
            const tbl = d.payload?.data?.table;
            if(tbl==="messages") refreshThreads();
            else if(tbl==="news") refreshNews();
            else if(tbl==="users") refreshProfile();
            else if(tbl==="vehicles") refreshVehicles();
            else if(tbl==="participants") refreshParticipants();
            else if(tbl==="threads") refreshThreads();
            else refreshAllLive();
          }catch(err){}
        };
        ws.onerror=()=>{alive=false;realtimeActiveRef.current=false;if(hb)clearInterval(hb);ws.close();startPolling();};
        ws.onclose=()=>{if(alive){alive=false;realtimeActiveRef.current=false;if(hb)clearInterval(hb);startPolling();}};
        cleanup=()=>{alive=false;if(hb)clearInterval(hb);ws.readyState===1&&ws.close();};
        return true;
      } catch(e){return false;}
    };

    refreshAllLive();
    if(!tryRealtime()) startPolling();

    // Fast polling when user is actively in chat screen (3s)
    let fastPoll = null;
    const checkFast = () => {
      if(fastPoll) clearInterval(fastPoll);
      // Will be set by screen change — see below
    };

    return ()=>{ cleanup&&cleanup(); origCleanup(); if(fastPoll) clearInterval(fastPoll); };
  },[me?.id, isDemo]);

  // ── Fallback-Polling (8s) beim aktiven Chat — NUR wenn Realtime gerade
  // nicht verbunden ist. Neue Nachrichten kommen normalerweise sofort über
  // die WebSocket-Verbindung (messages-Abo) — dieses Intervall greift nur
  // ein, falls die Verbindung kurzzeitig getrennt ist, damit der Chat nicht
  // komplett "einschläft".
  useEffect(()=>{
    if(screen!=="chat"||!activeThread||!me?.id) return;
    const DB=window.PCN_DB; if(!DB) return;
    const fast=setInterval(async()=>{
      if(realtimeActiveRef.current) return; // Realtime übernimmt bereits
      const {data:liveThreads}=await DB.threads.list(me.id);
      if(liveThreads){
        setThreads(prev=>{
          const next={...prev};
          liveThreads.forEach(t=>{next[t.id]=t;});
          return next;
        });
      }
    },8000);
    return ()=>clearInterval(fast);
  },[screen,activeThread,me?.id]);

  // ── Track recently viewed vehicles ──────────────────────────────────────────
  useEffect(()=>{
    if(screen!=="public"||!publicV) return;
    const entry = {
      id: publicV.id, qarId: publicV.qarId,
      hersteller: publicV.hersteller, modell: publicV.modell,
      image: publicV.image||(publicV.images&&publicV.images[0])||"",
      kennzeichen: publicV.kennzeichen,
      viewedAt: new Date().toISOString(),
    };
    setRecentVehicles(prev=>{
      const filtered = prev.filter(v=>v.id!==entry.id);
      const updated = [entry,...filtered].slice(0,10);
      store.setItem("pcn_recent_vehicles", JSON.stringify(updated));
      return updated;
    });
  },[screen, publicV?.id]);

  // ── Live-Status Countdown-Ticker ──────────────────────────────────────────
  useEffect(()=>{
    const interval = setInterval(()=>setStatusTick(t=>t+1), 30000); // every 30s
    return ()=>clearInterval(interval);
  },[]);

  // ── News als gesehen markieren, wenn der Start-Tab offen ist ──────────────
  // Der Badge verschwindet damit — nicht zu verwechseln mit "gelesen" für Punkte,
  // die gibt es erst beim Öffnen des Artikels.
  useEffect(()=>{
    if(tab!=="dashboard") return;
    const t = setTimeout(()=>{
      try {
        const all = [...(window._dbNews||[]), ...DEMO_NEWS];
        if(!all.length) return;
        const seen = new Set(JSON.parse(store.getItem("pcn_news_seen")||"[]"));
        all.forEach(n=>{ if(n) seen.add(String(n.id)); });
        store.setItem("pcn_news_seen", JSON.stringify([...seen]));
        setNewsTick(t=>t+1);   // Badge neu berechnen
      } catch(e){}
    }, 1200);   // kurz warten — nur wenn wirklich hingeschaut wurde
    return ()=>clearTimeout(t);
  },[tab, newsTick]);

  // ── Demo-Popup nach 3 Sekunden ────────────────────────────────────────────
  useEffect(()=>{
    if(!isDemo || demoBannerClosed) return;
    const t = setTimeout(()=>setDemoBannerVisible(true), 3000);
    return ()=>clearTimeout(t);
  },[isDemo, demoBannerClosed]);

  // ── Beitragsstatus aktualisieren wenn Profil geöffnet wird ────────────────
  useEffect(()=>{
    if(tab!=="profile" || isDemo || !me?.email) return;
    const DB=window.PCN_DB; if(!DB||!DB.auth.refresh) return;
    DB.auth.refresh().then(({data})=>{
      if(data && (data.beitrag_bezahlt!==me.beitrag_bezahlt || data.role!==me.role)){
        setMe(prev=>({...prev, ...data}));
      }
    }).catch(()=>{});
  },[tab]);

  // ── Track screen changes for analytics ───────────────────────────────────────
  useEffect(()=>{
    if(screen==="public"&&publicV) {
      track("qr_scan_public_view",{vehicle_id:publicV?.id,qar_id:publicV?.qarId});
      // Award +2 pts for viewing foreign vehicle
      if(publicV.userId!==me?.id && publicV.user_id!==me?.id) {
        awardViewPoints(publicV.id||publicV.qarId);
      }
    }
  },[screen, publicV?.id]);

  // ── Live sync — vehicle data + status on public page ─────────────────────────
  useEffect(()=>{
    // BroadcastChannel: instant same-browser cross-tab sync
    let bc = null;
    try {
      bc = new BroadcastChannel("pcn_status");
      bc.onmessage = async (e) => {
        if(e.data?.type==="status_update") {
          const {vehicleId, status} = e.data;
          if(status) setVehicleStatus(prev=>({...prev,[vehicleId]:status}));
          else setVehicleStatus(prev=>{const n={...prev};delete n[vehicleId];return n;});
        }
        // Vehicle data changed (privacy, fields) — reload publicV
        if(e.data?.type==="vehicle_update" && publicV?.qarId) {
          const DB=window.PCN_DB;
          if(DB){const {data}=await DB.vehicles.getPublic(publicV.qarId);
            if(data) setPublicV({...data,privacy:{...DEF_PRIVACY,...(data.privacy||{})}});}
        }
      };
    } catch(err) {}

    // 5s polling — reload full vehicle + status when on public page
    const DB = window.PCN_DB;
    const poll = setInterval(async()=>{
      if(!DB || screen!=="public" || !publicV?.qarId) return;
      // Reload full vehicle data (catches privacy/field changes)
      const {data:vd} = await DB.vehicles.getPublic(publicV.qarId);
      if(vd) setPublicV({...vd, privacy:{...DEF_PRIVACY,...(vd.privacy||{})}});
      // Reload status — im Demo-Modus liefert die DB absichtlich NIE Daten
      // (siehe guard() in pcn_storage.js). Ein leeres Ergebnis hier darf einen
      // lokal gesetzten Demo-Status deshalb nicht löschen, sonst verschwindet
      // er beim nächsten 5s-Poll-Durchlauf, obwohl er im Browser weiterhin
      // aktiv ist — exakt dasselbe Problem wie in loadStatusFor().
      const vid = vd?.id || publicV.id;
      const {data:s} = await DB.vehicles.getStatus(vid);
      if(s) setVehicleStatus(prev=>({...prev,[publicV.id]:s}));
      else if(!isDemo) setVehicleStatus(prev=>({...prev,[publicV.id]:null}));
    }, 5000);

    return ()=>{ bc?.close(); clearInterval(poll); };
  },[screen, publicV?.id]);

  // ── Broadcast status change to other tabs when set ────────────────────────
  const broadcastStatus = useCallback((vehicleId, status) => {
    try {
      const bc = new BroadcastChannel("pcn_status");
      bc.postMessage({type:"status_update", vehicleId, status});
      bc.close();
    } catch(err) {}
  }, []);

  // ── Scanner ──────────────────────────────────────────────────────────────────
  const openScanner = () => {
    track("qr_scanner_opened"); setScannerOpen(true); setScannerError(null); setScannerStatus("loading"); };
  const closeScanner = () => {
    setScannerOpen(false); setScannerStatus("idle"); setScannerError(null);
    if(videoRef.current?.srcObject) videoRef.current.srcObject.getTracks().forEach(t=>t.stop());
  };
  const captureScanLocation = (vehicleId) => {
    // Standort-Historie fürs Diebstahl-Frühwarnsystem — nur für den
    // aktuellen Eigentümer sichtbar (siehe getRecentScanLocations),
    // automatisch nach 48h gelöscht. Lehnt der Scanner die Standortfreigabe
    // ab oder ist Geolocation nicht verfügbar, wird der Scan trotzdem
    // vermerkt, nur ohne Koordinaten — blockiert nie den eigentlichen Scan.
    const DB = window.PCN_DB;
    if(!DB || isDemo) return;
    if(!navigator.geolocation){
      DB.vehicles.recordScanLocation(vehicleId, null).catch(()=>{});
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        DB.vehicles.recordScanLocation(vehicleId, {
          lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy,
        }).catch(()=>{});
      },
      () => { DB.vehicles.recordScanLocation(vehicleId, null).catch(()=>{}); },
      { timeout: 8000, maximumAge: 0 }
    );
  };
  const doCheckIn = (vehicleId) => {
    if(!navigator.geolocation){ toast_("Standort auf diesem Gerät nicht verfügbar","err"); return; }
    setCheckInBusy(true);
    const note = checkInNoteInput.trim();
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const DB = window.PCN_DB;
        if(isDemo){ setCheckInBusy(false); setShowCheckInPrompt(null); setCheckInNoteInput(""); toast_("Im Demo-Modus nicht dauerhaft gespeichert"); return; }
        const {error} = await DB.vehicles.setCheckIn(vehicleId, me.id, {
          lat: pos.coords.latitude, lng: pos.coords.longitude,
        }, note);
        setCheckInBusy(false); setShowCheckInPrompt(null); setCheckInNoteInput("");
        if(error){ toast_(error,"err"); return; }
        const updated = {lat:pos.coords.latitude, lng:pos.coords.longitude, at:new Date().toISOString(), note};
        setVehicles(prev=>({...prev,[vehicleId]:{...prev[vehicleId], checkinLat:updated.lat, checkinLng:updated.lng, checkinAt:updated.at, checkinNote:updated.note}}));
        // Falls die gerade angezeigte Fahrzeugakte genau dieses Fahrzeug ist,
        // auch die Anzeige-Kopie (viewV) aktualisieren — sonst bleibt die
        // Karte "Zuletzt geparkt" unsichtbar, bis man die Akte neu öffnet,
        // weil viewV eine eigene Momentaufnahme ist, kein Live-Verweis auf
        // den vehicles-State.
        setViewV(prevV => prevV?.id===vehicleId
          ? {...prevV, checkinLat:updated.lat, checkinLng:updated.lng, checkinAt:updated.at, checkinNote:updated.note}
          : prevV);
        toast_("📍 Standort gespeichert");
      },
      () => { setCheckInBusy(false); toast_("Standortfreigabe abgelehnt oder nicht verfügbar","err"); },
      { timeout: 8000, maximumAge: 0 }
    );
  };

  // ── Live-Standort-Gruppen ──
  const loadMyLiveGroups = async () => {
    const DB=window.PCN_DB; if(!DB || isDemo || !me) return;
    const {data} = await DB.liveGroups.listMine(me.id);
    setMyLiveGroups(data||[]);
  };
  useEffect(()=>{
    if(me?.id && !isDemo) loadMyLiveGroups();
    return ()=>stopLiveGroupPolling();
  }, [me?.id]);
  useEffect(()=>{
    setAdacNrInput(me?.adacMemberNr||"");
    setAvdNrInput(me?.avdMemberNr||"");
  }, [me?.adacMemberNr, me?.avdMemberNr]);
  const addRouteStop = () => {
    setRouteStops(prev=>{
      // Neuer Zwischenstopp wird VOR dem letzten Eintrag (Ziel) eingefuegt
      const withoutLast = prev.slice(0,-1);
      const last = prev[prev.length-1];
      return [...withoutLast, { label: "Zwischenstopp", address: "", coords: null }, last];
    });
  };
  const removeRouteStop = (index) => {
    setRouteStops(prev => prev.length<=2 ? prev : prev.filter((_,i)=>i!==index));
  };
  const updateRouteStopAddress = (index, address) => {
    setRouteStops(prev => prev.map((s,i)=>i===index?{...s,address,coords:null}:s));
  };
  const geocodeRouteStop = async (index) => {
    const stop = routeStops[index];
    if(!stop.address.trim()) return;
    setRouteStopBusy(index);
    const result = await geocodeAddress(stop.address.trim()).catch(()=>null);
    setRouteStopBusy(null);
    if(!result){ toast_(`"${stop.address}" nicht gefunden`,"err"); return; }
    setRouteStops(prev => prev.map((s,i)=>i===index?{...s,coords:{lat:result.lat,lng:result.lng}}:s));
  };
  const createLiveGroupNow = async () => {
    if(!liveGroupName.trim()){ toast_("Name für die Ausfahrt eingeben","err"); return; }
    if(liveGroupInvitees.length===0){ toast_("Mindestens eine Person einladen","err"); return; }
    const DB=window.PCN_DB;
    if(isDemo){ toast_("Im Demo-Modus nicht verfügbar — echtes Konto nötig","err"); return; }
    setLiveGroupBusy(true);
    const {data,error} = await DB.liveGroups.create(liveGroupName.trim(), me.id, liveGroupInvitees);
    setLiveGroupBusy(false);
    if(error){ toast_(error,"err"); return; }
    setShowCreateLiveGroup(false);
    setLiveGroupName(""); setLiveGroupInvitees([]);
    // Vorab eingegebene Route (Start/Zwischenstopps/Ziel) mitgeben, damit sie
    // direkt nach dem Öffnen auf der Karte erscheint — nur Stopps mit
    // erfolgreich geocodierten Koordinaten zählen.
    const preplannedRoute = routeStops.filter(s=>s.coords).map(s=>s.coords);
    setRouteStops([{ label:"Start", address:"", coords:null }, { label:"Ziel", address:"", coords:null }]);
    toast_("Ausfahrt gestartet — Teilnehmer wurden eingeladen");
    await loadMyLiveGroups();
    openLiveGroup(data.id, preplannedRoute.length>=2 ? preplannedRoute : null);
  };
  const stopLiveGroupPolling = () => {
    if(liveGroupPollRef.current){ clearInterval(liveGroupPollRef.current); liveGroupPollRef.current=null; }
  };
  const pushOwnLivePosition = (groupId) => {
    if(!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const DB=window.PCN_DB; if(!DB) return;
        DB.liveGroups.updatePosition(groupId, me.id, pos.coords.latitude, pos.coords.longitude).catch(()=>{});
      },
      () => {}, { timeout: 8000, maximumAge: 0 }
    );
  };
  const pushOwnLivePositionAsync = (groupId) => {
    // Awaitbare Variante — wird beim ersten Öffnen der Karte genutzt, damit
    // die eigene Position sicher gespeichert ist, BEVOR die Gruppe geladen
    // wird. Timeout-Fallback: blockiert nie länger als 8s, auch wenn
    // Geolocation abgelehnt wird oder hängt.
    return new Promise((resolve) => {
      if(!navigator.geolocation){ resolve(); return; }
      let done = false;
      const finish = () => { if(!done){ done=true; resolve(); } };
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const DB=window.PCN_DB;
          if(DB) await DB.liveGroups.updatePosition(groupId, me.id, pos.coords.latitude, pos.coords.longitude).catch(()=>{});
          finish();
        },
        () => finish(), { timeout: 8000, maximumAge: 0 }
      );
      setTimeout(finish, 8500); // Sicherheitsnetz falls getCurrentPosition selbst haengt
    });
  };
  const refreshLiveGroup = async (groupId) => {
    const DB=window.PCN_DB; if(!DB) return;
    const {data,error} = await DB.liveGroups.get(groupId, me.id);
    if(error){ toast_(error,"err"); stopLiveGroupPolling(); setActiveLiveGroup(null); return; }
    if(data.status==="ended"){ toast_("Die Ausfahrt wurde beendet"); stopLiveGroupPolling(); setActiveLiveGroup(null); return; }
    setActiveLiveGroup(data);
  };
  const openLiveGroup = async (groupId, preplannedRoute) => {
    const DB=window.PCN_DB;
    if(isDemo){ toast_("Im Demo-Modus nicht verfügbar","err"); return; }
    if(preplannedRoute) setPendingPreplannedRoute(preplannedRoute);
    // Falls nur eingeladen, nicht bereits Mitglied: automatisch beitreten,
    // sobald man die Gruppe öffnet.
    await DB.liveGroups.join(groupId, me.id).catch(()=>{});
    // WICHTIG: eigene Position ZUERST senden und abwarten, bevor die Gruppe
    // geladen wird — sonst zeigt die Karte beim ersten Öffnen "keine
    // Standorte", weil noch niemand (auch man selbst nicht) einen Standort
    // gesendet hat, und man müsste bis zum nächsten 45s-Intervall warten.
    await pushOwnLivePositionAsync(groupId);
    await refreshLiveGroup(groupId);
    stopLiveGroupPolling();
    liveGroupPollRef.current = setInterval(()=>{
      pushOwnLivePosition(groupId);
      refreshLiveGroup(groupId);
    }, 45000);
  };
  const closeLiveGroupView = () => {
    stopLiveGroupPolling();
    setActiveLiveGroup(null);
    setRoutePlanMode(false);
    setRouteAddressInput("");
  };
  const addRouteWaypointByAddress = async () => {
    const query = routeAddressInput.trim();
    if(!query){ toast_("Adresse eingeben","err"); return; }
    const map = liveMapInstanceRef.current;
    if(!map || !map.__addRouteWaypoint){ toast_("Karte noch nicht bereit","err"); return; }
    setRouteAddressBusy(true);
    const result = await geocodeAddress(query).catch(()=>null);
    setRouteAddressBusy(false);
    if(!result){ toast_("Adresse nicht gefunden — bitte genauer eingeben","err"); return; }
    map.__addRouteWaypoint(window.L.latLng(result.lat, result.lng));
    setRouteAddressInput("");
    toast_(`📍 Wegpunkt hinzugefügt: ${result.label.split(",")[0]}`);
  };
  const leaveLiveGroupNow = async () => {
    if(!activeLiveGroup) return;
    const DB=window.PCN_DB;
    await DB.liveGroups.leave(activeLiveGroup.id, me.id);
    closeLiveGroupView();
    await loadMyLiveGroups();
    toast_("Ausfahrt verlassen");
  };
  const endLiveGroupNow = async () => {
    if(!activeLiveGroup) return;
    const DB=window.PCN_DB;
    const {error} = await DB.liveGroups.end(activeLiveGroup.id, me.id);
    if(error){ toast_(error,"err"); return; }
    closeLiveGroupView();
    await loadMyLiveGroups();
    toast_("Ausfahrt beendet");
  };

  const handleScanResult = async (data) => {
    const match=data.match(/QAR-[A-Z2-9]{8}/);
    if(!match) return;
    const qarId=match[0];
    let v=Object.values(vehicles).find(v=>v.qarId===qarId)||Object.values(DEMO_VEHICLES).find(v=>v.qarId===qarId);
    // Also check real DB in case the scanned vehicle isn't in local state (e.g. someone else's car)
    if(!v){
      const DB=window.PCN_DB;
      if(DB){ const {data:realV}=await DB.vehicles.getPublic(qarId); if(realV) v=realV; }
    }
    setScannerStatus("found");
    setTimeout(async()=>{
      closeScanner();
      if(v){
        const isOwnVehicle = me && (v.userId===me.id || v.owner===me.email);
        if(!isOwnVehicle) captureScanLocation(v.id);
        if(me && !isGuest && !isOwnVehicle){
          // Eingeloggter Nutzer scannt ein fremdes Fahrzeug — statt direkt
          // die öffentliche Vorschau zu zeigen, Übernahme-Option anbieten
          // (Weg A: Direktübertragung vor Ort).
          setShowForeignTransferStart(v.id);
          setScreen("app");
          return;
        }
        if(isOwnVehicle){
          // Eigenes Fahrzeug gescannt — Check-in anbieten ("wo hab ich
          // geparkt"), statt zur öffentlichen Vorschau zu springen.
          setShowCheckInPrompt(v.id);
          setScreen("app");
          return;
        }
        setPublicV({...v,privacy:{...DEF_PRIVACY,...(v.privacy||{})}});
        setScreen("public");
        await loadStatusFor(v.id);
      }
      else toast_("Fahrzeug nicht gefunden: "+qarId,"err");
    },600);
  };
  useEffect(()=>{
    if(!scannerOpen||scannerStatus!=="loading") return;
    const loadjsQR=()=>new Promise((res,rej)=>{
      if(window.jsQR){res();return;}
      const s=document.createElement("script"); s.src="jsQR.js";
      s.onload=()=>window.jsQR?res():rej(new Error("jsQR nicht geladen"));
      s.onerror=()=>rej(new Error("jsQR nicht gefunden")); document.head.appendChild(s);
    });
    loadjsQR().then(()=>{
      setScannerStatus("scanning");
      navigator.mediaDevices.getUserMedia({video:{facingMode:"environment"}})
        .then(stream=>{
          const video=videoRef.current; if(!video) return;
          video.srcObject=stream; video.setAttribute("playsinline",true); video.play();
          const canvas=canvasRef.current; const ctx=canvas.getContext("2d");
          let last=""; let lastT=0; let running=true;
          const scan=()=>{
            if(!running||!scannerOpen) return;
            if(video.readyState===video.HAVE_ENOUGH_DATA){
              canvas.width=video.videoWidth; canvas.height=video.videoHeight;
              ctx.drawImage(video,0,0);
              const img=ctx.getImageData(0,0,canvas.width,canvas.height);
              const code=window.jsQR(img.data,img.width,img.height,{inversionAttempts:"dontInvert"});
              if(code&&(code.data!==last||Date.now()-lastT>3000)){
                last=code.data; lastT=Date.now(); handleScanResult(code.data);
              }
            }
            requestAnimationFrame(scan);
          };
          requestAnimationFrame(scan);
          return ()=>{ running=false; stream.getTracks().forEach(t=>t.stop()); };
        })
        .catch(e=>{ setScannerError(e.name==="NotAllowedError"?"Kamera-Zugriff verweigert.\n\nEinstellungen → Safari → Kamera → Erlauben":"Kamera-Fehler: "+e.message); setScannerStatus("error"); });
    }).catch(e=>{ setScannerError(e.message); setScannerStatus("error"); });
    return ()=>{ if(videoRef.current?.srcObject) videoRef.current.srcObject.getTracks().forEach(t=>t.stop()); };
  },[scannerOpen,scannerStatus]);

  // ── Actions ──────────────────────────────────────────────────────────────────
  // ── KI-Fotoanalyse (BETA) — Fahrzeugdaten aus Bild erkennen ─────────────
  // Noch nicht zuverlässig genug für ein Bezahlfeature. Wir messen still die
  // Trefferquote (pcn_ai_stats) und entscheiden mit Daten, ob/wann es reif ist.
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeResult, setAnalyzeResult] = useState(null);
  const [analyzeHiRes, setAnalyzeHiRes] = useState(null); // hochauflösende Version fürs Erkennen

  const trackAI = (ok, fieldCount) => {
    try {
      const s = JSON.parse(store.getItem("pcn_ai_stats")||'{"runs":0,"ok":0,"fields":0}');
      s.runs++; if(ok) s.ok++; s.fields += fieldCount||0;
      store.setItem("pcn_ai_stats", JSON.stringify(s));
    } catch(e){}
  };

  const analyzeVehiclePhoto = async (dataUrl, attempt=1) => {
    // Braucht einen serverseitigen Proxy (API-Key darf nicht in den Client).
    // Ohne konfigurierten Endpoint bleibt das Feature deaktiviert.
    const endpoint = (window.PCN_CONFIG||{}).aiProxyUrl;
    if(!endpoint){
      setAnalyzeResult({ fields:{}, notConfigured:true });
      return;
    }
    const src = analyzeHiRes || dataUrl;
    if(!src) return;
    setAnalyzing(true);
    if(attempt===1) setAnalyzeResult(null);
    try {
      const m = /^data:(image\/[a-z+]+);base64,(.+)$/i.exec(src);
      if(!m) throw new Error("Bildformat nicht lesbar");
      const mediaType = m[1], b64 = m[2];

      const res = await fetch(endpoint, {
        method:"POST",
        // Supabase-Gateway verlangt den apikey-Header auf Infrastruktur-
        // Ebene, unabhaengig vom verify_jwt-Flag der Edge Function selbst —
        // ohne ihn wird die Anfrage schon vor der Funktion abgewiesen und
        // die Antwort haben keine CORS-Header, was im Browser wie ein
        // haengender Request ohne Fehlermeldung aussieht.
        headers:{"Content-Type":"application/json","apikey":sbKey(),"Authorization":"Bearer "+sbKey()},
        body: JSON.stringify({
          model:"claude-sonnet-4-6",
          max_tokens:1000,
          messages:[{
            role:"user",
            content:[
              { type:"image", source:{ type:"base64", media_type:mediaType, data:b64 } },
              { type:"text", text:
`Analysiere dieses Fahrzeugfoto. Antworte AUSSCHLIESSLICH mit JSON, ohne Markdown, ohne Erklärung.

{
  "hersteller": "z.B. Porsche | null wenn unklar",
  "modell": "z.B. 911 Carrera S, Cayman GT4 | null",
  "baujahr": "Schätzung als Jahr, z.B. 2019 | null",
  "farbe": "deutsche Farbbezeichnung, z.B. Guards Rot, Pythongrün | null",
  "kennzeichen": "exakt wie lesbar, Format AW-PC 718 | null wenn nicht sicher lesbar",
  "kraftstoff": "Benzin | Diesel | Elektro | Hybrid | null",
  "confidence": { "modell": 0-100, "farbe": 0-100, "kennzeichen": 0-100 },
  "hinweis": "kurzer Hinweis falls etwas unsicher ist, sonst null"
}

Wichtig:
- Nur eintragen was du wirklich siehst. Im Zweifel null.
- Beim Modell so genau wie möglich (Generation/Variante wenn erkennbar).
- Kennzeichen NUR wenn zweifelsfrei lesbar — lieber null als geraten.
- confidence ehrlich einschätzen: unter 50 heißt "unsicher".` }
            ]
          }]
        })
      });
      if(!res.ok) throw new Error("HTTP "+res.status);
      const data = await res.json();
      const raw = (data.content||[]).map(c=>c.type==="text"?c.text:"").join("").trim();
      const clean = raw.replace(/```json|```/g,"").trim();
      const parsed = JSON.parse(clean);

      // Nur leere Felder befüllen — und nur wenn confidence ausreicht
      const fields = {};
      const conf = parsed.confidence||{};
      ["hersteller","modell","baujahr","farbe","kennzeichen","kraftstoff"].forEach(k=>{
        if(!parsed[k] || addVForm[k]) return;
        // Kennzeichen nur ab 70% — falsche Kennzeichen sind schlimmer als keine
        if(k==="kennzeichen" && (conf.kennzeichen??0) < 70) return;
        fields[k] = String(parsed[k]);
      });

      const n = Object.keys(fields).length;
      trackAI(n>0, n);

      if(!n){
        // Automatischer 2. Versuch mit anderem Foto, falls vorhanden
        const imgs = addVForm.images||[];
        if(attempt===1 && imgs.length>1){
          setTimeout(()=>analyzeVehiclePhoto(imgs[1], 2), 200);
          return;
        }
        setAnalyzeResult({ fields:{}, empty:true });
        return;
      }
      setAnalyzeResult({ fields, confidence:conf, hinweis:parsed.hinweis });
    } catch(e) {
      console.error("Fotoanalyse:", e);
      trackAI(false, 0);
      setAnalyzeResult({ fields:{}, failed:true });
    } finally {
      setAnalyzing(false);
    }
  };

  const applyAnalysis = () => {
    if(!analyzeResult?.fields) return;
    setAddVForm(p=>({...p, ...analyzeResult.fields}));
    const n = Object.keys(analyzeResult.fields).length;
    setAnalyzeResult(null);
    toast_(`${n} Feld${n!==1?"er":""} übernommen — bitte prüfen`);
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // FAHRZEUGSCHEIN-SCANNER (Zulassungsbescheinigung Teil I)
  //
  // Die Felder sind nach StVZO genormt — das macht die Erkennung deutlich
  // zuverlässiger als ein Foto von der Seite. Wir lesen NUR Fahrzeugdaten.
  //
  // WICHTIG — Datenschutz: Der Schein enthält Halterdaten (Name, Anschrift,
  // Geburtsdatum in Feld C). Die werden NICHT ausgelesen und NICHT gespeichert.
  // Das Bild selbst verlässt den Speicher nach der Analyse wieder.
  // ═══════════════════════════════════════════════════════════════════════════
  const [scheinOpen, setScheinOpen] = useState(false);
  const [scheinBusy, setScheinBusy] = useState(false);
  const [scheinResult, setScheinResult] = useState(null);

  // ── Dokumenten-Scanner: analoges Muster zum Fahrzeugschein-Scanner oben,
  //    aber für Wartungs-/Reparaturbelege, Rechnungen und Versicherungs-
  //    dokumente — damit auch die Fahrzeughistorie VOR der Registrierung
  //    digitalisiert werden kann, nicht nur neue Einträge ab jetzt. ──
  const [docScanOpen, setDocScanOpen] = useState(false);   // welches Fahrzeug — vehicleId oder null
  const [docScanBusy, setDocScanBusy] = useState(false);
  const [docScanResult, setDocScanResult] = useState(null);
  const [docScanCategory, setDocScanCategory] = useState("wartung"); // wartung | reparatur | rechnung | versicherung
  // ── Dokumentenablage — unabhängig vom Scan-Ablauf, Dokumente können ohne
  // sofortige Auswertung abgelegt werden.
  const [vehicleDocuments, setVehicleDocuments] = useState({}); // vehicleId -> [{id,category,image,label,analyzedAt,...}]
  const [showDocArchive, setShowDocArchive] = useState(null); // vehicleId
  const [docUploadCategory, setDocUploadCategory] = useState("wartung");
  const [docUploadLabel, setDocUploadLabel] = useState("");
  const [docUploadBusy, setDocUploadBusy] = useState(false);
  const [analyzingDocId, setAnalyzingDocId] = useState(null); // Dokument-ID, falls nachträgliche Auswertung statt Neuaufnahme

  const analyzeSchein = async (dataUrl) => {
    const endpoint = (window.PCN_CONFIG||{}).aiProxyUrl;
    if(!endpoint){
      setScheinResult({ notConfigured:true });
      return;
    }
    setScheinBusy(true);
    setScheinResult(null);
    try {
      const m = /^data:(image\/[a-z+]+);base64,(.+)$/i.exec(dataUrl);
      if(!m) throw new Error("Bildformat nicht lesbar");

      const res = await fetch(endpoint, {
        method:"POST",
        // Supabase-Gateway verlangt den apikey-Header auf Infrastruktur-
        // Ebene, unabhaengig vom verify_jwt-Flag der Edge Function selbst —
        // ohne ihn wird die Anfrage schon vor der Funktion abgewiesen und
        // die Antwort haben keine CORS-Header, was im Browser wie ein
        // haengender Request ohne Fehlermeldung aussieht.
        headers:{"Content-Type":"application/json","apikey":sbKey(),"Authorization":"Bearer "+sbKey()},
        body: JSON.stringify({
          model:"claude-sonnet-4-6",
          max_tokens:1200,
          messages:[{
            role:"user",
            content:[
              { type:"image", source:{ type:"base64", media_type:m[1], data:m[2] } },
              { type:"text", text:
`Das ist eine deutsche Zulassungsbescheinigung Teil I (Fahrzeugschein).
Lies die genormten Felder aus. Antworte AUSSCHLIESSLICH mit JSON, ohne Markdown.

WICHTIG — Datenschutz: Ignoriere sämtliche Halterdaten (Felder C.1.1 bis C.4.3:
Name, Vorname, Anschrift). Diese dürfen NICHT im Ergebnis erscheinen.

Relevante Felder:
  B     = Erstzulassung (Datum) → daraus das Baujahr
  D.1   = Hersteller (z.B. PORSCHE)
  D.2   = Typ/Variante/Version
  D.3   = Handelsbezeichnung (z.B. 911 CARRERA S)
  E     = Fahrzeug-Identifizierungsnummer (FIN)
  P.3   = Kraftstoffart (z.B. BENZIN, DIESEL, ELEKTRO)
  R     = Farbe
  Kennzeichen steht oben im Feld "Amtliches Kennzeichen"

{
  "hersteller": "z.B. Porsche | null",
  "modell": "aus D.3 Handelsbezeichnung, lesbar formatiert | null",
  "baujahr": "Jahr aus Feld B, z.B. 2019 | null",
  "kennzeichen": "Format AW-PC 718 | null",
  "fin": "17-stellig aus Feld E | null",
  "kraftstoff": "Benzin | Diesel | Elektro | Hybrid | null",
  "farbe": "aus Feld R, deutsche Bezeichnung | null",
  "erstzulassung": "vollständiges Datum aus B, Format TT.MM.JJJJ | null",
  "confidence": { "modell": 0-100, "kennzeichen": 0-100, "fin": 0-100 },
  "istFahrzeugschein": true/false,
  "hinweis": "falls das Bild kein Fahrzeugschein ist oder Felder unlesbar sind"
}

Regeln:
- Handelsbezeichnung lesbar machen: "911 CARRERA S" → "911 Carrera S"
- FIN nur wenn alle 17 Zeichen sicher lesbar, sonst null
- Bei Unsicherheit null statt Rateversuch
- istFahrezugschein: false wenn es offensichtlich ein anderes Dokument ist` }
            ]
          }]
        })
      });
      if(!res.ok) throw new Error("HTTP "+res.status);
      const data = await res.json();
      const raw = (data.content||[]).map(c=>c.type==="text"?c.text:"").join("").trim();
      const parsed = JSON.parse(raw.replace(/```json|```/g,"").trim());

      if(parsed.istFahrzeugschein === false){
        setScheinResult({ wrongDoc:true, hinweis:parsed.hinweis });
        return;
      }

      // Nur leere Felder befüllen — Nutzereingaben bleiben unangetastet
      const fields = {};
      const conf = parsed.confidence||{};
      ["hersteller","modell","baujahr","kennzeichen","fin","kraftstoff","farbe"].forEach(k=>{
        if(!parsed[k] || addVForm[k]) return;
        if(k==="fin" && (conf.fin??0) < 80) return;             // FIN nur bei hoher Sicherheit
        if(k==="kennzeichen" && (conf.kennzeichen??0) < 70) return;
        fields[k] = String(parsed[k]);
      });

      const n = Object.keys(fields).length;
      trackAI(n>0, n);
      if(!n){ setScheinResult({ empty:true }); return; }
      setScheinResult({ fields, confidence:conf, hinweis:parsed.hinweis, erstzulassung:parsed.erstzulassung });
    } catch(e) {
      console.error("Fahrzeugschein:", e);
      trackAI(false, 0);
      setScheinResult({ failed:true });
    } finally {
      setScheinBusy(false);
    }
  };

  const applySchein = () => {
    if(!scheinResult?.fields) return;
    setAddVForm(p=>({...p, ...scheinResult.fields}));
    const n = Object.keys(scheinResult.fields).length;
    setScheinResult(null);
    setScheinOpen(false);
    toast_(`${n} Feld${n!==1?"er":""} aus dem Fahrzeugschein übernommen`);
  };

  // ── Dokumenten-Scanner für Logbuch-Belege — dieselbe Grundidee wie
  //    analyzeSchein oben, aber für Wartungs-/Reparaturrechnungen und
  //    Versicherungsdokumente. Bewusst noch vorsichtiger beim Datenschutz:
  //    Rechnungen können IBAN, Kontodaten oder Namen Dritter enthalten,
  //    die hier ausdrücklich NICHT ausgelesen werden sollen. ──
  const CATEGORY_LABELS = { wartung:"Wartung", reparatur:"Reparatur", rechnung:"Rechnung", versicherung:"Versicherungsdokument" };

  const analyzeDocument = async (dataUrl) => {
    const endpoint = (window.PCN_CONFIG||{}).aiProxyUrl;
    if(!endpoint){
      setDocScanResult({ notConfigured:true });
      return;
    }
    setDocScanBusy(true);
    setDocScanResult(null);
    try {
      const m = /^data:(image\/[a-z+]+);base64,(.+)$/i.exec(dataUrl);
      if(!m) throw new Error("Bildformat nicht lesbar");

      const res = await fetch(endpoint, {
        method:"POST",
        // Supabase-Gateway verlangt den apikey-Header auf Infrastruktur-
        // Ebene, unabhaengig vom verify_jwt-Flag der Edge Function selbst —
        // ohne ihn wird die Anfrage schon vor der Funktion abgewiesen und
        // die Antwort haben keine CORS-Header, was im Browser wie ein
        // haengender Request ohne Fehlermeldung aussieht.
        headers:{"Content-Type":"application/json","apikey":sbKey(),"Authorization":"Bearer "+sbKey()},
        body: JSON.stringify({
          model:"claude-sonnet-4-6",
          max_tokens:1000,
          messages:[{
            role:"user",
            content:[
              { type:"image", source:{ type:"base64", media_type:m[1], data:m[2] } },
              { type:"text", text:
`Das ist ein Dokument aus der Historie eines Sammlerfahrzeugs — vermutlich
eine Rechnung, ein Werkstattbeleg oder ein Versicherungsdokument. Kategorie
laut Nutzerangabe: ${CATEGORY_LABELS[docScanCategory]||"Dokument"}.

Lies NUR die folgenden Angaben. Antworte AUSSCHLIESSLICH mit JSON, ohne Markdown.

WICHTIG — Datenschutz, unbedingt beachten:
- Lies NIEMALS IBAN, Kontonummern, Kreditkartennummern oder Steuernummern.
- Lies NIEMALS Namen, Adressen oder Kontaktdaten von Privatpersonen
  (Vorbesitzer, Rechnungsempfänger). Der Werkstatt-/Firmenname selbst ist
  in Ordnung, sofern es sich klar um ein Unternehmen handelt.
- Bei Unsicherheit, ob eine Angabe personenbezogen ist: weglassen.

{
  "datum": "Datum des Dokuments, Format JJJJ-MM-TT | null",
  "betrag": "Rechnungsbetrag als Zahl ohne Währungssymbol, z.B. 450.50 | null",
  "werkstatt": "Name der Werkstatt/Firma, falls eindeutig ein Unternehmen | null",
  "kilometerstand": "falls auf dem Beleg vermerkt, nur die Zahl | null",
  "beschreibung": "Kurze, sachliche Zusammenfassung was gemacht/geliefert wurde, max. 100 Zeichen | null",
  "istPlausibelesDokument": true/false,
  "hinweis": "falls das Bild kein auswertbares Dokument dieser Art ist"
}

Regeln:
- Bei Unsicherheit lieber null statt Rateversuch
- istPlausibelesDokument: false wenn das Bild offensichtlich kein Beleg/keine Rechnung/kein Dokument ist` }
            ]
          }]
        })
      });
      if(!res.ok) throw new Error("HTTP "+res.status);
      const data = await res.json();
      const raw = (data.content||[]).map(c=>c.type==="text"?c.text:"").join("").trim();
      const parsed = JSON.parse(raw.replace(/```json|```/g,"").trim());

      if(parsed.istPlausibelesDokument === false){
        setDocScanResult({ wrongDoc:true, hinweis:parsed.hinweis });
        return;
      }

      const fields = {};
      ["datum","betrag","werkstatt","kilometerstand","beschreibung"].forEach(k=>{
        if(parsed[k]!==null && parsed[k]!==undefined && String(parsed[k]).trim()) fields[k]=parsed[k];
      });

      const n = Object.keys(fields).length;
      trackAI(n>0, n);
      if(!n){ setDocScanResult({ empty:true }); return; }
      setDocScanResult({ fields, image:dataUrl });
    } catch(e) {
      console.error("Dokumenten-Scan:", e);
      trackAI(false, 0);
      setDocScanResult({ failed:true });
    } finally {
      setDocScanBusy(false);
    }
  };

  const applyDocumentScan = async (vehicleId) => {
    if(!docScanResult?.fields) return;
    const DB = window.PCN_DB;
    const f = docScanResult.fields;
    const entry = {
      date: f.datum || new Date().toISOString().slice(0,10),
      type: CATEGORY_LABELS[docScanCategory] || "Dokument",
      km: f.kilometerstand ? String(f.kilometerstand) : "",
      notes: f.beschreibung || "",
      workshop: f.werkstatt || "",
      amount: f.betrag ? Number(f.betrag) : null,
      documentCategory: docScanCategory,
      documentImage: docScanResult.image || "",
      source: "document_scan",
    };
    if(DB && !isDemo){
      const {data:saved, error} = await DB.logbook.add(vehicleId, entry).catch(e=>({error:e?.message}));
      if(error){
        console.error("Logbuch-Eintrag speichern fehlgeschlagen:", error);
        toast_("Fehler beim Speichern — bitte erneut versuchen","err");
        return;
      }
      setLogbook(prev=>({...prev, [vehicleId]:[...(prev[vehicleId]||[]), saved||entry]}));
      // Falls dies eine NACHTRÄGLICHE Auswertung eines bereits abgelegten
      // Dokuments war (nicht eine frische Fotoaufnahme), das Dokument in der
      // Ablage als ausgewertet markieren und mit dem neuen Eintrag verknüpfen.
      if(analyzingDocId && DB){
        const entryId = saved?.id || null;
        await DB.vehicleDocuments.markAnalyzed(analyzingDocId, entryId).catch(()=>{});
        setVehicleDocuments(prev=>({...prev, [vehicleId]: (prev[vehicleId]||[]).map(d=>
          d.id===analyzingDocId ? {...d, analyzedAt:new Date().toISOString(), logbookEntryId:entryId} : d
        )}));
      }
    } else {
      // Demo-Modus: nur lokal
      setLogbook(prev=>({...prev, [vehicleId]:[...(prev[vehicleId]||[]), {...entry, id:"demo_"+Date.now()}]}));
    }
    setDocScanResult(null);
    setDocScanOpen(false);
    setAnalyzingDocId(null);
    toast_(`${CATEGORY_LABELS[docScanCategory]}-Beleg zum Logbuch hinzugefügt ✓ (+${POINTS.logbook} Pkt)`);
  };

  // ── Mängel & Feststellungen ──
  const [findings, setFindings] = useState({});        // vehicleId -> Liste
  const [findingEdit, setFindingEdit] = useState(null); // {vehicleId, ...Eintrag}
  const [findingBusy, setFindingBusy] = useState(false);
  const [showFixedFindings, setShowFixedFindings] = useState(false);
  const [videoUpload, setVideoUpload] = useState(null);   // {name, pct}
  const [briefings, setBriefings] = useState({});         // vehicleId -> Liste
  const [briefingEdit, setBriefingEdit] = useState(null); // Formular
  const [briefingBusy, setBriefingBusy] = useState(false);
  const [briefingResult, setBriefingResult] = useState(null); // {vehicleId, link, label}
  // Offene Punkte je Fahrzeug (rote Punkte): Mängel offen/beobachten + Briefing-Aktionen
  const [attention, setAttention] = useState({});
  const refreshAttention = async () => {
    const DB = window.PCN_DB; if(!DB || isDemo || !me?.id) return;
    const {data} = await DB.briefings.summary().catch(()=>({data:null}));
    if(data) setAttention(data);
  };
  useEffect(()=>{ refreshAttention(); }, [me?.id]);
  const loadBriefings = async (vehicleId) => {
    const DB = window.PCN_DB; if(!DB || isDemo) return;
    const {data} = await DB.briefings.list(vehicleId).catch(()=>({data:[]}));
    setBriefings(prev=>({...prev, [vehicleId]: data||[]}));
    refreshAttention();
  };
  const addFindingVideo = async (file) => {
    const f = findingEdit; if(!f || !file) return;
    if((f.videos||[]).length>=FINDING_MAX_VIDEOS){ toast_(`Maximal ${FINDING_MAX_VIDEOS} Videos je Eintrag`,"err"); return; }
    if(file.size > FINDING_MAX_VIDEO_MB*1024*1024){ toast_(`Video zu groß (${Math.round(file.size/1048576)} MB) — maximal ${FINDING_MAX_VIDEO_MB} MB, also etwa 30 Sekunden`,"err"); return; }
    const type = file.type || (/\.mov$/i.test(file.name)?"video/quicktime":"video/mp4");
    if(isDemo){ toast_("Im Demo-Modus werden keine Videos hochgeladen"); return; }
    setVideoUpload({name:file.name, pct:0});
    try {
      const {data, error} = await window.PCN_DB.findings.videoUploadUrl(f.vehicleId, type, file.size);
      if(error) throw new Error(error);
      await uploadFindingVideo(data.signedUrl, file, pct=>setVideoUpload({name:file.name, pct}));
      const video = {path:data.path, name:file.name, size:file.size, type, url:URL.createObjectURL(file)};
      setFindingEdit(p=>p&&({...p, videos:[...(p.videos||[]), video]}));
      toast_("Video hochgeladen ✓ — Speichern nicht vergessen");
    } catch(e){ toast_(e.message||"Video konnte nicht hochgeladen werden","err"); }
    finally { setVideoUpload(null); }
  };
  const sendBriefing = async () => {
    const b = briefingEdit; if(!b) return;
    if(!b.selected.length){ toast_("Bitte mindestens einen Punkt auswählen","err"); return; }
    if(!b.phone.trim() && !b.email.trim()){ toast_("Bitte Telefon oder E-Mail für Rückfragen angeben","err"); return; }
    if(isDemo){ toast_("Demo: Briefing wird nicht versendet"); setBriefingEdit(null); return; }
    setBriefingBusy(true);
    const token = newCaseToken();
    const {data, error} = await window.PCN_DB.briefings.create(b.vehicleId, {
      token, findingIds:b.selected, message:b.message, includeFin:b.includeFin, recipientLabel:b.recipientLabel,
      contact:{phone:b.phone, email:b.email, preferred:b.preferred},
    }).catch(e=>({error:e?.message}));
    setBriefingBusy(false);
    if(error){ toast_(error,"err"); return; }
    try { store.setItem(BRIEFING_TOKENS_KEY, JSON.stringify({...briefingTokens(), [data.id]:token})); } catch {}
    setBriefingEdit(null);
    setBriefingResult({vehicleId:b.vehicleId, link:briefingLink(data.id, token), label:b.recipientLabel});
    loadBriefings(b.vehicleId);
  };
  const shareBriefingLink = async (link, label) => {
    const text = `Reparatur-Briefing${label?" für "+label:""} — Fotos, Videos und Beschreibung: `;
    if(navigator.share){ try { await navigator.share({title:"Reparatur-Briefing", text, url:link}); return; } catch(e){ if(e?.name==="AbortError") return; } }
    try { await navigator.clipboard.writeText(link); toast_("Link kopiert ✓"); } catch { window.prompt("Link kopieren:", link); }
  };
  // Detailansicht für den Eigentümer: Dokumentation der Werkstatt
  const [briefingView, setBriefingView] = useState(null); // {vehicleId, id, data}
  const [briefingOnSite, setBriefingOnSite] = useState("");
  const openBriefing = async (vehicleId, id) => {
    setBriefingView({vehicleId, id, data:null}); setBriefingOnSite("");
    const {data, error} = await window.PCN_DB.briefings.detail(id).catch(e=>({error:e?.message}));
    if(error){ toast_(error,"err"); setBriefingView(null); return; }
    setBriefingView({vehicleId, id, data});
  };
  const [briefingReply, setBriefingReply] = useState({});   // ref -> Text
  const [briefingLimit, setBriefingLimit] = useState({});   // approvalId -> Betrag
  const refreshBriefing = async () => { const bv=briefingView; if(bv){ await openBriefing(bv.vehicleId, bv.id); loadBriefings(bv.vehicleId); } };
  const sendBriefingReply = async (ref) => {
    const bv = briefingView; const text=(briefingReply[ref]||"").trim(); if(!bv||!text) return;
    const {error} = await window.PCN_DB.briefings.ownerMessage(bv.id, ref, text).catch(e=>({error:e?.message}));
    if(error){ toast_(error,"err"); return; }
    setBriefingReply(p=>({...p,[ref]:""})); toast_("Antwort gesendet ✓"); refreshBriefing();
  };
  const decideApproval = async (a, decision) => {
    const bv = briefingView; if(!bv) return;
    if(decision==="freigeben"){
      const limit = Number(String(briefingLimit[a.id] ?? a.estimate).replace(",","."));
      if(!(limit>0)){ toast_("Bitte einen Kostenrahmen angeben","err"); return; }
      const text = APPROVAL_TEXT(bv.data?.recipientLabel||"die Werkstatt", a.title, limit);
      if(!window.confirm("Kostenpflichtig beauftragen?\n\n„"+text+"“\n\n"+APPROVAL_NOTICE)) return;
      const {error} = await window.PCN_DB.briefings.approvalDecide(bv.id, a.id, "freigeben", limit, null).catch(e=>({error:e?.message}));
      if(error){ toast_(error,"err"); return; }
      toast_("Freigabe erteilt ✓ — die Werkstatt sieht sie sofort");
    } else {
      if(!window.confirm("Anfrage ablehnen? Die Werkstatt führt diese Leistung dann nicht aus.")) return;
      const {error} = await window.PCN_DB.briefings.approvalDecide(bv.id, a.id, "ablehnen", null, null).catch(e=>({error:e?.message}));
      if(error){ toast_(error,"err"); return; }
      toast_("Abgelehnt");
    }
    refreshBriefing();
  };
  const revokeApproval = async (a) => {
    const bv = briefingView; if(!bv) return;
    if(!window.confirm("Freigabe widerrufen? Das geht nur, solange die Werkstatt sie noch nicht bestätigt hat.")) return;
    const {error} = await window.PCN_DB.briefings.approvalRevoke(bv.id, a.id).catch(e=>({error:e?.message}));
    if(error){ toast_(error,"err"); return; }
    toast_("Freigabe widerrufen"); refreshBriefing();
  };
  const decideBriefingExtra = async (extraId, decision) => {
    const bv = briefingView; if(!bv) return;
    if(decision==="uebernehmen" && !window.confirm("In deine Mängelliste übernehmen? Das ist nur eine Notiz für dich — kein Auftrag an die Werkstatt.")) return;
    const {error} = await window.PCN_DB.briefings.decideExtra(bv.id, extraId, decision).catch(e=>({error:e?.message}));
    if(error){ toast_(error,"err"); return; }
    toast_(decision==="uebernehmen" ? "In die Mängelliste übernommen ✓" : "Verworfen");
    await openBriefing(bv.vehicleId, bv.id); loadFindings(bv.vehicleId, true); loadBriefings(bv.vehicleId);
  };
  const transferBriefing = async () => {
    const bv = briefingView; if(!bv) return;
    if(!window.confirm("Dokumentation der Werkstatt ins Logbuch übernehmen? Erledigte Punkte werden in deiner Mängelliste auf „behoben“ gesetzt.")) return;
    const {error} = await window.PCN_DB.briefings.transfer(bv.id, briefingOnSite||null).catch(e=>({error:e?.message}));
    if(error){ toast_(error,"err"); return; }
    const {data:lb} = await window.PCN_DB.logbook.list(bv.vehicleId).catch(()=>({data:null}));
    if(lb) setLogbook(prev=>({...prev, [bv.vehicleId]: lb}));
    loadFindings(bv.vehicleId, true); loadBriefings(bv.vehicleId);
    setBriefingView(null);
    toast_(`Ins Logbuch übernommen ✓ (+${POINTS.logbook} Pkt)`);
  };
  const revokeBriefing = async (vehicleId, id) => {
    if(!window.confirm("Link zurückziehen? Die Werkstatt kann das Briefing dann nicht mehr öffnen.")) return;
    const {error} = await window.PCN_DB.briefings.revoke(id).catch(e=>({error:e?.message}));
    if(error){ toast_(error,"err"); return; }
    loadBriefings(vehicleId); toast_("Link zurückgezogen");
  };
  const loadFindings = async (vehicleId, force=false) => {
    const DB = window.PCN_DB; if(!DB || isDemo || (findings[vehicleId] && !force)) return;
    const {data, error} = await DB.findings.list(vehicleId).catch(e=>({error:e?.message}));
    if(error){ toast_("Mängelliste konnte nicht geladen werden: "+error,"err"); return; }
    setFindings(prev=>({...prev, [vehicleId]: data||[]}));
    refreshAttention();
  };
  const saveFinding = async (alsoLogbook) => {
    const f = findingEdit; if(!f) return;
    if(!f.title.trim()){ toast_("Bitte kurz beschreiben, was festgestellt wurde","err"); return; }
    const {vehicleId, toLogbook:_t, ...rest} = f;
    const finding = {...rest, videos:(rest.videos||[]).map(({url,...v})=>v)};
    setFindingBusy(true);
    let id = finding.id;
    if(!isDemo){
      const {data, error} = await window.PCN_DB.findings.save(vehicleId, finding).catch(e=>({error:e?.message}));
      if(error){ setFindingBusy(false); toast_(error,"err"); return; }
      id = data?.id || id;
    } else id = id || "demo_"+Date.now();
    const saved = {...finding, videos: rest.videos||[], id, createdAt: finding.createdAt || new Date().toISOString()};
    setFindings(prev=>({...prev, [vehicleId]: [saved, ...(prev[vehicleId]||[]).filter(x=>x.id!==id)]}));
    // Behobener Mangel → auf Wunsch als Reparatur ins Logbuch (zählt für Historie & Punkte)
    if(alsoLogbook && finding.status==="behoben"){
      const entry = { date: finding.fixedAt || new Date().toISOString().slice(0,10), type:"Reparatur",
        km: finding.km ? String(finding.km) : "", notes: [finding.title, finding.fixNote].filter(Boolean).join(" — "),
        workshop:"", amount: finding.cost!==""&&finding.cost!=null ? Number(finding.cost) : null, source:"finding" };
      if(!isDemo){
        const {data:le, error} = await window.PCN_DB.logbook.add(vehicleId, entry).catch(e=>({error:e?.message}));
        if(error) toast_("Logbuch-Eintrag fehlgeschlagen: "+error,"err");
        else setLogbook(prev=>({...prev, [vehicleId]:[...(prev[vehicleId]||[]), le||entry]}));
      } else setLogbook(prev=>({...prev, [vehicleId]:[...(prev[vehicleId]||[]), {...entry,id:"demo_"+Date.now()}]}));
    }
    setFindingBusy(false); setFindingEdit(null); refreshAttention();
    toast_(isDemo ? "Demo: nur lokal gespeichert" : alsoLogbook&&finding.status==="behoben" ? `Gespeichert ✓ und ins Logbuch übernommen (+${POINTS.logbook} Pkt)` : "Gespeichert ✓");
  };
  const deleteFinding = async (vehicleId, id, title) => {
    if(!window.confirm(`${title?`„${title}“`:"Diesen Eintrag"} endgültig löschen?\n\nFotos und Videos dazu werden ebenfalls entfernt. Bereits gesendete Reparatur-Briefings behalten ihre Kopie, bis du den Link zurückziehst.`)) return;
    if(!isDemo && id && !String(id).startsWith("demo_")){
      const {error} = await window.PCN_DB.findings.remove(id).catch(e=>({error:e?.message}));
      if(error){ toast_(error,"err"); return; }
    }
    setFindings(prev=>({...prev, [vehicleId]: (prev[vehicleId]||[]).filter(x=>x.id!==id)}));
    setFindingEdit(null); toast_("Eintrag gelöscht"); refreshAttention();
  };

  // ── Sprachsteuerung: erkannten Befehl ausführen (nur Navigation/Öffnen) ──
  const openFindingsOf = vid => findings[vid] ? findings[vid].filter(x=>x.status!=="behoben").length : (attention[vid]?.openFindings||0);
  const briefingActionsOf = vid => {
    const list = briefings[vid];
    if(!list) return attention[vid]?.briefingActions||0;
    return list.filter(b=>!b.revokedAt).reduce((n,b)=>{
      const p=b.progress||{}; const live=!b.completedAt && new Date(b.expiresAt)>new Date();
      return n + (live?(p.approvalsOpen||0)+(p.unanswered||0):0) + (p.extrasOpen||0) + (b.completedAt&&!b.logbookTransferredAt?1:0);
    },0);
  };
  const legalDraftFor = vid => !!legalDraft && (legalDraft.affectedVehicleId===vid || legalDraft.vehicleId===vid);
  const openVehicleSection = (v, sec) => {
    setViewV(v); setScreen("vehicle");
    if(sec) setOpenSections(p=>({...p,[v.id+"_"+sec]:true}));
    if(sec==="findings"){ loadFindings(v.id); loadBriefings(v.id); }
    if(sec) setTimeout(()=>document.getElementById(`sec-${v.id}-${sec}`)?.scrollIntoView({behavior:"smooth",block:"start"}), 350);
  };
  // Offene Punkte in den eigenen Fahrzeugakten (Werkzeug-Symbol im Kopf)
  const akteItems = myVehicles.flatMap(v=>{
    const out=[], nf=openFindingsOf(v.id), nb=briefingActionsOf(v.id);
    if(nf) out.push({id:v.id+"_f", v, sec:"findings", icon:"🔍", label:nf===1?"1 offener Mangel":`${nf} offene Mängel`});
    if(nb) out.push({id:v.id+"_b", v, sec:"findings", icon:"🔧", label:nb===1?"1 Werkstatt-Punkt wartet auf dich":`${nb} Werkstatt-Punkte warten auf dich`});
    if(legalDraftFor(v.id)) out.push({id:v.id+"_l", v, sec:"emergency", icon:"🆘", label:"Angefangene Unfallmeldung"});
    else if((legalCases[v.id]||[]).some(c=>c.status==="error")) out.push({id:v.id+"_e", v, sec:"emergency", icon:"🆘", label:"Unfallmeldung noch nicht gesendet"});
    if(pendingWorkshopVehicleIds.has(v.id)) out.push({id:v.id+"_w", v, sec:null, icon:"🛠️", label:"Werkstatt-Zugriff wartet auf deine Bestätigung"});
    if(pendingTransferVehicleIds.has(v.id)) out.push({id:v.id+"_t", v, sec:"dashboard", icon:"🔑", label:"Übertragungsantrag wartet auf deine Bestätigung"});
    return out;
  });
  // Startseite: "Neueste Mitglieder-Fahrzeuge" + "Zuletzt angesehen" (unter "Meine Fahrzeuge")
  const renderDashDiscover = () => (<>
            {/* ── Neueste Mitglieder-Fahrzeuge: max 3, Rest in Community ── */}
            {displayVehicles.filter(v=>!myVehicles.find(m=>m.id===v.id)).length>0&&(
              <div style={{marginBottom:32}}>
              <div style={{marginBottom:16}}>
                <div style={{fontSize:18,fontWeight:800,color:C.white,letterSpacing:.2,paddingBottom:8,borderBottom:`1px solid ${C.gold}66`,marginBottom:8,lineHeight:1.3}}>
                  🚗 Neueste Mitglieder-Fahrzeuge
                </div>
                <div style={{display:"flex",justifyContent:"flex-end"}}>
                  <button onClick={()=>setTab("community")} style={{background:"none",border:"none",color:C.red,fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:"'Inter',sans-serif",padding:"2px 0"}}>
                    Alle ansehen →
                  </button>
                </div>
              </div>
                <Carousel
                  items={displayVehicles.filter(v=>!myVehicles.find(m=>m.id===v.id)).slice(0,8)}
                  cardWidth={150}
                  renderItem={(v)=>{
                    const owner = Object.values(allUsers).find(u=>u.id===v.userId);
                    return (
                      <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,
                        overflow:"hidden",cursor:"pointer"}}
                        onClick={()=>{
                          const priv = typeof v.privacy==="string" ? JSON.parse(v.privacy||"{}") : (v.privacy||{});
                          setPublicV({...v, privacy:{...DEF_PRIVACY,...priv}});
                          setScreen("public");
                        }}>
                        <div style={{height:100,overflow:"hidden",background:"#111",position:"relative",
                          display:"flex",alignItems:"center",justifyContent:"center"}}>
                          {getCoverImage(v)
                            ?<img src={getCoverImage(v)} alt="" style={{width:"100%",height:"100%",objectFit:"cover"}} onError={e=>e.target.style.display="none"}/>
                            :<span style={{fontSize:30}}>🏎️</span>}
                          {(listings[v.id]||[]).length>0&&
                            <div style={{position:"absolute",bottom:5,left:5,background:C.gold,color:"#0a0a0a",
                              borderRadius:4,padding:"1px 6px",fontSize:9,fontWeight:800}}>💰 Zum Verkauf</div>}
                          <button onClick={e=>{e.stopPropagation();toggleFavorite(v.id);}}
                            style={{position:"absolute",top:5,right:5,background:"rgba(0,0,0,.6)",
                              border:"none",borderRadius:"50%",width:26,height:26,cursor:"pointer",
                              fontSize:15,display:"flex",alignItems:"center",justifyContent:"center",
                              backdropFilter:"blur(4px)",WebkitTapHighlightColor:"transparent"}}>
                            {isFavorite(v.id)?"❤️":"🤍"}
                          </button>
                        </div>
                        <div style={{padding:"9px 10px"}}>
                          <div style={{fontWeight:700,fontSize:15,color:C.white,
                            overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>
                            {v.hersteller} {v.modell}
                          </div>
                          <div style={{fontSize:12,color:C.muted,marginTop:2,
                            overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>
                            {v.baujahr}{owner?.name?` · ${owner.name.split(" ")[0]}`:v.ownerName?` · ${v.ownerName}`:""}
                            {owner?.isAdmin&&<span style={{color:C.gold,fontWeight:700}}> 🏆</span>}
                          </div>
                        </div>
                      </div>
                    );
                  }}/>
              </div>
            )}

              {/* ── Zuletzt angesehen ── */}
              {recentVehicles.length>0&&(
                <div style={{marginBottom:18}}>
                  <div style={{fontSize:18,fontWeight:800,color:C.white,letterSpacing:.2,paddingBottom:8,borderBottom:`1px solid ${C.gold}66`,marginBottom:16,lineHeight:1.3,display:"block"}}>🕐 Zuletzt angesehen</div>
                  <div style={{display:"flex",gap:10,overflowX:"auto",scrollbarWidth:"none",paddingBottom:4,paddingTop:8,
                    maskImage:recentVehicles.length>2?"linear-gradient(90deg,#000 88%,transparent)":"none",
                    WebkitMaskImage:recentVehicles.length>2?"linear-gradient(90deg,#000 88%,transparent)":"none"}}>
                    {recentVehicles.map(rv=>(
                      <div key={rv.id} style={{flexShrink:0,width:130,position:"relative"}}>
                        <div
                          onClick={()=>{
                            const full = vehicles[rv.id]||DEMO_VEHICLES[rv.id];
                            if(full){ setPublicV({...full,privacy:{...DEF_PRIVACY,...(full.privacy||{})}}); setScreen("public"); }
                            else if(rv.qarId){
                              const DB=window.PCN_DB;
                              if(DB) DB.vehicles.getPublic(rv.qarId).then(({data})=>{
                                if(data) setPublicV({...data,privacy:{...DEF_PRIVACY,...(data.privacy||{})}});
                              });
                              setScreen("public");
                            }
                          }}
                          style={{cursor:"pointer",borderRadius:10,overflow:"hidden",
                            border:`1px solid ${C.border}`,background:C.card}}>
                          <div style={{height:80,overflow:"hidden",background:"#111",position:"relative"}}>
                            {getCoverImage(rv)
                              ? <img src={getCoverImage(rv)} alt="" style={{width:"100%",height:"100%",objectFit:"cover"}} onError={e=>e.target.style.display="none"}/>
                              : <div style={{display:"flex",alignItems:"center",justifyContent:"center",height:"100%",fontSize:28}}>🚗</div>}
                            {(listings[rv.id]||[]).length>0&&
                              <div style={{position:"absolute",bottom:4,left:4,background:C.gold,color:"#0a0a0a",
                                borderRadius:4,padding:"1px 5px",fontSize:9,fontWeight:800}}>💰 Zum Verkauf</div>}
                            {/* ✕ sitzt sauber in der oberen rechten Ecke des Bildes */}
                            <button
                              onClick={e=>{
                                e.stopPropagation();
                                setRecentVehicles(prev=>{
                                  const updated=prev.filter(v=>v.id!==rv.id);
                                  store.setItem("pcn_recent_vehicles",JSON.stringify(updated));
                                  return updated;
                                });
                              }}
                              style={{position:"absolute",top:5,right:5,zIndex:10,
                                width:22,height:22,borderRadius:"50%",
                                background:"rgba(0,0,0,.6)",border:"none",backdropFilter:"blur(4px)",
                                color:"#fff",fontSize:13,fontWeight:900,
                                cursor:"pointer",display:"flex",alignItems:"center",
                                justifyContent:"center",lineHeight:1,fontFamily:"sans-serif",
                                WebkitTapHighlightColor:"transparent"}}>
                              ✕
                            </button>
                          </div>
                          <div style={{padding:"7px 8px"}}>
                            <div style={{fontSize:13,fontWeight:700,color:C.white,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{rv.hersteller} {rv.modell}</div>
                            <div style={{fontSize:12,color:C.muted,marginTop:2}}>{rv.kennzeichen||rv.qarId}</div>
                          </div>
                        </div>
                      </div>
                    ))}
                    <button onClick={()=>{setRecentVehicles([]);store.removeItem("pcn_recent_vehicles");}}
                      style={{flexShrink:0,width:44,background:"none",border:`1px dashed ${C.border}`,
                        borderRadius:10,color:"#555",cursor:"pointer",fontSize:16,minHeight:119,
                        display:"flex",alignItems:"center",justifyContent:"center"}}
                      title="Alle entfernen">
                      🗑
                    </button>
                  </div>
                </div>
              )}

  </>);
  // Plattform-Funktionen: Handy unter den Fahrzeugen, Desktop rechts unter den News
  const renderDashPlatform = () => (<>
              {/* ── 3. Plattform-Funktionen — nur solange noch etwas gesperrt ist ── */}
              {LOCKED_FEATURES.some(f=>!unlockedFeatures.has(f.id))&&(()=>{
                const unlockedCount = LOCKED_FEATURES.filter(f=>unlockedFeatures.has(f.id)).length;
                return (
            <div className="acc-box" style={{background:C.card,border:showPlatformFeatures?`2px solid ${C.blue}`:`1px solid ${C.border}`,boxShadow:showPlatformFeatures?`0 0 0 3px ${C.blue}26`:"none",borderRadius:12,marginBottom:8,transition:"border-color .15s, box-shadow .15s"}}>
              <button onClick={()=>setShowPlatformFeatures(s=>!s)}
                style={{width:"100%",background:"none",border:"none",padding:"12px 14px",
                  display:"flex",alignItems:"center",gap:10,cursor:"pointer",fontFamily:"'Inter',sans-serif"}}>
                <span style={{fontSize:20,flexShrink:0}}>⚙️</span>
                <div style={{flex:1,minWidth:0,textAlign:"left"}}>
                  <div style={{fontSize:14,fontWeight:700,color:C.white}}>Plattform-Funktionen</div>
                  <div style={{fontSize:12,color:C.muted}}>{unlockedCount} von {LOCKED_FEATURES.length} freigeschaltet</div>
                </div>
                <span style={{fontSize:16,color:C.muted,flexShrink:0,transition:"transform .2s",
                  transform:showPlatformFeatures?"rotate(180deg)":"rotate(0deg)"}}>▾</span>
              </button>
              {showPlatformFeatures&&(
              <div style={{padding:"0 14px 14px",borderTop:`1px solid ${C.border}`}}>
                <div style={{display:"flex",justifyContent:"flex-end",marginTop:10,marginBottom:4}}>
                  <button onClick={()=>setShowInfoModal(true)}
                    style={{background:"none",border:"none",color:C.muted,cursor:"pointer",fontSize:16,lineHeight:1}}>ℹ️</button>
                </div>

              {/* Active functions */}
              {LOCKED_FEATURES.filter(f=>unlockedFeatures.has(f.id)).length>0&&(
                <div style={{marginBottom:10}}>
                  {LOCKED_FEATURES.filter(f=>unlockedFeatures.has(f.id)).map(f=>(
                    <div key={f.id} onClick={()=>setShowFeatureDetail(f)}
                      style={{background:`${C.green}0d`,border:`1px solid ${C.green}33`,borderRadius:11,padding:"12px 14px",marginBottom:7,display:"flex",gap:12,alignItems:"center",cursor:"pointer"}}>
                      <span style={{fontSize:22,flexShrink:0}}>{f.icon}</span>
                      <div style={{flex:1}}>
                        <div style={{fontSize:15,fontWeight:700,color:C.white}}>{f.label}</div>
                        <div style={{fontSize:12,color:C.green,marginTop:2}}>✓ Freigeschaltet · {f.desc}</div>
                      </div>
                      <span style={{fontSize:16,color:C.green,flexShrink:0}}>›</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Locked functions — greyed out grid, tappable for explanation */}
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
                {LOCKED_FEATURES.filter(f=>!unlockedFeatures.has(f.id)).map(f=>(
                  <div key={f.id} onClick={()=>setShowFeatureDetail(f)}
                    style={{background:"#111",border:`1px solid ${C.border}`,borderRadius:11,padding:"12px 11px",
                      opacity:.6,position:"relative",cursor:"pointer",transition:"opacity .15s"}}
                    onMouseEnter={e=>e.currentTarget.style.opacity=".85"}
                    onMouseLeave={e=>e.currentTarget.style.opacity=".6"}>
                    <div style={{position:"absolute",top:7,right:8,fontSize:13}}>🔒</div>
                    <div style={{fontSize:20,marginBottom:5}}>{f.icon}</div>
                    <div style={{fontSize:13,fontWeight:700,color:"#888",marginBottom:2}}>{f.label}</div>
                    <div style={{fontSize:9,color:"#444",lineHeight:1.4}}>{f.milestone}</div>
                  </div>
                ))}
              </div>
              <div style={{fontSize:12,color:"#444",marginTop:10,textAlign:"center",lineHeight:1.6}}>
                Mehr Funktionen freischalten: Fahrzeug anlegen · Logbuch führen · Events besuchen
              </div>
              </div>
              )}
            </div>
                );
              })()}
  </>);
  const TrashBtn = ({onClick,title="Löschen"}) => (
    <button type="button" title={title} aria-label={title} className="hov"
      onClick={e=>{e.stopPropagation(); onClick();}}
      style={{background:"none",border:`1px solid ${C.border}`,borderRadius:8,width:34,height:34,flexShrink:0,
        display:"flex",alignItems:"center",justifyContent:"center",fontSize:16,cursor:"pointer",color:C.muted}}>🗑</button>
  );
  const RedDot = ({title}) => <span title={title} aria-label={title} style={{width:9,height:9,borderRadius:"50%",background:C.red,flexShrink:0,display:"inline-block",boxShadow:`0 0 0 2px ${C.red}33`}}/>;
  const handleVoiceCommand = (said) => {
    const cmd = parseVoiceCommand(said, myVehicles);
    const own = v => v && myVehicles.some(x=>x.id===v.id);
    const pickVehicle = () => cmd.vehicle || (screen==="vehicle" && own(viewV) ? viewV : myVehicles.length===1 ? myVehicles[0] : null);
    const openSection = openVehicleSection;
    const needVehicle = what => toast_(myVehicles.length ? `Für welches Fahrzeug? Sag z. B. „${what} mit dem ${myVehicles[0].modell||myVehicles[0].hersteller||"…"}“` : "Lege zuerst ein Fahrzeug an","err");
    switch(cmd.type){
      case "help": return "help";
      case "tab":
        if(isGuest && cmd.tab!=="messages"){ toast_("Nur für Mitglieder"); return; }
        setScreen("app"); setTab(cmd.tab); toast_("🎙️ "+({dashboard:"Startseite",events:"Events",community:"Community",messages:"Nachrichten",profile:"Profil"}[cmd.tab]));
        return;
      case "back": if(screen==="vehicle") setScreen("app"); else setTab("dashboard"); return;
      case "scan": setScreen("app"); openScanner(); return;
      case "addVehicle": setScreen("app"); setTab("dashboard"); setShowAddV(true); return;
      case "openVehicle": setViewV(cmd.vehicle); setScreen("vehicle"); toast_("🎙️ "+[cmd.vehicle.hersteller,cmd.vehicle.modell].filter(Boolean).join(" ")); return;
      case "accident": {
        const v = pickVehicle(); if(!v) return needVehicle("Unfall");
        openSection(v, "emergency");
        if(legalDraft && (legalDraft.affectedVehicleId===v.id || legalDraft.vehicleId===v.id)) setLegalCaseEdit({...legalDraft, vehicleId:v.id});
        else setLegalCaseEdit({vehicleId:v.id,affectedVehicleId:v.id,...legalCaseEmpty(),callbackPhone:me?.phone||""});
        return;
      }
      case "emergency": { const v = pickVehicle(); if(!v) return needVehicle("Pannenhilfe"); openSection(v, "emergency"); return; }
      case "finding": {
        const v = pickVehicle(); if(!v) return needVehicle("Mangel");
        openSection(v, "findings"); loadFindings(v.id); loadBriefings(v.id);
        setFindingEdit({vehicleId:v.id,...findingEmpty(),km:v.kilometerstand||""});
        return;
      }
      case "briefing": {
        const v = pickVehicle(); if(!v) return needVehicle("Reparatur-Briefing");
        openSection(v, "findings"); loadFindings(v.id); loadBriefings(v.id);
        toast_("Wähle unter „Mängel & Feststellungen“ die Punkte fürs Briefing");
        return;
      }
      case "logbook": { const v = pickVehicle(); if(!v) return needVehicle("Logbuch-Eintrag"); openSection(v, "logbook"); setShowAddLog(v.id); return; }
      default: toast_(`Nicht verstanden: „${said}“ — sag „Hilfe“`, "err");
    }
  };

  // ── Dokumentenablage: laden, hochladen, löschen, nachträglich auswerten ──
  const loadVehicleDocuments = async (vehicleId) => {
    const DB = window.PCN_DB; if(!DB || isDemo) return;
    const {data} = await DB.vehicleDocuments.list(vehicleId).catch(()=>({data:[]}));
    setVehicleDocuments(prev=>({...prev, [vehicleId]: data||[]}));
  };
  const uploadDocumentToArchive = async (vehicleId, dataUrl) => {
    const DB = window.PCN_DB;
    if(isDemo){ toast_("Im Demo-Modus nicht dauerhaft gespeichert"); setShowDocArchive(null); return; }
    setDocUploadBusy(true);
    const {data, error} = await DB.vehicleDocuments.upload(vehicleId, me.id, docUploadCategory, dataUrl, docUploadLabel.trim()||null).catch(e=>({error:e?.message}));
    setDocUploadBusy(false);
    if(error){ toast_(error,"err"); return; }
    setVehicleDocuments(prev=>({...prev, [vehicleId]: [
      { id:data.id, category:docUploadCategory, image:dataUrl, label:docUploadLabel.trim()||null, analyzedAt:null, logbookEntryId:null, createdAt:new Date().toISOString() },
      ...(prev[vehicleId]||[]),
    ]}));
    setDocUploadLabel(""); setDocUploadCategory("wartung");
    setShowDocArchive(null);
    toast_("Dokument abgelegt ✓ — Auswertung kann jederzeit nachgeholt werden");
  };
  const deleteArchivedDocument = async (vehicleId, docId, label) => {
    if(!window.confirm(`Dokument ${label?`„${label}“ `:""}endgültig löschen?`)) return;
    const DB = window.PCN_DB;
    if(!isDemo){
      const {error} = await DB.vehicleDocuments.delete(docId, me.id).catch(e=>({error:e?.message}));
      if(error){ toast_(error,"err"); return; }
    }
    setVehicleDocuments(prev=>({...prev, [vehicleId]: (prev[vehicleId]||[]).filter(d=>d.id!==docId)}));
    toast_("Dokument entfernt");
  };
  // Startet die bestehende KI-Auswertung fuer ein BEREITS abgelegtes Dokument
  // statt eine neue Fotoaufnahme zu verlangen — genau der "spaeter nachholen"-
  // Weg aus der Anforderung.
  const startRetroactiveAnalysis = (doc) => {
    setAnalyzingDocId(doc.id);
    setDocScanCategory(doc.category);
    setDocScanResult({ fields:null }); // wird gleich von analyzeDocument ueberschrieben
    setDocScanOpen(true);
    setShowDocArchive(null);
    analyzeDocument(doc.image);
  };

  const addVehicle = async () => {
    if(!addVForm.modell||!addVForm.kennzeichen) return toast_("Modell und Kennzeichen angeben","err");
    const DB=window.PCN_DB;
    // Bonus gilt nur für das allererste Fahrzeug einer frisch registrierten
    // Person, in derselben Sitzung — nicht für jedes weitere Fahrzeug, und
    // nicht mehr, sobald die Sitzung vorbei ist (justRegistered dann false).
    const isFirstVehicle = myVehicles.length===0;
    const earnsBonus = justRegistered && isFirstVehicle;
    const newV={
      qarId:genQARId(), userId:me.id, owner:me.email,
      ...addVForm,
      images:addVForm.images||[],
      image:(addVForm.images||[])[0]||"",
      privacy:{...DEF_PRIVACY},
      registrationBonus: earnsBonus,
    };
    // Demo-Modus: nur lokal — nichts in die echte DB schreiben
    if(isDemo){
      const demoV = {...newV, id:"DEMO_"+Date.now().toString(36)};
      setVehicles(p=>({...p,[demoV.id]:demoV}));
      setShowAddV(false);
      setAnalyzeResult(null); setAnalyzing(false); setAnalyzeHiRes(null);
      setAddVForm({hersteller:"Porsche",modell:"",baujahr:"",kennzeichen:"",farbe:"",kraftstoff:"Benzin",getriebe:"",images:[]});
      const demoPts = earnsBonus ? POINTS.vehicle_added*POINTS.vehicle_added_registration_bonus_mult : POINTS.vehicle_added;
      toast_(`${demoV.hersteller} ${demoV.modell} angelegt ✓ (+${demoPts} Pkt${earnsBonus?" — Registrierungsbonus! 🎉":""})`);
      return;
    }

    const {data:saved,error}=await DB.vehicles.save(newV);
    if(error){
      const msg = typeof error==="string" ? error : (error.message||JSON.stringify(error));
      console.error("Fahrzeug speichern fehlgeschlagen:", error);
      toast_("Fehler: "+String(msg).slice(0,70),"err");
      return;
    }
    // Merge saved data (from DB) with local data — DB may not return all fields
    const vehicle = saved && saved.id
      ? { ...newV, ...saved }  // DB returned full object
      : { ...newV, id:"V"+Date.now() }; // Fallback: local ID
    setVehicles(prev=>({...prev,[vehicle.id]:vehicle}));
    setShowAddV(false);
    setAnalyzeResult(null); setAnalyzing(false); setAnalyzeHiRes(null);
    setAddVForm({hersteller:"Porsche",modell:"",baujahr:"",kennzeichen:"",farbe:"",kraftstoff:"Benzin",getriebe:"",images:[]});
    if(earnsBonus){
      toast_(`Fahrzeug hinzugefügt ✓ · QAR-ID: ${vehicle.qarId} — Registrierungsbonus: ${POINTS.vehicle_added*POINTS.vehicle_added_registration_bonus_mult} Punkte! 🎉`);
    } else {
      toast_("Fahrzeug hinzugefügt ✓ · QAR-ID: "+vehicle.qarId);
    }
  };

  const addLogEntry = async (vehicleId) => {
    if(!addLogForm.km) return toast_("Kilometerstand angeben","err");
    const DB=window.PCN_DB;
    const {data:e,error}=await DB.logbook.add(vehicleId,{date:today(),...addLogForm});
    if(error){toast_("Fehler","err");return;}
    setLogbook(prev=>({...prev,[vehicleId]:[e,...(prev[vehicleId]||[])]}));
    setShowAddLog(null); setAddLogForm({type:"Ölwechsel",km:"",notes:"",workshop:""});
    toast_("Eintrag gespeichert ✓");
  };

  // ── Werkstatt erstellt einen Service-Eintrag über ihren genehmigten
  // Zugang — Betriebsname wird automatisch als "workshop" im Eintrag
  // vermerkt, bei einmaligem Zugang wird er danach automatisch verbraucht.
  const [workshopEntryForm, setWorkshopEntryForm] = useState({type:"Ölwechsel", km:"", notes:""});
  const saveWorkshopEntry = async () => {
    const grant = showWorkshopEntryForm; if(!grant) return;
    if(!workshopEntryForm.km) return toast_("Kilometerstand angeben","err");
    const DB=window.PCN_DB;
    const {data:e,error}=await DB.logbook.add(grant.vehicleId,{
      date:today(), ...workshopEntryForm, workshop: me?.workshopName||me?.name||"Werkstatt",
      createdByWorkshopId: me?.id,
    });
    if(error){toast_("Fehler","err");return;}
    setLogbook(prev=>({...prev,[grant.vehicleId]:[e,...(prev[grant.vehicleId]||[])]}));
    setWorkshopVehicleEntries(prev=>[e,...prev]);
    if(grant.scope==="once"){
      await DB.workshopAccess.markUsed(grant.id).catch(()=>{});
      setMyWorkshopGrants(prev=>prev.filter(g=>g.id!==grant.id));
    }
    setShowWorkshopEntryForm(null);
    setWorkshopEntryForm({type:"Ölwechsel", km:"", notes:""});
    toast_("Service-Eintrag gespeichert ✓");
  };

  // Lädt für die Werkstatt AUSSCHLIESSLICH die eigenen Logbuch-Einträge zu
  // einem Fahrzeug — fremde Werkstatt-Einträge und die des Eigentümers
  // bleiben unsichtbar, damit kein Wettbewerber erkennbar wird.
  const loadWorkshopVehicleView = async (grant) => {
    setShowWorkshopVehicleView(grant);
    const DB = window.PCN_DB;
    const {data} = await DB.logbook.listForWorkshop(grant.vehicleId, me.id).catch(()=>({data:[]}));
    setWorkshopVehicleEntries(data||[]);
  };

  const LISTING_CATEGORY_LABELS = {auto:"🚗 Fahrzeug", felgen_reifen:"⚙️ Felgen/Reifen", sonstiges:"📦 Sonstiges"};

  const loadListingsFor = async (vehicleId) => {
    const DB=window.PCN_DB; if(!DB) return;
    const {data} = await DB.listings.list(vehicleId);
    if(data) setListings(prev=>({...prev,[vehicleId]:data}));
  };

  const saveListing = async () => {
    const target = showAddListing;
    if(!target) return;
    const openVehicleId = typeof target==="object" ? target.vehicleId : target;
    const editId = typeof target==="object" ? target.editId : null;
    // Bei Kategorie "auto" bestimmt die Flotten-Auswahl das eigentliche Ziel-
    // fahrzeug — kann von dem Fahrzeug abweichen, dessen Akte gerade offen ist.
    const targetVehicleId = listingForm.category==="auto"
      ? (listingForm.linkedVehicleId || openVehicleId)
      : openVehicleId;
    const priceNum = listingForm.price!=="" && listingForm.price!=null ? Number(listingForm.price) : null;
    const payload = {
      category: listingForm.category,
      description: listingForm.description,
      price: priceNum,
      images: listingForm.images||[],
    };
    const DB=window.PCN_DB;
    if(isDemo){
      // Demo-Modus: nur lokal, nichts in die echte DB schreiben
      if(editId){
        setListings(prev=>({...prev,[targetVehicleId]:(prev[targetVehicleId]||[]).map(l=>l.id===editId?{...l,...payload}:l)}));
      } else {
        setListings(prev=>({...prev,[targetVehicleId]:[{id:"demo_"+Date.now(),vehicleId:targetVehicleId,...payload},...(prev[targetVehicleId]||[])]}));
      }
      setShowAddListing(null); setListingForm({category:"auto",description:"",price:"",images:[],linkedVehicleId:""});
      toast_("Angebot gespeichert (Demo — nicht dauerhaft)");
      return;
    }
    if(editId){
      const {error} = await DB.listings.update(editId, payload.category, payload.description, payload.price, payload.images);
      if(error){ toast_("Fehler beim Speichern","err"); return; }
      setListings(prev=>({...prev,[targetVehicleId]:(prev[targetVehicleId]||[]).map(l=>l.id===editId?{...l,...payload}:l)}));
      toast_("Angebot aktualisiert ✓");
    } else {
      const {data,error} = await DB.listings.add(targetVehicleId, payload.category, payload.description, payload.price, payload.images);
      if(error){ toast_("Fehler beim Speichern","err"); return; }
      setListings(prev=>({...prev,[targetVehicleId]:[data,...(prev[targetVehicleId]||[])]}));
      toast_(`${LISTING_CATEGORY_LABELS[payload.category]} inseriert ✓`);
      // Synchronisation: ein neues "Auto"-Angebot setzt automatisch den
      // "Zu verkaufen"-Live-Status, falls er nicht schon aktiv ist —
      // siehe setStatus() für die umgekehrte Richtung.
      if(payload.category==="auto"){
        const alreadyForSale = (getActiveStatus(targetVehicleId)||[]).some(s=>s.text==="Zu verkaufen");
        if(!alreadyForSale) await setStatus(targetVehicleId, {icon:"💰", text:"Zu verkaufen"});
      }
    }
    setShowAddListing(null); setListingForm({category:"auto",description:"",price:"",images:[],linkedVehicleId:""});
  };

  const removeListing = async (vehicleId, listingId) => {
    const DB=window.PCN_DB;
    const removed = (listings[vehicleId]||[]).find(l=>l.id===listingId);
    if(!isDemo && DB){
      const {error} = await DB.listings.remove(listingId);
      if(error){ toast_("Fehler beim Löschen","err"); return; }
    }
    setListings(prev=>({...prev,[vehicleId]:(prev[vehicleId]||[]).filter(l=>l.id!==listingId)}));
    // Synchronisation: wird das "Auto"-Angebot entfernt, verschwindet auch
    // der zugehörige "Zu verkaufen"-Live-Status, damit beide konsistent bleiben.
    if(removed?.category==="auto"){
      const saleSlot = (getActiveStatus(vehicleId)||[]).find(s=>s.text==="Zu verkaufen");
      if(saleSlot) await clearStatus(vehicleId, saleSlot.id);
    }
    toast_("Angebot entfernt");
  };

  // ── Gesuche ("Ich suche") ──
  const openWantedForm = (opts={}) => {
    if(!me || me.role==="guest"){ toast_("Bitte als Mitglied anmelden","err"); return; }
    if(opts.ad){
      const a=opts.ad;
      setWantedForm({category:a.category||"sonstiges",description:a.description||"",
        budget:a.budget!=null?String(a.budget):"",vehicleId:a.vehicleId||""});
      setShowWantedForm({editId:a.id});
    } else {
      setWantedForm({...WANTED_FORM_EMPTY, category:opts.category||WANTED_FORM_EMPTY.category, vehicleId:opts.vehicleId||""});
      setShowWantedForm({});
    }
  };

  const saveWanted = async () => {
    const editId = showWantedForm?.editId||null;
    const description = (wantedForm.description||"").trim();
    if(!description){ toast_("Bitte beschreiben, was du suchst","err"); return; }
    const budget = wantedForm.budget!==""&&wantedForm.budget!=null ? Number(wantedForm.budget) : null;
    if(budget!=null && (!isFinite(budget)||budget<0)){ toast_("Budget prüfen","err"); return; }
    const ad = {category:wantedForm.category, description, budget, vehicleId:wantedForm.vehicleId||null};
    if(isDemo){
      setWantedAds(prev0=>{
        const prev = prev0.length ? prev0 : DEMO_WANTED;
        return editId
          ? prev.map(a=>a.id===editId?{...a,...ad}:a)
          : [{id:"demo_"+Date.now(),userId:me.id,userName:me.name,createdAt:new Date().toISOString(),...ad},...prev];
      });
      setShowWantedForm(null); setWantedForm(WANTED_FORM_EMPTY);
      toast_("Gesuch gespeichert (Demo — nicht dauerhaft)");
      return;
    }
    const {data,error} = await window.PCN_DB.wanted.save(editId?{...ad,id:editId}:ad);
    if(error||!data){ toast_(error||"Fehler beim Speichern","err"); return; }
    setWantedAds(prev=> editId ? prev.map(a=>a.id===editId?data:a) : [data,...prev]);
    setShowWantedForm(null); setWantedForm(WANTED_FORM_EMPTY);
    toast_(editId?"Gesuch aktualisiert ✓":"Gesuch veröffentlicht ✓");
  };

  const removeWanted = async (ad) => {
    if(!window.confirm("Gesuch wirklich löschen?")) return;
    if(!isDemo){
      const {error} = await window.PCN_DB.wanted.remove(ad.id);
      if(error){ toast_(error,"err"); return; }
    }
    setWantedAds(prev=>(prev.length||!isDemo?prev:DEMO_WANTED).filter(a=>a.id!==ad.id));
    toast_("Gesuch gelöscht");
  };

  // Antwort auf ein Gesuch: eigener Chat mit dem Suchenden (ohne Fahrzeugbezug)
  const contactWanted = async (ad) => {
    if(!me || me.role==="guest"){ toast_("Bitte als Mitglied anmelden","err"); return; }
    if(ad.userId===me.id){ toast_("Das ist dein eigenes Gesuch","err"); return; }
    if(isDemo){ toast_("Im Demo-Modus nicht verfügbar — echtes Konto nötig","err"); return; }
    const DB=window.PCN_DB;
    const title = "Gesuch: "+(ad.description||"").slice(0,40)+((ad.description||"").length>40?"…":"");
    if(!allUsers[ad.userId]) setAllUsers(prev=>({...prev,[ad.userId]:{id:ad.userId,name:ad.userName||"PCN-Mitglied",role:"member"}}));
    const {data:myThreadsLive} = await DB.threads.list(me.id).catch(()=>({data:[]}));
    const all = [...(myThreadsLive||[]), ...Object.values(threads)];
    const existing = all.find(t=>(t.vehicleName||t.vehicle_name)===title && (t.participants||[]).includes(ad.userId) && (t.participants||[]).includes(me.id));
    if(existing){
      setThreads(prev=>({...prev,[existing.id]:{...existing, vehicleName:existing.vehicleName||existing.vehicle_name}}));
      setActiveThread(existing.id); setScreen("chat");
      return;
    }
    const {data:t,error}=await DB.threads.create([me.id,ad.userId],null,title);
    if(error||!t){ toast_("Fehler: "+(error||"Chat konnte nicht angelegt werden"),"err"); return; }
    const sysText = `Antwort auf das Gesuch: ${WANTED_CATEGORY_LABELS[ad.category]||""} – ${ad.description}`;
    await DB.threads.send(t.id,"system",sysText);
    setThreads(prev=>({...prev,[t.id]:{...t, vehicleName:title, messages:[{id:uid(),from:"system",text:sysText,ts:fmtTime(),isSystem:true,read:true}]}}));
    setTab("messages"); setActiveThread(t.id); setScreen("chat");
    toast_("Chat mit dem Suchenden gestartet 💬");
  };

  const visibleWantedAds = () => (wantedAds.length||!isDemo) ? wantedAds : DEMO_WANTED;

  // Passende Angebote anderer Mitglieder in der Verkaufsbörse
  const matchingOffersFor = (ad) => Object.values(listings).flat()
    .filter(l=>l.category===ad.category && (vehicles[l.vehicleId]?.userId||null)!==ad.userId).length;

  const renderWantedCard = (ad, opts={}) => {
    const own = ad.userId===me?.id;
    const matches = opts.hideMatches ? 0 : matchingOffersFor(ad);
    const forV = ad.vehicleId ? vehicles[ad.vehicleId] : null;
    return (
      <div key={ad.id} style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,padding:"12px 14px",marginBottom:8}}>
        <div style={{display:"flex",justifyContent:"space-between",gap:10,alignItems:"flex-start"}}>
          <div style={{flex:1,minWidth:0}}>
            <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}>
              <span style={{fontWeight:700,fontSize:14,color:C.white}}>🔎 {WANTED_CATEGORY_LABELS[ad.category]||ad.category}</span>
              {ad.budget!=null&&<span style={{fontSize:15,fontWeight:800,color:C.gold}}>bis {Number(ad.budget).toLocaleString("de-DE")} €</span>}
            </div>
            <div style={{fontSize:14,color:"#bbb",lineHeight:1.5,marginTop:4,whiteSpace:"pre-wrap"}}>{ad.description}</div>
            <div style={{fontSize:12,color:C.muted,marginTop:6}}>
              {own?"Dein Gesuch":(ad.userName||"PCN-Mitglied")}
              {forV?` · für ${forV.hersteller||""} ${forV.modell||""}`:""}
              {ad.createdAt?` · ${new Date(ad.createdAt).toLocaleDateString("de-DE")}`:""}
            </div>
            {matches>0&&own&&(
              <button onClick={()=>{setTab("community");setScreen("app");setCommunityFilter("zumverkauf");}}
                style={{background:"none",border:"none",color:C.green,fontSize:13,fontWeight:700,cursor:"pointer",padding:0,marginTop:6}}>
                💡 {matches} passende{matches===1?"s":""} Angebot{matches===1?"":"e"} in der Börse →
              </button>
            )}
          </div>
          {own
            ? <div style={{display:"flex",gap:6,flexShrink:0}}>
                <button onClick={()=>openWantedForm({ad})}
                  style={{background:"none",border:`1px solid ${C.border}`,borderRadius:6,padding:"4px 8px",color:C.muted,fontSize:13,cursor:"pointer"}}>✏️</button>
                <button onClick={()=>removeWanted(ad)}
                  style={{background:"none",border:`1px solid ${C.border}`,borderRadius:6,padding:"4px 8px",color:C.red,fontSize:13,cursor:"pointer"}}>🗑</button>
              </div>
            : <button className="btn" onClick={()=>contactWanted(ad)}
                style={{flexShrink:0,padding:"8px 12px",fontSize:13}}>💬 Anbieten</button>}
        </div>
      </div>
    );
  };

  const renderWantedSheet = () => showWantedForm && (
    <div className="overlay" onClick={e=>{if(e.target===e.currentTarget)setShowWantedForm(null);}}>
      <div className="sheet">
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:6}}>
          <div style={{fontFamily:"'Inter',sans-serif",fontSize:22,fontWeight:800,color:C.white}}>
            {showWantedForm.editId?"Gesuch bearbeiten":"🔎 Ich suche"}
          </div>
          <button onClick={()=>setShowWantedForm(null)}
            style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1,flexShrink:0}}>✕</button>
        </div>
        <div style={{fontSize:13,color:C.muted,marginBottom:16,lineHeight:1.5}}>
          Dein Gesuch sehen alle angemeldeten Mitglieder. Wer etwas Passendes hat, schreibt dir direkt im Chat.
        </div>
        <div style={{fontSize:15,fontWeight:700,color:C.muted,marginBottom:8,letterSpacing:.2}}>Kategorie</div>
        <div style={{display:"flex",gap:6,marginBottom:14,flexWrap:"wrap"}}>
          {Object.entries(WANTED_CATEGORY_LABELS).map(([key,label])=>(
            <button key={key} onClick={()=>setWantedForm(p=>({...p,category:key}))}
              style={{padding:"8px 14px",borderRadius:8,border:`1.5px solid ${wantedForm.category===key?C.blue:C.border}`,
                background:wantedForm.category===key?`${C.blue}22`:"transparent",
                color:wantedForm.category===key?C.blue:C.muted,fontSize:14,fontWeight:700,
                cursor:"pointer",fontFamily:"'Inter',sans-serif"}}>
              {label}
            </button>
          ))}
        </div>
        <div style={{fontSize:15,fontWeight:700,color:C.muted,marginBottom:8,letterSpacing:.2}}>Was suchst du?</div>
        <textarea className="inp" rows={3} style={{marginBottom:14,resize:"vertical"}}
          placeholder={wantedForm.category==="auto"?"Modell, Baujahr, Ausstattung, Zustand …":"Teil, Größe/Teilenummer, Zustand …"}
          value={wantedForm.description} onChange={e=>setWantedForm(p=>({...p,description:e.target.value}))}/>
        <div style={{fontSize:15,fontWeight:700,color:C.muted,marginBottom:8,letterSpacing:.2}}>Budget (optional)</div>
        <input className="inp" type="number" inputMode="decimal" placeholder="bis € — leer lassen für offen" style={{marginBottom:14}}
          value={wantedForm.budget} onChange={e=>setWantedForm(p=>({...p,budget:e.target.value}))}/>
        {wantedForm.category!=="auto"&&myVehicles.length>0&&(
          <>
            <div style={{fontSize:15,fontWeight:700,color:C.muted,marginBottom:8,letterSpacing:.2}}>Für welches Fahrzeug? (optional)</div>
            <select className="inp" style={{marginBottom:16}} value={wantedForm.vehicleId||""}
              onChange={e=>setWantedForm(p=>({...p,vehicleId:e.target.value}))}>
              <option value="">— kein bestimmtes —</option>
              {myVehicles.map(mv=>(
                <option key={mv.id} value={mv.id}>{mv.hersteller} {mv.modell} {mv.baujahr?`(${mv.baujahr})`:""}</option>
              ))}
            </select>
          </>
        )}
        <button className="btn" style={{width:"100%"}} onClick={saveWanted}>
          {showWantedForm.editId?"Speichern ✓":"Gesuch veröffentlichen ✓"}
        </button>
      </div>
    </div>
  );

  // ── Eigentumsübertragung ──
  const startTransferAsBuyer = async (vehicleId) => {
    // Weg A: jemand scannt den bestehenden, permanenten QR-Code eines
    // fremden Fahrzeugs und will es übernehmen — erzeugt einen
    // individuellen Bestätigungscode für den Verkäufer.
    const DB=window.PCN_DB;
    if(isDemo){ toast_("Im Demo-Modus nicht verfügbar — echtes Konto nötig","err"); return; }
    setTransferBusy(true);
    const {data,error} = await DB.vehicles.startTransferViaScan(vehicleId, me.id);
    setTransferBusy(false);
    if(error){ toast_(error,"err"); return; }
    setPendingTransfer({...data, mode:"seller_initiated"});
    setShowForeignTransferStart(null);
    setShowBuyerConfirm({...data, mode:"seller_initiated"});
    toast_("Übernahme gestartet — bestätige jetzt deinen Teil, danach der Verkäufer seinen");
  };
  // Benachrichtigt den aktuellen Eigentuemer aktiv, wenn jemand eine
  // Uebertragung fuer sein Fahrzeug beantragt — sonst muesste er zufaellig
  // selbst in seine Fahrzeugakte schauen, um den offenen Antrag zu bemerken.
  const notifySellerOfTransferRequest = async (sellerUserId, vehicleId, vehicle) => {
    if(!sellerUserId || isDemo) return;
    const threadId = adminThreadId(sellerUserId);
    const cfg = (window.PCN_CONFIG||{});
    const vLabel = vehicle ? `${vehicle.hersteller||""} ${vehicle.modell||""}`.trim() : "dein Fahrzeug";
    try {
      await fetch(`${cfg.supabaseUrl}/rest/v1/messages`,{
        method:"POST",
        headers:{
          "apikey": cfg.supabaseKey,
          "Authorization": "Bearer " + cfg.supabaseKey,
          "Content-Type":"application/json",
        },
        body:JSON.stringify({
          thread_id:threadId, from_id:ADMIN_UUID,
          text:`🔑 Jemand möchte ${vLabel} übernehmen — bitte den Antrag in deiner Fahrzeugakte bestätigen oder ablehnen.`,
          is_system:true,
          payload:JSON.stringify({type:"transfer_requested",vehicleId}),
          created_at:new Date().toISOString()
        })
      });
    } catch(e) { console.warn("Übertragungs-Benachrichtigung nicht zugestellt:", e); }
  };

  // Benachrichtigt den Käufer aktiv, wenn der Verkäufer seinen Teil der
  // Übertragung bestätigt hat — sonst müsste der Käufer zufällig selbst
  // nachschauen, ob er noch final zustimmen muss.
  const notifyBuyerOfSellerConfirmation = async (buyerUserId, vehicleId, vehicle) => {
    if(!buyerUserId || isDemo) return;
    const threadId = adminThreadId(buyerUserId);
    const cfg = (window.PCN_CONFIG||{});
    const vLabel = vehicle ? `${vehicle.hersteller||""} ${vehicle.modell||""}`.trim() : "das Fahrzeug";
    try {
      await fetch(`${cfg.supabaseUrl}/rest/v1/messages`,{
        method:"POST",
        headers:{
          "apikey": cfg.supabaseKey,
          "Authorization": "Bearer " + cfg.supabaseKey,
          "Content-Type":"application/json",
        },
        body:JSON.stringify({
          thread_id:threadId, from_id:ADMIN_UUID,
          text:`✅ Der Verkäufer hat die Übertragung von ${vLabel} bestätigt — bitte gib jetzt deine finale Bestätigung, um die Übernahme abzuschließen.`,
          is_system:true,
          payload:JSON.stringify({type:"transfer_seller_confirmed",vehicleId}),
          created_at:new Date().toISOString()
        })
      });
    } catch(e) { console.warn("Käufer-Benachrichtigung nicht zugestellt:", e); }
  };

  // ── Werkstatt-Zugang: Anfrage, Entscheidung, Widerruf ───────────────────
  const notifyOwnerOfWorkshopRequest = async (ownerUserId, vehicleId, workshopName) => {
    if(!ownerUserId || isDemo) return;
    const threadId = adminThreadId(ownerUserId);
    const cfg = (window.PCN_CONFIG||{});
    try {
      await fetch(`${cfg.supabaseUrl}/rest/v1/messages`,{
        method:"POST",
        headers:{ "apikey": cfg.supabaseKey, "Authorization": "Bearer " + cfg.supabaseKey, "Content-Type":"application/json" },
        body:JSON.stringify({
          thread_id:threadId, from_id:ADMIN_UUID,
          text:`🔧 ${workshopName||"Eine Werkstatt"} möchte einen Service-Eintrag für dein Fahrzeug erstellen — bitte in deiner Fahrzeugakte bestätigen oder ablehnen.`,
          is_system:true,
          payload:JSON.stringify({type:"workshop_access_requested",vehicleId}),
          created_at:new Date().toISOString()
        })
      });
    } catch(e) { console.warn("Werkstatt-Anfrage-Benachrichtigung nicht zugestellt:", e); }
  };
  const notifyWorkshopOfDecision = async (workshopUserId, vehicleId, accepted, scope, vehicle) => {
    if(!workshopUserId || isDemo) return;
    const threadId = adminThreadId(workshopUserId);
    const cfg = (window.PCN_CONFIG||{});
    const vLabel = vehicle ? `${vehicle.hersteller||""} ${vehicle.modell||""}`.trim() : "das Fahrzeug";
    const text = accepted
      ? `✅ Zugang für ${vLabel} bestätigt (${scope==="ongoing"?"dauerhaft, bis widerrufen":"für einen Eintrag"}) — du kannst jetzt einen Service-Eintrag erstellen.`
      : `❌ Die Anfrage für ${vLabel} wurde abgelehnt.`;
    try {
      await fetch(`${cfg.supabaseUrl}/rest/v1/messages`,{
        method:"POST",
        headers:{ "apikey": cfg.supabaseKey, "Authorization": "Bearer " + cfg.supabaseKey, "Content-Type":"application/json" },
        body:JSON.stringify({
          thread_id:threadId, from_id:ADMIN_UUID, text, is_system:true,
          payload:JSON.stringify({type:"workshop_access_decided",vehicleId,accepted}),
          created_at:new Date().toISOString()
        })
      });
    } catch(e) { console.warn("Werkstatt-Entscheidungs-Benachrichtigung nicht zugestellt:", e); }
  };
  const requestWorkshopAccessForVehicle = async (vehicleId) => {
    const DB=window.PCN_DB;
    if(isDemo || !DB){ toast_("Im Demo-Modus nicht verfügbar — echtes Werkstattkonto nötig","err"); return; }
    setWorkshopRequestBusy(true);
    const {data,error} = await DB.workshopAccess.request(vehicleId, me.id);
    setWorkshopRequestBusy(false);
    if(error){ toast_(error,"err"); return; }
    const fv = vehicles[vehicleId] || Object.values(DEMO_VEHICLES).find(x=>x.id===vehicleId) || publicV;
    await notifyOwnerOfWorkshopRequest(data?.ownerUserId, vehicleId, me?.workshopName||me?.name);
    toast_("Anfrage gesendet — der Fahrzeugeigentümer muss zustimmen");
  };
  const decideWorkshopRequest = async (accept) => {
    const req = showWorkshopDecision; if(!req) return;
    const DB=window.PCN_DB;
    setTransferBusy(true);
    const {data,error} = await DB.workshopAccess.decide(req.id, me.id, accept, accept?workshopDecisionScope:undefined);
    setTransferBusy(false);
    if(error){ toast_(error,"err"); return; }
    setShowWorkshopDecision(null);
    setPendingWorkshopVehicleIds(prev=>{const next=new Set(prev); next.delete(req.vehicleId); return next;});
    const fv = vehicles[req.vehicleId] || Object.values(DEMO_VEHICLES).find(x=>x.id===req.vehicleId);
    await notifyWorkshopOfDecision(req.workshopUserId, req.vehicleId, accept, accept?workshopDecisionScope:null, fv);
    toast_(accept ? "Zugang gewährt" : "Anfrage abgelehnt");
  };
  const revokeWorkshopGrant = async (grantId, vehicleId) => {
    const DB=window.PCN_DB;
    const {error} = await DB.workshopAccess.revoke(grantId, me.id);
    if(error){ toast_(error,"err"); return; }
    setWorkshopGrants(prev=>({...prev, [vehicleId]: (prev[vehicleId]||[]).filter(g=>g.id!==grantId)}));
    toast_("Werkstatt-Zugang widerrufen");
  };

  const requestTransferAsBuyer = async (vehicleId) => {
    // Weg B: Käufer ist nicht mit dem Verkäufer vor Ort, stellt einen
    // Antrag über sein eigenes Konto — Verkäufer bestätigt später.
    const DB=window.PCN_DB;
    if(isDemo){ toast_("Im Demo-Modus nicht verfügbar — echtes Konto nötig","err"); return; }
    setTransferBusy(true);
    const {data,error} = await DB.vehicles.requestTransfer(vehicleId, me.id);
    setTransferBusy(false);
    if(error){ toast_(error,"err"); return; }
    setShowForeignTransferStart(null);
    const fv = vehicles[vehicleId] || Object.values(DEMO_VEHICLES).find(x=>x.id===vehicleId);
    await notifySellerOfTransferRequest(fv?.userId||fv?.owner, vehicleId, fv);
    toast_("Antrag gestellt — der Verkäufer muss ihn in seiner App bestätigen");
  };
  const requestTransferByQarId = async () => {
    const qarId = qarIdRequestInput.trim().toUpperCase();
    if(!qarId){ toast_("QAR-ID eingeben","err"); return; }
    const DB=window.PCN_DB;
    if(isDemo){ toast_("Im Demo-Modus nicht verfügbar — echtes Konto nötig","err"); return; }
    setTransferBusy(true);
    const {data:vehicle} = await DB.vehicles.findVehicleByQarId(qarId);
    if(!vehicle){ setTransferBusy(false); toast_("Kein Fahrzeug mit dieser QAR-ID gefunden","err"); return; }
    const {error} = await DB.vehicles.requestTransfer(vehicle.id, me.id);
    setTransferBusy(false);
    if(error){ toast_(error,"err"); return; }
    setShowTransferPanel(null);
    setQarIdRequestInput("");
    await notifySellerOfTransferRequest(vehicle.userId||vehicle.owner, vehicle.id, vehicle);
    toast_(`Antrag für ${vehicle.hersteller} ${vehicle.modell} gestellt — der Verkäufer muss ihn bestätigen`);
  };
  const saveBreakdownMembership = async () => {
    const DB=window.PCN_DB;
    if(isDemo){ toast_("Im Demo-Modus nicht dauerhaft speicherbar"); return; }
    setBreakdownBusy(true);
    const {error} = await DB.members.setBreakdownMembership(me.id, adacNrInput.trim(), avdNrInput.trim());
    setBreakdownBusy(false);
    if(error){ toast_("Fehler beim Speichern","err"); return; }
    setMe(prev=>({...prev, adacMemberNr:adacNrInput.trim(), avdMemberNr:avdNrInput.trim()}));
    toast_("Pannenhilfe-Daten gespeichert");
  };

  // ── Notfallprofile (ICE) ──
  const checkEmergencyAccess = async () => {
    const code = emergencyCodeInput.trim();
    if(!/^\d{4}$/.test(code)){ toast_("4-stelligen Code eingeben","err"); return; }
    const DB=window.PCN_DB;
    setEmergencyBusy(true);
    const {data,error} = await DB.emergencyProfiles.getByCode(showEmergencyAccess, code);
    setEmergencyBusy(false);
    if(error){ toast_(error,"err"); setEmergencyCodeInput(""); return; }
    setEmergencyResult(data);
  };
  const loadEmergencyProfiles = async (vehicleId) => {
    const DB=window.PCN_DB; if(!DB || isDemo) return;
    const {data,error} = await DB.emergencyProfiles.list(vehicleId, me.id);
    if(error){ toast_(error,"err"); return; }
    setEmergencyProfiles(data||[]);
  };
  const saveEmergencyProfileNow = async (vehicleId, profile) => {
    const DB=window.PCN_DB;
    if(isDemo){ toast_("Im Demo-Modus nicht verfügbar","err"); return; }
    if(!profile.name?.trim()){ toast_("Name eingeben","err"); return; }
    if(!/^\d{4}$/.test(profile.accessCode||"")){ toast_("4-stelliger Code erforderlich","err"); return; }
    setEmergencyEditBusy(true);
    const {error} = await DB.emergencyProfiles.save(vehicleId, me.id, profile);
    setEmergencyEditBusy(false);
    if(error){ toast_(error,"err"); return; }
    setShowEmergencyEdit(null);
    await loadEmergencyProfiles(vehicleId);
    toast_("Notfallprofil gespeichert");
  };
  const deleteEmergencyProfileNow = async (profileId, vehicleId) => {
    const DB=window.PCN_DB;
    setEmergencyEditBusy(true);
    const {error} = await DB.emergencyProfiles.remove(profileId, me.id);
    setEmergencyEditBusy(false);
    if(error){ toast_(error,"err"); return; }
    await loadEmergencyProfiles(vehicleId);
    toast_("Notfallprofil gelöscht");
  };
  const cancelTransfer = async (transferId, vehicleId) => {
    const DB=window.PCN_DB;
    setTransferBusy(true);
    await DB.vehicles.cancelTransfer(transferId);
    setTransferBusy(false);
    setPendingTransfer(null);
    setShowTransferPanel(null);
    if(vehicleId) setPendingTransferVehicleIds(prev=>{const next=new Set(prev); next.delete(vehicleId); return next;});
    toast_("Übertragung abgebrochen");
  };
  const loadPendingTransfer = async (vehicleId) => {
    const DB=window.PCN_DB; if(!DB || isDemo) return;
    const {data} = await DB.vehicles.getPendingTransfer(vehicleId);
    setPendingTransfer(data||null);
  };
  const loadScanLocations = async (vehicleId) => {
    const DB=window.PCN_DB; if(!DB || isDemo) return;
    const {data} = await DB.vehicles.getRecentScanLocations(vehicleId);
    setScanLocations(prev=>({...prev,[vehicleId]:data||[]}));
  };
  useEffect(()=>{
    if(!viewV || isDemo) return;
    const isOwnVehicle = me && (viewV.userId===me.id || viewV.owner===me.email);
    if(isOwnVehicle) loadScanLocations(viewV.id);
  }, [viewV?.id]);
  const confirmAsSeller = async (transfer, agreed, vehicleId) => {
    if(!agreed){ toast_("Bitte der Übertragung zustimmen","err"); return; }
    const DB=window.PCN_DB;
    setTransferBusy(true);
    const {data,error} = await DB.vehicles.confirmSellerSide(transfer.id, me.id, true);
    setTransferBusy(false);
    if(error){ toast_(error,"err"); return; }
    setShowSellerConfirm(null);
    setPendingTransfer(null);
    if(vehicleId) setPendingTransferVehicleIds(prev=>{const next=new Set(prev); next.delete(vehicleId); return next;});
    if(data?.requestedByUserId){
      const fv = vehicles[data.vehicleId] || Object.values(DEMO_VEHICLES).find(x=>x.id===data.vehicleId);
      await notifyBuyerOfSellerConfirmation(data.requestedByUserId, data.vehicleId, fv);
    }
    toast_("Bestätigt — sobald auch der Käufer zustimmt, ist die Übertragung abgeschlossen");
  };
  const confirmAsBuyer = async (transfer, agreed) => {
    if(!agreed){ toast_("Bitte den Nutzungsbedingungen zustimmen","err"); return; }
    const DB=window.PCN_DB;
    setTransferBusy(true);
    const {data,error} = await DB.vehicles.confirmBuyerSide(transfer.id, me.id, true, buyerVisibilityChoice);
    setTransferBusy(false);
    if(error){ toast_(error,"err"); return; }
    setShowBuyerConfirm(null);
    setBuyerVisibilityChoice({gallery:false, logbook:false, events:false});
    if(data?.vehicleId){
      toast_("Fahrzeug erfolgreich übernommen 🎉 — 30 Tage kostenlose Probezeit gestartet");
      if(typeof refreshAll==="function") refreshAll(me);
    } else {
      toast_("Bestätigt — wartet noch auf Zustimmung des Verkäufers");
    }
  };

  const cancelEvent = async (eventId, regId) => {
    const DB=window.PCN_DB;
    if(DB) await DB.events.cancel?.(regId).catch(()=>{});
    setParticipants(prev=>{
      const evParts = (prev[eventId]||[]).map(p=>p.id===regId?{...p,status:"cancelled"}:p);
      return {...prev,[eventId]:evParts};
    });
    toast_("Anmeldung storniert");
  };

  const joinEvent = async (eventId,vehicleId,cls) => {
    if(!vehicleId) return toast_("Fahrzeug wählen","err");
    const DB=window.PCN_DB;
    const {data:p,error}=await DB.events.join(eventId,me.id,vehicleId,cls);
    if(error){
      // Already registered — load existing from DB and show status
      const {data:parts} = await DB.events.participants(me.id).catch(()=>({data:null}));
      if(parts) {
        const existing = parts.filter(x=>x.eventId===eventId||x.event_id===eventId);
        if(existing.length>0) {
          setParticipants(prev=>({...prev,[eventId]:[...((prev[eventId]||[]).filter(x=>x.userId!==me.id)),...existing]}));
          toast_("Du bist bereits angemeldet 🟡");
          return;
        }
      }
      toast_("Fehler: "+error,"err");
      return;
    }
    const reg = p || { id:"P"+Date.now(), eventId, userId:me.id, vehicleId, class:cls, startNr:null, status:"pending" };
    setParticipants(prev=>{
      const existing = prev[eventId]||[];
      if(existing.find(x=>x.userId===me.id)) return prev;
      return {...prev,[eventId]:[...existing,reg]};
    });
    toast_("Anmeldung eingegangen — wird vom Admin bestätigt 🟡");
  };

  const openEditProfile = () => {
    setProfileForm({
      name: me?.name||"",
      phone: me?.phone||"",
      city: me?.city||"",
      bio: me?.bio||"",
      geburtstag: me?.geburtstag||"",
      avatar: me?.avatar||"",
      notifications_events: me?.notifications?.events!==false,
      notifications_messages: me?.notifications?.messages!==false,
    });
    setShowEditProfile(true);
  };

  // ── Passwort ändern ────────────────────────────────────────────────────────
  // Wichtig für vom Vorstand angelegte Accounts: die haben zunächst keins.
  const changePassword = async () => {
    if(pwNew.length < 6){ toast_("Mindestens 6 Zeichen","err"); return; }
    if(pwNew !== pwConfirm){ toast_("Passwörter stimmen nicht überein","err"); return; }
    if(isDemo){ toast_("Im Demo-Modus nicht möglich","err"); return; }
    setPwSaving(true);
    try {
      const DB = window.PCN_DB;
      const res = await DB.auth.changePassword(me.id, pwNew);
      if(res?.error){
        console.error("Passwort speichern:", res.error);
        toast_(String(res.error||"Speichern fehlgeschlagen"), "err");
        return;
      }
      setPwNew(""); setPwConfirm(""); setShowPwChange(false);
      toast_("✓ Passwort geändert");
    } catch(e) {
      console.error(e);
      toast_("Fehler beim Speichern","err");
    } finally {
      setPwSaving(false);
    }
  };

  const saveProfile = async () => {
    if(!profileForm.name.trim()){ toast_("Name darf nicht leer sein","err"); return; }
    const updated = {
      ...me,
      name: profileForm.name.trim(),
      phone: (profileForm.phone||"").trim(),
      city: (profileForm.city||"").trim(),
      bio: (profileForm.bio||"").trim(),
      geburtstag: profileForm.geburtstag||null,
      avatar: profileForm.avatar||me?.avatar||"",
      notifications: {
        events: profileForm.notifications_events,
        messages: profileForm.notifications_messages,
      },
    };
    setMe(updated);
    // Persist session locally (always)
    store.setItem("pcn_session", JSON.stringify(updated));
    // Patch in Supabase if active
    const DB = window.PCN_DB;
    if(DB && me?.id){
      try {
        const cfg = (window.PCN_CONFIG||{});
        // Nur Felder senden die es in der DB gibt — Fehler bei fehlenden Spalten abfangen
        const payload = {
          name: updated.name,
          phone: updated.phone||null,
          city: updated.city||null,
          bio: updated.bio||null,
          geburtstag: updated.geburtstag||null,
          avatar: updated.avatar||null,
        };
        const res = await fetch(
          `${cfg.supabaseUrl}/rest/v1/users?id=eq.${me.id}`,
          { method:"PATCH",
            headers:{
              "apikey": cfg.supabaseKey,
              "Authorization": "Bearer " + cfg.supabaseKey,
              "Content-Type":"application/json",
              "Prefer":"return=minimal",
            },
            body: JSON.stringify(payload),
          }
        );
        // Falls eine Spalte fehlt (PGRST204): nur den Namen speichern als Fallback
        if(!res.ok){
          await fetch(
            `${cfg.supabaseUrl}/rest/v1/users?id=eq.${me.id}`,
            { method:"PATCH",
              headers:{
                "apikey": cfg.supabaseKey,
                "Authorization": "Bearer " + cfg.supabaseKey,
                "Content-Type":"application/json",
                "Prefer":"return=minimal",
              },
              body: JSON.stringify({ name: updated.name }),
            }
          );
        }
      } catch(e){ console.warn("Supabase patch skipped:", e); }
    }
    setShowEditProfile(false);
    toast_("Profil gespeichert ✓");
  };

  const openEditVehicle = (v) => {
    setEditForm({
      hersteller:v.hersteller||"", modell:v.modell||"", baujahr:v.baujahr||"",
      kennzeichen:v.kennzeichen||"", farbe:v.farbe||"", kraftstoff:v.kraftstoff||"Benzin",
      getriebe:v.getriebe||"PDK", kilometerstand:v.kilometerstand||"",
      tuev_faelligkeit:v.tuev_faelligkeit||"", zustand:v.zustand||"",
      marktwert:v.marktwert||"", fin:v.fin||"",
      besonderheiten:v.besonderheiten||"", phone:v.phone||"",
    });
    setShowEditVehicle(v.id);
  };

  const saveVehicleEdit = async () => {
    const v = vehicles[showEditVehicle]; if(!v) return;
    if(!editForm.modell || !editForm.kennzeichen) { toast_("Modell und Kennzeichen angeben","err"); return; }
    const updated = {...v, ...editForm};
    setVehicles(prev=>({...prev,[v.id]:updated}));
    if(viewV?.id===v.id) setViewV(updated);
    const DB = window.PCN_DB;
    if(DB && !isDemo) await DB.vehicles.save(updated);
    setShowEditVehicle(null);
    toast_("Fahrzeugdaten gespeichert ✓");
  };

  const togglePrivacy = async (vehicleId,key) => {
    const v=vehicles[vehicleId]; if(!v) return;
    const currentPrivacy = {...DEF_PRIVACY,...(v.privacy||{})};
    const currentVal = currentPrivacy[key];
    const newPrivacy = {...currentPrivacy,[key]:!currentVal};
    const updated={...v,privacy:newPrivacy};
    setVehicles(prev=>({...prev,[vehicleId]:updated}));
    if(viewV?.id===vehicleId) setViewV(updated);
    const DB=window.PCN_DB;
    if(DB) await DB.vehicles.save(updated);
    toast_(`${key.replace("pub_","")}: ${!currentVal?"🔓 Öffentlich":"🔒 Privat"}`);
    // Broadcast to other tabs (public page)
    try { const bc=new BroadcastChannel("pcn_status");
      bc.postMessage({type:"vehicle_update",vehicleId}); bc.close(); } catch(e){}
  };

  const updateVehicleImage = async (vehicleId,dataUrl) => {
    const v=vehicles[vehicleId]; if(!v) return;
    const updated={...v,image:dataUrl};
    setVehicles(prev=>({...prev,[vehicleId]:updated}));
    if(viewV?.id===vehicleId) setViewV(updated);
    const DB=window.PCN_DB; await DB.vehicles.save(updated);
  };

  // Sanitize text input — strip HTML tags, limit length
  const sanitize = (t) => t.replace(/<[^>]*>/g,"").replace(/[<>]/g,"").trim().slice(0,1000);

  // PostHog Analytics — track key funnel events (called outside render)
  const track = useCallback((event, props={}) => {
    try {
      if(window.posthog) window.posthog.capture(event, {
        ...props, app:"pcn_mvp",
      });
    } catch(e){}
  }, []);

  const PETER_ID = "7701c779-1568-4c42-aa2d-b8506bc3e988";
  const DEMO_REPLIES = [
    "Gerne! Die Fahrzeugakte des 904 ist vollständig digital — Servicenachweise seit 1964, Rennhistorie und Gutachten sind alle hinterlegt.",
    "Ja, das Fahrzeug hat H-Kennzeichen. Beim Bellmot haben wir immer einen schönen Platz auf der PCN-Stellfläche — freue mich auf das Treffen!",
    "Der 904 wird selten bewegt, aber beim Clubabend im Kesselchen bin ich regelmäßig dabei. Mit dem 992 GT3 fahre ich häufiger.",
    "Die Marktwertanalyse auf der Plattform hat den 904 übrigens auf 1,3–1,5 Mio. EUR eingeschätzt — sehr nützliche Funktion!",
    "Danke für Ihr Interesse! Gerne teile ich die QR-Akte beim nächsten Treffen persönlich mit Ihnen.",
  ];
  let _demoReplyIdx = 0;

  const sendMsg = async (threadId,text) => {
    const clean = sanitize(text);
    if(!clean) return;
    const tempId = "m"+Date.now();
    const newMsg = {id:tempId,from:me.id,text:clean,created_at:new Date().toISOString(),read:false};
    setThreads(prev=>({...prev,[threadId]:{...prev[threadId],messages:[...(prev[threadId]?.messages||[]),newMsg]}}));

    // DB-Aufruf: die echte, von der Datenbank vergebene ID sofort
    // übernehmen — sonst trägt die Nachricht bis zum nächsten Realtime-
    // Sync/Poll (bis zu 15-45s) weiterhin die temporäre lokale ID, und ein
    // Löschversuch in dieser Zeit läuft in der DB ins Leere (die temporäre
    // ID existiert dort nie), während die Nachricht lokal kurz verschwindet
    // und beim nächsten Sync wieder auftaucht.
    const DB=window.PCN_DB;
    if(DB) {
      const res = await DB.threads.send(threadId,me.id,clean).catch(()=>null);
      if(res?.data?.id) {
        setThreads(prev=>({...prev,[threadId]:{...prev[threadId],
          messages:(prev[threadId]?.messages||[]).map(m=>m.id===tempId?{...m,id:res.data.id}:m)}}));
      }
    }
    track("message_sent", {thread_id:threadId, is_guest:me?.role==="guest"});

    // Demo chatbot auto-reply from Peter
    if(isDemo) {
      setTimeout(()=>{
        const reply = DEMO_REPLIES[_demoReplyIdx % DEMO_REPLIES.length];
        _demoReplyIdx++;
        const botMsg = {id:"bot"+Date.now(),from:PETER_ID,text:reply,created_at:new Date().toISOString(),read:false};
        setThreads(prev=>({...prev,[threadId]:{...prev[threadId],messages:[...(prev[threadId]?.messages||[]),botMsg]}}));
      }, 1200 + Math.random()*800);
    }
  };

  const startContact = async (vehicleId, asUser) => {
    const currentMe = asUser || me;
    if(!currentMe){ toast_("Bitte zuerst anmelden","err"); return; }
    const DB=window.PCN_DB;

    // Priority 1: publicV (already loaded on public page — guaranteed to have qarId)
    // Priority 2: local vehicles state
    // Priority 3: lookup by vehicleId in DB
    // Priority 4: demo vehicles fallback
    let v = (publicV?.id===vehicleId || publicV?.qarId===vehicleId) ? publicV : null;
    if(!v) v = vehicles[vehicleId];
    if(!v && DB){
      // Try direct DB lookup by vehicleId first
      const {data:rows} = await DB.vehicles.getVehicles(vehicleId).catch(()=>({data:null}));
      if(rows && rows[0]) v = rows[0];
    }
    if(!v && DB && publicV?.qarId){
      // Fallback: lookup by QAR-ID from publicV
      const {data:realV} = await DB.vehicles.getPublic(publicV.qarId);
      if(realV) v = realV;
    }
    if(!v) v = DEMO_VEHICLES[vehicleId];
    if(!v){ toast_("Fahrzeug nicht gefunden","err"); return; }
    if(v.owner===currentMe.email || v.userId===currentMe.id){ toast_("Das ist dein eigenes Fahrzeug","err"); return; }

    const ownerId = v.userId || v.owner;
    if(!ownerId){ toast_("Besitzer nicht gefunden","err"); return; }
    if(!allUsers[ownerId]){
      setAllUsers(prev=>({...prev,[ownerId]:{id:ownerId,name:"PCN-Mitglied",email:v.owner,role:"member"}}));
    }

    // Robust duplicate check — query DB directly by vehicle_id
    const {data:myThreadsLive} = DB ? await DB.threads.list(currentMe.id) : {data:[]};
    const allThreads = [...(myThreadsLive||[]), ...Object.values(threads)];
    const vId = v.id;
    const existing = allThreads.find(t=> {
      const tid = t.vehicleId||t.vehicle_id;
      if(tid !== vId) return false;
      const parts = t.participants||[];
      // Match by user ID or email
      return parts.includes(currentMe.id) || parts.includes(currentMe.email) ||
             parts.some(p=>p===currentMe.id||p===currentMe.email);
    });
    if(existing){
      const merged = {...existing, vehicleId: existing.vehicleId||existing.vehicle_id};
      setThreads(prev=>({...prev,[existing.id]:merged}));
      setActiveThread(existing.id); setScreen("chat");
      toast_("Chat fortgesetzt 💬");
      return;
    }
    const {data:t,error}=await DB.threads.create([currentMe.id,ownerId],v.id,`${v.hersteller} ${v.modell}`);
    if(error){toast_("Fehler: "+error,"err");return;}
    await DB.threads.send(t.id,"system",`Kontakt über QAR-ID: ${v.qarId}`);
    const newThread={...t,messages:[{id:uid(),from:"system",text:`Kontakt über QAR-ID: ${v.qarId}`,ts:fmtTime(),isSystem:true,read:true}]};
    setThreads(prev=>({...prev,[t.id]:newThread}));
    setTab("messages");
    setActiveThread(t.id);
    // Persist guest thread so it can be reopened later
    if(!currentMe.id || currentMe.role==="guest") {
      const gThread = {id:t.id, vehicleId:v.id, vehicleName:`${v.hersteller} ${v.modell}`, qarId:v.qarId, createdAt:new Date().toISOString()};
      setGuestThreads(prev=>{
        const updated=[gThread,...prev.filter(x=>x.id!==t.id)].slice(0,10);
        store.setItem("pcn_guest_threads", JSON.stringify(updated));
        return updated;
      });
    }
    setScreen("chat");
    toast_("Vertraulicher Kontakt gestartet 🔒");
  };

  // ── Triggered from the public-view "Nachricht senden" sheet ──
  // Logs in / registers / creates guest, then immediately opens the chat
  const submitWorkshopSignup = async () => {
    const f = workshopSignupForm;
    if(!f.workshopName.trim()||!f.workshopAddress.trim()||!f.contactName.trim()||!f.phone.trim()||!f.email.trim()||!f.password||!f.tradeRegisterNumber.trim()){
      toast_("Bitte alle Pflichtfelder ausfüllen","err"); return;
    }
    if(f.password.length<8){ toast_("Passwort braucht mindestens 8 Zeichen","err"); return; }
    const DB = window.PCN_DB;
    setWorkshopSignupBusy(true);
    const {data,error} = await DB.auth.registerWorkshop(f.workshopName,f.workshopAddress,f.contactName,f.email,f.password,f.phone,f.tradeRegisterNumber);
    setWorkshopSignupBusy(false);
    if(error){ toast_(error,"err"); return; }
    // Sofort einloggen — kein Freigabeschritt mehr noetig, Kontrolle findet
    // stattdessen beim Fahrzeug-Eigentuemer statt (Zugriff je Fahrzeug).
    setMe(data);
    setAllUsers(prev=>({...prev,[data.id]:data}));
    setShowWorkshopSignup(false);
    setWorkshopSignupForm({workshopName:"",workshopAddress:"",contactName:"",email:"",password:"",phone:"",tradeRegisterNumber:""});
    setScreen("app");
    toast_(`Willkommen, ${data.workshopName}! 🔧`);
  };

  const handleContactAuth = async () => {
    const DB = window.PCN_DB;
    const { name, email, code, password } = contactAuthForm;
    if(!email) { toast_("E-Mail angeben","err"); return; }
    let result;
    if(contactAuthMode === "guest"){
      // AGB-Zustimmung UND Marketing-Einwilligung sind beide Pflicht für die
      // Kontaktaufnahme — bewusste Entscheidung, kein Senden ohne beide Haken.
      if(!contactAgbAccepted||!contactMarketingOptIn) { toast_("Bitte beiden Punkten zustimmen","err"); return; }
      // Kein separates Namensfeld mehr im Gast-Fall — die Email selbst dient
      // als Anzeigename fürs Fahrzeugmitglied im Chat.
      result = await DB.auth.registerGuest(email, email, {
        contactAccepted: true,
        marketingOptIn: contactMarketingOptIn,
      });
    } else if(contactAuthMode === "register"){
      if(!name) { toast_("Name angeben","err"); return; }
      if(code.toUpperCase() !== CLUB_CODE) { toast_("Falscher Club-Code","err"); return; }
      result = await DB.auth.register(name, email, code);
    } else {
      if(!password) { toast_("Passwort eingeben","err"); return; }
      result = await DB.auth.loginWithPassword(email, password);
    }
    if(result.error){ toast_(result.error,"err"); return; }
    const u = result.data;
    setMe(u);
    setAllUsers(prev=>({...prev,[u.id]:u}));
    const vehicleId = showContactAuth;
    setShowContactAuth(null);
    setContactAuthForm({name:"",email:"",code:"",password:""});
    setContactAgbAccepted(false);
    setContactMarketingOptIn(false);
    toast_(`Willkommen, ${u.name}! 🏁`);
    // Pass u directly — don't rely on setMe() React state which hasn't updated yet
    await startContact(vehicleId, u);
  };

  const loadDemo = async () => {
    const DB = window.PCN_DB;
    if(DB && DB.backend === "local"){
      // Local backend: seed via localStorage directly (fast path)
      const stored=JSON.parse(store.getItem("pcn_v1")||"{}");
      stored.users={...stored.users,...DEMO_USERS};
      stored.session=DEMO_USERS.u1;
      stored.vehicles=DEMO_VEHICLES;
      stored.logbook=DEMO_LOGBOOK;
      stored.events={};
      stored.participants=DEMO_PARTICIPANTS;
      stored.threads=JSON.parse(JSON.stringify(DEMO_THREADS)); // fresh copy each login
      stored.reminders={"u1":[
        {id:"R1",vehicleId:"V001",title:"PCN TrackDay — Fahrzeug vorbereiten",date:dPlus(10),done:false},
        {id:"R2",vehicleId:"V002",title:"Sommerreifenwechsel",date:dPlus(4),done:false},
        {id:"R3",vehicleId:"V001",title:"TÜV Termin vereinbaren",date:dPlus(45),done:false},
      ]};
      store.setItem("pcn_v1",JSON.stringify(stored));
      await refreshAll(DEMO_USERS.u1);
    } else {
      // Supabase/API backend: demo runs purely in-memory, not persisted to DB
      // (avoids polluting the real database with fake demo data)
      //
      // WICHTIG: isDemoSession() im Storage-Layer erkennt eine Demo-Sitzung
      // über den "pcn_session"-Eintrag im Speicher — nicht über den React-
      // State. Ohne diesen Eintrag greift der guard()-Wrapper NICHT, und
      // Schreibversuche (z.B. Live-Status setzen) gehen als echte Anfragen
      // an Supabase raus, wo sie scheitern (die Demo-Fahrzeuge V001 etc.
      // existieren dort gar nicht) — genau das Problem, das zur
      // fälschlichen Fehlermeldung "Speichern fehlgeschlagen" führte.
      store.setItem("pcn_session", JSON.stringify({...DEMO_USERS.u1, isDemo:true}));
      setMe(DEMO_USERS.u1);
      setVehicles(DEMO_VEHICLES);
      setLogbook(DEMO_LOGBOOK);
      setParticipants(DEMO_PARTICIPANTS);
      // Clear session news cache — will be reloaded fresh
      window._dbNews = null;
      // Always reset demo threads — fresh every login
      // Keep deleted threads list — user intentionally deleted them
      // setThreads: only add demo threads that user hasn't deleted
      const deletedIds = JSON.parse(store.getItem("pcn_deleted_threads")||"[]");
      const freshThreads = {};
      Object.entries(JSON.parse(JSON.stringify(DEMO_THREADS))).forEach(([k,v])=>{
        if(!deletedIds.includes(k)) freshThreads[k]=v;
      });
      setThreads(freshThreads);
      setReminders([
        {id:"R1",vehicleId:"V001",title:"PCN TrackDay — Fahrzeug vorbereiten",date:dPlus(10),done:false},
        {id:"R2",vehicleId:"V002",title:"Sommerreifenwechsel",date:dPlus(4),done:false},
        {id:"R3",vehicleId:"V001",title:"TÜV Termin vereinbaren",date:dPlus(45),done:false},
      ]);
      // Load news/newsletter from Supabase (non-persistent — session only)
      if(DB) {
        // Fetch news from Supabase (session only — not persisted)
        try {
          const newsResp = await fetch(
            `${sbUrl()}/rest/v1/news?select=*&order=created_at.desc&limit=20`,
            {headers:{"apikey":sbKey(),"Authorization":"Bearer "+sbKey()}}
          );
          if(newsResp.ok) {
            const newsData = await newsResp.json();
            if(newsData && newsData.length>0) {
              // Merge DB news with DEMO_NEWS (DB takes priority, no localStorage persistence)
              window._dbNews = newsData.map(n=>({
                id:n.id,type:n.type||"news",icon:n.icon||"📰",
                title:n.title,body:n.body||"",date:n.created_at?.slice(0,10)||"",
                author:n.author,pinned:n.pinned||false
              }));
            }
          }
        } catch(e) {}
      }
      // Load events from Supabase
      if(DB) {
        const {data:liveEvs} = await DB.events.list().catch(()=>({data:null}));
        if(liveEvs && liveEvs.length>0) {
          const evMap={};
          liveEvs.forEach(e=>{evMap[e.id]=e;});
          setEvents(evMap);
        }
        // Load participants for demo user from Supabase
        const {data:liveParts} = await DB.events.participants("a0000000-0000-0000-0000-000000000001").catch(()=>({data:null}));
        if(liveParts && liveParts.length>0) {
          const pMap={...DEMO_PARTICIPANTS};
          liveParts.forEach(p=>{
            const eid=p.eventId||p.event_id;
            if(!pMap[eid]) pMap[eid]=[];
            const exists = pMap[eid].find(x=>x.id===p.id||x.userId===p.userId||x.user_id===p.user_id);
            if(!exists) pMap[eid].push(p);
            else Object.assign(exists, p); // update with fresh DB data
          });
          setParticipants(pMap);
        }
      }
    }
    // Add Peter to allUsers so his name shows in chat
    setAllUsers({
      ...DEMO_USERS,
      "7701c779-1568-4c42-aa2d-b8506bc3e988":{id:"7701c779-1568-4c42-aa2d-b8506bc3e988",name:"Peter K.",email:"business@gear7.de",role:"member",memberNr:"PCN-4213"},
    });
    setScreen("app"); setTab("dashboard");
    toast_("Demo geladen — Willkommen, Max! 🏁 (nicht in echter DB gespeichert)");
  };

  // ── CSS ────────────────────────────────────────────────────────────────────
  const CSS = `
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap');
    *{box-sizing:border-box;margin:0;padding:0;-webkit-tap-highlight-color:transparent}
    html,body,#root{height:100%}
    /* ── Robuste Viewport-Hoehe: 100vh als Fallback, 100dvh (dynamisch,
       reagiert auf ein-/ausblendende Browser-Adressleiste, z.B. Chrome
       mobil) wo unterstuetzt — behebt "Header oben angeschnitten". ── */
    .vh-screen{min-height:100vh}
    @supports (height:100dvh){.vh-screen{min-height:100dvh}}
    .vh-screen-exact{height:100vh}
    @supports (height:100dvh){.vh-screen-exact{height:100dvh}}
    body{background:linear-gradient(180deg,#1a1a1d 0%,#232326 100%);background-attachment:fixed;color:${C.white};font-family:'Inter',sans-serif;-webkit-font-smoothing:antialiased}
    input,select,textarea{font-family:'Inter',sans-serif;outline:none;color:${C.white};background:transparent}
    input::placeholder,textarea::placeholder{color:${C.muted}}
    select option{background:#191919}
    ::-webkit-scrollbar{width:3px}::-webkit-scrollbar-thumb{background:${C.border};border-radius:99px}
    @keyframes fadeIn{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:translateY(0)}}
    @keyframes slideDown{from{opacity:0;transform:translateY(-16px)}to{opacity:1;transform:translateY(0)}}
    @keyframes floatUp{0%{opacity:0;transform:translateY(4px) scale(.85)}18%{opacity:1;transform:translateY(-2px) scale(1.15)}100%{opacity:0;transform:translateY(-22px) scale(1)}}
    @keyframes slideUp{from{opacity:0;transform:translateY(20px)}to{opacity:1;transform:translateY(0)}}
    @keyframes scanline{0%{top:4px}50%{top:calc(100% - 6px)}100%{top:4px}}
    @keyframes spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}
    @keyframes marquee{0%{transform:translateX(0)}100%{transform:translateX(-50%)}}
    .news-marquee-wrap{overflow:hidden;width:100%;mask-image:linear-gradient(to right,transparent 0,#000 5%,#000 95%,transparent 100%);-webkit-mask-image:linear-gradient(to right,transparent 0,#000 5%,#000 95%,transparent 100%)}
    .news-marquee-track{display:flex !important;flex-direction:row !important;flex-wrap:nowrap !important;gap:12px;width:max-content !important;animation:marquee 34s linear infinite}
    .news-marquee-track:hover,.news-marquee-track:active{animation-play-state:paused}
    .btn{background:${C.red};color:#fff;border:none;border-radius:10px;padding:14px 18px;font-weight:700;font-size:16px;cursor:pointer;font-family:'Inter',sans-serif;transition:opacity .15s}
    .btn:active{opacity:.8}
    .btn.ghost{background:transparent;color:${C.white};border:1px solid ${C.border}}
    .btn.sm{padding:7px 13px;font-size:12px}
    .inp{background:${C.card};border:1px solid ${C.border};border-radius:10px;padding:14px 16px;color:${C.white};font-size:17px;width:100%;transition:border-color .15s;font-family:'Inter',sans-serif}
    .inp:focus{border-color:${C.blue}}
    .toast{position:fixed;bottom:80px;left:14px;right:14px;z-index:999;background:${C.dark};border:1px solid #333;border-radius:12px;padding:13px 16px;font-size:13px;font-weight:600;animation:slideUp .2s;box-shadow:0 8px 24px rgba(0,0,0,.8);white-space:pre-line}
    .toast.ok{border-color:${C.red}44;color:${C.white}}
    .toast.err{border-color:#ef444466;color:#ef4444}
    .tab-bar{position:fixed;bottom:0;left:0;right:0;background:${C.dark};border-top:1px solid ${C.border};display:flex;z-index:100;padding-bottom:env(safe-area-inset-bottom,0)}
    .tab-btn{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:9px 2px;border:none;background:transparent;cursor:pointer;gap:2px;font-family:'Inter',sans-serif;color:${C.muted};transition:color .15s;position:relative}
    .tab-btn.on{color:${C.blue}}
    .tab-btn .ico{font-size:23px;line-height:1}
    .tab-btn .lbl{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.5px}
    .badge{position:absolute;top:5px;right:calc(50% - 18px);background:${C.red};color:#fff;border-radius:99px;padding:1px 5px;font-size:9px;font-weight:800;min-width:16px;text-align:center;line-height:14px}
    .card{background:${C.card};border:1px solid ${C.border};border-radius:14px}
    .overlay{position:fixed;inset:0;background:rgba(0,0,0,.88);z-index:200;display:flex;align-items:flex-end;justify-content:center}
    .sheet{background:${C.dark};border-radius:20px 20px 0 0;width:100%;max-width:480px;border-top:1px solid ${C.border};padding:24px 16px;animation:slideUp .2s;max-height:88vh;overflow-y:auto}
    @media(min-width:640px){
      .overlay{align-items:center}
      .sheet{border-radius:20px;max-height:80vh}
    }
    /* ── Desktop (ab 1024 px): Navigation als Seitenleiste, breiterer Inhalt,
       Startseite und Fahrzeugakte zweispaltig. Handy/Tablet unverändert. ── */
    /* Reiter/Aufklapp-Boxen: Blau = aktiv. Hover nur auf Geräten mit Maus,
       damit es auf dem Handy nach dem Antippen nicht "hängen" bleibt. */
    @media(hover:hover){
      .acc-box:hover{border-color:${C.blue} !important;box-shadow:0 0 0 3px ${C.blue}1f !important}
      /* Alle anklickbaren Karten/Kacheln (Fahrzeugakten, News, Events, Mängel,
         Aktionen, Auswahl-Buttons …): blauer Rahmen beim Überfahren. Erkannt an
         cursor:pointer + abgerundeten Ecken; rote Aktions-Buttons (.btn) und die
         Navigation sind ausgenommen. outline statt border = kein Layout-Sprung. */
      :is(div,button,label,a,img)[style*="cursor: pointer"][style*="border-radius"]:not(.btn):not(.tab-btn):not(.voice-fab):not(:disabled):not([style*="background: rgb(213, 0, 28)"]):hover,
      .hov:not(:disabled):hover{
        outline:2px solid ${C.blue};outline-offset:-2px;
        transition:outline-color .15s}
    }
    .tab-brand{display:none}
    .back-float{position:fixed;top:calc(env(safe-area-inset-top, 0px) + 12px);left:12px;z-index:160}
    @media(min-width:1024px){.back-float{left:24px}.back-float.back-float-shell{left:244px}.veh-grid{margin-top:52px !important}}
    .veh-desk-only{display:none}
    .dash-desk{display:none}
    @media(min-width:1024px){.dash-desk{display:block}}
    .tab-bar.desk-only{display:none}
    @media(min-width:1024px){
      .tab-bar{top:0;bottom:0;right:auto;width:220px;flex-direction:column;justify-content:flex-start;border-top:none;border-right:1px solid ${C.border};padding:18px 12px;gap:2px;z-index:150;overflow-y:auto}
      .tab-bar.desk-only{display:flex}
      .tab-brand{display:block;padding:4px 14px 20px;font-weight:900;font-size:14px;color:${C.white};letter-spacing:.4px;border-bottom:1px solid ${C.border};margin-bottom:12px}
      .tab-btn{flex:0 0 auto;flex-direction:row;justify-content:flex-start;gap:12px;padding:11px 14px;border-radius:10px}
      .tab-btn:hover{background:#ffffff0d;color:${C.white}}
      .tab-btn.on{background:${C.blue}1f}
      .tab-btn .ico{font-size:20px;width:26px;text-align:center}
      .tab-btn .lbl{font-size:13px;letter-spacing:.3px}
      .tab-btn .badge{top:6px;left:32px;right:auto}
      .app-shell{padding-left:220px;padding-bottom:0 !important}
      .app-main{max-width:1080px !important;padding:24px 32px 48px !important}
      .app-main.tab-dashboard{max-width:1180px !important}
      /* Größere Fotos */
      .veh-hero{height:clamp(380px,46vh,560px) !important}
      .veh-thumb{width:128px !important;height:84px !important}
      .veh-card{flex-direction:column;margin-bottom:0 !important}
      .veh-card-img{width:100% !important;height:240px !important}
      .veh-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:14px}
      .veh-list:has(> .veh-card:nth-child(2)) .veh-card-img{height:180px !important}
      .stats-grid{grid-template-columns:repeat(4,minmax(0,1fr)) !important}
      .dash-mob{display:none}
      .dash-grid{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:32px;align-items:start}
      .dash-grid > .dash-col:first-child{order:2}
      .veh-gallery{max-width:1180px;margin:0 auto;padding:20px 32px 0}
      .veh-gallery > div{border-radius:16px;overflow:hidden}
      .veh-grid{max-width:1180px !important;display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);gap:28px;align-items:start;padding:24px 32px 48px !important}
      .veh-desk-only{display:block}
      .veh-mob-only{display:none}
      .veh-col .veh-gallery{padding:0 !important;max-width:none !important;margin:0 0 16px !important;zoom:1 !important}
      .veh-col .veh-hero{height:340px !important}
      /* Reiter-Spalte läuft beim Scrollen mit; ist sie länger als das Fenster
         (Reiter aufgeklappt), scrollt sie in sich. */
      .veh-side{position:sticky;top:16px;align-self:start;max-height:calc(100vh - 32px);overflow-y:auto;overscroll-behavior:contain;padding-right:4px}
      .toast{left:auto;right:32px;bottom:100px;width:420px}
      .voice-fab{bottom:28px !important;right:32px !important}
      .voice-panel{left:auto !important;right:32px !important;width:420px;bottom:96px !important}
    }
    /* Große Bildschirme: Inhalt (Schrift, Bilder, Abstände) proportional größer,
       damit die Fläche genutzt wird statt schwarzer Ränder. */
    @media(min-width:1280px){
      .app-main,.veh-grid,.veh-gallery{zoom:1.14}
      .veh-side{max-height:calc((100vh - 32px) / 1.14)}
      .app-main{max-width:1060px !important}
      .app-main.tab-dashboard,.veh-grid,.veh-gallery{max-width:1120px !important}
    }
    @media(min-width:1680px){
      .app-main,.veh-grid,.veh-gallery{zoom:1.28}
      .veh-side{max-height:calc((100vh - 32px) / 1.28)}
      .app-main.tab-dashboard,.veh-grid,.veh-gallery{max-width:1160px !important}
    }
    .tog{width:44px;height:24px;border-radius:99px;border:none;cursor:pointer;transition:background .2s;flex-shrink:0;position:relative;background:${C.border}}
    .tog::after{content:'';position:absolute;top:3px;left:3px;width:18px;height:18px;border-radius:99px;background:#fff;transition:transform .2s}
    .tog.on{background:${C.red}}.tog.on::after{transform:translateX(20px)}
  `;

  // ══════════════════════════════════════════════════════════════════════════════
  // SCANNER OVERLAY
  // ══════════════════════════════════════════════════════════════════════════════
  const ScannerOverlay = scannerOpen ? (
    <div style={{position:"fixed",inset:0,background:"#000",zIndex:300,display:"flex",flexDirection:"column"}}>
      <div style={{position:"absolute",top:0,left:0,right:0,zIndex:10,padding:"14px 16px",display:"flex",justifyContent:"space-between",alignItems:"center",background:"linear-gradient(to bottom,rgba(0,0,0,.8),transparent)"}}>
        <div>
          <div style={{fontFamily:"'Inter',sans-serif",fontSize:18,fontWeight:800,color:"#fff"}}>QR-Code scannen</div>
          <div style={{fontSize:13,color:"rgba(255,255,255,.5)"}}>Halte die Kamera über den QAR-Code</div>
        </div>
        <button onClick={closeScanner} style={{background:"rgba(0,0,0,.6)",border:"1px solid rgba(255,255,255,.2)",borderRadius:8,padding:"8px 14px",color:"#fff",cursor:"pointer",fontSize:15,fontWeight:700,fontFamily:"'Inter',sans-serif"}}>✕ Schließen</button>
      </div>
      <video ref={videoRef} style={{width:"100%",height:"100%",objectFit:"cover"}} muted playsInline/>
      <canvas ref={canvasRef} style={{display:"none"}}/>
      <div style={{position:"absolute",inset:0,display:"flex",alignItems:"center",justifyContent:"center",pointerEvents:"none"}}>
        {scannerStatus==="found"?(
          <div style={{width:220,height:220,border:"3px solid #22c55e",borderRadius:20,display:"flex",alignItems:"center",justifyContent:"center",background:"rgba(34,197,94,.15)"}}>
            <span style={{fontSize:64,color:"#22c55e"}}>✓</span>
          </div>
        ):(
          <div style={{position:"relative",width:220,height:220}}>
            <div style={{position:"absolute",top:0,left:0,width:32,height:32,borderTop:`3px solid ${C.red}`,borderLeft:`3px solid ${C.red}`,borderRadius:"8px 0 0 0"}}/>
            <div style={{position:"absolute",top:0,right:0,width:32,height:32,borderTop:`3px solid ${C.red}`,borderRight:`3px solid ${C.red}`,borderRadius:"0 8px 0 0"}}/>
            <div style={{position:"absolute",bottom:0,left:0,width:32,height:32,borderBottom:`3px solid ${C.red}`,borderLeft:`3px solid ${C.red}`,borderRadius:"0 0 0 8px"}}/>
            <div style={{position:"absolute",bottom:0,right:0,width:32,height:32,borderBottom:`3px solid ${C.red}`,borderRight:`3px solid ${C.red}`,borderRadius:"0 0 8px 0"}}/>
            {scannerStatus==="scanning"&&<div style={{position:"absolute",left:4,right:4,height:2,background:`linear-gradient(90deg,transparent,${C.red},transparent)`,animation:"scanline 1.8s ease-in-out infinite"}}/>}
          </div>
        )}
      </div>
      {scannerError&&(
        <div style={{position:"absolute",bottom:100,left:20,right:20,background:"rgba(0,0,0,.95)",border:"1px solid #ef4444",borderRadius:14,padding:"16px"}}>
          <div style={{color:"#ef4444",fontWeight:700,fontSize:14,marginBottom:6}}>⚠️ Kein Kamera-Zugriff</div>
          <div style={{color:"#999",fontSize:14,lineHeight:1.7,marginBottom:12,whiteSpace:"pre-line"}}>{scannerError}</div>
          <button onClick={()=>{setScannerError(null);setScannerStatus("loading");}}
            style={{background:C.red,border:"none",borderRadius:8,padding:"10px",color:"#fff",cursor:"pointer",fontSize:15,fontWeight:700,width:"100%",fontFamily:"'Inter',sans-serif"}}>Erneut versuchen</button>
        </div>
      )}
      <div style={{position:"absolute",bottom:0,left:0,right:0,padding:"14px 16px",background:"linear-gradient(to top,rgba(0,0,0,.95),transparent)",paddingBottom:"calc(20px + env(safe-area-inset-bottom,0))"}}>
        <div style={{fontSize:13,color:"rgba(255,255,255,.4)",textAlign:"center",marginBottom:8}}>Oder UID manuell eingeben</div>
        <input placeholder="QAR-XXXXXXXX" onChange={e=>{const v=e.target.value.toUpperCase();if(/^QAR-[A-Z2-9]{8}$/.test(v))handleScanResult(v);}}
          style={{width:"100%",background:"rgba(255,255,255,.1)",border:"1px solid rgba(255,255,255,.2)",borderRadius:8,padding:"10px 12px",color:"#fff",fontSize:14,fontFamily:"monospace",textTransform:"uppercase",letterSpacing:.4}}/>
      </div>
    </div>
  ) : null;

  // ══════════════════════════════════════════════════════════════════════════════
  // SPLASH
  // ══════════════════════════════════════════════════════════════════════════════
  if(screen==="splash") return (
    <div className="vh-screen" style={{background:C.black,display:"flex",flexDirection:"column"}}>
      <style>{CSS}</style>
      {/* ── Login-Hintergrund — immer sichtbar, unabhängig von der
           persönlichen bgTheme-Einstellung, da vor dem Login noch kein
           Nutzerkonto mit gespeicherten Präferenzen existiert. Verifiziert:
           echtes Porsche-Foto, Unsplash License. ── */}
      <div aria-hidden="true" style={{position:"fixed",inset:0,zIndex:-1,pointerEvents:"none",
        background:`linear-gradient(180deg,#0a0a0aee,#0a0a0acc),url(https://images.unsplash.com/photo-1749521228950-b6faa1e6da5f?w=1600&q=70&fm=jpg&fit=crop)`,
        backgroundSize:"cover",backgroundPosition:"center",backgroundRepeat:"no-repeat"}}/>
      {bgTheme!=="none"&&BACKGROUND_THEMES[bgTheme]&&<div aria-hidden="true" style={{position:"fixed",inset:0,zIndex:-1,pointerEvents:"none",opacity:BACKGROUND_THEMES[bgTheme].opacity??.65,background:BACKGROUND_THEMES[bgTheme].css,backgroundSize:"cover",backgroundPosition:"center",backgroundRepeat:"no-repeat"}}/>}
      {toast&&<div className={`toast ${toast.type}`}>{toast.msg}</div>}
      {isOffline&&<div style={{position:"fixed",top:0,left:0,right:0,zIndex:999,background:C.red,color:"#fff",textAlign:"center",padding:"6px 12px",fontSize:14,fontWeight:700,fontFamily:"'Inter',sans-serif"}}>📡 Keine Verbindung — Änderungen werden gespeichert, sobald du wieder online bist</div>}

      {/* ── Back to chat — for guests navigating to splash ── */}
      {me?.role==="guest"&&(
        <div style={{background:C.dark,padding:"10px 16px",display:"flex",alignItems:"center",borderBottom:`1px solid ${C.border}`}}>
          <BackButton label="Chat" onClick={()=>setScreen("app")}/>
        </div>
      )}

      {/* ── White logo area — Logo allein, klar abgesetzt ── */}
      <div style={{background:"#ffffff",padding:"40px 24px",textAlign:"center",borderBottom:"3px solid "+C.red}}>
        <img src={LOGO_URL} alt="PCN" onError={e=>e.target.style.display="none"} style={{width:280,maxWidth:"88%",objectFit:"contain"}}/>
      </div>

      {/* ── Titel + Subline — eigener Bereich auf dunklem Grund, klar getrennt vom Logo ── */}
      <div style={{background:C.black,padding:"22px 24px 20px",textAlign:"center"}}>
        <h1 style={{fontFamily:"'Inter',sans-serif",fontSize:22,fontWeight:900,color:C.white,letterSpacing:.4,lineHeight:1}}>
          DIGITALE <span style={{color:C.red}}>CLUBPLATTFORM</span>
        </h1>
        <p style={{fontSize:13,color:C.muted,marginTop:8}}>Fahrzeugakte · Events · QR-Code · Messenger</p>
      </div>

      {/* ── Login area ── */}
      <div style={{flex:1,display:"flex",flexDirection:"column",justifyContent:"center",padding:"28px 20px 44px",maxWidth:400,margin:"0 auto",width:"100%"}}>

        {/* Tab toggle */}
        <div style={{display:"flex",background:"#1a1a1a",borderRadius:12,padding:3,marginBottom:20}}>
          {[["login","Anmelden"],["register","Registrieren"]].map(([m,label])=>(
            <button key={m} onClick={()=>{setLoginForm(p=>({...p,mode:m}));setLoginPassword("");setShowPassword(false);}}
              style={{flex:1,padding:"11px",border:"none",borderRadius:10,cursor:"pointer",
                fontFamily:"'Inter',sans-serif",fontWeight:700,fontSize:14,transition:"all .15s",
                background:loginForm.mode===m?C.blue:"transparent",
                color:loginForm.mode===m?"#fff":C.muted}}>
              {label}
            </button>
          ))}
        </div>

        {showWorkshopSignup?(
            <div>
              <div style={{fontSize:19,fontWeight:800,color:C.white,marginBottom:4}}>🔧 Werkstatt-Konto erstellen</div>
              <div style={{fontSize:13,color:C.muted,marginBottom:16,lineHeight:1.6}}>
                Dein Konto ist sofort aktiv. Für jede einzelne Fahrzeugakte, in der du Service-Einträge erstellen möchtest, muss der jeweilige Eigentümer den Zugriff bestätigen.
              </div>
              <input className="inp" placeholder="Betriebsname *" style={{marginBottom:8}}
                value={workshopSignupForm.workshopName} onChange={e=>setWorkshopSignupForm(p=>({...p,workshopName:e.target.value}))}/>
              <input className="inp" placeholder="Handelsregisternummer *" style={{marginBottom:8}}
                value={workshopSignupForm.tradeRegisterNumber} onChange={e=>setWorkshopSignupForm(p=>({...p,tradeRegisterNumber:e.target.value}))}/>
              <input className="inp" placeholder="Anschrift *" style={{marginBottom:8}}
                value={workshopSignupForm.workshopAddress} onChange={e=>setWorkshopSignupForm(p=>({...p,workshopAddress:e.target.value}))}/>
              <input className="inp" placeholder="Ansprechpartner *" style={{marginBottom:8}}
                value={workshopSignupForm.contactName} onChange={e=>setWorkshopSignupForm(p=>({...p,contactName:e.target.value}))}/>
              <input className="inp" placeholder="Telefon *" style={{marginBottom:8}}
                value={workshopSignupForm.phone} onChange={e=>setWorkshopSignupForm(p=>({...p,phone:e.target.value}))}/>
              <input className="inp" type="email" placeholder="E-Mail *" style={{marginBottom:8}}
                value={workshopSignupForm.email} onChange={e=>setWorkshopSignupForm(p=>({...p,email:e.target.value}))}/>
              <input className="inp" type="password" placeholder="Passwort * (mind. 8 Zeichen)" style={{marginBottom:16}}
                value={workshopSignupForm.password} onChange={e=>setWorkshopSignupForm(p=>({...p,password:e.target.value}))}
                onKeyDown={e=>{if(e.key==="Enter")submitWorkshopSignup();}}/>
              <button className="btn" style={{width:"100%",marginBottom:10}} disabled={workshopSignupBusy} onClick={submitWorkshopSignup}>
                {workshopSignupBusy?"Wird erstellt…":"Konto erstellen"}
              </button>
              <button onClick={()=>setShowWorkshopSignup(false)}
                style={{width:"100%",background:"none",border:"none",color:C.muted,fontWeight:700,fontSize:14,cursor:"pointer",fontFamily:"'Inter',sans-serif"}}>
                Zurück
              </button>
            </div>
        ):(
        <>
        {/* Login — E-Mail + Passwort, sofort einloggen */}
        {loginForm.mode==="login"&&(
          <>
            <input className="inp" placeholder="E-Mail-Adresse" type="email"
              value={loginForm.email} onChange={e=>setLoginForm(p=>({...p,email:e.target.value}))}
              style={{marginBottom:10,fontSize:16}}/>
            <div style={{position:"relative",marginBottom:14}}>
              <input className="inp" placeholder="Passwort"
                type={showPassword?"text":"password"}
                value={loginPassword} onChange={e=>setLoginPassword(e.target.value)}
                style={{fontSize:16,paddingRight:44}}
                onKeyDown={async e=>{
                  if(e.key!=="Enter"||!loginForm.email||!loginPassword) return;
                  setAuthLoading(true);
                  const DB=window.PCN_DB;
                  const {data:u,error}=await DB.auth.loginWithPassword(loginForm.email,loginPassword);
                  setAuthLoading(false);
                  if(error){toast_(error,"err");return;}
                  await refreshAll(u); setScreen("app");
                  toast_("Willkommen zurück, "+u.name+"! 🏁");
                }}/>
              <button onClick={()=>setShowPassword(p=>!p)}
                style={{position:"absolute",right:12,top:"50%",transform:"translateY(-50%)",background:"none",border:"none",cursor:"pointer",fontSize:16,color:C.muted}}>
                {showPassword?"🙈":"👁"}
              </button>
            </div>
            <button className="btn" style={{width:"100%",padding:"14px",fontSize:15,
              opacity:loginForm.email&&loginPassword&&!authLoading?1:.5}}
              onClick={async()=>{
                if(!loginForm.email) return toast_("E-Mail eingeben","err");
                if(!loginPassword) return toast_("Passwort eingeben","err");
                if(authLoading) return;
                const DB=window.PCN_DB;
                if(!DB){ toast_("App nicht geladen — bitte Seite neu laden","err"); return; }
                setAuthLoading(true);
                setAuthStep("Anmelden…");
                const t1=setTimeout(()=>setAuthStep("Daten werden geladen…"),2000);
                try {
                  const {data:u,error}=await DB.auth.loginWithPassword(loginForm.email,loginPassword);
                  clearTimeout(t1);
                  setAuthLoading(false); setAuthStep("");
                  if(error){toast_(error,"err");return;}
                  track("member_login", {method:"password"});
                  await refreshAll(u); setScreen("app");
                  toast_("Willkommen zurück, "+u.name+"! 🏁");
                } catch(e) {
                  clearTimeout(t1);
                  setAuthLoading(false); setAuthStep("");
                  toast_("Fehler: "+e.message,"err");
                }
              }}>
              {authLoading?(authStep||"⏳ Anmelden…"):"Anmelden →"}
            </button>
            <div style={{textAlign:"center",marginTop:10,fontSize:13,color:C.muted}}>
              Passwort vergessen?{" "}
              <span style={{color:C.red,cursor:"pointer",fontWeight:700}}
                onClick={async()=>{
                  if(!loginForm.email){toast_("Bitte zuerst E-Mail eingeben","err");return;}
                  const DB=window.PCN_DB;
                  await DB.auth.resetPassword(loginForm.email);
                  toast_("Reset-Link gesendet — schau in dein Postfach ✉️");
                }}>
                Reset-Link senden
              </span>
            </div>
          </>
        )}

        {/* Register */}
        {loginForm.mode==="register"&&(
          <>
            {/* Hinweistext beim Wechsel zu Registrieren — erklaert sofort,
                bevor der Nutzer etwas eingibt, was hier verlangt wird. */}
            <div style={{background:`${C.gold}15`,border:`1px solid ${C.gold}44`,borderRadius:10,
              padding:"12px 14px",marginBottom:16,display:"flex",gap:10,alignItems:"flex-start"}}>
              <span style={{fontSize:18,flexShrink:0}}>🔑</span>
              <div style={{fontSize:13,color:C.white,lineHeight:1.5}}>
                Bitte gib zuerst deinen Club-Code ein. Du erhältst ihn von deinem Verein oder Ansprechpartner.
              </div>
            </div>
            {/* Single Club-Code field */}
            <div style={{marginBottom:16}}>
              <div style={{fontSize:13,color:C.muted,marginBottom:6,fontWeight:600}}>CLUB-CODE</div>
              <input className="inp" placeholder="PCN2026" value={loginForm.code}
                onChange={e=>setLoginForm(p=>({...p,code:e.target.value}))}
                style={{textTransform:"uppercase",letterSpacing:1.5,textAlign:"center",fontWeight:800,fontSize:20,
                  border:`2px solid ${loginForm.code.toUpperCase()===CLUB_CODE?C.green:loginForm.code.length>0?"#ef4444":C.border}`}}/>
              {loginForm.code.length>0&&loginForm.code.toUpperCase()!==CLUB_CODE&&(
                <div style={{fontSize:12,color:"#ef4444",marginTop:4,textAlign:"center"}}>Falscher Club-Code</div>
              )}
              {loginForm.code.toUpperCase()===CLUB_CODE&&(
                <div style={{fontSize:12,color:C.green,marginTop:4,textAlign:"center"}}>✓ Club-Code korrekt</div>
              )}
            </div>

            {loginForm.code.toUpperCase()===CLUB_CODE&&(
              <>
                <input className="inp" placeholder="Dein Name" style={{marginBottom:10}}
                  value={loginForm.name} onChange={e=>setLoginForm(p=>({...p,name:e.target.value}))}/>
                <input className="inp" placeholder="E-Mail" type="email" style={{marginBottom:10}}
                  value={loginForm.email} onChange={e=>setLoginForm(p=>({...p,email:e.target.value}))}/>
                <div style={{position:"relative",marginBottom:14}}>
                  <input className="inp" placeholder="Passwort wählen (mind. 6 Zeichen)"
                    type={showPassword?"text":"password"}
                    value={loginPassword} onChange={e=>setLoginPassword(e.target.value)}
                    style={{fontSize:16,paddingRight:44}}/>
                  <button onClick={()=>setShowPassword(p=>!p)}
                    style={{position:"absolute",right:12,top:"50%",transform:"translateY(-50%)",background:"none",border:"none",cursor:"pointer",fontSize:16,color:C.muted}}>
                    {showPassword?"🙈":"👁"}
                  </button>
                </div>

                {/* ── Einwilligung (DSGVO Art. 6 Abs. 1 lit. a) ── */}
                <div style={{background:C.card,border:`1px solid ${consent?C.green+"44":C.border}`,
                  borderRadius:10,padding:"13px",marginBottom:14,transition:"border-color .2s"}}>
                  <label style={{display:"flex",gap:10,alignItems:"flex-start",cursor:"pointer"}}>
                    <input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}
                      style={{width:18,height:18,marginTop:1,flexShrink:0,accentColor:C.red,cursor:"pointer"}}/>
                    <div style={{fontSize:14,color:"#bbb",lineHeight:1.6}}>
                      Ich stimme zu, dass der Porsche Club Nürburgring e.V. meine Daten
                      zur Vereinsverwaltung speichert und verarbeitet.
                      <div style={{fontSize:13,color:"#777",marginTop:6,lineHeight:1.6}}>
                        <strong style={{color:"#999"}}>Nichts ist automatisch öffentlich.</strong> Du entscheidest
                        pro Fahrzeug und pro Feld selbst, was beim QR-Scan sichtbar ist —
                        Kennzeichen, FIN und Kontaktdaten sind standardmäßig verborgen.
                      </div>
                      <button onClick={e=>{e.preventDefault();setShowPrivacyInfo(true);}}
                        style={{background:"none",border:"none",color:C.red,fontSize:13,fontWeight:700,
                          cursor:"pointer",padding:"6px 0 0",fontFamily:"'Inter',sans-serif",textDecoration:"underline"}}>
                        Was wird gespeichert? →
                      </button>
                    </div>
                  </label>
                </div>
              </>
            )}

            <button className="btn" style={{width:"100%",padding:"14px",fontSize:15,
              opacity:loginForm.code.toUpperCase()===CLUB_CODE&&loginForm.name&&loginForm.email&&loginPassword.length>=6&&consent&&!authLoading?1:.5}}
              onClick={async()=>{
                if(loginForm.code.toUpperCase()!==CLUB_CODE) return toast_("Club-Code ungültig","err");
                if(!loginForm.name.trim()) return toast_("Name eingeben","err");
                if(!loginForm.email.trim()) return toast_("E-Mail eingeben","err");
                if(loginPassword.length<6) return toast_("Passwort mind. 6 Zeichen","err");
                if(!consent) return toast_("Bitte der Datenverarbeitung zustimmen","err");
                if(authLoading) return;
                const DB=window.PCN_DB;
                if(!DB){ toast_("App nicht geladen — bitte Seite neu laden","err"); return; }
                setAuthLoading(true);
                setAuthStep("Konto wird erstellt…");
                const t1=setTimeout(()=>setAuthStep("Verbindung zur Datenbank…"),1500);
                const t2=setTimeout(()=>setAuthStep("Mitgliedsnummer wird vergeben…"),4000);
                const t3=setTimeout(()=>setAuthStep("Fast fertig…"),8000);
                try {
                  const {data:u,error}=await DB.auth.register(loginForm.name,loginForm.email,loginForm.code,loginPassword);
                  clearTimeout(t1); clearTimeout(t2); clearTimeout(t3);
                  setAuthLoading(false); setAuthStep("");
                  if(error){toast_(error,"err");return;}
                  // Einwilligung dokumentieren — ohne Nachweis ist sie rechtlich wertlos
                  if(u?.id){
                    const cfg=(window.PCN_CONFIG||{});
                    fetch(`${cfg.supabaseUrl}/rest/v1/users?id=eq.${u.id}`,{
                      method:"PATCH",
                      headers:{apikey:cfg.supabaseKey,Authorization:"Bearer "+cfg.supabaseKey,
                        "Content-Type":"application/json","Prefer":"return=minimal"},
                      body:JSON.stringify({
                        consent_at:new Date().toISOString(),
                        consent_version:"pilot-2026-07",
                      }),
                    }).catch(e=>console.warn("Einwilligung nicht protokolliert:",e));
                  }
                  const stored=JSON.parse(store.getItem("pcn_v1")||"{}");
                  if(!stored.events||Object.keys(stored.events).length===0){
                    stored.events={}; store.setItem("pcn_v1",JSON.stringify(stored));
                  }
                  track("member_register", {club_code:loginForm.code});
                  setMe(u); setAllUsers(p=>({...p,[u.id]:u}));
                  setJustRegistered(true);
                  setScreen("app");
                  setOnboardingIdx(0); setShowOnboarding(true);
                  toast_("Willkommen, "+u.name+"! 🏁");
                } catch(e) {
                  clearTimeout(t1); clearTimeout(t2); clearTimeout(t3);
                  setAuthLoading(false); setAuthStep("");
                  toast_("Fehler: "+e.message,"err");
                }
              }}>
              {authLoading ? (authStep||"⏳ Erstelle Konto…") : "Konto erstellen →"}
            </button>
            {authLoading&&(
              <div style={{marginTop:12,background:"rgba(255,255,255,.05)",borderRadius:10,padding:"12px 14px"}}>
                <div style={{display:"flex",alignItems:"center",gap:10}}>
                  <div style={{width:16,height:16,border:"2px solid #ffffff33",borderTop:`2px solid ${C.red}`,borderRadius:"50%",animation:"spin 1s linear infinite",flexShrink:0}}/>
                  <span style={{fontSize:15,color:"#aaa"}}>{authStep||"Verbindung wird hergestellt…"}</span>
                </div>
                <div style={{marginTop:8,fontSize:13,color:"#555"}}>Dies kann bei erster Registrierung bis zu 15 Sekunden dauern.</div>
              </div>
            )}
            {!authLoading&&loginPassword.length>0&&loginPassword.length<6&&(
              <div style={{fontSize:13,color:"#ef4444",textAlign:"center",marginTop:6}}>Passwort muss mind. 6 Zeichen haben</div>
            )}
          </>
        )}
        </>
        )}

        {!showWorkshopSignup&&(
          <button onClick={()=>setShowWorkshopSignup(true)}
            style={{width:"100%",background:"none",border:"none",color:C.muted,fontSize:13,cursor:"pointer",
              fontFamily:"'Inter',sans-serif",marginTop:14,textAlign:"center",textDecoration:"underline"}}>
            🔧 Werkstatt? Konto beantragen
          </button>
        )}

        <div style={{display:"flex",alignItems:"center",gap:10,margin:"18px 0"}}>
          <div style={{flex:1,height:1,background:C.border}}/>
          <span style={{fontSize:13,color:"#444"}}>oder</span>
          <div style={{flex:1,height:1,background:C.border}}/>
        </div>

        <button className="btn ghost" style={{width:"100%",padding:"13px",fontSize:14}} onClick={loadDemo}>
          Demo ansehen
        </button>

        {/* Back to chat — shown when guest navigates to splash from upgrade prompt */}
        {/* Zurück zum Chat: einheitlich oben links (siehe Kopfleiste) */}

        {/* ── Sponsor ── */}
        {SPONSOR&&(
          <div style={{marginTop:20}}>
            <div style={{fontSize:15,fontWeight:700,color:"#333",letterSpacing:.8,textAlign:"center",marginBottom:10}}>
              Offizieller Partner
            </div>
            <a href={SPONSOR.url} target="_blank" rel="noopener noreferrer"
              style={{display:"flex",alignItems:"center",gap:12,background:"#fff",
                borderRadius:12,padding:"12px 16px",textDecoration:"none",
                border:"1px solid #eee",boxShadow:"0 2px 8px rgba(0,0,0,.06)"}}>
              {SPONSOR.logo
                ?<img src={SPONSOR.logo} alt={SPONSOR.name} style={{height:36,objectFit:"contain",flexShrink:0}}/>
                :<div style={{width:36,height:36,background:C.red,borderRadius:8,display:"flex",alignItems:"center",justifyContent:"center",fontSize:18,flexShrink:0}}>🏎️</div>
              }
              <div style={{flex:1,minWidth:0}}>
                <div style={{fontSize:15,fontWeight:800,color:"#111",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{SPONSOR.name}</div>
                {SPONSOR.subtitle&&<div style={{fontSize:12,color:"#888",marginTop:1}}>{SPONSOR.subtitle}</div>}
                {SPONSOR.tagline&&<div style={{fontSize:9,color:C.red,fontWeight:700,marginTop:2,letterSpacing:.2}}>{SPONSOR.tagline}</div>}
              </div>
              <span style={{fontSize:16,color:"#ccc"}}>›</span>
            </a>
          </div>
        )}

        <p style={{textAlign:"center",fontSize:12,color:"#333",marginTop:16}}>
          Powered by <span style={{color:C.gold}}>QAR.Gallery</span>
        </p>
      </div>
    </div>
  );

  // ══════════════════════════════════════════════════════════════════════════════
  // PUBLIC VIEW
  // ══════════════════════════════════════════════════════════════════════════════
  if(screen==="public"&&publicV) {
    const v=publicV; const priv=v.privacy||DEF_PRIVACY;
    const vHist=eventHistory.filter(h=>h.vehicleId===v.id).sort((a,b)=>new Date(b.date)-new Date(a.date));
    const kz=fmtKz(v.kennzeichen,v.baujahr);
    const vParts=Object.values(participants).flat().filter(p=>p.vehicleId===v.id);
    const nextEvent=vParts.map(p=>({...p,ev:events[p.eventId]})).filter(p=>p.ev&&daysUntil(p.ev.date)>0).sort((a,b)=>daysUntil(a.ev.date)-daysUntil(b.ev.date))[0];
    return (
      <div className="vh-screen" style={{background:C.black,paddingBottom:40}}>
        <style>{CSS}</style>
        {bgTheme!=="none"&&BACKGROUND_THEMES[bgTheme]&&<div aria-hidden="true" style={{position:"fixed",inset:0,zIndex:-1,pointerEvents:"none",opacity:BACKGROUND_THEMES[bgTheme].opacity??.65,background:BACKGROUND_THEMES[bgTheme].css,backgroundSize:"cover",backgroundPosition:"center",backgroundRepeat:"no-repeat"}}/>}
        {toast&&<div className={`toast ${toast.type}`}>{toast.msg}</div>}
        {isOffline&&<div style={{position:"fixed",top:0,left:0,right:0,zIndex:999,background:C.red,color:"#fff",textAlign:"center",padding:"6px 12px",fontSize:14,fontWeight:700,fontFamily:"'Inter',sans-serif"}}>📡 Keine Verbindung — Änderungen werden gespeichert, sobald du wieder online bist</div>}

        {/* ── Header — white, like app header ── */}
        <div style={{background:"#ffffff",borderBottom:`3px solid ${C.red}`,padding:"10px 16px",
          display:"flex",alignItems:"center",justifyContent:"space-between",
          position:"sticky",top:0,zIndex:50}}>
          <div style={{display:"flex",alignItems:"center",gap:10}}>
            {me&&<BackButton tone="light" compact label={publicReturn==="vehicle"&&viewV?"Akte":(({dashboard:"Start",events:"Events",community:"Community",messages:"Chats",profile:"Profil"})[tab]||"Zurück")}
              onClick={()=>setScreen(publicReturn==="vehicle"&&viewV?"vehicle":"app")}/>}
            <img src={LOGO_SMALL} alt="PCN" onError={e=>e.target.style.display="none"} style={{height:34,objectFit:"contain",background:"transparent"}}/>
            <span style={{fontSize:13,color:"#888",fontWeight:600}}>Digitale Fahrzeugakte</span>
          </div>
            {/* ── Notfall-Zugang (ICE) — roter Button mit ICE-Schriftzug, Erklaertext und weissem Kreuz-Symbol.
                 Nur sichtbar, wenn der Eigentuemer das in den Privatsphaere-Einstellungen bewusst freigegeben hat. ── */}
            {priv.pub_ice&&(
            <button onClick={()=>{setShowEmergencyAccess(v.id);setEmergencyRoleConfirmed(false);}}
              aria-label="Notfall-Zugang (In Case of Emergency)"
              style={{background:"#ef4444",border:"none",borderRadius:8,padding:"6px 10px",cursor:"pointer",
                display:"flex",alignItems:"center",gap:8,flexShrink:0,
                boxShadow:"0 1px 4px rgba(239,68,68,.4)"}}>
              <span style={{fontSize:22,fontWeight:900,color:"#fff",lineHeight:1}}>ICE</span>
              <span style={{fontSize:9,fontWeight:800,color:"#fff",lineHeight:1,textAlign:"left"}}>IN CASE OF<br/>EMERGENCY</span>
              <span style={{width:28,height:28,borderRadius:"50%",background:"#fff",flexShrink:0,
                display:"flex",alignItems:"center",justifyContent:"center"}}>
                <span style={{fontSize:24,fontWeight:900,color:"#ef4444",lineHeight:1}}>✚</span>
              </span>
            </button>
            )}
        </div>

        {/* ── Hero image — taller, with gallery fallback ── */}
        <div style={{height:260,position:"relative",overflow:"hidden",background:"#111"}}>
          {(()=>{
            // Try all image sources in priority order
            // Show gallery unless explicitly disabled (undefined = show by default)
            const galleryEnabled = priv.pub_gallery !== false;
            const img = galleryEnabled && (
              getCoverImage(v) ||
              getCoverImage(DEMO_VEHICLES[v.id])
            );
            if(img) return (
              <img src={img} alt="" style={{width:"100%",height:"100%",objectFit:"cover"}}
                onError={e=>{e.target.style.display="none";}}/>
            );
            if(priv.pub_gallery===false) return (
              <div style={{display:"flex",alignItems:"center",justifyContent:"center",
                height:"100%",color:C.muted,flexDirection:"column",gap:8}}>
                <span style={{fontSize:32}}>🔒</span>
                <span style={{fontSize:14}}>Galerie nicht öffentlich</span>
              </div>
            );
            return <div style={{height:"100%",background:"linear-gradient(135deg,#1a1a1a,#111)"}}/>;
          })()}
          <div style={{position:"absolute",inset:0,background:"linear-gradient(to bottom,rgba(0,0,0,.2) 0%,transparent 40%,rgba(0,0,0,.85) 100%)"}}/>
          <div style={{position:"absolute",bottom:16,left:16,right:16}}>
            <h1 style={{fontFamily:"'Inter',sans-serif",fontSize:30,fontWeight:900,
              color:"#fff",lineHeight:1,marginBottom:10,textShadow:"0 2px 8px rgba(0,0,0,.5)",
              display:"flex",alignItems:"center",gap:10}}>
              {v.hersteller} {v.modell}
              {getVehicleSealStatus(v).earned&&<SealBadge size="lg"/>}
            </h1>
            {priv.kennzeichen!==false&&kz&&(
            <div style={{display:"inline-flex",alignItems:"center",background:"#fff",
              border:"2px solid #222",borderRadius:5,padding:"3px 12px"}}>
              <span style={{fontSize:14,fontWeight:800,color:"#111",letterSpacing:.8,fontFamily:"Arial,sans-serif"}}>{kz}</span>
            </div>
            )}
          </div>
        </div>

        {/* ── Sponsor banner — jetzt unter dem Bild, nicht mehr neben dem Notfall-Button ── */}
        {SPONSOR&&(
          <a href={SPONSOR.url||"#"} target="_blank" rel="noopener noreferrer"
            style={{display:"flex",alignItems:"center",gap:10,background:"#fff",
              padding:"8px 16px",textDecoration:"none",borderBottom:"1px solid #eee"}}>
            {SPONSOR.logo&&<img src={SPONSOR.logo} alt={SPONSOR.name} style={{height:28,objectFit:"contain"}}/>}
            <span style={{fontSize:13,color:"#888",fontWeight:600}}>Powered by</span>
            <span style={{fontSize:14,fontWeight:800,color:"#111"}}>{SPONSOR.name}</span>
          </a>
        )}

          {/* ── Thumbnail strip — direkt unter Hero, Teil des Bild-Blocks ── */}
          {priv.pub_gallery!==false&&(()=>{
            const allImgs = v.images||(DEMO_VEHICLES[v.id]?.images)||[];
            if(allImgs.length<=1) return null;
            return (
              <div style={{display:"flex",gap:6,overflowX:"auto",padding:"8px 10px",background:"#0a0a0a",scrollbarWidth:"none",WebkitOverflowScrolling:"touch",
                maskImage:allImgs.length>3?"linear-gradient(90deg,#000 88%,transparent)":"none",
                WebkitMaskImage:allImgs.length>3?"linear-gradient(90deg,#000 88%,transparent)":"none"}}>
                {allImgs.map((img,i)=>(
                  <img key={i} src={img} alt=""
                    onClick={()=>setLightbox({images:allImgs,index:i})}
                    style={{width:90,height:64,objectFit:"cover",borderRadius:8,
                      flexShrink:0,cursor:"pointer",
                      border:i===0?"2px solid #D5001C":"1px solid #333"}}
                    onError={e=>e.target.style.display="none"}/>
                ))}
              </div>
            );
          })()}

        {/* ── Action Buttons ── */}
        <div style={{padding:"12px 14px",background:C.dark,borderBottom:`1px solid ${C.border}`}}>
          <div style={{display:"flex",flexDirection:"column",gap:8,maxWidth:520,margin:"0 auto"}}>

          {/* ── Status Banner — shows all active slots, respecting the
               pub_status privacy toggle (defaults to visible for existing
               users who haven't changed their settings) ── */}
            {priv.pub_status!==false&&(()=>{
              const rawSlots = vehicleStatus[v.id];
              // Normalize to array
              const allSlots = !rawSlots ? [] : Array.isArray(rawSlots) ? rawSlots : [rawSlots];
              const active = allSlots.filter(s=>!s.expiresAt||Date.now()<s.expiresAt);

              if(!active.length) return (
                <button onClick={async()=>{
                    const DB=window.PCN_DB; if(!DB) return;
                    let vid = v.id;
                    if(v.qarId && (!vid || vid.startsWith("tmp-"))) {
                      const {data:rv} = await DB.vehicles.getPublic(v.qarId);
                      if(rv?.id) vid = rv.id;
                    }
                    const {data} = await DB.vehicles.getStatus(vid);
                    if(data) {
                      setVehicleStatus(prev=>({...prev,[v.id]:Array.isArray(data)?data:[data]}));
                      toast_("Status geladen ✓");
                    } else if(isDemo) {
                      toast_("Im Demo-Modus wird nichts in der Datenbank gespeichert — Status bleibt nur lokal sichtbar");
                    } else {
                      toast_("Kein aktiver Status");
                    }
                  }}
                  style={{width:"100%",background:"rgba(255,255,255,.05)",
                    border:`1px solid ${C.border}`,borderRadius:10,padding:"10px 14px",
                    cursor:"pointer",display:"flex",alignItems:"center",
                    justifyContent:"center",gap:8,fontFamily:"'Inter',sans-serif",
                    color:C.muted,fontSize:15,fontWeight:600}}>
                  <span style={{fontSize:16}}>🔄</span> Live-Status abrufen
                </button>
              );

              return active.map(s=>{
                const now = Date.now();
                const minsLeft = s.expiresAt ? Math.ceil((s.expiresAt - now) / 60000) : null;
                const setAt = s.setAt ? new Date(s.setAt) : null;
                const isToday = setAt && setAt.toDateString()===new Date().toDateString();
                const timeStamp = setAt
                  ? (isToday
                    ? "Heute " + setAt.toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit"}) + " Uhr"
                    : setAt.toLocaleDateString("de-DE",{day:"2-digit",month:"short"}) + " · " + setAt.toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit"}) + " Uhr")
                  : null;
                const urgent = minsLeft && minsLeft <= 5;
                const color = urgent ? "#ef4444" : C.amber;
                return (
                  <div key={s.id||s.text} style={{background:urgent?"#ef444418":`${C.amber}18`,
                    border:`2px solid ${urgent?"#ef444466":C.amber+"66"}`,
                    borderRadius:14,padding:"14px 16px",marginBottom:8,animation:"fadeIn .3s ease"}}>
                    <div style={{display:"flex",gap:10,alignItems:"flex-start"}}>
                      <span style={{fontSize:28,flexShrink:0,marginTop:2}}>{s.icon||"💬"}</span>
                      <div style={{flex:1}}>
                        <div style={{fontWeight:800,fontSize:16,color,lineHeight:1.2,marginBottom:5}}>{s.text}</div>
                        <div style={{display:"flex",gap:6,flexWrap:"wrap",alignItems:"center"}}>
                          {timeStamp&&(
                            <span style={{fontSize:12,color:C.muted,display:"flex",alignItems:"center",gap:3}}>
                              🕐 {timeStamp}
                            </span>
                          )}
                          {minsLeft&&minsLeft>0&&(
                            <span style={{fontSize:13,fontWeight:700,color,
                              background:urgent?"#ef444422":`${C.amber}22`,
                              border:`1px solid ${urgent?"#ef444444":C.amber+"44"}`,
                              borderRadius:6,padding:"2px 8px"}}>
                              {minsLeft<=1?"< 1 Min":minsLeft<60?`noch ${minsLeft} Min`:minsLeft<1440?`noch ca. ${Math.round(minsLeft/60)} Std`:(()=>{
                                const days = Math.round(minsLeft/1440);
                                const endDate = s.expiresAt ? new Date(s.expiresAt).toLocaleDateString("de-DE",{day:"2-digit",month:"2-digit"}) : null;
                                return endDate ? `Endet am ${endDate} (in ${days} Tag${days!==1?"en":""})` : `noch ca. ${days} Tag${days!==1?"e":""}`;
                              })()}
                            </span>
                          )}
                          {!minsLeft&&s.expiresAt&&new Date(s.expiresAt).toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit"})&&(
                            <span style={{fontSize:12,color:C.muted}}>
                              bis {new Date(s.expiresAt).toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit"})} Uhr
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              });
            })()}

            {/* PHONE — below status, above message */}
            {(priv.pub_phone===true)&&v.phone&&v.phone.trim()&&(
              <a href={`tel:${(v.phone||"").replace(/[^+\d]/g,"")}`}
                style={{display:"flex",alignItems:"center",gap:12,background:"#16a34a",border:"none",
                  borderRadius:12,padding:"14px 16px",textDecoration:"none",color:"#fff",cursor:"pointer"}}>
                <div style={{width:40,height:40,borderRadius:"50%",background:"rgba(255,255,255,.2)",display:"flex",alignItems:"center",justifyContent:"center",fontSize:18,flexShrink:0}}>📞</div>
                <div style={{flex:1}}>
                  <div style={{fontWeight:800,fontSize:15,color:"#fff"}}>Direkt anrufen</div>
                  <div style={{fontSize:14,color:"rgba(255,255,255,.7)",marginTop:1}}>{v.phone}</div>
                </div>
                <span style={{fontSize:20,color:"rgba(255,255,255,.7)"}}>›</span>
              </a>
            )}

            {/* ── Werkstatt-Zugang beantragen — nur fuer B2B-Werkstattkonten ── */}
            {me?.role==="workshop"&&(
              <button onClick={()=>requestWorkshopAccessForVehicle(v.id)} disabled={workshopRequestBusy}
                style={{display:"flex",alignItems:"center",gap:12,background:C.gold,border:"none",
                  borderRadius:12,padding:"14px 16px",cursor:"pointer",fontFamily:"'Inter',sans-serif",color:"#000",width:"100%",marginBottom:10}}>
                <div style={{width:40,height:40,borderRadius:"50%",background:"rgba(0,0,0,.15)",display:"flex",alignItems:"center",justifyContent:"center",fontSize:18,flexShrink:0}}>🔧</div>
                <div style={{flex:1,textAlign:"left"}}>
                  <div style={{fontWeight:800,fontSize:15}}>{workshopRequestBusy?"Wird gesendet…":"Service-Eintrag beantragen"}</div>
                  <div style={{fontSize:14,color:"rgba(0,0,0,.65)",marginTop:1}}>Eigentümer muss zustimmen, bevor du einen Eintrag erstellen kannst</div>
                </div>
              </button>
            )}

            {/* CHAT — always visible for visitors (non-owners), opens anonymous chat */}
            {(!me||(v.owner!==me.email&&v.userId!==me.id))&&(
              <button
                onClick={()=>{ if(me){ startContact(v.id); } else { setContactAuthMode("guest"); setShowContactAuth(v.id); }}}
                style={{display:"flex",alignItems:"center",gap:12,background:C.red,border:"none",
                  borderRadius:12,padding:"14px 16px",cursor:"pointer",fontFamily:"'Inter',sans-serif",color:"#fff",width:"100%",marginBottom:10}}>
                <div style={{width:40,height:40,borderRadius:"50%",background:"rgba(255,255,255,.2)",display:"flex",alignItems:"center",justifyContent:"center",fontSize:18,flexShrink:0}}>💬</div>
                <div style={{flex:1,textAlign:"left"}}>
                  <div style={{fontWeight:800,fontSize:15}}>Nachricht an Fahrer(in) senden</div>
                  <div style={{fontSize:14,color:"rgba(255,255,255,.7)",marginTop:1}}>Vertraulich · Besitzer antwortet per App</div>
                </div>
                <div style={{display:"flex",flexDirection:"column",alignItems:"flex-end",gap:2,flexShrink:0}}>
                  <span style={{fontSize:18,color:"rgba(255,255,255,.7)"}}>›</span>
                  {me&&<span style={{fontSize:9,color:"rgba(255,255,255,.5)",fontWeight:600}}>+{POINTS.message} Pkt</span>}
                </div>
              </button>
            )}

            {/* INFO BOX — explains the anonymous messaging system */}
            {(!me||(v.owner!==me.email&&v.userId!==me.id))&&(
              <div style={{background:"rgba(255,255,255,.05)",border:"1px solid rgba(255,255,255,.1)",borderRadius:10,padding:"11px 13px",display:"flex",gap:10,alignItems:"flex-start"}}>
                <span style={{fontSize:16,flexShrink:0,marginTop:1}}>🔒</span>
                <div style={{fontSize:14,color:"#888",lineHeight:1.6}}>
                  <strong style={{color:"#aaa"}}>Vertraulicher Kontakt:</strong> Der Fahrzeughalter sieht nur deine Nachricht — nicht deinen Namen oder deine E-Mail-Adresse. Er antwortet direkt über die QAR-App.
                </div>
              </div>
            )}


          </div>
        </div>

        <div style={{padding:"14px 16px",maxWidth:520,margin:"0 auto"}}>

        {nextEvent&&priv.pub_events&&(
            <div style={{background:`${C.red}11`,border:`1px solid ${C.red}33`,borderRadius:12,padding:"12px 14px",marginBottom:14}}>
              <div style={{fontSize:15,color:C.red,fontWeight:800,letterSpacing:.4,marginBottom:3}}>🏁 Nächste Veranstaltung — in {daysUntil(nextEvent.ev.date)} Tagen</div>
              <div style={{fontWeight:700,fontSize:14,color:C.white}}>{nextEvent.ev.name}</div>
              <div style={{fontSize:13,color:C.muted,marginTop:2}}>Startnr. <span style={{color:C.gold,fontWeight:700}}>#{nextEvent.startNr}</span> · {nextEvent.class}</div>
            </div>
          )}
          <div className="card" style={{padding:16,marginBottom:14}}>
            <div style={{fontSize:18,fontWeight:800,color:C.white,letterSpacing:.2,paddingBottom:8,borderBottom:`1px solid ${C.gold}66`,marginBottom:16,lineHeight:1.3,display:"block"}}>Fahrzeugdaten</div>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
              {[["Baujahr","baujahr"],["Kraftstoff","kraftstoff"],["Getriebe","getriebe"],["Farbe","farbe"],["Kilometerstand","kilometerstand"],["TÜV","tuev_faelligkeit"],["Marktwert","marktwert"],["FIN","fin"]].filter(([,k])=>priv[k]!==false&&v[k]).map(([label,key])=>(
                <div key={key}>
                  <div style={{fontSize:9,color:C.muted,letterSpacing:.2}}>{label}</div>
                  <div style={{fontSize:15,fontWeight:600,color:"#eee",marginTop:2}}>
                    {key==="kilometerstand"?parseInt(v[key]).toLocaleString("de-DE")+" km":
                     key==="marktwert"?"€ "+parseInt(v[key]).toLocaleString("de-DE"):
                     v[key]}
                  </div>
                </div>
              ))}
            </div>
            {v.besonderheiten&&priv.besonderheiten!==false&&<div style={{marginTop:12,paddingTop:10,borderTop:`1px solid ${C.border}`,fontSize:14,color:C.muted,lineHeight:1.6}}>ℹ️ {v.besonderheiten}</div>}
          </div>
          {priv.pub_events&&vHist.length>0&&(
            <div className="card" style={{padding:16,marginBottom:14}}>
              <div style={{fontSize:18,fontWeight:800,color:C.white,letterSpacing:.2,paddingBottom:8,borderBottom:`1px solid ${C.gold}66`,marginBottom:16,lineHeight:1.3,display:"block"}}>Veranstaltungshistorie</div>
              {vHist.map(h=>(
                <div key={h.id} style={{display:"flex",gap:10,alignItems:"center",padding:"8px 0",borderBottom:`1px solid ${C.border}`}}>
                  <div style={{background:`${C.red}22`,border:`1px solid ${C.red}44`,borderRadius:6,padding:"2px 8px",fontWeight:800,fontSize:14,color:C.red,flexShrink:0}}>#{h.startNr}</div>
                  <div style={{flex:1,minWidth:0}}>
                    <div style={{fontSize:14,fontWeight:600,color:C.white,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{h.eventName}</div>
                    <div style={{fontSize:12,color:C.muted}}>{fmtDate(h.date)} · {h.class}</div>
                    {h.note&&<div style={{fontSize:12,color:C.gold}}>{h.note}</div>}
                  </div>
                  <span style={{fontSize:12,fontWeight:700,color:h.result==="Teilnahme"?C.muted:C.gold,flexShrink:0}}>{h.result}</span>
                </div>
              ))}
            </div>
          )}

          {/* SHARE — ganz unten */}
          <div style={{borderTop:`1px solid ${C.border}`,paddingTop:14,marginTop:4}}>
            <div style={{fontSize:15,color:C.muted,fontWeight:700,letterSpacing:.4,marginBottom:8}}>
              Fahrzeugakte teilen
            </div>
            <div style={{display:"flex",gap:8,marginBottom:16}}>
              {(()=>{
                const shareUrl = "https://qar.gallery/pcn/?v="+v.qarId;
                const shareTitle = v.hersteller+" "+v.modell+" — Digitale Fahrzeugakte";
                return (<>
                  <button
                    onClick={async()=>{
                      if(navigator.share){ try{ await navigator.share({title:shareTitle,url:shareUrl}); return; }catch(e){} }
                      try{ await navigator.clipboard.writeText(shareUrl); toast_("Link kopiert ✓"); }catch(e){ toast_(shareUrl); }
                    }}
                    style={{flex:2,background:C.red,border:"none",borderRadius:9,padding:"11px",
                      display:"flex",alignItems:"center",justifyContent:"center",gap:6,
                      color:"#fff",fontSize:15,fontWeight:700,cursor:"pointer",fontFamily:"'Inter',sans-serif"}}>
                    <span style={{fontSize:16}}>↑</span> Teilen
                  </button>
                  <button
                    onClick={async()=>{
                      try{ await navigator.clipboard.writeText(shareUrl); toast_("Link kopiert ✓"); }catch(e){ toast_(shareUrl); }
                    }}
                    style={{flex:1,background:C.card,border:`1px solid ${C.border}`,borderRadius:9,padding:"11px",
                      display:"flex",alignItems:"center",justifyContent:"center",gap:6,
                      color:C.muted,fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:"'Inter',sans-serif"}}>
                    <span style={{fontSize:16}}>🔗</span> Link
                  </button>
                </>);
              })()}
            </div>
          </div>

          <div style={{textAlign:"center",padding:"12px 0",borderTop:`1px solid ${C.border}`}}>
            <div style={{fontSize:9,color:"#333",letterSpacing:.8,marginBottom:4}}>VERIFIZIERT DURCH QAR.GALLERY</div>
            <div style={{fontFamily:"monospace",fontSize:13,color:"#444"}}>{v.qarId}</div>
          </div>
          {/* Zurück: einheitlich oben links in der Kopfleiste */}
        </div>

        {/* ── CONTACT AUTH SHEET — Login/Register/Guest before sending message ── */}
        {showContactAuth&&(
          <div className="overlay" style={{zIndex:550}} onClick={e=>{if(e.target===e.currentTarget){setShowContactAuth(null);setContactAuthForm({name:"",email:"",code:"",password:""});}}}>
            <div className="sheet">
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:4}}>
                <div style={{fontFamily:"'Inter',sans-serif",fontSize:22,fontWeight:800,color:C.white}}>💬 Nachricht senden</div>
                <button onClick={()=>{setShowContactAuth(null);setContactAuthForm({name:"",email:"",code:"",password:""});}}
                  style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1,flexShrink:0}}>✕</button>
              </div>
              <div style={{fontSize:13,color:C.muted,marginBottom:18}}>Um eine Nachricht zu senden, identifiziere dich kurz</div>

              <div style={{display:"flex",background:"#111",borderRadius:10,padding:3,marginBottom:16}}>
                {[["guest","Als Gast"],["login","Anmelden"],["register","Registrieren"]].map(([m,label])=>(
                  <button key={m} onClick={()=>setContactAuthMode(m)}
                    style={{flex:1,padding:"9px 4px",border:"none",borderRadius:8,cursor:"pointer",fontFamily:"'Inter',sans-serif",fontWeight:700,fontSize:14,
                      background:contactAuthMode===m?C.blue:"transparent",color:contactAuthMode===m?"#fff":C.muted,transition:"all .15s"}}>
                    {label}
                  </button>
                ))}
              </div>

              {contactAuthMode==="guest"&&(
                <div style={{background:"#141414",border:`1px solid ${C.border}`,borderRadius:12,padding:"14px",marginBottom:16}}>
                  <div style={{display:"flex",gap:8,alignItems:"flex-start",marginBottom:10}}>
                    <span style={{fontSize:18,flexShrink:0}}>⚠️</span>
                    <div style={{fontSize:15,color:C.white,fontWeight:800,lineHeight:1.5}}>
                      Kein Account nötig — nur Name und E-Mail für die Zustellung deiner Nachricht.
                    </div>
                  </div>
                  <div style={{fontSize:17,fontWeight:800,color:C.gold,letterSpacing:.4,marginBottom:8}}>Als PCN-Mitglied bekommst du zusätzlich</div>
                  {[
                    ["🚗","Eigene digitale Fahrzeugakte"],
                    ["📱","QR-Code fürs eigene Auto"],
                    ["🏁","Direkte Anmeldung zu Club-Events"],
                  ].map(([icon,text])=>(
                    <div key={text} style={{display:"flex",gap:8,alignItems:"center",fontSize:14,color:C.white,marginBottom:5}}>
                      <span style={{fontSize:15,flexShrink:0}}>{icon}</span>
                      <span>{text}</span>
                    </div>
                  ))}
                  <button onClick={()=>setContactAuthMode("register")}
                    style={{background:"none",border:"none",color:C.red,fontWeight:700,fontSize:14,cursor:"pointer",padding:0,marginTop:8,fontFamily:"'Inter',sans-serif"}}>
                    Stattdessen Mitglied werden →
                  </button>
                </div>
              )}

              {contactAuthMode==="register"&&(
                <input className="inp" placeholder="Dein Name" style={{marginBottom:8}}
                  value={contactAuthForm.name} onChange={e=>setContactAuthForm(p=>({...p,name:e.target.value}))}/>
              )}

              {contactAuthMode==="register"&&(
                <input className="inp" placeholder="Club-Code" style={{marginBottom:8,letterSpacing:.8,textAlign:"center",fontWeight:700}}
                  value={contactAuthForm.code} onChange={e=>setContactAuthForm(p=>({...p,code:e.target.value}))}/>
              )}

              {contactAuthMode==="register"&&(
                <button onClick={()=>{setShowContactAuth(null);setShowWorkshopSignup(true);}}
                  style={{width:"100%",background:"none",border:`1px dashed ${C.border}`,borderRadius:10,
                    padding:"10px",marginBottom:16,cursor:"pointer",fontFamily:"'Inter',sans-serif",
                    color:C.muted,fontSize:13,textAlign:"center"}}>
                  🔧 Werkstatt statt Club-Mitglied? Konto beantragen →
                </button>
              )}

              <input className="inp" placeholder="E-Mail" type="email" style={{marginBottom:contactAuthMode==="login"?10:16}}
                value={contactAuthForm.email} onChange={e=>setContactAuthForm(p=>({...p,email:e.target.value}))}
                onKeyDown={e=>{if(e.key==="Enter"&&contactAuthMode!=="login")handleContactAuth();}}/>

              {contactAuthMode==="login"&&(
                <input className="inp" type="password" placeholder="Passwort" style={{marginBottom:16}}
                  value={contactAuthForm.password} onChange={e=>setContactAuthForm(p=>({...p,password:e.target.value}))}
                  onKeyDown={e=>{if(e.key==="Enter")handleContactAuth();}}/>
              )}

              {contactAuthMode==="guest"&&(
                <div style={{marginBottom:16}}>
                  <label style={{display:"flex",gap:9,alignItems:"flex-start",cursor:"pointer",marginBottom:10}}>
                    <input type="checkbox" checked={contactAgbAccepted}
                      onChange={e=>setContactAgbAccepted(e.target.checked)}
                      style={{marginTop:2,flexShrink:0,width:16,height:16}}/>
                    <span style={{fontSize:13,color:C.muted,lineHeight:1.5}}>
                      Nachricht an den Halter nur mit Angabe einer E-Mail-Adresse möglich. *
                      <button onClick={e=>{e.preventDefault();e.stopPropagation();setShowContactPrivacyInfo(true);}}
                        style={{background:"none",border:"none",color:C.red,fontSize:13,fontWeight:700,
                          cursor:"pointer",padding:"3px 0 0",display:"block",fontFamily:"'Inter',sans-serif",
                          textDecoration:"underline"}}>
                        Was wird gespeichert? →
                      </button>
                    </span>
                  </label>
                  <label style={{display:"flex",gap:9,alignItems:"flex-start",cursor:"pointer"}}>
                    <input type="checkbox" checked={contactMarketingOptIn}
                      onChange={e=>setContactMarketingOptIn(e.target.checked)}
                      style={{marginTop:2,flexShrink:0,width:16,height:16}}/>
                    <span style={{fontSize:13,color:C.muted,lineHeight:1.5}}>
                      Ich möchte gelegentlich Neuigkeiten und Angebote von QAR.Gallery per E-Mail erhalten. Beide Haken sind Voraussetzung, um eine Nachricht senden zu können. *
                    </span>
                  </label>
                </div>
              )}

              <button className="btn"
                disabled={contactAuthMode==="guest"&&(!contactAgbAccepted||!contactMarketingOptIn)}
                style={{width:"100%",opacity:(contactAuthMode==="guest"&&(!contactAgbAccepted||!contactMarketingOptIn))?.5:1}}
                onClick={handleContactAuth}>
                {contactAuthMode==="guest"?"Weiter zur Nachricht →":contactAuthMode==="login"?"Anmelden →":"Konto erstellen →"}
              </button>
            </div>
          </div>
        )}
      {showContactPrivacyInfo&&(
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.88)",zIndex:900,
          display:"flex",alignItems:"center",justifyContent:"center",padding:"20px"}}
          onClick={()=>setShowContactPrivacyInfo(false)}>
          <div onClick={e=>e.stopPropagation()}
            style={{background:C.dark,border:`1px solid ${C.border}`,borderRadius:16,
              padding:"24px 20px",maxWidth:420,width:"100%",maxHeight:"85vh",overflowY:"auto"}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start"}}>
              <div style={{fontFamily:"'Inter',sans-serif",fontSize:24,fontWeight:900,
                color:C.white,marginBottom:6}}>🔒 Deine Nachricht</div>
              <button onClick={()=>setShowContactPrivacyInfo(false)}
                style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1}}>✕</button>
            </div>
            <div style={{fontSize:14,color:C.muted,marginBottom:18,lineHeight:1.6}}>
              Kurz und ohne Juristendeutsch — du wirst hier kein Mitglied, du schickst nur eine Nachricht.
            </div>

            {[
              {t:"Was gespeichert wird",
               b:"Dein Name, deine E-Mail-Adresse und der Text deiner Nachricht. Es wird KEIN Fahrzeug für dich angelegt — das gehört ja bereits der Person, die du kontaktierst."},
              {t:"Wer es sehen kann",
               b:"Der Fahrzeughalter sieht ausschließlich deine Nachricht — nicht deinen Namen und nicht deine E-Mail-Adresse. Er antwortet direkt über die App."},
              {t:"Warum wir trotzdem Name und E-Mail brauchen",
               b:"Damit die Nachricht überhaupt zugestellt und beantwortet werden kann, und damit wir bei Missbrauch nachvollziehen können, wer sie geschickt hat."},
              {t:"Newsletter/Marketing",
               b:"Um eine Nachricht senden zu können, ist neben der Zustimmung zur Kontaktaufnahme auch die Einwilligung zu gelegentlichen Neuigkeiten per E-Mail erforderlich — beide Haken müssen gesetzt sein."},
              {t:"Wo die Daten liegen",
               b:"Auf Servern in Frankfurt am Main (Supabase, EU). Keine Übermittlung in Drittländer."},
              {t:"Löschung",
               b:"Du kannst jederzeit per E-Mail an den Vorstand die Löschung deiner Kontaktdaten verlangen."},
            ].map(({t,b})=>(
              <div key={t} style={{marginBottom:14,paddingBottom:14,borderBottom:`1px solid ${C.border}`}}>
                <div style={{fontSize:15,fontWeight:700,color:C.white,marginBottom:4}}>{t}</div>
                <div style={{fontSize:14,color:"#999",lineHeight:1.65}}>{b}</div>
              </div>
            ))}

            <div style={{background:`${C.gold}0d`,border:`1px solid ${C.gold}33`,borderRadius:9,
              padding:"11px 13px",marginBottom:16}}>
              <div style={{fontSize:13,color:"#aaa",lineHeight:1.65}}>
                <strong style={{color:C.gold}}>Hinweis:</strong> Ausführliche AGB folgen in Kürze an dieser Stelle.
                Bis dahin gilt diese Kurzerklärung als verbindliche Information zur Datenverarbeitung.
              </div>
            </div>

            <button className="btn" style={{width:"100%",padding:"13px"}}
              onClick={()=>setShowContactPrivacyInfo(false)}>Verstanden</button>
          </div>
        </div>
      )}

      
      {lightbox&&(
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.97)",zIndex:950,display:"flex",flexDirection:"column"}}
          onClick={()=>setLightbox(null)}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"16px 20px",flexShrink:0}} onClick={e=>e.stopPropagation()}>
            <div style={{fontSize:15,color:"rgba(255,255,255,.6)"}}>{lightbox.index+1} / {lightbox.images.length}</div>
            <button onClick={()=>setLightbox(null)} style={{background:"rgba(255,255,255,.1)",border:"none",color:"#fff",fontSize:20,width:40,height:40,borderRadius:"50%",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center"}}>✕</button>
          </div>
          <div style={{flex:1,display:"flex",alignItems:"center",justifyContent:"center",padding:"0 16px",position:"relative"}} onClick={e=>e.stopPropagation()}>
            <img src={lightbox.images[lightbox.index]} alt="" style={{maxWidth:"100%",maxHeight:"100%",objectFit:"contain",borderRadius:8}}/>
            {lightbox.images.length>1&&<>
              <button onClick={()=>setLightbox(p=>({...p,index:Math.max(0,p.index-1)}))}
                style={{position:"absolute",left:8,background:"rgba(255,255,255,.15)",border:"none",color:"#fff",fontSize:28,width:44,height:44,borderRadius:"50%",cursor:"pointer",display:lightbox.index===0?"none":"flex",alignItems:"center",justifyContent:"center"}}>‹</button>
              <button onClick={()=>setLightbox(p=>({...p,index:Math.min(p.images.length-1,p.index+1)}))}
                style={{position:"absolute",right:8,background:"rgba(255,255,255,.15)",border:"none",color:"#fff",fontSize:28,width:44,height:44,borderRadius:"50%",cursor:"pointer",display:lightbox.index===lightbox.images.length-1?"none":"flex",alignItems:"center",justifyContent:"center"}}>›</button>
            </>}
          </div>
          {lightbox.images.length>1&&(
            <div style={{display:"flex",gap:6,justifyContent:"center",padding:"16px",flexShrink:0}} onClick={e=>e.stopPropagation()}>
              {lightbox.images.map((_,i)=>(
                <div key={i} onClick={()=>setLightbox(p=>({...p,index:i}))}
                  style={{width:i===lightbox.index?20:6,height:6,borderRadius:99,background:i===lightbox.index?"#fff":"rgba(255,255,255,.3)",transition:"all .2s",cursor:"pointer"}}/>
              ))}
            </div>
          )}
        </div>
      )}
      {/* ── Notfall-Zugang: Rollen-Abfrage ── */}
      {showEmergencyAccess&&!emergencyRoleConfirmed&&!emergencyResult&&(
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.9)",zIndex:700,display:"flex",alignItems:"center",justifyContent:"center",padding:"20px"}}
          onClick={()=>setShowEmergencyAccess(null)}>
          <div style={{background:C.dark,border:"1px solid #ef4444",borderRadius:20,padding:"28px 22px",maxWidth:360,width:"100%",textAlign:"center"}}
            onClick={e=>e.stopPropagation()}>
            <div style={{fontSize:36,marginBottom:10}}>🚨</div>
            <div className="cond" style={{fontFamily:"'Inter',sans-serif",fontSize:20,fontWeight:900,color:"#fff",marginBottom:14,lineHeight:1.3}}>
              Sind Sie Ersthelfer, Polizei, Notarzt oder Rettungsdienst?
            </div>
            <div style={{fontSize:14,color:C.muted,marginBottom:22,lineHeight:1.6}}>
              Dieser Bereich enthält medizinische Notfalldaten der Fahrzeughalterin/des Fahrzeughalters — bitte nur im echten Einsatzfall öffnen.
            </div>
            <button className="btn" style={{width:"100%",background:"#ef4444",marginBottom:8}} onClick={()=>setEmergencyRoleConfirmed(true)}>
              Ja — weiter zur Anleitung
            </button>
            <button className="btn ghost" style={{width:"100%"}} onClick={()=>setShowEmergencyAccess(null)}>
              Nein — Fenster schließen
            </button>
          </div>
        </div>
      )}

      {/* ── Notfall-Zugang: Code-Eingabe ── */}
      {showEmergencyAccess&&emergencyRoleConfirmed&&!emergencyResult&&(
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.9)",zIndex:700,display:"flex",alignItems:"center",justifyContent:"center",padding:"20px"}}
          onClick={()=>{setShowEmergencyAccess(null);setEmergencyCodeInput("");}}>
          <div style={{background:C.dark,border:"1px solid #ef4444",borderRadius:20,padding:"28px 22px",maxWidth:360,width:"100%",textAlign:"center"}}
            onClick={e=>e.stopPropagation()}>
            <div style={{fontSize:36,marginBottom:10}}>🚨</div>
            <div className="cond" style={{fontFamily:"'Inter',sans-serif",fontSize:22,fontWeight:900,color:"#fff",marginBottom:8}}>Notfall-Zugang</div>
            <div style={{fontSize:14,color:C.muted,marginBottom:20,lineHeight:1.6}}>
              4-stelligen Code eingeben — zu finden auf dem Aufkleber hinter dem QR-Code im Fahrzeuginneren.
            </div>
            <input className="inp" placeholder="0000" inputMode="numeric" maxLength={4} autoFocus
              style={{marginBottom:14,fontFamily:"monospace",textAlign:"center",fontSize:28,letterSpacing:2}}
              value={emergencyCodeInput} onChange={e=>setEmergencyCodeInput(e.target.value.replace(/\D/g,"").slice(0,4))}
              onKeyDown={e=>e.key==="Enter"&&checkEmergencyAccess()}/>
            <button className="btn" style={{width:"100%",background:"#ef4444"}} disabled={emergencyBusy} onClick={checkEmergencyAccess}>
              {emergencyBusy?"…":"Daten anzeigen"}
            </button>
          </div>
        </div>
      )}

      {/* ── Notfall-Zugang: Ergebnis ── */}
      {showEmergencyAccess&&emergencyResult&&(
        <div style={{position:"fixed",inset:0,background:C.black,zIndex:700,overflowY:"auto",padding:"20px 16px 60px"}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:20}}>
            <div className="cond" style={{fontSize:20,fontWeight:900,color:"#fff"}}>🚨 Notfalldaten</div>
            <button onClick={()=>{setShowEmergencyAccess(null);setEmergencyResult(null);setEmergencyCodeInput("");}}
              style={{background:"none",border:"none",color:C.muted,fontSize:24,cursor:"pointer"}}>✕</button>
          </div>
          {emergencyResult.length===0&&<div style={{color:C.muted,fontSize:15,textAlign:"center",padding:40}}>Keine Notfallprofile hinterlegt.</div>}
          {emergencyResult.map((p,i)=>(
            <div key={i} style={{background:C.card,border:"1px solid #ef444444",borderRadius:16,padding:18,marginBottom:14}}>
              <div style={{display:"flex",gap:14,alignItems:"center",marginBottom:14}}>
                {p.photoUrl?
                  <img src={p.photoUrl} alt="" onClick={()=>setLightbox({images:[p.photoUrl],index:0})}
                    style={{width:64,height:64,borderRadius:12,objectFit:"cover",cursor:"pointer"}}/>
                  :<div style={{width:64,height:64,borderRadius:12,background:C.black,display:"flex",alignItems:"center",justifyContent:"center",fontSize:24}}>👤</div>}
                <div>
                  <div style={{fontSize:17,fontWeight:800,color:"#fff"}}>{p.name}</div>
                  {p.birthDate&&<div style={{fontSize:14,color:C.muted}}>geb. {new Date(p.birthDate).toLocaleDateString("de-DE")}</div>}
                </div>
              </div>
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:12}}>
                <div style={{background:C.black,borderRadius:8,padding:10}}>
                  <div style={{fontSize:12,color:C.muted,marginBottom:2}}>Blutgruppe</div>
                  <div style={{fontSize:14,fontWeight:700,color:"#fff"}}>{p.bloodType||"unbekannt"}</div>
                </div>
                <div style={{background:C.black,borderRadius:8,padding:10}}>
                  <div style={{fontSize:12,color:C.muted,marginBottom:2}}>Allergien</div>
                  <div style={{fontSize:15,fontWeight:700,color:"#fff"}}>{p.allergies||"keine bekannt"}</div>
                </div>
                <div style={{background:C.black,borderRadius:8,padding:10}}>
                  <div style={{fontSize:12,color:C.muted,marginBottom:2}}>Medikamente</div>
                  <div style={{fontSize:15,fontWeight:700,color:"#fff"}}>{p.medications||"keine bekannt"}</div>
                </div>
                <div style={{background:C.black,borderRadius:8,padding:10}}>
                  <div style={{fontSize:12,color:C.muted,marginBottom:2}}>Vorerkrankungen</div>
                  <div style={{fontSize:15,fontWeight:700,color:"#fff"}}>{p.conditions||"keine bekannt"}</div>
                </div>
              </div>
              {(p.contacts||[]).length>0&&(
                <>
                  <div style={{fontSize:13,fontWeight:700,color:C.muted,letterSpacing:.4,marginBottom:6}}>Notfallkontakte</div>
                  {p.contacts.map((c,j)=>(
                    <a key={j} href={"tel:"+c.phone} style={{display:"flex",justifyContent:"space-between",alignItems:"center",background:C.black,borderRadius:8,padding:"10px 12px",marginBottom:6,textDecoration:"none"}}>
                      <div>
                        <div style={{fontSize:15,fontWeight:700,color:"#fff"}}>{c.name}</div>
                        {c.relationship&&<div style={{fontSize:13,color:C.muted}}>{c.relationship}</div>}
                        <div style={{fontSize:14,color:C.gold,fontWeight:700,marginTop:2}}>{c.phone}</div>
                      </div>
                      <span style={{fontSize:16}}>📞</span>
                    </a>
                  ))}
                </>
              )}
            </div>
          ))}
        </div>
      )}

      </div>
    );
  }

  // ══════════════════════════════════════════════════════════════════════════════
  // VEHICLE DETAIL
  // ══════════════════════════════════════════════════════════════════════════════
  // ── News Detail / Newsletter Vollansicht ────────────────────────────────────
  if(viewNews) return (
    <div style={{position:"fixed",inset:0,background:C.dark,zIndex:300,overflowY:"auto",animation:"slideUp .25s ease"}}>
      <div style={{background:"#fff",borderBottom:`3px solid ${C.red}`,padding:"12px 16px",display:"flex",alignItems:"center",gap:12,position:"sticky",top:0,zIndex:10}}>
        <BackButton tone="light" compact label="Start" onClick={()=>setViewNews(null)}/>
        <div style={{flex:1}}>
          <div style={{fontFamily:"'Inter',sans-serif",fontSize:14,fontWeight:900,color:"#111",letterSpacing:.4}}>PCN NÜRBURGRING</div>
          <div style={{fontSize:12,color:"#888"}}>Mitglieder-Information</div>
        </div>
        <img src="data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wCEAAkGBwgHBgkIBwgKCgkLDRYPDQwMDRsUFRAWIB0iIiAdHx8kKDQsJCYxJx8fLT0tMTU3Ojo6Iys/RD84QzQ5OjcBCgoKDQwNGg8PGjclHyU3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3N//AABEIANICTAMBIgACEQEDEQH/xAAcAAEAAgMBAQEAAAAAAAAAAAAABQYDBAcCAQj/xABXEAABAwMBBAUGCAgLBQYHAAABAAIDBAURBhIhMUEHExRRYSIycYGT0QgXQlRVkbHSFSNSYnJ0obIWMzU2Q5KUlbPB4SQ0N4LwRVNzhIWiRGRlg8LD0//EABkBAQEAAwEAAAAAAAAAAAAAAAABAgMEBf/EAC0RAQACAgAFAwMEAQUAAAAAAAABAgMRBBIhQZEUMVITUWEFMqGxIiNicYHw/9oADAMBAAIRAxEAPwDt6IiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICItWrrGU4IGHScmINpFoRVsrJQysY1gdva5bJq6cEZmZ9aDMSAMlajrlStds9YT4hpwsVfWROgdHE/ae/cA1bFNTRxwMY6NpIG/IzvQYX3OHzYWvkceGAvLayobLG2eAMbIcAjit5rGN81jR6BhaNx3VNIeW3/AJhUSCIigIiICIiAiIgIiICIiAiIgIiZQEXwuA4kD0rwZ4RxljHpcFNwMiLH2iD/AL6P+sF7DgeBB9CbgfUTKKgiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgwVlQKaLbIJycAd6wUFO7L56hn41zt21yC2aqBtREY3bt+QRyK17bK97HxynLo3bOe9BsywxzN2ZGBw8ViFBSj+hB9O9bKIMUdNDEcxxtae8BZURAWtX05nhAYcPactWyiCPbcHRYFXA9h/KA3LMLhSn+lA9IK2iARggEdxWI00BGDCz+qg9xyMkGY3Bw8CvSj5qJ8L+uojsu5t5Feo7izzahropBxBG5BvItc1tMBnrmeorXdXySu2aOEv73O4BBIItGlqpXVDoKgN2gM5ady2qiZtPEXuIxyyeJQeZqmGD+NeATyWSORkjQ5jg5p4ELRoaYSg1NS3ae/gDwAXlp7BWbBOIJd4z8koJJF8a4OGWuBB5gr6g+OOyMngFVr1r2yWtm0Z+u7i0hrP6zsA+rJVnm/iX/AKJ+xcCqrZWXHWkkVCymEnYYD11TEXhmG7yOWfrWjLkms6ZVja03DpWdNRuntkbCevZAyNsbnuc5wJG92yMYaVG1mptUtuNJFdm1FNT1hkZH1dSGnaa3azhoBA4DisNw0lIKNr3Xxguwq4qgSTMGPIa5oaGN7trkMblkbZqyqrqasu9yuN07O8mNnUNhY3IwSMlu71LlnLWeu9x/228sqi/UtxqbK+ulvgM+xtCmEMz8OJ4Oe4kDjxytjUZubLo38Q+Knkp4pIxDC14yWAuztH8rP7FdqKzwQWb8G09JFJRvjMbutn8otPi1p+1RGp7LbLdaqi61Nop6l1PGxoa6d2XAOYwAnZ5ArXXPWb6iv9MuXorEFTUPoaOOmmY2qmuLoJHS07QYw1gON24jJz6lNXCHUlloKivdcaaWKnZtEROljPEDg1wCq0upbPNbxQP0wwU/W9bhtaRh2MZHkdyxx3TTzaeSBlBc6ZkrdlwhqA4Y3HgcDl3Lomlvt/TDmhfoNcPhZSm26hqKieoqY4DTyyB/V7XE7LgCQD4qTt/S0YiG3FkJYHmPbkjdCCQcbneU37FTZb1pmvFubC8UbqSojlMksGC9rfkkqLFsq4utloJBURyPc/aoqnJ3knfG7cThSk699xP5WYfofTuoqa/R7UEUsTtgPw8tcHNJwCHNJB4KaXMOjuaSmbQtALCaFrXtMewc9Y7i3kV08cF04bzem5a7xEW1AiKB1bqy2aSpYKm7df1c8nVs6mPbO1gnh6AtrBPIudfHRpL/AOo/2U+9Zafpi0hNKGPqKyEH5UtK7A+rKDoCLTtd0oLvSNq7XWQ1VO7hJC8OGe7wPgtxAREQEREBERAREQEREBFC6r1Nb9K25lfdeu6l8oiHUx7Z2iCeHqUVpjpGsOqLoLba+19o6t0n46HYGyMZ358UFvREQEREBERARPFVjVmvLDpZwiuFQ6SrI2hS07Q+THLIyA31kILOi5ZF04WN0obJaroyMnG3iM48cbSvundR2rUlH2q0VbZ2A4e3GHxnuc07wglkVX1ZruzaSqqenu/aduoYZGdTDt7gcd6zaR1nadXiqNo7RilLBJ10Wx52cY7/ADSgsSIiAiKs6t1zZtIz00N3NTt1DHPj6mLb3A4OfrQWZFXNI61tGrzVi0GozS7HW9dFsedtYx/VKsaAiIgIiICIo58s1bK6OB5ZC3c5/egy1daGHqYPKmO4Acl7oabs8OHb3uOXHxXqmpIqceQMuPFx4rOgE4WNzwFXdQampLXdae21809vFSB2esMQdFI7flmTua4YHHjncto007wD+GpyPCCPf+xBKde3vQVDe9UrV17ptK0kNRcLncZuufsRx01LG5zj68BVz4w4B/8ABat/u2L3oOtCdvevolauTjpEj5W/Vx/9Mh969/GGPo7V/wDdcXvQdW61q+iQLlPxiD6P1b/dUXvXtnSLTA/7TFqimb+XLao8fsVHVNsLy9sUgw9rXekZVEsmsLJe5BDRapkE53dVNTsjdn0EKyCnqOV6n9hH7lBJCkpQc9S1YLk/YbFGw9XG53lELQfBcW/xF7GeXX0bXD9hC1Kit1BRMJqbZSXanaMudQy7EvqifuPqegk4Ml5jt7SBwdK/ithlvc54dUzulA+SeC0bBqO13hkjaCYCWE4mpnsMcsJ/OYd4+wqbDsoPQAHBeJoY5m7MrQ4ePJe0QRtK0QXF8MRJi2ckE5wVJKOi/EXN7XDdNvaVIoPMgyxw7xhUSlo3SRs62Z7YjnEUH4vABOMuHlH1n1K+Hhhca1BbNQXK70c1pnMNHTtMb2wyOY+QOeesBI3cOC4uKrFrRudNuOdRKPOpSzTdXWU9RT0dTVsb2Klhja6RjXOHlYG8kNJ3nnnwWncama4UdBboKe4yUsUhfVmV4Jlx5jdlzskZOTtcfFTdvp9P2yjpPwXQvrpKiQsaxjQ1u4ZLu47sb9+ct343jc/hHHHJVsbTwxUdMeqBEoLpZWkAtjaOPleSBjed+QOOiZ70qz/5lEw1dc24NiZFU2u3Za2NrY2yFzsYJeeI34AxgAc1NaypxWaQro55hFtMaXTBhcBiRh80b1vUNRJWsJqaCopjl21HMRgHhjIOP+uKxalppKjTNdTU0RdI+ICOMHJ85u79n7FzTM/UrOtabqVi0xEz0lxc2WhHC9sPh2KRY3WmlHm3Zrv/ACj/AHqYlsN3j8+3zjPgFgktVeweXSSj1L1fqf7v6d08Fw3WIt/KLNrhHm3AH/7DgvjaHqX7UNcWOPOONzT9qkTQ1eP92evnYKsj/d5PqWXPH3YTwWDtP8uidE81VPLMauqdUOYA1j3DGBnh9eV2kcFxvoogfCZusaWnduPpXZBwCyxft6PN4msVyzWH1co+EN/IFo/Xj/huXV1yj4Q38gWj9eP+G5bIaJcn0Xp/+FGoqe0GqNKJmvd1oj28bLSeGQpfX3R7XaNjgqnVsdZRTSdWJWxmNzH4JAIyeIB355KM0HfqfTOqKa7VcM00MLHtLIcbR2mkbskBT/ST0jfwwp6egpKJ9LRRS9c4zOBke8AgcNwADj3rJi1eiK91Np1pRU8UhFJcH9RUR8juOy70g439xIX6WX5o6IrPUXbW9FNEw9noHdfUP5N3HZHpLseoFTPS7rqur71U2O2VT4LfSu6uZ0JLXTyDzsuB80cMd4PFQj2d3FbSmXqhUwdb+R1gz9WVnX5af0f3ePR7dVbFN2RzRL1YJ60Rk428Yxjnx4b1buh3XVdBeILBdamSopKrLKZ8ri50MmMhuTv2TjGORwml27vkDiQmR3hcG6fZZY9V0AjlkYDQjc1xHy3Kk0N7vjrS+x2ySsfHNMZ5W0+0+STcAAcb9kYzjnnemjb9VxTxSlwikY8tOHBrgcenC+T1MFOAaieKIHh1jw3P1rgOjr5WaI0FfZxSSQV81fHBTtmiLdhzoydog9wa4+JCrenrBd+kC9zxdtjlq2xmWSaulJJGeW4nieA3BNG36lZIyRu1G9r2ngWnIXpfme0t1doTVRoaCmqZp4SHSUdOHSQ1EZ4HAGBnBw7AIIXYuknWTtMaajqKWMtuFd+LpmSt3xHZyXOH5vd3kJo2uM9TBTgGoniiB5yPDftXuORkjA+N7XNPNpyF+WtP2C99IN7mZ2oT1DWGWaorZC4MBO7keJ4ADCyWu63ro51NLT9Y5rqSXYq6VryYpm7icDxByDx4eITRt1jp9/mdTfrzP3XKgdBn8/m/qU32sV56caiOr0HQVMDtqKaqikYe8FjiFyfQv4ddfjDpdo/CNRTyQtkccdU04Ln55YwN/j6E7Hd+o31VOyUQvnibI7zWOeA4+pZl+Q7/AG2stN7qqK7b7hA8da/rC8kkBwO0d53EHK/QXRpf3z9GsFzvM5cKRsrZZXHJLI3EAknicAJMG14e9rGlz3BrRxJOAvEFVT1GezzxS449W8O+xfl/UOob3r2+xwvc8sqZhHSULXkRsyfJBHAnmXHx5bl71LpK99H9ZRVMlTHHJNkw1NDI4bLm4JaTgHmPApo2/USKndF2rJNV6bE1WW9vpX9RU7IwHnAIf6wfryrioqE1nfW6b0zX3YtDnwMAiYflSOIa0fWR6l+VpZau5VrpZnvqa2ql3ucfKke444+Jx4Lu3T/Uui0lRwA7p65od6A1zvtAXHNExibWVijcMh1whz6ng/5KwxlddTdEU1l0rJdYrk6orKWPramDqgGFo87YPHcO/OcclVOj2/zae1ZQVUb3NgmlbBUMB3Pjecb/AEEh3q8V+oK2lirqOekqW7cM8bo5G5xlpGCqe3on0cwtLbbKC3BB7VJuI/5k2ulB+EN/OCz/AKpJ++FIfB183UH6VP8AZIo/4Q384LP+qSfvhSHwdfN1B+lT/ZInY7uyZHeF9yMZX5L1LUzjUd3DaicAV04AEjhjy3eK6/rGR7eguie17g/s9H5Qcc+czmmjbqmR3hcP+EP/ACxZP1ab95qq3RTPO/pEsjXzSuaZJMgvJH8U9Wn4Q38r2T9Wm/eanc7M/wAHdwZLqNziAAylJJO4b5V2aCohqGl0E0crRuyxwcP2L8zdH+kLjrE3Kjo7mKGlibG6pyHOEpO3sAtBGcYdxO7Ki7fW3TRGpJTRydVVUVQ6KZjXHq5tk4LXDmDhDb9YotOz3CG62qkuFN/E1MLZWeAIzhbiiiItarrGQDA8uQ8GBB8uFQIadwz5bwWtHivVBCYKVjHDDuJWCmpXul7RVnMnyW/krbc8AbygyJuWs6oA5rH2pveg83q1UN7ts9vulOyopZm4ex37CDyPcQufNqLj0f1LKO8yyVunZHbFPcnb305PBko7vzuC6J2pvesNW2nraeWnqYo5YZWlj45G7TXNPEEIIW/Wmh1NZZKSYtkhmbtRytOdk8Q4FUGw19ZBVT2K8vIudEPOJ/3iL5Mg/wA1LVEVb0eyunoxLW6XLsyw5LpKHxb3s+xZ9XWqPUlrptQacnjdcaUdZTSt3iVvNh8CgkKJxdjJU1DAXN/1VP0zeYLtRMqoQWHaLJYnedE8cWlXO3zAtAyivXZXLwaR3ipdmwe5e9lnegpN/wBIWu9sPb6KN0vyZmDZkb6HDesWiTcbfWVWnrpO+qEEYnoqp/nSw5wWu/OacD1hXh8bCFpsoIW1guDvPZC+JniHFpP7oQEG5EVFa1lYZK6MXa1P7NfKNpdBUMG945sf+U044Fb2iNTM1DY6eu2OrlOY54vyJG7nD/rvTU1+oNP2qesuEzWBrDsM5vdjcAFSuiNs9NZJJ52ljq6qfVNZ+S1wAH2KI6+x20Ny1JLh5ZZTwulxxIX2neTATz2TvXyzjFGDjeXHJ70HhrZ6qqikkh6pkffzUiiIBXG73qS5Wm4R2y20HWxzh7JZ5Y3bEb3yODXbQ44Gd27fjeuyclyy73y16ep6eW805cyqqaiMSsiDnR7LnEHvPHdjhvXJxH7q9NtlPaVWi03BFQ29l7vEsrI8RU0EJy7hgjZj9ABzngApuyW/T8Fe+Gmp8x0knlVT9hrA4HHL87yeAyQccFX7Lb7zNT24UcDaU0e0O0HDnSOOz5RzuB8gH5Rypuh0c9nVR1dynlhhkE5hMjywlp2s4Dmg78He08VzZLxE6tdsiJ10hv2vT89VabfLDBStjfQwvD3wxZ6zq9+ctJdknJytWvs9Qwl0gt8FRLITBD1UOMbMnk42N5HkZ/RU5aLnHDpSzxvqY4JpaGMRGTG89XncMjOME48FxOSaa8Xusp4quW5TVQ2KWokbsEvy05G/yBgP8McVrxWvmtaInUR+FmIqv9VbK6R8ZFNbo4ssJ6uNhOA3Dvk8yQfUqbrmmbS9VGGtaQ2MuIAGT+M7lc6ytmsenad9Y3rJI42RvLRhrDuGTgcB4f6qD1NUO60SRvGXQwnI9Mi18Jlyzfc+3VujDF5ike8udbvBfRjwVi7ZU4OJ38F67dVfOJOOOK9fnn7NkfpuT7r/ANCY/wBhl/T/APyK7cOAXIeixz5IXSSOLnHG8/pOXXW8Arindd/+93DnxzjyTSez6uUfCG/kC0frx/w3Lq65R8Ib+QLR+vH/AA3LbDTLlmgrBT6m1RTWmrmmhhmZI4vhxtDZaSOIIXW6PoS09DIHVNfcqlo/oy9jAf6rc/tXOuhj/iJb/wDwpv3Cv0okpCPsllt1hoW0VppGU1O052W7y495J3k+JX5MujnPuVe95Je6olJJ79sr9hr8u9Jen5tPaurYnMIpqqR1RSvxue1xyR6QSR9XekLLtNzYz4mpm48kWMY9kF+e7DI+K/Wt8RIe2thLcfptV+qOkmll6MBp3s8/4TNOKN7yB1ewN23nPEt5d/goToq0/NfdYUjxHmjoJG1FTJjcMb2N9JcB6gVUT3wgP520H6iP33KwfB4iZ+C71LsN6ztLGbeN+zsZxnuySq98ID+dlB+oD99ysfweP5GvP62z/DCnY7rl0i6WOrdNy2+KRsdVG8TUz3+aJGgjB8CHEetfnS5Wi/6Tr2yVlLWW6eJ34upZkNz3tkG4/Wu/9Kd51BYbALhp1kLhG/FU98W26JhG54GcYB47jxzyK5vpLpZlpoKul1fDNdoJztMc1jCW5G9hacAt7vWkLLHpXpgvNulZDqDFypMgOlDQ2Zg7xjAd6Dv8V76ea1lZe7M+nlbJSuoOthc07nB7jvHpDWrn92mpq69VUtponU9PUTns1I3yi0E7mgDx5DvwOC6j0maKq4dC2GrjZ1lTZaNsFYG7/wAXsjLvQ1w+olVOx8HcA1moCeIjpsH1yLo120Dpa83Ge4XK1Mnq5iDJIZpBtYAA3BwHABcM6MdZw6OutVNWU809LVxNY8Q42mlpJaQCQCN55rDfdQXbV2s3z2SSspZqyRkNLDFO5jmgDA2tk+knu9Sium9OFLBQ6CoKSkZ1cEFXHHGzJOy0McAN+9UfoM/n8P1Kb7WK8dN8BptA26B0jpXRVMTDI92XPIY4ZJPElUfoM/n839Rm+1idjujul3/iPev0of8ABYrXQSSRfB2rjE4tLpywkfkuqWtcPqJVU6Xf+JF6/Sh/wWLpXRnaWX3ofltUp2W1TqmPa/JJecH1HBVlIcTsk1xprvSz2QTG4sfmmEMXWP2sHg3BzuzyKsl/PSHqOGGC9269VUULy+NptRZsuxjPkxjkoKimr9K6lgmmgMdfbakOkhecbxxGe4g8e4rpGrOmY1trFPpumqqGre5pfUT7H4sAgkNAJznGMnl4oN/oGtl2tdVemXO21tHFLHC5naad8Yc4F+cbQGTghdfVM6Lr1f7/AGB1w1BFCwPkxSvjjLHTMA3vIydxPDGM44cFc1iyhzPp+pXTaPpZwN1PXMc7wDmub9pC43omUQ6ysUhOAK+HJ9LwP81+mNXWKPUmna60yu2RUR+S/wDJeCHNPqcAvytW0tZablJSVcb6aupJBttJ8qNwOQR+wg81lDGX69nlbBBJK84bGwuPoAyuaUXTbYKh0bZLfc4zIQBhjHbzw+UqXd+mC73PT01sNDTwVE8XVS1bJHZIIwS1uNxIzzOFCdGOmptRappMR5oaKRs9VJjyQGnLW+kkDd3ZU0u1p+EN/OCz/qkn74Uj8HXzdQfpU/8A+xR3whv5wWf9Uk/fCkPg6+bqD9Kn+yROx3cr1N/OS8fr0/75XYtZf8CKL9Xov32Lj+qY3xaovDJGlrhXT5BHDyyrVetei7dHdPpqC2zNfTRwNqakuBY1rHN2SMb95wN/7VUhHdE//Eax/wDiyf4Mitvwh/5Ysn6tN+81VLon/wCI1j/8WT/BkVt+EP8AyxZP1ab95qndezY+Dr/H6i/RpftlXPNfbtcX4/8Az0n2qd6NdXR6ErK8Xa31b2V8EMjBG0B4ADi04cRlrg/iqrXzVepNRVE9PTl1Xcqpzo4W7ztPdub/AK+GVUfonohdI7o5sxl4hkjR+iJHhv7MK4KN03a2WSwW+2MO0KWBsZd3kDefrypJYskfNJPU1LoIHbDWee5ZqaijpyXefJ+WVgJNLcsn+Ln59xW5UyiGPaJxlzWjxJOB9qD5LIGDABcfyWjJWlOK148gQReMryT9QH+azTzFhLIzjvdzJWsd5yd6K0n0d1cf99t4/wCR/vWM2668e3UH9R/vUiqD0r3qvpKa32a1SGGpucpjdMDgsZzwqN28amoLI90dx1JaWSt4xxsfI8eppK0I9eRygGjjrqwcjT2mYg/WQoXT+nLZag10NO2Wp4uqZhtPceZyeHqV3t7C/AUEU/Vd3JiMWm7lURF2JWupeqIZ3jLzk+C1J7dX6WlN50vTzS26X8ZWWctwRni+Mcnd7fqV9p6byRxW0KbwQcumfaIo6vWlpuhhoJmDtlGymMrnSDcDs7Q2XDnnC2KXVFWYmS09ruskb2hzHCgYQ4HgR+OUnqrR1RDPPd9MxxmqlGK23SHENc3nkcA/xVU0Vd4qOsFllMraaR7hRibc+nkG91O/uI+T38kFoj1dd8DZsd1P/kGf/wBlnbq68Y36dvR/RpYm/bKVKU7CHKTiiy0cUFRn1lfohmn0Vdal2eNTUxsA9Tdyj59eaze7y9FuAHAdoC6C6lJHBa8tv2kHPpNe6uxhmjsO73VIwtSov/SDcmlscdvtbD8rO24ejir7JQR7RHdxXxttjcMgtwg5zR6QfVVra6/1s91qhvaZdzGnwb/16FfrZTGPBI3BbsdJBHzz6ApOgpNp+25mGDzQeaD1DFVTx7AxHGeJPEhSkETYYmxs4AL0xuAvSIIiIB4L87ax1RQOvM9DcLF1zqKaaIPdOPKDnkn5HDev0SeC/PHShpWYawrqhlXQwRVJEjW1ExY47gD8k7loyxTcTZnSLT0qxUXSXHQ0jaWCzHq28Nqp3/urdpelM1FVFTmzhgneIto1GdnaOM+byyqQdOTg4/CNq/tR+6g0/M0gi6WoEHIIqXbv/atP0OHnq3cub7S6C6m7Tp23UkrYp3VdPDSN6xxaINiMuJ3b87TOWOXcqjLoS90RjmpamnlkZ5RdHIWFhHdkb1ZrNWxCjEFwlpaiHaEj5InF7IZCcnO4YBOSDwGcd2bDUNmnDRBKI2uPlSN8ogfm8s+K8y3E5eGvyx7TLbOKLR/l7uYacqLpd7o2gqa2ofTyxuM7JH8YxuOM887laK61tqaxtE12WsgjG0+XZwG9YSXHHdj61syU1NQ1kDuqMcdFtCmpmHMkzncXk583eePiTyUfWU9yuEdVBTtizWAtlqGbTzg48lvBuMNAznJ3nAyV0Tf6l4tX/GukpvH1j3an4Htpi63t9KITuEhqDgkndjyd/Ph3FbEelxI1r2OY9p3nEx3H+qvH8HrsOxyPkp3tp9oRw9Tsg5AGSQ/jgYB4hSumG3GSsdFVyOY7ax1LGfiscgzhux378rLJkmtJmt/ZurxGXfWVx0LbPwYOoIxuYdztrjk8cDvXSW8FUbEzrKqSQYIdLgY7huyreu7ht/Sjbgy2m15mRROodOWrUkEMF5pRURwv6yNpe5uHYxncRyKllGXy/W2wU7Ki7VIgikfsNcWudk4zyBXQwis2nUI2zaD01ZLjHcLXbWwVUYIbIJXnAIwdxOFZQql8ZOkvpYewk+6nxk6S+lh7CT7qN3ps3wnwtq0L1ZbbfKM0l2o4qqAnOzIPNPeDxB8QoH4ydJfSw9hJ91PjJ0l9LD2En3UPTZvhPhHDof0eJtvstWRnOx2t+z9quFntFvstE2itVJFS0zTkMjbjf3nvPiVAfGTpL6WHsJPup8ZOkvpYewk+6iemzfCfDe1Bo2waiq46q8W8VM0cfVtd1r24bknG4jmVs6e03adNwzQ2Wk7NHM8PkaHudkgYzvJ5KI+MnSX0sPYSfdT4ydJfSw9hJ91F9Nm+E+Fsc0OaWuAIIwQeapVz6K9I3GodO62up3uOXdmmdG0n9EHA9QWz8ZOkvpYewk+6nxk6S+lh7CT7qHps3wnwz6d0FpvTs7am225oqW+bPM8yPb6CeHqVlLQQQQCDxBVT+MnSX0sPYSfdT4ydJfSw9hJ91D02b4T4a906LNI3GpdUPtz6eR52ndlmdG0nv2QcKU01orT+mXultNvZHO5uyZ5HF8mO7aPAeAWn8ZOkvpYewk+6nxk6S+lh7CT7qHps3wnwmr/YbZqGjZSXemFRAyQSBm25vlAEZ3Ed5WhY9EadsFeK6024U9TsFm2JXu8k8RgkjkFqfGTpL6WHsJPup8ZOkvpYewk+6h6bN8J8M130Dpi83Ga43K2Carmx1knWvG1gBo3A44AKXsdmoLDb22+1QdRStc5wZtF2CTk7ySeKgvjJ0l9LD2En3U+MnSX0sPYSfdQ9Nm+E+G9qPR1h1Lsuu9vZLM0bLZmOLJAO7aG/Hgoa3dFOkKCobOLc+oc05a2pmdI0f8ucH1rb+MnSX0sPYSfdT4ydJfSw9hJ91E9Nm+E+Fsa1rGhrWgNaMAAbgF9VS+MnSX0sPYSfdT4ydJfSw9hJ91F9Nm+E+FtUJqPSdj1K1ovNvjnewYZMCWyNHg4b/Uo34ydJfSw9hJ91PjJ0l9LD2En3UPTZvhPhFxdDukI5hI6nrJG5z1bqp2P2YP7VdLTaqCz0bKO10kVLTM4RxNwM957z4lV/4ydJfSw9hJ91PjJ0l9LD2En3UT02b4T4SGoNIWLUdRDPeqEVMkLCyMmRzdkE5xuIWTT2lrNpvtAslGKYVGz1uHudtbOccSe8qL+MnSX0sPYSfdT4ydJfSw9hJ91F9Nm+E+H3UXR1prUVea64UTxVOxtyQSujL8bhtY4nHPis9PoPTVPZZbNHa4xRTOa6Zu27akLTkFz87RwfFa/xk6S+lh7CT7qfGTpL6WHsJPuonps3wnwzWrQGmLPcYbhbrY2GqgJMcgmedkkEHcTjgStrUWkbHqWWGW9UIqXwtLIyZHNwDvPAjuCj/jJ0l9LD2En3U+MnSX0sPYSfdRfTZvhPhI37SNiv8EMN1t0UwhbsxPGWvY3uDhvxu4LFp3RWntNzOntNtjiqHDZM73F78dwLicD0LT+MnSX0sPYSfdT4ydJfSw9hJ91E9Nm+E+FtRatruFLdaGKuoJetpphlj9kjIzjgd/JbSNUxMTqWndIuspXOHGM7QUfqKGuuGnHm1OAr49ieDPBz2ODtk+B2SPWpqRodG5p4EELTtBzSYPyXEIiA0/qWg1HTmelJiqGnZqKWXyZYXji1zeRBUuofVWg7ffKsXKlqJ7XdgMdtpDguxw228HD9u7iq5JB0kWMEMZbr9C3zS13UykeIO79pVF7XP+la11UjbXfKOF05tk21NE0ZcYzxI8V6/htqWnb/ALfoa4hw49Q8P+wLCeki4YIOiL9v76d3uRWO11MFbBHU0krZYZBlrmnPq/0VotbwCAVzuoutJPWPqqXR+qbRUyHL5KKAljz3uic3ZPp4qWoNR1UQIkorw7u2rDKHevD8KDqVNKNkcFtCQeC5tHrCpYBi23c/+hz/AHllGtqsf9mXf+45/vIOiOc0jkqRrvREGoGPrKF7aa6NAxIDhswG8B+OBHyXDeD4blpfw4q/o27f3HN99ef4cVR4227f3HN99BsaMvM9wiloLtEYLzQ4bVRP3F45SDwPhuzw3EK5Ux4Lmty1LLNmqpLDdJruxoipJDaZIQ3acMh7i4+Scb/rV+gm3jkeaCaY0EL11YWGnky1bIcMIiMkY6jne5zDJA85OBwKztoqWcNlazcRkYOMr1XTRCGSN8oaXN3DiUtby6jZtDGzuHigyx00UfmRtHqWUABfUQEREBERAXOOmSxurLXFc4GbUtKcOAGSWldHWGrp46qnkglzsSNLTg4P1rXlpzV6e7dgzThyReOz8sOhkByYng8d7CvJhl/7p+P0CpHWkOodL3yagmuleYs7UEpnd+MZy58VXzfrxzutb7d3vWmKZJ6xMfy9ef1iPgkoTU08glgE0cg4FgIU5YXT11TLBPC2NoiLg6Nhj8ouaMnBAPHuVQ/Dl3P/AGpW/wBod71YND3SvnvMgqaypnY2mc/Yklc4Eh7O8rDLivyTPRoy8fTN0mnVY62idaLXPW1DaaVrZmRZBywPLw3aeMDOBk787ytCr1C6onmEEz6qKnhzGylY4xvldtEglu7d5Lc92ccV7g0rVRVNRUVTw6mfI6Yh7Q1kLi7aLwMlu5uRv393ep+M2iN0TWtL5JG5Zttc52OBO/gM49YPq4+fHXr+6XJETP4QVpvU4qYaYvqJ5HtLpBVNLM8M7APE538QAMblc6WIRk1L2sMzM7OPyjuA8cKPloaesA7MxrdrBD49l3HO/wAePHw9ObBaaXr6hrWeVDT+SCN+2/gfUOHpytMUjiMsRSNfdlNppXqsmm6PqGMbxEbcZ8VPrDSQCnhDOfElZl70eziFjlhimAbNGyQDgHtBwsipnS5X11t0XPU2qplp6oTwtZJCcO3vAICotXYaP5rB7JvuX3sNH81g9k33LmWkNZVmodV6fgkqZI3toJ47jSZwOvjONot8eI/0XVeSaXmlr9ho/msHsm+5Ow0fzWD2TfcqJq3U3Yr1fKZtfcqfsNpbMWU7Iy1pLx5bdreX78YO7Cu9nqhXWmiq27eJ4GSDbxtb2g78c0Xmlk7DR/NYPZN9ydho/msHsm+5R2rtQ0+lrHPd6uGSWGFzGuZHjJ2nBo4+lZtP3f8ADdCawUNZRM6xzWx1kRje4DGHbJ5HO5Dmltdho/msHsm+5few0fzWD2TfcovXNTPRaNvdVSSuinhopXxyMOC1wacEKA6PdYi4wW2zXKKqZc322OqbPOWkVTeBeCCeYO4onNK59ho/msHsm+5Ow0fzWD2TfcthU69dIVBZ6y+U01FUyOs8MU0zmbOHiQtA2d/53NDmlaew0fzWD2TfcnYaP5rB7JvuXqjnbVUkFS0FrZo2yAHiARlRWr9SU+lbR+E6yGWWHrWRFsWNrLjjO9DmlJ9ho/msHsm+5Ow0fzWD2TfctaxXT8MW9tZ2Ksow57miKsiMcmAcB2yeAPEJqG80un7PVXWvL+z07Np2w3LjvwAB6SEXmls9ho/msHsm+5Ow0fzWD2TfcoGw6tbeb3U2kW2ppqikiZLUdc9mGB4BZjZJzkH1YVm5InNLX7DR/NYPZN9ydho/msHsm+5Vyi1xT1up6mw09ruMk1NUdRNUMi2oY9xO05w80bsb+9Wrki80tfsNH81g9k33L72Gj+aweyb7lWbDcmVGv9R0Dauve6ljhLoJi3qI9poP4vG/fzyrchzS1+w0fzWD2TfcnYaP5rB7JvuVMvHSdbrRWXWCotte9lrnjhqZo2sLG7fA7zn/ADV6ByE0nNLB2Gj+aweyb7k7DR/NYPZN9yjtR6hp7C2jbLBNUVFdUNp6aGLGXvPiSABjmVj0pqWLU0NVNT0ssEdNOad/WuaXdY3z24aTjG705ReaUr2Gj+aweyb7k7DR/NYPZN9y2EQ5pa/YaP5rB7JvuTsNH81g9k33LNI8MYXOIDQMkngAqjY+kK13m50tHDT1UUdcZRQ1Mgb1dSY/Pxg5bwONoDKJzStHYaP5rB7JvuTsNH81g9k33LYRF5pa/YaP5rB7JvuXzsNH81g9k33LZXM77qG4ac13fu01c0lvfY31tJC9/kslYAMN7skftQ5pdE7DR/NYPZN9ydhpPmsHsm+5Q+gWV7dH2p92qJqitmgE0skxy7L/ACsH0AgepWBE5peY2MjYGRta1o4BowAvSIiPjjhpPcFo2cf7O897ystzkMdHIRzwFko4xFTRsHIb0GZeHMBXtEGq+nBWu+jB5BSS+YCCJdQDuC+ChA5fsUvsr5soIWsZ2SlknEEsxYM9XCAXY5kAnfjuG/uyqHX9JVlpXNDpYnMeMtexspB7wfI3Ecwd4XVS1c76ROjmC/NmuNpbHFcXDMsTjiOqx+V+S/ucPWgrdT0q2hhjLMzNc8B4ja8Oa3v8poBx3ZVmdqG3i1suTJnSUbxntEbC9jB3uA8oDvwDjnhfny522a31EsU0ckbonbEkcrcPid3OHLwPA8lv6X1PXadqS6A9ZSvOZqdx3O8R3H/ooOyS60oIyAamncCMtc3rXBw7wQzBCwt6QLfDWQslwaaTO3URh+ITy2g5oOPEZwqfU0FLcqJ1200OupnEmot7cB8bubmDk783geShNxa2SN22w8HY4HmCOR8CufJe9J/D2+C4ThOLpy801u7nXappLWyB80jY4ZgNiplz1JJ4AvbnHpIA8Vti+1TmgiOj2TwImkIP/sXFrFfpbTG6jqI+12mUFslKQHbAPEtHMd7fq7lO0dY7TkLKq3SPuGmpDkNYdqSjHeObmjfkcQsM98s4+bBrf2lw5eFnh8vJnjX5XpmqqSkvLKG700dMKggU1XtF8Ur+bCSBsu7s8eStsNU07hgcsKhubQXq2bLhFV0VQzfvy1wUfSXSt0pKyC4ySVVmJDYqw75KXubL3t/P5c+9cvBfqUZp+nljluxzcNyf5V6w6u14K9KIoK5k0bXMe1zSAQWnIIUox4cBheq5XtEREEREBERBXdZaUt+qKFsNbC18kR2onA7JB7sjfhcHvVlt9lr30dfYJWPaTsu7dJsvHeCv00oXUumrfqGkMFbCC4eZIOLT3grmy47b5q+NurhsmOtv9Wu4fnAtseMiyP8A7fJ7lOaOZbHXSZtJbTTPFOcydpfJu22ZGDu5/sW1qjo/u9lc58EbqymzudGPLA8Rz9S0NFgtula3e2RtKeI3tPWR8lz5Jicc9Z8vYvg4Wcc3xwkrrdnXmtfRUUT4pIY5qabrXB+1l4ZmPBAce8nc3aGVn/g1VzCUy1shmmjEb29Z5zRndjZwBvPAfKPerJ+DKaOAzzCNjQ8yGaV+GtOd3hx/6ytuip6u6v6u1skig4OrHsw5w/MB4DxPqC5aWvfVcMdHkzqOtpaNpoHROdRUrQKkn/aJWcIhyA/OI4D5I9S6HZLWyhp2AMDcABrccAvllsdNaoGsjYMjf6+/xKll6eDBGKPzLmvfmkREXQwFXtd2CfUun3W6lmjhkM8Um3JnGGODuXoVhRBSaXQYoukc6po5omU8sDhPT4O0ZXDBcOWDgE+OVdkRBzzV+gbper3dq6guNJDFcre2kkZNE5zhsuB3EHw47/QrtZaN9us9DRSOa59NTxxOc3gS1oGR9S3UQVzpC07PqrSlXZ6WeOCWd0ZEkoOyNl4dy9Cn6eMxQRRkgljA0keAWREEZqi2SXnTlytkMjI5KumfC17+DS4YycKraU0HV2jUNNc7jX09Q2328W+jZDEWExgk7T8k+VvI3bvQr4iAua6u6O7rebtfqqgudHDBd6aGJ8c0Ti5pjLeBB/N7jx9a6UiDXt8DqWgpqd7g50ULGEjgSAAoLpB05Uap0/8Ag2knigk7RHLty5xhpzjcrKiDyxuyxo5gAKu9IkNZVaPuVLb4ZZp54xFsxMa8hpIBOyeIxncN/crIiDnPRzBd6K81dPJQQfg2Sna51b+D30kjpRuDMOJLgBnfwC6NyTCIKzpjTdRZtQajuU88Ukd1qGSxsZnLAARg59KsyIgq9m0zUW/W9/v8lRE+C5shbHE0HaZsNAOeXJWhEQcy1F0a3C7fwp6qvpWfhmop5YtoO/FiPOQ7dz8F00DACIgovSnS19bS2uCip5nQtq+tqJmUvaGxBoy3aYPLOXHds9xyVtdGzLnBbaunuFBT0tPFUHskkNKacztIyXOjJJBz38VcMBEBERB4nibPDJE/zJGlrvQRhc80d0ayadu9NNJJa5qajdI6GZtGRVSbWdnbeTgbOeQ3royIChqikvbtT0tXDcImWZkJbNSFnlvfvw4HHiOfJTKICovSPoObV9ZbKinq46cU+1HUB21mWJxaS0Y9B+tXpEHmNjY2NYwANaMADkFo36C41NoqYbNVMpK9zR1M8jdprDkcRg8sqQRBrW2Opht9NHXzNmqmxNE0rRgPfjeR61soiDDVwdogfHnGeHpWtTVjo3NgqxsPG4O5Fb6xVNPHURlkg9BHEIMqKOhmfRSCCpOYzuY9SIO7KAiIgIiIC8luV6WrWVjafyANuU+a1BU9e6Jt+o6fr3FlNcWM2Y6nZztD8h4+U37OS/O2o7JVWKufS10Rp5R/RuOQQeDmH5TT38uBX6vhonSO66sO08/I5BYLrZLfcmtFdQ01QGeYJYg7Z9GUH5Pst4rLNWiqoJdl3B7CfJeO4hX2BtHquCS42PYgubQO10Mh8mb0+Pc8etdTqdHWXlZ6Eeinb7liptMW6lnE1Nb6aGRu4PjhaCPWApMbZVtNZ3E9XE55IopXMkd1MrHbMkMx2Xxu7iP8xuK2LTfHWioMtLNG+J5/HUzpBsy+I7nePPmu0Vem7fWydbV0NNPJjG3JEHHHdkhaUmkLQOFpov7O33LVXDFbbrL1Mv6rbPi+nlpE/lSbbM6miN50j/tVA9xNXbA7BaeZYPku/N4HkrLTalsVdSiT8IUwY9uHRzvDXDvBaVL0On6Shc51HRwQOcMOMUYbn6gvFTpa2TyPlmttK+R5y57oWkk+O5cvF/p2LiZi09J+8OHFxFsca94VanvdFpabrLbcqaqs5OZaJs7S+m73Rb97e9n1dy6dZbtT3GkiqqSZs0ErcskYcgqojSlqa7daqL+zt9ynrJb4LfGY6OmigjJ2i2JgaM9+5deGlsdIra22q9otO4jS1RuyAva1qbzVshbWAiIgIiICIiDzJG2Rpa9oc08QQoGv0pQ1Er56cMhqHM2OsMYfuyD694CsCLXfFS/7oZVvavtKtUejaNkzai4TzV8zPNM3mt9DRuHqCsUUMcTQ2NjWtHIBe0WdaxWNVjTGZ37iIioIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgxzwsnjLJBkH9i0qWV1LN2Wd27+jceYUisVRTx1DNmQZ7iOIQZNpucbQz3ZX1R5tcQb+Le9snJ+V8dFX7Oy+oYxg4vzvVEiihXTdknYWVTph8sZytua4s6pop/Llfua0jh6VBkravqSIohtTO4NHJfKKk6omWU7UzuJPJfaKkMWZJTtTO3k9y20BfCMr6iDE+IHksZphnmtlEGt2dvcV5dSg8ltog0xSNHJDStPJbiII91E0ngvTKQN4BbyIMcbNkcFkREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEQ8FHTVL6qQwUnm/Kk9yDJU1jjJ1FKNuTmeTV56ivxntTc92P8ARfOsp7eBEA58hGTgbyskNwikeGEOY4nADgqMfUV7z5dS1o/NH+i+i2tcczyySHx3Lf3AZyMBR89TJUyGCj3/AJUnIIPEzooHdRRRNdOd2cZwtiio2042nHalPF3uXulpWUzMN3uPFx5rYUBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREHxw2mkd4wo6lc6jm7LKPJc7LHjmpJR1Se010ULP6I7TndyD7cIXMJq4ZNh7BvzzC1TVNqKhksxDGRDOObitmpLqyr7O0kRR73kc/BbTaOnDtsQtyqNQ9fcDzip+fe5b0MLIYwyNuAP2rIAigIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiIMdRIIYXyH5I3KLppH09NJUBof1nygd7T4rZur8xshYfLkdwHcvU1A2Rpa15aHAeSOGRwKD1bYeqpw473SeUSVtrRo55Wy9mqANto3OHMLeQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBERAREQEREBalXVOicIom7czuA7ltqOnjqIa108MQl224Hggxkmnm62pPW1LvMY35KyiOvqP4yQQN7m8Vko6V7JDPUO2pXd3yVuKjWpaNkDzIXGSQjG05bKIoCIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIgIiICIiAiIg//Z"
          style={{height:32,objectFit:"contain"}} onError={e=>e.target.style.display="none"} alt="PCN"/>
      </div>
      <div style={{padding:"24px 18px",maxWidth:600,margin:"0 auto"}}>
        <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:8}}>
          <span style={{fontSize:28}}>{viewNews.icon}</span>
          {viewNews.pinned&&<span style={{background:C.red,color:"#fff",fontSize:9,fontWeight:800,padding:"2px 8px",borderRadius:4}}>NEU</span>}
        </div>
        <h1 style={{fontFamily:"'Inter',sans-serif",fontSize:26,fontWeight:900,color:C.white,lineHeight:1.2,marginBottom:8}}>{viewNews.title}</h1>
        <div style={{fontSize:13,color:C.muted,marginBottom:24}}>
          {viewNews.author&&<span>{viewNews.author} · </span>}{fmtDate(viewNews.date)}
        </div>
        <div style={{fontSize:14,color:"#ccc",lineHeight:1.9,whiteSpace:"pre-wrap",marginBottom:32}}>
          {viewNews.body}
        </div>
        <div style={{display:"flex",gap:10,paddingTop:16,borderTop:`1px solid ${C.border}`}}>
          {(()=>{
            const alreadyR = dbPointEvents.some(e=>e.eventType==="news_read"&&e.refId===String(viewNews.id));
            return (
              <button onClick={()=>{markNewsRead(viewNews.id);setViewNews(null);}}
                style={{flex:1,background:alreadyR?C.card:`${C.green}18`,
                  border:`1px solid ${alreadyR?C.border:C.green+"44"}`,
                  borderRadius:10,padding:"12px",color:alreadyR?C.muted:C.green,
                  fontSize:15,fontWeight:700,cursor:"pointer",fontFamily:"'Inter',sans-serif",
                  display:"flex",alignItems:"center",justifyContent:"center",gap:6}}>
                {alreadyR?"✓ Gelesen":`✓ Gelesen · +${POINTS.news_read} 🏆`}
              </button>
            );
          })()}
          <button onClick={()=>setNewsState(p=>({...p,[viewNews.id]:p[viewNews.id]==="remind"?undefined:"remind"}))}
            style={{flex:1,background:newsState[viewNews.id]==="remind"?`${C.amber}22`:C.card,
              border:`1px solid ${newsState[viewNews.id]==="remind"?C.amber+"44":C.border}`,
              borderRadius:10,padding:"12px",color:newsState[viewNews.id]==="remind"?C.amber:C.muted,
              fontSize:15,fontWeight:700,cursor:"pointer",fontFamily:"'Inter',sans-serif"}}>
            🔔 {newsState[viewNews.id]==="remind"?"Erinnerung aktiv":"Erinnern"}
          </button>
        </div>
      </div>

    </div>
  );

  // Navigation: unten (Handy) bzw. als Seitenleiste links (Desktop, per CSS).
  // In der Fahrzeugakte nur auf dem Desktop sichtbar ("desk-only").
  const renderTabBar = (extraClass) => (
      <div className={"tab-bar"+(extraClass?" "+extraClass:"")}>
        <div className="tab-brand">PCN · QAR.Gallery</div>
        {/* Scan button — only for members */}
        {!isGuest&&(
          <button className="tab-btn" onClick={openScanner} style={{color:C.red}}>
            <span className="ico">📷</span>
            <span className="lbl">Scan</span>
          </button>
        )}
        {(isGuest
          ? [["messages","💬","Chats"]]
          : [["dashboard","🏠","Start"],["events","🏁","Events"],["community","❤️","Community"],["messages","💬","Chats"],["profile","👤","Profil"]]
        ).map(([id,icon,label])=>(
          <button key={id} className={`tab-btn ${tab===id?"on":""}`} onClick={()=>{ setScreen("app"); setTab(id); }}>
            {id==="messages"&&unreadCount>0&&<div className="badge">{unreadCount}</div>}
            {id==="dashboard"&&unreadNews>0&&<div className="badge">{unreadNews}</div>}
            <span className="ico">{icon}</span>
            <span className="lbl">{label}</span>
          </button>
        ))}
        {/* Guest: back to public vehicle page */}
        {isGuest&&publicV&&(
          <button className="tab-btn" onClick={()=>setScreen("public")}>
            <span className="ico">🚗</span>
            <span className="lbl">Fahrzeugakte</span>
          </button>
        )}
        {/* Guest: upgrade prompt */}
        {isGuest&&(
          <button className="tab-btn" onClick={()=>{setScreen("splash");setLoginForm(p=>({...p,mode:"register"}));}}>
            <span className="ico">🔓</span>
            <span className="lbl">Mitglied</span>
          </button>
        )}
      </div>
  );

  if(screen==="vehicle"&&viewV) {
    const v=viewV;
    const vLog=logbook[v.id]||[];
    const vListings=listings[v.id]||[];
    const vParts=Object.values(participants).flat().filter(p=>p.vehicleId===v.id);
    const vHist=eventHistory.filter(h=>h.vehicleId===v.id).sort((a,b)=>new Date(b.date)-new Date(a.date));
    const isOwn = v.owner===me?.email || v.userId===me?.id || v.userId===me?.email;
    const tuevParts=(v.tuev_faelligkeit||"").split("/");
    const tuevDate=tuevParts.length===2?new Date(parseInt(tuevParts[1]),parseInt(tuevParts[0])-1,1):null;
    const tuevDays=tuevDate?Math.ceil((tuevDate-new Date())/86400000):null;
    const tuevColor=!tuevDays?C.muted:tuevDays<0?C.red:tuevDays<90?C.amber:C.green;
    const kz=fmtKz(v.kennzeichen,v.baujahr);
    const priv=v.privacy||DEF_PRIVACY;
    // Desktop: Galerie, Termine, Kontakt in der linken Spalte (Fahrzeuginfos), rechts nur die Reiter.
    // Am Handy bleiben sie an ihrer bisherigen Stelle — daher als Variablen, an zwei Orten eingesetzt.
    const vGallery = (
        <div className="veh-gallery" style={{position:"relative"}}>
          {(()=>{
            const imgs=getImages(v);
            const cur=Math.min(gallerySwipe[v.id]||0, Math.max(0,imgs.length-1));
            const goTo=i=>setGallerySwipe(p=>({...p,[v.id]:Math.max(0,Math.min(imgs.length-1,i))}));
            let touchX=0;
            if(imgs.length===0) return isOwn?(
              <label style={{height:260,background:"#111",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:10,cursor:"pointer"}}>
                <input type="file" accept="image/*" multiple style={{display:"none"}} onChange={e=>handleMultiImageUpload(e.target.files,urls=>addImageToVehicle(v.id,urls))}/>
                <span style={{fontSize:44}}>📷</span>
                <span style={{fontSize:15,fontWeight:700,color:"#fff"}}>Erstes Foto hinzufügen</span>
              </label>
            ):(<div style={{height:220,background:"#111",display:"flex",alignItems:"center",justifyContent:"center",color:"#333",fontSize:40}}>📷</div>);
            return (
              <div>
                {/* Hero image */}
                <div className="veh-hero" style={{height:280,position:"relative",overflow:"hidden",background:"#111"}}
                  onTouchStart={e=>{touchX=e.touches[0].clientX;}}
                  onTouchEnd={e=>{const dx=e.changedTouches[0].clientX-touchX;if(Math.abs(dx)>40)goTo(cur+(dx<0?1:-1));}}>
                  <img src={imgs[cur]} alt="" draggable={false}
                    style={{width:"100%",height:"100%",objectFit:"cover",cursor:"zoom-in",userSelect:"none"}}
                    onClick={()=>setLightbox({images:imgs,index:cur})}
                    onError={e=>e.target.style.display="none"}/>
                  <div style={{position:"absolute",inset:0,background:"linear-gradient(to bottom,rgba(0,0,0,.45) 0%,transparent 40%,transparent 55%,rgba(0,0,0,.7) 100%)",pointerEvents:"none"}}/>
                  {imgs.length>1&&(<>
                    <div style={{position:"absolute",bottom:14,left:0,right:0,display:"flex",justifyContent:"center",gap:6,zIndex:3}}>
                      {imgs.map((_,i)=>(
                        <div key={i} onClick={e=>{e.stopPropagation();goTo(i);}}
                          style={{width:i===cur?20:7,height:7,borderRadius:99,background:i===cur?"#fff":"rgba(255,255,255,.4)",transition:"all .2s",cursor:"pointer"}}/>
                      ))}
                    </div>
                    <div style={{position:"absolute",bottom:14,right:14,background:"rgba(0,0,0,.6)",borderRadius:8,padding:"3px 9px",fontSize:13,fontWeight:700,color:"rgba(255,255,255,.9)",zIndex:3}}>
                      {cur+1}/{imgs.length}
                    </div>
                  </>)}
                </div>
                {/* Thumbnail strip — direkt unter Hero, scrollbar */}
                {imgs.length>=1&&(
                  <div style={{padding:"8px 10px",background:"#0a0a0a"}}>
                    <div style={{display:"flex",gap:6,overflowX:"auto",scrollbarWidth:"none",WebkitOverflowScrolling:"touch",marginBottom:isOwn?8:0,
                      maskImage:imgs.length>3?"linear-gradient(90deg,#000 88%,transparent)":"none",
                      WebkitMaskImage:imgs.length>3?"linear-gradient(90deg,#000 88%,transparent)":"none"}}>
                      {imgs.map((img,i)=>(
                        <div key={i} style={{position:"relative",flexShrink:0}}>
                          <img src={img} alt="" onClick={()=>{goTo(i);setLightbox({images:imgs,index:i});}}
                            className="veh-thumb" style={{width:90,height:64,objectFit:"cover",borderRadius:8,cursor:"pointer",display:"block",
                              border:`2.5px solid ${i===cur?C.blue:"transparent"}`,
                              opacity:i===cur?1:0.7,transition:"all .15s"}}
                            onError={e=>e.target.style.display="none"}/>
                          {i===0&&<div style={{position:"absolute",top:2,left:2,fontSize:12,background:"rgba(0,0,0,.6)",borderRadius:4,padding:"1px 4px"}}>👑</div>}
                        </div>
                      ))}
                    </div>
                    {/* Bearbeiten (Titelbild setzen, löschen, hinzufügen) passiert bewusst
                        NICHT direkt in dieser Ansichts-Galerie, sondern in einem eigenen,
                        klar getrennten Bildschirm — siehe screen==="photos". */}
                    {isOwn&&(
                      <button onClick={()=>{setPhotoManagerVehicle(v.id);setScreen("photos");}}
                        style={{width:"100%",background:"none",border:`1px solid ${C.border}`,borderRadius:8,
                          padding:"8px",color:C.muted,fontSize:14,fontWeight:700,cursor:"pointer",
                          fontFamily:"'Inter',sans-serif",display:"flex",alignItems:"center",justifyContent:"center",gap:6}}>
                        ✏️ Fotos verwalten
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })()}
          {/* Zurück-Button: einheitlich schwebend oben links (siehe BackButton im Akte-Bildschirm) */}
          {!isOwn&&(
            <div style={{position:"absolute",top:16,right:14,zIndex:5}}>
              <button onClick={()=>{setPublicV({...v,privacy:priv});setScreen("public");loadStatusFor(v.id);}}
                style={{background:"rgba(0,0,0,.6)",backdropFilter:"blur(8px)",border:"1px solid rgba(255,255,255,.2)",borderRadius:10,padding:"8px 12px",color:"#fff",cursor:"pointer",fontSize:14,fontWeight:700,fontFamily:"'Inter',sans-serif"}}>
                👁 Ansicht
              </button>
            </div>
          )}
        </div>
    );
    const vTermine = ((()=>{
            const vRems = myReminders.filter(r=>r.vehicleId===v.id||r.vehicle_id===v.id);
            if(vRems.length===0) return null;
            return (
              <div style={{marginBottom:14}}>
                <div style={{fontSize:18,fontWeight:800,color:C.white,letterSpacing:.2,paddingBottom:8,borderBottom:`1px solid ${C.gold}66`,marginBottom:16,lineHeight:1.3,display:"block"}}>🔔 Termine & Erinnerungen</div>
                {vRems.map(r=>{
                  const days=daysUntil(r.date);
                  const overdue=days<0, urgent=days<=7;
                  return (
                    <div key={r.id} style={{background:C.card,border:`1.5px solid ${overdue?C.red+"55":urgent?C.amber+"44":C.border}`,borderRadius:10,padding:"11px 13px",marginBottom:6,display:"flex",gap:10,alignItems:"center"}}>
                      <div style={{flex:1}}>
                        <div style={{fontWeight:700,fontSize:14,color:overdue?C.red:urgent?C.amber:C.white}}>{r.title}</div>
                        <div style={{fontSize:13,color:overdue?C.red:urgent?C.amber:C.muted,marginTop:2}}>
                          {overdue?"⚠️ Überfällig":days===0?"📅 Heute":days===1?"📅 Morgen":`📅 In ${days} Tagen`} · {fmtDate(r.date)}
                        </div>
                      </div>
                      {r.title.toLowerCase().includes("tüv")&&(
                        <button onClick={()=>{
                          const ds=r.date?r.date.replace(/-/g,""):"";
                          const t=encodeURIComponent(`TÜV ${v.hersteller} ${v.modell}`);
                          window.open(`https://calendar.google.com/calendar/render?action=TEMPLATE&text=${t}&dates=${ds}/${ds}`,"_blank");
                        }} style={{background:`${C.amber}22`,border:`1px solid ${C.amber}44`,borderRadius:7,padding:"5px 9px",color:C.amber,fontSize:12,fontWeight:700,cursor:"pointer",fontFamily:"'Inter',sans-serif",flexShrink:0}}>
                          📅 Eintragen
                        </button>
                      )}
                      <button onClick={async()=>{const DB=window.PCN_DB;if(DB)await DB.reminders.done(me.id,r.id);setReminders(p=>p.map(x=>x.id===r.id?{...x,done:true}:x));toast_("Erledigt ✓");}}
                        style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:7,padding:"6px 10px",color:C.muted,fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:"'Inter',sans-serif",flexShrink:0}}>✓</button>
                    </div>
                  );
                })}
                {isOwn&&<button className="btn sm ghost" style={{marginTop:4}} onClick={()=>{setRemForm({vehicleId:v.id,title:"",date:""});setShowAddRem(true);}}>+ Erinnerung</button>}
              </div>
            );
          })());
    const vKontakt = (isOwn&&(
            <div style={{marginBottom:16}}>
              <div style={{fontSize:18,fontWeight:800,color:C.white,letterSpacing:.2,paddingBottom:8,borderBottom:`1px solid ${C.gold}66`,marginBottom:16,lineHeight:1.3,display:"block"}}>📞 Kontakt</div>
              <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,overflow:"hidden"}}>
                <div style={{padding:"12px 14px",display:"flex",gap:10,alignItems:"center"}}>
                  <input className="inp" placeholder="Telefonnummer (aus Profil übernehmen)" type="tel"
                    value={viewV.phone||me?.phone||""}
                    onChange={e=>{
                      const val=e.target.value;
                      const updated={...viewV,phone:val};
                      setViewV(updated);
                      setVehicles(prev=>({...prev,[viewV.id]:updated}));
                      clearTimeout(window._phoneSaveTimer);
                      window._phoneSaveTimer=setTimeout(async()=>{
                        const DB=window.PCN_DB; if(DB) await DB.vehicles.save(updated);
                      }, 800);
                    }}
                    style={{flex:1,fontSize:14,border:"none",background:"transparent",padding:0}}/>
                  {!viewV.phone&&me?.phone&&(
                    <button onClick={()=>{
                      const updated={...viewV,phone:me.phone};
                      setViewV(updated);
                      setVehicles(prev=>({...prev,[viewV.id]:updated}));
                      const DB=window.PCN_DB; if(DB) DB.vehicles.save(updated);
                      toast_("Aus Profil übernommen ✓");
                    }} style={{background:C.red,border:"none",borderRadius:7,padding:"5px 10px",color:"#fff",fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:"'Inter',sans-serif",flexShrink:0}}>
                      Übernehmen
                    </button>
                  )}
                </div>
                <div style={{borderTop:`1px solid ${C.border}`,padding:"11px 14px",display:"flex",alignItems:"center",justifyContent:"space-between"}}>
                  <div>
                    <div style={{fontSize:14,fontWeight:600,color:priv.pub_phone?C.green:C.white}}>
                      {priv.pub_phone?"🔓 Öffentlich sichtbar":"🔒 Nur privat"}
                    </div>
                    <div style={{fontSize:12,color:C.muted,marginTop:2}}>
                      {priv.pub_phone?"Besucher sehen Direktanruf-Button":"Nummer nicht im QR-Profil sichtbar"}
                    </div>
                  </div>
                  <button className={`tog ${priv.pub_phone?"on":"off"}`}
                    onClick={()=>togglePrivacy(v.id,"pub_phone")}/>
                </div>
              </div>
            </div>
          ));
    return (
      <div className="vh-screen app-shell" style={{background:"transparent",paddingBottom:"calc(96px + env(safe-area-inset-bottom, 0px))"}}>
        <style>{CSS}</style>
        {!isGuest&&renderTabBar("desk-only")}
        <BackButton floating shell={!isGuest} label={({dashboard:"Start",events:"Events",community:"Community",messages:"Chats",profile:"Profil"})[tab]||"Zurück"} onClick={()=>setScreen("app")}/>
        {VOICE_ENABLED&&!isGuest&&<VoiceControl onCommand={handleVoiceCommand} bottom={84} toast={toast_}/>}
        {bgTheme!=="none"&&BACKGROUND_THEMES[bgTheme]&&<div aria-hidden="true" style={{position:"fixed",inset:0,zIndex:-1,pointerEvents:"none",opacity:BACKGROUND_THEMES[bgTheme].opacity??.65,background:BACKGROUND_THEMES[bgTheme].css,backgroundSize:"cover",backgroundPosition:"center",backgroundRepeat:"no-repeat"}}/>}
        {toast&&<div className={`toast ${toast.type}`}>{toast.msg}</div>}
        {isOffline&&<div style={{position:"fixed",top:0,left:0,right:0,zIndex:999,background:C.red,color:"#fff",textAlign:"center",padding:"6px 12px",fontSize:14,fontWeight:700,fontFamily:"'Inter',sans-serif"}}>📡 Keine Verbindung — Änderungen werden gespeichert, sobald du wieder online bist</div>}
        {ScannerOverlay}
        {/* ── Photo Gallery — inline ── */}
        <div className="veh-mob-only">{vGallery}</div>

        {/* ── Vehicle detail content ── */}
        <div className="veh-grid" style={{padding:"16px",maxWidth:560,margin:"0 auto"}}>
          <div className="veh-col">
          <div className="veh-desk-only">{vGallery}</div>

          {/* ── Hinweis-Banner: offene Werkstatt-Anfrage ── */}
          {isOwn&&pendingWorkshopVehicleIds.has(v.id)&&(
            <button onClick={async()=>{
                const DB=window.PCN_DB; if(!DB) return;
                const {data} = await DB.workshopAccess.getPendingForOwner(me.id).catch(()=>({data:[]}));
                const req = (data||[]).find(r=>r.vehicleId===v.id);
                if(req){ setWorkshopDecisionScope("once"); setShowWorkshopDecision(req); }
              }}
              style={{width:"100%",display:"flex",alignItems:"center",gap:10,background:`${C.gold}18`,
                border:`1px solid ${C.gold}55`,borderRadius:12,padding:"12px 14px",marginBottom:14,cursor:"pointer",textAlign:"left"}}>
              <span style={{fontSize:20,flexShrink:0}}>🔧</span>
              <div style={{flex:1}}>
                <div style={{fontSize:14,fontWeight:700,color:C.white}}>Werkstatt-Anfrage wartet</div>
                <div style={{fontSize:12,color:C.muted}}>Antippen, um zu bestätigen oder abzulehnen</div>
              </div>
              <span style={{fontSize:18,color:C.gold}}>›</span>
            </button>
          )}

          {/* ── Eckdaten auf einen Blick — Approval-Rahmen zeigt Dokumentations-Vollstaendigkeit ── */}
          {(()=>{
            const seal = getVehicleSealStatus(v);
            const bannerColor = seal.earned ? "#c8a96e" : C.border;
            return (
          <div style={{marginBottom:14}}>
            <div style={{width:"100%",border:`2px solid ${bannerColor}`,borderBottom:"none",
                borderRadius:"14px 14px 0 0",background:seal.earned?"linear-gradient(135deg,#e8cd94,#c8a96e)":"#161618",
                padding:"10px 14px",display:"flex",alignItems:"center",justifyContent:"space-between",gap:10}}>
              <button onClick={()=>setShowSealDetail(v.id)}
                style={{background:"none",border:"none",padding:0,cursor:"pointer",
                  display:"flex",alignItems:"center",gap:6}}>
                <span style={{fontSize:13}}>{seal.earned?"✓":"○"}</span>
                <span style={{fontSize:11,fontWeight:800,letterSpacing:1.5,color:seal.earned?"#4a3a1f":C.muted}}>APPROVAL</span>
              </button>
              <button onClick={()=>setShowSealDetail(v.id)} title="Was bedeutet Approval?"
                style={{width:22,height:22,borderRadius:"50%",background:"#fff",border:"none",
                  flexShrink:0,cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",padding:0}}>
                <span style={{fontSize:12,fontWeight:900,color:seal.earned?"#4a3a1f":"#111",fontStyle:"italic",fontFamily:"Georgia,serif"}}>i</span>
              </button>
            </div>
            <div style={{background:C.card,border:`2px solid ${bannerColor}`,borderTop:"none",borderRadius:"0 0 14px 14px",padding:"14px"}}>
            <div style={{display:"flex",alignItems:"center",gap:8,minWidth:0,marginBottom:4}}>
              <div style={{fontFamily:"'Inter',sans-serif",fontSize:26,fontWeight:900,color:C.white,lineHeight:1.15}}>{v.hersteller} {v.modell}</div>
            </div>
            {isOwn&&(
              <button onClick={()=>openEditVehicle(v)}
                style={{background:"none",border:`1px solid ${C.border}`,borderRadius:7,padding:"4px 10px",
                  color:C.muted,cursor:"pointer",fontSize:12,fontWeight:600,
                  fontFamily:"'Inter',sans-serif",marginBottom:8}}>
                ✏️ Bearbeiten
              </button>
            )}
            <div style={{fontSize:14,color:C.muted,marginBottom:12}}>{v.baujahr} · {v.farbe} · {v.getriebe}</div>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:8,marginBottom:10}}>
              {[
                [v.tuev_faelligkeit||"–","TÜV",tuevColor],
                [(v.kilometerstand||"–")+" km","Kilometerstand",C.white],
                [["","Sehr gut","Gut","Befriend.","Ausreichend","Mangelhaft"][parseInt(v.zustand)]||"–","Zustand",C.gold],
              ].map(([val,label,color],i)=>(
                <div key={i} style={{background:C.black,borderRadius:8,padding:"9px 8px",textAlign:"center"}}>
                  <div style={{fontSize:14,fontWeight:700,color,marginBottom:2,lineHeight:1.2}}>{val}</div>
                  <div style={{fontSize:9,color:C.muted,letterSpacing:.2}}>{label}</div>
                </div>
              ))}
            </div>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
              {[
                ["🔑","Kennzeichen",v.kennzeichen||"–"],
                ["⛽","Kraftstoff",v.kraftstoff||"–"],
                ["💶","Marktwert",v.marktwert?(v.marktwert.toLocaleString?v.marktwert.toLocaleString("de-DE"):v.marktwert)+" €":"–"],
                ["🔩","FIN",v.fin?"••• "+v.fin.slice(-6):"–"],
              ].map(([icon,label,val])=>(
                <div key={label} style={{display:"flex",gap:8,alignItems:"center",padding:"6px 0",borderBottom:`1px solid ${C.border}`}}>
                  <span style={{fontSize:14,flexShrink:0}}>{icon}</span>
                  <div style={{minWidth:0}}>
                    <div style={{fontSize:12,color:C.muted}}>{label}</div>
                    <div style={{fontSize:15,fontWeight:600,color:C.white,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{val}</div>
                  </div>
                </div>
              ))}
            </div>
            {v.besonderheiten&&(
              <div style={{marginTop:10,padding:"8px 10px",background:C.black,borderRadius:8,fontSize:13,color:C.muted,lineHeight:1.5}}>
                ✨ {v.besonderheiten}
              </div>
            )}

            </div>
          </div>
            );
          })()}

          {/* ── QR-Code & Aktionen — eigener Block ── */}
          {isOwn&&(
            <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:14,padding:"14px",marginBottom:14}}>
              <div style={{fontSize:18,fontWeight:800,color:C.white,letterSpacing:.2,paddingBottom:8,borderBottom:`1px solid ${C.gold}66`,marginBottom:16,lineHeight:1.3,display:"block"}}>🔗 QR-Code & Aktionen</div>
              {(()=>{
                const slots = getActiveStatus(v.id)||[];
                if(!slots.length) return null;
                const priv = v.privacy||DEF_PRIVACY;
                const statusVisible = priv.pub_status!==false;
                const col = statusVisible ? C.green : C.red;
                return slots.map(s=>(
                  <div key={s.id} style={{background:`${col}18`,border:`1px solid ${col}44`,borderRadius:10,padding:"10px 13px",marginBottom:8,display:"flex",gap:10,alignItems:"center"}}>
                    <span style={{fontSize:20}}>{s.icon}</span>
                    <div style={{flex:1}}>
                      <div style={{fontSize:15,fontWeight:700,color:col}}>{s.text}</div>
                      <div style={{fontSize:12,color:C.muted,marginTop:1}}>
                        {s.expiresAt ? `Bis ${new Date(s.expiresAt).toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit"})} Uhr` : "Dauerhaft"}
                        {statusVisible ? " · 🔓 sichtbar für Besucher" : " · 🔒 für Besucher ausgeblendet"}
                      </div>
                      {s.lat!=null&&(
                        <a href={`https://maps.google.com/?q=${s.lat},${s.lng}`} target="_blank" rel="noopener noreferrer"
                          style={{fontSize:12,color:C.gold,textDecoration:"none",display:"block",marginTop:3}}>
                          📍 Nur für dich: Standort beim Setzen ansehen →
                        </a>
                      )}
                    </div>
                    <button onClick={()=>{clearStatus(v.id,s.id);toast_("Status gelöscht");}}
                      style={{background:"none",border:"none",color:"#ef4444",cursor:"pointer",fontSize:18,padding:"0 4px"}}>✕</button>
                  </div>
                ));
              })()}
              <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
                <button onClick={()=>setShowStatusPicker(v.id)}
                  style={{flex:1,background:`${C.amber}15`,border:`1.5px solid ${C.amber}44`,borderRadius:10,padding:"11px 12px",cursor:"pointer",display:"flex",alignItems:"center",gap:8,fontFamily:"'Inter',sans-serif"}}>
                  <span style={{fontSize:18}}>📍</span>
                  <div style={{textAlign:"left"}}>
                    <div style={{fontWeight:700,fontSize:15,color:C.white}}>Live-Status setzen</div>
                    <div style={{fontSize:12,color:(v.privacy||DEF_PRIVACY).pub_status!==false?C.green:C.red}}>
                      {(v.privacy||DEF_PRIVACY).pub_status!==false?"🔓 Sichtbar beim QR-Scan":"🔒 Für Besucher ausgeblendet"}
                    </div>
                  </div>
                </button>
                <button onClick={()=>setShowPrivacy(v.id)}
                  style={{flex:1,background:`${C.red}15`,border:`1.5px solid ${C.red}44`,borderRadius:10,padding:"11px 12px",cursor:"pointer",display:"flex",alignItems:"center",gap:8,fontFamily:"'Inter',sans-serif"}}>
                  <span style={{fontSize:18}}>🔒</span>
                  <div style={{textAlign:"left"}}>
                    <div style={{fontWeight:700,fontSize:15,color:C.white}}>QR-Sichtbarkeit</div>
                    <div style={{fontSize:12,color:C.muted}}>Einstellen was Besucher sehen</div>
                  </div>
                </button>
                {v.qarId&&(
                  <div style={{background:C.black,borderRadius:10,padding:"12px",width:"100%",
                    display:"flex",gap:14,alignItems:"center",border:`1px solid ${C.border}`,cursor:"pointer"}}
                    onClick={()=>setLightbox({images:["https://api.qrserver.com/v1/create-qr-code/?size=400x400&data=https://qar.gallery/pcn/?v="+v.qarId],index:0})}>
                    <div style={{background:"#fff",borderRadius:8,padding:6,flexShrink:0}}>
                      <QRCodeCanvas value={"https://qar.gallery/pcn/?v="+v.qarId} size={72}/>
                    </div>
                    <div style={{flex:1,minWidth:0}}>
                      <div style={{fontSize:15,color:C.muted,marginBottom:2,letterSpacing:.4}}>QAR-ID</div>
                      <div style={{fontFamily:"monospace",fontSize:15,fontWeight:700,color:C.white,letterSpacing:.4,marginBottom:4}}>{v.qarId}</div>
                      <div style={{fontSize:12,color:C.muted}}>Tippen zum Vergrößern · FIN wird niemals geteilt</div>
                    </div>
                    <span style={{fontSize:18,color:C.muted,flexShrink:0}}>⤢</span>
                  </div>
                )}
                <button onClick={()=>{setPublicV({...v,privacy:priv});setScreen("public");loadStatusFor(v.id);}}
                  style={{width:"100%",background:C.black,border:`1.5px solid ${C.border}`,borderRadius:10,padding:"10px 12px",cursor:"pointer",display:"flex",alignItems:"center",gap:8,fontFamily:"'Inter',sans-serif"}}>
                  <span style={{fontSize:18}}>👁</span>
                  <div style={{textAlign:"left"}}>
                    <div style={{fontWeight:700,fontSize:15,color:C.white}}>Vorschau öffentliche Akte</div>
                    <div style={{fontSize:12,color:C.muted}}>So sehen Besucher dein Fahrzeug beim QR-Scan</div>
                  </div>
                </button>
                <button onClick={()=>{setCheckInNoteInput(v.checkinNote||"");setShowCheckInNoteDialog(v.id);}}
                  style={{width:"100%",background:C.black,border:`1.5px solid ${C.border}`,borderRadius:10,padding:"10px 12px",marginTop:8,cursor:"pointer",display:"flex",alignItems:"center",gap:8,fontFamily:"'Inter',sans-serif"}}>
                  <span style={{fontSize:22,flexShrink:0,display:"flex",alignItems:"center",justifyContent:"center",width:24,height:24}}>🅿️</span>
                  <div style={{textAlign:"left"}}>
                    <div style={{fontWeight:700,fontSize:15,color:C.white}}>Standort merken</div>
                    <div style={{fontSize:12,color:C.muted}}>Aktuellen Parkplatz speichern — nur für dich sichtbar</div>
                  </div>
                </button>
                <button onClick={()=>{setShowTransferPanel(v.id);setPendingTransfer(null);loadPendingTransfer(v.id);}}
                  style={{width:"100%",background:C.black,border:`1.5px solid ${C.border}`,borderRadius:10,padding:"10px 12px",marginTop:8,cursor:"pointer",display:"flex",alignItems:"center",gap:8,fontFamily:"'Inter',sans-serif"}}>
                  <span style={{fontSize:18}}>🔑</span>
                  <div style={{textAlign:"left"}}>
                    <div style={{fontWeight:700,fontSize:15,color:C.white}}>Fahrzeug übertragen</div>
                    <div style={{fontSize:12,color:C.muted}}>Bei Verkauf — QAR-ID bleibt erhalten, wie eine FIN</div>
                  </div>
                </button>

                {/* ── Eigener Standort-Check-in ── */}
                {v.checkinLat!=null&&(
                  <div style={{marginTop:12,paddingTop:12,borderTop:`1px solid ${C.border}`}}>
                    <div style={{fontSize:13,fontWeight:700,color:C.muted,letterSpacing:.4,marginBottom:8}}>📍 Zuletzt geparkt</div>
                    <div style={{width:"100%",background:C.card,border:`1px solid ${C.border}`,borderRadius:12,overflow:"hidden"}}>
                      <div style={{height:120}}>
                        <SingleMarkerMap lat={v.checkinLat} lng={v.checkinLng}/>
                      </div>
                      <div style={{padding:"10px 12px"}}>
                        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                          <div>
                            <div style={{fontSize:14,fontWeight:700,color:C.white}}>
                              {v.checkinAt?new Date(v.checkinAt).toLocaleString("de-DE",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}):"?"} Uhr
                            </div>
                            <a href={`https://maps.google.com/?q=${v.checkinLat},${v.checkinLng}`} target="_blank" rel="noopener noreferrer"
                              style={{fontSize:13,color:C.gold,fontWeight:700,textDecoration:"none"}}>
                              In Maps öffnen →
                            </a>
                          </div>
                        <button onClick={async()=>{
                            const DB=window.PCN_DB;
                            if(!isDemo&&DB) await DB.vehicles.clearCheckIn(v.id,me.id);
                            setVehicles(prev=>({...prev,[v.id]:{...prev[v.id],checkinLat:null,checkinLng:null,checkinAt:null,checkinNote:""}}));
                            setViewV(prevV=>prevV?.id===v.id?{...prevV,checkinLat:null,checkinLng:null,checkinAt:null,checkinNote:""}:prevV);
                            toast_("Standort entfernt");
                          }}
                          style={{background:"none",border:`1px solid ${C.border}`,borderRadius:8,color:C.muted,fontSize:15,cursor:"pointer",padding:"6px 10px"}}>✕</button>
                        </div>
                        {v.checkinNote&&(
                          <div style={{fontSize:13,color:C.muted,marginTop:8,paddingTop:8,borderTop:`1px solid ${C.border}`,lineHeight:1.5}}>
                            📝 {v.checkinNote}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* ── Standort-Historie: nur für den Eigentümer, letzte 48h ── */}
                {(scanLocations[v.id]||[]).length>0&&(
                  <div style={{marginTop:12,paddingTop:12,borderTop:`1px solid ${C.border}`}}>
                    <div style={{fontSize:13,fontWeight:700,color:C.muted,letterSpacing:.4,marginBottom:2}}>📍 Zuletzt gescannt</div>
                    <div style={{fontSize:12,color:C.muted,marginBottom:8}}>Nur für dich sichtbar · automatisch nach 48h gelöscht</div>
                    {scanLocations[v.id].slice(0,5).map(s=>(
                      <div key={s.id} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"6px 0",fontSize:14}}>
                        <span style={{color:C.muted}}>{new Date(s.scannedAt).toLocaleString("de-DE",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"})} Uhr</span>
                        {s.hasLocation
                          ? <a href={`https://maps.google.com/?q=${s.lat},${s.lng}`} target="_blank" rel="noopener noreferrer"
                              style={{color:C.gold,fontWeight:700,textDecoration:"none"}}>Auf Karte ansehen →</a>
                          : <span style={{color:C.muted,fontSize:13}}>Standort nicht freigegeben</span>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="veh-desk-only">{vTermine}{vKontakt}</div>
          </div>
          <div className="veh-col veh-side">
          {/* ── Fahrzeugspezifische Termine & Erinnerungen ── */}
          <div className="veh-mob-only">{vTermine}</div>

          {/* ── ACCORDION SECTIONS ── */}
          {(()=>{
            const vInsurance = (DEMO_INSURANCE[v.id]||[]);
            const vGutachten = (DEMO_GUTACHTEN[v.id]||[]);
            const sections = [
              {
                id:"emergency", icon:"🆘", label:"Notfall-, Pannen- & Unfallhilfe", count:emergencyProfiles.length,
                alert: isOwn && (legalDraftFor(v.id) || (legalCases[v.id]||[]).some(c=>c.status==="error")),
                alertTitle: legalDraftFor(v.id) ? "Angefangene Unfallmeldung" : "Unfallmeldung noch nicht gesendet",
                content:(
                  <div>
                    {/* ── Pannenhilfe: schnell griffbereit im Ernstfall ── */}
                    <div style={{fontSize:12,fontWeight:700,color:C.white,letterSpacing:.2,marginTop:12,marginBottom:6}}>Pannenhilfe</div>
                    <div style={{display:"flex",gap:8}}>
                      <a href="tel:+498920204000" style={{flex:1,textDecoration:"none"}}>
                        <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:10,padding:"10px",textAlign:"center"}}>
                          <div style={{fontSize:14,fontWeight:700,color:C.white}}>📞 ADAC</div>
                          {me?.adacMemberNr&&<div style={{fontSize:9,color:C.muted,marginTop:2}}>Mitglied {me.adacMemberNr}</div>}
                        </div>
                      </a>
                      <a href="tel:+498009909909" style={{flex:1,textDecoration:"none"}}>
                        <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:10,padding:"10px",textAlign:"center"}}>
                          <div style={{fontSize:14,fontWeight:700,color:C.white}}>📞 AvD</div>
                          {me?.avdMemberNr&&<div style={{fontSize:9,color:C.muted,marginTop:2}}>Mitglied {me.avdMemberNr}</div>}
                        </div>
                      </a>
                    </div>
                    {!me?.adacMemberNr&&!me?.avdMemberNr&&(
                      <div style={{fontSize:12,color:C.muted,marginTop:6}}>
                        Pannenhilfe erreichst du auch ohne Mitgliedschaft — Mitgliedsnummer im Profil hinterlegen für schnelleren Ablauf.
                      </div>
                    )}

                    {/* ── Nach einem Unfall: rechtliche Ersteinschätzung (Drittservice) ── */}
                    {isOwn&&(
                      <div style={{marginTop:18,paddingTop:12,borderTop:`1px solid ${C.border}`}}>
                        <div style={{fontSize:12,fontWeight:700,color:C.white,letterSpacing:.2,marginBottom:6}}>Nach einem Unfall</div>
                        {legalDraft&&!legalCaseEdit&&(
                          <div style={{background:`${C.amber}14`,border:`1px solid ${C.amber}66`,borderRadius:10,padding:"10px 12px",marginBottom:8}}>
                            <div style={{fontSize:14,fontWeight:700,color:C.white}}>📝 Angefangene Unfallmeldung</div>
                            <div style={{fontSize:12,color:C.muted,marginTop:2}}>
                              Zuletzt gespeichert {legalDraft.savedAt?new Date(legalDraft.savedAt).toLocaleString("de-DE",{dateStyle:"short",timeStyle:"short"}):""}
                              {legalDraft.otherPartyLicensePlate?" · Gegner "+legalDraft.otherPartyLicensePlate:""}
                              {(legalDraft.photos||[]).filter(legalUserPhoto).length?" · "+(legalDraft.photos||[]).filter(legalUserPhoto).length+" Foto(s)":""}
                              {legalDraft.europeanReportData?" · Unfallbericht":""}
                            </div>
                            <div style={{display:"flex",gap:8,marginTop:8}}>
                              <button className="btn" style={{flex:2,padding:"8px 10px",fontSize:13}} onClick={()=>setLegalCaseEdit({...legalDraft,vehicleId:v.id})}>Fortsetzen</button>
                              <button className="btn ghost" style={{flex:1,padding:"8px 10px",fontSize:13}} onClick={()=>{ if(window.confirm("Entwurf verwerfen? Fotos, Angaben und Unterschriften darin gehen verloren.")) discardLegalDraft(); }}>Verwerfen</button>
                            </div>
                          </div>
                        )}
                        <button className="btn ghost" style={{width:"100%"}} onClick={()=>{
                          if(legalDraft && !window.confirm("Es gibt eine angefangene Unfallmeldung. Neu beginnen und den Entwurf ersetzen?")) return;
                          setLegalCaseEdit({vehicleId:v.id,affectedVehicleId:v.id,...legalCaseEmpty(),callbackPhone:me?.phone||""});
                        }}>
                          ⚖️ Rechtliche Ersteinschätzung
                        </button>
                        <div style={{fontSize:11,color:C.muted,marginTop:6,lineHeight:1.5}}>{LEGAL_CASE_PARTNER.disclosure}</div>
                        {(legalCases[v.id]||[]).map(c=>(
                          <div key={c.id} style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:10,padding:"10px 12px",marginTop:8}}>
                            <div style={{fontSize:14,fontWeight:700,color:C.white}}>
                              Unfall {c.accidentDate?new Date(c.accidentDate).toLocaleDateString("de-DE"):""}{c.accidentLocation?" · "+c.accidentLocation:""}
                            </div>
                            <div style={{fontSize:12,color:c.status==="error"?C.amber:C.muted,marginTop:2}}>{(c.photos||[]).filter(legalUserPhoto).length} Foto(s){c.europeanReportData?" · Unfallbericht":""} · {legalStatusText(c)}</div>
                            <div style={{display:"flex",gap:8,marginTop:8}}>
                              <button className="btn ghost" style={{flex:1,padding:"8px 10px",fontSize:13}} disabled={legalPdfBusy===c.id} onClick={()=>legalCasePdf(c,"download")}>
                                {legalPdfBusy===c.id?"…":"📄 PDF"}
                              </button>
                              <button className="btn ghost" style={{flex:1,padding:"8px 10px",fontSize:13}} disabled={legalPdfBusy===c.id} onClick={()=>legalCasePdf(c,"share")}>
                                📤 Teilen
                              </button>
                            </div>
                            {c.europeanReportData&&(
                              <button className="btn ghost" style={{width:"100%",padding:"8px 10px",fontSize:13,marginTop:6}} disabled={legalPdfBusy===c.id} onClick={()=>legalCasePdf(c,"eu")}>
                                📝 Unfallbericht (Exemplar für Unfallgegner)
                              </button>
                            )}
                            <div style={{display:"flex",gap:8,marginTop:6}}>
                              {c.status==="error"&&(
                                <button className="btn" style={{flex:1,padding:"8px 10px",fontSize:13}} disabled={legalSubmitBusy} onClick={()=>submitLegalCase(c)}>
                                  {legalSubmitBusy?"Sende…":"↻ Erneut senden"}
                                </button>
                              )}
                              <button onClick={()=>deleteLegalCase(c)}
                                style={{background:"none",border:"none",color:C.muted,fontSize:12,cursor:"pointer",textDecoration:"underline",padding:"4px 0",marginLeft:"auto"}}>
                                Fall löschen / Einwilligung widerrufen
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* ── Notfallprofile (ICE) ── */}
                    <div style={{marginTop:18,paddingTop:12,borderTop:`1px solid ${C.border}`}}>
                      <div style={{marginBottom:8}}>
                        <div style={{fontSize:12,fontWeight:700,color:C.white,letterSpacing:.2,marginBottom:6}}>Notfallprofile</div>
                        <div style={{display:"flex",justifyContent:"flex-end"}}>
                          <button onClick={()=>{loadEmergencyProfiles(v.id);setShowEmergencyEdit({vehicleId:v.id,name:"",accessCode:"",contacts:[{name:"",relationship:"",phone:""}]});}}
                            style={{background:"none",border:"none",color:C.gold,fontSize:14,fontWeight:700,cursor:"pointer"}}>+ Hinzufügen</button>
                        </div>
                      </div>
                      <div style={{fontSize:12,color:C.muted,marginBottom:8,lineHeight:1.5}}>
                        Für Ersthelfer im Ernstfall — Zugang nur mit 4-stelligem Code, den du hinter dem "Nur im Notfall abziehen"-Aufkleber im Fahrzeug notierst.
                      </div>
                      {emergencyProfiles.length===0&&(
                        <button onClick={()=>loadEmergencyProfiles(v.id)} style={{fontSize:13,color:C.muted,background:"none",border:"none",cursor:"pointer",textDecoration:"underline"}}>
                          Profile laden
                        </button>
                      )}
                      {emergencyProfiles.map(p=>(
                        <div key={p.id} onClick={()=>setShowEmergencyEdit({...p,vehicleId:v.id})}
                          style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:10,padding:"10px 12px",marginBottom:6,cursor:"pointer",display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                          <div>
                            <div style={{fontSize:15,fontWeight:700,color:C.white}}>{p.name}</div>
                            <div style={{fontSize:12,color:C.muted}}>Code: {p.accessCode} · {(p.contacts||[]).length} Kontakt(e)</div>
                          </div>
                          <span style={{fontSize:16,color:C.muted}}>›</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )
              },
              {
                id:"listings", icon:"💰", label:"Verkaufsbörse", count:vListings.length,
                action:isOwn?()=>{setShowAddListing(v.id);setListingForm({category:"auto",description:"",price:"",images:[],linkedVehicleId:v.id});}:null,
                actionLabel:"+ Angebot",
                content:(
                  <div>
                    {vListings.length===0
                      ?<div style={{padding:"16px",textAlign:"center",color:C.muted,fontSize:15}}>
                          Nichts inseriert — Fahrzeug, Felgen/Reifen oder Sonstiges anbieten
                        </div>
                      :vListings.map(l=>(
                        <div key={l.id} style={{padding:"12px 0",borderBottom:`1px solid ${C.border}`,display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:10}}>
                          {(l.images||[])[0]&&
                            <img src={l.images[0]} alt="" style={{width:48,height:48,objectFit:"cover",borderRadius:8,flexShrink:0}}/>}
                          <div style={{flex:1,minWidth:0}}>
                            <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}>
                              <span style={{fontWeight:700,fontSize:14,color:C.white}}>{LISTING_CATEGORY_LABELS[l.category]}</span>
                              {l.price!=null&&<span style={{fontSize:17,fontWeight:800,color:C.gold}}>{l.price} €</span>}
                            </div>
                            {l.description&&<div style={{fontSize:14,color:"#888",lineHeight:1.5,marginTop:3}}>{l.description}</div>}
                          </div>
                          {isOwn&&(
                            <div style={{display:"flex",gap:6,flexShrink:0}}>
                              <button onClick={()=>{
                                  setShowAddListing({vehicleId:v.id,editId:l.id});
                                  setListingForm({category:l.category,description:l.description||"",
                                    price:l.price!=null?String(l.price):"",images:l.images||[],
                                    linkedVehicleId:l.vehicleId||v.id});
                                }}
                                style={{background:"none",border:`1px solid ${C.border}`,borderRadius:6,padding:"4px 8px",color:C.muted,fontSize:13,cursor:"pointer"}}>✏️</button>
                              <button onClick={()=>removeListing(v.id,l.id)}
                                style={{background:"none",border:`1px solid ${C.border}`,borderRadius:6,padding:"4px 8px",color:C.red,fontSize:13,cursor:"pointer"}}>✕</button>
                            </div>
                          )}
                        </div>
                      ))
                    }
                    {isOwn&&(()=>{
                      const vWanted = visibleWantedAds().filter(a=>a.userId===me?.id&&a.vehicleId===v.id);
                      return (
                        <div style={{marginTop:12}}>
                          {vWanted.map(a=>renderWantedCard(a))}
                          <button onClick={()=>openWantedForm({vehicleId:v.id})}
                            style={{width:"100%",background:"none",border:`1.5px dashed ${C.border}`,borderRadius:10,padding:"10px",color:C.gold,fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:"'Inter',sans-serif"}}>
                            🔎 Ich suche etwas für dieses Fahrzeug
                          </button>
                        </div>
                      );
                    })()}
                  </div>
                )
              },
              {
                id:"logbook", icon:"📋", label:"Service & Dokumente", count:vLog.length+(vehicleDocuments[v.id]||[]).length+(isOwn?(legalCases[v.id]||[]).length:0),
                content:(
                  <div>
                    {/* ── Service-Logbuch ── */}
                    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginTop:12,marginBottom:6}}>
                      <div style={{fontSize:12,fontWeight:700,color:C.muted,letterSpacing:.2}}>Logbuch</div>
                      {isOwn&&<button onClick={()=>setShowAddLog(v.id)}
                        style={{background:"none",border:"none",color:C.gold,fontSize:13,fontWeight:700,cursor:"pointer"}}>+ Eintrag</button>}
                    </div>
                    {vLog.length===0
                      ?<div style={{padding:"12px 0",textAlign:"center",color:C.muted,fontSize:14}}>
                          Noch leer — 3 Einträge schalten KI-Marktwert frei
                        </div>
                      :vLog.map(e=>(
                        <div key={e.id} style={{padding:"12px 0",borderBottom:`1px solid ${C.border}`}}>
                          <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:3}}>
                            <div>
                              <span style={{fontWeight:700,fontSize:14,color:C.white}}>{e.type}</span>
                              {e.workshop&&<span style={{fontSize:13,color:C.muted,marginLeft:8}}>· {e.workshop}</span>}
                            </div>
                            <span style={{fontSize:13,color:C.muted,flexShrink:0}}>{fmtDate(e.date)}</span>
                          </div>
                          {e.km&&<div style={{fontSize:13,color:C.muted,marginBottom:2}}>{parseInt(e.km).toLocaleString("de-DE")} km</div>}
                          {e.notes&&<div style={{fontSize:14,color:"#888",lineHeight:1.5}}>{e.notes}</div>}
                        </div>
                      ))
                    }
                    {/* ── Dokumentenablage — unabhängig vom Scan-Ablauf, Dokumente
                         können ohne sofortige KI-Auswertung abgelegt werden. ── */}
                    {/* Belege sind privat: nur der Eigentümer sieht die Ablage (Server prüft das ebenfalls). */}
                    {isOwn&&<>
                    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginTop:18,marginBottom:6,paddingTop:12,borderTop:`1px solid ${C.border}`}}>
                      <div style={{fontSize:12,fontWeight:700,color:C.muted,letterSpacing:.2}}>Dokumente</div>
                      {isOwn&&<button onClick={()=>{loadVehicleDocuments(v.id);setShowDocArchive(v.id);}}
                        style={{background:"none",border:"none",color:C.gold,fontSize:13,fontWeight:700,cursor:"pointer"}}>+ Ablegen</button>}
                    </div>
                    {!vehicleDocuments[v.id]&&(
                      <button onClick={()=>loadVehicleDocuments(v.id)} style={{fontSize:13,color:C.muted,background:"none",border:"none",cursor:"pointer",textDecoration:"underline"}}>
                        Dokumente laden
                      </button>
                    )}
                    {(vehicleDocuments[v.id]||[]).length===0&&vehicleDocuments[v.id]&&(
                      <div style={{padding:"8px 0",color:C.muted,fontSize:14}}>Noch keine Dokumente abgelegt.</div>
                    )}
                    {(vehicleDocuments[v.id]||[]).map(doc=>(
                      <div key={doc.id} style={{background:C.black,border:`1px solid ${C.border}`,borderRadius:10,padding:"10px 12px",marginBottom:6,display:"flex",alignItems:"center",gap:10}}>
                        <img src={doc.image} alt="" onClick={()=>setLightbox({images:[doc.image],index:0})}
                          style={{width:44,height:44,borderRadius:8,objectFit:"cover",flexShrink:0,cursor:"pointer"}}/>
                        <div style={{flex:1,minWidth:0}}>
                          <div style={{fontSize:14,fontWeight:700,color:C.white}}>{doc.label||CATEGORY_LABELS[doc.category]||"Dokument"}</div>
                          <div style={{fontSize:12,color:doc.analyzedAt?C.green:C.muted}}>
                            {doc.analyzedAt?"✓ Ausgewertet":"Noch nicht ausgewertet"}
                          </div>
                        </div>
                        {!doc.analyzedAt&&(
                          <button onClick={()=>startRetroactiveAnalysis(doc)}
                            style={{background:"none",border:`1px solid ${C.gold}`,borderRadius:7,color:C.gold,fontSize:12,fontWeight:700,cursor:"pointer",padding:"5px 9px",flexShrink:0}}>
                            KI auslesen
                          </button>
                        )}
                        {isOwn&&<TrashBtn title="Dokument löschen" onClick={()=>deleteArchivedDocument(v.id,doc.id,doc.label||CATEGORY_LABELS[doc.category])}/>}
                      </div>
                    ))}
                    </>}
                    {/* ── Unfallakte — nur Verweis auf die gesperrt gespeicherten Fälle
                         (accident-report). Bewusst NICHT in vehicle_documents ablegen:
                         die Tabelle ist mit dem öffentlichen Schlüssel lesbar, Unfallmappen
                         enthalten Gesundheitsdaten, Gegner-Daten und Unterschriften. ── */}
                    {isOwn&&(legalCases[v.id]||[]).length>0&&(
                      <>
                        <div style={{fontSize:12,fontWeight:700,color:C.muted,letterSpacing:.2,marginTop:18,marginBottom:6,paddingTop:12,borderTop:`1px solid ${C.border}`}}>Unfallakte</div>
                        {[...legalCases[v.id]].sort((a,b)=>String(b.accidentDate||"").localeCompare(String(a.accidentDate||""))).map(c=>(
                          <div key={c.id} style={{background:C.black,border:`1px solid ${C.border}`,borderRadius:10,padding:"10px 12px",marginBottom:6}}>
                            <div style={{display:"flex",alignItems:"center",gap:10}}>
                              <div style={{width:44,height:44,borderRadius:8,background:C.card,display:"flex",alignItems:"center",justifyContent:"center",fontSize:20,flexShrink:0}}>🔒</div>
                              <div style={{flex:1,minWidth:0}}>
                                <div style={{fontSize:14,fontWeight:700,color:C.white}}>Unfallmappe {c.accidentDate?new Date(c.accidentDate).toLocaleDateString("de-DE"):""}</div>
                                <div style={{fontSize:12,color:C.muted,overflowWrap:"anywhere"}}>
                                  {[c.accidentLocation,c.otherPartyLicensePlate&&"Gegner "+c.otherPartyLicensePlate,c.europeanReportData&&"mit Unfallbericht"].filter(Boolean).join(" · ")||"Unfall"}
                                </div>
                              </div>
                            </div>
                            <div style={{display:"flex",gap:6,marginTop:8}}>
                              <button className="btn ghost" style={{flex:1,padding:"7px 8px",fontSize:12}} disabled={legalPdfBusy===c.id} onClick={()=>legalCasePdf(c,"download")}>{legalPdfBusy===c.id?"…":"📄 Unfallmappe"}</button>
                              {c.europeanReportData&&<button className="btn ghost" style={{flex:1,padding:"7px 8px",fontSize:12}} disabled={legalPdfBusy===c.id} onClick={()=>legalCasePdf(c,"eu-download")}>📝 Unfallbericht</button>}
                            </div>
                          </div>
                        ))}
                        <div style={{fontSize:11,color:C.muted,lineHeight:1.45}}>Gesperrt gespeichert, nur für dich sichtbar — auch bei geteilter Akte oder Werkstatt-Zugang nicht einsehbar. Verwalten unter „Notfall-, Pannen- & Unfallhilfe“.</div>
                      </>
                    )}
                    {/* ── Werkstatt-Zugänge — nur für den Eigentümer, nur wenn welche bestehen ── */}
                    {isOwn&&(workshopGrants[v.id]||[]).length>0&&(
                      <>
                        <div style={{fontSize:12,fontWeight:700,color:C.muted,letterSpacing:.2,marginTop:18,marginBottom:6,paddingTop:12,borderTop:`1px solid ${C.border}`}}>Werkstatt-Zugänge</div>
                        {workshopGrants[v.id].map(g=>(
                          <div key={g.id} style={{background:C.black,border:`1px solid ${C.border}`,borderRadius:10,padding:"10px 12px",marginBottom:6,display:"flex",alignItems:"center",gap:10}}>
                            <span style={{fontSize:18,flexShrink:0}}>🔧</span>
                            <div style={{flex:1,minWidth:0}}>
                              <div style={{fontSize:14,fontWeight:700,color:C.white}}>{g.workshopName}</div>
                              <div style={{fontSize:12,color:C.muted}}>{g.scope==="ongoing"?"Dauerhafter Zugang":"Einmaliger Zugang"}</div>
                            </div>
                            <button onClick={()=>revokeWorkshopGrant(g.id,v.id)}
                              style={{background:"none",border:`1px solid ${C.red}`,borderRadius:7,color:C.red,fontSize:12,fontWeight:700,cursor:"pointer",padding:"5px 9px",flexShrink:0}}>
                              Widerrufen
                            </button>
                          </div>
                        ))}
                      </>
                    )}
                  </div>
                )
              },
              ...(isOwn?[{
                id:"findings", icon:"🔍", label:"Mängel & Feststellungen",
                count:openFindingsOf(v.id),
                alert: isOwn && (openFindingsOf(v.id)>0 || briefingActionsOf(v.id)>0),
                alertTitle: [openFindingsOf(v.id)&&`${openFindingsOf(v.id)} offen`, briefingActionsOf(v.id)&&(briefingActionsOf(v.id)===1?"1 Werkstatt-Punkt wartet auf dich":`${briefingActionsOf(v.id)} Werkstatt-Punkte warten auf dich`)].filter(Boolean).join(" · "),
                content:(()=>{
                  const list=findings[v.id];
                  const open=(list||[]).filter(x=>x.status!=="behoben");
                  const fixed=(list||[]).filter(x=>x.status==="behoben");
                  const Item=({x})=>{
                    const cat=FINDING_CAT[x.category]||FINDING_CAT.sonstiges, st=FINDING_STATUS[x.status]||FINDING_STATUS.offen;
                    return (
                      <div onClick={()=>setFindingEdit({vehicleId:v.id,...findingEmpty(),...x,km:x.km??"",cost:x.cost??"",fixedAt:x.fixedAt||"",fixNote:x.fixNote||"",position:x.position||"",description:x.description||""})}
                        style={{background:C.black,border:`1px solid ${C.border}`,borderRadius:10,padding:"10px 12px",marginBottom:6,cursor:"pointer",display:"flex",gap:10,alignItems:"center"}}>
                        {x.photos?.[0]
                          ?<img src={x.photos[0]} alt="" style={{width:44,height:44,borderRadius:8,objectFit:"cover",flexShrink:0}}/>
                          :<div style={{width:44,height:44,borderRadius:8,background:C.card,display:"flex",alignItems:"center",justifyContent:"center",fontSize:20,flexShrink:0}}>{cat.icon}</div>}
                        <div style={{flex:1,minWidth:0}}>
                          <div style={{fontSize:14,fontWeight:700,color:C.white,overflowWrap:"anywhere"}}>{x.title}</div>
                          <div style={{fontSize:12,color:C.muted}}>{[cat.label,x.position,x.foundAt&&new Date(x.foundAt).toLocaleDateString("de-DE"),x.km&&Number(x.km).toLocaleString("de-DE")+" km",(x.videos||[]).length&&`🎥 ${x.videos.length}`].filter(Boolean).join(" · ")}</div>
                        </div>
                        <span style={{fontSize:11,fontWeight:700,color:st.color,border:`1px solid ${st.color}88`,borderRadius:99,padding:"2px 8px",flexShrink:0}}>{st.label}</span>
                        <TrashBtn title="Eintrag löschen" onClick={()=>deleteFinding(v.id,x.id,x.title)}/>
                      </div>
                    );
                  };
                  return (
                    <div>
                      <div style={{fontSize:13,color:C.muted,lineHeight:1.5,margin:"12px 0 10px"}}>Kratzer, Bordsteinschrammen, Reifen, Steinschläge … festhalten, mit Foto und Datum. Behobenes wandert auf Wunsch ins Logbuch. Nur für dich sichtbar.</div>
                      <button className="btn" style={{width:"100%",padding:"10px",fontSize:14,marginBottom:10}} onClick={()=>setFindingEdit({vehicleId:v.id,...findingEmpty(),km:v.kilometerstand||""})}>+ Mangel / Feststellung erfassen</button>
                      {!list&&<div style={{fontSize:13,color:C.muted}}>{isDemo?"Im Demo-Modus noch keine Einträge.":"Wird geladen …"}</div>}
                      {list&&open.length===0&&<div style={{fontSize:13,color:C.muted,marginBottom:6}}>Keine offenen Punkte 👍</div>}
                      {open.map(x=><Item key={x.id} x={x}/>)}
                      {open.length>0&&(
                        <button className="btn ghost" style={{width:"100%",padding:"10px",fontSize:14,margin:"6px 0 4px"}}
                          onClick={()=>setBriefingEdit({vehicleId:v.id,selected:open.map(x=>x.id),recipientLabel:"",message:"",phone:me?.phone||"",email:me?.email||"",preferred:"",includeFin:false})}>
                          🔧 Reparatur-Briefing an Werkstatt senden
                        </button>
                      )}
                      {(briefings[v.id]||[]).length>0&&(
                        <div style={{marginTop:10}}>
                          <div style={{fontSize:12,fontWeight:700,color:C.muted,marginBottom:6}}>Gesendete Briefings</div>
                          {briefings[v.id].map(bf=>{
                            const tok=briefingTokens()[bf.id];
                            const expired=new Date(bf.expiresAt)<new Date();
                            return (
                              <div key={bf.id} style={{background:C.black,border:`1px solid ${C.border}`,borderRadius:10,padding:"9px 12px",marginBottom:6,opacity:bf.revokedAt||expired?.55:1}}>
                                <div style={{fontSize:14,fontWeight:700,color:C.white}}>{bf.recipientLabel||"Werkstatt"} · {new Date(bf.createdAt).toLocaleDateString("de-DE")}</div>
                                <div style={{fontSize:12,color:C.muted,overflowWrap:"anywhere"}}>{bf.findingTitles.join(", ")}</div>
                                <div style={{fontSize:12,marginTop:2,color:bf.revokedAt||expired?C.muted:bf.firstViewedAt?C.green:C.amber}}>
                                  {bf.revokedAt?"Link zurückgezogen":expired?"Link abgelaufen":bf.firstViewedAt?`✓ Geöffnet${bf.viewCount>1?` (${bf.viewCount}×)`:""}, zuletzt ${new Date(bf.lastViewedAt).toLocaleString("de-DE",{dateStyle:"short",timeStyle:"short"})}`:"Noch nicht geöffnet"}
                                </div>
                                {bf.progress&&(bf.progress.approvalsOpen>0||bf.progress.unanswered>0)&&!bf.completedAt&&(
                                  <div style={{fontSize:12,marginTop:2,color:C.amber,fontWeight:700}}>
                                    {bf.progress.approvalsOpen>0&&`🟡 ${bf.progress.approvalsOpen} Freigabe-Anfrage${bf.progress.approvalsOpen>1?"n":""} der Werkstatt`}
                                    {bf.progress.approvalsOpen>0&&bf.progress.unanswered>0&&" · "}
                                    {bf.progress.unanswered>0&&`💬 ${bf.progress.unanswered} Rückfrage${bf.progress.unanswered>1?"n":""} wartet auf dich`}
                                  </div>
                                )}
                                {bf.progress&&(bf.progress.documented>0||bf.completedAt)&&(
                                  <div style={{fontSize:12,marginTop:2,color:bf.logbookTransferredAt?C.muted:bf.completedAt?C.green:C.white}}>
                                    {bf.logbookTransferredAt?"📋 Ins Logbuch übernommen":bf.completedAt?`🔧 Werkstatt hat dokumentiert (${bf.progress.done}/${bf.progress.total} erledigt)`:`🔧 In Arbeit: ${bf.progress.documented}/${bf.progress.total} dokumentiert`}
                                    {bf.progress.questions>0&&<span style={{color:C.amber}}> · ❓ {bf.progress.questions} Rückfrage{bf.progress.questions>1?"n":""}</span>}
                                    {bf.progress.extrasOpen>0&&<span style={{color:C.amber}}> · ➕ {bf.progress.extrasOpen} Hinweis{bf.progress.extrasOpen>1?"e":""} der Werkstatt</span>}
                                  </div>
                                )}
                                <div style={{display:"flex",gap:10,marginTop:4,flexWrap:"wrap"}}>
                                  <button onClick={()=>openBriefing(v.id,bf.id)} style={{background:"none",border:"none",color:C.gold,fontSize:12,fontWeight:700,cursor:"pointer",padding:0}}>Ansehen</button>
                                {!bf.revokedAt&&!expired&&(
                                  <>
                                    {tok&&<button onClick={()=>shareBriefingLink(briefingLink(bf.id,tok),bf.recipientLabel)} style={{background:"none",border:"none",color:C.gold,fontSize:12,fontWeight:700,cursor:"pointer",padding:0}}>Link erneut teilen</button>}
                                    <button onClick={()=>revokeBriefing(v.id,bf.id)} style={{background:"none",border:"none",color:C.muted,fontSize:12,textDecoration:"underline",cursor:"pointer",padding:0}}>Zurückziehen</button>
                                  </>
                                )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                      {fixed.length>0&&(
                        <>
                          <button onClick={()=>setShowFixedFindings(p=>!p)} style={{background:"none",border:"none",color:C.muted,fontSize:13,cursor:"pointer",padding:"6px 0",textDecoration:"underline"}}>
                            {showFixedFindings?"Behobene ausblenden":`Behobene anzeigen (${fixed.length})`}
                          </button>
                          {showFixedFindings&&fixed.map(x=><Item key={x.id} x={x}/>)}
                        </>
                      )}
                    </div>
                  );
                })()
              }]:[]),
              {
                id:"events", icon:"🏁", label:"Veranstaltungshistorie", count:vParts.length+vHist.length,
                content:(
                  <div>
                    {vParts.map(p=>{const ev=events[p.eventId];if(!ev)return null;return(
                      <div key={p.id} style={{display:"flex",gap:10,alignItems:"center",padding:"11px 0",borderBottom:`1px solid ${C.border}`,cursor:"pointer"}} onClick={()=>{setViewEv(ev);setScreen("event");}}>
                        <div style={{background:`${C.red}22`,border:`1px solid ${C.red}44`,borderRadius:6,padding:"3px 8px",fontWeight:800,fontSize:15,color:C.red,flexShrink:0}}>#{p.startNr}</div>
                        <div style={{flex:1}}>
                          <div style={{fontWeight:600,fontSize:14,color:C.white}}>{ev.name}</div>
                          <div style={{fontSize:13,color:C.muted}}>{fmtDate(ev.date)} · {p.class}</div>
                        </div>
                        <div style={{fontSize:13,color:C.amber,fontWeight:600,flexShrink:0}}>in {daysUntil(ev.date)} T. →</div>
                      </div>
                    );})}
                    {vHist.map(h=>(
                      <div key={h.id} style={{display:"flex",gap:10,alignItems:"center",padding:"11px 0",borderBottom:`1px solid ${C.border}`}}>
                        <div style={{background:`${C.gold}22`,border:`1px solid ${C.gold}44`,borderRadius:6,padding:"3px 8px",fontWeight:800,fontSize:15,color:C.gold,flexShrink:0}}>#{h.startNr}</div>
                        <div style={{flex:1}}>
                          <div style={{fontWeight:600,fontSize:14,color:C.white}}>{h.eventName}</div>
                          <div style={{fontSize:13,color:C.muted}}>{fmtDate(h.date)}{h.note?" · "+h.note:""}</div>
                        </div>
                        <div style={{fontSize:13,color:h.result==="Teilnahme"?C.muted:C.gold,fontWeight:700,flexShrink:0}}>{h.result}</div>
                      </div>
                    ))}
                    {vParts.length===0&&vHist.length===0&&(
                      <div style={{padding:"16px",textAlign:"center",color:C.muted,fontSize:15}}>Noch keine Veranstaltungsteilnahmen</div>
                    )}
                  </div>
                )
              },
              {
                id:"insurance", icon:"🛡️", label:"Versicherungen", count:vInsurance.length,
                content:(
                  <div>
                    {vInsurance.length===0
                      ?<div style={{padding:"16px",textAlign:"center",color:C.muted,fontSize:15}}>Noch keine Versicherungsdaten hinterlegt</div>
                      :vInsurance.map(ins=>(
                        <div key={ins.id} style={{padding:"12px 0",borderBottom:`1px solid ${C.border}`}}>
                          <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:4}}>
                            <div style={{fontWeight:700,fontSize:14,color:C.white}}>{ins.type}</div>
                            <span style={{background:ins.status==="aktiv"?`${C.green}22`:`${C.red}22`,color:ins.status==="aktiv"?C.green:C.red,fontSize:9,fontWeight:800,padding:"2px 7px",borderRadius:4,border:`1px solid ${ins.status==="aktiv"?C.green+"44":C.red+"44"}`}}>
                              {ins.status.toUpperCase()}
                            </span>
                          </div>
                          <div style={{fontSize:14,color:C.muted,marginBottom:2}}>{ins.provider} · Nr: {ins.nr}</div>
                          <div style={{fontSize:13,color:C.muted,marginBottom:4}}>Gültig: {fmtDate(ins.since)} – {fmtDate(ins.until)} · {ins.premium}</div>
                          {ins.note&&<div style={{fontSize:13,color:"#777",background:C.black,borderRadius:6,padding:"6px 8px"}}>{ins.note}</div>}
                        </div>
                      ))
                    }
                  </div>
                )
              },
              {
                id:"gutachten", icon:"📄", label:"Gutachten", count:vGutachten.length,
                content:(
                  <div>
                    {vGutachten.length===0
                      ?<div style={{padding:"16px",textAlign:"center",color:C.muted,fontSize:15}}>Noch keine Gutachten hinterlegt</div>
                      :vGutachten.map(g=>(
                        <div key={g.id} style={{padding:"12px 0",borderBottom:`1px solid ${C.border}`}}>
                          <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:4}}>
                            <div style={{fontWeight:700,fontSize:14,color:C.white}}>{g.type}</div>
                            <div style={{display:"flex",gap:4,alignItems:"center"}}>
                              {g.signiert&&<span style={{background:`${C.green}22`,color:C.green,fontSize:9,fontWeight:800,padding:"2px 7px",borderRadius:4}}>✓ SIGNIERT</span>}
                              <span style={{fontSize:13,color:C.muted}}>{fmtDate(g.date)}</span>
                            </div>
                          </div>
                          <div style={{fontSize:14,color:C.muted,marginBottom:2}}>{g.gutachter}</div>
                          <div style={{display:"flex",gap:12,marginBottom:6,flexWrap:"wrap"}}>
                            <div><span style={{fontSize:12,color:C.muted}}>Bewertung: </span><span style={{fontSize:15,fontWeight:700,color:C.gold}}>{g.wert}</span></div>
                            <div><span style={{fontSize:12,color:C.muted}}>Zustand: </span><span style={{fontSize:14,color:C.white}}>{g.zustand}</span></div>
                            {g.km&&<div><span style={{fontSize:12,color:C.muted}}>KM: </span><span style={{fontSize:14,color:C.white}}>{parseInt(g.km).toLocaleString("de-DE")}</span></div>}
                          </div>
                          {g.note&&<div style={{fontSize:13,color:"#777",background:C.black,borderRadius:6,padding:"8px 10px",lineHeight:1.6}}>{g.note}</div>}
                        </div>
                      ))
                    }
                    {/* Unabhängige Sachverständige — neutrale Info (Texte: rechtliche Prüfung B15) */}
                    {isOwn&&(
                      <div style={{background:C.black,border:`1px solid ${C.border}`,borderRadius:10,padding:"12px",marginTop:12}}>
                        <div style={{fontSize:14,fontWeight:700,color:C.white,marginBottom:4}}>🔎 Unabhängiger Kfz-Sachverständiger</div>
                        <div style={{fontSize:13,color:C.muted,lineHeight:1.55}}>
                          Ein unabhängiges Gutachten hält Zustand und Wert deines Fahrzeugs fest – nach einem Unfall auch Schadensumfang, verdeckte Schäden und Wertminderung.
                          Bei einem unverschuldeten Unfall trägt die Kosten in der Regel die Versicherung des Unfallgegners.
                          {vehicleValueSensitive(v)&&<> Bei Klassikern und hochwertigen Fahrzeugen erleichtert ein aktuelles Wertgutachten den Nachweis des Vorzustands.</>}
                        </div>
                        <a href="https://www.google.com/maps/search/Kfz-Sachverst%C3%A4ndiger" target="_blank" rel="noopener noreferrer"
                          className="btn ghost sm" style={{display:"inline-block",marginTop:10,textDecoration:"none"}}>Sachverständige in der Nähe finden ↗</a>
                        <div style={{fontSize:11,color:C.muted,marginTop:8}}>{SETTLEMENT_DISCLAIMER}</div>
                      </div>
                    )}
                  </div>
                )
              },
            ];

            return sections.map(sec=>{
              const isEmergency = sec.id==="emergency";
              return (
              <div key={sec.id} id={`sec-${v.id}-${sec.id}`} className="acc-box" style={{scrollMarginTop:70,background:C.card,
                border:isOpen(v.id,sec.id)?`2px solid ${C.blue}`:isEmergency?`1.5px solid ${C.red}77`:`1px solid ${C.border}`,
                borderRadius:12,marginBottom:10,overflow:"hidden",
                boxShadow:isOpen(v.id,sec.id)?`0 0 0 3px ${C.blue}26`:isEmergency?`0 0 0 1px ${C.red}22`:"none",
                transition:"border-color .15s, box-shadow .15s"}}>
                {/* Accordion header */}
                <button onClick={()=>toggleSection(v.id, sec.id)}
                  style={{width:"100%",background:"none",border:"none",padding:"14px 16px",cursor:"pointer",display:"flex",alignItems:"center",gap:10,fontFamily:"'Inter',sans-serif"}}>
                  {isEmergency?(
                    <span style={{width:26,height:26,borderRadius:7,background:C.red,flexShrink:0,
                      display:"flex",alignItems:"center",justifyContent:"center",boxShadow:`0 1px 4px ${C.red}55`}}>
                      <span style={{fontSize:15,color:"#fff",fontWeight:900,lineHeight:1}}>✚</span>
                    </span>
                  ):(
                    <span style={{fontSize:18,flexShrink:0}}>{sec.icon}</span>
                  )}
                  <span style={{fontWeight:700,fontSize:15,color:C.white,flex:1,textAlign:"left",display:"flex",alignItems:"center",gap:8}}>{sec.label}{sec.alert&&<RedDot title={sec.alertTitle||"Offene Punkte"}/>}</span>
                  {sec.count>0&&<span style={{background:C.black,borderRadius:99,padding:"2px 8px",fontSize:13,fontWeight:700,color:C.muted,flexShrink:0}}>{sec.count}</span>}
                  <span style={{fontSize:16,color:C.muted,flexShrink:0,transition:"transform .2s",
                    transform:isOpen(v.id,sec.id)?"rotate(180deg)":"rotate(0deg)"}}>▾</span>
                </button>
                {/* Accordion body */}
                {isOpen(v.id,sec.id)&&(
                  <div style={{padding:"0 16px 14px",borderTop:`1px solid ${C.border}`}}>
                    {sec.action&&(
                      <button onClick={sec.action}
                        style={{width:"100%",background:C.red,border:"none",borderRadius:8,padding:"9px 12px",color:"#fff",fontSize:14,fontWeight:700,cursor:"pointer",marginTop:12,marginBottom:4,fontFamily:"'Inter',sans-serif"}}>
                        {sec.actionLabel}
                      </button>
                    )}
                    {sec.content}
                  </div>
                )}
              </div>
              );
            });
          })()}

          {/* Phone — pulled from profile, with inline public/private toggle */}
          <div className="veh-mob-only">{vKontakt}</div>

          </div>
        </div>

        {/* Privacy Sheet */}
        {showPrivacy===v.id&&(
          <div className="overlay" onClick={e=>{if(e.target===e.currentTarget)setShowPrivacy(null);}}>
            <div className="sheet">
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:4}}>
                <div style={{display:"flex",alignItems:"center",gap:10}}>
                  <div style={{background:`${C.red}22`,border:`1px solid ${C.red}44`,borderRadius:8,padding:"6px 10px",display:"flex",alignItems:"center",gap:5}}>
                    <span style={{fontWeight:800,fontSize:15,color:C.red}}>QR</span>
                    <span style={{fontSize:16}}>🔒</span>
                  </div>
                  <div style={{fontFamily:"'Inter',sans-serif",fontSize:22,fontWeight:800,color:C.white}}>QR-Sichtbarkeit</div>
                </div>
                <button onClick={()=>setShowPrivacy(null)}
                  style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1,flexShrink:0}}>✕</button>
              </div>
              <div style={{fontSize:14,color:C.muted,marginBottom:4}}>Was sehen Besucher wenn sie den QR-Code scannen?</div>

              {/* Live status summary */}
              <div style={{background:C.black,borderRadius:8,padding:"10px 12px",marginBottom:14,display:"flex",gap:6,flexWrap:"wrap"}}>
                {[
                  [priv.pub_gallery!==false,"📸 Fotos"],
                  [priv.pub_events,"🏁 Events"],
                  [priv.pub_logbook,"📋 Logbuch"],
                  [priv.pub_phone,"📞 Telefon"],
                  [priv.pub_ice,"✚ Notfall (ICE)"],
                  [priv.kennzeichen!==false,"🔑 Kennzeichen"],
                  [priv.besonderheiten!==false,"✨ Besonderheiten"],
                ].map(([on,label])=>(
                  <span key={label} style={{fontSize:12,fontWeight:700,padding:"2px 7px",borderRadius:4,
                    background:on?`${C.green}22`:`${C.border}44`,
                    color:on?C.green:C.muted,
                    border:`1px solid ${on?C.green+"44":C.border}`}}>
                    {on?"✓":"✗"} {label}
                  </span>
                ))}
              </div>

              <div style={{fontSize:12,color:"#444",marginBottom:16,lineHeight:1.6}}>
                🔓 = sichtbar für Besucher · 🔒 = nur für dich sichtbar
              </div>
              {[
                ["Basis",[["kennzeichen","Kennzeichen"],["farbe","Farbe"],["kraftstoff","Kraftstoff"],["getriebe","Getriebe"],["baujahr","Baujahr"]]],
                ["Details",[["kilometerstand","Kilometerstand"],["tuev_faelligkeit","TÜV-Datum"],["zustand","Zustand"],["marktwert","Marktwert"],["besonderheiten","Besonderheiten ✨"]]],
                ["Abschnitte",[["pub_gallery","Fotogalerie 📸"],["pub_events","Veranstaltungsteilnahmen"],["pub_logbook","Service-Logbuch"],["pub_status","Live-Status (auch \"Zu verkaufen\") ⚡"]]],
                ["Kontakt",[["pub_phone","Telefonnummer (Direktanruf)"]]],
                ["Notfall",[["pub_ice","ICE-Button am Fahrzeug ✚"]]],
              ].map(([group,fields])=>(
                <div key={group} style={{marginBottom:14}}>
                  <div style={{fontSize:18,fontWeight:800,color:C.white,letterSpacing:.2,paddingBottom:8,borderBottom:`1px solid ${C.gold}66`,marginBottom:16,lineHeight:1.3,display:"block"}}>{group}</div>
                  {group==="Notfall"&&(
                    <div style={{fontSize:12,color:C.muted,marginBottom:10,lineHeight:1.5}}>
                      Zeigt Rettungskräften einen roten Button zu Blutgruppe, Allergien und Notfallkontakten — geschützt durch einen zusätzlichen Code. Da das gesundheitsbezogene Daten sind, standardmäßig ausgeblendet.
                    </div>
                  )}
                  {fields.map(([key,label])=>(
                    <div key={key} style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"11px 0",borderBottom:`1px solid ${C.border}`}}>
                      <div>
                        <div style={{fontSize:14,color:C.white}}>{label}</div>
                        <div style={{fontSize:12,color:(priv[key]===true||(priv[key]===undefined&&DEF_PRIVACY[key]))?C.green:C.muted,marginTop:1}}>
                          {(priv[key]===true||(priv[key]===undefined&&DEF_PRIVACY[key]))?"🔓 Öffentlich sichtbar":"🔒 Nur privat"}
                        </div>
                      </div>
                      <button className={`tog ${(priv[key]===true||priv[key]===undefined&&DEF_PRIVACY[key])?"on":""}`}
                        onClick={()=>togglePrivacy(v.id,key)}/>
                    </div>
                  ))}
                </div>
              ))}
              <button className="btn" style={{width:"100%",marginTop:8,padding:"14px",fontSize:15}} onClick={()=>setShowPrivacy(null)}>Fertig ✓</button>
            </div>
          </div>
        )}

        {/* ── EDIT VEHICLE SHEET ── */}
        {showEditVehicle===v.id&&(
          <div className="overlay" style={{zIndex:500}} onClick={e=>{if(e.target===e.currentTarget)setShowEditVehicle(null);}}>
            <div className="sheet">
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:4}}>
                <div style={{fontFamily:"'Inter',sans-serif",fontSize:22,fontWeight:800,color:C.white}}>✏️ Fahrzeugdaten bearbeiten</div>
                <button onClick={()=>setShowEditVehicle(null)}
                  style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1,flexShrink:0}}>✕</button>
              </div>
              <div style={{fontSize:13,color:C.muted,marginBottom:18}}>Alle Angaben jederzeit änderbar</div>

              <div style={{marginBottom:16}}>
                <div style={{fontSize:18,fontWeight:800,color:C.white,letterSpacing:.2,paddingBottom:8,borderBottom:`1px solid ${C.gold}66`,marginBottom:16,lineHeight:1.3,display:"block"}}>Basis</div>
                <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
                  <input className="inp" placeholder="Hersteller" value={editForm.hersteller||""}
                    onChange={e=>setEditForm(p=>({...p,hersteller:e.target.value}))}/>
                  <input className="inp" placeholder="Modell *" value={editForm.modell||""}
                    onChange={e=>setEditForm(p=>({...p,modell:e.target.value}))}/>
                  <input className="inp" placeholder="Baujahr" value={editForm.baujahr||""}
                    onChange={e=>setEditForm(p=>({...p,baujahr:e.target.value}))}/>
                  <input className="inp" placeholder="Kennzeichen *" value={editForm.kennzeichen||""}
                    onChange={e=>setEditForm(p=>({...p,kennzeichen:e.target.value}))}/>
                  <input className="inp" placeholder="Farbe" value={editForm.farbe||""}
                    onChange={e=>setEditForm(p=>({...p,farbe:e.target.value}))}/>
                  <select className="inp" value={editForm.kraftstoff||"Benzin"}
                    onChange={e=>setEditForm(p=>({...p,kraftstoff:e.target.value}))}>
                    {["Benzin","Diesel","Elektro","Hybrid"].map(k=><option key={k}>{k}</option>)}
                  </select>
                  <select className="inp" style={{gridColumn:"1/-1"}} value={editForm.getriebe||"PDK"}
                    onChange={e=>setEditForm(p=>({...p,getriebe:e.target.value}))}>
                    {["PDK","7-Gang PDK","6-Gang manuell","8-Gang Automatik","Stufenlos"].map(k=><option key={k}>{k}</option>)}
                  </select>
                </div>
              </div>

              <div style={{marginBottom:16}}>
                <div style={{fontSize:18,fontWeight:800,color:C.white,letterSpacing:.2,paddingBottom:8,borderBottom:`1px solid ${C.gold}66`,marginBottom:16,lineHeight:1.3,display:"block"}}>Status & Technik</div>
                <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
                  <input className="inp" type="number" inputMode="numeric" placeholder="Kilometerstand" value={editForm.kilometerstand||""}
                    onChange={e=>setEditForm(p=>({...p,kilometerstand:e.target.value}))}/>
                  <input className="inp" placeholder="TÜV (MM/JJJJ)" value={editForm.tuev_faelligkeit||""}
                    onChange={e=>setEditForm(p=>({...p,tuev_faelligkeit:e.target.value}))}/>
                  <input className="inp" placeholder="Marktwert (€)" value={editForm.marktwert||""}
                    onChange={e=>setEditForm(p=>({...p,marktwert:e.target.value}))}/>
                  <input className="inp" placeholder="FIN (Fahrgestellnummer)" value={editForm.fin||""}
                    onChange={e=>setEditForm(p=>({...p,fin:e.target.value}))}/>
                  <select className="inp" style={{gridColumn:"1/-1"}} value={editForm.zustand||""}
                    onChange={e=>setEditForm(p=>({...p,zustand:e.target.value}))}>
                    <option value="">Zustand wählen…</option>
                    <option value="1">1 — Sehr gut</option>
                    <option value="2">2 — Gut</option>
                    <option value="3">3 — Befriedigend</option>
                    <option value="4">4 — Ausreichend</option>
                    <option value="5">5 — Mangelhaft</option>
                  </select>
                </div>
              </div>

              <div style={{marginBottom:16}}>
                <div style={{fontSize:18,fontWeight:800,color:C.white,letterSpacing:.2,paddingBottom:8,borderBottom:`1px solid ${C.gold}66`,marginBottom:16,lineHeight:1.3,display:"block"}}>Kontakt</div>
                <input className="inp" type="tel" placeholder="Telefonnummer (optional)" value={editForm.phone||""}
                  onChange={e=>setEditForm(p=>({...p,phone:e.target.value}))}/>
                <div style={{fontSize:12,color:C.muted,marginTop:6}}>🔒 Sichtbarkeit über QR-Einstellungen steuerbar</div>
              </div>

              <div style={{marginBottom:18}}>
                <div style={{fontSize:18,fontWeight:800,color:C.white,letterSpacing:.2,paddingBottom:8,borderBottom:`1px solid ${C.gold}66`,marginBottom:16,lineHeight:1.3,display:"block"}}>Besonderheiten</div>
                <textarea className="inp" placeholder="Ausstattung, Extras, Hinweise..." rows={3}
                  value={editForm.besonderheiten||""} onChange={e=>setEditForm(p=>({...p,besonderheiten:e.target.value}))}
                  style={{resize:"vertical",fontFamily:"'Inter',sans-serif"}}/>
              </div>

              <div style={{display:"flex",gap:8}}>
                <button className="btn ghost" style={{flex:1}} onClick={()=>setShowEditVehicle(null)}>Abbrechen</button>
                <button className="btn" style={{flex:1}} onClick={saveVehicleEdit}>Speichern ✓</button>
              </div>

              {/* Delete vehicle — with confirmation */}
              <div style={{marginTop:16,paddingTop:14,borderTop:`1px solid ${C.border}`}}>
                <button
                  onClick={async()=>{
                    const v=vehicles[showEditVehicle]; if(!v) return;
                    if(!window.confirm(`Fahrzeug "${v.hersteller} ${v.modell}" wirklich löschen?\n\nDieser Vorgang kann nicht rückgängig gemacht werden.`)) return;
                    const DB=window.PCN_DB;
                    if(DB) await DB.vehicles.delete(v.id);
                    setVehicles(prev=>{const n={...prev}; delete n[v.id]; return n;});
                    setShowEditVehicle(null);
                    setScreen("app"); setTab("dashboard");
                    toast_("Fahrzeug gelöscht");
                  }}
                  style={{width:"100%",background:"none",border:`1.5px solid ${C.red}44`,
                    borderRadius:10,padding:"12px",color:C.red,cursor:"pointer",
                    fontSize:14,fontWeight:700,fontFamily:"'Inter',sans-serif"}}>
                  🗑 Fahrzeug löschen
                </button>
                <div style={{fontSize:12,color:"#444",textAlign:"center",marginTop:6}}>
                  Löscht Fahrzeug, Logbuch und QR-Code dauerhaft
                </div>
              </div>
            </div>
          </div>
        )}

          {/* ── CONTACT AUTH SHEET — Login/Register/Guest before sending message ── */}
        {showContactAuth&&(
          <div className="overlay" style={{zIndex:550}} onClick={e=>{if(e.target===e.currentTarget){setShowContactAuth(null);setContactAuthForm({name:"",email:"",code:"",password:""});}}}>
            <div className="sheet">
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:4}}>
                <div style={{fontFamily:"'Inter',sans-serif",fontSize:22,fontWeight:800,color:C.white}}>💬 Nachricht senden</div>
                <button onClick={()=>{setShowContactAuth(null);setContactAuthForm({name:"",email:"",code:"",password:""});}}
                  style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1,flexShrink:0}}>✕</button>
              </div>
              <div style={{fontSize:13,color:C.muted,marginBottom:18}}>Um eine Nachricht zu senden, identifiziere dich kurz</div>

              <div style={{display:"flex",background:"#111",borderRadius:10,padding:3,marginBottom:16}}>
                {[["guest","Als Gast"],["login","Anmelden"],["register","Registrieren"]].map(([m,label])=>(
                  <button key={m} onClick={()=>setContactAuthMode(m)}
                    style={{flex:1,padding:"9px 4px",border:"none",borderRadius:8,cursor:"pointer",fontFamily:"'Inter',sans-serif",fontWeight:700,fontSize:14,
                      background:contactAuthMode===m?C.blue:"transparent",color:contactAuthMode===m?"#fff":C.muted,transition:"all .15s"}}>
                    {label}
                  </button>
                ))}
              </div>

              {contactAuthMode==="guest"&&(
                <div style={{background:"#141414",border:`1px solid ${C.border}`,borderRadius:12,padding:"14px",marginBottom:16}}>
                  <div style={{display:"flex",gap:8,alignItems:"flex-start",marginBottom:10}}>
                    <span style={{fontSize:18,flexShrink:0}}>⚠️</span>
                    <div style={{fontSize:15,color:C.white,fontWeight:800,lineHeight:1.5}}>
                      Kein Account nötig — nur Name und E-Mail für die Zustellung deiner Nachricht.
                    </div>
                  </div>
                  <div style={{fontSize:17,fontWeight:800,color:C.gold,letterSpacing:.4,marginBottom:8}}>Als PCN-Mitglied bekommst du zusätzlich</div>
                  {[
                    ["🚗","Eigene digitale Fahrzeugakte"],
                    ["📱","QR-Code fürs eigene Auto"],
                    ["🏁","Direkte Anmeldung zu Club-Events"],
                  ].map(([icon,text])=>(
                    <div key={text} style={{display:"flex",gap:8,alignItems:"center",fontSize:14,color:C.white,marginBottom:5}}>
                      <span style={{fontSize:15,flexShrink:0}}>{icon}</span>
                      <span>{text}</span>
                    </div>
                  ))}
                  <button onClick={()=>setContactAuthMode("register")}
                    style={{background:"none",border:"none",color:C.red,fontWeight:700,fontSize:14,cursor:"pointer",padding:0,marginTop:8,fontFamily:"'Inter',sans-serif"}}>
                    Stattdessen Mitglied werden →
                  </button>
                </div>
              )}

              {contactAuthMode==="register"&&(
                <input className="inp" placeholder="Dein Name" style={{marginBottom:8}}
                  value={contactAuthForm.name} onChange={e=>setContactAuthForm(p=>({...p,name:e.target.value}))}/>
              )}

              {contactAuthMode==="register"&&(
                <input className="inp" placeholder="Club-Code" style={{marginBottom:8,letterSpacing:.8,textAlign:"center",fontWeight:700}}
                  value={contactAuthForm.code} onChange={e=>setContactAuthForm(p=>({...p,code:e.target.value}))}/>
              )}

              {contactAuthMode==="register"&&(
                <button onClick={()=>{setShowContactAuth(null);setShowWorkshopSignup(true);}}
                  style={{width:"100%",background:"none",border:`1px dashed ${C.border}`,borderRadius:10,
                    padding:"10px",marginBottom:16,cursor:"pointer",fontFamily:"'Inter',sans-serif",
                    color:C.muted,fontSize:13,textAlign:"center"}}>
                  🔧 Werkstatt statt Club-Mitglied? Konto beantragen →
                </button>
              )}

              <input className="inp" placeholder="E-Mail" type="email" style={{marginBottom:contactAuthMode==="login"?10:16}}
                value={contactAuthForm.email} onChange={e=>setContactAuthForm(p=>({...p,email:e.target.value}))}
                onKeyDown={e=>{if(e.key==="Enter"&&contactAuthMode!=="login")handleContactAuth();}}/>

              {contactAuthMode==="login"&&(
                <input className="inp" type="password" placeholder="Passwort" style={{marginBottom:16}}
                  value={contactAuthForm.password} onChange={e=>setContactAuthForm(p=>({...p,password:e.target.value}))}
                  onKeyDown={e=>{if(e.key==="Enter")handleContactAuth();}}/>
              )}

              {contactAuthMode==="guest"&&(
                <div style={{marginBottom:16}}>
                  <label style={{display:"flex",gap:9,alignItems:"flex-start",cursor:"pointer",marginBottom:10}}>
                    <input type="checkbox" checked={contactAgbAccepted}
                      onChange={e=>setContactAgbAccepted(e.target.checked)}
                      style={{marginTop:2,flexShrink:0,width:16,height:16}}/>
                    <span style={{fontSize:13,color:C.muted,lineHeight:1.5}}>
                      Nachricht an den Halter nur mit Angabe einer E-Mail-Adresse möglich. *
                      <button onClick={e=>{e.preventDefault();e.stopPropagation();setShowContactPrivacyInfo(true);}}
                        style={{background:"none",border:"none",color:C.red,fontSize:13,fontWeight:700,
                          cursor:"pointer",padding:"3px 0 0",display:"block",fontFamily:"'Inter',sans-serif",
                          textDecoration:"underline"}}>
                        Was wird gespeichert? →
                      </button>
                    </span>
                  </label>
                  <label style={{display:"flex",gap:9,alignItems:"flex-start",cursor:"pointer"}}>
                    <input type="checkbox" checked={contactMarketingOptIn}
                      onChange={e=>setContactMarketingOptIn(e.target.checked)}
                      style={{marginTop:2,flexShrink:0,width:16,height:16}}/>
                    <span style={{fontSize:13,color:C.muted,lineHeight:1.5}}>
                      Ich möchte gelegentlich Neuigkeiten und Angebote von QAR.Gallery per E-Mail erhalten. Beide Haken sind Voraussetzung, um eine Nachricht senden zu können. *
                    </span>
                  </label>
                </div>
              )}

              <button className="btn"
                disabled={contactAuthMode==="guest"&&(!contactAgbAccepted||!contactMarketingOptIn)}
                style={{width:"100%",opacity:(contactAuthMode==="guest"&&(!contactAgbAccepted||!contactMarketingOptIn))?.5:1}}
                onClick={handleContactAuth}>
                {contactAuthMode==="guest"?"Weiter zur Nachricht →":contactAuthMode==="login"?"Anmelden →":"Konto erstellen →"}
              </button>
            </div>
          </div>
        )}
      {showContactPrivacyInfo&&(
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.88)",zIndex:900,
          display:"flex",alignItems:"center",justifyContent:"center",padding:"20px"}}
          onClick={()=>setShowContactPrivacyInfo(false)}>
          <div onClick={e=>e.stopPropagation()}
            style={{background:C.dark,border:`1px solid ${C.border}`,borderRadius:16,
              padding:"24px 20px",maxWidth:420,width:"100%",maxHeight:"85vh",overflowY:"auto"}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start"}}>
              <div style={{fontFamily:"'Inter',sans-serif",fontSize:24,fontWeight:900,
                color:C.white,marginBottom:6}}>🔒 Deine Nachricht</div>
              <button onClick={()=>setShowContactPrivacyInfo(false)}
                style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1}}>✕</button>
            </div>
            <div style={{fontSize:14,color:C.muted,marginBottom:18,lineHeight:1.6}}>
              Kurz und ohne Juristendeutsch — du wirst hier kein Mitglied, du schickst nur eine Nachricht.
            </div>

            {[
              {t:"Was gespeichert wird",
               b:"Dein Name, deine E-Mail-Adresse und der Text deiner Nachricht. Es wird KEIN Fahrzeug für dich angelegt — das gehört ja bereits der Person, die du kontaktierst."},
              {t:"Wer es sehen kann",
               b:"Der Fahrzeughalter sieht ausschließlich deine Nachricht — nicht deinen Namen und nicht deine E-Mail-Adresse. Er antwortet direkt über die App."},
              {t:"Warum wir trotzdem Name und E-Mail brauchen",
               b:"Damit die Nachricht überhaupt zugestellt und beantwortet werden kann, und damit wir bei Missbrauch nachvollziehen können, wer sie geschickt hat."},
              {t:"Newsletter/Marketing",
               b:"Um eine Nachricht senden zu können, ist neben der Zustimmung zur Kontaktaufnahme auch die Einwilligung zu gelegentlichen Neuigkeiten per E-Mail erforderlich — beide Haken müssen gesetzt sein."},
              {t:"Wo die Daten liegen",
               b:"Auf Servern in Frankfurt am Main (Supabase, EU). Keine Übermittlung in Drittländer."},
              {t:"Löschung",
               b:"Du kannst jederzeit per E-Mail an den Vorstand die Löschung deiner Kontaktdaten verlangen."},
            ].map(({t,b})=>(
              <div key={t} style={{marginBottom:14,paddingBottom:14,borderBottom:`1px solid ${C.border}`}}>
                <div style={{fontSize:15,fontWeight:700,color:C.white,marginBottom:4}}>{t}</div>
                <div style={{fontSize:14,color:"#999",lineHeight:1.65}}>{b}</div>
              </div>
            ))}

            <div style={{background:`${C.gold}0d`,border:`1px solid ${C.gold}33`,borderRadius:9,
              padding:"11px 13px",marginBottom:16}}>
              <div style={{fontSize:13,color:"#aaa",lineHeight:1.65}}>
                <strong style={{color:C.gold}}>Hinweis:</strong> Ausführliche AGB folgen in Kürze an dieser Stelle.
                Bis dahin gilt diese Kurzerklärung als verbindliche Information zur Datenverarbeitung.
              </div>
            </div>

            <button className="btn" style={{width:"100%",padding:"13px"}}
              onClick={()=>setShowContactPrivacyInfo(false)}>Verstanden</button>
          </div>
        </div>
      )}

      {/* ── OVERLAYS (rendered in every screen) ── */}
        {lightbox&&(
          <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.97)",zIndex:980,display:"flex",flexDirection:"column"}}
            onClick={()=>setLightbox(null)}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"16px 20px",flexShrink:0}} onClick={e=>e.stopPropagation()}>
              <div style={{fontSize:15,color:"rgba(255,255,255,.6)"}}>{lightbox.index+1} / {lightbox.images.length}</div>
              <button onClick={()=>setLightbox(null)} style={{background:"rgba(255,255,255,.1)",border:"none",color:"#fff",fontSize:20,width:40,height:40,borderRadius:"50%",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center"}}>✕</button>
            </div>
            <div style={{flex:1,display:"flex",alignItems:"center",justifyContent:"center",padding:"0 16px",position:"relative"}} onClick={e=>e.stopPropagation()}>
              <img src={lightbox.images[lightbox.index]} alt="" style={{maxWidth:"100%",maxHeight:"100%",objectFit:"contain",borderRadius:8}}/>
              {lightbox.images.length>1&&<>
                <button onClick={()=>setLightbox(p=>({...p,index:Math.max(0,p.index-1)}))}
                  style={{position:"absolute",left:8,background:"rgba(255,255,255,.15)",border:"none",color:"#fff",fontSize:28,width:44,height:44,borderRadius:"50%",cursor:"pointer",display:lightbox.index===0?"none":"flex",alignItems:"center",justifyContent:"center"}}>‹</button>
                <button onClick={()=>setLightbox(p=>({...p,index:Math.min(p.images.length-1,p.index+1)}))}
                  style={{position:"absolute",right:8,background:"rgba(255,255,255,.15)",border:"none",color:"#fff",fontSize:28,width:44,height:44,borderRadius:"50%",cursor:"pointer",display:lightbox.index===lightbox.images.length-1?"none":"flex",alignItems:"center",justifyContent:"center"}}>›</button>
              </>}
            </div>
            {lightbox.images.length>1&&(
              <div style={{display:"flex",gap:6,justifyContent:"center",padding:"16px",flexShrink:0}} onClick={e=>e.stopPropagation()}>
                {lightbox.images.map((_,i)=>(
                  <div key={i} onClick={()=>setLightbox(p=>({...p,index:i}))}
                    style={{width:i===lightbox.index?20:6,height:6,borderRadius:99,background:i===lightbox.index?"#fff":"rgba(255,255,255,.3)",transition:"all .2s",cursor:"pointer"}}/>
                ))}
              </div>
            )}
          </div>
        )}
          {/* Add Log Sheet */}
          {showAddLog===v.id&&(
            <div className="overlay" onClick={e=>{if(e.target===e.currentTarget)setShowAddLog(null);}}>
              <div className="sheet">
                <div style={{fontFamily:"'Inter',sans-serif",fontSize:22,fontWeight:800,color:C.white,marginBottom:4}}>Logbuch-Eintrag</div>
                <button onClick={()=>{setShowAddLog(null);setDocScanOpen(v.id);setDocScanResult(null);}}
                  style={{width:"100%",marginTop:10,marginBottom:14,background:`linear-gradient(135deg, ${C.gold}22, ${C.gold}0a)`,
                    border:`1.5px solid ${C.gold}55`,borderRadius:12,padding:"14px",cursor:"pointer",
                    display:"flex",gap:12,alignItems:"center",fontFamily:"'Inter',sans-serif",textAlign:"left"}}>
                  <span style={{fontSize:26,flexShrink:0}}>📄</span>
                  <div style={{flex:1}}>
                    <div style={{fontSize:16,fontWeight:800,color:C.gold,marginBottom:1}}>Beleg scannen</div>
                    <div style={{fontSize:13,color:"#999",lineHeight:1.4}}>Rechnung, Wartung oder Versicherung fotografieren — auch aus der Vergangenheit</div>
                  </div>
                  <span style={{fontSize:16,color:C.gold,flexShrink:0}}>→</span>
                </button>
                <div style={{textAlign:"center",fontSize:12,color:"#555",marginBottom:14}}>oder unten manuell eintragen</div>
                <select className="inp" value={addLogForm.type} onChange={e=>setAddLogForm(p=>({...p,type:e.target.value}))} style={{marginBottom:8}}>
                  {["Ölwechsel","Inspektion","Reifenwechsel","Bremsenwechsel","Hauptuntersuchung","Trackday","Sonstiges"].map(t=><option key={t}>{t}</option>)}
                </select>
                <input className="inp" type="number" inputMode="numeric" placeholder="Kilometerstand *" style={{marginBottom:8}}
                  value={addLogForm.km} onChange={e=>setAddLogForm(p=>({...p,km:e.target.value}))}/>
                <input className="inp" placeholder="Werkstatt" style={{marginBottom:8}}
                  value={addLogForm.workshop} onChange={e=>setAddLogForm(p=>({...p,workshop:e.target.value}))}/>
                <input className="inp" placeholder="Notizen" style={{marginBottom:16}}
                  value={addLogForm.notes} onChange={e=>setAddLogForm(p=>({...p,notes:e.target.value}))}/>
                <button className="btn" style={{width:"100%"}} onClick={()=>addLogEntry(v.id)}>Speichern ✓</button>
              </div>
            </div>
          )}

          {/* ── Werkstatt-Anfrage: Eigentümer-Entscheidung mit Dauer-Wahl ── */}
          {showWorkshopDecision&&showWorkshopDecision.vehicleId===v.id&&(
            <div className="overlay" onClick={e=>{if(e.target===e.currentTarget)setShowWorkshopDecision(null);}}>
              <div className="sheet">
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:4}}>
                  <div className="cond" style={{fontFamily:"'Inter',sans-serif",fontSize:20,fontWeight:900,color:C.white}}>🔧 Werkstatt-Anfrage</div>
                  <button onClick={()=>setShowWorkshopDecision(null)}
                    style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1,flexShrink:0}}>✕</button>
                </div>
                <div style={{fontSize:13,color:C.muted,marginBottom:16,lineHeight:1.6}}>
                  Eine Werkstatt möchte einen Service-Eintrag für dieses Fahrzeug erstellen können. Wähle, wie lange der Zugang gelten soll:
                </div>
                <div style={{display:"flex",flexDirection:"column",gap:8,marginBottom:16}}>
                  <label style={{display:"flex",alignItems:"center",gap:10,background:C.card,border:`1.5px solid ${workshopDecisionScope==="once"?C.blue:C.border}`,borderRadius:10,padding:"12px 14px",cursor:"pointer"}}>
                    <input type="radio" checked={workshopDecisionScope==="once"} onChange={()=>setWorkshopDecisionScope("once")}/>
                    <div>
                      <div style={{fontSize:14,fontWeight:700,color:C.white}}>Nur dieser eine Eintrag</div>
                      <div style={{fontSize:12,color:C.muted}}>Zugang endet automatisch nach dem ersten Service-Eintrag</div>
                    </div>
                  </label>
                  <label style={{display:"flex",alignItems:"center",gap:10,background:C.card,border:`1.5px solid ${workshopDecisionScope==="ongoing"?C.blue:C.border}`,borderRadius:10,padding:"12px 14px",cursor:"pointer"}}>
                    <input type="radio" checked={workshopDecisionScope==="ongoing"} onChange={()=>setWorkshopDecisionScope("ongoing")}/>
                    <div>
                      <div style={{fontSize:14,fontWeight:700,color:C.white}}>Dauerhaft</div>
                      <div style={{fontSize:12,color:C.muted}}>Bis du den Zugang selbst widerrufst</div>
                    </div>
                  </label>
                </div>
                <button className="btn" style={{width:"100%",marginBottom:8}} disabled={transferBusy}
                  onClick={()=>decideWorkshopRequest(true)}>
                  Zugang gewähren
                </button>
                <button className="btn ghost" style={{width:"100%",color:C.red,borderColor:`${C.red}44`}} disabled={transferBusy}
                  onClick={()=>decideWorkshopRequest(false)}>
                  Ablehnen
                </button>
              </div>
            </div>
          )}

          {/* ── Provenienz-Siegel: Detailansicht ── */}
          {showSealDetail===v.id&&(()=>{
            const seal = getVehicleSealStatus(v);
            return (
              <div className="overlay" onClick={e=>{if(e.target===e.currentTarget)setShowSealDetail(null);}}>
                <div className="sheet">
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:4}}>
                    <div style={{display:"flex",alignItems:"center",gap:8}}>
                      <span style={{fontSize:20}}>{seal.earned?"✅":"🔍"}</span>
                      <div className="cond" style={{fontFamily:"'Inter',sans-serif",fontSize:20,fontWeight:900,color:C.white}}>
                        {seal.earned?"Dokumentations-Approval":"Approval — noch offen"}
                      </div>
                    </div>
                    <button onClick={()=>setShowSealDetail(null)}
                      style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1,flexShrink:0}}>✕</button>
                  </div>
                  <div style={{fontSize:13,color:C.muted,marginBottom:16,lineHeight:1.6}}>
                    "Approval" heißt: Dieses Fahrzeug erfüllt vier feste Kriterien für eine vollständig gepflegte Dokumentation — Fotos, Logbuch und Club-Teilnahme. Kein Echtheits- oder Wertgutachten, sondern ein Hinweis, dass hier sorgfältig dokumentiert wurde.
                  </div>
                  {seal.criteria.map((c,i)=>(
                    <div key={i} style={{display:"flex",alignItems:"center",gap:10,padding:"9px 0",borderBottom:i<seal.criteria.length-1?`1px solid ${C.border}`:"none"}}>
                      <span style={{fontSize:16,flexShrink:0,color:c.met?C.green:C.muted}}>{c.met?"✓":"○"}</span>
                      <div style={{flex:1,minWidth:0}}>
                        <div style={{fontSize:14,color:c.met?C.white:C.muted}}>{c.label}</div>
                      </div>
                      {c.progress&&<div style={{fontSize:13,color:C.muted,flexShrink:0}}>{c.progress}</div>}
                    </div>
                  ))}
                  {!seal.earned&&(
                    <div style={{marginTop:16,fontSize:13,color:C.gold,lineHeight:1.5}}>
                      Sobald alle Punkte erfüllt sind, erscheint das Siegel automatisch — auch in Listen und der öffentlichen Ansicht.
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {/* ── Dokument ablegen — unabhängig von der KI-Auswertung ── */}
          {showDocArchive===v.id&&(
            <div className="overlay" onClick={e=>{if(e.target===e.currentTarget&&!docUploadBusy)setShowDocArchive(null);}}>
              <div className="sheet">
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:4}}>
                  <div className="cond" style={{fontFamily:"'Inter',sans-serif",fontSize:22,fontWeight:900,color:C.white}}>📁 Dokument ablegen</div>
                  {!docUploadBusy&&(
                    <button onClick={()=>setShowDocArchive(null)}
                      style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1}}>✕</button>
                  )}
                </div>
                <div style={{fontSize:13,color:C.muted,marginBottom:16,lineHeight:1.6}}>
                  Wird ohne sofortige Auswertung gespeichert — die KI-Analyse kannst du jederzeit später aus der Dokumentenliste heraus nachholen.
                </div>
                <div style={{fontSize:12,fontWeight:700,color:C.muted,marginBottom:8,letterSpacing:.2}}>Art des Dokuments</div>
                <div style={{display:"flex",gap:6,flexWrap:"wrap",marginBottom:14}}>
                  {Object.entries(CATEGORY_LABELS).map(([key,label])=>(
                    <button key={key} onClick={()=>setDocUploadCategory(key)}
                      style={{padding:"7px 12px",borderRadius:8,border:`1.5px solid ${docUploadCategory===key?C.blue:C.border}`,
                        background:docUploadCategory===key?`${C.blue}22`:"transparent",
                        color:docUploadCategory===key?C.blue:C.muted,fontSize:13,fontWeight:700,
                        cursor:"pointer",fontFamily:"'Inter',sans-serif"}}>
                      {label}
                    </button>
                  ))}
                </div>
                <input className="inp" placeholder="Titel (optional), z.B. 'TÜV-Bericht 2026'" style={{marginBottom:16}}
                  value={docUploadLabel} onChange={e=>setDocUploadLabel(e.target.value)}/>
                {docUploadBusy?(
                  <div style={{textAlign:"center",padding:"20px 0",color:C.muted,fontSize:14}}>Wird gespeichert…</div>
                ):(
                  <div style={{background:C.card,border:`1px dashed ${C.border}`,borderRadius:12,padding:"22px 16px",textAlign:"center"}}>
                    <div style={{fontSize:34,marginBottom:8}}>📄</div>
                    <div style={{display:"flex",gap:8,justifyContent:"center",flexWrap:"wrap"}}>
                      <label style={{display:"inline-block",background:C.gold,color:"#0a0a0a",borderRadius:9,
                        padding:"11px 16px",fontSize:14,fontWeight:800,cursor:"pointer",fontFamily:"'Inter',sans-serif"}}>
                        <input type="file" accept="image/*" capture="environment" style={{display:"none"}}
                          onChange={e=>{
                            const f=e.target.files?.[0]; if(!f) return;
                            setDocUploadBusy(true);
                            handleImageUpload(f, ()=>{}, hi=>uploadDocumentToArchive(v.id,hi));
                          }}/>
                        📷 Foto aufnehmen
                      </label>
                      <label style={{display:"inline-block",background:"transparent",color:C.gold,borderRadius:9,
                        padding:"11px 16px",fontSize:14,fontWeight:800,cursor:"pointer",fontFamily:"'Inter',sans-serif",
                        border:`1.5px solid ${C.gold}`}}>
                        <input type="file" accept="image/*" style={{display:"none"}}
                          onChange={e=>{
                            const f=e.target.files?.[0]; if(!f) return;
                            setDocUploadBusy(true);
                            handleImageUpload(f, ()=>{}, hi=>uploadDocumentToArchive(v.id,hi));
                          }}/>
                        🖼️ Aus Galerie
                      </label>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ── Standort merken: Notiz-Eingabe vor dem eigentlichen Check-in ── */}
          {showCheckInNoteDialog===v.id&&(
            <div className="overlay" onClick={e=>{if(e.target===e.currentTarget){setShowCheckInNoteDialog(null);setCheckInNoteInput("");}}}>
              <div className="sheet">
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:4}}>
                  <div className="cond" style={{fontFamily:"'Inter',sans-serif",fontSize:22,fontWeight:900,color:C.white}}>🅿️ Standort merken</div>
                  <button onClick={()=>{setShowCheckInNoteDialog(null);setCheckInNoteInput("");}}
                    style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1}}>✕</button>
                </div>
                <div style={{fontSize:12,color:C.muted,marginBottom:16,lineHeight:1.6}}>
                  Aktueller Standort wird gespeichert — nur für dich sichtbar. Optional kannst du dir eine Notiz dazu machen.
                </div>
                <div style={{fontSize:11,fontWeight:700,color:C.muted,letterSpacing:.4,marginBottom:6}}>Notiz (optional)</div>
                <input className="inp" placeholder="z.B. Parkhaus Ebene 3, Reihe C" style={{marginBottom:16}}
                  value={checkInNoteInput} onChange={e=>setCheckInNoteInput(e.target.value)}
                  onKeyDown={e=>e.key==="Enter"&&doCheckIn(v.id)}/>
                <button className="btn" style={{width:"100%"}} disabled={checkInBusy} onClick={()=>doCheckIn(v.id)}>
                  {checkInBusy?"…":"Standort speichern"}
                </button>
              </div>
            </div>
          )}

          {/* ── Reparatur-Briefing: Dokumentation der Werkstatt ansehen ── */}
          {briefingView&&briefingView.vehicleId===v.id&&(()=>{
            const d=briefingView.data;
            const RES={erledigt:["✅ Erledigt",C.green],nicht_erledigt:["⏸ Nicht erledigt",C.amber],rueckfrage:["❓ Rückfrage",C.amber]};
            const box={background:C.card,border:`1px solid ${C.border}`,borderRadius:10,padding:"10px 12px",marginBottom:10};
            const open=!d?.completedAt;
            const APS={angefragt:["🟡 Freigabe angefragt",C.amber],freigegeben:["✅ Freigegeben",C.green],abgelehnt:["Abgelehnt",C.muted],widerrufen:["Widerrufen",C.muted],zurueckgezogen:["Von der Werkstatt zurückgezogen",C.muted]};
            const dialog=(ref)=>{
              const msgs=(d?.work?.threads||{})[ref]||[];
              const aps=(d?.work?.approvals||[]).filter(a=>a.ref===ref);
              if(!msgs.length&&!aps.length&&!open) return null;
              return (
                <div style={{marginTop:8,borderTop:`1px dashed ${C.border}`,paddingTop:8}}>
                  {msgs.map(m=>(
                    <div key={m.id} style={{display:"flex",justifyContent:m.from==="eigentuemer"?"flex-end":"flex-start",marginBottom:6}}>
                      <div style={{maxWidth:"85%",background:m.from==="eigentuemer"?`${C.red}26`:C.black,border:`1px solid ${C.border}`,borderRadius:10,padding:"6px 10px"}}>
                        <div style={{fontSize:11,color:C.muted}}>{m.from==="eigentuemer"?"Du":"Werkstatt · "+m.by} · {new Date(m.at).toLocaleString("de-DE",{dateStyle:"short",timeStyle:"short"})}</div>
                        <div style={{fontSize:13,color:C.white,whiteSpace:"pre-line",lineHeight:1.4}}>{m.text}</div>
                      </div>
                    </div>
                  ))}
                  {aps.map(a=>{
                    const st=APS[a.status]||[a.status,C.muted];
                    return (
                      <div key={a.id} style={{border:`1.5px solid ${a.status==="angefragt"?C.amber:a.status==="freigegeben"?C.green:C.border}`,borderRadius:10,padding:"8px 10px",marginBottom:8}}>
                        <div style={{fontSize:12,fontWeight:700,color:st[1]}}>{st[0]}</div>
                        <div style={{fontSize:14,fontWeight:700,color:C.white,marginTop:2}}>{a.title}</div>
                        <div style={{fontSize:12,color:C.muted}}>Kostenschätzung der Werkstatt: {eurDE(a.estimate)} · {a.requestedBy}, {new Date(a.requestedAt).toLocaleString("de-DE",{dateStyle:"short",timeStyle:"short"})}</div>
                        {a.status==="freigegeben"&&<div style={{fontSize:12,color:C.white,marginTop:4,lineHeight:1.45}}>„{a.text}“<br/><span style={{color:C.muted}}>{new Date(a.decidedAt).toLocaleString("de-DE",{dateStyle:"short",timeStyle:"short"})}{a.ackAt?` · von ${a.ackBy} bestätigt`:" · Bestätigung der Werkstatt ausstehend"}</span></div>}
                        {a.status==="angefragt"&&open&&(
                          <>
                            <label style={{fontSize:12,fontWeight:700,color:C.muted,display:"block",margin:"8px 0 4px"}}>Kostenrahmen bis max. (€ inkl. MwSt.)</label>
                            <input className="inp" inputMode="decimal" value={briefingLimit[a.id] ?? String(a.estimate).replace(".",",")}
                              onChange={e=>setBriefingLimit(p=>({...p,[a.id]:e.target.value.replace(/[^0-9.,]/g,"")}))}
                              style={{padding:"8px 12px",fontSize:15,borderRadius:8,width:"100%",marginBottom:8}}/>
                            <div style={{display:"flex",gap:8}}>
                              <button className="btn" style={{flex:2,padding:"9px",fontSize:13}} onClick={()=>decideApproval(a,"freigeben")}>Kostenpflichtig freigeben</button>
                              <button className="btn ghost" style={{flex:1,padding:"9px",fontSize:13}} onClick={()=>decideApproval(a,"ablehnen")}>Ablehnen</button>
                            </div>
                            <div style={{fontSize:11,color:C.muted,lineHeight:1.45,marginTop:6}}>{APPROVAL_NOTICE}</div>
                          </>
                        )}
                        {a.status==="freigegeben"&&!a.ackAt&&open&&(
                          <button onClick={()=>revokeApproval(a)} style={{background:"none",border:"none",color:C.muted,fontSize:12,textDecoration:"underline",cursor:"pointer",padding:0,marginTop:6}}>Freigabe widerrufen</button>
                        )}
                      </div>
                    );
                  })}
                  {open&&!d.revokedAt&&(
                    <>
                      <div style={{display:"flex",gap:6}}>
                        <input className="inp" placeholder={msgs.length?"Antworten …":"Nachricht an die Werkstatt …"} value={briefingReply[ref]||""}
                          onChange={e=>setBriefingReply(p=>({...p,[ref]:e.target.value}))} maxLength={2000}
                          onKeyDown={e=>{ if(e.key==="Enter") sendBriefingReply(ref); }}
                          style={{padding:"8px 12px",fontSize:14,borderRadius:8,flex:1,minWidth:0}}/>
                        <button className="btn" style={{padding:"8px 12px",fontSize:13}} disabled={!(briefingReply[ref]||"").trim()} onClick={()=>sendBriefingReply(ref)}>Senden</button>
                      </div>
                      <div style={{fontSize:11,color:C.muted,marginTop:4}}>{DIALOG_NOTICE}</div>
                    </>
                  )}
                </div>
              );
            };
            const thumbs=list=>(list||[]).length>0&&(
              <div style={{display:"flex",gap:6,flexWrap:"wrap",marginTop:6}}>
                {list.map((p,i)=><img key={i} src={p} alt="" onClick={()=>setLightbox({images:list,index:i})} style={{width:64,height:64,objectFit:"cover",borderRadius:6,cursor:"pointer"}}/>)}
              </div>
            );
            return (
            <div className="overlay" onClick={e=>{if(e.target===e.currentTarget)setBriefingView(null);}}>
              <div className="sheet legal-wizard" style={{paddingBottom:0}}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:6}}>
                  <div style={{fontFamily:"'Inter',sans-serif",fontSize:20,fontWeight:800,color:C.white}}>🔧 {d?.recipientLabel||"Werkstatt"}</div>
                  <button aria-label="Schließen" onClick={()=>setBriefingView(null)} style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",lineHeight:1}}>✕</button>
                </div>
                {!d?<div style={{color:C.muted,fontSize:14,padding:"20px 0"}}>Wird geladen …</div>:(
                  <>
                    <div style={{fontSize:12,color:C.muted,marginBottom:12}}>
                      Gesendet {new Date(d.createdAt).toLocaleDateString("de-DE")}{d.completedAt?` · Dokumentation abgeschlossen von ${d.completedBy} am ${new Date(d.completedAt).toLocaleDateString("de-DE")}`:" · Werkstatt dokumentiert noch"}
                    </div>
                    {d.findings.map((f,i)=>{
                      const it=(d.work?.items||{})[f.id];
                      const r=it&&RES[it.result];
                      return (
                        <div key={f.id} style={box}>
                          <div style={{fontSize:14,fontWeight:700,color:C.white}}>{i+1}. {f.title}</div>
                          {!it?<div style={{fontSize:12,color:C.muted,marginTop:2}}>Noch nicht dokumentiert</div>:(
                            <>
                              <div style={{fontSize:13,fontWeight:700,color:r[1],marginTop:3}}>{r[0]}</div>
                              {it.note&&<div style={{fontSize:13,color:C.white,lineHeight:1.45,whiteSpace:"pre-line",marginTop:2}}>{it.note}</div>}
                              <div style={{fontSize:12,color:C.muted,marginTop:2}}>{[it.parts&&"Teile: "+it.parts,it.cost!=null&&it.cost!==""&&Number(it.cost).toLocaleString("de-DE",{style:"currency",currency:"EUR"}),`${it.by}, ${new Date(it.at).toLocaleString("de-DE",{dateStyle:"short",timeStyle:"short"})}`].filter(Boolean).join(" · ")}</div>
                              {thumbs(it.photos)}
                            </>
                          )}
                          {dialog(f.id)}
                        </div>
                      );
                    })}
                    {(d.work?.extras||[]).length>0&&(
                      <>
                        <div style={{fontSize:14,fontWeight:800,color:C.white,margin:"14px 0 4px"}}>➕ Zusätzlich festgestellt</div>
                        <div style={{fontSize:12,color:C.muted,lineHeight:1.45,marginBottom:8}}>Hinweise der Werkstatt — <b style={{color:C.white}}>kein Auftrag</b>. Ob und was gemacht wird, klärst du direkt mit der Werkstatt. Du kannst die Punkte in deine Mängelliste übernehmen.</div>
                        {d.work.extras.map(x=>(
                          <div key={x.id} style={box}>
                            <div style={{fontSize:14,fontWeight:700,color:C.white}}>{x.title}</div>
                            <div style={{fontSize:12,color:C.muted}}>{[x.position,`${x.by}, ${new Date(x.at).toLocaleDateString("de-DE")}`].filter(Boolean).join(" · ")}</div>
                            {x.description&&<div style={{fontSize:13,color:C.white,lineHeight:1.45,whiteSpace:"pre-line",marginTop:2}}>{x.description}</div>}
                            {thumbs(x.photos)}
                            {dialog("x:"+x.id)}
                            {x.decision
                              ?<div style={{fontSize:12,color:C.muted,marginTop:6}}>{x.decision==="uebernehmen"?"✓ In deine Mängelliste übernommen":"Verworfen"}</div>
                              :<div style={{display:"flex",gap:8,marginTop:8}}>
                                <button className="btn" style={{flex:2,padding:"8px",fontSize:13}} onClick={()=>decideBriefingExtra(x.id,"uebernehmen")}>In Mängelliste übernehmen</button>
                                <button className="btn ghost" style={{flex:1,padding:"8px",fontSize:13}} onClick={()=>decideBriefingExtra(x.id,"verwerfen")}>Verwerfen</button>
                              </div>}
                          </div>
                        ))}
                      </>
                    )}
                    {d.completedAt&&!d.logbookTransferredAt&&(
                      <div style={{...box,borderColor:`${C.gold}66`,marginTop:14}}>
                        <div style={{fontSize:14,fontWeight:800,color:C.white,marginBottom:4}}>📋 Ins Logbuch übernehmen</div>
                        <div style={{fontSize:12,color:C.muted,lineHeight:1.5,marginBottom:8}}>
                          Übernimmt die Dokumentation der Werkstatt als Logbuch-Eintrag „Werkstatt dokumentiert“ und setzt erledigte Punkte auf „behoben“.
                          <b style={{color:C.white}}> Das ist keine Abnahme der Arbeiten.</b> Die Abnahme erfolgt vor Ort nach Sichtprüfung des Fahrzeugs.
                        </div>
                        <label style={{fontSize:12,fontWeight:700,color:C.muted,display:"block",marginBottom:4}}>Fahrzeug vor Ort geprüft am (optional)</label>
                        <input className="inp" type="date" value={briefingOnSite} onChange={e=>setBriefingOnSite(e.target.value)}
                          style={{padding:"9px 12px",fontSize:15,borderRadius:8,width:"100%",marginBottom:8,WebkitAppearance:"none",appearance:"none",minHeight:40}}/>
                        <button className="btn" style={{width:"100%",padding:"11px",fontSize:14}} onClick={transferBriefing}>Ins Logbuch übernehmen</button>
                      </div>
                    )}
                    {d.logbookTransferredAt&&<div style={{fontSize:13,color:C.green,margin:"10px 0"}}>✓ Am {new Date(d.logbookTransferredAt).toLocaleDateString("de-DE")} ins Logbuch übernommen</div>}
                  </>
                )}
                <div style={{height:16}}/>
              </div>
            </div>
            );
          })()}

          {/* ── Reparatur-Briefing zusammenstellen ── */}
          {briefingEdit&&briefingEdit.vehicleId===v.id&&(()=>{
            const b=briefingEdit, set=patch=>setBriefingEdit(p=>({...p,...patch}));
            const list=(findings[v.id]||[]).filter(x=>x.status!=="behoben");
            const lbl={fontSize:12,fontWeight:700,color:C.muted,marginBottom:4,display:"block"};
            const inpS={padding:"9px 12px",fontSize:15,borderRadius:8,minWidth:0,maxWidth:"100%",display:"block",width:"100%",marginBottom:10};
            const grants=(workshopGrants[v.id]||[]);
            return (
            <div className="overlay" onClick={e=>{if(e.target===e.currentTarget&&!briefingBusy)setBriefingEdit(null);}}>
              <div className="sheet legal-wizard" style={{paddingBottom:0}}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:6}}>
                  <div style={{fontFamily:"'Inter',sans-serif",fontSize:20,fontWeight:800,color:C.white}}>🔧 Reparatur-Briefing</div>
                  <button aria-label="Schließen" onClick={()=>setBriefingEdit(null)} style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",lineHeight:1}}>✕</button>
                </div>
                <div style={{fontSize:13,color:C.muted,lineHeight:1.5,marginBottom:12}}>Die Werkstatt bekommt einen Link mit Fotos, Videos und deiner Beschreibung — ohne Anmeldung, 30 Tage gültig, jederzeit zurückziehbar. Du siehst, wann sie ihn geöffnet hat.</div>
                <label style={lbl}>Welche Punkte?</label>
                <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:10,padding:"2px 12px",marginBottom:12}}>
                  {list.map((x,i)=>{
                    const on=b.selected.includes(x.id);
                    return (
                      <label key={x.id} style={{display:"flex",gap:10,alignItems:"center",padding:"9px 0",borderBottom:i<list.length-1?`1px solid ${C.border}`:"none",cursor:"pointer"}}>
                        <input type="checkbox" checked={on} onChange={()=>set({selected:on?b.selected.filter(id=>id!==x.id):[...b.selected,x.id]})}/>
                        <div style={{flex:1,minWidth:0}}>
                          <div style={{fontSize:14,color:C.white,fontWeight:600}}>{x.title}</div>
                          <div style={{fontSize:12,color:C.muted}}>{[x.position,(x.photos||[]).length&&`📷 ${x.photos.length}`,(x.videos||[]).length&&`🎥 ${x.videos.length}`].filter(Boolean).join(" · ")||"ohne Fotos"}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>
                <label style={lbl}>Werkstatt (nur für deine Übersicht)</label>
                <input className="inp" style={inpS} list={"ws-"+v.id} placeholder="z.B. Porsche Zentrum Koblenz" value={b.recipientLabel} onChange={e=>set({recipientLabel:e.target.value})}/>
                {grants.length>0&&<datalist id={"ws-"+v.id}>{grants.map(g=><option key={g.id} value={g.workshopName}/>)}</datalist>}
                <label style={lbl}>Deine Nachricht an die Werkstatt</label>
                <textarea className="inp" rows={3} maxLength={4000} style={inpS} placeholder="z.B. Bitte um Kostenvoranschlag. Das Geräusch tritt nur bei kaltem Motor auf." value={b.message} onChange={e=>set({message:e.target.value})}/>
                <label style={lbl}>Rückfragen an</label>
                <div style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) minmax(0,1fr)",gap:8}}>
                  <input className="inp" type="tel" style={inpS} placeholder="Telefon" value={b.phone} onChange={e=>set({phone:e.target.value})}/>
                  <input className="inp" type="email" style={inpS} placeholder="E-Mail" value={b.email} onChange={e=>set({email:e.target.value})}/>
                </div>
                <input className="inp" style={inpS} placeholder="Wunschtermin / Erreichbarkeit (optional)" value={b.preferred} onChange={e=>set({preferred:e.target.value})}/>
                <label style={{display:"flex",alignItems:"flex-start",gap:8,fontSize:14,color:C.white,marginBottom:6,lineHeight:1.45}}>
                  <input type="checkbox" style={{marginTop:3}} checked={b.includeFin} onChange={e=>set({includeFin:e.target.checked})}/>
                  <span>FIN mitsenden <span style={{color:C.muted,fontSize:12}}>(hilft bei der Teilebestellung)</span></span>
                </label>
                <div style={{position:"sticky",bottom:0,background:C.dark,margin:"8px -16px 0",padding:"12px 16px 16px",borderTop:`1px solid ${C.border}`}}>
                  <button type="button" className="btn" style={{width:"100%",padding:"12px",fontSize:15}} disabled={briefingBusy||!b.selected.length} onClick={sendBriefing}>
                    {briefingBusy?"Wird erstellt …":`Link erstellen (${b.selected.length} Punkt${b.selected.length===1?"":"e"})`}
                  </button>
                </div>
              </div>
            </div>
            );
          })()}
          {briefingResult&&briefingResult.vehicleId===v.id&&(
            <div className="overlay" onClick={e=>{if(e.target===e.currentTarget)setBriefingResult(null);}}>
              <div className="sheet" style={{textAlign:"center"}}>
                <div style={{fontSize:40,marginBottom:6}}>🔧</div>
                <div style={{fontFamily:"'Inter',sans-serif",fontSize:20,fontWeight:800,color:C.white,marginBottom:6}}>Briefing ist bereit</div>
                <div style={{fontSize:13,color:C.muted,lineHeight:1.5,marginBottom:12}}>Schick den Link per WhatsApp, E-Mail oder SMS an {briefingResult.label||"die Werkstatt"}. Wer den Link hat, kann das Briefing 30 Tage lang öffnen.</div>
                <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:8,padding:"8px 10px",fontSize:11,color:C.muted,overflowWrap:"anywhere",marginBottom:12,textAlign:"left"}}>{briefingResult.link}</div>
                <button className="btn" style={{width:"100%",padding:"12px",fontSize:15,marginBottom:8}} onClick={()=>shareBriefingLink(briefingResult.link,briefingResult.label)}>📤 Link teilen</button>
                <div style={{display:"flex",gap:8}}>
                  <a className="btn ghost" style={{flex:1,padding:"10px",fontSize:13,textDecoration:"none"}} href={`https://wa.me/?text=${encodeURIComponent("Reparatur-Briefing (Fotos, Videos, Beschreibung): "+briefingResult.link)}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>
                  <a className="btn ghost" style={{flex:1,padding:"10px",fontSize:13,textDecoration:"none"}} href={`mailto:?subject=${encodeURIComponent("Reparatur-Briefing")}&body=${encodeURIComponent("Guten Tag,\n\nhier mein Reparatur-Briefing mit Fotos, Videos und Beschreibung:\n"+briefingResult.link+"\n\nViele Grüße\n"+(me?.name||""))}`}>E-Mail</a>
                </div>
                <button onClick={()=>setBriefingResult(null)} style={{background:"none",border:"none",color:C.muted,fontSize:13,textDecoration:"underline",cursor:"pointer",marginTop:12}}>Fertig</button>
              </div>
            </div>
          )}

          {/* ── Mangel / Feststellung erfassen oder bearbeiten ── */}
          {findingEdit&&findingEdit.vehicleId===v.id&&(()=>{
            const f=findingEdit, set=patch=>setFindingEdit(p=>({...p,...patch}));
            const lbl={fontSize:12,fontWeight:700,color:C.muted,marginBottom:4,display:"block"};
            const inpS={padding:"9px 12px",fontSize:15,borderRadius:8,minWidth:0,maxWidth:"100%",display:"block",width:"100%",marginBottom:10};
            const dateS={...inpS,WebkitAppearance:"none",appearance:"none",minHeight:40};
            const chip=on=>({padding:"7px 10px",borderRadius:99,fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:"'Inter',sans-serif",
              background:on?`${C.blue}22`:C.card,color:on?C.white:C.muted,border:`1.5px solid ${on?C.blue:C.border}`});
            const cat=FINDING_CAT[f.category]||FINDING_CAT.sonstiges;
            const addPhotos=async files=>{
              const room=4-(f.photos||[]).length; const list=Array.from(files||[]).slice(0,Math.max(0,room));
              if(!list.length){ toast_("Maximal 4 Fotos","err"); return; }
              try{ const urls=await Promise.all(list.map(compressFindingPhoto)); setFindingEdit(p=>p&&({...p,photos:[...(p.photos||[]),...urls]})); }
              catch{ toast_("Foto konnte nicht gelesen werden","err"); }
            };
            return (
            <div className="overlay" onClick={e=>{if(e.target===e.currentTarget&&!findingBusy)setFindingEdit(null);}}>
              <div className="sheet legal-wizard" style={{paddingBottom:0}}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:10}}>
                  <div style={{fontFamily:"'Inter',sans-serif",fontSize:20,fontWeight:800,color:C.white}}>{f.id?"Eintrag bearbeiten":"🔍 Mangel / Feststellung"}</div>
                  <button aria-label="Schließen" onClick={()=>setFindingEdit(null)} style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",lineHeight:1}}>✕</button>
                </div>
                <label style={lbl}>Was für ein Punkt?</label>
                <div style={{display:"flex",flexWrap:"wrap",gap:6,marginBottom:12}}>
                  {FINDING_CATS.map(c=><button key={c.id} type="button" style={chip(f.category===c.id)} onClick={()=>set({category:c.id})}>{c.icon} {c.label}</button>)}
                </div>
                <label style={lbl}>Kurzbeschreibung *</label>
                <input className="inp" style={inpS} maxLength={160} placeholder={cat.hint} value={f.title} onChange={e=>set({title:e.target.value})}/>
                <label style={lbl}>Wo am Fahrzeug?</label>
                <select className="inp" style={inpS} value={f.position} onChange={e=>set({position:e.target.value})}>
                  <option value="">– bitte wählen –</option>
                  {FINDING_POSITIONS.map(p=><option key={p} value={p}>{p}</option>)}
                </select>
                <label style={lbl}>Fotos (max. 4)</label>
                <div style={{display:"flex",gap:6,flexWrap:"wrap",marginBottom:12}}>
                  {(f.photos||[]).map((ph,i)=>(
                    <div key={i} style={{position:"relative",width:72,height:72}}>
                      <img src={ph} alt="" style={{width:72,height:72,objectFit:"cover",borderRadius:8,display:"block"}}/>
                      <button aria-label="Foto entfernen" onClick={()=>set({photos:f.photos.filter((_,j)=>j!==i)})}
                        style={{position:"absolute",top:-6,right:-6,width:22,height:22,borderRadius:11,border:"none",background:C.red,color:"#fff",fontSize:13,lineHeight:"22px",cursor:"pointer",padding:0}}>×</button>
                    </div>
                  ))}
                  {(f.photos||[]).length<4&&(
                    <label style={{width:72,height:72,borderRadius:8,border:`1.5px dashed ${C.border}`,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",cursor:"pointer",color:C.muted,fontSize:11}}>
                      <span style={{fontSize:22}}>📷</span>Foto
                      <input type="file" accept="image/*" multiple style={{display:"none"}} onChange={e=>{addPhotos(e.target.files); e.target.value="";}}/>
                    </label>
                  )}
                </div>
                <label style={lbl}>Videos (max. {FINDING_MAX_VIDEOS}, je bis {FINDING_MAX_VIDEO_MB} MB ≈ 30 Sek.)</label>
                <div style={{fontSize:12,color:C.muted,marginBottom:6,lineHeight:1.45}}>Ideal für Geräusche, Vibrationen oder Warnleuchten — sprich dabei ruhig dazu, was auffällt.</div>
                {(f.videos||[]).map((vd,i)=>(
                  <div key={vd.path} style={{position:"relative",marginBottom:8}}>
                    {vd.url
                      ?<video src={vd.url} controls playsInline preload="metadata" style={{width:"100%",maxHeight:220,borderRadius:8,background:"#000",display:"block"}}/>
                      :<div style={{padding:"12px",borderRadius:8,background:C.card,color:C.muted,fontSize:13}}>🎥 {vd.name||"Video"}</div>}
                    <button aria-label="Video entfernen" onClick={()=>set({videos:f.videos.filter((_,j)=>j!==i)})}
                      style={{position:"absolute",top:6,right:6,width:26,height:26,borderRadius:13,border:"none",background:C.red,color:"#fff",fontSize:15,cursor:"pointer",padding:0}}>×</button>
                  </div>
                ))}
                {videoUpload&&(
                  <div style={{marginBottom:8}}>
                    <div style={{fontSize:12,color:C.muted,marginBottom:4}}>Lade „{videoUpload.name}“ hoch … {videoUpload.pct}%</div>
                    <div style={{height:4,background:C.border,borderRadius:2}}><div style={{height:4,width:videoUpload.pct+"%",background:C.red,borderRadius:2}}/></div>
                  </div>
                )}
                {(f.videos||[]).length<FINDING_MAX_VIDEOS&&!videoUpload&&(
                  <label style={{display:"block",textAlign:"center",padding:"10px",borderRadius:8,border:`1.5px dashed ${C.border}`,color:C.muted,fontSize:13,cursor:"pointer",marginBottom:12}}>
                    🎥 Video aufnehmen oder auswählen
                    <input type="file" accept="video/*" style={{display:"none"}} onChange={e=>{const fl=e.target.files?.[0]; e.target.value=""; addFindingVideo(fl);}}/>
                  </label>
                )}
                <div style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) minmax(0,1fr)",gap:8}}>
                  <div style={{minWidth:0}}><label style={lbl}>Festgestellt am</label><input className="inp" type="date" style={dateS} value={f.foundAt||""} onChange={e=>set({foundAt:e.target.value})}/></div>
                  <div style={{minWidth:0}}><label style={lbl}>Kilometerstand</label><input className="inp" inputMode="numeric" style={inpS} value={f.km} onChange={e=>set({km:e.target.value.replace(/[^0-9]/g,"")})}/></div>
                </div>
                <label style={lbl}>Details (optional)</label>
                <textarea className="inp" rows={2} maxLength={4000} style={inpS} value={f.description} onChange={e=>set({description:e.target.value})}/>
                <label style={lbl}>Status</label>
                <div style={{display:"flex",gap:6,marginBottom:12}}>
                  {Object.entries(FINDING_STATUS).map(([id,st])=>(
                    <button key={id} type="button" onClick={()=>set({status:id,...(id==="behoben"&&!f.fixedAt?{fixedAt:new Date().toISOString().slice(0,10)}:{})})}
                      style={{flex:1,padding:"9px 6px",borderRadius:10,fontSize:13,fontWeight:700,cursor:"pointer",
                        background:f.status===id?st.color+"33":C.card,color:f.status===id?C.white:C.muted,border:`1.5px solid ${f.status===id?st.color:C.border}`}}>{st.label}</button>
                  ))}
                </div>
                {f.status==="behoben"&&(
                  <>
                    <div style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) minmax(0,1fr)",gap:8}}>
                      <div style={{minWidth:0}}><label style={lbl}>Behoben am</label><input className="inp" type="date" style={dateS} value={f.fixedAt||""} onChange={e=>set({fixedAt:e.target.value})}/></div>
                      <div style={{minWidth:0}}><label style={lbl}>Kosten (€)</label><input className="inp" inputMode="decimal" style={inpS} value={f.cost} onChange={e=>set({cost:e.target.value.replace(",",".").replace(/[^0-9.]/g,"")})}/></div>
                    </div>
                    <label style={lbl}>Was wurde gemacht? Wer?</label>
                    <input className="inp" style={inpS} maxLength={1000} placeholder="z.B. Smart Repair, Felge aufbereitet bei …" value={f.fixNote} onChange={e=>set({fixNote:e.target.value})}/>
                    <label style={{display:"flex",alignItems:"center",gap:8,fontSize:14,color:C.white,marginBottom:10}}>
                      <input type="checkbox" checked={!!f.toLogbook} onChange={e=>set({toLogbook:e.target.checked})}/> Als Reparatur ins Logbuch übernehmen
                    </label>
                  </>
                )}
                <div style={{position:"sticky",bottom:0,background:C.dark,margin:"8px -16px 0",padding:"12px 16px 16px",borderTop:`1px solid ${C.border}`,display:"flex",gap:8}}>
                  {f.id&&<button type="button" className="btn ghost" style={{flex:1,padding:"12px",fontSize:15}} disabled={findingBusy} onClick={()=>deleteFinding(v.id,f.id,f.title)}>Löschen</button>}
                  <button type="button" className="btn" style={{flex:2,padding:"12px",fontSize:15}} disabled={findingBusy||!!videoUpload||!f.title.trim()}
                    onClick={()=>saveFinding(!!f.toLogbook)}>
                    {findingBusy?"Speichert …":"Speichern"}
                  </button>
                </div>
              </div>
            </div>
            );
          })()}

          {/* ── Rechtliche Ersteinschätzung (Unfall) – geführter Ablauf, Drittservice debug Rechtsanwälte ── */}
          {legalCaseEdit&&legalCaseEdit.vehicleId===v.id&&(()=>{
            const f=legalCaseEdit, set=patch=>setLegalCaseEdit(p=>({...p,...patch}));
            const lbl={fontSize:12,fontWeight:700,color:C.muted,marginBottom:4,display:"block"};
            // kompaktere Felder als die globale .inp-Klasse
            const inpS={padding:"9px 12px",fontSize:15,borderRadius:8,minWidth:0,maxWidth:"100%",display:"block",width:"100%"};
            const hint={fontSize:13,color:C.muted,lineHeight:1.5,marginBottom:12};
            const box={background:C.card,border:`1px solid ${C.border}`,borderRadius:10,padding:"10px 12px",marginBottom:12};
            const choice=on=>({flex:1,minWidth:0,padding:"10px 8px",borderRadius:10,fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:"'Inter',sans-serif",
              background:on?`${C.blue}22`:C.card,color:on?C.white:C.muted,border:`1.5px solid ${on?C.blue:C.border}`});
            // Auswahl aus den bereits angelegten Fahrzeugen – deren Daten werden übernommen
            const vehicleChoices = myVehicles.length ? myVehicles : [v];
            const av = vehicleChoices.find(x=>x.id===f.affectedVehicleId) || vehicles[f.affectedVehicleId] || v;
            const avRows = [["Fahrzeug",[av.hersteller,av.modell].filter(Boolean).join(" ")],["Kennzeichen",av.kennzeichen],["FIN",av.fin],["Baujahr",av.baujahr],["Kilometerstand",av.kilometerstand?av.kilometerstand+" km":""],["QAR-ID",av.qarId]].filter(([,val])=>val);

            const steps=legalStepsFor(f);
            const idx=Math.min(f.step||0, steps.length-1);
            const step=steps[idx];
            const go=i=>{ set({step:Math.max(0,Math.min(steps.length-1,i))}); document.querySelector(".legal-wizard")?.scrollTo?.(0,0); };
            const photosOf=cat=>(f.photos||[]).filter(p=>p.category===cat);

            const addPhotos=async(fileList,cat)=>{
              const room=LEGAL_MAX_PHOTOS-(f.photos||[]).filter(legalUserPhoto).length;
              const files=Array.from(fileList||[]).slice(0,Math.max(0,room));
              if(!files.length){ toast_(`Maximal ${LEGAL_MAX_PHOTOS} Fotos`,"err"); return; }
              try{
                const added=(await Promise.all(files.map(compressAccidentPhoto))).map(p=>({...p,category:cat}));
                setLegalCaseEdit(p=>p&&({...p,photos:[...(p.photos||[]),...added]}));
              }catch{ toast_("Foto konnte nicht gelesen werden","err"); }
            };
            const PhotoGrid=({cat,label="Foto"})=>(
              <div style={{display:"flex",gap:6,flexWrap:"wrap",marginBottom:12}}>
                {(f.photos||[]).map((ph,i)=>ph.category!==cat?null:(
                  <div key={i} style={{position:"relative",width:72,height:72}}>
                    <img src={ph.dataUrl} alt="" style={{width:72,height:72,objectFit:"cover",borderRadius:8,display:"block"}}/>
                    <button aria-label="Foto entfernen" onClick={()=>set({photos:f.photos.filter((_,j)=>j!==i)})}
                      style={{position:"absolute",top:-6,right:-6,width:22,height:22,borderRadius:11,border:"none",background:C.red,color:"#fff",fontSize:13,lineHeight:"22px",cursor:"pointer",padding:0}}>×</button>
                  </div>
                ))}
                <label style={{width:72,height:72,borderRadius:8,border:`1.5px dashed ${C.border}`,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",cursor:"pointer",color:C.muted,fontSize:11,textAlign:"center"}}>
                  <span style={{fontSize:22}}>📷</span>{label}
                  <input type="file" accept="image/*" multiple style={{display:"none"}} onChange={e=>{const fl=e.target.files; addPhotos(fl,cat); e.target.value="";}}/>
                </label>
              </div>
            );
            const setFault=patch=>set({faultAdmission:{...(f.faultAdmission||{}),...patch}});
            const setSignature=dataUrl=>{
              const rest=(f.photos||[]).filter(p=>p.category!=="unterschrift");
              if(!dataUrl){ set({photos:rest, faultAdmission:{...(f.faultAdmission||{}),mode:"digital",signedAt:null,text:null}}); return; }
              const img=new Image();
              // Text wird beim Unterschreiben eingefroren — gespeichert wird genau das, was unterschrieben wurde
              img.onload=()=>setLegalCaseEdit(p=>p&&({...p,
                photos:[...(p.photos||[]).filter(x=>x.category!=="unterschrift"),{dataUrl,w:img.width,h:img.height,name:"Unterschrift.jpg",category:"unterschrift"}],
                faultAdmission:{...(p.faultAdmission||{}),mode:"digital",signedAt:new Date().toISOString(),text:legalFaultText(p)}}));
              img.src=dataUrl;
            };
            // Unfallbericht: ausdrückliche Wahl (digital / Papier / überspringen);
            // ältere Entwürfe ohne Wahl werden aus den vorhandenen Daten abgeleitet
            const euChoice = f.euChoice || (f.europeanReportData?"digital":(f.europeanReport||(f.photos||[]).some(p=>p.category==="unfallbericht"))?"papier":null);
            const chooseEu = id => {
              if(id===euChoice) return;
              const hasDigital=!!f.europeanReportData, hasPaper=f.europeanReport||(f.photos||[]).some(p=>p.category==="unfallbericht");
              if(id!=="digital" && hasDigital && !window.confirm("Den angefangenen digitalen Unfallbericht verwerfen?")) return;
              if(id!=="papier" && hasPaper && !window.confirm("Foto/Angabe zum Papier-Unfallbericht verwerfen?")) return;
              setLegalCaseEdit(p=>p&&({...p, euChoice:id,
                ...(id!=="digital"?{europeanReportData:null}:{}),
                ...(id!=="papier"?{europeanReport:false}:{}),
                photos:(p.photos||[]).filter(x=>!(id!=="digital"&&/^eu_/.test(x.category||""))&&!(id!=="papier"&&x.category==="unfallbericht"))}));
            };
            const witnesses=f.witnesses||[];
            const setWitness=(i,patch)=>set({witnesses:witnesses.map((w,j)=>j===i?{...w,...patch}:w)});

            const save=async()=>{
              if(!f.description.trim()){toast_("Bitte beschreibe kurz, was passiert ist","err");go(steps.findIndex(s=>s.id==="hergang"));return;}
              if(!f.consentGiven){toast_("Bitte der Weitergabe an den Partner zustimmen","err");return;}
              const {vehicleId,affectedVehicleId,step:_s,euOpen:_e,euChoice:_c,...data}=f;
              if(!f.policeInvolved && f.europeanReportData && ["A","B"].some(sd=>euSigState(f,sd)==="veraltet")){
                toast_("Unfallbericht wurde nach der Unterschrift geändert — bitte neu unterschreiben lassen","err");
                go(steps.findIndex(s=>s.id==="polizei")); set({euOpen:true}); return;
              }
              data.europeanReport = !!f.europeanReport || euComplete(f);
              const vehicleData=Object.fromEntries(avRows);
              let faultAdmission=data.faultAdmission;
              const signed=(data.photos||[]).some(p=>p.category==="unterschrift");
              if(f.ownRole!=="verursacher" && faultAdmission?.mode==="digital" && signed && faultAdmission.text!==legalFaultText(f)){
                toast_("Angaben wurden nach der Unterschrift geändert — bitte neu unterschreiben lassen","err");
                go(steps.findIndex(s=>s.id==="schuld")); return;
              }
              if(faultAdmission?.mode==="digital" && !(data.photos||[]).some(p=>p.category==="unterschrift")) faultAdmission=null;
              if(faultAdmission?.mode==="papier" && !(data.photos||[]).some(p=>p.category==="schuldanerkenntnis")) faultAdmission=null;
              if(f.ownRole==="verursacher") faultAdmission=null;
              const draft={id:"L"+Date.now().toString(36).toUpperCase(),vehicleId:av.id,vehicleData,...data,faultAdmission,
                witnesses:witnesses.filter(w=>w.name||w.address||w.phone),
                photosAvailable:(data.photos||[]).length>0,partner:LEGAL_CASE_PARTNER.slug,consentGivenAt:new Date().toISOString(),createdAt:new Date().toISOString()};
              // Bei Fehlern bleibt der Fall mit "Erneut senden" in der Liste — Formular trotzdem schließen
              await submitLegalCase(draft);
              setLegalCaseEdit(null);
            };

            // Zusammenfassung für den letzten Schritt
            const fa=f.faultAdmission;
            const checks=[
              ["kennzeichen","Kennzeichen des Unfallgegners",!!f.otherPartyLicensePlate.trim(),f.otherPartyLicensePlate||"fehlt"],
              ["fotos","Fotos Fahrzeug des Gegners",photosOf("gegner").length>0,`${photosOf("gegner").length} Foto(s)`],
              ["fotos","Fotos der Unfallstelle",photosOf("unfallstelle").length>0,`${photosOf("unfallstelle").length} Foto(s)`],
              ["polizei","Polizei / Unfallbericht",f.policeInvolved||f.europeanReport||euComplete(f)||euChoice==="skip",f.policeInvolved?("Polizei vor Ort"+(f.policeReference?" · "+f.policeReference:"")):euComplete(f)?"Unfallbericht digital, von beiden unterschrieben":f.europeanReportData?"Unfallbericht begonnen – Unterschriften fehlen":f.europeanReport?"Unfallbericht (Papier) ausgefüllt":euChoice==="skip"?"Keine Polizei, Unfallbericht übersprungen":"offen"],
              ...(steps.some(s=>s.id==="schuld")?[["schuld","Schuldanerkenntnis",fa?.mode==="digital"?(photosOf("unterschrift").length>0&&fa.text===legalFaultText(f)):fa?.mode==="papier"?photosOf("schuldanerkenntnis").length>0:false,
                fa?.mode==="digital"&&photosOf("unterschrift").length?"digital unterschrieben":fa?.mode==="papier"&&photosOf("schuldanerkenntnis").length?"auf Papier (Foto)":"keins (optional)"]]:[]),
              ["zeugen","Zeugen",witnesses.some(w=>w.name),`${witnesses.filter(w=>w.name).length} notiert`],
              ["hergang","Unfallhergang",!!f.description.trim(),f.description.trim()?"beschrieben":"fehlt – Pflichtfeld"],
              ...(steps.some(s=>s.id==="regulierung")?[["regulierung","Regulierungsweg",!!f.settlementInfoSeen,SETTLEMENT_LABEL[f.settlementChoice||"offen"]]]:[]),
            ];

            const body = {
              start:(
                <>
                  <div style={{...box,borderColor:`${C.red}66`}}>
                    <div style={{fontSize:14,fontWeight:800,color:C.white,marginBottom:6}}>⚠️ Sicherheit geht vor</div>
                    <div style={{fontSize:13,color:C.white,lineHeight:1.6}}>
                      • Warnblinklicht an, Warnweste anziehen<br/>
                      • Unfallstelle mit dem Warndreieck absichern<br/>
                      • Bei Verletzten sofort den Notruf wählen
                    </div>
                    <a href="tel:112" style={{display:"block",textAlign:"center",marginTop:10,padding:"10px",borderRadius:10,background:C.red,color:"#fff",fontWeight:800,textDecoration:"none",fontSize:15}}>📞 Notruf 112</a>
                  </div>
                  <label style={lbl}>Wie warst du beteiligt?</label>
                  <div style={{display:"flex",gap:6,marginBottom:12}}>
                    {[["geschaedigter","Geschädigt"],["verursacher","Verursacht"],["unklar","Noch unklar"]].map(([id,l])=>(
                      <button key={id} type="button" style={choice(f.ownRole===id)} onClick={()=>set({ownRole:id})}>{l}</button>
                    ))}
                  </div>
                  <label style={lbl}>Betroffenes Fahrzeug</label>
                  <select className="inp" style={{...inpS,marginBottom:6}} value={av.id} onChange={e=>set({affectedVehicleId:e.target.value})}>
                    {vehicleChoices.map(x=><option key={x.id} value={x.id}>{[x.hersteller,x.modell].filter(Boolean).join(" ")}{x.kennzeichen?" · "+x.kennzeichen:""}</option>)}
                  </select>
                  <div style={{fontSize:11,color:C.muted,marginBottom:4}}>Fahrzeugdaten (FIN, Kennzeichen, km) werden aus deiner Akte übernommen.</div>
                </>
              ),
              kennzeichen:(
                <>
                  <div style={hint}><b style={{color:C.white}}>Das Wichtigste zuerst.</b> Über das Kennzeichen lassen sich Halter und Versicherung des anderen Fahrzeugs später immer ermitteln — auch wenn sonst nichts mehr klappt.</div>
                  <input className="inp" autoFocus placeholder="z.B. K-AB 1234" value={f.otherPartyLicensePlate}
                    onChange={e=>set({otherPartyLicensePlate:e.target.value.toUpperCase()})}
                    style={{...inpS,fontSize:24,fontWeight:800,letterSpacing:2,textAlign:"center",padding:"14px 12px",marginBottom:10,fontFamily:"monospace"}}/>
                  <label style={{...choice(false),display:"block",textAlign:"center",marginBottom:14}}>
                    📷 Kennzeichen zusätzlich fotografieren
                    <input type="file" accept="image/*" style={{display:"none"}} onChange={e=>{addPhotos(e.target.files,"gegner"); e.target.value="";}}/>
                  </label>
                  {photosOf("gegner").length>0&&<div style={{fontSize:12,color:C.green,marginBottom:10}}>✓ {photosOf("gegner").length} Foto(s) vom Fahrzeug des Gegners gespeichert</div>}
                  <label style={lbl}>Falls bekannt</label>
                  <input className="inp" style={{...inpS,marginBottom:8}} placeholder="Name des Fahrers / der Fahrerin" value={f.otherPartyName} onChange={e=>set({otherPartyName:e.target.value})}/>
                  <input className="inp" style={inpS} placeholder="Versicherung des Gegners" value={f.otherPartyInsurance} onChange={e=>set({otherPartyInsurance:e.target.value})}/>
                </>
              ),
              fotos:(
                <>
                  <div style={{fontSize:14,fontWeight:800,color:C.white,marginBottom:4}}>1. Fahrzeug des Unfallgegners — mit Kennzeichen</div>
                  <div style={hint}>Zuerst das andere Fahrzeug so fotografieren, dass Kennzeichen und Schaden zu sehen sind.</div>
                  <PhotoGrid cat="gegner"/>
                  <div style={{fontSize:14,fontWeight:800,color:C.white,marginBottom:4}}>2. Alles, was den Hergang zeigt</div>
                  <div style={{...hint,marginBottom:8}}>
                    • Gesamtübersicht aus mehreren Richtungen<br/>
                    • Endposition beider Fahrzeuge<br/>
                    • Schäden aus der Nähe<br/>
                    • Brems- und Schleifspuren, Splitter<br/>
                    • Verkehrszeichen, Ampeln, Sichtverhältnisse
                  </div>
                  <PhotoGrid cat="unfallstelle"/>
                  <div style={{fontSize:11,color:C.muted}}>{(f.photos||[]).filter(legalUserPhoto).length} von {LEGAL_MAX_PHOTOS} Fotos</div>
                </>
              ),
              polizei:(
                <>
                  <a href="tel:110" style={{display:"block",textAlign:"center",marginBottom:12,padding:"11px",borderRadius:10,background:C.red,color:"#fff",fontWeight:800,textDecoration:"none",fontSize:15}}>📞 Polizei rufen (110)</a>
                  <div style={{display:"flex",gap:6,marginBottom:12}}>
                    <button type="button" style={choice(f.policeInvolved)} onClick={()=>set({policeInvolved:true})}>Polizei ist da / war da</button>
                    <button type="button" style={choice(!f.policeInvolved&&f.policeChoice)} onClick={()=>set({policeInvolved:false,policeChoice:true})}>Polizei kommt nicht</button>
                  </div>
                  {f.policeInvolved&&(
                    <>
                      <label style={lbl}>Aktenzeichen / Vorgangsnummer (falls bekannt)</label>
                      <input className="inp" style={inpS} value={f.policeReference} onChange={e=>set({policeReference:e.target.value})}/>
                    </>
                  )}
                  {!f.policeInvolved&&f.policeChoice&&(
                    <>
                      <div style={{fontSize:14,fontWeight:800,color:C.white,marginBottom:4}}>Möchtest du den Europäischen Unfallbericht ausfüllen?</div>
                      <div style={hint}>Empfohlen, wenn keine Polizei kommt: Beide Seiten halten gemeinsam fest, was passiert ist. Das ist <b style={{color:C.white}}>kein Schuldanerkenntnis</b> und freiwillig.</div>
                      <div style={{display:"flex",gap:6,marginBottom:12}}>
                        {[["digital","Ja, hier digital"],["papier","Ja, auf Papier"],["skip","Nein, überspringen"]].map(([id,l])=>(
                          <button key={id} type="button" style={choice(euChoice===id)} onClick={()=>chooseEu(id)}>{l}</button>
                        ))}
                      </div>
                      {euChoice==="digital"&&(
                        <div style={box}>
                          <div style={{fontSize:13,color:C.white,lineHeight:1.6,marginBottom:10}}>
                            Füllt den Bericht gemeinsam aus — direkt hier auf dem Handy. Beide unterschreiben auf dem Display, der Unfallgegner bekommt sein Exemplar als PDF. Deine Daten und die Fahrzeugdaten sind schon eingetragen.
                          </div>
                          <button type="button" className="btn" style={{width:"100%",padding:"11px",fontSize:15}}
                            onClick={()=>set({euOpen:true,europeanReportData:f.europeanReportData||euReportInit(f,av,me,isDemo?DEMO_INSURANCE[av.id]:null)})}>
                            {f.europeanReportData?"📝 Unfallbericht weiter bearbeiten":"📝 Unfallbericht ausfüllen"}
                          </button>
                          {f.europeanReportData&&(
                            <div style={{fontSize:12,marginTop:8,color:euComplete(f)?C.green:C.amber}}>
                              {euComplete(f)?"✓ Von beiden unterschrieben":["A","B"].some(sd=>euSigState(f,sd)==="veraltet")?"Angaben nach der Unterschrift geändert — bitte neu unterschreiben":"Noch nicht von beiden unterschrieben"}
                            </div>
                          )}
                        </div>
                      )}
                      {euChoice==="papier"&&(
                        <>
                          <div style={hint}>Füllt das Papierformular gemeinsam aus (gibt es bei deiner Versicherung, oft im Handschuhfach), beide unterschreiben, jede Seite bekommt ein Exemplar.</div>
                          <label style={{display:"flex",alignItems:"center",gap:8,fontSize:14,color:C.white,marginBottom:10}}>
                            <input type="checkbox" checked={f.europeanReport} onChange={e=>set({europeanReport:e.target.checked})}/> Papier-Unfallbericht ist ausgefüllt und unterschrieben
                          </label>
                          <label style={lbl}>Foto vom ausgefüllten Bericht</label>
                          <PhotoGrid cat="unfallbericht" label="Bericht"/>
                        </>
                      )}
                      {euChoice==="skip"&&(
                        <div style={{fontSize:13,color:C.muted,lineHeight:1.5}}>Kein Problem — weiter mit „Weiter“. Wichtig sind vor allem Kennzeichen, Fotos und Zeugen.</div>
                      )}
                    </>
                  )}
                </>
              ),
              schuld:(
                <>
                  <div style={hint}>Erkennt der Unfallgegner an, den Unfall verursacht zu haben, kann er das hier bestätigen. <b style={{color:C.white}}>Freiwillig</b> — niemand muss unterschreiben.</div>
                  <div style={{display:"flex",gap:6,marginBottom:12}}>
                    <button type="button" style={choice(fa?.mode==="digital")} onClick={()=>setFault({mode:"digital",name:fa?.name||f.otherPartyName})}>Auf dem Handy</button>
                    <button type="button" style={choice(fa?.mode==="papier")} onClick={()=>setFault({mode:"papier"})}>Auf Papier</button>
                    <button type="button" style={choice(!fa?.mode)} onClick={()=>set({faultAdmission:null,photos:(f.photos||[]).filter(p=>p.category!=="unterschrift")})}>Keins</button>
                  </div>
                  {fa?.mode==="digital"&&(()=>{
                    const signedNow=photosOf("unterschrift").length>0;
                    const stale=signedNow&&fa.text&&fa.text!==legalFaultText(f);
                    return (
                    <>
                      <label style={lbl}>Name des Unfallgegners</label>
                      <input className="inp" style={{...inpS,marginBottom:8}} value={fa.name||""} onChange={e=>setFault({name:e.target.value})}/>
                      <div style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) minmax(0,1fr)",gap:8,marginBottom:8}}>
                        <div style={{minWidth:0}}><label style={lbl}>Unfalldatum</label><input className="inp" style={{...inpS,WebkitAppearance:"none",appearance:"none",minHeight:40}} type="date" value={f.accidentDate} onChange={e=>set({accidentDate:e.target.value})}/></div>
                        <div style={{minWidth:0}}><label style={lbl}>Unfallort</label><input className="inp" style={inpS} placeholder="z.B. Nürburg, B258" value={f.accidentLocation} onChange={e=>set({accidentLocation:e.target.value})}/></div>
                      </div>
                      <div style={{...box,fontSize:13,color:C.white,lineHeight:1.55}}>{signedNow&&!stale?fa.text:legalFaultText(f)}</div>
                      {stale&&<div style={{fontSize:12,color:C.amber,marginBottom:8}}>Die Angaben wurden nach der Unterschrift geändert. Bitte Unterschrift löschen und neu unterschreiben lassen.</div>}
                      <label style={lbl}>Unterschrift des Unfallgegners</label>
                      <SignaturePad onChange={setSignature}/>
                      {signedNow&&!stale&&<div style={{fontSize:12,color:C.green}}>✓ Unterschrift gespeichert</div>}
                    </>
                    );
                  })()}
                  {fa?.mode==="papier"&&(
                    <>
                      <div style={hint}>Kurz handschriftlich festhalten (Datum, Ort, Kennzeichen, „Ich erkenne an, den Unfall verschuldet zu haben“), unterschreiben lassen und fotografieren.</div>
                      <PhotoGrid cat="schuldanerkenntnis" label="Dokument"/>
                    </>
                  )}
                </>
              ),
              zeugen:(
                <>
                  <div style={hint}>Wer hat den Unfall gesehen? <b style={{color:C.white}}>Name und Anschrift</b> sind wichtig, eine Telefonnummer hilft zusätzlich.</div>
                  {witnesses.map((w,i)=>(
                    <div key={i} style={{...box,position:"relative"}}>
                      <button aria-label="Zeuge entfernen" onClick={()=>set({witnesses:witnesses.filter((_,j)=>j!==i)})}
                        style={{position:"absolute",top:6,right:8,background:"none",border:"none",color:C.muted,fontSize:18,cursor:"pointer"}}>×</button>
                      <div style={{fontSize:12,fontWeight:700,color:C.muted,marginBottom:6}}>Zeuge {i+1}</div>
                      <input className="inp" style={{...inpS,marginBottom:6}} placeholder="Vor- und Nachname" value={w.name||""} onChange={e=>setWitness(i,{name:e.target.value})}/>
                      <input className="inp" style={{...inpS,marginBottom:6}} placeholder="Straße, PLZ, Ort" value={w.address||""} onChange={e=>setWitness(i,{address:e.target.value})}/>
                      <input className="inp" style={inpS} type="tel" placeholder="Telefon (optional)" value={w.phone||""} onChange={e=>setWitness(i,{phone:e.target.value})}/>
                    </div>
                  ))}
                  {witnesses.length<10&&(
                    <button type="button" className="btn ghost" style={{width:"100%",padding:"10px",fontSize:14}} onClick={()=>set({witnesses:[...witnesses,{name:"",address:"",phone:""}]})}>+ Zeuge hinzufügen</button>
                  )}
                </>
              ),
              hergang:(
                <>
                  <div style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) minmax(0,1fr)",gap:8,marginBottom:8}}>
                    <div style={{minWidth:0}}><label style={lbl}>Datum</label><input className="inp" style={{...inpS,WebkitAppearance:"none",appearance:"none",minHeight:40}} type="date" value={f.accidentDate} onChange={e=>set({accidentDate:e.target.value})}/></div>
                    <div style={{minWidth:0}}><label style={lbl}>Ort</label><input className="inp" style={inpS} placeholder="z.B. Nürburg, B258" value={f.accidentLocation} onChange={e=>set({accidentLocation:e.target.value})}/></div>
                  </div>
                  <label style={lbl}>Was ist passiert? *</label>
                  <textarea className="inp" style={{...inpS,marginBottom:10}} rows={4} placeholder="z.B. Ich stand an der roten Ampel, das andere Fahrzeug ist von hinten aufgefahren." value={f.description} onChange={e=>set({description:e.target.value})}/>
                  <label style={{display:"flex",alignItems:"center",gap:8,fontSize:14,color:C.white,marginBottom:8}}>
                    <input type="checkbox" checked={f.injuries} onChange={e=>set({injuries:e.target.checked})}/> Es gab Verletzte
                  </label>
                  {f.injuries&&<textarea className="inp" style={inpS} rows={2} placeholder="Wer wurde wie verletzt? (kurz)" value={f.injuriesDescription} onChange={e=>set({injuriesDescription:e.target.value})}/>}
                </>
              ),
              regulierung:(()=>{
                const sensitive = vehicleValueSensitive(av);
                const nLog = (logbook[av.id]||[]).length, nFind = (findings[av.id]||[]).length;
                return (
                <>
                  <div style={hint}>Bei einem Haftpflichtschaden kannst du wählen, wie der Schaden festgestellt wird. Damit du frei entscheiden kannst, hier die wichtigsten Fakten:</div>
                  <div style={{...box,padding:"6px 12px"}}>
                    {SETTLEMENT_FACTS.map(([t,txt],i)=>(
                      <div key={t} style={{padding:"8px 0",borderBottom:i<SETTLEMENT_FACTS.length-1?`1px solid ${C.border}`:"none"}}>
                        <div style={{fontSize:13,fontWeight:700,color:C.white,marginBottom:2}}>{t}</div>
                        <div style={{fontSize:13,color:C.muted,lineHeight:1.5}}>{txt}</div>
                      </div>
                    ))}
                  </div>
                  {sensitive&&(
                    <div style={{...box,borderColor:`${C.gold}66`,background:`${C.gold}12`}}>
                      <div style={{fontSize:13,fontWeight:700,color:C.gold,marginBottom:4}}>🏁 Klassiker oder hochwertiges Fahrzeug</div>
                      <div style={{fontSize:13,color:C.white,lineHeight:1.5}}>
                        Hier kann die Wertminderung besonders ins Gewicht fallen. Ein unabhängiges Gutachten hält auch den Zustand vor dem Unfall fest.
                        {(nLog>0||nFind>0)&&<> Deine Akte belegt den Vorzustand zusätzlich: {[nLog&&`${nLog} Logbuch-Einträge`,nFind&&`${nFind} dokumentierte Mängel/Feststellungen`].filter(Boolean).join(", ")}.</>}
                      </div>
                    </div>
                  )}
                  <label style={lbl}>Wie möchtest du vorgehen?</label>
                  {SETTLEMENT_OPTIONS.map(o=>{ const on=(f.settlementChoice||"offen")===o.id && f.settlementInfoSeen; return (
                    <button key={o.id} type="button" onClick={()=>set({settlementChoice:o.id,settlementInfoSeen:true})}
                      style={{...choice(on),width:"100%",display:"flex",gap:10,alignItems:"center",textAlign:"left",padding:"10px 12px",marginBottom:6,flex:"none"}}>
                      <span style={{fontSize:20}}>{o.icon}</span>
                      <span style={{flex:1,minWidth:0}}>
                        <span style={{display:"block",fontSize:14,color:C.white}}>{o.label}</span>
                        <span style={{display:"block",fontSize:12,fontWeight:500,color:C.muted}}>{o.sub}</span>
                      </span>
                      {on&&<span style={{color:C.blue,fontSize:16}}>✓</span>}
                    </button>
                  );})}
                  <div style={{fontSize:11,color:C.muted,lineHeight:1.45,marginTop:6}}>{SETTLEMENT_DISCLAIMER}</div>
                </>
                );
              })(),
              absenden:(
                <>
                  <div style={{...box,padding:"4px 12px"}}>
                    {checks.map(([sid,l,ok,detail],i)=>(
                      <div key={i} onClick={()=>go(steps.findIndex(s=>s.id===sid))}
                        style={{display:"flex",gap:10,alignItems:"center",padding:"8px 0",borderBottom:i<checks.length-1?`1px solid ${C.border}`:"none",cursor:"pointer"}}>
                        <span style={{fontSize:15,color:ok?C.green:C.muted,width:18}}>{ok?"✓":"○"}</span>
                        <div style={{flex:1,minWidth:0}}>
                          <div style={{fontSize:13,color:C.white,fontWeight:600}}>{l}</div>
                          <div style={{fontSize:11,color:C.muted,overflowWrap:"anywhere"}}>{detail}</div>
                        </div>
                        <span style={{color:C.muted,fontSize:14}}>›</span>
                      </div>
                    ))}
                  </div>
                  <label style={lbl}>Rückruf durch die Kanzlei</label>
                  <div style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) minmax(0,1fr)",gap:8,marginBottom:8}}>
                    <input className="inp" style={inpS} type="tel" placeholder="Telefonnummer" value={f.callbackPhone} onChange={e=>set({callbackPhone:e.target.value})}/>
                    <input className="inp" style={inpS} placeholder="Bevorzugte Zeit" value={f.callbackPreferredTime} onChange={e=>set({callbackPreferredTime:e.target.value})}/>
                  </div>
                  <textarea className="inp" style={{...inpS,marginBottom:12}} rows={2} placeholder="Anmerkungen (optional)" value={f.notes} onChange={e=>set({notes:e.target.value})}/>
                  <label style={{...box,display:"flex",alignItems:"flex-start",gap:8,fontSize:13,color:C.white,lineHeight:1.5,marginBottom:8}}>
                    <input type="checkbox" style={{marginTop:3}} checked={f.consentGiven} onChange={e=>set({consentGiven:e.target.checked})}/>
                    <span>{LEGAL_CONSENT_TEXT(LEGAL_CASE_PARTNER.name)}</span>
                  </label>
                  <div style={{fontSize:11,color:C.muted,lineHeight:1.45}}>{LEGAL_CASE_PARTNER.disclosure}</div>
                </>
              ),
            }[step.id];

            const last=idx===steps.length-1;
            if(f.euOpen&&f.europeanReportData) return (
              <EuReportEditor f={f} set={set} setEdit={setLegalCaseEdit} onClose={()=>set({euOpen:false})}
                onSkip={()=>{ if(!window.confirm("Unfallbericht nicht ausfüllen? Bisherige Eingaben im Bericht werden verworfen.")) return;
                  setLegalCaseEdit(p=>p&&({...p,euOpen:false,euChoice:"skip",europeanReportData:null,photos:(p.photos||[]).filter(x=>!/^eu_/.test(x.category||""))})); }}
                pdfBusy={legalPdfBusy==="eu"} onPdf={()=>legalCasePdf({...f,id:"eu",vehicleData:Object.fromEntries(avRows)},"eu")}/>
            );
            return (
            <div className="overlay" onClick={e=>{if(e.target===e.currentTarget)closeLegalWizard();}}>
              <div className="sheet legal-wizard" style={{paddingBottom:0}}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8}}>
                  <div style={{fontSize:12,fontWeight:700,color:C.muted}}>⚖️ Nach einem Unfall · Schritt {idx+1} von {steps.length}</div>
                  <button aria-label="Schließen" onClick={closeLegalWizard}
                    style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1}}>✕</button>
                </div>
                <div style={{display:"flex",gap:3,marginBottom:12}}>
                  {steps.map((s,i)=>(
                    <button key={s.id} aria-label={s.title} onClick={()=>go(i)}
                      style={{flex:1,height:4,borderRadius:2,border:"none",padding:0,cursor:"pointer",background:i<=idx?C.blue:C.border}}/>
                  ))}
                </div>
                <div style={{fontFamily:"'Inter',sans-serif",fontSize:20,fontWeight:800,color:C.white,marginBottom:10}}>{step.title}</div>
                {body}
                <div style={{position:"sticky",bottom:0,background:C.dark,margin:"14px -16px 0",padding:"12px 16px 16px",borderTop:`1px solid ${C.border}`,display:"flex",gap:8}}>
                  {idx>0&&<button type="button" className="btn ghost" style={{flex:1,padding:"12px",fontSize:15}} onClick={()=>go(idx-1)}>‹ Zurück</button>}
                  {!last&&<button type="button" className="btn" style={{flex:2,padding:"12px",fontSize:15}} onClick={()=>go(idx+1)}>Weiter →</button>}
                  {last&&<button type="button" className="btn" style={{flex:2,padding:"12px",fontSize:15}} disabled={legalSubmitBusy||!f.description.trim()||!f.consentGiven} onClick={save}>
                    {legalSubmitBusy?"Wird gesendet…":"Ersteinschätzung anfragen"}
                  </button>}
                </div>
              </div>
            </div>
            );
          })()}

          {/* ── Notfallprofil bearbeiten/anlegen ── */}
          {showEmergencyEdit&&showEmergencyEdit.vehicleId===v.id&&(
            <div className="overlay" onClick={e=>{if(e.target===e.currentTarget)setShowEmergencyEdit(null);}}>
              <div className="sheet" style={{maxHeight:"90vh",overflowY:"auto"}}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:14}}>
                  <div style={{fontFamily:"'Inter',sans-serif",fontSize:22,fontWeight:800,color:C.white}}>
                    {showEmergencyEdit.id?"Notfallprofil bearbeiten":"🆘 Notfallprofil anlegen"}
                  </div>
                  <button onClick={()=>setShowEmergencyEdit(null)}
                    style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1,flexShrink:0}}>✕</button>
                </div>

                <div style={{display:"flex",gap:12,marginBottom:14,alignItems:"center"}}>
                  <label style={{width:64,height:64,borderRadius:12,background:C.card,border:`1.5px dashed ${C.border}`,
                    display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer",flexShrink:0,overflow:"hidden"}}>
                    {showEmergencyEdit.photoUrl?
                      <img src={showEmergencyEdit.photoUrl} alt="" style={{width:"100%",height:"100%",objectFit:"cover"}}/>
                      :<span style={{fontSize:22}}>📷</span>}
                    <input type="file" accept="image/*" style={{display:"none"}}
                      onChange={e=>{const f=e.target.files?.[0]; if(f) handleImageUpload(f,url=>setShowEmergencyEdit(p=>({...p,photoUrl:url})));}}/>
                  </label>
                  <input className="inp" placeholder="Name der Person" style={{flex:1}}
                    value={showEmergencyEdit.name||""} onChange={e=>setShowEmergencyEdit(p=>({...p,name:e.target.value}))}/>
                </div>

                <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:10}}>
                  <input className="inp" type="date" placeholder="Geburtsdatum"
                    value={showEmergencyEdit.birthDate||""} onChange={e=>setShowEmergencyEdit(p=>({...p,birthDate:e.target.value}))}/>
                  <input className="inp" placeholder="Blutgruppe, z.B. A+"
                    value={showEmergencyEdit.bloodType||""} onChange={e=>setShowEmergencyEdit(p=>({...p,bloodType:e.target.value}))}/>
                </div>
                <input className="inp" placeholder="Allergien (oder 'keine bekannt')" style={{marginBottom:10}}
                  value={showEmergencyEdit.allergies||""} onChange={e=>setShowEmergencyEdit(p=>({...p,allergies:e.target.value}))}/>
                <input className="inp" placeholder="Medikamente (oder 'keine')" style={{marginBottom:10}}
                  value={showEmergencyEdit.medications||""} onChange={e=>setShowEmergencyEdit(p=>({...p,medications:e.target.value}))}/>
                <input className="inp" placeholder="Vorerkrankungen (oder 'keine')" style={{marginBottom:14}}
                  value={showEmergencyEdit.conditions||""} onChange={e=>setShowEmergencyEdit(p=>({...p,conditions:e.target.value}))}/>

                <div style={{fontSize:13,fontWeight:700,color:C.muted,letterSpacing:.4,marginBottom:8}}>Notfallkontakte</div>
                {(showEmergencyEdit.contacts||[]).map((c,i)=>(
                  <div key={i} style={{display:"flex",gap:6,marginBottom:8}}>
                    <input className="inp" placeholder="Name" style={{flex:2}} value={c.name}
                      onChange={e=>setShowEmergencyEdit(p=>({...p,contacts:p.contacts.map((x,j)=>j===i?{...x,name:e.target.value}:x)}))}/>
                    <input className="inp" placeholder="Beziehung" style={{flex:1}} value={c.relationship}
                      onChange={e=>setShowEmergencyEdit(p=>({...p,contacts:p.contacts.map((x,j)=>j===i?{...x,relationship:e.target.value}:x)}))}/>
                    <input className="inp" placeholder="Telefon" style={{flex:2}} value={c.phone}
                      onChange={e=>setShowEmergencyEdit(p=>({...p,contacts:p.contacts.map((x,j)=>j===i?{...x,phone:e.target.value}:x)}))}/>
                    <button onClick={()=>setShowEmergencyEdit(p=>({...p,contacts:p.contacts.filter((_,j)=>j!==i)}))}
                      style={{background:"none",border:"none",color:C.red,fontSize:16,cursor:"pointer",padding:"0 4px"}}>✕</button>
                  </div>
                ))}
                <button onClick={()=>setShowEmergencyEdit(p=>({...p,contacts:[...(p.contacts||[]),{name:"",relationship:"",phone:""}]}))}
                  style={{background:"none",border:"none",color:C.gold,fontSize:14,fontWeight:700,cursor:"pointer",marginBottom:16}}>
                  + Kontakt hinzufügen
                </button>

                <div style={{fontSize:13,fontWeight:700,color:C.muted,letterSpacing:.4,marginBottom:6}}>4-stelliger Zugangscode</div>
                <input className="inp" placeholder="z.B. 4271" inputMode="numeric" maxLength={4} style={{marginBottom:6,fontFamily:"monospace",letterSpacing:1.5,fontSize:18,textAlign:"center"}}
                  value={showEmergencyEdit.accessCode||""} onChange={e=>setShowEmergencyEdit(p=>({...p,accessCode:e.target.value.replace(/\D/g,"").slice(0,4)}))}/>
                <div style={{fontSize:12,color:C.muted,marginBottom:16,lineHeight:1.5}}>
                  Notiere diesen Code auf dem Aufkleber hinter dem QR-Code — "Nur im Notfall abziehen".
                </div>

                <button className="btn" style={{width:"100%",marginBottom:8}} disabled={emergencyEditBusy}
                  onClick={()=>saveEmergencyProfileNow(v.id, showEmergencyEdit)}>
                  {emergencyEditBusy?"…":"Speichern"}
                </button>
                {showEmergencyEdit.id&&(
                  <button className="btn ghost" style={{width:"100%",color:C.red,borderColor:`${C.red}44`}} disabled={emergencyEditBusy}
                    onClick={()=>deleteEmergencyProfileNow(showEmergencyEdit.id, v.id)}>
                    Profil löschen
                  </button>
                )}
              </div>
            </div>
          )}

          {/* ── Eigentumsübertragung: Verkäufer-Sicht ── */}
          {showTransferPanel===v.id&&(
            <div className="overlay" onClick={e=>{if(e.target===e.currentTarget)setShowTransferPanel(null);}}>
              <div className="sheet">
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:4}}>
                  <div style={{fontFamily:"'Inter',sans-serif",fontSize:22,fontWeight:800,color:C.white}}>🔑 Fahrzeug übertragen</div>
                  <button onClick={()=>setShowTransferPanel(null)}
                    style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1,flexShrink:0}}>✕</button>
                </div>
                <div style={{fontSize:14,color:C.muted,marginBottom:16,lineHeight:1.6}}>
                  Die QAR-ID ({v.qarId}) bleibt erhalten — wie eine FIN. Logbuch und Fotos gehen mit, nur der Eigentümer wechselt.
                </div>

                {!pendingTransfer&&(
                  <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:10,padding:"12px 14px",fontSize:14,color:C.muted,lineHeight:1.7}}>
                    <div style={{fontWeight:700,color:C.white,marginBottom:6}}>So funktioniert die Übertragung:</div>
                    <div style={{marginBottom:8}}><b>Vor Ort gemeinsam:</b> Der Käufer scannt den QR-Code direkt am Fahrzeug — das startet den Vorgang automatisch. Du bestätigst anschließend hier.</div>
                    <div><b>Ohne gemeinsame Anwesenheit:</b> Der Käufer stellt über sein eigenes Konto einen Antrag. Du erhältst dann eine Anfrage zur Bestätigung.</div>
                  </div>
                )}

                {pendingTransfer&&(
                  <>
                    <div style={{background:`${C.gold}11`,border:`1px solid ${C.gold}44`,borderRadius:10,padding:"12px 14px",marginBottom:14}}>
                      <div style={{fontSize:14,fontWeight:700,color:C.gold,marginBottom:4}}>
                        {pendingTransfer.mode==="buyer_requested"?"Übernahme-Antrag liegt vor":"Käufer wartet vor Ort auf deine Bestätigung"}
                      </div>
                      <div style={{fontSize:13,color:C.muted,lineHeight:1.6}}>
                        Gültig bis {new Date(pendingTransfer.expiresAt).toLocaleDateString("de-DE",{day:"2-digit",month:"2-digit",year:"numeric"})} — danach wird der QR-Code inaktiv, falls nicht abgeschlossen.
                      </div>
                    </div>
                    <button className="btn" style={{width:"100%",marginBottom:8}} disabled={transferBusy}
                      onClick={()=>setShowSellerConfirm(pendingTransfer)}>
                      Übertragung bestätigen
                    </button>
                    <button className="btn ghost" style={{width:"100%",color:C.red,borderColor:`${C.red}44`}} disabled={transferBusy}
                      onClick={()=>cancelTransfer(pendingTransfer.id, v.id)}>
                      Übertragung abbrechen
                    </button>
                  </>
                )}
              </div>
            </div>
          )}

          {/* ── Verkäufer-Bestätigungsdialog mit rechtlichem Opt-in ── */}
          {showSellerConfirm&&showSellerConfirm.id&&(
            <div className="overlay" onClick={e=>{if(e.target===e.currentTarget)setShowSellerConfirm(null);}}>
              <div className="sheet">
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:14}}>
                  <div style={{fontFamily:"'Inter',sans-serif",fontSize:22,fontWeight:800,color:C.white}}>Übertragung bestätigen</div>
                  <button onClick={()=>setShowSellerConfirm(null)}
                    style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1,flexShrink:0}}>✕</button>
                </div>
                <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:10,padding:"14px",marginBottom:16,fontSize:14,color:C.muted,lineHeight:1.7}}>
                  „Ich übertrage die digitale QAR-Akte dieses Fahrzeugs (Fotos, Logbuch-Einträge, Punkte-Historie) an den von mir bestätigten neuen Eigentümer. Mir ist bewusst, dass diese Übertragung unabhängig vom zivilrechtlichen Kaufvertrag über das Fahrzeug erfolgt und diesen weder ersetzt noch beeinflusst. Ich bestätige, dass ich zur Übertragung berechtigt bin. Mir ist bewusst, dass ich für die Prüfung und Bereinigung persönlicher Daten in Fotos, Notizen und Dokumenten dieser Akte selbst verantwortlich bin — nicht entfernte Inhalte gehen mit der Übertragung an den neuen Eigentümer über."
                </div>
                <button className="btn" style={{width:"100%",marginBottom:8}} disabled={transferBusy}
                  onClick={()=>confirmAsSeller(showSellerConfirm,true,v.id)}>
                  {transferBusy?"…":"Ich stimme zu und übertrage"}
                </button>
                <button className="btn ghost" style={{width:"100%"}} onClick={()=>setShowSellerConfirm(null)}>Zurück</button>
              </div>
            </div>
          )}

          {/* ── Verkaufsbörse: Angebot hinzufügen/bearbeiten ── */}
          {showAddListing&&(typeof showAddListing==="object"?showAddListing.vehicleId:showAddListing)===v.id&&(
            <div className="overlay" onClick={e=>{if(e.target===e.currentTarget)setShowAddListing(null);}}>
              <div className="sheet">
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:16}}>
                  <div style={{fontFamily:"'Inter',sans-serif",fontSize:22,fontWeight:800,color:C.white}}>
                    {typeof showAddListing==="object"&&showAddListing.editId ? "Angebot bearbeiten" : "Neues Angebot"}
                  </div>
                  <button onClick={()=>setShowAddListing(null)}
                    style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1,flexShrink:0}}>✕</button>
                </div>
                <div style={{fontSize:15,fontWeight:700,color:C.muted,marginBottom:8,letterSpacing:.2}}>Kategorie</div>
                <div style={{display:"flex",gap:6,marginBottom:14,flexWrap:"wrap"}}>
                  {Object.entries(LISTING_CATEGORY_LABELS).map(([key,label])=>(
                    <button key={key} onClick={()=>setListingForm(p=>({...p,category:key}))}
                      style={{padding:"8px 14px",borderRadius:8,border:`1.5px solid ${listingForm.category===key?C.blue:C.border}`,
                        background:listingForm.category===key?`${C.blue}22`:"transparent",
                        color:listingForm.category===key?C.blue:C.muted,fontSize:14,fontWeight:700,
                        cursor:"pointer",fontFamily:"'Inter',sans-serif"}}>
                      {label}
                    </button>
                  ))}
                </div>

                {/* ── Zusammenhang mit Live-Status + Sichtbarkeit — nur bei
                     Kategorie "auto" relevant, da nur diese den Status
                     automatisch mitsetzt (siehe saveListing). ── */}
                {listingForm.category==="auto"&&(()=>{
                  const targetId = listingForm.linkedVehicleId||v.id;
                  const tv = vehicles[targetId];
                  const tvPriv = tv?.privacy||DEF_PRIVACY;
                  const statusHidden = tvPriv.pub_status===false;
                  return (
                    <div style={{background:statusHidden?`${C.amber}11`:`${C.green}0d`,
                      border:`1px solid ${statusHidden?C.amber+"44":C.green+"33"}`,
                      borderRadius:9,padding:"10px 12px",marginBottom:14,display:"flex",gap:9,alignItems:"flex-start"}}>
                      <span style={{fontSize:14,flexShrink:0}}>{statusHidden?"🔒":"💰"}</span>
                      <div style={{fontSize:13,color:statusHidden?"#ddb877":"#8c8",lineHeight:1.6}}>
                        {statusHidden
                          ? <>Setzt automatisch den Live-Status "Zu verkaufen" — der ist aber gerade in den <b>Privatsphäre-Einstellungen ausgeblendet</b>. Besucher sehen weder Status noch dieses Angebot beim QR-Scan.</>
                          : <>Legt automatisch den Live-Status "Zu verkaufen" für dieses Fahrzeug an — sichtbar beim QR-Scan.</>}
                      </div>
                    </div>
                  );
                })()}

                {/* Bei "Auto": Auswahl aus der eigenen Flotte statt Freitext —
                    stellt sicher, dass bewusst das richtige Fahrzeug gewählt
                    wird, unabhängig davon, in wessen Akte man sich gerade befindet. */}
                {listingForm.category==="auto"&&(
                  <>
                    <div style={{fontSize:15,fontWeight:700,color:C.muted,marginBottom:8,letterSpacing:.2}}>Welches Fahrzeug?</div>
                    <select className="inp" style={{marginBottom:14}}
                      value={listingForm.linkedVehicleId||v.id}
                      onChange={e=>setListingForm(p=>({...p,linkedVehicleId:e.target.value}))}>
                      {myVehicles.map(mv=>(
                        <option key={mv.id} value={mv.id}>{mv.hersteller} {mv.modell} {mv.kennzeichen?`(${mv.kennzeichen})`:""}</option>
                      ))}
                    </select>
                  </>
                )}

                {/* Bei Felgen/Reifen und Sonstiges: Bild-Upload, da hier kein
                    eigenes Fahrzeug mit vorhandenen Fotos existiert. */}
                {(listingForm.category==="felgen_reifen"||listingForm.category==="sonstiges")&&(
                  <>
                    <div style={{fontSize:15,fontWeight:700,color:C.muted,marginBottom:8,letterSpacing:.2}}>Foto</div>
                    <div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:14}}>
                      {(listingForm.images||[]).map((img,i)=>(
                        <div key={i} style={{position:"relative"}}>
                          <img src={img} alt="" style={{width:72,height:72,objectFit:"cover",borderRadius:8}}/>
                          <button onClick={()=>setListingForm(p=>({...p,images:p.images.filter((_,j)=>j!==i)}))}
                            style={{position:"absolute",top:-4,right:-4,background:C.red,border:"2px solid #0a0a0a",
                              color:"#fff",fontSize:9,width:17,height:17,borderRadius:"50%",cursor:"pointer",
                              display:"flex",alignItems:"center",justifyContent:"center",fontWeight:700}}>✕</button>
                        </div>
                      ))}
                      <label style={{width:72,height:72,background:C.card,border:`1.5px dashed ${C.border}`,borderRadius:8,
                        display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",cursor:"pointer",gap:2}}>
                        <input type="file" accept="image/*" style={{display:"none"}}
                          onChange={e=>{const f=e.target.files?.[0]; if(f) handleImageUpload(f,url=>setListingForm(p=>({...p,images:[...(p.images||[]),url]})));}}/>
                        <span style={{fontSize:20}}>{imgUploading?"⏳":"📷"}</span>
                      </label>
                    </div>
                  </>
                )}

                <div style={{fontSize:15,fontWeight:700,color:C.muted,marginBottom:8,letterSpacing:.2}}>Preis</div>
                <input className="inp" type="number" inputMode="decimal" placeholder="€ (leer lassen für VB)" style={{marginBottom:14}}
                  value={listingForm.price} onChange={e=>setListingForm(p=>({...p,price:e.target.value}))}/>

                <div style={{fontSize:15,fontWeight:700,color:C.muted,marginBottom:8,letterSpacing:.2}}>Beschreibung</div>
                <textarea className="inp" placeholder="Zustand, Details, Kontaktwunsch …" rows={3} style={{marginBottom:16,resize:"vertical"}}
                  value={listingForm.description} onChange={e=>setListingForm(p=>({...p,description:e.target.value}))}/>

                <button className="btn" style={{width:"100%"}} onClick={saveListing}>
                  {typeof showAddListing==="object"&&showAddListing.editId ? "Speichern ✓" : "Inserieren ✓"}
                </button>
              </div>
            </div>
          )}

          {renderWantedSheet()}

          {/* ── Dokumenten-Scanner: Historie digitalisieren (Wartung/Reparatur/
               Rechnung/Versicherung) — muss INNERHALB des vehicle-Screen-Blocks
               liegen, sonst ist er nicht erreichbar solange man in der
               Fahrzeugakte ist (früher Bug: Dialog lag im Haupt-Return, hinter
               einem früheren "return", das nie erreicht wurde). ── */}
          {docScanOpen&&(
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.92)",zIndex:950,
          display:"flex",alignItems:"center",justifyContent:"center",padding:"18px"}}
          onClick={e=>{if(e.target===e.currentTarget&&!docScanBusy){setDocScanOpen(false);setDocScanResult(null);}}}>
          <div onClick={e=>e.stopPropagation()}
            style={{background:C.dark,border:`1px solid ${C.border}`,borderRadius:16,
              padding:"22px 18px",maxWidth:440,width:"100%",maxHeight:"88vh",overflowY:"auto"}}>

            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:6}}>
              <div>
                <div style={{fontFamily:"'Inter',sans-serif",fontSize:22,fontWeight:900,color:C.white}}>
                  📄 Beleg digitalisieren
                </div>
                <div style={{fontSize:13,color:C.muted,marginTop:1}}>Auch Dokumente aus der Vergangenheit — nicht nur ab heute</div>
              </div>
              {!docScanBusy&&(
                <button onClick={()=>{setDocScanOpen(false);setDocScanResult(null);}}
                  style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1}}>✕</button>
              )}
            </div>

            <div style={{background:"#22c55e0d",border:"1px solid #22c55e33",borderRadius:9,padding:"10px 12px",margin:"14px 0",display:"flex",gap:9,alignItems:"flex-start"}}>
              <span style={{fontSize:15,flexShrink:0}}>🔒</span>
              <div style={{fontSize:13,color:"#8c8",lineHeight:1.6}}>
                Es werden <strong style={{color:"#afa"}}>keine Kontodaten, IBAN oder Namen Dritter</strong> ausgelesen — nur Datum, Betrag, Werkstatt und eine kurze Beschreibung. Das Bild bleibt beim Eintrag gespeichert, damit du das Original später einsehen kannst.
              </div>
            </div>

            {!docScanBusy&&!docScanResult&&(
              <>
                <div style={{marginBottom:14}}>
                  <div style={{fontSize:15,fontWeight:700,color:C.muted,marginBottom:8,letterSpacing:.2}}>Art des Belegs</div>
                  <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
                    {Object.entries(CATEGORY_LABELS).map(([key,label])=>(
                      <button key={key} onClick={()=>setDocScanCategory(key)}
                        style={{padding:"8px 14px",borderRadius:8,border:`1.5px solid ${docScanCategory===key?C.blue:C.border}`,
                          background:docScanCategory===key?`${C.blue}22`:"transparent",
                          color:docScanCategory===key?C.blue:C.muted,fontSize:14,fontWeight:700,
                          cursor:"pointer",fontFamily:"'Inter',sans-serif"}}>
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div style={{background:C.card,border:`1px dashed ${C.border}`,borderRadius:12,padding:"24px 16px",textAlign:"center",marginBottom:12}}>
                  <div style={{fontSize:38,marginBottom:8}}>📄</div>
                  <div style={{fontSize:14,color:C.muted,lineHeight:1.6,marginBottom:16}}>
                    Gutes Licht, das ganze Dokument im Bild — auch alte, vergilbte Belege funktionieren meist gut.
                  </div>
                  <div style={{display:"flex",gap:8,justifyContent:"center",flexWrap:"wrap"}}>
                    <label style={{display:"inline-block",background:C.gold,color:"#0a0a0a",borderRadius:9,
                      padding:"12px 18px",fontSize:15,fontWeight:800,cursor:"pointer",fontFamily:"'Inter',sans-serif"}}>
                      <input type="file" accept="image/*" capture="environment" style={{display:"none"}}
                        onChange={e=>{
                          const f=e.target.files?.[0]; if(!f) return;
                          handleImageUpload(f, ()=>{}, hi=>analyzeDocument(hi));
                        }}/>
                      📷 Foto aufnehmen
                    </label>
                    <label style={{display:"inline-block",background:"transparent",color:C.gold,borderRadius:9,
                      padding:"12px 18px",fontSize:15,fontWeight:800,cursor:"pointer",fontFamily:"'Inter',sans-serif",
                      border:`1.5px solid ${C.gold}66`}}>
                      {/* Kein capture-Attribut — der Browser bietet dann die Fotobibliothek/Dateien als
                          Option an, statt zwingend die Kamera zu öffnen. Wichtig für bereits vorhandene,
                          alte Belege, die man nicht erneut abfotografieren möchte. */}
                      <input type="file" accept="image/*" style={{display:"none"}}
                        onChange={e=>{
                          const f=e.target.files?.[0]; if(!f) return;
                          handleImageUpload(f, ()=>{}, hi=>analyzeDocument(hi));
                        }}/>
                      🖼️ Aus Fotos wählen
                    </label>
                  </div>
                </div>
              </>
            )}

            {docScanBusy&&(
              <div style={{textAlign:"center",padding:"32px 0"}}>
                <div style={{width:28,height:28,border:`3px solid ${C.gold}33`,borderTopColor:C.gold,
                  borderRadius:"50%",animation:"spin .7s linear infinite",margin:"0 auto 14px"}}/>
                <div style={{fontSize:15,color:C.gold,fontWeight:700,marginBottom:4}}>Beleg wird gelesen…</div>
                <div style={{fontSize:13,color:"#666"}}>Datum, Betrag, Werkstatt</div>
              </div>
            )}

            {docScanResult?.notConfigured&&(
              <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:10,padding:"16px"}}>
                <div style={{fontSize:15,color:"#999",fontWeight:600,marginBottom:5}}>🔧 Noch nicht aktiviert</div>
                <div style={{fontSize:13,color:"#666",lineHeight:1.6,marginBottom:14}}>
                  Der Beleg-Scanner wird gerade eingerichtet. Der Eintrag kann bis dahin manuell im Logbuch ergänzt werden.
                </div>
                <button onClick={()=>{setDocScanOpen(false);setDocScanResult(null);}} className="btn ghost" style={{width:"100%",fontSize:15}}>
                  Verstanden
                </button>
              </div>
            )}

            {docScanResult?.wrongDoc&&(
              <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:10,padding:"16px"}}>
                <div style={{fontSize:15,color:"#e88",fontWeight:600,marginBottom:5}}>Das sieht nicht nach einem auswertbaren Beleg aus</div>
                <div style={{fontSize:13,color:"#666",lineHeight:1.6,marginBottom:14}}>{docScanResult.hinweis||"Bitte eine Rechnung, einen Werkstattbeleg oder ein ähnliches Dokument fotografieren."}</div>
                <button onClick={()=>setDocScanResult(null)} className="btn ghost" style={{width:"100%",fontSize:15}}>↻ Nochmal versuchen</button>
              </div>
            )}

            {(docScanResult?.empty||docScanResult?.failed)&&(
              <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:10,padding:"16px"}}>
                <div style={{fontSize:15,color:"#999",fontWeight:600,marginBottom:5}}>{docScanResult.failed?"Analyse fehlgeschlagen":"Nichts sicher gelesen"}</div>
                <div style={{fontSize:13,color:"#666",lineHeight:1.6,marginBottom:14}}>Bessere Chancen: mehr Licht, näher ran, Blitz aus, Beleg flach hinlegen.</div>
                <div style={{display:"flex",gap:8}}>
                  <button onClick={()=>setDocScanResult(null)} className="btn ghost" style={{flex:1,fontSize:15}}>↻ Nochmal</button>
                  <button onClick={()=>{setDocScanOpen(false);setDocScanResult(null);}} className="btn ghost" style={{flex:1,fontSize:15}}>Abbrechen</button>
                </div>
              </div>
            )}

            {docScanResult?.fields&&(
              <div>
                <div style={{background:`${C.green}0d`,border:`1px solid ${C.green}33`,borderRadius:9,padding:"9px 12px",marginBottom:12}}>
                  <div style={{fontSize:14,color:C.green,fontWeight:700}}>✓ {Object.keys(docScanResult.fields).length} Angaben gelesen</div>
                </div>
                {Object.entries(docScanResult.fields).map(([k,v])=>{
                  const labels={datum:"Datum",betrag:"Betrag",werkstatt:"Werkstatt",kilometerstand:"Kilometerstand",beschreibung:"Beschreibung"};
                  return (
                    <div key={k} style={{display:"flex",justifyContent:"space-between",alignItems:"center",
                      padding:"8px 0",borderBottom:`1px solid ${C.border}`,gap:10}}>
                      <span style={{fontSize:14,color:C.muted,flexShrink:0}}>{labels[k]||k}</span>
                      <span style={{fontSize:15,color:C.white,fontWeight:600,overflow:"hidden",
                        textOverflow:"ellipsis",whiteSpace:"nowrap",textAlign:"right"}}>
                        {k==="betrag"?`${v} €`:v}
                      </span>
                    </div>
                  );
                })}
                <button onClick={()=>applyDocumentScan(docScanOpen)} className="btn"
                  style={{width:"100%",marginTop:14,background:C.gold,color:"#0a0a0a",fontWeight:800,padding:"12px"}}>
                  Zum Logbuch hinzufügen ✓
                </button>
                <button onClick={()=>setDocScanResult(null)}
                  style={{width:"100%",marginTop:7,background:"none",border:"none",color:"#666",
                    fontSize:13,cursor:"pointer",fontFamily:"'Inter',sans-serif",padding:"6px"}}>
                  ↻ Nochmal scannen
                </button>
                <div style={{fontSize:12,color:"#555",textAlign:"center",marginTop:8,lineHeight:1.4}}>
                  Bitte die Werte kurz kontrollieren, besonders den Betrag
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Live-Status-Dialog auch hier verfügbar ──
           Der Button 'Live-Status setzen' im Vehicle-Detail setzte showStatusPicker,
           aber der Dialog dazu war nur im 'public'-Screen-Zweig gerendert (eigener
           früher return weiter oben). Im 'vehicle'-Screen passierte dadurch nichts,
           bis man zur Vorschau wechselte und der Dialog dort plötzlich auftauchte. ── */}
      {showStatusPicker&&(
        <div className="overlay" style={{zIndex:500}} onClick={e=>{if(e.target===e.currentTarget){setShowStatusPicker(null);setStatusEditSlot(null);setStatusCustom("");setStatusPresetIcon(null);setStatusUseDate(false);setStatusDateTime("");}}}>
          <div className="sheet" style={{maxHeight:"92vh",overflowY:"auto"}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:2}}>
              <div style={{fontFamily:"'Inter',sans-serif",fontSize:22,fontWeight:800,color:C.white}}>📍 Live-Status</div>
              <button onClick={()=>{setShowStatusPicker(null);setStatusEditSlot(null);setStatusCustom("");setStatusPresetIcon(null);setStatusUseDate(false);setStatusDateTime("");}}
                style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1,flexShrink:0}}>✕</button>
            </div>
            <div style={{fontSize:13,color:C.muted,marginBottom:14}}>Bis zu 3 Status-Infos — sichtbar beim QR-Scan</div>

            {/* ── Hinweis: Live-Status ist in der öffentlichen Ansicht deaktiviert ── */}
            {(()=>{
              const sv = vehicles[showStatusPicker];
              const svPriv = sv?.privacy||DEF_PRIVACY;
              if(svPriv.pub_status===false) return (
                <div style={{background:`${C.amber}11`,border:`1px solid ${C.amber}44`,borderRadius:10,padding:"10px 12px",marginBottom:14,display:"flex",gap:9,alignItems:"flex-start"}}>
                  <span style={{fontSize:15,flexShrink:0}}>🔒</span>
                  <div style={{fontSize:13,color:"#ddb877",lineHeight:1.6}}>
                    Live-Status ist in deinen Privatsphäre-Einstellungen <b>ausgeblendet</b> — Besucher sehen ihn beim QR-Scan nicht, auch wenn du ihn jetzt setzt.
                  </div>
                </div>
              );
              return null;
            })()}

            {/* ── Aktive Slots ── */}
            {(()=>{
              const slots = getActiveStatus(showStatusPicker)||[];
              if(!slots.length) return null;
              return (
                <div style={{marginBottom:14}}>
                  <div style={{fontSize:18,fontWeight:800,color:C.white,letterSpacing:.2,paddingBottom:8,borderBottom:`1px solid ${C.gold}66`,marginBottom:16,lineHeight:1.3,display:"block"}}>Aktive Status ({slots.length}/3)</div>
                  {slots.map(s=>{
                    const remaining = s.expiresAt ? Math.max(0,Math.ceil((s.expiresAt-Date.now())/60000)) : null;
                    const expDate = s.expiresAt ? new Date(s.expiresAt) : null;
                    const remainingDays = remaining!==null ? Math.floor(remaining/1440) : null; // 1440 Min = 1 Tag
                    return (
                      <div key={s.id} style={{background:`${C.green}11`,border:`1px solid ${C.green}33`,borderRadius:10,padding:"10px 12px",marginBottom:8,display:"flex",gap:10,alignItems:"center"}}>
                        <span style={{fontSize:20,flexShrink:0}}>{s.icon}</span>
                        <div style={{flex:1,minWidth:0}}>
                          <div style={{fontSize:15,fontWeight:700,color:C.white,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{s.text}</div>
                          <div style={{fontSize:12,color:remaining!==null&&remaining<10?"#ef4444":C.muted}}>
                            {statusTick>=0&&remaining!==null
                              ? (remaining<=0?"⚠️ Abgelaufen":remaining<60
                                ?`⏱ Noch ${remaining} Min`
                                :remainingDays>=1
                                  ?`⏱ Bis ${expDate.toLocaleDateString("de-DE",{day:"2-digit",month:"2-digit"})}, ${expDate.toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit"})} Uhr`
                                  :`⏱ Bis ${expDate.toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit"})} Uhr`)
                              : "⏳ Dauerhaft aktiv"}
                          </div>
                        </div>
                        <div style={{display:"flex",gap:4,flexShrink:0}}>
                          <button onClick={()=>{
                            setStatusCustom(s.text);
                            setStatusEditSlot(s.id);
                            setStatusPresetIcon(s.icon||null);
                            setStatusUseDate(false);
                            const rem = s.expiresAt ? Math.ceil((s.expiresAt-Date.now())/60000) : 30;
                            setStatusCustomMins(Math.min(480, Math.max(5, rem)));
                          }} style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:6,padding:"4px 8px",color:C.muted,fontSize:13,cursor:"pointer",fontFamily:"'Inter',sans-serif"}}>✏️</button>
                          <button onClick={()=>{clearStatus(showStatusPicker,s.id);toast_("Status gelöscht");}}
                            style={{background:"#ef444418",border:"1px solid #ef444433",borderRadius:6,padding:"4px 8px",color:"#ef4444",fontSize:13,cursor:"pointer",fontFamily:"'Inter',sans-serif"}}>✕</button>
                        </div>
                      </div>
                    );
                  })}
                  {slots.length<3&&<div style={{fontSize:13,color:C.muted,marginBottom:4}}>+ Weiteren Status hinzufügen:</div>}
                </div>
              );
            })()}

            {/* ── Neuer Status (nur wenn < 3 aktive) ── */}
            {(getActiveStatus(showStatusPicker)||[]).length<3&&(
              <>
                {/* Preset Buttons — füllen das Textfeld, Dauer wird danach abgefragt */}
                <div style={{fontSize:13,fontWeight:700,color:"#aaa",marginBottom:8}}>⚡ Schnellauswahl</div>
                <div style={{display:"flex",flexDirection:"column",gap:8,marginBottom:16}}>
                  {STATUS_PRESETS.map((p,i)=>(
                    <button key={i} onClick={()=>{setStatusCustom(p.text);setStatusPresetIcon(p.icon);setStatusCustomMins(p.mins||30);setStatusUseDate(false);}}
                      style={{display:"flex",gap:12,alignItems:"center",
                        background:statusCustom===p.text?C.red+"22":C.card,
                        border:`1px solid ${statusCustom===p.text?C.blue:C.border}`,
                        borderRadius:12,padding:"12px",cursor:"pointer",fontFamily:"'Inter',sans-serif",textAlign:"left"}}>
                      <span style={{fontSize:22,flexShrink:0}}>{p.icon}</span>
                      <div style={{flex:1}}>
                        <div style={{fontSize:15,fontWeight:700,color:C.white}}>{p.text}</div>
                        <div style={{fontSize:12,color:C.muted}}>{p.mins?`Vorschlag: ${p.mins} Min · Dauer unten anpassbar`:"Dauer frei wählbar — z.B. mehrere Tage"}</div>
                      </div>
                      {statusCustom===p.text&&<span style={{fontSize:16,color:C.red}}>✓</span>}
                    </button>
                  ))}
                </div>

                {/* Eigener Text + Dauer — gilt für Schnellauswahl UND eigenen Text */}
                <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,padding:"13px",marginBottom:12}}>
                  <div style={{fontSize:13,fontWeight:700,color:"#aaa",marginBottom:8}}>✏️ Status-Text</div>
                  <div style={{display:"flex",gap:8,marginBottom:12}}>
                    <input className="inp" placeholder="z.B. Bin beim Einlass..." value={statusCustom}
                      onChange={e=>{setStatusCustom(e.target.value);setStatusPresetIcon(null);}}
                      style={{flex:1}}/>
                  </div>

                  {/* ── Dauer-Abfrage: Wie lange soll der Status angezeigt werden? ── */}
                  <div style={{borderTop:`1px solid ${C.border}`,paddingTop:12}}>
                    <div style={{fontSize:13,fontWeight:700,color:C.gold,marginBottom:10}}>⏱ Wie lange soll der Status angezeigt werden?</div>
                    <div style={{display:"flex",gap:8,marginBottom:10}}>
                      <button onClick={()=>setStatusUseDate(false)}
                        style={{flex:1,background:!statusUseDate?C.red:"#1a1a1a",border:`1px solid ${!statusUseDate?C.red:C.border}`,borderRadius:8,padding:"8px",color:!statusUseDate?"#fff":C.muted,fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:"'Inter',sans-serif"}}>
                        ⏱ Dauer
                      </button>
                      <button onClick={()=>{setStatusUseDate(true); if(!statusDateTime){const d=new Date(Date.now()+24*60*60*1000); setStatusDateTime(d.toISOString().slice(0,16));}}}
                        style={{flex:1,background:statusUseDate?C.red:"#1a1a1a",border:`1px solid ${statusUseDate?C.red:C.border}`,borderRadius:8,padding:"8px",color:statusUseDate?"#fff":C.muted,fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:"'Inter',sans-serif"}}>
                        📅 Bis Uhrzeit
                      </button>
                    </div>

                    {!statusUseDate?(
                      <>
                        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:6}}>
                          <span style={{fontSize:14,color:C.muted}}>Dauer</span>
                          <span style={{fontSize:16,fontWeight:900,color:C.red}}>
                            {(()=>{const m=statusCustomMins||30;return m>=60?`${Math.floor(m/60)}h${m%60>0?" "+m%60+"m":""}`:`${m} Min`;})()}
                          </span>
                        </div>
                        <input type="range" min="5" max="480" step="5"
                          value={statusCustomMins||30}
                          onChange={e=>setStatusCustomMins(parseInt(e.target.value))}
                          style={{width:"100%",accentColor:C.red}}/>
                        <div style={{display:"flex",justifyContent:"space-between",fontSize:9,color:"#555",marginTop:3}}>
                          <span>5m</span><span>30m</span><span>1h</span><span>4h</span><span>8h</span>
                        </div>
                        {/* Schnellwahl-Chips für gängige Dauern */}
                        <div style={{display:"flex",gap:6,marginTop:10,flexWrap:"wrap"}}>
                          {[["15 Min",15],["30 Min",30],["1 Std",60],["2 Std",120],["Ganzer Tag",480]].map(([lbl,mn])=>(
                            <button key={mn} onClick={()=>setStatusCustomMins(mn)}
                              style={{flex:"1 1 auto",background:statusCustomMins===mn?C.blue:"#1a1a1a",
                                border:`1px solid ${statusCustomMins===mn?C.blue:C.border}`,borderRadius:7,
                                padding:"6px 4px",color:statusCustomMins===mn?"#fff":C.muted,fontSize:13,fontWeight:700,
                                cursor:"pointer",fontFamily:"'Inter',sans-serif",whiteSpace:"nowrap"}}>
                              {lbl}
                            </button>
                          ))}
                        </div>
                      </>
                    ):(
                      <>
                        <div style={{fontSize:13,color:C.muted,marginBottom:6}}>Status aktiv bis:</div>
                        <input type="datetime-local"
                          value={statusDateTime}
                          min={new Date(Date.now()+5*60000).toISOString().slice(0,16)}
                          onChange={e=>setStatusDateTime(e.target.value)}
                          style={{width:"100%",background:"#1a1a1a",border:`1px solid ${C.border}`,borderRadius:8,padding:"10px 12px",color:C.white,fontSize:14,fontFamily:"'Inter',sans-serif",outline:"none"}}/>
                      </>
                    )}
                  </div>

                  <button className="btn" disabled={!statusCustom.trim()||(statusUseDate&&!statusDateTime)}
                    onClick={()=>{if(statusCustom.trim())setStatus(showStatusPicker,{icon:statusPresetIcon||"💬"},statusCustom);}}
                    style={{width:"100%",marginTop:14,opacity:(statusCustom.trim()&&(!statusUseDate||statusDateTime))?1:.4}}>
                    {statusEditSlot?"Status aktualisieren":"Status setzen"}
                  </button>
                </div>
              </>
            )}

            {/* Alle löschen */}
            {(getActiveStatus(showStatusPicker)||[]).length>0&&(
              <button className="btn ghost" style={{width:"100%",color:"#ef4444",borderColor:"#ef444444"}}
                onClick={()=>{clearStatus(showStatusPicker);setShowStatusPicker(null);toast_("Alle Status gelöscht");}}>
                Alle Status löschen
              </button>
            )}
          </div>
        </div>
      )}
      </div>
    );
  }

  // ══════════════════════════════════════════════════════════════════════════════
  // FOTOS VERWALTEN — eigener, dedizierter Bearbeitungsbildschirm.
  // Bewusst getrennt von der Fahrzeugakte selbst: Dort ist die Bilderleiste
  // eine reine Ansicht zum Durchblättern; alle bearbeitenden Aktionen
  // (Titelbild setzen, löschen, hinzufügen) leben ausschließlich hier.
  // ══════════════════════════════════════════════════════════════════════════════
  if(screen==="photos"&&photoManagerVehicle){
    const v = vehicles[photoManagerVehicle];
    if(!v) { setScreen("app"); return null; }
    const isOwn = v.owner===me?.email || v.userId===me?.id || v.userId===me?.email;
    if(!isOwn) { setScreen("app"); return null; } // Sicherheitsnetz — nur der Eigentümer darf hier rein
    const imgs = getImages(v);
    return (
      <div className="vh-screen" style={{background:"transparent",paddingBottom:40}}>
        <div style={{position:"sticky",top:0,zIndex:10,background:C.black,borderBottom:`1px solid ${C.border}`,
          padding:"14px 16px",display:"flex",alignItems:"center",gap:12}}>
          <BackButton label="Akte" onClick={()=>{setScreen("vehicle");setPhotoManagerVehicle(null);}}/>
          <div>
            <div style={{fontFamily:"'Inter',sans-serif",fontSize:21,fontWeight:800,color:C.white}}>Fotos verwalten</div>
            <div style={{fontSize:13,color:C.muted}}>{v.hersteller} {v.modell}</div>
          </div>
        </div>

        <div style={{padding:16}}>
          <div style={{fontSize:13,color:C.muted,lineHeight:1.6,marginBottom:16}}>
            👑 Titelbild antippen zum Setzen · ✕ zum Löschen · Neues Foto unten hinzufügen
          </div>

          <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:8}}>
            {imgs.map((img,i)=>(
              <div key={i} style={{position:"relative",aspectRatio:"1"}}>
                <img src={img} alt="" style={{width:"100%",height:"100%",objectFit:"cover",borderRadius:10,
                  border:i===0?`2.5px solid ${C.gold}`:`1px solid ${C.border}`}}
                  onError={e=>e.target.style.display="none"}/>
                {i===0
                  ? <div style={{position:"absolute",top:4,left:4,background:C.gold,color:"#0a0a0a",
                      fontSize:12,fontWeight:800,borderRadius:6,padding:"2px 6px"}}>👑 Titelbild</div>
                  : <button onClick={async()=>{
                      const imgs2=[...imgs]; const img2=imgs2[i];
                      imgs2.splice(i,1); imgs2.unshift(img2);
                      const updated={...v,images:imgs2,image:img2};
                      setVehicles(prev=>({...prev,[v.id]:updated}));
                      if(viewV?.id===v.id) setViewV(updated);
                      const DB=window.PCN_DB; if(DB) await DB.vehicles.save(updated);
                      toast_("Titelbild gesetzt 👑");
                    }} style={{position:"absolute",top:4,left:4,background:"rgba(0,0,0,.75)",
                      border:`1px solid ${C.border}`,color:C.white,fontSize:12,fontWeight:700,
                      borderRadius:6,padding:"3px 7px",cursor:"pointer",fontFamily:"'Inter',sans-serif"}}>
                      👑 Setzen
                    </button>
                }
                <button onClick={async()=>{
                    if(imgs.length<=1){ toast_("Mindestens ein Foto muss bleiben","err"); return; }
                    await removeImageFromVehicle(v.id,i);
                    toast_("Foto gelöscht");
                  }} style={{position:"absolute",top:4,right:4,background:C.red,border:"2px solid #0a0a0a",
                    color:"#fff",fontSize:14,width:24,height:24,borderRadius:"50%",cursor:"pointer",
                    display:"flex",alignItems:"center",justifyContent:"center",fontWeight:700}}>✕</button>
              </div>
            ))}
            {imgs.length<MAX_VEHICLE_IMAGES?(
              <label style={{aspectRatio:"1",background:C.card,border:`1.5px dashed ${C.border}`,borderRadius:10,
                display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",cursor:"pointer",gap:4}}>
                <input type="file" accept="image/*" multiple style={{display:"none"}}
                  onChange={e=>handleMultiImageUpload(e.target.files,urls=>addImageToVehicle(v.id,urls))}/>
                <span style={{fontSize:26}}>{imgUploading?"⏳":"📷"}</span>
                <span style={{fontSize:13,color:C.muted,fontWeight:700}}>Hinzufügen</span>
              </label>
            ):(
              <div style={{aspectRatio:"1",background:C.card,border:`1px solid ${C.border}`,borderRadius:10,
                display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:4,padding:8,textAlign:"center"}}>
                <span style={{fontSize:20}}>🔒</span>
                <span style={{fontSize:12,color:C.muted}}>Maximal {MAX_VEHICLE_IMAGES} Fotos erreicht</span>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ══════════════════════════════════════════════════════════════════════════════
  // EVENT DETAIL (proper component — no useState-in-render bug)
  // ══════════════════════════════════════════════════════════════════════════════
  if(screen==="event"&&viewEv) {
    return (
      <>
        <style>{CSS}</style>
        {bgTheme!=="none"&&BACKGROUND_THEMES[bgTheme]&&<div aria-hidden="true" style={{position:"fixed",inset:0,zIndex:-1,pointerEvents:"none",opacity:BACKGROUND_THEMES[bgTheme].opacity??.65,background:BACKGROUND_THEMES[bgTheme].css,backgroundSize:"cover",backgroundPosition:"center",backgroundRepeat:"no-repeat"}}/>}
        {toast&&<div className={`toast ${toast.type}`}>{toast.msg}</div>}
        {isOffline&&<div style={{position:"fixed",top:0,left:0,right:0,zIndex:999,background:C.red,color:"#fff",textAlign:"center",padding:"6px 12px",fontSize:14,fontWeight:700,fontFamily:"'Inter',sans-serif"}}>📡 Keine Verbindung — Änderungen werden gespeichert, sobald du wieder online bist</div>}
        <EventDetail
          ev={viewEv} me={me} myVehicles={myVehicles} vehicles={vehicles}
          participants={participants}
          onBack={()=>{ setScreen("app"); setTab("events"); }}
          onJoin={joinEvent}
          onCancel={cancelEvent}
          onViewVehicle={v=>{ setViewV(v); setScreen("vehicle"); }}
          toast_={toast_}
        />
      </>
    );
  }

  // ══════════════════════════════════════════════════════════════════════════════
  // CHAT (proper component — no useEffect-in-render bug)
  // ══════════════════════════════════════════════════════════════════════════════
  if(screen==="chat"&&activeThread&&(threads[activeThread]||activeThread==="GROUP_PCN")) {
    const t = activeThread==="GROUP_PCN" ? DEMO_GROUP : threads[activeThread];
    return (
      <>
        <style>{CSS}</style>
        {bgTheme!=="none"&&BACKGROUND_THEMES[bgTheme]&&<div aria-hidden="true" style={{position:"fixed",inset:0,zIndex:-1,pointerEvents:"none",opacity:BACKGROUND_THEMES[bgTheme].opacity??.65,background:BACKGROUND_THEMES[bgTheme].css,backgroundSize:"cover",backgroundPosition:"center",backgroundRepeat:"no-repeat"}}/>}
        {toast&&<div className={`toast ${toast.type}`}>{toast.msg}</div>}
        {isOffline&&<div style={{position:"fixed",top:0,left:0,right:0,zIndex:999,background:C.red,color:"#fff",textAlign:"center",padding:"6px 12px",fontSize:14,fontWeight:700,fontFamily:"'Inter',sans-serif"}}>📡 Keine Verbindung — Änderungen werden gespeichert, sobald du wieder online bist</div>}
        <ChatScreen
          thread={t} me={me} allUsers={allUsers} vehicles={vehicles}
          reactions={reactions} bgTheme={bgTheme}
          onReact={async(messageId, emoji)=>{
            // Optimistisch lokal aktualisieren, damit es sofort reagiert —
            // dieselbe eigene Reaktion wird zuerst entfernt (falls vorhanden),
            // dann die neue gesetzt (oder gar keine, wenn emoji===null).
            setReactions(prev=>{
              const next = {...prev};
              const list = (next[messageId]||[]).filter(r=>r.userId!==me?.id);
              if(emoji) list.push({userId:me.id, emoji});
              next[messageId] = list;
              return next;
            });
            const DB = window.PCN_DB; if(!DB) return;
            if(emoji) await DB.threads.setReaction(messageId, me.id, emoji).catch(()=>{});
            else await DB.threads.removeReaction(messageId, me.id).catch(()=>{});
          }}
          onBack={()=>{setScreen("app");setTab("messages");}}
          onSend={sendMsg}
          onMarkRead={(tid)=>setThreads(prev=>({...prev,[tid]:{...prev[tid],messages:(prev[tid]?.messages||[]).map(m=>({...m,read:true}))}}))}
          onViewVehicle={v=>{setViewV(v);setScreen("vehicle");}}
          onDeleteMessage={async(threadId,msgId)=>{
            const deletedMsg = threads[threadId]?.messages?.find(m=>m.id===msgId);
            setThreads(prev=>({...prev,[threadId]:{...prev[threadId],
              messages:(prev[threadId]?.messages||[]).filter(m=>m.id!==msgId)}}));
            const DB=window.PCN_DB;
            if(DB) {
              const res = await DB.threads.deleteMessage(msgId).catch(e=>({error:e?.message||"Unbekannter Fehler"}));
              if(res?.error) {
                console.error("[Nachricht löschen] fehlgeschlagen:", res.error);
                // Zurückholen, statt dem Nutzer vorzutäuschen, es sei gelöscht
                if(deletedMsg) setThreads(prev=>({...prev,[threadId]:{...prev[threadId],
                  messages:[...(prev[threadId]?.messages||[]),deletedMsg].sort((a,b)=>new Date(a.created_at)-new Date(b.created_at))}}));
                toast_("⚠️ Löschen fehlgeschlagen — bitte erneut versuchen");
              }
            }
          }}
          onDeleteThread={async(threadId)=>{
            const t = threads[threadId];
            const label = t?.name || (t?.vehicle_name ? `Chat zu ${t.vehicle_name}` : "diesen Chat");
            if(!window.confirm(`${label} wirklich löschen?\n\nAlle Nachrichten in diesem Chat werden dauerhaft entfernt.`)) return;
            const DB=window.PCN_DB;
            if(DB){
              const res = await DB.threads.delete(threadId).catch(e=>({error:e?.message||"Unbekannter Fehler"}));
              if(res?.error){
                console.error("[Chat löschen] fehlgeschlagen:", res.error);
                toast_("⚠️ Löschen fehlgeschlagen — bitte erneut versuchen");
                return;
              }
            }
            setThreads(prev=>{const n={...prev}; delete n[threadId]; return n;});
            setScreen("app"); setTab("messages");
            toast_("Chat gelöscht");
          }}
          onConfirmScan={confirmScan}
          onUpgrade={()=>{
            setLoginForm({mode:"register",code:"",name:me?.name||"",email:me?.email||""});
            setScreen("splash");
            toast_("Fast geschafft — gib nur noch den Club-Code ein 🏁");
          }}
        />
      </>
    );
  }

  // ══════════════════════════════════════════════════════════════════════════════
  // MAIN APP TABS
  // ══════════════════════════════════════════════════════════════════════════════
  return (
    <div className="vh-screen app-shell" style={{background:"transparent",paddingBottom:"calc(84px + env(safe-area-inset-bottom, 0px))"}}>
      <style>{CSS}</style>
      {VOICE_ENABLED&&!isGuest&&<VoiceControl onCommand={handleVoiceCommand} bottom={84} toast={toast_}/>}
      {/* ── Geführte Einführung: jeder Schritt mit "Verstanden" bestätigen ── */}
      {showOnboarding&&(()=>{
        const n=ONBOARDING_STEPS.length, idx=Math.min(onboardingIdx,n), finished=idx>=n;
        const st=ONBOARDING_STEPS[idx];
        const confirmed=st&&onboardingConfirmed.has(st.id);
        const allConfirmed=ONBOARDING_STEPS.every(x=>onboardingConfirmed.has(x.id));
        const go=i=>{ setOnboardingIdx(i); document.querySelector(".onboarding-sheet")?.scrollTo?.(0,0); };
        // Vorwärts nur bis zum ersten unbestätigten Schritt
        const reachable=i=>ONBOARDING_STEPS.slice(0,i).every(x=>onboardingConfirmed.has(x.id));
        return (
          <div className="overlay">
            <div className="sheet legal-wizard onboarding-sheet" style={{paddingBottom:0}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8}}>
                <div style={{fontSize:12,fontWeight:700,color:C.muted}}>🎓 Einführung · {finished?"Geschafft":`Schritt ${idx+1} von ${n}`}</div>
                <button onClick={()=>setShowOnboarding(false)} style={{background:"none",border:"none",color:C.muted,fontSize:12,textDecoration:"underline",cursor:"pointer",padding:0}}>Später weitermachen</button>
              </div>
              <div style={{display:"flex",gap:3,marginBottom:14}}>
                {ONBOARDING_STEPS.map((x,i)=>(
                  <button key={x.id} aria-label={x.title} disabled={!reachable(i)} onClick={()=>go(i)}
                    style={{flex:1,height:4,borderRadius:2,border:"none",padding:0,cursor:reachable(i)?"pointer":"default",background:onboardingConfirmed.has(x.id)?C.gold:i===idx?C.blue:C.border}}/>
                ))}
              </div>
              {!finished?(
                <>
                  <div style={{fontSize:44,lineHeight:1,marginBottom:10}}>{st.icon}</div>
                  <div style={{fontFamily:"'Inter',sans-serif",fontSize:22,fontWeight:800,color:C.white,marginBottom:12}}>{st.title}</div>
                  <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,padding:"12px 14px",marginBottom:12}}>
                    {st.points.map((t,i)=>(
                      <div key={i} style={{display:"flex",gap:10,fontSize:15,color:C.white,lineHeight:1.5,padding:"5px 0"}}>
                        <span style={{color:C.gold,fontWeight:800,flexShrink:0}}>›</span><span>{t}</span>
                      </div>
                    ))}
                  </div>
                  {confirmed&&<div style={{fontSize:13,color:C.green,marginBottom:6}}>✓ Bestätigt · +{POINTS.onboarding_step} Punkte erhalten</div>}
                </>
              ):(
                <div style={{textAlign:"center",padding:"10px 0 4px"}}>
                  <div style={{fontSize:54,lineHeight:1,marginBottom:10}}>🏆</div>
                  <div style={{fontFamily:"'Inter',sans-serif",fontSize:22,fontWeight:800,color:C.white,marginBottom:6}}>Einführung geschafft!</div>
                  <div style={{fontSize:15,color:C.muted,lineHeight:1.5,marginBottom:14}}>
                    {onboardingDone?`Du hast ${ONBOARDING_TOTAL.toLocaleString("de-DE")} Punkte gesammelt.`:`Hol dir jetzt den Abschluss-Bonus von ${POINTS.onboarding_done} Punkten.`}
                  </div>
                  {onboardingDone&&myVehicles.length===0&&(
                    <div style={{background:`${C.gold}14`,border:`1px solid ${C.gold}55`,borderRadius:12,padding:"12px 14px",fontSize:14,color:C.white,lineHeight:1.5,marginBottom:12,textAlign:"left"}}>
                      Nächster Schritt: Lege dein erstes Fahrzeug an{justRegistered?<> — heute gibt es dafür <b>doppelte Punkte ({(POINTS.vehicle_added*POINTS.vehicle_added_registration_bonus_mult).toLocaleString("de-DE")})</b></>:<> (+{POINTS.vehicle_added} Punkte)</>}.
                    </div>
                  )}
                </div>
              )}
              <div style={{position:"sticky",bottom:0,background:C.dark,margin:"14px -16px 0",padding:"12px 16px 16px",borderTop:`1px solid ${C.border}`,display:"flex",gap:8}}>
                {idx>0&&<button type="button" className="btn ghost" style={{flex:1,padding:"12px",fontSize:15}} onClick={()=>go(idx-1)}>‹ Zurück</button>}
                {!finished&&(
                  <button type="button" className="btn" style={{flex:2,padding:"12px",fontSize:15}} disabled={onboardingBusy}
                    onClick={async()=>{ setOnboardingBusy(true); const ok=await confirmOnboarding(st.id,POINTS.onboarding_step); setOnboardingBusy(false); if(ok) go(idx+1); }}>
                    {confirmed?"Weiter →":`✓ Verstanden (+${POINTS.onboarding_step})`}
                  </button>
                )}
                {finished&&!onboardingDone&&(
                  <button type="button" className="btn" style={{flex:2,padding:"12px",fontSize:15}} disabled={onboardingBusy||!allConfirmed}
                    onClick={async()=>{ setOnboardingBusy(true); await confirmOnboarding("done",POINTS.onboarding_done); setOnboardingBusy(false); }}>
                    {`🏆 Bonus abholen (+${POINTS.onboarding_done})`}
                  </button>
                )}
                {finished&&onboardingDone&&(myVehicles.length===0
                  ? <button type="button" className="btn" style={{flex:2,padding:"12px",fontSize:15}} onClick={()=>{setShowOnboarding(false);setShowAddV(true);}}>🚗 Fahrzeug anlegen</button>
                  : <button type="button" className="btn" style={{flex:2,padding:"12px",fontSize:15}} onClick={()=>setShowOnboarding(false)}>Los geht's 🏁</button>)}
              </div>
            </div>
          </div>
        );
      })()}
      {bgTheme!=="none"&&BACKGROUND_THEMES[bgTheme]&&<div aria-hidden="true" style={{position:"fixed",inset:0,zIndex:-1,pointerEvents:"none",opacity:BACKGROUND_THEMES[bgTheme].opacity??.65,background:BACKGROUND_THEMES[bgTheme].css,backgroundSize:"cover",backgroundPosition:"center",backgroundRepeat:"no-repeat"}}/>}
      {toast&&<div className={`toast ${toast.type}`}>{toast.msg}</div>}
      {isOffline&&<div style={{position:"fixed",top:0,left:0,right:0,zIndex:999,background:C.red,color:"#fff",textAlign:"center",padding:"6px 12px",fontSize:14,fontWeight:700,fontFamily:"'Inter',sans-serif"}}>📡 Keine Verbindung — Änderungen werden gespeichert, sobald du wieder online bist</div>}
      {ScannerOverlay}

      {/* Nav — mit permanentem Punktezähler */}
      <div style={{background:"#ffffff",borderBottom:`3px solid ${C.red}`,padding:"10px 16px",display:"flex",alignItems:"center",justifyContent:"space-between",position:"sticky",top:0,zIndex:100,gap:10}}>
        <img src={LOGO_SMALL} alt="PCN" onError={e=>e.target.style.display="none"} style={{height:32,objectFit:"contain",background:"transparent",flexShrink:0}}/>

        {/* Punktezähler — immer sichtbar, tippbar */}
        {!isGuest&&(
          <button onClick={()=>setShowInfoModal("points")}
            style={{display:"flex",alignItems:"center",gap:7,background:pointsPulse?"#C8A96E22":"#f5f2ec",
              border:`1.5px solid ${pointsPulse?C.gold:"#e2ddd3"}`,borderRadius:99,
              padding:"5px 11px 5px 8px",cursor:"pointer",fontFamily:"'Inter',sans-serif",
              flexShrink:0,transition:"all .3s ease",
              transform:pointsPulse?"scale(1.06)":"scale(1)",
              boxShadow:pointsPulse?`0 0 12px ${C.gold}55`:"none"}}>
            <span style={{fontSize:14,lineHeight:1}}>{currentTier?.icon||"🏆"}</span>
            <div style={{textAlign:"left",lineHeight:1.15}}>
              <div style={{fontFamily:"'Inter',sans-serif",fontSize:16,fontWeight:900,
                color:pointsPulse?"#8a6d1f":"#1a1a1a",letterSpacing:.15}}>
                {myPoints.toLocaleString("de-DE")}
              </div>
              <div style={{fontSize:8,color:"#999",fontWeight:600,letterSpacing:.2,}}>
                Punkte
              </div>
            </div>
            {pointsDelta>0&&(
              <span style={{position:"absolute",marginLeft:52,marginTop:-26,fontSize:13,fontWeight:900,
                color:C.green,animation:"floatUp 1.8s ease-out forwards",pointerEvents:"none",
                fontFamily:"'Inter',sans-serif",whiteSpace:"nowrap"}}>
                +{pointsDelta.toLocaleString("de-DE")}
              </span>
            )}
          </button>
        )}

        <div style={{display:"flex",alignItems:"center",gap:8}}>
          <div style={{textAlign:"right",minWidth:0}}>
            <div style={{fontSize:15,fontWeight:700,color:"#1a1a1a",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{me?.name}</div>
            <div style={{fontSize:12,color:"#888"}}>{me?.memberNr}</div>
          </div>
          {!isGuest&&(
            <button onClick={()=>setShowInfoModal("catchall")}
              style={{background:"none",border:"none",cursor:"pointer",padding:2,position:"relative",flexShrink:0,lineHeight:1}}
              title="Neuigkeiten & offene Punkte">
              <span style={{fontSize:28}}>✉️</span>
              {catchAllItems.length>0&&
                <span style={{position:"absolute",top:-1,right:-1,width:12,height:12,borderRadius:"50%",background:C.red,boxShadow:"0 0 0 2px #fff"}}/>}
            </button>
          )}
          {!isGuest&&myVehicles.length>0&&(
            <button onClick={()=>setShowInfoModal("akten")}
              style={{background:"none",border:"none",cursor:"pointer",padding:2,position:"relative",flexShrink:0,lineHeight:1}}
              title={akteItems.length?`${akteItems.length} offene Punkte in deinen Fahrzeugakten`:"Fahrzeugakten: nichts offen"}
              aria-label="Offene Punkte in den Fahrzeugakten">
              <span style={{fontSize:26}}>🔧</span>
              {akteItems.length>0&&
                <span style={{position:"absolute",top:-1,right:-1,width:12,height:12,borderRadius:"50%",background:C.red,boxShadow:"0 0 0 2px #fff"}}/>}
            </button>
          )}
        </div>
      </div>

      <div className={`app-main tab-${tab}`} style={{padding:"14px 14px 0",maxWidth:560,margin:"0 auto"}}>

        {/* DASHBOARD */}
        {tab==="dashboard"&&isGuest&&(
          <div style={{padding:"32px 20px",textAlign:"center",animation:"fadeIn .2s"}}>
            <div style={{fontSize:48,marginBottom:16}}>🔒</div>
            <div style={{fontFamily:"'Inter',sans-serif",fontSize:24,fontWeight:900,color:"#fff",marginBottom:8}}>
              Gast-Modus
            </div>
            <div style={{fontSize:14,color:C.muted,lineHeight:1.7,marginBottom:24}}>
              Du bist als Gast angemeldet und kannst Nachrichten an Fahrzeughalter senden.<br/>
              Für alle Club-Features benötigst du ein Mitgliedskonto.
            </div>
            <button onClick={()=>{setScreen("splash");setLoginForm(p=>({...p,mode:"register"}));}}
              style={{background:"none",border:`1.5px solid ${C.red}`,borderRadius:10,padding:"12px",color:C.red,cursor:"pointer",fontSize:14,fontWeight:700,fontFamily:"'Inter',sans-serif",width:"100%",marginBottom:10}}>
              🏁 Jetzt Mitglied werden
            </button>
            <button onClick={()=>{setMe(null);setScreen("splash");}}
              style={{background:"none",border:"none",color:C.muted,cursor:"pointer",fontSize:15,fontFamily:"'Inter',sans-serif"}}>
              Abmelden
            </button>
          </div>
        )}
        {tab==="dashboard"&&!isGuest&&me?.role==="workshop"&&(
          <div style={{animation:"fadeIn .2s",padding:16}}>
            <div style={{fontSize:15,fontWeight:800,color:C.white,letterSpacing:.2,paddingBottom:8,borderBottom:`1px solid ${C.gold}66`,marginBottom:16,lineHeight:1.3}}>🔧 Werkstatt-Zugänge</div>
            {myWorkshopGrants.length===0?(
              <div style={{textAlign:"center",padding:"40px 20px",color:C.muted}}>
                <div style={{fontSize:40,marginBottom:10}}>🔧</div>
                <div style={{fontSize:15}}>Noch keine Fahrzeugzugänge. Scanne den QR-Code eines Fahrzeugs und beantrage einen Service-Eintrag.</div>
              </div>
            ):myWorkshopGrants.map(g=>{
              const fv = vehicles[g.vehicleId] || Object.values(DEMO_VEHICLES).find(x=>x.id===g.vehicleId);
              return (
                <div key={g.id} style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,padding:"14px",marginBottom:10}}>
                  <div style={{fontWeight:700,fontSize:16,color:C.white,marginBottom:4}}>{fv?fv.hersteller+" "+fv.modell:"Fahrzeug "+g.vehicleId}</div>
                  {g.status==="pending"&&<div style={{fontSize:13,color:C.gold}}>Anfrage wartet auf Bestätigung</div>}
                  {g.status==="active"&&(
                    <>
                      <div style={{fontSize:13,color:C.green,marginBottom:10}}>✓ Zugang aktiv ({g.scope==="ongoing"?"dauerhaft":"einmalig"})</div>
                      <div style={{display:"flex",gap:8}}>
                        <button className="btn sm ghost" style={{flex:1}} onClick={()=>loadWorkshopVehicleView(g)}>Eigene Einträge</button>
                        <button className="btn sm" style={{flex:1}} onClick={()=>setShowWorkshopEntryForm(g)}>+ Eintrag</button>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* ── Werkstatt: eingeschränkte Fahrzeugansicht — nur eigene Einträge ── */}
        {showWorkshopVehicleView&&(()=>{
          const grant = showWorkshopVehicleView;
          const fv = vehicles[grant.vehicleId] || Object.values(DEMO_VEHICLES).find(x=>x.id===grant.vehicleId);
          return (
            <div className="overlay" onClick={e=>{if(e.target===e.currentTarget)setShowWorkshopVehicleView(null);}}>
              <div className="sheet">
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:4}}>
                  <div className="cond" style={{fontFamily:"'Inter',sans-serif",fontSize:20,fontWeight:900,color:C.white}}>
                    {fv?fv.hersteller+" "+fv.modell:"Fahrzeug"}
                  </div>
                  <button onClick={()=>setShowWorkshopVehicleView(null)}
                    style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1,flexShrink:0}}>✕</button>
                </div>
                <div style={{fontSize:12,color:C.muted,marginBottom:16,lineHeight:1.5}}>
                  Nur die von dir erstellten Einträge sind sichtbar — Einträge anderer Werkstätten oder des Eigentümers bleiben verborgen.
                </div>
                {workshopVehicleEntries.length===0?(
                  <div style={{textAlign:"center",padding:"24px 0",color:C.muted,fontSize:14}}>
                    Noch keine eigenen Einträge für dieses Fahrzeug.
                  </div>
                ):workshopVehicleEntries.map(e=>(
                  <div key={e.id} style={{padding:"12px 0",borderBottom:`1px solid ${C.border}`}}>
                    <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:3}}>
                      <span style={{fontWeight:700,fontSize:14,color:C.white}}>{e.type}</span>
                      <span style={{fontSize:13,color:C.muted,flexShrink:0}}>{fmtDate(e.date)}</span>
                    </div>
                    {e.km&&<div style={{fontSize:13,color:C.muted,marginBottom:2}}>{parseInt(e.km).toLocaleString("de-DE")} km</div>}
                    {e.notes&&<div style={{fontSize:14,color:"#888",lineHeight:1.5}}>{e.notes}</div>}
                  </div>
                ))}
                <button className="btn" style={{width:"100%",marginTop:16}}
                  onClick={()=>{setShowWorkshopVehicleView(null);setShowWorkshopEntryForm(grant);}}>
                  + Weiteren Eintrag erstellen
                </button>
              </div>
            </div>
          );
        })()}

        {/* ── Werkstatt: Service-Eintrag erstellen ── */}
        {showWorkshopEntryForm&&(
          <div className="overlay" onClick={e=>{if(e.target===e.currentTarget)setShowWorkshopEntryForm(null);}}>
            <div className="sheet">
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:4}}>
                <div className="cond" style={{fontFamily:"'Inter',sans-serif",fontSize:20,fontWeight:900,color:C.white}}>🔧 Service-Eintrag</div>
                <button onClick={()=>setShowWorkshopEntryForm(null)}
                  style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1,flexShrink:0}}>✕</button>
              </div>
              <div style={{fontSize:13,color:C.muted,marginBottom:16}}>
                Wird als "{me?.workshopName||me?.name}" im Logbuch vermerkt.
              </div>
              <select className="inp" value={workshopEntryForm.type} onChange={e=>setWorkshopEntryForm(p=>({...p,type:e.target.value}))} style={{marginBottom:8}}>
                {["Ölwechsel","Inspektion","Reifenwechsel","Bremsenwechsel","Hauptuntersuchung","Sonstiges"].map(t=><option key={t}>{t}</option>)}
              </select>
              <input className="inp" type="number" inputMode="numeric" placeholder="Kilometerstand *" style={{marginBottom:8}}
                value={workshopEntryForm.km} onChange={e=>setWorkshopEntryForm(p=>({...p,km:e.target.value}))}/>
              <input className="inp" placeholder="Notizen" style={{marginBottom:16}}
                value={workshopEntryForm.notes} onChange={e=>setWorkshopEntryForm(p=>({...p,notes:e.target.value}))}/>
              <button className="btn" style={{width:"100%"}} onClick={saveWorkshopEntry}>Speichern ✓</button>
            </div>
          </div>
        )}

        {tab==="dashboard"&&!isGuest&&me?.role!=="workshop"&&(
          <div className="dash-grid" style={{animation:"fadeIn .2s"}}>
            <div className="dash-col">

            {/* Demo-Hinweis erscheint als Popup-Overlay nach 3 Sekunden — siehe globaler Overlay-Bereich */}
            {/* ── 1. Infos & Neuigkeiten ── */}
            <div style={{marginBottom:32}}>
              <div style={{marginBottom:16}}>
                <div style={{fontSize:18,fontWeight:800,color:C.white,letterSpacing:.2,paddingBottom:8,borderBottom:`1px solid ${C.gold}66`,marginBottom:8,lineHeight:1.3}}>📰 Infos & Neuigkeiten</div>
                <div style={{display:"flex",justifyContent:"flex-end"}}>
                  <button onClick={()=>setShowNewsArchive(p=>!p)}
                    style={{background:"none",border:"none",color:showNewsArchive?C.gold:C.muted,fontSize:13,fontWeight:700,cursor:"pointer",display:"flex",alignItems:"center",gap:4}}>
                    📁 {showNewsArchive?"Aktuelle":"Archiv"}
                  </button>
                </div>
              </div>

              {/* Willkommen — für diese Sitzung schließbar über das X */}
              {!showNewsArchive&&!welcomeDismissed && (()=>{
                const welcome = DEMO_NEWS.find(n=>n.type==="welcome");
                if(!welcome) return null;
                return (
                  <div style={{background:"#ffffff",border:"1px solid #e5e7eb",borderRadius:12,padding:"14px 14px",marginBottom:10,position:"relative"}}>
                    <button onClick={()=>{
                        setWelcomeDismissed(true);
                        if(me?.id && !isDemo){
                          const DB=window.PCN_DB;
                          DB?.members?.markWelcomeSeen(me.id).catch(()=>{});
                        }
                      }}
                      aria-label="Schließen"
                      style={{position:"absolute",top:8,right:8,background:"none",border:"none",
                        cursor:"pointer",fontSize:16,color:"#999",padding:6,lineHeight:1}}>
                      ✕
                    </button>
                    <div style={{display:"flex",gap:10,alignItems:"flex-start",paddingRight:22}}>
                      <span style={{fontSize:22,flexShrink:0}}>🎉</span>
                      <div style={{flex:1}}>
                        <div style={{fontSize:15,fontWeight:700,color:"#111",marginBottom:4}}>{welcome.title}</div>
                        <div style={{fontSize:15,color:"#555",lineHeight:1.6}}>{welcome.body}</div>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {showNewsArchive?(()=>{
                const dbNews = (window._dbNews||[]).filter(n=>n&&!DEMO_NEWS.find(d=>d.id===String(n.id)));
                const readPts = dbPointEvents.filter(e=>e.eventType==="news_read").map(e=>e.refId);
                const archived = [...dbNews, ...DEMO_NEWS]
                  .filter(n=>n.type!=="welcome" && (newsState[n.id]==="read" || readPts.includes(String(n.id))))
                  .sort((a,b)=>new Date(b.date)-new Date(a.date));
                if(!archived.length) return <div style={{fontSize:13,color:C.muted,padding:"20px 0",textAlign:"center"}}>Noch keine gelesenen Neuigkeiten im Archiv.</div>;
                return archived.map(n=>(
                  <div key={n.id} onClick={()=>setViewNews(n)}
                    style={{background:"#0d0d0d",border:`1px solid ${C.border}`,borderRadius:10,padding:"12px 14px",marginBottom:8,cursor:"pointer",
                      display:"flex",gap:10,alignItems:"center",opacity:.7}}>
                    <span style={{fontSize:18,flexShrink:0}}>{n.icon}</span>
                    <div style={{flex:1,minWidth:0}}>
                      <div style={{fontSize:14,fontWeight:700,color:C.white,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{n.title}</div>
                      <div style={{fontSize:11,color:C.muted}}>{fmtDate(n.date)} · gelesen</div>
                    </div>
                  </div>
                ));
              })():(
              (()=>{
                const dbNews = (window._dbNews||[]).filter(n=>n&&!DEMO_NEWS.find(d=>d.id===String(n.id)));
                const readPts = dbPointEvents.filter(e=>e.eventType==="news_read").map(e=>e.refId);
                const items = [...dbNews, ...DEMO_NEWS]
                  .filter(n=>n.type!=="welcome" && newsState[n.id]!=="read" && !readPts.includes(String(n.id)))
                  .sort((a,b)=>new Date(b.date)-new Date(a.date));
                if(!items.length) return (
                  <div style={{background:"#0d0d0d",border:`1px solid ${C.border}`,borderRadius:12,padding:"16px 14px",marginBottom:8,textAlign:"center"}}>
                    <div style={{fontSize:14,color:C.muted,lineHeight:1.6}}>Keine Neuigkeiten. Du hast alles gelesen. ✔️</div>
                  </div>
                );
                return (
                  <div style={{display:"flex",gap:12,overflowX:"auto",scrollbarWidth:"none",
                    WebkitOverflowScrolling:"touch",paddingBottom:4,marginBottom:8,
                    maskImage:items.length>1?"linear-gradient(90deg,#000 88%,transparent)":"none",
                    WebkitMaskImage:items.length>1?"linear-gradient(90deg,#000 88%,transparent)":"none"}}>
                    {items.map(n=>{
                      const isRemind = newsState[n.id]==="remind";
                      // Teaser: first 80 chars
                      const teaser = n.body ? n.body.replace(/\n/g," ").slice(0,90)+(n.body.length>90?"…":"") : "";
                      return (
                        <div key={n.id} onClick={()=>setViewNews(n)}
                          style={{background:isRemind?`${C.amber}10`:n.pinned?`${C.red}10`:"#0d0d0d",
                            border:`1px solid ${isRemind?C.amber+"55":C.red+"33"}`,
                            borderRadius:12,padding:"13px 14px",width:240,flexShrink:0,cursor:"pointer"}}>
                          <div style={{display:"flex",gap:10,alignItems:"flex-start"}}>
                            <span style={{fontSize:20,flexShrink:0,marginTop:1}}>{n.icon}</span>
                            <div style={{flex:1,minWidth:0}}>
                              <div style={{display:"flex",gap:6,alignItems:"center",marginBottom:4}}>
                                <div style={{fontSize:15,fontWeight:700,color:C.white,flex:1,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{n.title}</div>
                                {n.pinned&&<span style={{background:C.red,color:"#fff",fontSize:8,fontWeight:800,padding:"2px 6px",borderRadius:4,flexShrink:0}}>NEU</span>}
                              </div>
                              <div style={{fontSize:14,color:"#bbb",lineHeight:1.7,marginBottom:10}}>{teaser}</div>
                              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                                <span style={{fontSize:9,color:"#444"}}>{fmtDate(n.date)}</span>
                                <span style={{fontSize:13,color:C.red,fontWeight:700}}>Lesen →</span>
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()
              )}
            </div>

            {/* ── Onboarding-Checkliste — nur bis alles erledigt ist ── */}
            {!isGuest&&!isDemo&&(()=>{
              const hasVehicle = myVehicles.length>0;
              const hasBday = !!me?.geburtstag;
              const hasEvent = myParticipations.length>0;
              const steps = [
                {done:onboardingDone, icon:"🎓", label:"Einführung durchgehen", hint:`${ONBOARDING_STEPS.length} kurze Schritte – jeder bringt Punkte`, pts:ONBOARDING_TOTAL-[...onboardingConfirmed].length*POINTS.onboarding_step, go:openOnboarding},
                {done:hasVehicle,  icon:"🚗", label:"Fahrzeug anlegen",       hint: justRegistered ? "Heute angelegt = doppelte Punkte!" : "Schaltet QR-Code, Logbuch und Events frei", pts: justRegistered ? POINTS.vehicle_added*POINTS.vehicle_added_registration_bonus_mult : POINTS.vehicle_added, go:()=>setShowAddV(true)},
                {done:hasBday,     icon:"🎂", label:"Geburtstag hinterlegen", hint:"Nur für den Vorstand sichtbar", pts:POINTS.birthday, go:()=>openEditProfile()},
                {done:hasEvent,    icon:"🏁", label:"Für ein Event anmelden", hint:"Beim nächsten Termin dabei sein", pts:POINTS.event_confirmed, go:()=>setTab("events")},
              ];
              const doneCount = steps.filter(s=>s.done).length;
              if(doneCount===steps.length) return null;   // fertig → ausblenden
              return (
                <div style={{background:`linear-gradient(135deg, ${C.gold}0d, transparent)`,
                  border:`1px solid ${C.gold}33`,borderRadius:14,padding:"15px",marginBottom:16}}>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:11}}>
                    <div>
                      <div style={{fontSize:16,fontWeight:800,color:C.gold}}>Willkommen im PCN 🏁</div>
                      <div style={{fontSize:13,color:C.muted,marginTop:1}}>Noch {steps.length-doneCount} Schritt{steps.length-doneCount!==1?"e":""} bis alles eingerichtet ist</div>
                    </div>
                    <div style={{fontFamily:"'Inter',sans-serif",fontSize:20,fontWeight:900,color:C.gold}}>
                      {doneCount}/{steps.length}
                    </div>
                  </div>
                  <div style={{height:4,background:"#ffffff10",borderRadius:99,overflow:"hidden",marginBottom:12}}>
                    <div style={{height:"100%",width:`${doneCount/steps.length*100}%`,background:C.gold,borderRadius:99,transition:"width .5s ease"}}/>
                  </div>
                  {steps.map(s=>(
                    <button key={s.label} className="hov" onClick={s.done?undefined:s.go} disabled={s.done}
                      style={{width:"100%",display:"flex",gap:11,alignItems:"center",padding:"9px 0",
                        borderBottom:`1px solid ${C.border}`,background:"none",border:"none",
                        borderBottomStyle:"solid",cursor:s.done?"default":"pointer",textAlign:"left",
                        opacity:s.done?.45:1,fontFamily:"'Inter',sans-serif"}}>
                      <span style={{fontSize:15,width:22,textAlign:"center",flexShrink:0}}>{s.done?"✓":s.icon}</span>
                      <div style={{flex:1,minWidth:0}}>
                        <div style={{fontSize:15,fontWeight:600,color:s.done?C.muted:C.white,
                          textDecoration:s.done?"line-through":"none"}}>{s.label}</div>
                        {!s.done&&<div style={{fontSize:12,color:"#666",marginTop:1}}>{s.hint}</div>}
                      </div>
                      {!s.done&&(
                        <span style={{fontSize:13,color:C.gold,fontWeight:700,flexShrink:0,
                          fontFamily:"'Inter',sans-serif"}}>+{s.pts.toLocaleString("de-DE")}</span>
                      )}
                    </button>
                  ))}
                </div>
              );
            })()}

            <div className="dash-desk">{renderDashPlatform()}</div>
            </div>
            <div className="dash-col">
            {/* ── 2. Meine Fahrzeuge ── */}
            <div style={{marginBottom:32}}>
              <div style={{marginBottom:16}}>
                <div style={{fontSize:18,fontWeight:800,color:C.white,letterSpacing:.2,paddingBottom:8,borderBottom:`1px solid ${C.gold}66`,marginBottom:10,lineHeight:1.3,display:"block"}}>🚗 Meine Fahrzeuge</div>
                <div style={{display:"flex",gap:6,flexWrap:"wrap",justifyContent:"flex-end"}}>
                  <button className="btn sm ghost" onClick={()=>setShowTransferPanel("__request__")}>🔑 Fremde QAR-ID beantragen</button>
                  <button className="btn sm" style={{background:C.gold,color:"#000"}} onClick={()=>setShowAddV(true)}>Fahrzeug hinzufügen</button>
                </div>
              </div>
              {myVehicles.length===0?(
                <div style={{background:C.card,border:`1.5px dashed ${C.border}`,borderRadius:12,padding:"28px",textAlign:"center",cursor:"pointer"}} onClick={()=>setShowAddV(true)}>
                  <div style={{fontSize:32,marginBottom:8}}>🏎️</div>
                  <div style={{fontSize:15,color:C.white,fontWeight:600,marginBottom:4}}>Erstes Fahrzeug hinzufügen</div>
                  <div style={{fontSize:13,color:C.muted}}>Schaltet QR-Code, Logbuch und Events frei · <span style={{color:C.gold,fontWeight:700}}>+{POINTS.vehicle_added} Pkt</span></div>
                </div>
              ):<div className="veh-list">{myVehicles.map(v=>(
                <div key={v.id} className="veh-card" style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,marginBottom:10,overflow:"hidden",display:"flex",alignItems:"stretch",cursor:"pointer"}}
                  onClick={()=>{setViewV(v);setScreen("vehicle");}}>
                  <div className="veh-card-img" style={{width:140,height:100,background:"#111",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>
                    {getCoverImage(v)?<img src={getCoverImage(v)} alt="" style={{width:"100%",height:"100%",objectFit:"cover"}} onError={e=>e.target.style.display="none"}/>:<span style={{fontSize:36}}>🏎️</span>}
                  </div>
                  <div style={{flex:1,minWidth:0,padding:"12px 14px",display:"flex",alignItems:"center",gap:8}}>
                  <div style={{flex:1,minWidth:0}}>
                    <div style={{display:"flex",alignItems:"center",gap:5}}>
                      <div style={{fontWeight:700,fontSize:16,color:C.white,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{v.hersteller} {v.modell}</div>
                      {getVehicleSealStatus(v).earned&&<SealBadge size="sm"/>}
                      {(()=>{ const nf=openFindingsOf(v.id), nb=briefingActionsOf(v.id), ld=legalDraftFor(v.id);
                        const parts=[nf&&(nf===1?"1 offener Mangel":`${nf} offene Mängel`), nb&&(nb===1?"1 Werkstatt-Punkt wartet auf dich":`${nb} Werkstatt-Punkte warten auf dich`), ld&&"angefangene Unfallmeldung"].filter(Boolean);
                        return parts.length ? <RedDot title={parts.join(" · ")}/> : null; })()}
                      {pendingTransferVehicleIds.has(v.id)&&
                        <span title="Übertragungsantrag wartet auf deine Bestätigung"
                          style={{width:9,height:9,borderRadius:"50%",background:C.red,flexShrink:0,boxShadow:`0 0 0 2px ${C.red}33`}}/>}
                      {pendingWorkshopVehicleIds.has(v.id)&&
                        <span title="Werkstatt-Anfrage wartet auf deine Bestätigung"
                          style={{width:9,height:9,borderRadius:"50%",background:C.gold,flexShrink:0,boxShadow:`0 0 0 2px ${C.gold}33`}}/>}
                    </div>
                    <div style={{display:"flex",gap:8,marginTop:3,alignItems:"center",flexWrap:"wrap"}}>
                      <span style={{fontSize:13,color:C.muted}}>{fmtKz(v.kennzeichen,v.baujahr)} · {v.baujahr}</span>
                      {(logbook[v.id]||[]).length>0&&<span style={{fontSize:12,color:C.green,fontWeight:700}}>📋 {(logbook[v.id]||[]).length}</span>}
                      {openFindingsOf(v.id)>0&&<span style={{fontSize:12,color:C.red,fontWeight:700}}>🔍 {openFindingsOf(v.id)} offen</span>}
                      {(listings[v.id]||[]).length>0&&
                        <span style={{background:`${C.gold}22`,color:C.gold,borderRadius:4,padding:"1px 6px",fontSize:12,fontWeight:800}}>💰</span>}
                    </div>
                  </div>
                  <span style={{fontSize:20,color:C.muted,flexShrink:0}}>›</span>
                  </div>
                </div>
              ))}</div>}
            </div>

            {renderDashDiscover()}

              <div className="dash-mob">{renderDashPlatform()}</div>
            </div>
          </div>
        )}

        {/* EVENTS */}
        {tab==="events"&&!isGuest&&(()=>{
          const now = new Date();
          const weekEnd = new Date(now.getTime() + 7*864e5);
          const monthEnd = new Date(now.getFullYear(), now.getMonth()+1, 0);
          const filteredEvents = Object.values(events).filter(ev=>{
            const myReg = (participants[ev.id]||[]).find(p=>p.userId===me?.id&&p.status!=="cancelled");
            if(eventFilters.onlyMine && !myReg) return false;
            if(eventFilters.category && ev.category!==eventFilters.category) return false;
            if(eventFilters.price){
              const raw = String(ev.entryFee||ev.price||"").trim();
              const free = !raw || /^(kostenlos|frei|gratis|0|0\s*€|€\s*0)$/i.test(raw);
              if(eventFilters.price==="free" && !free) return false;
              if(eventFilters.price==="paid" && free) return false;
            }
            if(eventFilters.period){
              const d = new Date(ev.date);
              if(eventFilters.period==="week" && (d<now||d>weekEnd)) return false;
              if(eventFilters.period==="month" && (d<now||d>monthEnd)) return false;
              if(eventFilters.period==="past" && d>=now) return false;
            }
            if(eventFilters.onlySpotsLeft){
              const confirmed = (participants[ev.id]||[]).filter(p=>p.status==="confirmed").length;
              if(confirmed >= (ev.maxParticipants||100)) return false;
            }
            return true;
          });
          return (
          <div style={{animation:"fadeIn .2s"}}>

            {/* ── Kalender abonnieren — alle Events automatisch & dauerhaft im eigenen Kalender ── */}
            <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,marginBottom:16}}>
              <div style={{padding:"12px 14px",display:"flex",alignItems:"center",gap:10}}>
                <span style={{fontSize:20,flexShrink:0}}>📆</span>
                <div style={{flex:1,minWidth:0}}>
                  <div style={{fontSize:14,fontWeight:700,color:C.white}}>Kalender abonnieren</div>
                  <div style={{fontSize:12,color:C.muted}}>Alle Events in deinem Handy-Kalender abonnieren</div>
                </div>
                <button onClick={async()=>{
                    await navigator.clipboard.writeText(ICAL_FEED_URL);
                    toast_("Abo-Link kopiert ✓");
                  }}
                  style={{background:"none",border:`1px solid ${C.gold}`,borderRadius:7,padding:"6px 10px",
                    color:C.gold,fontSize:12,fontWeight:700,cursor:"pointer",flexShrink:0}}>
                  Link kopieren
                </button>
              </div>
              <button onClick={()=>setShowCalHelp(true)}
                style={{width:"100%",background:"none",border:"none",borderTop:`1px solid ${C.border}`,
                  color:C.muted,fontSize:12,cursor:"pointer",padding:"9px 14px",
                  display:"flex",alignItems:"center",gap:4,fontFamily:"'Inter',sans-serif"}}>
                ▸ Wie geht das?
              </button>
            </div>

            {/* ── Live-Standort-Gruppen für Ausfahrten ── */}
            <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,marginBottom:32}}>
              <div style={{padding:"12px 14px",display:"flex",alignItems:"center",gap:10}}>
                <span style={{fontSize:20,flexShrink:0}}>🗺️</span>
                <div style={{flex:1,minWidth:0}}>
                  <div style={{fontSize:14,fontWeight:700,color:C.white}}>Live-Ausfahrt</div>
                  <div style={{fontSize:12,color:C.muted}}>Standort mit Mitgliedern teilen, live auf der Karte</div>
                </div>
                <button onClick={()=>setShowCreateLiveGroup(true)}
                  style={{background:"none",border:`1px solid ${C.gold}`,borderRadius:7,padding:"6px 10px",
                    color:C.gold,fontSize:12,fontWeight:700,cursor:"pointer",flexShrink:0}}>
                  + Starten
                </button>
              </div>
              {myLiveGroups.length>0?myLiveGroups.map(g=>(
                <button key={g.id} onClick={()=>openLiveGroup(g.id)}
                  style={{width:"100%",background:"none",border:"none",borderTop:`1px solid ${C.border}`,
                    padding:"12px 14px",cursor:"pointer",display:"flex",justifyContent:"space-between",
                    alignItems:"center",fontFamily:"'Inter',sans-serif"}}>
                  <div style={{textAlign:"left"}}>
                    <div style={{fontWeight:700,fontSize:14,color:C.white}}>{g.name}</div>
                    <div style={{fontSize:13,color:C.muted}}>{g.myStatus==="invited"?"Du wurdest eingeladen":"Läuft gerade"}</div>
                  </div>
                  <span style={{fontSize:18,color:g.myStatus==="invited"?C.gold:C.green}}>{g.myStatus==="invited"?"✉️":"🟢"}</span>
                </button>
              )):null}
            </div>

            {/* View toggle + Filter */}
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14,gap:8}}>
              <div style={{fontSize:17,fontWeight:800,color:C.white}}>Veranstaltungen 2026</div>
              <div style={{display:"flex",alignItems:"center",gap:8}}>
                {(()=>{
                  const activeCount = [eventFilters.onlyMine, eventFilters.category, eventFilters.price,
                    eventFilters.period, eventFilters.onlySpotsLeft].filter(Boolean).length;
                  return (
                    <button onClick={()=>setShowEventFilters(true)}
                      style={{position:"relative",background:activeCount?`${C.blue}22`:"#1a1a1a",
                        border:`1px solid ${activeCount?C.blue+"66":C.border}`,borderRadius:8,
                        padding:"8px 10px",cursor:"pointer",display:"flex",alignItems:"center",gap:5}}>
                      <span style={{fontSize:14}}>⚙️</span>
                      {activeCount>0&&(
                        <span style={{background:C.red,color:"#fff",fontSize:12,fontWeight:800,
                          borderRadius:99,minWidth:16,height:16,display:"flex",alignItems:"center",
                          justifyContent:"center",padding:"0 4px"}}>{activeCount}</span>
                      )}
                    </button>
                  );
                })()}
                <div style={{display:"flex",background:"#1a1a1a",borderRadius:8,padding:2}}>
                  {[["list","☰ Liste"],["calendar","📅 Kalender"]].map(([v,label])=>(
                    <button key={v} onClick={()=>setEventsView(v)}
                      style={{padding:"7px 12px",border:"none",borderRadius:6,cursor:"pointer",
                        fontFamily:"'Inter',sans-serif",fontWeight:700,fontSize:14,
                        background:eventsView===v?C.blue:"transparent",
                        color:eventsView===v?"#fff":C.muted,transition:"all .15s"}}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* ── Event-Historie: Zusammenfassung — nur sichtbar bei aktivem
                 "Vergangen"-Filter, ergänzt den reinen Listen-Filter um eine
                 echte Übersicht statt nur einer gefilterten Liste. ── */}
            {eventFilters.period==="past"&&(()=>{
              const pastConfirmed = myParticipations.filter(p=>{
                const ev = events[p.eventId];
                return p.status==="confirmed" && ev && new Date(ev.date) < new Date();
              });
              const pointsEarned = pastConfirmed.length * POINTS.event_confirmed;
              return (
                <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:14,padding:16,marginBottom:14}}>
                  <div style={{fontSize:17,fontWeight:800,color:C.muted,marginBottom:10,letterSpacing:.2}}>
                    📖 Meine Event-Historie
                  </div>
                  <div style={{display:"flex",gap:20,marginBottom:pastConfirmed.length?12:0}}>
                    <div>
                      <div style={{fontSize:22,fontWeight:900,color:C.white}}>{pastConfirmed.length}</div>
                      <div style={{fontSize:13,color:C.muted}}>besuchte Events</div>
                    </div>
                    <div>
                      <div style={{fontSize:22,fontWeight:900,color:C.gold}}>+{pointsEarned}</div>
                      <div style={{fontSize:13,color:C.muted}}>Punkte verdient</div>
                    </div>
                  </div>
                  {pastConfirmed.length>0&&(
                    <div style={{borderTop:`1px solid ${C.border}`,paddingTop:10,display:"flex",flexDirection:"column",gap:6}}>
                      {pastConfirmed
                        .sort((a,b)=>new Date(events[b.eventId]?.date||0)-new Date(events[a.eventId]?.date||0))
                        .map(p=>{
                          const ev = events[p.eventId];
                          const veh = vehicles[p.vehicleId];
                          return (
                            <div key={p.id} style={{display:"flex",justifyContent:"space-between",alignItems:"center",fontSize:14}}>
                              <span style={{color:C.white}}>{ev?.name||"Event"}</span>
                              <span style={{color:C.muted}}>{veh?`${veh.hersteller||""} ${veh.modell||""}`.trim():"—"}</span>
                            </div>
                          );
                        })}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* LIST VIEW */}
            {eventsView==="list"&&filteredEvents.sort((a,b)=>eventFilters.period==="past" ? new Date(b.date)-new Date(a.date) : new Date(a.date)-new Date(b.date)).map(ev=>{
              const days=daysUntil(ev.date);
              // Nur eine aktive (nicht selbst zurückgezogene) Anmeldung zählt als "meine Registrierung" —
              // dasselbe Muster wie in EventDetail, damit eine stornierte Anmeldung nicht fälschlich
              // noch als "angemeldet" markiert wird.
              const myReg=(participants[ev.id]||[]).find(p=>p.userId===me?.id&&!(p.status==="cancelled"&&p.cancelledBy==="member"));
              const confirmedCount=(participants[ev.id]||[]).filter(p=>p.status==="confirmed").length;
              const isFull=confirmedCount>=(ev.maxParticipants||100);
              // Statusfarbe: bestätigt=grün, in Prüfung=gelb, abgelehnt ODER ausgebucht=rot, sonst hellblau
              const statusCol = myReg?.status==="confirmed" ? C.green
                : myReg?.status==="pending" ? C.amber
                : (myReg?.status==="cancelled"&&myReg?.cancelledBy==="admin") ? "#ef4444"
                : isFull ? "#ef4444"
                : "#38bdf8";
              return (
                <div key={ev.id}
                  style={{background:C.card,borderRadius:14,marginBottom:12,overflow:"hidden",cursor:"pointer",
                    border:`2px solid ${statusCol}66`}}
                  onClick={()=>{setViewEv(ev);setScreen("event");}}>
                  {/* Color bar top */}
                  <div style={{height:4,background:statusCol}}/>
                  <div style={{padding:"14px"}}>
                    <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:8}}>
                      <div style={{flex:1,minWidth:0}}>
                        <div style={{display:"flex",gap:8,alignItems:"center",marginBottom:4,flexWrap:"wrap"}}>
                          <span style={{background:`${C.red}22`,color:C.red,borderRadius:6,padding:"3px 9px",fontSize:14,fontWeight:700}}>{ev.category}</span>
                          {(()=>{
                            // Preis: leer oder "kostenlos"/"frei"/"0" → gratis
                            const raw = String(ev.entryFee||ev.price||"").trim();
                            const free = !raw || /^(kostenlos|frei|gratis|0|0\s*€|€\s*0)$/i.test(raw);
                            return free
                              ? <span style={{background:`${C.green}22`,color:C.green,borderRadius:6,padding:"3px 9px",fontSize:14,fontWeight:800}}>Kostenlos</span>
                              : <span style={{background:`${C.gold}22`,color:C.gold,borderRadius:6,padding:"3px 9px",fontSize:14,fontWeight:800}}>💶 {raw}</span>;
                          })()}
                          {myReg?.status==="confirmed"
                            ? <span style={{background:`${C.green}22`,color:C.green,borderRadius:6,padding:"3px 9px",fontSize:14,fontWeight:800}}>✓ Angemeldet #{myReg.startNr}</span>
                            : myReg?.status==="pending"
                              ? <span style={{background:`${C.amber}22`,color:C.amber,borderRadius:6,padding:"3px 9px",fontSize:14,fontWeight:800}}>⏳ In Prüfung</span>
                              : myReg?.status==="cancelled"&&myReg?.cancelledBy==="admin"
                                ? <span style={{background:"#ef444422",color:"#ef4444",borderRadius:6,padding:"3px 9px",fontSize:14,fontWeight:800}}>✕ Abgelehnt</span>
                                : <span style={{background:`${C.border}44`,color:C.muted,borderRadius:6,padding:"3px 9px",fontSize:14,fontWeight:600}}>Nicht angemeldet</span>
                          }
                          <span style={{background:`${C.gold}22`,color:C.gold,borderRadius:6,padding:"3px 9px",fontSize:14,fontWeight:800}}>⚡ +{POINTS.event_confirmed}</span>
                        </div>
                        <div style={{fontWeight:800,fontSize:17,color:C.white,marginBottom:3}}>{ev.name}</div>
                        <div style={{fontSize:15,color:C.muted}}>{fmtDate(ev.date)} · {ev.location}</div>
                      </div>
                      <div style={{textAlign:"center",background:days<=0?"#1a1a1a":days<=7?`${C.amber}22`:`${C.border}33`,borderRadius:10,padding:"8px 10px",marginLeft:10,flexShrink:0}}>
                        <div style={{fontFamily:"'Inter',sans-serif",fontSize:22,fontWeight:900,color:days<=0?C.red:days<=7?C.amber:C.white,lineHeight:1}}>
                          {days<=0?"Heute":days}
                        </div>
                        {days>0&&<div style={{fontSize:12,color:C.muted}}>Tage</div>}
                      </div>
                    </div>
                    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                      <span style={{fontSize:14,color:C.muted}}>💶 {ev.entryFee}</span>
                      <span style={{fontSize:14,color:C.muted}}>
                        {(participants[ev.id]||[]).length}/{ev.maxParticipants} Plätze
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}

            {/* CALENDAR VIEW */}
            {eventsView==="calendar"&&(()=>{
              const year = calMonth.getFullYear();
              const month = calMonth.getMonth();
              const firstDay = new Date(year, month, 1).getDay();
              const daysInMonth = new Date(year, month+1, 0).getDate();
              const startOffset = (firstDay+6)%7; // Mon=0
              const eventsThisMonth = filteredEvents.filter(ev=>{
                const d=new Date(ev.date); return d.getFullYear()===year && d.getMonth()===month;
              });
              const eventsByDay = {};
              eventsThisMonth.forEach(ev=>{ const d=new Date(ev.date).getDate(); (eventsByDay[d]=eventsByDay[d]||[]).push(ev); });
              const today = new Date().getDate();
              const todayMonth = new Date().getMonth();
              const todayYear = new Date().getFullYear();
              const isToday = (d) => d===today && month===todayMonth && year===todayYear;

              return (
                <div>
                  {/* Month nav */}
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14}}>
                    <button onClick={()=>setCalMonth(new Date(year,month-1,1))}
                      style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:8,padding:"8px 14px",color:C.white,cursor:"pointer",fontSize:16,fontFamily:"'Inter',sans-serif"}}>‹</button>
                    <div style={{fontFamily:"'Inter',sans-serif",fontSize:22,fontWeight:800,color:C.white}}>
                      {new Date(year,month).toLocaleDateString("de-DE",{month:"long",year:"numeric"})}
                    </div>
                    <button onClick={()=>setCalMonth(new Date(year,month+1,1))}
                      style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:8,padding:"8px 14px",color:C.white,cursor:"pointer",fontSize:16,fontFamily:"'Inter',sans-serif"}}>›</button>
                  </div>

                  {/* Day headers */}
                  <div style={{display:"grid",gridTemplateColumns:"repeat(7,1fr)",marginBottom:4}}>
                    {["Mo","Di","Mi","Do","Fr","Sa","So"].map(d=>(
                      <div key={d} style={{textAlign:"center",fontSize:14,fontWeight:700,color:C.muted,padding:"4px 0"}}>{d}</div>
                    ))}
                  </div>

                  {/* Calendar grid */}
                  <div style={{display:"grid",gridTemplateColumns:"repeat(7,1fr)",gap:2,marginBottom:16}}>
                    {Array.from({length:startOffset}).map((_,i)=><div key={"e"+i}/>)}
                    {Array.from({length:daysInMonth},(_,i)=>i+1).map(day=>{
                      const dayEvents=eventsByDay[day]||[];
                      const hasReg=dayEvents.some(ev=>(participants[ev.id]||[]).find(p=>p.userId===me?.id));
                      return (
                        <div key={day}
                          style={{minHeight:44,borderRadius:8,padding:"4px",cursor:dayEvents.length?"pointer":"default",
                            background:isToday(day)?C.red:dayEvents.length?C.card:"transparent",
                            border:dayEvents.length?`1px solid ${hasReg?C.green+"66":C.border}`:"none",
                            position:"relative"}}
                          onClick={()=>{if(dayEvents.length===1){setViewEv(dayEvents[0]);setScreen("event");}}}>
                          <div style={{fontSize:15,fontWeight:isToday(day)?800:400,color:isToday(day)?"#fff":dayEvents.length?C.white:C.muted,textAlign:"center",lineHeight:1.8}}>{day}</div>
                          {dayEvents.map((ev,i)=>(
                            <div key={ev.id} style={{fontSize:8,fontWeight:700,color:"#fff",
                              background:hasReg?C.green:C.red,borderRadius:3,padding:"1px 3px",
                              overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",marginBottom:1}}
                              onClick={e=>{e.stopPropagation();setViewEv(ev);setScreen("event");}}>
                              {ev.name.split(" ")[0]}
                            </div>
                          ))}
                        </div>
                      );
                    })}
                  </div>

                  {/* Events this month */}
                  {eventsThisMonth.length>0&&(
                    <>
                      <div style={{fontSize:17,fontWeight:800,color:C.muted,letterSpacing:.8,marginBottom:10}}>
                        Events im {new Date(year,month).toLocaleDateString("de-DE",{month:"long"})}
                      </div>
                      {eventsThisMonth.map(ev=>{
                        const myReg=(participants[ev.id]||[]).find(p=>p.userId===me?.id);
                        return (
                          <div key={ev.id} style={{background:C.card,border:`1px solid ${myReg?C.green+"44":C.border}`,borderRadius:12,padding:"13px",marginBottom:8,cursor:"pointer",display:"flex",gap:12,alignItems:"center"}}
                            onClick={()=>{setViewEv(ev);setScreen("event");}}>
                            <div style={{width:44,height:44,borderRadius:10,background:myReg?`${C.green}22`:`${C.red}22`,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",flexShrink:0}}>
                              <div style={{fontSize:16,fontWeight:800,color:myReg?C.green:C.red,lineHeight:1}}>{new Date(ev.date).getDate()}</div>
                              <div style={{fontSize:9,color:C.muted,textTransform:"uppercase"}}>{new Date(ev.date).toLocaleDateString("de-DE",{month:"short"})}</div>
                            </div>
                            <div style={{flex:1,minWidth:0}}>
                              <div style={{fontSize:15,fontWeight:700,color:C.white,marginBottom:2}}>{ev.name}</div>
                              <div style={{fontSize:14,color:C.muted,display:"flex",gap:6,alignItems:"center",flexWrap:"wrap"}}>
                                <span>{ev.location}</span>
                                {(()=>{
                                  const raw = String(ev.entryFee||ev.price||"").trim();
                                  const free = !raw || /^(kostenlos|frei|gratis|0|0\s*€|€\s*0)$/i.test(raw);
                                  return <span style={{color:free?C.green:C.gold,fontWeight:700}}>
                                    · {free?"Kostenlos":raw}
                                  </span>;
                                })()}
                              </div>
                            </div>
                            {myReg
                              ? <span style={{background:`${C.green}22`,color:C.green,borderRadius:6,padding:"4px 8px",fontSize:14,fontWeight:800,flexShrink:0}}>✓ #{myReg.startNr}</span>
                              : <span style={{background:`${C.border}44`,color:C.muted,borderRadius:6,padding:"4px 8px",fontSize:13,flexShrink:0}}>Anmelden</span>
                            }
                          </div>
                        );
                      })}
                    </>
                  )}
                  {eventsThisMonth.length===0&&(
                    <div style={{textAlign:"center",padding:"30px 20px",color:C.muted}}>
                      <div style={{fontSize:32,marginBottom:8}}>📅</div>
                      <div style={{fontSize:15,color:C.white}}>Keine Events in diesem Monat</div>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
          );
        })()}

        {/* MESSAGES */}
        {tab==="messages"&&(
          <div style={{animation:"fadeIn .2s",overflowX:"hidden",width:"100%"}}>

            {/* ── Meine anonymen Chats (Gast + Mitglied) ── */}
            {guestThreads.length>0&&(
              <div style={{marginBottom:18}}>
                <div style={{fontSize:17,fontWeight:800,color:C.muted,letterSpacing:.2,marginBottom:12}}>🔒 MEINE CHATS</div>
                {[...guestThreads].sort((a,b)=>{
                  const at=threads[a.id]?.messages?.filter(m=>!m.isSystem)?.slice(-1)[0];
                  const bt=threads[b.id]?.messages?.filter(m=>!m.isSystem)?.slice(-1)[0];
                  return new Date(bt?.created_at||bt?.createdAt||0) - new Date(at?.created_at||at?.createdAt||0);
                }).map(gt=>{
                  const t=threads[gt.id];
                  const lastMsg=t?.messages?.filter(m=>!m.isSystem)?.slice(-1)[0];
                  return (
                    <div key={gt.id}
                      style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,padding:"13px 14px",marginBottom:8,display:"flex",gap:12,alignItems:"center",position:"relative"}}
                      onClick={async()=>{
                        if(!t && window.PCN_DB) {
                          const {data:liveThreads}=await window.PCN_DB.threads.list(me?.id||gt.id);
                          const found=(liveThreads||[]).find(x=>x.id===gt.id);
                          if(found) setThreads(prev=>({...prev,[gt.id]:found}));
                        }
                        setActiveThread(gt.id); setScreen("chat");
                      }}>
                      <div style={{width:44,height:44,borderRadius:"50%",background:"#1a1a2e",border:"2px solid #3a3a5e",display:"flex",alignItems:"center",justifyContent:"center",fontSize:20,flexShrink:0}}>🔒</div>
                      <div style={{flex:1,minWidth:0}}>
                        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:2}}>
                          <span style={{fontWeight:700,fontSize:15,color:C.white}}>{gt.vehicleName||"Anonymer Chat"}</span>
                          {(()=>{
                            const last=t?.messages?.filter(m=>!m.isSystem)?.slice(-1)[0];
                            if(!last) return null;
                            const raw=last.created_at||last.createdAt||last.ts||"";
                            const d=raw&&!raw.includes(":")===false?new Date(raw):null;
                            const today=new Date();
                            const isToday=d&&d.toDateString()===today.toDateString();
                            return <span style={{fontSize:12,color:C.muted}}>{d&&!isNaN(d)?(isToday?d.toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit"}):d.toLocaleDateString("de-DE",{day:"2-digit",month:"short"})):last.ts||""}</span>;
                          })()}
                        </div>
                        <div style={{fontSize:14,color:"#6b7fff",marginBottom:2}}>QAR: {gt.qarId}</div>
                        <div style={{fontSize:14,color:C.muted,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>
                          {lastMsg?(lastMsg.from===me?.id?"Du: ":"")+lastMsg.text:"Noch keine Nachricht"}
                        </div>
                      </div>
                      <button
                        onClick={async(e)=>{
                          e.stopPropagation();
                          if(!window.confirm(`Chat zu "${gt.vehicleName||"diesem Fahrzeug"}" wirklich löschen?\n\nAlle Nachrichten in diesem Chat werden dauerhaft entfernt.`)) return;
                          const DB=window.PCN_DB;
                          if(DB){
                            const res = await DB.threads.delete(gt.id).catch(err=>({error:err?.message||"Unbekannter Fehler"}));
                            if(res?.error){
                              console.error("[Chat löschen] fehlgeschlagen:", res.error);
                              toast_("⚠️ Löschen fehlgeschlagen — bitte erneut versuchen");
                              return;
                            }
                          }
                          setThreads(prev=>{const n={...prev}; delete n[gt.id]; return n;});
                          toast_("Chat gelöscht");
                        }}
                        style={{background:"none",border:"none",color:"#555",cursor:"pointer",fontSize:17,padding:"4px 8px",flexShrink:0}}>
                        🗑
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
            {isGuest&&guestThreads.length===0&&(
              <div style={{textAlign:"center",padding:"40px 20px",color:C.muted}}>
                <div style={{fontSize:32,marginBottom:12}}>💬</div>
                <div style={{fontSize:14,fontWeight:600,marginBottom:6}}>Noch keine Chats</div>
                <div style={{fontSize:14}}>Scanne einen QR-Code und schreibe dem Fahrzeughalter</div>
              </div>
            )}

            {/* ── Group Channel — nur für Mitglieder ── */}
            {!isGuest&&(()=>{
              // Echten Club-Kanal aus der DB nutzen, Demo als Fallback
              const liveClub = threads[CLUB_CHANNEL_ID];
              const clubThread = liveClub || (isDemo ? DEMO_GROUP : null);
              if(!clubThread) return null;
              const clubMsgs = (clubThread.messages||[]).filter(m=>!m.isSystem||m.from===ADMIN_UUID);
              const lastClub = clubMsgs.slice(-1)[0];
              const unreadClub = clubMsgs.filter(m=>m.from!==me?.id&&!m.read).length;
              const memberCount = (clubThread.participants||[]).filter(p=>p!==ADMIN_UUID).length;
              const lastSender = lastClub && lastClub.from!==ADMIN_UUID
                ? (Object.values(allUsers).find(u=>u.id===lastClub.from)?.name||"Mitglied")
                : null;
              return (
                <div style={{marginBottom:16}}>
                  <div style={{fontSize:17,fontWeight:800,color:C.muted,letterSpacing:.8,marginBottom:10}}>📡 Club-Kanal</div>
                  <div style={{background:`linear-gradient(135deg, #1a0a0a, #200808)`,border:`2px solid ${C.red}44`,borderRadius:14,padding:"14px",cursor:"pointer",display:"flex",gap:14,alignItems:"center"}}
                    onClick={()=>{ setActiveThread(liveClub?CLUB_CHANNEL_ID:"GROUP_PCN"); setScreen("chat"); }}>
                    <div style={{width:52,height:52,borderRadius:14,background:C.red,display:"flex",alignItems:"center",justifyContent:"center",fontSize:26,flexShrink:0}}>🏎️</div>
                    <div style={{flex:1,minWidth:0}}>
                      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:3}}>
                        <span style={{fontWeight:800,fontSize:16,color:C.white}}>PCN Mitglieder</span>
                        {unreadClub>0&&<span style={{background:C.red,color:"#fff",borderRadius:99,padding:"2px 8px",fontSize:13,fontWeight:800}}>{unreadClub}</span>}
                      </div>
                      <div style={{fontSize:14,color:`${C.red}99`,marginBottom:2}}>Gruppen-Kanal · {memberCount} Mitglieder</div>
                      <div style={{fontSize:15,color:C.muted,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>
                        {lastClub
                          ? `${lastSender?lastSender+": ":lastClub.from===ADMIN_UUID?"📣 Vorstand: ":""}${lastClub.text}`
                          : "Noch keine Nachrichten"}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* ── Direktnachrichten — nur für Mitglieder ── */}
            {!isGuest&&(
            <div>
            <div style={{fontSize:17,fontWeight:800,color:C.muted,letterSpacing:.8,marginBottom:10}}>💬 Direktnachrichten</div>
            <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:10,padding:"11px 13px",marginBottom:12,display:"flex",gap:8,alignItems:"center"}}>
              <span style={{fontSize:16}}>🔒</span>
              <span style={{fontSize:15,color:C.muted,lineHeight:1.5}}>Direktnachrichten sind anonym — Name und E-Mail bleiben geschützt.</span>
            </div>
            {myThreads.length===0?(
              <div style={{textAlign:"center",padding:"40px 20px",color:C.muted}}>
                <div style={{fontSize:32,marginBottom:8}}>💬</div>
                <div style={{fontSize:14,color:C.white,marginBottom:4}}>Noch keine Nachrichten</div>
                <div style={{fontSize:14}}>Scanne einen QR-Code am Fahrzeug oder tippe auf „Kontakt" in der Fahrzeugakte</div>
              </div>
            ):(() => {
              // Filter out empty duplicate threads — keep only one per vehicleId + show threads with messages first
              const seen = new Set();
              const realMsgs = (t) => t.messages.filter(m=>!m.isSystem || m.from===ADMIN_UUID);
              const filtered = myThreads
                .filter(t => {
                  if(t.id === CLUB_CHANNEL_ID) return false; // Club-Kanal wird oben angezeigt
                  const hasMsg = realMsgs(t).length > 0;
                  const key = t.vehicleId || t.id;
                  if(!hasMsg && seen.has(key)) return false;
                  seen.add(key);
                  return true;
                })
                .sort((a,b) => {
                  // Admin-Thread immer oben
                  const aAdm = isAdminThreadId(a.id), bAdm = isAdminThreadId(b.id);
                  if(aAdm !== bAdm) return aAdm ? -1 : 1;
                  const aLast = realMsgs(a).pop();
                  const bLast = realMsgs(b).pop();
                  const aTime = aLast ? new Date(aLast.created_at||aLast.createdAt||0).getTime() : 0;
                  const bTime = bLast ? new Date(bLast.created_at||bLast.createdAt||0).getTime() : 0;
                  return bTime - aTime;
                });

              return filtered.map(t=>{
              const isAdminT = isAdminThreadId(t.id);
              const other=Object.values(allUsers).find(u=>(t.participants||[]).includes(u.id)&&u.id!==me?.id)||{name:"Mitglied"};
              const last=t.messages.filter(m=>!m.isSystem||m.from===ADMIN_UUID).pop();
              const unread=t.messages.some(m=>m.from!==me?.id&&!m.read&&(!m.isSystem||m.from===ADMIN_UUID));
              const tv=vehicles[t.vehicleId];
              // Fallback: try to get vehicle name from thread title or guestThreads
              const guestT = guestThreads.find(g=>g.id===t.id);
              const vehicleName = tv ? `${tv.hersteller} ${tv.modell}` : (t.vehicleName||guestT?.vehicleName||"");
              const isAnon = t.anonymous && !isAdminT;
              // Title: Admin > vehicle name for anon threads > member name
              const title = isAdminT ? "PCN Vorstand"
                : isAnon && vehicleName ? vehicleName
                : isAnon ? "Anonyme Nachricht"
                : other.name;
              return (
                <div key={t.id} style={{background:C.card,border:`1.5px solid ${unread?C.red+"55":isAdminT?C.gold+"44":C.border}`,borderRadius:14,padding:"13px 14px",marginBottom:8,display:"flex",gap:12,alignItems:"center",position:"relative"}}>
                  <div style={{flex:1,display:"flex",gap:12,alignItems:"center",cursor:"pointer",minWidth:0}}
                    onClick={()=>{setActiveThread(t.id);setScreen("chat");}}>
                  <div style={{width:46,height:46,borderRadius:"50%",flexShrink:0,
                    background:isAdminT?`${C.gold}22`:isAnon?"#1a1a2e":`${C.red}22`,
                    border:`2px solid ${isAdminT?C.gold+"55":isAnon?"#3a3a5e":C.red+"44"}`,
                    display:"flex",alignItems:"center",justifyContent:"center",
                    fontSize:isAdminT?20:isAnon?20:17,color:isAdminT?C.gold:isAnon?"#6b7fff":C.red,fontWeight:800}}>
                    {isAdminT?"📣":isAnon?"🔒":other.name[0]?.toUpperCase()}
                  </div>
                  <div style={{flex:1,minWidth:0}}>
                    <div style={{display:"flex",justifyContent:"space-between",marginBottom:2,alignItems:"center"}}>
                      <span style={{fontWeight:unread?800:700,fontSize:15,color:isAdminT?C.gold:C.white,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",maxWidth:"65%"}}>
                        {title}
                      </span>
                      <div style={{display:"flex",gap:6,alignItems:"center",flexShrink:0}}>
                        {unread&&<div style={{width:8,height:8,borderRadius:"50%",background:C.red}}/>}
                        <span style={{fontSize:13,color:C.muted}}>{last?.ts||""}</span>
                      </div>
                    </div>
                    {isAdminT&&<div style={{fontSize:13,color:C.gold,marginBottom:2}}>Offizielle Mitteilung</div>}
                    {isAnon&&<div style={{fontSize:13,color:"#6b7fff",marginBottom:2}}>🔒 Anonym · {vehicleName||"Fahrzeuganfrage"}</div>}
                    <div style={{fontSize:15,color:unread?C.white:C.muted,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>
                      {last?(last.from===me?.id?"Du: ":"")+last.text:"Noch keine Nachricht"}
                    </div>
                  </div>
                  </div>
                  <button
                    onClick={async e=>{
                      e.stopPropagation();
                      if(!window.confirm("Chat löschen?")) return;
                      const DB=window.PCN_DB;
                      if(DB){
                        const res = await DB.threads.delete(t.id).catch(e=>({error:e.message}));
                        if(res?.error){
                          console.error("Chat-Löschung fehlgeschlagen:", res.error);
                          toast_("Löschen fehlgeschlagen: "+String(res.error).slice(0,50),"err");
                          return;
                        }
                      }
                      setThreads(prev=>{const n={...prev};delete n[t.id];return n;});
                      setDeletedThreadIds(prev=>{
                        const updated=[...new Set([...prev, t.id])];
                        store.setItem("pcn_deleted_threads",JSON.stringify(updated));
                        return updated;
                      });
                      setGuestThreads(prev=>{
                        const updated=prev.filter(x=>x.id!==t.id);
                        store.setItem("pcn_guest_threads",JSON.stringify(updated));
                        return updated;
                      });
                      toast_("Chat gelöscht");
                    }}
                    style={{background:"none",border:"none",color:"#444",cursor:"pointer",
                      fontSize:17,padding:"4px 6px",flexShrink:0}}>
                    🗑
                  </button>
                </div>
              );
            });})()}
            </div>
            )}
          </div>
        )}

        {/* REMINDERS */}
        {tab==="reminders"&&!isGuest&&(
          <div style={{animation:"fadeIn .2s"}}>
            <div style={{marginBottom:16}}>
              <div style={{fontSize:18,fontWeight:800,color:C.white,letterSpacing:.2,paddingBottom:8,borderBottom:`1px solid ${C.gold}66`,marginBottom:8,lineHeight:1.3}}>Erinnerungen</div>
              <div style={{display:"flex",justifyContent:"flex-end"}}>
                <button className="btn sm ghost" onClick={()=>setShowAddRem(true)}>+ Neu</button>
              </div>
            </div>
            {myReminders.length===0
              ?<div style={{textAlign:"center",padding:"40px 20px",color:C.muted}}>
                  <div style={{fontSize:40,marginBottom:10}}>🎉</div>
                  <div style={{fontSize:16,color:C.white,marginBottom:4}}>Alles erledigt!</div>
                  <div style={{fontSize:15,color:C.muted}}>Keine offenen Erinnerungen</div>
                </div>
              :myReminders.map(r=>{
                const days=daysUntil(r.date); const rv=vehicles[r.vehicleId];
                const urgent = days <= 3;
                const overdue = days < 0;
                return (
                  <div key={r.id} style={{background:C.card,border:`1.5px solid ${overdue?C.red+"66":urgent?C.amber+"55":C.border}`,borderRadius:12,padding:"14px",marginBottom:10}}>
                    <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:10}}>
                      <div style={{flex:1,minWidth:0}}>
                        <div style={{fontWeight:700,fontSize:16,color:overdue?C.red:urgent?C.amber:C.white,marginBottom:4}}>{r.title}</div>
                        {/* Link zur Fahrzeugakte */}
                        {rv&&(
                          <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:6,flexWrap:"wrap"}}>
                            <div style={{display:"flex",alignItems:"center",gap:6,cursor:"pointer"}}
                              onClick={()=>{setViewV(rv);setScreen("vehicle");}}>
                              <span style={{fontSize:15,color:C.muted}}>{rv.hersteller} {rv.modell}</span>
                              <span style={{fontSize:13,color:C.red,fontWeight:700}}>→ Zur Akte</span>
                            </div>
                            {r.date&&(
                              <div style={{display:"flex",gap:5,flexWrap:"wrap"}}>
                                <button
                                  onClick={()=>generateICS({
                                    title: r.title+(rv?` — ${rv.hersteller} ${rv.modell}`:""),
                                    date: r.date,
                                    description: rv?`Fahrzeug: ${rv.hersteller} ${rv.modell} (${rv.kennzeichen||""})\nQAR.Gallery: https://qar.gallery/pcn/`:"",
                                    alarmMinutes: 1440,
                                  })}
                                  style={{background:"rgba(255,255,255,.1)",border:"1px solid rgba(255,255,255,.15)",borderRadius:7,padding:"4px 9px",color:"#fff",fontSize:12,fontWeight:700,cursor:"pointer",fontFamily:"'Inter',sans-serif",display:"flex",alignItems:"center",gap:4}}>
                                  📅 .ics
                                </button>
                                <button
                                  onClick={()=>{
                                    const dateStr = r.date ? r.date.replace(/-/g,"") : "";
                                    const title = encodeURIComponent(r.title+(rv?` — ${rv.hersteller} ${rv.modell}`:""));
                                    window.open(`https://calendar.google.com/calendar/render?action=TEMPLATE&text=${title}&dates=${dateStr}/${dateStr}`,"_blank");
                                  }}
                                  style={{background:"#4285F422",border:"1px solid #4285F444",borderRadius:7,padding:"4px 9px",color:"#4285F4",fontSize:12,fontWeight:700,cursor:"pointer",fontFamily:"'Inter',sans-serif",display:"flex",alignItems:"center",gap:4}}>
                                  🗓 Google
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                        <div style={{fontSize:15,fontWeight:600,color:overdue?C.red:urgent?C.amber:C.muted}}>
                          {overdue?"⚠️ Überfällig":days===0?"📅 Heute fällig":days===1?"📅 Morgen fällig":`📅 In ${days} Tagen`}
                          <span style={{fontWeight:400,color:C.muted}}> · {fmtDate(r.date)}</span>
                        </div>
                      </div>
                      <button onClick={async()=>{const DB=window.PCN_DB;if(DB)await DB.reminders.done(me.id,r.id);setReminders(p=>p.map(x=>x.id===r.id?{...x,done:true}:x));toast_("Erledigt ✓");}}
                        style={{background:C.red,border:"none",borderRadius:10,padding:"10px 16px",color:"#fff",cursor:"pointer",fontSize:14,fontWeight:700,flexShrink:0,fontFamily:"'Inter',sans-serif"}}>
                        ✓
                      </button>
                    </div>
                  </div>
                );
              })
            }
          </div>
        )}


        {/* COMMUNITY */}
        {tab==="community"&&!isGuest&&(
          <div style={{animation:"fadeIn .2s"}}>
            {/* Header */}
            <div style={{fontFamily:"'Inter',sans-serif",fontSize:24,fontWeight:900,color:C.white,marginBottom:4}}>
              Community
            </div>
            <div style={{fontSize:14,color:C.muted,marginBottom:12}}>Fahrzeuge die dich begeistern</div>

            {/* ── Gesuche "Ich suche" ── */}
            {me&&me.role!=="guest"&&(()=>{
              const ads = visibleWantedAds();
              return (
                <div style={{marginBottom:28}}>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:10}}>
                    <div style={{fontSize:12,color:C.muted,fontWeight:700,letterSpacing:.2,textTransform:"uppercase"}}>
                      🔎 Gesuche{ads.length?` · ${ads.length}`:""}
                    </div>
                    <button onClick={()=>openWantedForm()}
                      style={{background:"none",border:"none",color:C.gold,fontSize:14,fontWeight:700,cursor:"pointer"}}>+ Ich suche</button>
                  </div>
                  {ads.length===0
                    ? <div style={{background:C.card,border:`1.5px dashed ${C.border}`,borderRadius:12,padding:"16px",textAlign:"center",color:C.muted,fontSize:14}}>
                        Noch keine Gesuche — suchst du ein Fahrzeug, Felgen oder Teile? Die Community hilft.
                      </div>
                    : ads.map(a=>renderWantedCard(a))}
                </div>
              );
            })()}

            {/* ── Suchmatrix / Alle Fahrzeuge ── */}
            <div style={{marginBottom:32}}>
              <div style={{display:"flex",gap:8,marginBottom:12}}>
                <input
                  className="inp" placeholder="🔍  Hersteller, Modell, Kennzeichen…"
                  value={communitySearch||""} onChange={e=>setCommunitySearch(e.target.value)}
                  style={{flex:1,fontSize:14,padding:"10px 12px"}}/>
                <select className="inp" value={communityFilter||"all"} onChange={e=>setCommunityFilter(e.target.value)}
                  style={{width:"auto",minWidth:100,fontSize:15,padding:"10px 8px"}}>
                  <option value="all">Alle</option>
                  <option value="porsche">Porsche</option>
                  <option value="favoriten">❤️ Favoriten</option>
                  <option value="zumverkauf">💰 Zum Verkauf</option>
                </select>
              </div>
              {(()=>{
                const allVehicles = Object.values(vehicles).filter(v=>v.userId!==me?.id&&v.owner!==me?.email);
                const q = (communitySearch||"").toLowerCase();
                const f = communityFilter||"all";
                const filtered = allVehicles.filter(v=>{
                  if(f==="favoriten" && !isFavorite(v.id)) return false;
                  if(f==="porsche" && !(v.hersteller||"").toLowerCase().includes("porsche")) return false;
                  if(f==="zumverkauf" && !(listings[v.id]||[]).length) return false;
                  if(q) return `${v.hersteller||""} ${v.modell||""} ${v.kennzeichen||""} ${v.baujahr||""}`.toLowerCase().includes(q);
                  return true;
                });
                if(!filtered.length&&!allVehicles.length) return (
                  <div style={{background:C.card,border:`1.5px dashed ${C.border}`,borderRadius:12,padding:"28px",textAlign:"center"}}>
                    <div style={{fontSize:32,marginBottom:8}}>🏎️</div>
                    <div style={{fontSize:15,color:C.muted}}>Noch keine anderen Fahrzeuge im Club erfasst</div>
                  </div>
                );
                if(!filtered.length) return (
                  <div style={{textAlign:"center",padding:"24px 0",color:C.muted,fontSize:15}}>Keine Fahrzeuge für diese Suche gefunden</div>
                );
                return (
                  <div>
                    <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:10}}>
                      <div style={{fontSize:12,color:C.muted,fontWeight:700,letterSpacing:.2,textTransform:"uppercase"}}>
                        {filtered.length} von {allVehicles.length} Fahrzeug{allVehicles.length!==1?"en":""} {q||f!=="all"?"· gefiltert":"im Club"}
                      </div>
                      {(q||f!=="all")&&(
                        <button onClick={()=>{setCommunitySearch("");setCommunityFilter("all");}}
                          style={{background:"none",border:"none",color:C.red,fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:"'Inter',sans-serif"}}>
                          Zurücksetzen
                        </button>
                      )}
                    </div>
                    <div style={{maxHeight:420,overflowY:"auto",scrollbarWidth:"thin",marginRight:-4,paddingRight:4}}>
                    {filtered.map(v=>{
                      const priv=typeof v.privacy==="string"?JSON.parse(v.privacy||"{}"):(v.privacy||{});
                      const owner = Object.values(allUsers).find(u=>u.id===v.userId);
                      return (
                        <div key={v.id} style={{background:C.card,border:`1px solid ${isFavorite(v.id)?C.red+"44":C.border}`,borderRadius:12,marginBottom:10,overflow:"hidden",cursor:"pointer",display:"flex"}}
                          onClick={()=>{setPublicV({...v,privacy:{...DEF_PRIVACY,...priv}});setScreen("public");}}>
                          <div style={{width:88,height:88,overflow:"hidden",background:"#111",flexShrink:0,display:"flex",alignItems:"center",justifyContent:"center",position:"relative"}}>
                            {getCoverImage(v)?<img src={getCoverImage(v)} alt="" style={{width:"100%",height:"100%",objectFit:"cover"}} onError={e=>e.target.style.display="none"}/>:<span style={{fontSize:28}}>🏎️</span>}
                            <button onClick={e=>{e.stopPropagation();toggleFavorite(v.id);}}
                              style={{position:"absolute",top:4,right:4,background:"rgba(0,0,0,.6)",border:"none",borderRadius:"50%",
                                width:24,height:24,cursor:"pointer",fontSize:15,display:"flex",alignItems:"center",justifyContent:"center"}}>
                              {isFavorite(v.id)?"❤️":"🤍"}
                            </button>
                          </div>
                          <div style={{padding:"11px 12px",flex:1,minWidth:0}}>
                            <div style={{fontWeight:700,fontSize:14,color:C.white,marginBottom:3}}>{v.hersteller} {v.modell}</div>
                            <div style={{display:"flex",gap:6,flexWrap:"wrap",alignItems:"center"}}>
                              <span style={{background:"#fff",border:"1.5px solid #222",borderRadius:3,padding:"1px 6px",fontSize:12,fontWeight:800,color:"#111",letterSpacing:.4,fontFamily:"Arial,sans-serif"}}>
                                {fmtKz(v.kennzeichen,v.baujahr)}
                              </span>
                              <span style={{fontSize:12,color:C.muted}}>{v.baujahr}</span>
                              {(owner?.name||v.ownerName)&&<span style={{fontSize:12,color:C.gold,fontWeight:700}}>{owner?.name||v.ownerName}</span>}
                              {owner?.isAdmin&&<span style={{fontSize:12,color:C.gold,fontWeight:700}}>🏆</span>}
                              {(listings[v.id]||[]).length>0&&
                                <span style={{background:`${C.gold}22`,color:C.gold,borderRadius:4,padding:"1px 6px",fontSize:12,fontWeight:800}}>💰 Zum Verkauf</span>}
                            </div>
                          </div>
                          <div style={{display:"flex",alignItems:"center",paddingRight:14}}>
                            <span style={{fontSize:18,color:C.muted}}>›</span>
                          </div>
                        </div>
                      );
                    })}
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Favorites section */}
            <div style={{marginBottom:24}}>
              <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:12}}>
                <span style={{fontSize:18}}>❤️</span>
                <div style={{fontSize:18,fontWeight:800,color:C.white,letterSpacing:.2,paddingBottom:8,borderBottom:`1px solid ${C.gold}66`,marginBottom:16,lineHeight:1.3,display:"block"}}>
                  Meine Favoriten ({favorites.length})
                </div>
              </div>
              {favorites.length===0?(
                <div style={{background:C.card,border:`1.5px dashed ${C.border}`,borderRadius:14,padding:"32px 20px",textAlign:"center"}}>
                  <div style={{fontSize:40,marginBottom:10}}>🤍</div>
                  <div style={{fontSize:14,color:C.white,fontWeight:600,marginBottom:6}}>Noch keine Favoriten</div>
                  <div style={{fontSize:14,color:C.muted,lineHeight:1.6}}>
                    Tippe auf das ❤️ bei einer Fahrzeugakte um sie hier zu speichern
                  </div>
                </div>
              ):(
                <Carousel
                  items={favorites.map(fid=>Object.values(vehicles).find(v=>v.id===fid)).filter(Boolean)}
                  cardWidth={158}
                  renderItem={(fv)=>{
                    const isOwn = fv.userId===me?.id||fv.owner===me?.email;
                    const priv = typeof fv.privacy==="string"?JSON.parse(fv.privacy||"{}"):(fv.privacy||{});
                    return (
                      <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,
                        overflow:"hidden",cursor:"pointer"}}
                        onClick={()=>{
                          if(isOwn){setViewV(fv);setScreen("vehicle");}
                          else{setPublicV({...fv,privacy:{...DEF_PRIVACY,...priv}});setScreen("public");}
                        }}>
                        <div style={{height:104,overflow:"hidden",background:"#111",position:"relative",
                          display:"flex",alignItems:"center",justifyContent:"center"}}>
                          {getCoverImage(fv)
                            ?<img src={getCoverImage(fv)} alt="" style={{width:"100%",height:"100%",objectFit:"cover"}} onError={e=>e.target.style.display="none"}/>
                            :<span style={{fontSize:32}}>🏎️</span>}
                          {(listings[fv.id]||[]).length>0&&
                            <div style={{position:"absolute",bottom:5,left:5,background:C.gold,color:"#0a0a0a",
                              borderRadius:4,padding:"1px 6px",fontSize:9,fontWeight:800}}>💰 Zum Verkauf</div>}
                          <button onClick={e=>{e.stopPropagation();toggleFavorite(fv.id);}}
                            style={{position:"absolute",top:6,right:6,background:"rgba(0,0,0,.65)",
                              border:"none",borderRadius:"50%",width:28,height:28,cursor:"pointer",
                              fontSize:14,display:"flex",alignItems:"center",justifyContent:"center",
                              backdropFilter:"blur(4px)"}}>❤️</button>
                          {isOwn&&(
                            <span style={{position:"absolute",bottom:6,left:6,background:`${C.green}dd`,
                              color:"#fff",borderRadius:4,padding:"1px 6px",fontSize:9,fontWeight:800}}>
                              Meins
                            </span>
                          )}
                        </div>
                        <div style={{padding:"9px 10px"}}>
                          <div style={{fontWeight:700,fontSize:15,color:C.white,
                            overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>
                            {fv.hersteller} {fv.modell}
                          </div>
                          <div style={{fontSize:12,color:C.muted,marginTop:2}}>{fv.baujahr} · {fv.farbe}</div>
                        </div>
                      </div>
                    );
                  }}/>
              )}
            </div>

            {/* Recently viewed */}
            {(()=>{
              const recent = JSON.parse(store.getItem("pcn_recent_vehicles")||"[]")
                .filter(id=>!favorites.includes(id));
              if(!recent.length) return null;
              return (
                <div style={{marginBottom:32}}>
                  <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:12}}>
                    <span style={{fontSize:16}}>👁</span>
                    <div style={{fontSize:18,fontWeight:800,color:C.white,letterSpacing:.2,paddingBottom:8,borderBottom:`1px solid ${C.gold}66`,marginBottom:16,lineHeight:1.3,display:"block"}}>
                      Zuletzt angesehen
                    </div>
                  </div>
                  <div style={{display:"flex",gap:10,overflowX:"auto",paddingBottom:8,WebkitOverflowScrolling:"touch",
                    maskImage:recent.length>2?"linear-gradient(90deg,#000 88%,transparent)":"none",
                    WebkitMaskImage:recent.length>2?"linear-gradient(90deg,#000 88%,transparent)":"none"}}>
                    {recent.slice(0,8).map(id=>{
                      const rv=Object.values(vehicles).find(v=>v.id===id);
                      if(!rv) return null;
                      const DEFp2=typeof rv.privacy==="string"?JSON.parse(rv.privacy||"{}"):(rv.privacy||{});
                      return (
                        <div key={id} onClick={()=>{setPublicV({...rv,privacy:{...DEF_PRIVACY,...DEFp2}});setScreen("public");}}
                          style={{flexShrink:0,width:120,cursor:"pointer"}}>
                          <div style={{width:120,height:80,borderRadius:10,overflow:"hidden",background:"#111",
                            display:"flex",alignItems:"center",justifyContent:"center",marginBottom:6,position:"relative"}}>
                            {getCoverImage(rv)
                              ?<img src={getCoverImage(rv)} alt="" style={{width:"100%",height:"100%",objectFit:"cover"}}/>
                              :<span style={{fontSize:28}}>🏎️</span>}
                            {(listings[rv.id]||[]).length>0&&
                              <div style={{position:"absolute",bottom:4,left:4,background:C.gold,color:"#0a0a0a",
                                borderRadius:4,padding:"1px 5px",fontSize:9,fontWeight:800}}>💰 Zum Verkauf</div>}
                            <button onClick={e=>{e.stopPropagation();toggleFavorite(id);}}
                              style={{position:"absolute",top:4,right:4,background:"rgba(0,0,0,.6)",border:"none",
                                borderRadius:"50%",width:24,height:24,cursor:"pointer",fontSize:15,display:"flex",
                                alignItems:"center",justifyContent:"center",color:isFavorite(id)?C.red:"#fff"}}>
                              {isFavorite(id)?"❤":"🤍"}
                            </button>
                          </div>
                          <div style={{fontSize:13,fontWeight:700,color:C.white,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{rv.hersteller} {rv.modell}</div>
                          <div style={{fontSize:9,color:C.muted}}>{rv.baujahr}</div>
                        </div>
                      );
                    }).filter(Boolean)}
                  </div>
                </div>
              );
            })()}

            {/* Pending scan confirmations */}
            {(()=>{
              const pending = JSON.parse(store.getItem("pcn_scan_requests")||"[]")
                .filter(key=>!getScanConfirmed().includes(key));
              if(!pending.length) return null;
              return (
                <div style={{background:`${C.gold}11`,border:`1px solid ${C.gold}33`,borderRadius:12,padding:"13px 16px",marginBottom:12}}>
                  <div style={{fontSize:17,fontWeight:800,color:C.gold,letterSpacing:.2,marginBottom:8}}>
                    📱 QR-Scans — Bestätigung ausstehend ({pending.length})
                  </div>
                  <div style={{fontSize:14,color:C.muted,lineHeight:1.6}}>
                    Du hast {pending.length} Fahrzeug{pending.length>1?"e":""} gescannt. Sobald der Besitzer bestätigt, erhältst du +{POINTS.qr_scan.toLocaleString("de-DE")} Punkte je Scan.
                    Die Bestätigung erfolgt automatisch über den Admin-Chat des Besitzers.
                  </div>
                </div>
              );
            })()}

            {/* Scan stats */}
            <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,padding:"14px 16px"}}>
              <div style={{fontSize:18,fontWeight:800,color:C.white,letterSpacing:.2,paddingBottom:8,borderBottom:`1px solid ${C.gold}66`,marginBottom:16,lineHeight:1.3,display:"block"}}>📊 Meine Aktivität</div>
              {[
                ["❤️","Favoriten",favorites.length+" Fahrzeuge"],
                ["👁","Angesehen",getViewedVehicles().length+" Akten · +"+(getViewedVehicles().length*POINTS.view_akte).toLocaleString("de-DE")+" Pkt"],
                ["📱","QR-Scans bestätigt",getScanConfirmed().length+" · +"+(getScanConfirmed().length*POINTS.qr_scan).toLocaleString("de-DE")+" Pkt"],
              ].map(([icon,label,val])=>(
                <div key={label} style={{display:"flex",gap:10,alignItems:"center",padding:"8px 0",borderBottom:`1px solid ${C.border}`}}>
                  <span style={{fontSize:18,width:24,textAlign:"center"}}>{icon}</span>
                  <div style={{flex:1,fontSize:15,color:C.white}}>{label}</div>
                  <div style={{fontSize:14,color:C.muted}}>{val}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* PROFILE */}
        {tab==="profile"&&!isGuest&&(
          <div style={{animation:"fadeIn .2s"}}>

            {/* ── Punkte-Score — prominent ganz oben ── */}
            <div style={{background:`linear-gradient(135deg, #1a0a0a 0%, #2a0808 100%)`,border:`1px solid ${C.red}44`,borderRadius:16,padding:"20px",marginBottom:14}}>
              <div style={{display:"flex",gap:16,alignItems:"center"}}>
                <div style={{width:68,height:68,borderRadius:"50%",overflow:"hidden",flexShrink:0,background:C.red,display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer",position:"relative"}}
                  onClick={openEditProfile}>
                  {me?.avatar
                    ?<img src={me.avatar} alt="" style={{width:"100%",height:"100%",objectFit:"cover"}}/>
                    :<span style={{fontSize:26,fontWeight:900,color:"#fff",fontFamily:"'Inter',sans-serif"}}>{(me?.name||"?")[0].toUpperCase()}</span>
                  }
                  <div style={{position:"absolute",bottom:0,right:0,width:22,height:22,background:C.red,borderRadius:"50%",border:"2px solid #1a0808",display:"flex",alignItems:"center",justifyContent:"center",fontSize:12}}>📷</div>
                </div>
                <div style={{flex:1,minWidth:0}}>
                  <div style={{fontFamily:"'Inter',sans-serif",fontSize:24,fontWeight:900,color:C.white,lineHeight:1.15,overflowWrap:"anywhere"}}>{me?.name}</div>
                  <div style={{fontSize:15,color:C.muted,marginTop:3}}>{me?.role==="guest"?"Gast-Account":"PCN-Mitglied"}{me?.memberNr?" · "+me.memberNr:""}</div>
                  {me?.city&&<div style={{fontSize:15,color:C.muted,marginTop:2}}>📍 {me.city}</div>}
                </div>
                <button className="btn sm ghost" style={{flexShrink:0,borderColor:"rgba(255,255,255,.2)",color:"#fff"}} onClick={openEditProfile}>✏️</button>
              </div>

              {/* Naechste Stufe & Fortschritt */}
              <div style={{marginTop:16}}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-end",gap:12,marginBottom:8}}>
                  <button onClick={()=>setShowInfoModal("points")} style={{background:"none",border:"none",cursor:"pointer",padding:0,textAlign:"left",flexShrink:0}}>
                    <div style={{fontFamily:"'Inter',sans-serif",fontSize:28,fontWeight:900,color:C.gold,lineHeight:1}}>{myPoints.toLocaleString("de-DE")}</div>
                    <div style={{fontSize:13,color:C.muted,marginTop:2}}>Punkte</div>
                  </button>
                  <div style={{textAlign:"right"}}>
                    <div style={{fontSize:14,color:C.muted}}>Nächste Stufe</div>
                    <div style={{fontSize:15,fontWeight:700,color:C.gold}}>
                      {nextTier.icon||""} {nextTier.name} · {(nextTier.pts-myPoints).toLocaleString("de-DE")} Pkt
                    </div>
                  </div>
                </div>
                {/* Progress bar */}
                <div style={{height:8,background:"rgba(255,255,255,.1)",borderRadius:99,overflow:"hidden"}}>
                  <div style={{height:"100%",width:`${pointsProgress}%`,background:`linear-gradient(90deg, ${C.red}, ${C.gold})`,borderRadius:99,transition:"width .6s ease"}}/>
                </div>
                {/* Gegenwert + aktuelle Stufe */}
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",flexWrap:"wrap",columnGap:12,rowGap:4,marginTop:8}}>
                  <div style={{fontSize:13,color:C.muted,whiteSpace:"nowrap"}}>
                    {currentTier
                      ? <span style={{color:currentTier.color,fontWeight:700}}>{currentTier.icon} {currentTier.name}</span>
                      : <span>Noch keine Stufe</span>}
                    {" · "}🏁 {myParticipations.length} Events · 🚗 {myVehicles.length} Fzg
                  </div>
                  <div style={{fontSize:13,color:C.gold,fontWeight:700,whiteSpace:"nowrap"}}>
                    ≈ {ptsToEur(myPoints).toFixed(2).replace(".",",")} € Gegenwert
                  </div>
                </div>
              </div>

              {me?.role==="guest"&&(
                <div style={{marginTop:14,paddingTop:12,borderTop:`1px solid rgba(255,255,255,.1)`,display:"flex",gap:10,alignItems:"center"}}>
                  <div style={{flex:1,fontSize:15,color:C.muted}}>Vollmitglied werden — Fahrzeugakte, QR-Code & Events</div>
                  <button className="btn sm" onClick={()=>{ setLoginForm({mode:"register",code:"",name:me?.name||"",email:me?.email||""}); setScreen("splash"); }}>Upgrade →</button>
                </div>
              )}
            </div>

            {/* ── Persönlicher Hintergrund ── */}
            <button onClick={()=>setShowBgPicker(true)}
              style={{width:"100%",background:C.card,border:`1px solid ${C.border}`,borderRadius:14,
                padding:"14px 16px",marginBottom:12,cursor:"pointer",display:"flex",alignItems:"center",
                gap:12,fontFamily:"'Inter',sans-serif",textAlign:"left"}}>
              <div style={{width:40,height:40,borderRadius:10,flexShrink:0,
                background:bgTheme!=="none"&&BACKGROUND_THEMES[bgTheme]?BACKGROUND_THEMES[bgTheme].preview:C.black,
                backgroundSize:"cover",backgroundPosition:"center",
                border:`1px solid ${C.border}`}}/>
              <div style={{flex:1}}>
                <div style={{fontWeight:700,fontSize:14,color:C.white}}>🎨 Persönlicher Hintergrund</div>
                <div style={{fontSize:13,color:C.muted,marginTop:1}}>{BACKGROUND_THEMES[bgTheme]?.label||"Kein Hintergrund"}</div>
              </div>
              <span style={{fontSize:18,color:C.muted}}>›</span>
            </button>

            {/* ── Statistiken ── */}
            <div className="card" style={{padding:16,marginBottom:12}}>
              <div style={{fontSize:17,fontWeight:800,color:C.muted,letterSpacing:.8,marginBottom:12}}>Statistiken · zum Öffnen tippen</div>
              <div className="stats-grid" style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
                {[
                  ["🚗","Fahrzeuge",myVehicles.length,"im System",()=>setTab("dashboard")],
                  ["📋","Logbuch",Object.values(logbook).flat().length,"Einträge",()=>{ if(myVehicles[0]){setViewV(myVehicles[0]);setScreen("vehicle");} else setTab("dashboard"); }],
                  ["🏁","Events",myParticipations.filter(p=>p.status==="confirmed").length,"bestätigt",()=>setTab("events")],
                  ["💬","Chats",myThreads.length,"aktive Chats",()=>setTab("messages")],
                  ["❤️","Favoriten",favorites.length,"gespeichert",()=>setTab("community")],
                  ["👁","Angesehen",getViewedVehicles().length,"Akten · +"+(getViewedVehicles().length*POINTS.view_akte).toLocaleString("de-DE")+" Pkt",()=>setTab("community")],
                  ["📱","QR-Scans",getScanConfirmed().length,"bestätigt · +"+(getScanConfirmed().length*POINTS.qr_scan).toLocaleString("de-DE")+" Pkt",()=>setTab("community")],
                  ["📰","News",dbPointEvents.filter(e=>e.eventType==="news_read").length,"gelesen · +"+(dbPointEvents.filter(e=>e.eventType==="news_read").length*POINTS.news_read).toLocaleString("de-DE")+" Pkt",()=>setTab("dashboard")],
                ].map(([icon,label,val,sub,onTap])=>(
                  <button key={label} onClick={onTap}
                    style={{background:C.black,borderRadius:10,padding:"12px",textAlign:"center",
                      border:`1px solid ${C.border}`,cursor:"pointer",fontFamily:"'Inter',sans-serif",
                      WebkitTapHighlightColor:"transparent",position:"relative",transition:"border-color .15s"}}
                    onMouseEnter={e=>e.currentTarget.style.borderColor=C.red}
                    onMouseLeave={e=>e.currentTarget.style.borderColor=C.border}>
                    <div style={{fontSize:20,marginBottom:3}}>{icon}</div>
                    <div style={{fontSize:26,fontWeight:800,color:C.white,fontFamily:"'Inter',sans-serif",lineHeight:1}}>{val}</div>
                    <div style={{fontSize:13,color:C.muted,marginTop:2,fontWeight:600}}>{label}</div>
                    {sub&&<div style={{fontSize:9,color:"#555",marginTop:1}}>{sub}</div>}
                    <span style={{position:"absolute",top:8,right:9,fontSize:13,color:"#444"}}>›</span>
                  </button>
                ))}
              </div>
            </div>

            {/* ── Milestones ── */}
            <div className="card" style={{padding:16,marginBottom:14}}>
              <div style={{fontSize:17,fontWeight:800,color:C.muted,letterSpacing:.8,marginBottom:12}}>Milestones</div>
              {MILESTONES.map(m=>{const done=m.check(appState);return(
                <div key={m.id} style={{display:"flex",gap:12,alignItems:"center",padding:"10px 0",borderBottom:`1px solid ${C.border}`}}>
                  <div style={{width:28,height:28,borderRadius:"50%",background:done?C.green:C.border,display:"flex",alignItems:"center",justifyContent:"center",fontSize:15,color:done?"#fff":C.muted,flexShrink:0,fontWeight:700}}>{done?"✓":"○"}</div>
                  <span style={{fontSize:14,color:done?C.white:C.muted,flex:1}}>{m.label}</span>
                  {done&&<span style={{fontSize:13,color:C.green,fontWeight:700}}>AKTIV</span>}
                </div>
              );})}
            </div>

            {/* ── Wallet / Bezahldaten ── */}
            <div className="card" style={{padding:16,marginBottom:14}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:12}}>
                <div style={{fontSize:17,fontWeight:800,color:C.muted,letterSpacing:.8}}>💳 Wallet & Mitgliedschaft</div>
              </div>
              {(()=>{
                const isPaid = !!(me?.beitrag_bezahlt ?? me?.beitragBezahlt);
                const paidDate = me?.beitrag_datum ? new Date(me.beitrag_datum) : null;
                const year = new Date().getFullYear();
                return (
                  <>
                    <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:12}}>
                      <div style={{background:C.black,borderRadius:10,padding:"12px"}}>
                        <div style={{fontSize:13,color:C.muted,marginBottom:4}}>Mitglied seit</div>
                        <div style={{fontSize:15,fontWeight:700,color:C.white}}>{me?.createdAt?new Date(me.createdAt).toLocaleDateString("de-DE",{month:"short",year:"numeric"}):"2026"}</div>
                      </div>
                      <div style={{background:C.black,borderRadius:10,padding:"12px"}}>
                        <div style={{fontSize:13,color:C.muted,marginBottom:4}}>Beitrag {year}</div>
                        <div style={{fontSize:15,fontWeight:700,color:isPaid?C.green:"#ef4444"}}>
                          {isPaid?"✓ Bezahlt":"⚠ Offen"}
                        </div>
                        {isPaid&&paidDate&&(
                          <div style={{fontSize:9,color:"#555",marginTop:2}}>am {paidDate.toLocaleDateString("de-DE")}</div>
                        )}
                      </div>
                    </div>
                    <div style={{background:isPaid?`${C.border}44`:"#ef444415",border:isPaid?"none":"1px solid #ef444433",borderRadius:12,padding:"14px",marginBottom:10}}>
                      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                        <div>
                          <div style={{fontSize:14,fontWeight:700,color:C.white}}>PCN Mitgliedschaft</div>
                          <div style={{fontSize:14,color:C.muted,marginTop:2}}>
                            {isPaid?`Gültig bis: 31.12.${year}`:`Beitrag ${year} noch offen`}
                          </div>
                        </div>
                        <div style={{background:isPaid?C.green:"#ef4444",borderRadius:6,padding:"4px 10px",fontSize:14,fontWeight:800,color:"#fff"}}>
                          {isPaid?"AKTIV":"OFFEN"}
                        </div>
                      </div>
                    </div>
                    {!isPaid&&(
                      <>
                        <button className="btn ghost" style={{width:"100%",fontSize:14,padding:"12px",borderColor:C.gold,color:C.gold}}
                          onClick={async()=>{
                            const STRIPE_LINK = (window.PCN_CONFIG&&window.PCN_CONFIG.STRIPE_LINK)||"";
                            if(!STRIPE_LINK){
                              toast_("Stripe-Zahlung noch nicht aktiviert — bitte per Überweisung zahlen.");
                              return;
                            }
                            const params = new URLSearchParams({
                              prefilled_email: me?.email||"",
                              client_reference_id: me?.id||"",
                            });
                            window.open(STRIPE_LINK+"?"+params.toString(), "_blank");
                          }}>
                          💳 Mitgliedsbeitrag bezahlen
                        </button>
                        <div style={{fontSize:12,color:"#444",textAlign:"center",marginTop:6}}>
                          Sichere Zahlung via Stripe · SEPA · Kreditkarte
                        </div>
                      </>
                    )}
                    {isPaid&&(
                      <div style={{fontSize:13,color:C.green,textAlign:"center",padding:"8px 0"}}>
                        ✓ Vielen Dank — dein Beitrag {year} ist verbucht.
                      </div>
                    )}
                  </>
                );
              })()}
            </div>

            {/* ── Pannenhilfe-Mitgliedschaften ── */}
            <div className="card" style={{padding:16,marginBottom:14}}>
              <div style={{fontSize:17,fontWeight:800,color:C.muted,letterSpacing:.8,marginBottom:12}}>🚨 Pannenhilfe</div>
              <div style={{fontSize:13,color:C.muted,marginBottom:12,lineHeight:1.6}}>
                Mitgliedsnummer hinterlegen — bei einer Panne dann direkt in der Fahrzeugakte griffbereit, mit Anruf-Button.
              </div>
              <div style={{fontSize:13,fontWeight:700,color:C.muted,marginBottom:4}}>ADAC-Mitgliedsnummer</div>
              <input className="inp" placeholder="z.B. 123456789" style={{marginBottom:10}}
                value={adacNrInput} onChange={e=>setAdacNrInput(e.target.value)}/>
              <div style={{fontSize:13,fontWeight:700,color:C.muted,marginBottom:4}}>AvD-Mitgliedsnummer</div>
              <input className="inp" placeholder="z.B. 987654321" style={{marginBottom:12}}
                value={avdNrInput} onChange={e=>setAvdNrInput(e.target.value)}/>
              <button className="btn ghost" style={{width:"100%"}} disabled={breakdownBusy} onClick={saveBreakdownMembership}>
                {breakdownBusy?"…":"Speichern"}
              </button>
            </div>

            <button className="btn ghost" style={{width:"100%",fontSize:15,padding:"14px"}} onClick={async()=>{
              const DB=window.PCN_DB; if(DB) await DB.auth.logout();
              setMe(null);setVehicles({});setLogbook({});setReminders([]);setParticipants({});setThreads({});
              setScreen("splash"); setTab("dashboard");
            }}>Abmelden</button>
          </div>
        )}
      </div>

      {/* overlays moved to each screen */}

      {/* ── Fahrzeugschein-Scanner ── */}
      {scheinOpen&&(
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.92)",zIndex:950,
          display:"flex",alignItems:"center",justifyContent:"center",padding:"18px"}}
          onClick={e=>{if(e.target===e.currentTarget&&!scheinBusy){setScheinOpen(false);setScheinResult(null);}}}>
          <div onClick={e=>e.stopPropagation()}
            style={{background:C.dark,border:`1px solid ${C.border}`,borderRadius:16,
              padding:"22px 18px",maxWidth:440,width:"100%",maxHeight:"88vh",overflowY:"auto"}}>

            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:6}}>
              <div>
                <div style={{fontFamily:"'Inter',sans-serif",fontSize:22,fontWeight:900,color:C.white}}>
                  📄 Fahrzeugschein scannen
                </div>
                <div style={{fontSize:13,color:C.muted,marginTop:1}}>Zulassungsbescheinigung Teil I</div>
              </div>
              {!scheinBusy&&(
                <button onClick={()=>{setScheinOpen(false);setScheinResult(null);}}
                  style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1}}>✕</button>
              )}
            </div>

            {/* Datenschutz-Hinweis — steht bewusst ganz oben */}
            <div style={{background:"#22c55e0d",border:"1px solid #22c55e33",borderRadius:9,
              padding:"10px 12px",margin:"14px 0",display:"flex",gap:9,alignItems:"flex-start"}}>
              <span style={{fontSize:15,flexShrink:0}}>🔒</span>
              <div style={{fontSize:13,color:"#8c8",lineHeight:1.6}}>
                Es werden <strong style={{color:"#afa"}}>nur Fahrzeugdaten</strong> ausgelesen.
                Deine Halterdaten — Name, Anschrift, Geburtsdatum — werden ignoriert und
                nicht gespeichert. Das Bild wird nach der Analyse verworfen.
              </div>
            </div>

            {/* Ausgangszustand: Aufnahme starten */}
            {!scheinBusy&&!scheinResult&&(
              <>
                <div style={{background:C.card,border:`1px dashed ${C.border}`,borderRadius:12,
                  padding:"24px 16px",textAlign:"center",marginBottom:12}}>
                  <div style={{fontSize:38,marginBottom:8}}>📄</div>
                  <div style={{fontSize:14,color:C.muted,lineHeight:1.6,marginBottom:16}}>
                    Leg den Fahrzeugschein flach hin, gutes Licht,<br/>
                    das ganze Dokument im Bild.
                  </div>
                  <label style={{display:"inline-block",background:C.gold,color:"#0a0a0a",
                    borderRadius:9,padding:"12px 22px",fontSize:14,fontWeight:800,cursor:"pointer",
                    fontFamily:"'Inter',sans-serif"}}>
                    <input type="file" accept="image/*" capture="environment" style={{display:"none"}}
                      onChange={e=>{
                        const f=e.target.files?.[0]; if(!f) return;
                        handleImageUpload(f, ()=>{}, hi=>analyzeSchein(hi));
                      }}/>
                    📷 Foto aufnehmen
                  </label>
                </div>
                <div style={{fontSize:12,color:"#555",lineHeight:1.6,textAlign:"center"}}>
                  Tipp: Der Schein muss nicht perfekt gerade liegen — aber die Felder
                  sollten scharf und ohne Blitzreflexion sein.
                </div>
              </>
            )}

            {/* Analyse läuft */}
            {scheinBusy&&(
              <div style={{textAlign:"center",padding:"32px 0"}}>
                <div style={{width:28,height:28,border:`3px solid ${C.gold}33`,borderTopColor:C.gold,
                  borderRadius:"50%",animation:"spin .7s linear infinite",margin:"0 auto 14px"}}/>
                <div style={{fontSize:15,color:C.gold,fontWeight:700,marginBottom:4}}>Schein wird gelesen…</div>
                <div style={{fontSize:13,color:"#666"}}>Felder B, D.1, D.3, E, P.3, R</div>
              </div>
            )}

            {/* Nicht konfiguriert */}
            {scheinResult?.notConfigured&&(
              <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:10,padding:"16px"}}>
                <div style={{fontSize:15,color:"#999",fontWeight:600,marginBottom:5}}>🔧 Noch nicht aktiviert</div>
                <div style={{fontSize:13,color:"#666",lineHeight:1.6,marginBottom:14}}>
                  Der Scanner wird gerade eingerichtet. Bis dahin bitte die Felder
                  unten manuell ausfüllen — dauert auch nur zwei Minuten.
                </div>
                <button onClick={()=>{setScheinOpen(false);setScheinResult(null);}}
                  className="btn ghost" style={{width:"100%",fontSize:15}}>
                  Manuell eintragen
                </button>
              </div>
            )}

            {/* Falsches Dokument */}
            {scheinResult?.wrongDoc&&(
              <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:10,padding:"16px"}}>
                <div style={{fontSize:15,color:"#e88",fontWeight:600,marginBottom:5}}>Das sieht nicht nach einem Fahrzeugschein aus</div>
                <div style={{fontSize:13,color:"#666",lineHeight:1.6,marginBottom:14}}>
                  {scheinResult.hinweis||"Bitte die Zulassungsbescheinigung Teil I fotografieren."}
                </div>
                <button onClick={()=>setScheinResult(null)} className="btn ghost" style={{width:"100%",fontSize:15}}>
                  ↻ Nochmal versuchen
                </button>
              </div>
            )}

            {/* Nichts erkannt / Fehler */}
            {(scheinResult?.empty||scheinResult?.failed)&&(
              <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:10,padding:"16px"}}>
                <div style={{fontSize:15,color:"#999",fontWeight:600,marginBottom:5}}>
                  {scheinResult.failed?"Analyse fehlgeschlagen":"Nichts sicher gelesen"}
                </div>
                <div style={{fontSize:13,color:"#666",lineHeight:1.6,marginBottom:14}}>
                  Bessere Chancen: mehr Licht, näher ran, Blitz aus, Schein flach hinlegen.
                </div>
                <div style={{display:"flex",gap:8}}>
                  <button onClick={()=>setScheinResult(null)} className="btn ghost" style={{flex:1,fontSize:15}}>
                    ↻ Nochmal
                  </button>
                  <button onClick={()=>{setScheinOpen(false);setScheinResult(null);}}
                    className="btn ghost" style={{flex:1,fontSize:15}}>
                    Manuell
                  </button>
                </div>
              </div>
            )}

            {/* Erfolg — Felder zur Prüfung */}
            {scheinResult?.fields&&Object.keys(scheinResult.fields).length>0&&(
              <div>
                <div style={{background:`${C.green}0d`,border:`1px solid ${C.green}33`,borderRadius:9,
                  padding:"9px 12px",marginBottom:12}}>
                  <div style={{fontSize:14,color:C.green,fontWeight:700}}>
                    ✓ {Object.keys(scheinResult.fields).length} Felder gelesen
                  </div>
                </div>
                {Object.entries(scheinResult.fields).map(([k,v])=>{
                  const labels={hersteller:"Hersteller",modell:"Modell",baujahr:"Baujahr",
                    kennzeichen:"Kennzeichen",fin:"FIN",kraftstoff:"Kraftstoff",farbe:"Farbe"};
                  const conf=scheinResult.confidence?.[k];
                  return (
                    <div key={k} style={{display:"flex",justifyContent:"space-between",alignItems:"center",
                      padding:"8px 0",borderBottom:`1px solid ${C.border}`,gap:10}}>
                      <span style={{fontSize:14,color:C.muted,flexShrink:0}}>{labels[k]||k}</span>
                      <div style={{display:"flex",gap:7,alignItems:"center",minWidth:0}}>
                        <span style={{fontSize:15,color:C.white,fontWeight:600,
                          overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",
                          fontFamily:k==="fin"?"ui-monospace,monospace":"inherit"}}>{v}</span>
                        {conf!=null&&(
                          <span style={{fontSize:9,fontWeight:700,padding:"1px 5px",borderRadius:4,flexShrink:0,
                            background:conf>=80?`${C.green}22`:`${C.gold}22`,
                            color:conf>=80?C.green:C.gold}}>{conf}%</span>
                        )}
                      </div>
                    </div>
                  );
                })}
                {scheinResult.erstzulassung&&(
                  <div style={{fontSize:12,color:"#666",marginTop:8}}>
                    Erstzulassung laut Schein: {scheinResult.erstzulassung}
                  </div>
                )}
                {scheinResult.hinweis&&(
                  <div style={{fontSize:13,color:"#888",marginTop:8,lineHeight:1.5}}>ℹ️ {scheinResult.hinweis}</div>
                )}
                <button onClick={applySchein} className="btn"
                  style={{width:"100%",marginTop:14,background:C.gold,color:"#0a0a0a",fontWeight:800,padding:"12px"}}>
                  Übernehmen &amp; prüfen ✓
                </button>
                <button onClick={()=>setScheinResult(null)}
                  style={{width:"100%",marginTop:7,background:"none",border:"none",color:"#666",
                    fontSize:13,cursor:"pointer",fontFamily:"'Inter',sans-serif",padding:"6px"}}>
                  ↻ Nochmal scannen
                </button>
                <div style={{fontSize:12,color:"#555",textAlign:"center",marginTop:8,lineHeight:1.4}}>
                  Bitte die Werte kurz kontrollieren — besonders FIN und Kennzeichen
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Datenschutz-Info beim Registrieren ── */}
      {showPrivacyInfo&&(
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.88)",zIndex:900,
          display:"flex",alignItems:"center",justifyContent:"center",padding:"20px"}}
          onClick={()=>setShowPrivacyInfo(false)}>
          <div onClick={e=>e.stopPropagation()}
            style={{background:C.dark,border:`1px solid ${C.border}`,borderRadius:16,
              padding:"24px 20px",maxWidth:420,width:"100%",maxHeight:"85vh",overflowY:"auto"}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start"}}>
              <div style={{fontFamily:"'Inter',sans-serif",fontSize:24,fontWeight:900,
                color:C.white,marginBottom:6}}>🔒 Deine Daten</div>
              <button onClick={()=>setShowPrivacyInfo(false)}
                style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1}}>✕</button>
            </div>
            <div style={{fontSize:14,color:C.muted,marginBottom:18,lineHeight:1.6}}>
              Kurz und ohne Juristendeutsch.
            </div>

            {[
              {t:"Was gespeichert wird",
               b:"Name, E-Mail und — sobald du es einträgst — dein Fahrzeug mit den Angaben, die du selbst eingibst. Optional Geburtstag, damit der Club gratulieren kann."},
              {t:"Wer es sehen kann",
               b:"Der Vorstand sieht Mitgliedsdaten, Fahrzeuge und Beitragsstatus. Deine privaten Chats mit anderen Mitgliedern sieht er nicht."},
              {t:"Was öffentlich ist",
               b:"Standardmäßig fast nichts. Beim QR-Scan sieht ein Fremder nur Hersteller, Modell, Baujahr und Farbe. Kennzeichen, FIN, Marktwert, Fotos und Kontaktdaten bleiben verborgen — bis du sie einzeln freigibst."},
              {t:"Du behältst die Kontrolle",
               b:"In jeder Fahrzeugakte gibt es einen Bereich „Sichtbarkeit\". Dort schaltest du jedes Feld einzeln an oder aus — jederzeit änderbar."},
              {t:"Wo die Daten liegen",
               b:"Auf Servern in Frankfurt am Main (Supabase, EU). Keine Übermittlung in Drittländer."},
              {t:"Löschung",
               b:"Du kannst jederzeit beim Vorstand die Löschung deines Kontos verlangen. Damit verschwinden alle deine Daten — Fahrzeuge, Logbuch, Nachrichten."},
            ].map(({t,b})=>(
              <div key={t} style={{marginBottom:14,paddingBottom:14,borderBottom:`1px solid ${C.border}`}}>
                <div style={{fontSize:15,fontWeight:700,color:C.white,marginBottom:4}}>{t}</div>
                <div style={{fontSize:14,color:"#999",lineHeight:1.65}}>{b}</div>
              </div>
            ))}

            <div style={{background:`${C.gold}0d`,border:`1px solid ${C.gold}33`,borderRadius:9,
              padding:"11px 13px",marginBottom:16}}>
              <div style={{fontSize:13,color:"#aaa",lineHeight:1.65}}>
                <strong style={{color:C.gold}}>Pilotphase:</strong> Die Plattform wird gerade mit dem Vorstand
                erprobt. Es kann Fehler geben — melde sie gerne. Deine Daten bleiben dabei erhalten.
              </div>
            </div>

            <button className="btn" style={{width:"100%",padding:"13px"}}
              onClick={()=>setShowPrivacyInfo(false)}>Verstanden</button>
          </div>
        </div>
      )}
      {/* ── Erklärung für Gast-Kontaktaufnahme — bewusst eigener Text,
           NICHT der Mitgliedschafts-Text: hier wird kein Fahrzeug angelegt,
           nur Name/E-Mail für die Nachrichtenzustellung gespeichert. ── */}
      {/* ── Event-Filter — Bottom-Sheet ── */}
      {showEventFilters&&(
        <div className="overlay" style={{zIndex:850}} onClick={e=>{if(e.target===e.currentTarget)setShowEventFilters(false);}}>
          <div className="sheet" style={{maxHeight:"85vh",overflowY:"auto"}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14}}>
              <div style={{fontFamily:"'Inter',sans-serif",fontSize:22,fontWeight:800,color:C.white}}>⚙️ Events filtern</div>
              <button onClick={()=>setShowEventFilters(false)}
                style={{background:"none",border:"none",color:"#666",fontSize:22,cursor:"pointer",padding:"0 4px"}}>✕</button>
            </div>

            {/* Meine Anmeldungen */}
            <label style={{display:"flex",gap:10,alignItems:"center",padding:"12px 0",borderBottom:`1px solid ${C.border}`,cursor:"pointer"}}>
              <input type="checkbox" checked={eventFilters.onlyMine}
                onChange={e=>setEventFilters(p=>({...p,onlyMine:e.target.checked}))}
                style={{width:18,height:18}}/>
              <span style={{fontSize:14,color:C.white,fontWeight:600}}>Nur meine Anmeldungen</span>
            </label>

            {/* Noch Plätze frei */}
            <label style={{display:"flex",gap:10,alignItems:"center",padding:"12px 0",borderBottom:`1px solid ${C.border}`,cursor:"pointer"}}>
              <input type="checkbox" checked={eventFilters.onlySpotsLeft}
                onChange={e=>setEventFilters(p=>({...p,onlySpotsLeft:e.target.checked}))}
                style={{width:18,height:18}}/>
              <span style={{fontSize:14,color:C.white,fontWeight:600}}>Nur mit freien Plätzen</span>
            </label>

            {/* Zeitraum */}
            <div style={{padding:"12px 0",borderBottom:`1px solid ${C.border}`}}>
              <div style={{fontSize:15,fontWeight:700,color:C.muted,marginBottom:8,letterSpacing:.2}}>Zeitraum</div>
              <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
                {[["","Alle"],["week","Diese Woche"],["month","Diesen Monat"],["past","Vergangen"]].map(([v,label])=>(
                  <button key={v} onClick={()=>setEventFilters(p=>({...p,period:v}))}
                    style={{padding:"7px 13px",borderRadius:8,border:`1.5px solid ${eventFilters.period===v?C.blue:C.border}`,
                      background:eventFilters.period===v?`${C.blue}22`:"transparent",
                      color:eventFilters.period===v?C.blue:C.muted,fontSize:14,fontWeight:700,
                      cursor:"pointer",fontFamily:"'Inter',sans-serif"}}>
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Preis */}
            <div style={{padding:"12px 0",borderBottom:`1px solid ${C.border}`}}>
              <div style={{fontSize:15,fontWeight:700,color:C.muted,marginBottom:8,letterSpacing:.2}}>Preis</div>
              <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
                {[["","Alle"],["free","Kostenlos"],["paid","Kostenpflichtig"]].map(([v,label])=>(
                  <button key={v} onClick={()=>setEventFilters(p=>({...p,price:v}))}
                    style={{padding:"7px 13px",borderRadius:8,border:`1.5px solid ${eventFilters.price===v?C.blue:C.border}`,
                      background:eventFilters.price===v?`${C.blue}22`:"transparent",
                      color:eventFilters.price===v?C.blue:C.muted,fontSize:14,fontWeight:700,
                      cursor:"pointer",fontFamily:"'Inter',sans-serif"}}>
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Kategorie — dynamisch aus vorhandenen Events, keine feste Liste */}
            {(()=>{
              const cats = [...new Set(Object.values(events).map(ev=>ev.category).filter(Boolean))];
              if(!cats.length) return null;
              return (
                <div style={{padding:"12px 0",borderBottom:`1px solid ${C.border}`}}>
                  <div style={{fontSize:15,fontWeight:700,color:C.muted,marginBottom:8,letterSpacing:.2}}>Kategorie</div>
                  <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
                    <button onClick={()=>setEventFilters(p=>({...p,category:""}))}
                      style={{padding:"7px 13px",borderRadius:8,border:`1.5px solid ${!eventFilters.category?C.blue:C.border}`,
                        background:!eventFilters.category?`${C.blue}22`:"transparent",
                        color:!eventFilters.category?C.blue:C.muted,fontSize:14,fontWeight:700,
                        cursor:"pointer",fontFamily:"'Inter',sans-serif"}}>
                      Alle
                    </button>
                    {cats.map(cat=>(
                      <button key={cat} onClick={()=>setEventFilters(p=>({...p,category:cat}))}
                        style={{padding:"7px 13px",borderRadius:8,border:`1.5px solid ${eventFilters.category===cat?C.blue:C.border}`,
                          background:eventFilters.category===cat?`${C.blue}22`:"transparent",
                          color:eventFilters.category===cat?C.blue:C.muted,fontSize:14,fontWeight:700,
                          cursor:"pointer",fontFamily:"'Inter',sans-serif"}}>
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })()}

            <div style={{display:"flex",gap:8,marginTop:16}}>
              <button onClick={()=>setEventFilters({onlyMine:false,category:"",price:"",period:"",onlySpotsLeft:false})}
                style={{flex:1,background:C.card,border:`1px solid ${C.border}`,borderRadius:10,padding:"12px",
                  color:C.muted,fontSize:15,fontWeight:700,cursor:"pointer",fontFamily:"'Inter',sans-serif"}}>
                Zurücksetzen
              </button>
              <button onClick={()=>setShowEventFilters(false)}
                style={{flex:1,background:C.red,border:"none",borderRadius:10,padding:"12px",
                  color:"#fff",fontSize:15,fontWeight:700,cursor:"pointer",fontFamily:"'Inter',sans-serif"}}>
                Anwenden
              </button>
            </div>
          </div>
        </div>
      )}

      {showContactPrivacyInfo&&(
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.88)",zIndex:900,
          display:"flex",alignItems:"center",justifyContent:"center",padding:"20px"}}
          onClick={()=>setShowContactPrivacyInfo(false)}>
          <div onClick={e=>e.stopPropagation()}
            style={{background:C.dark,border:`1px solid ${C.border}`,borderRadius:16,
              padding:"24px 20px",maxWidth:420,width:"100%",maxHeight:"85vh",overflowY:"auto"}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start"}}>
              <div style={{fontFamily:"'Inter',sans-serif",fontSize:24,fontWeight:900,
                color:C.white,marginBottom:6}}>🔒 Deine Nachricht</div>
              <button onClick={()=>setShowContactPrivacyInfo(false)}
                style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1}}>✕</button>
            </div>
            <div style={{fontSize:14,color:C.muted,marginBottom:18,lineHeight:1.6}}>
              Kurz und ohne Juristendeutsch — du wirst hier kein Mitglied, du schickst nur eine Nachricht.
            </div>

            {[
              {t:"Was gespeichert wird",
               b:"Dein Name, deine E-Mail-Adresse und der Text deiner Nachricht. Es wird KEIN Fahrzeug für dich angelegt — das gehört ja bereits der Person, die du kontaktierst."},
              {t:"Wer es sehen kann",
               b:"Der Fahrzeughalter sieht ausschließlich deine Nachricht — nicht deinen Namen und nicht deine E-Mail-Adresse. Er antwortet direkt über die App."},
              {t:"Warum wir trotzdem Name und E-Mail brauchen",
               b:"Damit die Nachricht überhaupt zugestellt und beantwortet werden kann, und damit wir bei Missbrauch nachvollziehen können, wer sie geschickt hat."},
              {t:"Newsletter/Marketing",
               b:"Um eine Nachricht senden zu können, ist neben der Zustimmung zur Kontaktaufnahme auch die Einwilligung zu gelegentlichen Neuigkeiten per E-Mail erforderlich — beide Haken müssen gesetzt sein."},
              {t:"Wo die Daten liegen",
               b:"Auf Servern in Frankfurt am Main (Supabase, EU). Keine Übermittlung in Drittländer."},
              {t:"Löschung",
               b:"Du kannst jederzeit per E-Mail an den Vorstand die Löschung deiner Kontaktdaten verlangen."},
            ].map(({t,b})=>(
              <div key={t} style={{marginBottom:14,paddingBottom:14,borderBottom:`1px solid ${C.border}`}}>
                <div style={{fontSize:15,fontWeight:700,color:C.white,marginBottom:4}}>{t}</div>
                <div style={{fontSize:14,color:"#999",lineHeight:1.65}}>{b}</div>
              </div>
            ))}

            <div style={{background:`${C.gold}0d`,border:`1px solid ${C.gold}33`,borderRadius:9,
              padding:"11px 13px",marginBottom:16}}>
              <div style={{fontSize:13,color:"#aaa",lineHeight:1.65}}>
                <strong style={{color:C.gold}}>Hinweis:</strong> Ausführliche AGB folgen in Kürze an dieser Stelle.
                Bis dahin gilt diese Kurzerklärung als verbindliche Information zur Datenverarbeitung.
              </div>
            </div>

            <button className="btn" style={{width:"100%",padding:"13px"}}
              onClick={()=>setShowContactPrivacyInfo(false)}>Verstanden</button>
          </div>
        </div>
      )}


      {/* ── Demo-Popup Overlay (erscheint nach 3 Sekunden, legt sich über die Seite) ── */}
      {isDemo&&demoBannerVisible&&!demoBannerClosed&&(
        <div style={{position:"fixed",inset:0,zIndex:800,display:"flex",alignItems:"flex-start",
          justifyContent:"center",paddingTop:72,pointerEvents:"none"}}>
          <div onClick={e=>e.stopPropagation()}
            style={{pointerEvents:"auto",background:"linear-gradient(135deg,#1a1a2e 0%,#16213e 100%)",
              border:"1.5px solid #6b7fff55",borderRadius:16,padding:"20px 20px 18px",
              width:"calc(100% - 32px)",maxWidth:400,boxShadow:"0 12px 40px rgba(0,0,0,.65)",
              position:"relative",animation:"slideDown .3s ease"}}>
            <button onClick={()=>{setDemoBannerClosed(true);setDemoBannerVisible(false);}}
              style={{position:"absolute",top:12,right:14,background:"none",border:"none",
                color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1,
                fontFamily:"sans-serif",fontWeight:700}}>✕</button>
            <div style={{display:"flex",gap:10,alignItems:"center",marginBottom:10,paddingRight:28}}>
              <span style={{fontSize:22}}>🎭</span>
              <div style={{fontFamily:"'Inter',sans-serif",fontSize:19,fontWeight:900,
                color:"#6b7fff",letterSpacing:.2}}>Demo-Modus aktiv</div>
            </div>
            <div style={{fontSize:15,color:"#ccc",lineHeight:1.65,marginBottom:10}}>
              Du bist als <strong style={{color:"#fff"}}>Max Mustermann</strong> unterwegs.
              Alle Funktionen sind vollständig erlebbar — QR-Code, Events, Chat, Punkte und Admin-Dashboard.
            </div>
            <div style={{background:"#ffffff0a",borderRadius:8,padding:"8px 12px",
              display:"flex",gap:8,alignItems:"center"}}>
              <span style={{fontSize:14}}>🔄</span>
              <div style={{fontSize:13,color:"#777"}}>Demo-Daten werden bei jedem Seitenaufruf zurückgesetzt.</div>
            </div>
          </div>
        </div>
      )}

      {/* ── Feature Detail Modal ── */}
      {showFeatureDetail&&(
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.85)",zIndex:600,display:"flex",alignItems:"flex-end",justifyContent:"center"}}
          onClick={()=>setShowFeatureDetail(null)}>
          <div style={{background:C.dark,border:`1px solid ${C.border}`,borderRadius:"20px 20px 0 0",
            padding:"28px 24px",width:"100%",maxWidth:480,animation:"slideUp .25s ease",maxHeight:"85vh",overflowY:"auto"}}
            onClick={e=>e.stopPropagation()}>
            <div style={{display:"flex",justifyContent:"center",position:"relative",marginBottom:20}}>
              <div style={{width:40,height:4,background:C.border,borderRadius:2}}/>
              <button onClick={()=>setShowFeatureDetail(null)}
                style={{position:"absolute",right:0,top:-8,background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1}}>✕</button>
            </div>
            {(()=>{
              const isUnlocked = unlockedFeatures.has(showFeatureDetail.id);
              const accent = isUnlocked ? C.green : C.red;
              return (<>
                <div style={{display:"flex",gap:14,alignItems:"flex-start",marginBottom:20}}>
                  <div style={{width:56,height:56,borderRadius:16,background:`${accent}22`,border:`1px solid ${accent}44`,
                    display:"flex",alignItems:"center",justifyContent:"center",fontSize:28,flexShrink:0}}>
                    {showFeatureDetail.icon}
                  </div>
                  <div>
                    <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:4}}>
                      <div style={{fontFamily:"'Inter',sans-serif",fontSize:22,fontWeight:900,color:C.white}}>{showFeatureDetail.label}</div>
                      <span style={{fontSize:14}}>{isUnlocked?"✅":"🔒"}</span>
                    </div>
                    <div style={{fontSize:14,color:accent,fontWeight:700}}>
                      {isUnlocked?"✓ Freigeschaltet":showFeatureDetail.milestone}
                    </div>
                  </div>
                </div>
                <div style={{fontSize:14,color:"#ccc",lineHeight:1.85,marginBottom:24,whiteSpace:"pre-wrap"}}>
                  {showFeatureDetail.detail||showFeatureDetail.desc}
                </div>
                {!isUnlocked&&(
                  <div style={{background:"#111",border:`1px solid ${C.border}`,borderRadius:12,padding:"14px",marginBottom:20}}>
                    <div style={{fontSize:15,fontWeight:800,color:"#888",letterSpacing:.4,marginBottom:10}}>So freischalten</div>
                    {[
                      ["💳","Premium-Mitgliedschaft aktivieren","Sofortzugang zu allen Funktionen"],
                      ["🏆","Punkte durch Events sammeln","Aktive Teilnahme schaltet Features frei"],
                      ["👥","Neue Mitglieder werben","Bonus-Punkte pro Empfehlung"],
                    ].map(([ic,title,sub])=>(
                      <div key={title} style={{display:"flex",gap:10,alignItems:"center",marginBottom:10}}>
                        <span style={{fontSize:18,flexShrink:0}}>{ic}</span>
                        <div>
                          <div style={{fontSize:14,fontWeight:700,color:C.white}}>{title}</div>
                          <div style={{fontSize:12,color:C.muted}}>{sub}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <button className="btn" style={{width:"100%",padding:"14px",fontSize:15,background:isUnlocked?C.green:C.red}}
                  onClick={()=>setShowFeatureDetail(null)}>Verstanden</button>
              </>);
            })()}
          </div>
        </div>
      )}

      {/* ── INFO MODAL ── */}
      {showInfoModal&&showInfoModal!=='points'&&(
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.85)",zIndex:600,display:"flex",alignItems:"center",justifyContent:"center",padding:"24px"}}
          onClick={()=>setShowInfoModal(false)}>
          <div style={{background:C.dark,border:`1px solid ${C.border}`,borderRadius:20,padding:"28px 24px",maxWidth:380,width:"100%",animation:"fadeIn .2s"}}
            onClick={e=>e.stopPropagation()}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start"}}>
              <div style={{fontFamily:"'Inter',sans-serif",fontSize:26,fontWeight:900,color:C.white,marginBottom:6}}>
                ⚙️ Funktionen freischalten
              </div>
              <button onClick={()=>setShowInfoModal(false)}
                style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1,flexShrink:0}}>✕</button>
            </div>
            <div style={{fontSize:14,color:C.muted,lineHeight:1.7,marginBottom:20}}>
              Zusätzliche Plattform-Funktionen werden auf drei Wegen freigeschaltet:
            </div>
            {[
              [C.gold,"💳","Bezahlung","Aktiviere die Premium-Mitgliedschaft und erhalte sofortigen Zugang zu allen Funktionen — KI-Marktwert, Werkstatt-Zugang, digitaler Fahrzeugpass und mehr."],
              [C.green,"🏆","Punkte sammeln","Jede Veranstaltungsteilnahme bringt Punkte. Ab bestimmten Schwellenwerten schalten sich neue Funktionen automatisch frei — Belohnung für aktive Mitglieder."],
              [C.red,"👥","Mitglieder werben","Lade neue Mitglieder in den Club ein. Pro erfolgreich geworbenes Mitglied erhältst du Bonus-Punkte und schaltest exklusive Funktionen frei."],
            ].map(([color,icon,title,text])=>(
              <div key={title} style={{display:"flex",gap:14,marginBottom:18,alignItems:"flex-start"}}>
                <div style={{width:44,height:44,borderRadius:12,background:`${color}22`,border:`1px solid ${color}44`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:22,flexShrink:0}}>{icon}</div>
                <div style={{flex:1}}>
                  <div style={{fontSize:16,fontWeight:700,color:C.white,marginBottom:4}}>{title}</div>
                  <div style={{fontSize:15,color:C.muted,lineHeight:1.6}}>{text}</div>
                </div>
              </div>
            ))}
            <button className="btn" style={{width:"100%",padding:"14px",fontSize:15,marginTop:4}}
              onClick={()=>setShowInfoModal(false)}>Verstanden ✓</button>
          </div>
        </div>
      )}

      {/* ── POINTS INFO MODAL ── */}
      {/* ── Eigentumsübertragung: Käufer-Sicht ── */}
      {showTransferPanel==="__request__"&&(
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.85)",zIndex:600,display:"flex",alignItems:"center",justifyContent:"center",padding:"20px"}}
          onClick={()=>{setShowTransferPanel(null);setQarIdRequestInput("");}}>
          <div style={{background:C.dark,border:`1px solid ${C.border}`,borderRadius:20,padding:"24px 20px",maxWidth:400,width:"100%",animation:"fadeIn .2s"}}
            onClick={e=>e.stopPropagation()}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:4}}>
              <div className="cond" style={{fontFamily:"'Inter',sans-serif",fontSize:22,fontWeight:900,color:C.white}}>🔑 Fahrzeug beantragen</div>
              <button onClick={()=>{setShowTransferPanel(null);setQarIdRequestInput("");}}
                style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1}}>✕</button>
            </div>
            <div style={{fontSize:14,color:C.muted,marginBottom:16,lineHeight:1.6}}>
              QAR-ID des Fahrzeugs eingeben, das du übernehmen möchtest. Der bisherige Eigentümer erhält eine Anfrage und muss sie bestätigen — das Fahrzeug wechselt nicht sofort.
            </div>
            <input className="inp" placeholder="z.B. QAR-XXXXXXXX" style={{marginBottom:14,fontFamily:"monospace",textAlign:"center",fontSize:16,letterSpacing:.4}}
              value={qarIdRequestInput} onChange={e=>setQarIdRequestInput(e.target.value.toUpperCase())}
              onKeyDown={e=>e.key==="Enter"&&requestTransferByQarId()}/>
            <button className="btn" style={{width:"100%"}} disabled={transferBusy} onClick={requestTransferByQarId}>
              {transferBusy?"…":"Übernahme beantragen"}
            </button>
          </div>
        </div>
      )}

      {/* ── Käufer-Bestätigungsdialog: Nutzungsbedingungen + Sichtbarkeits-Wahl
           für die geerbte Historie — zwei getrennte Opt-ins laut Rechtstext
           Teil 4. Wird geöffnet, sobald ein Vorgang zur Käufer-Bestätigung
           ansteht (z.B. nach erfolgreichem QR-Scan eines fremden Fahrzeugs). ── */}
      {showBuyerConfirm&&(
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.85)",zIndex:600,display:"flex",alignItems:"center",justifyContent:"center",padding:"20px"}}
          onClick={()=>setShowBuyerConfirm(null)}>
          <div style={{background:C.dark,border:`1px solid ${C.border}`,borderRadius:20,padding:"24px 20px",maxWidth:400,width:"100%",maxHeight:"85vh",overflowY:"auto",animation:"fadeIn .2s"}}
            onClick={e=>e.stopPropagation()}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:14}}>
              <div className="cond" style={{fontFamily:"'Inter',sans-serif",fontSize:22,fontWeight:900,color:C.white}}>Fahrzeug übernehmen</div>
              <button onClick={()=>setShowBuyerConfirm(null)}
                style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1,flexShrink:0}}>✕</button>
            </div>
            <div style={{fontSize:13,fontWeight:700,color:C.muted,letterSpacing:.4,marginBottom:8}}>1. Nutzungsbedingungen</div>
            <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:10,padding:"12px 14px",marginBottom:16,fontSize:14,color:C.muted,lineHeight:1.6}}>
              „Ich übernehme die digitale QAR-Akte dieses Fahrzeugs und akzeptiere die Allgemeinen Geschäftsbedingungen von QAR.Gallery für die weitere Nutzung. Mir ist bewusst, dass nach einer 30-tägigen kostenlosen Probezeit eine Zahlung erforderlich wird, andernfalls die Akte gesperrt wird."
            </div>

            <div style={{fontSize:13,fontWeight:700,color:C.muted,letterSpacing:.4,marginBottom:8}}>2. Sichtbarkeit der übernommenen Historie</div>
            <div style={{fontSize:13,color:C.muted,marginBottom:10,lineHeight:1.6}}>
              Was von den Einträgen des vorherigen Eigentümers öffentlich sichtbar bleiben soll — ohne Auswahl bleibt alles zunächst privat.
            </div>
            {[["gallery","📸 Bisherige Fotogalerie"],["logbook","📋 Bisheriges Service-Logbuch"],["events","🏁 Bisherige Veranstaltungsteilnahmen"]].map(([key,label])=>(
              <label key={key} style={{display:"flex",alignItems:"center",gap:10,padding:"9px 0",cursor:"pointer"}}>
                <input type="checkbox" checked={!!buyerVisibilityChoice[key]}
                  onChange={e=>setBuyerVisibilityChoice(p=>({...p,[key]:e.target.checked}))}
                  style={{width:18,height:18,accentColor:C.gold}}/>
                <span style={{fontSize:15,color:C.white}}>{label}</span>
              </label>
            ))}

            <button className="btn" style={{width:"100%",marginTop:16,marginBottom:8}} disabled={transferBusy}
              onClick={()=>confirmAsBuyer(showBuyerConfirm,true)}>
              {transferBusy?"…":"Zustimmen und übernehmen"}
            </button>
            <button className="btn ghost" style={{width:"100%"}} onClick={()=>setShowBuyerConfirm(null)}>Abbrechen</button>
          </div>
        </div>
      )}

      {/* ── Fremdes Fahrzeug gescannt: Übernahme starten (Weg A) ── */}
      {showForeignTransferStart&&(()=>{
        const fv = vehicles[showForeignTransferStart] || Object.values(DEMO_VEHICLES).find(x=>x.id===showForeignTransferStart);
        return (
          <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.85)",zIndex:600,display:"flex",alignItems:"center",justifyContent:"center",padding:"20px"}}
            onClick={()=>setShowForeignTransferStart(null)}>
            <div style={{background:C.dark,border:`1px solid ${C.border}`,borderRadius:20,padding:"24px 20px",maxWidth:400,width:"100%",animation:"fadeIn .2s"}}
              onClick={e=>e.stopPropagation()}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:4}}>
                <div className="cond" style={{fontFamily:"'Inter',sans-serif",fontSize:22,fontWeight:900,color:C.white}}>🔑 Fahrzeug übernehmen?</div>
                <button onClick={()=>setShowForeignTransferStart(null)}
                  style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1,flexShrink:0}}>✕</button>
              </div>
              <div style={{fontSize:14,color:C.muted,marginBottom:18,lineHeight:1.6}}>
                {fv?`${fv.hersteller||""} ${fv.modell||""}`.trim():"Dieses Fahrzeug"} gehört aktuell einem anderen Mitglied. Ist der Verkäufer jetzt bei dir?
              </div>
              <button className="btn" style={{width:"100%",marginBottom:8}} disabled={transferBusy}
                onClick={()=>startTransferAsBuyer(showForeignTransferStart)}>
                {transferBusy?"…":"Ja, gemeinsam übernehmen"}
              </button>
              <button className="btn ghost" style={{width:"100%",marginBottom:8}} disabled={transferBusy}
                onClick={()=>requestTransferAsBuyer(showForeignTransferStart)}>
                Nein — Antrag stellen
              </button>
              <button className="btn ghost" style={{width:"100%",color:C.muted}} onClick={()=>setShowForeignTransferStart(null)}>Abbrechen</button>
            </div>
          </div>
        );
      })()}

      {/* ── Eigenes Fahrzeug gescannt: Standort-Check-in ── */}
      {showCheckInPrompt&&(()=>{
        const cv = vehicles[showCheckInPrompt] || Object.values(DEMO_VEHICLES).find(x=>x.id===showCheckInPrompt);
        return (
          <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.85)",zIndex:600,display:"flex",alignItems:"center",justifyContent:"center",padding:"20px"}}
            onClick={()=>setShowCheckInPrompt(null)}>
            <div style={{background:C.dark,border:`1px solid ${C.border}`,borderRadius:20,padding:"24px 20px",maxWidth:400,width:"100%",animation:"fadeIn .2s"}}
              onClick={e=>e.stopPropagation()}>
              <div className="cond" style={{fontFamily:"'Inter',sans-serif",fontSize:22,fontWeight:900,color:C.white,marginBottom:4}}>📍 Standort merken?</div>
              <div style={{fontSize:14,color:C.muted,marginBottom:14,lineHeight:1.6}}>
                Speichert, wo du gerade geparkt hast — nur für dich sichtbar, in {cv?`${cv.hersteller||""} ${cv.modell||""}`.trim()||"deiner Fahrzeugakte":"deiner Fahrzeugakte"}.
              </div>
              <input className="inp" placeholder="Notiz, optional — z.B. Parkhaus Ebene 3" style={{marginBottom:16}}
                value={checkInNoteInput} onChange={e=>setCheckInNoteInput(e.target.value)}
                onKeyDown={e=>e.key==="Enter"&&doCheckIn(showCheckInPrompt)}/>
              <button className="btn" style={{width:"100%",marginBottom:8}} disabled={checkInBusy}
                onClick={()=>doCheckIn(showCheckInPrompt)}>
                {checkInBusy?"…":"Ja, hier parke ich"}
              </button>
              <button className="btn ghost" style={{width:"100%"}}
                onClick={()=>{const v=vehicles[showCheckInPrompt];setShowCheckInPrompt(null);setCheckInNoteInput("");if(v){setViewV(v);setScreen("vehicle");}}}>
                Nur Fahrzeugakte ansehen
              </button>
            </div>
          </div>
        );
      })()}

      {/* ── Live-Ausfahrt erstellen ── */}
      {showCalHelp&&(
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.85)",zIndex:600,display:"flex",alignItems:"center",justifyContent:"center",padding:"20px"}}
          onClick={()=>setShowCalHelp(false)}>
          <div style={{background:C.dark,border:`1px solid ${C.border}`,borderRadius:20,padding:"24px 20px",maxWidth:400,width:"100%",maxHeight:"85vh",overflowY:"auto",animation:"fadeIn .2s"}}
            onClick={e=>e.stopPropagation()}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:14}}>
              <div className="cond" style={{fontFamily:"'Inter',sans-serif",fontSize:22,fontWeight:900,color:C.white}}>📆 Kalender abonnieren</div>
              <button onClick={()=>setShowCalHelp(false)}
                style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1}}>✕</button>
            </div>
            <div style={{marginBottom:14}}>
              <div style={{fontSize:13,fontWeight:700,color:C.gold,marginBottom:3}}>Google Kalender</div>
              <div style={{fontSize:13,color:C.muted,lineHeight:1.6}}>
                Link kopieren → auf calendar.google.com links bei "Weitere Kalender" auf + klicken → "Per URL" → Link einfügen → "Kalender hinzufügen".
              </div>
            </div>
            <div style={{marginBottom:14}}>
              <div style={{fontSize:13,fontWeight:700,color:C.gold,marginBottom:3}}>Apple Kalender (iPhone/Mac)</div>
              <div style={{fontSize:13,color:C.muted,lineHeight:1.6}}>
                Link kopieren → Einstellungen → Kalender → Account hinzufügen → "Andere" → "Kalenderabo hinzufügen" → Link einfügen.
              </div>
            </div>
            <div style={{marginBottom:16}}>
              <div style={{fontSize:13,fontWeight:700,color:C.gold,marginBottom:3}}>Outlook</div>
              <div style={{fontSize:13,color:C.muted,lineHeight:1.6}}>
                Link kopieren → Kalender öffnen → "Kalender hinzufügen" → "Aus dem Internet abonnieren" → Link einfügen → "Importieren".
              </div>
            </div>
            <button className="btn" style={{width:"100%"}} onClick={()=>setShowCalHelp(false)}>Verstanden</button>
          </div>
        </div>
      )}

      {showCreateLiveGroup&&(
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.85)",zIndex:600,display:"flex",alignItems:"center",justifyContent:"center",padding:"20px"}}
          onClick={()=>{setShowCreateLiveGroup(false);setLiveGroupName("");setLiveGroupInvitees([]);}}>
          <div style={{background:C.dark,border:`1px solid ${C.border}`,borderRadius:20,padding:"24px 20px",maxWidth:400,width:"100%",maxHeight:"85vh",overflowY:"auto",animation:"fadeIn .2s"}}
            onClick={e=>e.stopPropagation()}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:14}}>
              <div className="cond" style={{fontFamily:"'Inter',sans-serif",fontSize:22,fontWeight:900,color:C.white}}>🗺️ Live-Ausfahrt starten</div>
              <button onClick={()=>{setShowCreateLiveGroup(false);setLiveGroupName("");setLiveGroupInvitees([]);}}
                style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1}}>✕</button>
            </div>
            <input className="inp" placeholder="Name der Ausfahrt, z.B. 'Eifel-Runde'" style={{marginBottom:14}}
              value={liveGroupName} onChange={e=>setLiveGroupName(e.target.value)}/>

            <div style={{fontSize:13,fontWeight:700,color:C.muted,letterSpacing:.4,marginBottom:8}}>Route (optional)</div>
            <div style={{marginBottom:6}}>
              {routeStops.map((stop,i)=>(
                <div key={i} style={{display:"flex",gap:6,alignItems:"center",marginBottom:8}}>
                  <span style={{width:20,textAlign:"center",fontSize:14,flexShrink:0}}>
                    {i===0?"🟢":i===routeStops.length-1?"🏁":"📍"}
                  </span>
                  <input className="inp" placeholder={stop.label} style={{flex:1,fontSize:15}}
                    value={stop.address}
                    onChange={e=>updateRouteStopAddress(i,e.target.value)}
                    onBlur={()=>geocodeRouteStop(i)}
                    onKeyDown={e=>e.key==="Enter"&&geocodeRouteStop(i)}/>
                  {routeStopBusy===i?(
                    <span style={{fontSize:14,color:C.muted,flexShrink:0,width:20,textAlign:"center"}}>…</span>
                  ):stop.coords?(
                    <span style={{fontSize:14,color:C.green,flexShrink:0,width:20,textAlign:"center"}}>✓</span>
                  ):(
                    <span style={{width:20,flexShrink:0}}/>
                  )}
                  {routeStops.length>2&&i>0&&i<routeStops.length-1&&(
                    <button onClick={()=>removeRouteStop(i)}
                      style={{background:"none",border:"none",color:"#666",fontSize:16,cursor:"pointer",padding:"0 2px",flexShrink:0}}>✕</button>
                  )}
                </div>
              ))}
            </div>
            <button onClick={addRouteStop}
              style={{background:"none",border:"none",color:C.gold,fontSize:14,fontWeight:700,cursor:"pointer",marginBottom:16,padding:0}}>
              + Zwischenstopp
            </button>

            <div style={{fontSize:13,fontWeight:700,color:C.muted,letterSpacing:.4,marginBottom:8}}>Wen einladen?</div>
            <div style={{maxHeight:220,overflowY:"auto",marginBottom:16}}>
              {(()=>{
                // Demo-Nutzer duerfen nicht in die Einladungsliste — allUsers
                // startet mit {...DEMO_USERS} und behaelt diese dauerhaft, da
                // spaetere setAllUsers()-Aufrufe nur ergaenzen, nie entfernen.
                const demoIds = new Set(Object.values(DEMO_USERS).map(u=>u.id));
                return Object.values(allUsers).filter(u=>u.id&&u.id!==me?.id&&u.name&&!demoIds.has(u.id));
              })().map(u=>(
                <label key={u.id} style={{display:"flex",alignItems:"center",gap:10,padding:"8px 0",cursor:"pointer"}}>
                  <input type="checkbox" checked={liveGroupInvitees.includes(u.id)}
                    onChange={e=>setLiveGroupInvitees(prev=>e.target.checked?[...prev,u.id]:prev.filter(id=>id!==u.id))}
                    style={{width:18,height:18,accentColor:C.gold}}/>
                  <span style={{fontSize:15,color:C.white}}>{u.name}</span>
                </label>
              ))}
            </div>
            <div style={{fontSize:12,color:C.muted,marginBottom:14,lineHeight:1.5}}>
              Alle Teilnehmer sehen sich gegenseitig, solange die Ausfahrt läuft. Du kannst sie jederzeit beenden.
            </div>
            <button className="btn" style={{width:"100%"}} disabled={liveGroupBusy} onClick={createLiveGroupNow}>
              {liveGroupBusy?"…":"Ausfahrt starten"}
            </button>
          </div>
        </div>
      )}

      {/* ── Live-Ausfahrt: Kartenansicht ── */}
      {activeLiveGroup&&(()=>{
        const joined = (activeLiveGroup.members||[]).filter(m=>m.status==="joined"&&m.lat!=null);
        const isOrganizer = activeLiveGroup.organizerId===me?.id;
        return (
          <div style={{position:"fixed",inset:0,background:C.black,zIndex:600,display:"flex",flexDirection:"column"}}>
            <div style={{padding:"14px 16px",borderBottom:`1px solid ${C.border}`,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <div>
                <div className="cond" style={{fontSize:18,fontWeight:900,color:C.white}}>{activeLiveGroup.name}</div>
                <div style={{fontSize:13,color:C.muted}}>{joined.length} live · aktualisiert alle 45s</div>
              </div>
              <button onClick={closeLiveGroupView} style={{background:"none",border:"none",color:C.muted,fontSize:22,cursor:"pointer"}}>✕</button>
            </div>
            <div style={{flex:1,position:"relative"}}>
              {joined.length>0?(
                <LiveGroupMap members={activeLiveGroup.members} organizerId={activeLiveGroup.organizerId}
                  meId={me?.id} isOrganizer={isOrganizer} routeMode={routePlanMode}
                  onMapReady={(map)=>{liveMapInstanceRef.current=map;}}/>
              ):(
                <div style={{display:"flex",alignItems:"center",justifyContent:"center",height:"100%",color:C.muted,fontSize:15,padding:20,textAlign:"center"}}>
                  Noch keine Standorte verfügbar — warte, bis Teilnehmer beitreten und ihren Standort teilen.
                </div>
              )}
              {routePlanMode&&isOrganizer&&joined.length>0&&(
                <div style={{position:"absolute",top:12,left:12,right:12,zIndex:500,display:"flex",gap:6}}>
                  <input className="inp" placeholder="Adresse eingeben, z.B. Nürburgring, Nürburg" style={{flex:1,background:C.dark,boxShadow:"0 2px 8px rgba(0,0,0,.4)"}}
                    value={routeAddressInput} onChange={e=>setRouteAddressInput(e.target.value)}
                    onKeyDown={e=>e.key==="Enter"&&addRouteWaypointByAddress()}/>
                  <button className="btn sm" style={{flexShrink:0}} disabled={routeAddressBusy} onClick={addRouteWaypointByAddress}>
                    {routeAddressBusy?"…":"🔍"}
                  </button>
                </div>
              )}
              {isOrganizer&&joined.length>0&&(
                <button onClick={()=>setRoutePlanMode(p=>!p)}
                  style={{position:"absolute",bottom:14,right:14,zIndex:500,background:routePlanMode?C.gold:C.dark,
                    color:routePlanMode?"#000":"#fff",border:`1px solid ${routePlanMode?C.gold:C.border}`,borderRadius:99,
                    padding:"9px 14px",fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:"'Inter',sans-serif",
                    display:"flex",alignItems:"center",gap:6,boxShadow:"0 2px 8px rgba(0,0,0,.4)"}}>
                  🗺️ {routePlanMode?"Route aktiv — auf Karte tippen":"Route planen"}
                </button>
              )}
            </div>
            {routePlanMode&&isOrganizer&&(
              <div style={{padding:"8px 16px",fontSize:13,color:C.muted,background:`${C.gold}0d`,borderTop:`1px solid ${C.gold}33`}}>
                Adresse eingeben oder mindestens zwei Punkte auf der Karte antippen, um eine Route für die Ausfahrt einzuzeichnen — sichtbar für dich als Organisator.
              </div>
            )}
            <div style={{padding:"12px 16px",borderTop:`1px solid ${C.border}`,maxHeight:180,overflowY:"auto"}}>
              {(activeLiveGroup.members||[]).map(m=>(
                <div key={m.userId} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"6px 0",fontSize:14}}>
                  <span style={{color:C.white}}>{allUsers[m.userId]?.name||"Mitglied"}{m.userId===activeLiveGroup.organizerId?" 👑":""}</span>
                  <span style={{color:C.muted}}>
                    {m.status==="invited"?"Noch nicht beigetreten":m.updatedAt?new Date(m.updatedAt).toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit"})+" Uhr":"—"}
                  </span>
                </div>
              ))}
            </div>
            <div style={{padding:"12px 16px",display:"flex",gap:8}}>
              {isOrganizer?(
                <button className="btn ghost" style={{flex:1,color:C.red,borderColor:`${C.red}44`}} onClick={endLiveGroupNow}>Ausfahrt beenden</button>
              ):(
                <button className="btn ghost" style={{flex:1}} onClick={leaveLiveGroupNow}>Verlassen</button>
              )}
            </div>
          </div>
        );
      })()}

      {showBgPicker&&(
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.85)",zIndex:600,display:"flex",alignItems:"center",justifyContent:"center",padding:"20px"}}
          onClick={()=>setShowBgPicker(false)}>
          <div style={{background:C.dark,border:`1px solid ${C.border}`,borderRadius:20,padding:"24px 20px",maxWidth:400,width:"100%",maxHeight:"85vh",overflowY:"auto",animation:"fadeIn .2s"}}
            onClick={e=>e.stopPropagation()}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start"}}>
              <div style={{fontFamily:"'Inter',sans-serif",fontSize:26,fontWeight:900,color:C.white,marginBottom:4}}>
                🎨 Persönlicher Hintergrund
              </div>
              <button onClick={()=>setShowBgPicker(false)}
                style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1,flexShrink:0}}>✕</button>
            </div>
            <div style={{fontSize:15,color:C.muted,lineHeight:1.65,marginBottom:18}}>
              Gilt überall in der App, dezent im Hintergrund sichtbar.
            </div>
            <div style={{display:"flex",flexDirection:"column",gap:8}}>
              {Object.values(BACKGROUND_THEMES).map(theme=>(
                <button key={theme.id} onClick={async()=>{
                    setBgTheme(theme.id);
                    try { store.setItem("pcn_bg_theme", theme.id); } catch(e){}
                    setShowBgPicker(false);
                    const DB=window.PCN_DB;
                    if(DB && me?.id && !isDemo && !isGuest){
                      const {error} = await DB.members.setBgTheme(me.id, theme.id);
                      if(error) console.error("Hintergrund speichern fehlgeschlagen:", error);
                    }
                    toast_(`Hintergrund: ${theme.label}`);
                  }}
                  style={{display:"flex",alignItems:"center",gap:14,padding:"12px 14px",borderRadius:12,
                    border:`1.5px solid ${bgTheme===theme.id?C.blue:C.border}`,
                    background:bgTheme===theme.id?`${C.blue}15`:"transparent",
                    cursor:"pointer",fontFamily:"'Inter',sans-serif",textAlign:"left"}}>
                  <div style={{width:44,height:44,borderRadius:10,flexShrink:0,background:theme.preview,backgroundSize:"cover",backgroundPosition:"center",border:`1px solid ${C.border}`}}/>
                  <div style={{flex:1}}>
                    <div style={{fontWeight:700,fontSize:14,color:C.white}}>{theme.label}</div>
                  </div>
                  {bgTheme===theme.id&&<span style={{fontSize:16,color:C.gold}}>✓</span>}
                </button>
              ))}
            </div>
            <button className="btn ghost" style={{width:"100%",marginTop:16}} onClick={()=>setShowBgPicker(false)}>Schließen</button>
          </div>
        </div>
      )}

      {showInfoModal==="catchall"&&(
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.85)",zIndex:600,display:"flex",alignItems:"center",justifyContent:"center",padding:"20px"}}
          onClick={()=>setShowInfoModal(false)}>
          <div style={{background:C.dark,border:`1px solid ${C.border}`,borderRadius:20,padding:"24px 20px",maxWidth:400,width:"100%",maxHeight:"85vh",overflowY:"auto",animation:"fadeIn .2s"}}
            onClick={e=>e.stopPropagation()}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:16}}>
              <div style={{fontFamily:"'Inter',sans-serif",fontSize:26,fontWeight:900,color:C.white}}>
                ✉️ Neuigkeiten & offene Punkte
              </div>
              <button onClick={()=>setShowInfoModal(false)}
                style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1,flexShrink:0}}>✕</button>
            </div>
            {catchAllItems.length===0?(
              <div style={{textAlign:"center",padding:"30px 0",color:C.muted}}>
                <div style={{fontSize:36,marginBottom:10}}>✓</div>
                <div style={{fontSize:15}}>Du bist auf dem neuesten Stand.</div>
              </div>
            ):catchAllItems.map(item=>(
              <button key={item.id} onClick={item.action}
                style={{width:"100%",display:"flex",gap:12,alignItems:"center",background:C.card,
                  border:`1px solid ${C.border}`,borderRadius:12,padding:"12px 14px",marginBottom:8,
                  cursor:"pointer",textAlign:"left"}}>
                <span style={{fontSize:22,flexShrink:0}}>{item.icon}</span>
                <div style={{flex:1,minWidth:0}}>
                  <div style={{fontSize:15,fontWeight:700,color:C.white}}>{item.label}</div>
                  <div style={{fontSize:13,color:C.muted,marginTop:1}}>{item.detail}</div>
                </div>
                <span style={{fontSize:18,color:C.muted,flexShrink:0}}>›</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {showInfoModal==="akten"&&(
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.85)",zIndex:600,display:"flex",alignItems:"center",justifyContent:"center",padding:"20px"}}
          onClick={()=>setShowInfoModal(false)}>
          <div style={{background:C.dark,border:`1px solid ${C.border}`,borderRadius:20,padding:"24px 20px",maxWidth:400,width:"100%",maxHeight:"85vh",overflowY:"auto",animation:"fadeIn .2s"}}
            onClick={e=>e.stopPropagation()}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:16}}>
              <div style={{fontFamily:"'Inter',sans-serif",fontSize:26,fontWeight:900,color:C.white}}>
                🔧 Offen in deinen Akten
              </div>
              <button onClick={()=>setShowInfoModal(false)}
                style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1,flexShrink:0}}>✕</button>
            </div>
            {akteItems.length===0?(
              <div style={{textAlign:"center",padding:"30px 0",color:C.muted}}>
                <div style={{fontSize:36,marginBottom:10}}>✓</div>
                <div style={{fontSize:15}}>In deinen Fahrzeugakten ist nichts offen.</div>
              </div>
            ):myVehicles.filter(v=>akteItems.some(i=>i.v.id===v.id)).map(v=>(
              <div key={v.id} style={{marginBottom:14}}>
                <div style={{fontSize:12,fontWeight:700,color:C.muted,letterSpacing:.2,marginBottom:6}}>
                  {[v.hersteller,v.modell].filter(Boolean).join(" ")}{v.kennzeichen?` · ${fmtKz(v.kennzeichen,v.baujahr)}`:""}
                </div>
                {akteItems.filter(i=>i.v.id===v.id).map(item=>(
                  <button key={item.id} onClick={()=>{setShowInfoModal(false); if(item.sec==="dashboard"){ setScreen("app"); setTab("dashboard"); } else openVehicleSection(item.v,item.sec);}}
                    style={{width:"100%",display:"flex",gap:12,alignItems:"center",background:C.card,
                      border:`1px solid ${C.border}`,borderRadius:12,padding:"12px 14px",marginBottom:8,
                      cursor:"pointer",textAlign:"left"}}>
                    <span style={{fontSize:22,flexShrink:0}}>{item.icon}</span>
                    <div style={{flex:1,minWidth:0,fontSize:15,fontWeight:700,color:C.white}}>{item.label}</div>
                    <RedDot title={item.label}/>
                    <span style={{fontSize:18,color:C.muted,flexShrink:0}}>›</span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}

      {showInfoModal==="points"&&(
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.85)",zIndex:600,display:"flex",alignItems:"center",justifyContent:"center",padding:"20px"}}
          onClick={()=>setShowInfoModal(false)}>
          <div style={{background:C.dark,border:`1px solid ${C.border}`,borderRadius:20,padding:"24px 20px",maxWidth:400,width:"100%",maxHeight:"85vh",overflowY:"auto",animation:"fadeIn .2s"}}
            onClick={e=>e.stopPropagation()}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start"}}>
              <div style={{fontFamily:"'Inter',sans-serif",fontSize:26,fontWeight:900,color:C.white,marginBottom:4}}>
                🏆 Das PCN-Punktesystem
              </div>
              <button onClick={()=>setShowInfoModal(false)}
                style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1,flexShrink:0}}>✕</button>
            </div>
            <div style={{fontSize:15,color:C.muted,lineHeight:1.65,marginBottom:16}}>
              Punkte belohnen echtes Club-Leben — Begegnungen, gepflegte Fahrzeuge, Teilnahme.
            </div>

            {/* Kurs-Box */}
            <div style={{background:`${C.gold}12`,border:`1px solid ${C.gold}33`,borderRadius:12,padding:"14px",marginBottom:18}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:6}}>
                <span style={{fontSize:14,fontWeight:700,color:C.gold,letterSpacing:.2}}>WECHSELKURS</span>
                <span style={{fontSize:12,color:"#666"}}>🏁 die 911 im Kurs</span>
              </div>
              <div style={{fontSize:22,fontWeight:900,color:C.white,fontFamily:"'Inter',sans-serif"}}>
                911 Punkte = 3 €
              </div>
              <div style={{fontSize:13,color:C.muted,marginTop:3}}>
                Dein Stand: {myPoints.toLocaleString("de-DE")} Pkt ≈ <span style={{color:C.gold,fontWeight:700}}>{ptsToEur(myPoints).toFixed(2).replace(".",",")} €</span>
              </div>
            </div>

            {/* Punktequellen nach Priorität */}
            {[
              {group:"👥 Community — am wertvollsten", color:"#5b8fff", items:[
                ["📱","QR-Scan bestätigt","+"+POINTS.qr_scan],
                ["👁","Fremde Akte ansehen","+"+POINTS.view_akte],
              ]},
              {group:"🚗 Fahrzeugpflege", color:C.gold, items:[
                ["🚗","Fahrzeug anlegen","+"+POINTS.vehicle_added],
                ["🎉","...am Tag der Registrierung",`×${POINTS.vehicle_added_registration_bonus_mult}`],
                ["📋","Logbuch-Eintrag","+"+POINTS.logbook],
                ["📸","Foto hochgeladen","+"+POINTS.photo],
              ]},
              {group:"🏁 Aktivität", color:C.red, items:[
                ["🏁","Event bestätigt","+"+POINTS.event_confirmed],
                ["💬","Konversation geführt","+"+POINTS.message],
                ["📰","Club-News gelesen","+"+POINTS.news_read],
              ]},
              {group:"🤝 Treue", color:C.green, items:[
                ["📅","Pro Mitgliedsjahr","+"+POINTS.member_year],
                ["💳","Beitrag bezahlt","+"+POINTS.beitrag_paid],
              ]},
              {group:"🎁 Geschenke des Clubs", color:"#e879f9", items:[
                ["🎂","Geburtstag","+"+POINTS.birthday],
                ["🎉","Runder Geburtstag (= 3 €)","+"+POINTS.birthday_round],
              ]},
            ].map(sec=>(
              <div key={sec.group} style={{marginBottom:14}}>
                <div style={{fontSize:13,fontWeight:800,color:sec.color,letterSpacing:.2,marginBottom:6}}>{sec.group}</div>
                {sec.items.map(([i,l,p])=>(
                  <div key={l} style={{display:"flex",gap:9,padding:"6px 0",borderBottom:`1px solid ${C.border}`,alignItems:"center"}}>
                    <span style={{width:20,textAlign:"center",fontSize:14}}>{i}</span>
                    <span style={{flex:1,color:"#ddd",fontSize:15}}>{l}</span>
                    <span style={{color:C.gold,fontWeight:800,fontSize:15,fontFamily:"'Inter',sans-serif"}}>{p}</span>
                  </div>
                ))}
              </div>
            ))}

            {/* Stufen */}
            <div style={{background:"#ffffff06",borderRadius:12,padding:"14px",marginBottom:14}}>
              <div style={{fontSize:13,fontWeight:800,color:"#aaa",letterSpacing:.2,marginBottom:8}}>🏆 STUFEN</div>
              {TIERS.map(t=>(
                <div key={t.name} style={{display:"flex",justifyContent:"space-between",padding:"5px 0",
                  borderBottom:`1px solid ${C.border}`,alignItems:"center",
                  opacity:myPoints>=t.pts?1:.45}}>
                  <span style={{color:t.color,fontWeight:700,fontSize:15}}>{t.icon} {t.name}</span>
                  <span style={{color:myPoints>=t.pts?C.green:C.muted,fontSize:14,fontWeight:600}}>
                    {myPoints>=t.pts?"✓ erreicht":`ab ${t.pts.toLocaleString("de-DE")} Pkt`}
                  </span>
                </div>
              ))}
            </div>

            {/* Einlösen */}
            <div style={{background:`${C.red}0d`,border:`1px solid ${C.red}33`,borderRadius:12,padding:"14px",marginBottom:16}}>
              <div style={{fontSize:14,fontWeight:800,color:C.red,marginBottom:8}}>🛍️ Wo du einlösen kannst</div>
              {/* Partner-Liste */}
              <div style={{marginBottom:12}}>
                {REDEEM_PARTNERS.map(p=>(
                  <div key={p.name} style={{display:"flex",gap:10,alignItems:"flex-start",padding:"8px 0",borderBottom:`1px solid ${C.border}`}}>
                    <span style={{fontSize:16,flexShrink:0,width:22,textAlign:"center"}}>{p.icon}</span>
                    <div style={{flex:1,minWidth:0}}>
                      <div style={{fontSize:15,fontWeight:700,color:"#ddd"}}>{p.name}</div>
                      <div style={{fontSize:13,color:"#777",lineHeight:1.4}}>{p.desc}</div>
                    </div>
                  </div>
                ))}
              </div>
              {/* Prämien-Beispiele */}
              <div style={{background:"#00000044",borderRadius:8,padding:"10px 11px",marginBottom:10}}>
                <div style={{fontSize:15,color:"#666",fontWeight:700,letterSpacing:.4,marginBottom:7}}>Beispiele</div>
                {[["QR-Sticker",5.9],["Schlüsselanhänger",25],["Porsche Cap",35],["Modellauto 1:43",60]].map(([n,p])=>{
                  const need = eurToPts(p);
                  const have = myPoints>=need;
                  return (
                    <div key={n} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"3px 0"}}>
                      <span style={{fontSize:13,color:have?C.green:"#888"}}>{have?"✓ ":""}{n}</span>
                      <span style={{fontSize:13,color:have?C.green:"#666",fontWeight:700,fontFamily:"'Inter',sans-serif"}}>
                        {need.toLocaleString("de-DE")} Pkt
                      </span>
                    </div>
                  );
                })}
              </div>
              <div style={{color:"#666",fontSize:13,lineHeight:1.6}}>
                Beispielwerte · Die Einlösung wird gerade mit den Partnern abgestimmt.
                Deine Punkte verfallen nicht — sie werden vollständig übertragen.
              </div>
            </div>

            {/* QAR-Awards */}
            <div style={{background:"#5b8fff0d",border:"1px solid #5b8fff33",borderRadius:12,padding:"14px",marginBottom:16}}>
              <div style={{fontSize:14,fontWeight:800,color:"#5b8fff",marginBottom:8}}>🏆 Awards & Aktionen</div>
              <div style={{fontSize:14,color:"#aaa",lineHeight:1.7}}>
                Regelmäßig gibt es besondere Aktionen — <strong style={{color:"#ddd"}}>doppelte Punkte</strong> an
                Eventtagen, Bonuspunkte für die beste Fahrzeugakte des Monats oder für Mitglieder,
                die neue Enthusiasten in den Club holen.
                <br/><br/>
                <span style={{color:"#666",fontSize:13}}>Aktionen werden im News-Feed angekündigt.</span>
              </div>
            </div>

            <button className="btn" style={{width:"100%",padding:"14px",fontSize:15}}
              onClick={()=>setShowInfoModal(false)}>Verstanden ✓</button>
          </div>
        </div>
      )}

      {/* ── PROFILE EDIT SHEET ── */}
      {showEditProfile&&(
        <div className="overlay" style={{zIndex:500}} onClick={e=>{if(e.target===e.currentTarget)setShowEditProfile(false);}}>
          <div className="sheet">
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:4}}>
              <div style={{fontFamily:"'Inter',sans-serif",fontSize:22,fontWeight:800,color:C.white}}>✏️ Profil bearbeiten</div>
              <button onClick={()=>setShowEditProfile(false)}
                style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1,flexShrink:0}}>✕</button>
            </div>
            <div style={{fontSize:13,color:C.muted,marginBottom:16}}>Deine persönlichen Angaben</div>

            {/* ── Profilbild ── */}
            <div style={{display:"flex",alignItems:"center",gap:16,marginBottom:18,padding:"14px",background:C.card,borderRadius:12,border:`1px solid ${C.border}`}}>
              <div style={{width:72,height:72,borderRadius:"50%",overflow:"hidden",background:C.red,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,position:"relative"}}>
                {profileForm.avatar
                  ?<img src={profileForm.avatar} alt="" style={{width:"100%",height:"100%",objectFit:"cover"}}/>
                  :<span style={{fontSize:28,fontWeight:900,color:"#fff",fontFamily:"'Inter',sans-serif"}}>{(profileForm.name||me?.name||"?")[0]?.toUpperCase()}</span>
                }
              </div>
              <div style={{flex:1}}>
                <div style={{fontSize:15,fontWeight:700,color:C.white,marginBottom:6}}>Profilbild</div>
                <div style={{display:"flex",gap:8}}>
                  <label style={{background:C.red,borderRadius:8,padding:"8px 14px",color:"#fff",fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:"'Inter',sans-serif"}}>
                    <input type="file" accept="image/*" style={{display:"none"}}
                      onChange={e=>{
                        const file=e.target.files[0]; if(!file) return;
                        setProfileImgUploading(true);
                        const reader=new FileReader();
                        reader.onload=ev=>{
                          const img=new Image();
                          img.onload=()=>{
                            const SIZE=200;
                            const canvas=document.createElement("canvas");
                            const scale=Math.min(1,SIZE/img.width,SIZE/img.height);
                            canvas.width=Math.round(img.width*scale);
                            canvas.height=Math.round(img.height*scale);
                            canvas.getContext("2d").drawImage(img,0,0,canvas.width,canvas.height);
                            setProfileForm(p=>({...p,avatar:canvas.toDataURL("image/jpeg",0.8)}));
                            setProfileImgUploading(false);
                          };
                          img.src=ev.target.result;
                        };
                        reader.readAsDataURL(file);
                      }}/>
                    {profileImgUploading?"⏳ Lädt…":"📷 Foto wählen"}
                  </label>
                  {profileForm.avatar&&(
                    <button onClick={()=>setProfileForm(p=>({...p,avatar:""}))}
                      style={{background:"none",border:`1px solid ${C.border}`,borderRadius:8,padding:"8px 12px",color:C.muted,cursor:"pointer",fontSize:14,fontFamily:"'Inter',sans-serif"}}>
                      Entfernen
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div style={{marginBottom:16}}>
              <div style={{fontSize:18,fontWeight:800,color:C.white,letterSpacing:.2,paddingBottom:8,borderBottom:`1px solid ${C.gold}66`,marginBottom:16,lineHeight:1.3,display:"block"}}>Persönlich</div>
              <input className="inp" placeholder="Name *" value={profileForm.name||""}
                onChange={e=>setProfileForm(p=>({...p,name:e.target.value}))} style={{marginBottom:8}}/>
              <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:9,padding:"12px 14px",marginBottom:8,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                <span style={{fontSize:14,color:C.muted}}>{me?.email}</span>
                <span style={{fontSize:12,color:"#444"}}>E-Mail (nicht änderbar)</span>
              </div>
              <input className="inp" placeholder="Telefon (optional)" type="tel" value={profileForm.phone||""}
                onChange={e=>setProfileForm(p=>({...p,phone:e.target.value}))} style={{marginBottom:8}}/>
              <input className="inp" placeholder="Wohnort (z.B. Koblenz)" value={profileForm.city||""}
                onChange={e=>setProfileForm(p=>({...p,city:e.target.value}))} style={{marginBottom:8}}/>
              {/* Geburtstag — für Club-Glückwünsche */}
              <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:9,padding:"10px 14px",marginBottom:8}}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:6}}>
                  <span style={{fontSize:14,color:"#aaa",fontWeight:600}}>🎂 Geburtstag</span>
                  <span style={{fontSize:9,color:"#555"}}>optional</span>
                </div>
                <input type="date" value={profileForm.geburtstag||""}
                  max={new Date().toISOString().slice(0,10)}
                  onChange={e=>setProfileForm(p=>({...p,geburtstag:e.target.value}))}
                  style={{width:"100%",background:"#1a1a1a",border:`1px solid ${C.border}`,borderRadius:7,
                    padding:"9px 11px",color:C.white,fontSize:14,fontFamily:"'Inter',sans-serif",outline:"none"}}/>
                <div style={{fontSize:12,color:"#555",marginTop:5,lineHeight:1.5}}>
                  Nur für den Vorstand sichtbar — damit der Club dir gratulieren kann. Wird nicht öffentlich angezeigt.
                </div>
              </div>
              <textarea className="inp" placeholder="Kurzbeschreibung (optional, z.B. Porsche-Fan seit 2010, Nordschleife-Enthusiast)"
                rows={2} value={profileForm.bio||""} onChange={e=>setProfileForm(p=>({...p,bio:e.target.value}))}
                style={{resize:"none",fontFamily:"'Inter',sans-serif"}}/>

              {/* ── Passwort ändern ── */}
              <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:9,padding:"12px 14px",marginTop:8}}>
                <button onClick={()=>setShowPwChange(p=>!p)}
                  style={{background:"none",border:"none",width:"100%",display:"flex",
                    justifyContent:"space-between",alignItems:"center",cursor:"pointer",padding:0,
                    fontFamily:"'Inter',sans-serif"}}>
                  <span style={{fontSize:15,color:"#aaa",fontWeight:600}}>🔒 Passwort ändern</span>
                  <span style={{fontSize:14,color:C.muted,transform:showPwChange?"rotate(90deg)":"none",
                    transition:"transform .2s"}}>›</span>
                </button>
                {showPwChange&&(
                  <div style={{marginTop:12}}>
                    <input className="inp" type="password" placeholder="Neues Passwort (mind. 6 Zeichen)"
                      value={pwNew} onChange={e=>setPwNew(e.target.value)}
                      style={{marginBottom:8,fontSize:16}}/>
                    <input className="inp" type="password" placeholder="Neues Passwort wiederholen"
                      value={pwConfirm} onChange={e=>setPwConfirm(e.target.value)}
                      style={{marginBottom:10,fontSize:16,
                        borderColor: pwConfirm&&pwNew!==pwConfirm ? "#ef4444" : undefined}}/>
                    {pwConfirm&&pwNew!==pwConfirm&&(
                      <div style={{fontSize:13,color:"#ef4444",marginBottom:8}}>Passwörter stimmen nicht überein</div>
                    )}
                    <button className="btn" disabled={pwNew.length<6||pwNew!==pwConfirm||pwSaving}
                      onClick={changePassword}
                      style={{width:"100%",fontSize:14,
                        opacity:(pwNew.length>=6&&pwNew===pwConfirm&&!pwSaving)?1:.4}}>
                      {pwSaving?"Speichert…":"Passwort speichern"}
                    </button>
                  </div>
                )}
              </div>

              {/* ── Zur Verwaltungs-Console — nur sichtbar für Vorstandsmitglieder ──
                   Führt zur separaten Console-Anmeldung; der Admin-Code muss dort
                   weiterhin eingegeben werden (bewusste Sicherheitsentscheidung,
                   kein Ein-Klick-Bypass). Reine Komfort-Abkürzung statt die
                   Console-URL manuell aufrufen zu müssen. ── */}
              {me?.isAdmin&&(
                <a href="/pcn/admin.html" target="_blank" rel="noopener"
                  style={{display:"flex",alignItems:"center",justifyContent:"space-between",
                    background:`${C.gold}14`,border:`1px solid ${C.gold}44`,borderRadius:9,
                    padding:"13px 14px",marginTop:10,textDecoration:"none"}}>
                  <span style={{fontSize:15,color:C.gold,fontWeight:700}}>⚙️ Zur Verwaltungs-Console</span>
                  <span style={{fontSize:14,color:C.gold}}>↗</span>
                </a>
              )}
            </div>

            <div style={{marginBottom:18}}>
              <div style={{fontSize:18,fontWeight:800,color:C.white,letterSpacing:.2,paddingBottom:8,borderBottom:`1px solid ${C.gold}66`,marginBottom:16,lineHeight:1.3,display:"block"}}>Benachrichtigungen</div>
              {[
                ["notifications_events","🏁  Event-Erinnerungen","Neue Events und Anmeldungsbestätigungen"],
                ["notifications_messages","💬  Neue Nachrichten","Eingehende Nachrichten im Chat"],
              ].map(([key,label,sub])=>(
                <div key={key} style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"11px 0",borderBottom:`1px solid ${C.border}`}}>
                  <div>
                    <div style={{fontSize:15,color:C.white}}>{label}</div>
                    <div style={{fontSize:12,color:C.muted,marginTop:2}}>{sub}</div>
                  </div>
                  <button className={`tog ${profileForm[key]?"on":"off"}`}
                    onClick={()=>setProfileForm(p=>({...p,[key]:!p[key]}))}/>
                </div>
              ))}
            </div>

            <div style={{display:"flex",gap:8}}>
              <button className="btn ghost" style={{flex:1}} onClick={()=>setShowEditProfile(false)}>Abbrechen</button>
              <button className="btn" style={{flex:1}} onClick={saveProfile}>Speichern ✓</button>
            </div>
          </div>
        </div>
      )}

      {/* Add Vehicle Sheet */}
      {showAddV&&(
        <div className="overlay" onClick={e=>{if(e.target===e.currentTarget){setShowAddV(false);setAnalyzeResult(null);setAnalyzing(false);setAnalyzeHiRes(null);}}}>
          <div className="sheet">
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:4}}>
              <div style={{fontFamily:"'Inter',sans-serif",fontSize:22,fontWeight:800,color:C.white}}>Fahrzeug hinzufügen</div>
              <button onClick={()=>{setShowAddV(false);setAnalyzeResult(null);setAnalyzing(false);setAnalyzeHiRes(null);}}
                style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1,flexShrink:0}}>✕</button>
            </div>

            {/* ── Fortschrittsanzeige: Auto nähert sich der Flagge, je vollständiger
                 das Formular ausgefüllt ist — dieselbe Optik wie beim Splash-Screen. ── */}
            {(()=>{
              const fields = ["hersteller","modell","baujahr","kennzeichen","farbe","kraftstoff","getriebe"];
              const filledFields = fields.filter(f=>addVForm[f]&&String(addVForm[f]).trim()).length;
              const hasPhoto = (addVForm.images||[]).length>0;
              const totalSteps = fields.length+1; // Felder + Foto
              const doneSteps = filledFields + (hasPhoto?1:0);
              const pct = Math.round((doneSteps/totalSteps)*100);
              return (
                <div style={{marginBottom:16}}>
                  <div style={{position:"relative",height:22,marginBottom:4}}>
                    <div style={{position:"absolute",bottom:4,left:0,right:0,height:2,background:C.border,borderRadius:99}}/>
                    <div style={{position:"absolute",bottom:2,left:`calc(${pct}% - 10px)`,fontSize:16,
                      transform:"scaleX(-1)",transition:"left .3s ease"}}>🚗</div>
                    <div style={{position:"absolute",bottom:2,right:0,fontSize:14}}>🏁</div>
                  </div>
                  <div style={{fontSize:13,color:C.muted,textAlign:"right"}}>
                    {doneSteps}/{totalSteps} ausgefüllt
                  </div>
                </div>
              );
            })()}

            {/* ── Fahrzeugschein scannen — der schnelle Weg ── */}
            {!(addVForm.modell||addVForm.kennzeichen)&&(
              <div style={{marginTop:10,marginBottom:14}}>
                <button onClick={()=>{setScheinOpen(true);setScheinResult(null);}}
                  style={{width:"100%",background:`linear-gradient(135deg, ${C.gold}22, ${C.gold}0a)`,
                    border:`1.5px solid ${C.gold}55`,borderRadius:12,padding:"14px",cursor:"pointer",
                    display:"flex",gap:12,alignItems:"center",fontFamily:"'Inter',sans-serif",textAlign:"left"}}>
                  <span style={{fontSize:26,flexShrink:0}}>📄</span>
                  <div style={{flex:1}}>
                    <div style={{fontSize:16,fontWeight:800,color:C.gold,marginBottom:1}}>
                      Fahrzeugschein scannen
                    </div>
                    <div style={{fontSize:13,color:"#999",lineHeight:1.4}}>
                      Modell, Baujahr, Kennzeichen und FIN in Sekunden — statt abtippen
                    </div>
                  </div>
                  <span style={{fontSize:16,color:C.gold,flexShrink:0}}>→</span>
                </button>
                <div style={{textAlign:"center",fontSize:12,color:"#555",marginTop:8}}>
                  oder unten manuell eintragen
                </div>
              </div>
            )}
            {(addVForm.modell||addVForm.kennzeichen)&&<div style={{marginBottom:12}}/>}

            {/* Multi-photo upload */}
            <div style={{marginBottom:10}}>
              <div style={{display:"flex",gap:6,overflowX:"auto",marginBottom:6,
                maskImage:(addVForm.images||[]).length>4?"linear-gradient(90deg,#000 88%,transparent)":"none",
                WebkitMaskImage:(addVForm.images||[]).length>4?"linear-gradient(90deg,#000 88%,transparent)":"none"}}>
                {(addVForm.images||[]).map((img,i)=>(
                  <div key={i} style={{position:"relative",flexShrink:0}}>
                    <img src={img} alt="" style={{width:70,height:70,objectFit:"cover",borderRadius:8,border:`2px solid ${C.border}`}}/>
                    <button onClick={()=>setAddVForm(p=>({...p,images:p.images.filter((_,j)=>j!==i)}))}
                      style={{position:"absolute",top:2,right:2,background:"rgba(0,0,0,.7)",border:"none",color:"#fff",fontSize:12,width:18,height:18,borderRadius:"50%",cursor:"pointer"}}>✕</button>
                  </div>
                ))}
                <label style={{width:70,height:70,background:C.card,border:`1px dashed ${C.border}`,borderRadius:8,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",cursor:"pointer",flexShrink:0,gap:2}}>
                  <input type="file" accept="image/*" style={{display:"none"}}
                    onChange={e=>handleImageUpload(
                      e.target.files[0],
                      url=>setAddVForm(p=>{
                        const imgs=[...(p.images||[]),url];
                        if(imgs.length===1 && (window.PCN_CONFIG||{}).aiProxyUrl) setTimeout(()=>analyzeVehiclePhoto(url), 150);
                        return {...p,images:imgs};
                      }),
                      hi=>setAnalyzeHiRes(hi)   // hochauflösende Version für die Erkennung
                    )}/>
                  <span style={{fontSize:20}}>📷</span>
                  <span style={{fontSize:9,color:C.muted}}>Foto</span>
                </label>
              </div>
              <div style={{fontSize:13,color:C.muted}}>Mehrere Fotos möglich — erstes Foto = Titelbild</div>
            </div>

            {/* ── KI-Analyse läuft ── */}
            {analyzing&&(
              <div style={{background:`${C.gold}12`,border:`1px solid ${C.gold}33`,borderRadius:10,
                padding:"12px 14px",marginBottom:10,display:"flex",gap:10,alignItems:"center"}}>
                <div style={{width:16,height:16,border:`2px solid ${C.gold}44`,borderTopColor:C.gold,
                  borderRadius:"50%",animation:"spin .7s linear infinite",flexShrink:0}}/>
                <div style={{fontSize:15,color:C.gold,fontWeight:600}}>Foto wird analysiert…</div>
              </div>
            )}

            {/* ── Analyse: noch nicht verfügbar ── */}
            {analyzeResult&&analyzeResult.notConfigured&&(
              <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:10,
                padding:"12px 14px",marginBottom:10,display:"flex",gap:9,alignItems:"flex-start"}}>
                <span style={{fontSize:14,flexShrink:0}}>🔧</span>
                <div style={{flex:1}}>
                  <div style={{fontSize:14,color:"#999",fontWeight:600,marginBottom:2}}>Fotoerkennung noch nicht aktiv</div>
                  <div style={{fontSize:13,color:"#666",lineHeight:1.5}}>Wird gerade eingerichtet — bitte Felder manuell ausfüllen.</div>
                </div>
                <button onClick={()=>setAnalyzeResult(null)}
                  style={{background:"none",border:"none",color:"#555",fontSize:14,cursor:"pointer",padding:0}}>✕</button>
              </div>
            )}

            {/* ── Analyse: nichts erkannt oder Fehler ── */}
            {analyzeResult&&(analyzeResult.empty||analyzeResult.failed)&&!analyzing&&(
              <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:10,
                padding:"12px 14px",marginBottom:10}}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:8}}>
                  <div style={{flex:1}}>
                    <div style={{fontSize:15,color:"#aaa",fontWeight:600,marginBottom:3}}>
                      {analyzeResult.failed?"Analyse nicht möglich":"Nichts sicher erkannt"}
                    </div>
                    <div style={{fontSize:13,color:"#666",lineHeight:1.5}}>
                      Bitte manuell eintragen. Tipp: Seitenansicht bei Tageslicht, Kennzeichen frontal.
                    </div>
                  </div>
                  <button onClick={()=>setAnalyzeResult(null)}
                    style={{background:"none",border:"none",color:"#555",fontSize:15,cursor:"pointer",padding:0,lineHeight:1}}>✕</button>
                </div>
                {(addVForm.images||[]).length>0&&(
                  <button onClick={()=>analyzeVehiclePhoto(addVForm.images[0])}
                    style={{width:"100%",marginTop:9,background:"transparent",border:`1px solid ${C.border}`,
                      borderRadius:7,padding:"8px",color:"#888",fontSize:14,fontWeight:600,cursor:"pointer",
                      fontFamily:"'Inter',sans-serif"}}>
                    ↻ Nochmal versuchen
                  </button>
                )}
              </div>
            )}

            {/* ── KI-Analyse Ergebnis ── */}
            {analyzeResult&&Object.keys(analyzeResult.fields||{}).length>0&&(
              <div style={{background:`${C.gold}10`,border:`1px solid ${C.gold}44`,borderRadius:10,
                padding:"13px 14px",marginBottom:10}}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:9}}>
                  <div style={{display:"flex",gap:6,alignItems:"center"}}>
                    <span style={{fontSize:16,fontWeight:800,color:C.gold,letterSpacing:.15}}>✨ Aus dem Foto erkannt</span>
                    <span style={{fontSize:8,fontWeight:800,letterSpacing:.2,color:"#0a0a0a",
                      background:C.gold,padding:"1px 5px",borderRadius:3}}>BETA</span>
                  </div>
                  <button onClick={()=>setAnalyzeResult(null)}
                    style={{background:"none",border:"none",color:"#666",fontSize:16,cursor:"pointer",padding:0,lineHeight:1}}>✕</button>
                </div>
                {Object.entries(analyzeResult.fields).map(([k,v])=>{
                  const labels={hersteller:"Hersteller",modell:"Modell",baujahr:"Baujahr",
                    farbe:"Farbe",kennzeichen:"Kennzeichen",kraftstoff:"Kraftstoff"};
                  const conf=analyzeResult.confidence?.[k];
                  return (
                    <div key={k} style={{display:"flex",justifyContent:"space-between",alignItems:"center",
                      padding:"5px 0",borderBottom:`1px solid ${C.border}`}}>
                      <span style={{fontSize:14,color:C.muted}}>{labels[k]||k}</span>
                      <div style={{display:"flex",gap:7,alignItems:"center"}}>
                        <span style={{fontSize:15,color:C.white,fontWeight:600}}>{v}</span>
                        {conf!=null&&(
                          <span style={{fontSize:9,fontWeight:700,padding:"1px 5px",borderRadius:4,
                            background:conf>=80?`${C.green}22`:conf>=50?`${C.gold}22`:"#66666622",
                            color:conf>=80?C.green:conf>=50?C.gold:"#888"}}>
                            {conf}%
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
                {analyzeResult.hinweis&&(
                  <div style={{fontSize:13,color:"#888",marginTop:8,lineHeight:1.5}}>ℹ️ {analyzeResult.hinweis}</div>
                )}
                <button onClick={applyAnalysis}
                  style={{width:"100%",marginTop:11,background:C.gold,border:"none",borderRadius:8,
                    padding:"10px",color:"#0a0a0a",fontSize:15,fontWeight:800,cursor:"pointer",
                    fontFamily:"'Inter',sans-serif"}}>
                  Übernehmen &amp; prüfen ✓
                </button>
                <div style={{fontSize:12,color:"#555",textAlign:"center",marginTop:6,lineHeight:1.4}}>
                  Vorschlag der KI — bitte immer kontrollieren
                </div>
              </div>
            )}
            {[["Modell *","modell","Cayman GT4"],["Kennzeichen *","kennzeichen","AW-PC 718"],["Baujahr","baujahr","2023"],["Farbe","farbe","Pythongrün"]].map(([ph,key,ex])=>(
              <input key={key} className="inp" placeholder={`${ph} (z.B. ${ex})`} style={{marginBottom:8}}
                value={addVForm[key]||""} onChange={e=>setAddVForm(p=>({...p,[key]:e.target.value}))}/>
            ))}
            <select className="inp" value={addVForm.kraftstoff} onChange={e=>setAddVForm(p=>({...p,kraftstoff:e.target.value}))} style={{marginBottom:10}}>
              {["Benzin","Diesel","Elektro","Hybrid"].map(k=><option key={k}>{k}</option>)}
            </select>
            <select className="inp" value={addVForm.getriebe||"PDK"} onChange={e=>setAddVForm(p=>({...p,getriebe:e.target.value}))} style={{marginBottom:8}}>
              {["PDK","7-Gang PDK","6-Gang manuell","8-Gang Automatik","Stufenlos"].map(k=><option key={k}>{k}</option>)}
            </select>
            <input className="inp" placeholder="Telefon (optional, für Direktanruf)" type="tel"
              value={addVForm.phone||""} onChange={e=>setAddVForm(p=>({...p,phone:e.target.value}))}
              style={{marginBottom:6}}/>
            <div style={{fontSize:12,color:C.muted,marginBottom:14}}>🔒 Standardmäßig privat — Sichtbarkeit in QR-Einstellungen</div>
            <button className="btn" style={{width:"100%"}} onClick={addVehicle}>Hinzufügen ✓</button>
          </div>
        </div>
      )}

      {/* Add Reminder Sheet */}
      {showAddRem&&(
        <div className="overlay" onClick={e=>{if(e.target===e.currentTarget)setShowAddRem(false);}}>
          <div className="sheet">
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:4}}>
              <div style={{fontFamily:"'Inter',sans-serif",fontSize:24,fontWeight:800,color:C.white}}>🔔 Erinnerung</div>
              <button onClick={()=>setShowAddRem(false)}
                style={{background:"none",border:"none",color:"#666",fontSize:20,cursor:"pointer",padding:"0 2px",lineHeight:1,flexShrink:0}}>✕</button>
            </div>
            <div style={{fontSize:14,color:C.muted,marginBottom:14}}>Neue Aufgabe oder Termin anlegen</div>

            {/* Quick presets */}
            <div style={{fontSize:17,fontWeight:800,color:C.muted,letterSpacing:.4,marginBottom:8}}>Schnellauswahl</div>
            <div style={{display:"flex",gap:6,flexWrap:"wrap",marginBottom:14}}>
              {[["🔧","TÜV vereinbaren"],["🛢️","Ölwechsel"],["🏎️","Reifenwechsel"],["📋","Inspektion"],["🏁","Event vorbereiten"]].map(([icon,label])=>(
                <button key={label} onClick={()=>setRemForm(p=>({...p,title:label}))}
                  style={{background:remForm.title===label?C.blue:C.card,border:`1px solid ${remForm.title===label?C.blue:C.border}`,
                    borderRadius:8,padding:"8px 10px",color:remForm.title===label?"#fff":C.muted,
                    cursor:"pointer",fontSize:14,fontFamily:"'Inter',sans-serif",display:"flex",gap:4,alignItems:"center"}}>
                  <span>{icon}</span><span>{label}</span>
                </button>
              ))}
            </div>

            <input className="inp" placeholder="Eigener Titel..." style={{marginBottom:10}} value={remForm.title} onChange={e=>setRemForm(p=>({...p,title:e.target.value}))}/>
            <div style={{fontSize:13,color:C.muted,marginBottom:6}}>Fälligkeitsdatum *</div>
            <input className="inp" type="date" style={{marginBottom:10}} value={remForm.date} onChange={e=>setRemForm(p=>({...p,date:e.target.value}))}/>
            <div style={{fontSize:13,color:C.muted,marginBottom:6}}>Fahrzeug (optional)</div>
            <select className="inp" style={{marginBottom:16}} value={remForm.vehicleId} onChange={e=>setRemForm(p=>({...p,vehicleId:e.target.value}))}>
              <option value="">Kein Fahrzeug</option>
              {myVehicles.map(v=><option key={v.id} value={v.id}>{v.hersteller} {v.modell}</option>)}
            </select>
            <button className="btn" style={{width:"100%",padding:"14px",fontSize:15}} onClick={async()=>{
              if(!remForm.title.trim()){toast_("Titel angeben","err");return;}
              if(!remForm.date){toast_("Datum angeben","err");return;}
              const newR = {
                id: "R"+Date.now(),
                title: remForm.title.trim(),
                date: remForm.date,
                vehicleId: remForm.vehicleId||null,
                done: false,
              };
              // Try to persist to DB — but always update local state regardless
              try {
                const DB=window.PCN_DB;
                if(DB){
                  const {data,error}=await DB.reminders.save(me.id, {...newR, vehicle_id:newR.vehicleId, user_id:me.id});
                  if(data && data.id) {
                    const saved={...data, vehicleId:data.vehicle_id||newR.vehicleId};
                    setReminders(prev=>[...prev,saved]);
                  } else {
                    setReminders(prev=>[...prev,newR]);
                  }
                } else {
                  setReminders(prev=>[...prev,newR]);
                }
              } catch(e) {
                console.warn("Reminder save error:",e);
                setReminders(prev=>[...prev,newR]); // still add locally
              }
              setShowAddRem(false);
              setRemForm({vehicleId:"",title:"",date:""});
              toast_("Erinnerung gespeichert ✓");
            }}>Speichern ✓</button>
          </div>
        </div>
      )}

      {renderWantedSheet()}
      {renderTabBar()}
    </div>
  );
}

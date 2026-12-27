/** Printable diagnostic report (HTML). Print → Save as PDF works on iPad. */
import { EVIDENCE_LABEL, type Claim } from './evidence';
import { formatValue, JUDGEMENT_LABEL, KIND_LABEL, pointLabel, POWER_LABEL } from './measurements';
import type { Investigation } from './diagnose';
import type { RepairCase } from './repair-case';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const claims = (list: Claim[]) => list.length
  ? `<table><tr><th>Evidence</th><th>Statement</th><th>Basis</th></tr>${list.map(c => `<tr><td class="ev">${EVIDENCE_LABEL[c.evidence]}</td><td>${esc(c.statement)}</td><td>${esc(c.basis)}</td></tr>`).join('')}</table>`
  : '<p>None recorded.</p>';

export function buildReport(c: RepairCase, invs: Investigation[], limits: string[]): string {
  const rows: [string, string | null][] = [
    ['Case', c.id], ['Ticket', c.ticket], ['Device', [c.family, c.model].filter(x => x && x !== 'unknown').join(' ') || null],
    ['Board number', c.boardId], ['Revision', c.revision], ['Technician', c.technician],
  ];
  const next = invs.map(i => i.next && { ...i.next, net: i.net }).filter(x => !!x);
  const own: Claim[] = c.claims.map(k => ({ id: k.id, statement: k.statement, evidence: k.evidence, basis: k.basis }));
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(c.ticket ?? c.id)} diagnostic report</title>
<style>body{font:13px/1.5 -apple-system,"Segoe UI",sans-serif;color:#16202a;margin:24px auto;max-width:900px;padding:0 16px}h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:22px 0 6px;border-bottom:1px solid #c9d2da;padding-bottom:3px}table{border-collapse:collapse;width:100%}th,td{text-align:left;vertical-align:top;border-bottom:1px solid #dde3e8;padding:5px 8px 5px 0}th{font-weight:600}.ev{white-space:nowrap;font-weight:600;font-size:11px}tr{break-inside:avoid}</style>
<h1>Diagnostic report</h1><p>iRepairLab · ${esc(new Date().toLocaleString('en-PH', { timeZone: 'Asia/Manila' }))} (Manila)</p>
<table>${rows.filter(r => r[1]).map(([k, v]) => `<tr><th>${k}</th><td>${esc(v)}</td></tr>`).join('')}</table>
<h2>1. Reported fault</h2><p>${esc(c.symptom || 'Not recorded.')}</p>
<h2>2. Sources</h2><p>${c.board ? `${esc(c.board.fileName)} (${esc(c.board.format)})${c.board.sha256 ? `<br>SHA-256 ${esc(c.board.sha256)}` : ''}` : 'No board file used.'}</p>${limits.length ? `<ul>${limits.map(l => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}
<h2>3. Readings taken</h2>${c.measurements.length ? `<table><tr><th>Time (UTC)</th><th>Point</th><th>Mode</th><th>Reading</th><th>Power state</th><th>Ground / setup</th><th>Reference</th></tr>${c.measurements.map(m => `<tr><td>${esc(m.at.slice(0, 16).replace('T', ' '))}</td><td>${esc(pointLabel(m))}</td><td>${KIND_LABEL[m.kind]}</td><td>${esc(m.kind === 'waveform' || m.kind === 'visual' ? m.reading.raw : formatValue(m.reading.value, m.reading.open, m.kind))}${m.judgement ? `<br>Judged: ${JUDGEMENT_LABEL[m.judgement]}` : ''}${m.note ? `<br>${esc(m.note)}` : ''}</td><td>${POWER_LABEL[m.powerState]}</td><td>${esc([m.groundReference, m.setup].filter(Boolean).join('; ') || '—')}</td><td>${m.reference ? `${esc(m.reference.raw)}<br>${esc(m.reference.source)}` : 'None given'}</td></tr>`).join('')}</table>` : '<p>No readings recorded.</p>'}
<h2>4. Circuit facts</h2>${claims(invs.flatMap(i => i.facts.filter(f => !f.id.startsWith('m:'))))}
<h2>5. Findings</h2>${claims(invs.flatMap(i => i.findings))}
<h2>6. Hypotheses, not verdicts</h2>${claims(invs.flatMap(i => i.hypotheses))}
<h2>7. Technician notes</h2>${claims(own)}
<h2>8. Recommended next test</h2>${next.length ? next.map(n => `<p><b>${esc(n.net)}:</b> ${esc(n.purpose)}<br>Probe ${esc(n.probe.refdes)}.${esc(n.probe.pin)} (${esc(n.probe.net)}), ground at ${n.ground ? `${esc(n.ground.refdes)}.${esc(n.ground.pin)}` : 'not identified'}. ${esc(n.meterMode)}. ${POWER_LABEL[n.powerState]}.<br>Expected: ${n.reference ? `${esc(n.reference.raw)} (${esc(n.reference.source)})` : 'reference not provided'}.</p><ul>${n.interpretation.concat(n.safety).map(x => `<li>${esc(x)}</li>`).join('')}</ul>`).join('') : '<p>None.</p>'}
<h2>9. Not known</h2>${claims(invs.flatMap(i => i.unknowns).filter((u, i, a) => a.findIndex(x => x.statement === u.statement) === i))}
<h2>10. Conclusion</h2><p>${esc(c.conclusion || 'No conclusion recorded.')}</p></html>`;
}

/**
 * Diagnose panel (iRepairLab BV). Runs in the lite config, on the dev server
 * and on the built bundle. The board is a synthetic XZZ file, so this proves
 * the pipeline and the UI, not support for a real board.
 */
import { test, expect, type Page } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'path';
import { fileURLToPath } from 'url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const XZZ = path.resolve(dir, '../../../../tests/fixtures/synthetic_documented_xor.pcb');
const BVR = path.resolve(dir, '../public/samples/test-board.bvr');
const SHOTS = process.env.SHOTS;

const id = (p: Page, t: string) => p.getByTestId(t);
const tab = async (p: Page, t: string) => {
  if (await id(p, 'dx-full').getByText('Show all tools').isVisible()) await id(p, 'dx-full').click();
  if (!await id(p, `dx-tab-${t}`).isVisible()) await id(p, 'dx-more').click();
  await id(p, `dx-tab-${t}`).click();
};

async function open(page: Page, query = '') {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(query || '.');
  await page.waitForLoadState('networkidle');
  await id(page, 'file-input').setInputFiles(XZZ);
  await expect.poll(async () => (await id(page, 'statusbar').textContent()) ?? '', { timeout: 15000 }).toContain('Components:');
  if (!await id(page, 'diagnose-panel').isVisible()) await page.locator('[data-sidebar-tab="diagnose"]').first().click();
  await expect(id(page, 'diagnose-panel')).toBeVisible();
  return errors;
}
async function pick(page: Page, what: string) {
  await id(page, 'dx-find').fill(what);
  await id(page, 'dx-find').press('Enter');
}
async function record(page: Page, reading: string, judgement = '') {
  await id(page, 'dx-safe').check();
  await id(page, 'dx-reading').fill(reading);
  if (judgement) await id(page, `dx-judge-${judgement}`).click();
  await id(page, 'dx-save').click();
}

for (const [name, viewport, touch] of [['desktop', { width: 1366, height: 860 }, false], ['ipad-landscape', { width: 1180, height: 820 }, true], ['ipad-portrait', { width: 820, height: 1180 }, true]] as const) {
  test.describe(name, () => {
    test.use({ viewport, hasTouch: touch });
    test('inspect, trace, test, record, report', async ({ page }) => {
      const errors = await open(page);
      await tab(page, 'inspect');
      await pick(page, 'C1');
      await expect(id(page, 'dx-component')).toContainText('10uF');
      await id(page, 'dx-component').getByRole('button', { name: 'PP_VDD_MAIN' }).click();
      await expect(id(page, 'dx-net')).toContainText('4 pins on 4 components');
      await expect(id(page, 'dx-net')).toContainText('main supply');

      await tab(page, 'trace');
      await expect(id(page, 'dx-graph')).toContainText('L1');
      await id(page, 'dx-path-to').fill('pp_batt_vcc');
      await expect(id(page, 'dx-path')).toContainText('L1');
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-trace.png` });

      await tab(page, 'assist');
      await expect(id(page, 'dx-next')).toContainText('0.412 (diode reading stored in the board file)');
      await id(page, 'dx-take').click();
      await expect(id(page, 'dx-point')).toContainText('PP_VDD_MAIN');
      // Not ticked for the technician, and nothing is saved without it.
      await expect(id(page, 'dx-safe')).not.toBeChecked();
      await id(page, 'dx-reading').fill('0.02');
      await id(page, 'dx-save').click();
      await expect(id(page, 'dx-problems')).toBeVisible();
      await expect(id(page, 'dx-readings')).toHaveCount(0);
      await record(page, '0.02');
      await expect(id(page, 'dx-readings')).toContainText('PP_VDD_MAIN');
      // The next test follows from the reading: confirm in ohms, then the far side of L1.
      await tab(page, 'assist');
      await expect(id(page, 'dx-next')).toContainText('Resistance');
      await id(page, 'dx-take').click();
      await record(page, '0.4');
      await expect(id(page, 'dx-readings').locator('li')).toHaveCount(2);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-measure.png` });

      await tab(page, 'assist');
      await expect(id(page, 'dx-assist')).toContainText('Hypotheses, not verdicts');
      await expect(id(page, 'dx-next')).toContainText('PP_BATT_VCC');
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-assist.png` });

      await tab(page, 'charging');
      await expect(id(page, 'diagnose-panel')).toContainText('No charger with a checked pin map');
      await tab(page, 'cases');
      const [dl] = await Promise.all([page.waitForEvent('download'), id(page, 'dx-report').click()]);
      expect(dl.suggestedFilename()).toMatch(/-report\.html$/);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-cases.png` });

      const panel = await id(page, 'diagnose-panel').evaluate(e => ({ over: e.scrollWidth - e.clientWidth, small: [...e.querySelectorAll('.dx-tabs button, .dx-btn')].filter(b => b.getBoundingClientRect().height < 32).length }));
      expect(panel).toEqual({ over: 0, small: 0 });
      expect(errors).toEqual([]);
    });
  });
}

test('readings survive a reload and never mix with another board', async ({ page }) => {
  await open(page);
  await pick(page, 'C1');
  await tab(page, 'measure');
  await pick(page, 'PP_VDD_MAIN');
  await record(page, '12');
  await expect(id(page, 'dx-done')).toContainText('Saved'); // said only when it is written on the device
  await expect(id(page, 'dx-readings')).toContainText('12');
  await page.reload();
  await open(page);
  await tab(page, 'measure');
  await expect(id(page, 'dx-readings')).toContainText('12');
  await id(page, 'file-input').setInputFiles(BVR);
  await expect(id(page, 'statusbar')).toContainText('BVR1', { timeout: 15000 });
  await pick(page, 'GND');
  await record(page, '5');
  await expect(id(page, 'dx-problems')).toContainText('This case is for synthetic_documented_xor.pcb');
});

test('a damaged file gives an error, not a board', async ({ page }) => {
  await page.goto('.');
  await page.waitForLoadState('networkidle');
  await id(page, 'file-input').setInputFiles({ name: 'broken.pcb', mimeType: 'application/octet-stream', buffer: Buffer.from('XZZPCB V1.0 cut short') });
  await page.waitForTimeout(1500);
  await expect(page.locator('body')).not.toContainText('Components: ');
});

test.use({ actionTimeout: 5000 });

test.describe('ticket link', () => {
  let desk: Server, url = '';
  const seen: { method: string; path: string; auth: string; body: string }[] = [];
  let expired = false;
  let extra: object = {};
  test.beforeAll(async () => {
    desk = createServer((req, res) => {
      let body = '';
      req.on('data', d => { body += d; });
      req.on('end', () => {
        const h = { 'Access-Control-Allow-Origin': req.headers.origin ?? '', 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'GET, PUT', 'Content-Type': 'application/json' };
        if (req.method === 'OPTIONS') { res.writeHead(204, h).end(); return; }
        seen.push({ method: req.method!, path: req.url!, auth: req.headers.authorization ?? '', body });
        if (expired) { res.writeHead(401, h).end('{}'); return; }
        res.writeHead(200, h).end(JSON.stringify(req.method === 'GET'
          ? { ticket: { number: 'IRL-2026-0001', status: 'DIAGNOSING' }, device: { family: 'laptop', model: 'Test 14', board_number: 'TB-1', board_revision: 'A' }, symptom: 'No power', technician: 'Tech A', ...extra }
          : { saved_at: '2026-12-23T00:00:00Z', measurements: JSON.parse(body).case.measurements.length }));
      });
    });
    await new Promise<void>(r => desk.listen(0, '127.0.0.1', r));
    url = `http://127.0.0.1:${(desk.address() as AddressInfo).port}`;
  });
  test.afterAll(() => { desk.close(); });
  test.beforeEach(() => { seen.length = 0; expired = false; extra = {}; });
  const grant = 'g'.repeat(43);

  test('asks first, then reads the ticket and saves the case without the board file', async ({ page }) => {
    await open(page, `./?ticket=IRL-2026-0001#desk=${encodeURIComponent(url)}&grant=${grant}`);
    expect(page.url()).not.toContain(grant);
    expect(seen).toEqual([]);
    await id(page, 'dx-desk-confirm').getByRole('button', { name: 'This is our Service Desk' }).click();
    await expect(id(page, 'dx-bar')).toContainText('IRL-2026-0001');
    await expect(id(page, 'dx-bar')).toContainText(/Linked to|Readings go to the ticket/);
    expect(seen.filter(s => s.method === 'PUT')).toEqual([]);
    await tab(page, 'cases');
    await expect(id(page, 'dx-case').getByLabel('Reported fault')).toHaveValue('No power');
    await tab(page, 'measure');
    await pick(page, 'PP_VDD_MAIN');
    // No button to press: the reading and the judgement go to the ticket.
    await record(page, '0.4', 'short_suspected');
    await expect(id(page, 'dx-readings')).toContainText('PP_VDD_MAIN');
    await expect(id(page, 'dx-bar')).toContainText('Saved on the ticket (1 reading)');
    await expect(id(page, 'dx-sync')).toHaveCount(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/linked-measure.png` });
    const put = seen.find(s => s.method === 'PUT')!;
    expect(put.auth).toBe(`Bearer ${grant}`);
    expect(put.body.length).toBeLessThan(5000);
    expect(put.body).toContain('synthetic_documented_xor.pcb');
    await expect(id(page, 'dx-back')).toHaveAttribute('href', `${url}/#/t/IRL-2026-0001/diagnosis`);
    expect(JSON.parse(put.body).case.irepairlab.measurements[0]).toMatchObject({ judgement: 'short_suspected' });
    // Nothing to compare with: "Not close" asks for a reason, and the old judgement stays.
    const verdict = id(page, 'dx-readings').getByLabel(/^Judgement of/);
    await verdict.selectOption('abnormal');
    await expect(id(page, 'dx-readings')).toContainText('no reference to compare with');
    await expect(verdict).toHaveValue('short_suspected');
    // A failed save says so, keeps the reading, and can be tried again.
    expired = true;
    await verdict.selectOption('open_suspected');
    await expect(id(page, 'dx-bar')).toContainText('expired');
    expired = false;
    seen.length = 0;
    await id(page, 'dx-sync').click();
    await expect(id(page, 'dx-bar')).toContainText('Saved on the ticket');
    expect(JSON.parse(seen[0].body).case.irepairlab.measurements[0].judgement).toBe('open_suspected');
  });
  test('opened from a ticket, it shows one thing to do at a time', async ({ page }) => {
    await page.goto(`./?ticket=IRL-2026-0001#desk=${encodeURIComponent(url)}&grant=${grant}`);
    await page.waitForLoadState('networkidle');
    await expect(id(page, 'dx-desk-confirm')).toBeVisible();
    const buttons = () => page.locator('button:visible').allInnerTexts();
    expect((await buttons()).map(b => b.trim())).toEqual(['This is our Service Desk', 'Do not connect']);
    await id(page, 'dx-desk-confirm').getByRole('button', { name: 'This is our Service Desk' }).click();
    await expect(id(page, 'dx-start')).toContainText('Choose the board file');
    expect((await buttons()).map(b => b.trim())).toEqual(['Choose file', 'Show all tools']);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/simple-1.png` });
    const [picker] = await Promise.all([page.waitForEvent('filechooser'), id(page, 'dx-start').getByRole('button').click()]);
    await picker.setFiles(XZZ);
    await expect(id(page, 'dx-tap')).toContainText('Tap the pin');
    await expect(id(page, 'dx-reading')).toHaveCount(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/simple-2.png` });
    // A finger that lands on the part, not on a pin: its pins are offered.
    await page.setViewportSize({ width: 1180, height: 820 });
    await page.waitForTimeout(800);
    const c = (await page.locator('.board-panel-canvas canvas').first().boundingBox())!;
    await page.mouse.click(c.x + c.width * 0.185, c.y + c.height * 0.58);
    await expect(id(page, 'dx-pins')).toContainText('R1: which pin?');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/simple-pins.png` });
    await id(page, 'dx-pins').getByRole('button', { name: 'PP_VDD_MAIN' }).click();
    await expect(id(page, 'dx-point')).toContainText('PP_VDD_MAIN');
    await expect(id(page, 'dx-pins')).toHaveCount(0);
    await expect(id(page, 'dx-tap')).toHaveCount(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/simple-3.png` });
    const left = (await page.locator('button:visible').evaluateAll(l => l.map(b => b.textContent?.trim() || b.getAttribute('aria-label') || b.getAttribute('title') || b.className)));
    expect(left.length, left.join(' | ')).toBeLessThan(12);
    // Skipping a step says what is missing.
    await id(page, 'dx-judge-normal').click();
    await id(page, 'dx-save').click();
    await expect(id(page, 'dx-problems')).toContainText('disconnected and discharged');
    // OK without a reference needs a note: the field for it opens by itself.
    await expect(id(page, 'dx-note')).toBeHidden();
    await id(page, 'dx-kind').evaluate((e: HTMLSelectElement) => { e.value = 'resistance'; e.dispatchEvent(new Event('change', { bubbles: true })); });
    await id(page, 'dx-safe').check();
    await id(page, 'dx-reading').fill('4.7k');
    await id(page, 'dx-save').click();
    await expect(id(page, 'dx-problems')).toContainText('no reference to compare with');
    await expect(id(page, 'dx-note')).toBeVisible();
    await id(page, 'dx-kind').selectOption('diode_mode');
    await record(page, '0.02', 'short_suspected');
    await expect(id(page, 'dx-done')).toContainText('Saved');
    await expect(id(page, 'dx-bar')).toContainText('Saved on the ticket (1 reading)');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/simple-4.png` });
    await id(page, 'dx-full').click();
    await expect(page.locator('.toolbar')).toBeVisible();
    await expect(id(page, 'dx-tab-assist')).toBeVisible();
    await id(page, 'dx-full').click();
    await expect(page.locator('.toolbar')).toBeHidden();
  });
  test('sends what was left unsent when the ticket is opened again', async ({ page }) => {
    const link = `./?ticket=IRL-2026-0001#desk=${encodeURIComponent(url)}&grant=${grant}`;
    await open(page, link);
    await id(page, 'dx-desk-confirm').getByRole('button', { name: 'This is our Service Desk' }).click();
    await expect(id(page, 'dx-bar')).toContainText(/Linked to|Readings go to the ticket/);
    expired = true;
    await pick(page, 'PP_VDD_MAIN');
    await record(page, '0.4');
    await expect(id(page, 'dx-bar')).toContainText('expired');
    expired = false;
    seen.length = 0;
    await page.reload();
    await expect(id(page, 'dx-bar')).toContainText('Saved on the ticket (1 reading)');
    expect(seen.filter(s => s.method === 'PUT')).toHaveLength(1);
  });
  test('shows how far a reading is from the board file, and leaves the judgement to the technician', async ({ page }) => {
    await open(page);
    await tab(page, 'inspect');
    await pick(page, 'C1');
    await id(page, 'dx-component').locator('.dx-table button').first().click();
    await tab(page, 'measure');
    await expect(id(page, 'dx-kind')).toHaveValue('diode_mode');
    await expect(id(page, 'dx-apart')).toContainText('Reference 0.412 V, from the board file');
    await id(page, 'dx-reading').fill('0.02');
    await expect(id(page, 'dx-apart')).toContainText('0.392 V below the reference 0.412 V');
    await record(page, '0.02', 'abnormal');
    await expect(id(page, 'dx-readings').getByLabel(/^Judgement of/)).toHaveValue('abnormal');
    await expect(id(page, 'dx-readings')).toContainText('0.392 V below');
  });
  test('shows the part from the ticket and uses the readings of the desk without sending them back', async ({ page }) => {
    extra = { bench: { power: 'Dead, 0 A', seen: 'No light' }, readings: [{ id: 7, kind: 'resistance', point: 'C1.1', net: 'PP_VDD_MAIN', component: 'C1', reading: '0.4', unit: 'Ω', reference: '', reference_source: '', power_state: 'isolated_unpowered', instrument: 'C09', classification: '', phase: 'diagnosis', note: '', actor: 'Tech A', at: '2026-12-24T00:00:00.000Z' }] };
    await open(page, `./?ticket=IRL-2026-0001&part=c1&net=PP_VDD_MAIN#desk=${encodeURIComponent(url)}&grant=${grant}`);
    expect(page.url()).not.toMatch(/ticket|part=|net=/);
    await expect(id(page, 'dx-target')).toContainText('Showing C1');
    await id(page, 'dx-desk-confirm').getByRole('button', { name: 'This is our Service Desk' }).click();
    await tab(page, 'cases');
    await expect(id(page, 'dx-bench')).toContainText('Dead, 0 A');
    await tab(page, 'inspect');
    await expect(id(page, 'dx-component')).toContainText('10uF');
    await tab(page, 'measure');
    await pick(page, 'PP_VDD_MAIN');
    await expect(id(page, 'dx-readings')).toContainText('400 mΩ');
    await tab(page, 'assist');
    await id(page, 'dx-note-test').click();
    await expect(id(page, 'dx-note-test')).toBeDisabled();
    await expect(id(page, 'dx-bar')).toContainText('Saved on the ticket (0 readings)');
    const sent = JSON.parse(seen.find(s => s.method === 'PUT')!.body).case;
    expect(sent.measurements).toEqual([]);
    expect(sent.claims[0]).toMatchObject({ evidence_class: 'HYPOTHESIS' });
    expect(sent.claims[0].statement).toMatch(/^Next test: /);
  });
  test('says so when the part of the ticket is not on the board', async ({ page }) => {
    await open(page, './?ticket=IRL-2026-0001&part=U9999');
    await expect(id(page, 'dx-target')).toContainText('U9999 is not on this board');
  });
  test('sends nothing when the desk is refused', async ({ page }) => {
    await open(page, `./?ticket=IRL-2026-0001#desk=${encodeURIComponent(url)}&grant=${grant}`);
    await id(page, 'dx-desk-confirm').getByRole('button', { name: 'Do not connect' }).click();
    await expect(id(page, 'dx-bar')).toContainText('Not connected');
    await expect(id(page, 'dx-back')).toHaveCount(0);
    expect(seen).toEqual([]);
  });
});

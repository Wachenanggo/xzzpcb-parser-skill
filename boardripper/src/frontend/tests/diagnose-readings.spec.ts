/**
 * Saved readings, the result buttons and the pin on the board are one selection.
 * The board is made here (a two-sided BVR file with the names from the report):
 * representative, not a real board. The highlight is checked on the pixels of
 * the board itself, at the place where the renderer says the pin is.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';

const SHOTS = process.env.SHOTS;
const NET = 'ANALOG_CHARGER_VDDS_SENSE_P';
const id = (p: Page, t: string) => p.getByTestId(t);
const RESULTS = [['normal', 'OK'], ['abnormal', 'Not close'], ['short_suspected', 'Looks shorted'], ['open_suspected', 'Looks open']] as const;

/** J10000 on top; U7000.1 lies exactly under J10000.4 on the bottom; C9 is far away. */
function boardFile(): Buffer {
  const rows = ['BVRAW_FORMAT_1', '<<Layout>>', 'LOC_X\tLOC_Y', '0\t0', '6.8\t0', '6.8\t4.2', '0\t4.2', '<<Pin>>', 'PART_NAME\tLOC\tPIN_ID\tPIN_NAME\tLOC_X\tLOC_Y\tLAYER\tNET_NAME'];
  // This format's reader turns T and B around on purpose (bvr1-parser.ts), so the file says the opposite of what is shown.
  const pin = (part: string, side: 'T' | 'B', n: number, x: number, y: number, net: string) => rows.push([part, side === 'T' ? '(B)' : '(T)', n, n, x.toFixed(3), y.toFixed(3), side === 'T' ? 1 : 2, net].join('\t'));
  for (let n = 1; n <= 40; n++) pin('J10000', 'T', n, 1 + Math.floor((n - 1) / 2) * 0.05, n % 2 ? 1 : 1.12, n === 4 ? NET : n % 5 ? `SIG_${n}` : 'GND');
  pin('R1', 'T', 1, 2.6, 1, NET); pin('R1', 'T', 2, 2.7, 1, 'GND');
  pin('C9', 'T', 1, 6.4, 3.9, 'PP3V3_FAR'); pin('C9', 'T', 2, 6.5, 3.9, 'GND');
  for (let n = 1; n <= 8; n++) pin('U7000', 'B', n, 1.05 + ((n - 1) % 4) * 0.05, n < 5 ? 1.12 : 1.3, n === 1 ? 'PP_BOTTOM' : `BOT_${n}`);
  return Buffer.from(rows.join('\n') + '\n');
}

async function open(page: Page, query = '.') {
  await page.goto(query);
  await page.waitForLoadState('networkidle');
  await id(page, 'file-input').setInputFiles({ name: 'charger-board.bvr', mimeType: 'text/plain', buffer: boardFile() });
  await expect.poll(async () => (await id(page, 'statusbar').textContent()) ?? '', { timeout: 15000 }).toContain('Components:');
  if (!await id(page, 'diagnose-panel').isVisible()) await page.locator('[data-sidebar-tab="diagnose"]').first().click();
  if (await id(page, 'dx-tab-measure').isVisible()) await id(page, 'dx-tab-measure').click();
}

interface At { part: string | null; pin: number | null; x: number; y: number; w: number; h: number; scale: number; top: boolean; bottom: boolean }
type Win = { __brRendererRefs: WeakRef<{
  board: { parts: { name: string; side: string; pins: { position: { x: number; y: number } }[] }[] }; viewport: { scale: { x: number }; toScreen(x: number, y: number): { x: number; y: number } };
  containerEl: HTMLElement; sceneToWorld(p: { x: number; y: number }, r: unknown): { x: number; y: number }; rootForPart(p: unknown): unknown; isTopVisible: boolean; isBottomVisible: boolean;
}>[] };
/** Where a pin is on the screen, from the renderer that draws the board. */
const where = (page: Page, name: string, index: number): Promise<At> => page.evaluate(([n, i]) => {
  const r = (window as unknown as Win).__brRendererRefs.map(x => x.deref()).filter(x => x?.board && x.containerEl?.isConnected).at(-1)!;
  const part = r.board.parts.find(p => p.name === n)!;
  const w = r.sceneToWorld(part.pins[i as number].position, r.rootForPart(part)), s = r.viewport.toScreen(w.x, w.y), box = r.containerEl.getBoundingClientRect();
  return { part: part.name, pin: i as number, x: box.x + s.x, y: box.y + s.y, w: box.width, h: box.height, scale: Math.abs(r.viewport.scale.x), top: r.isTopVisible, bottom: r.isBottomVisible };
}, [name, index] as const);
const still = async (page: Page) => { await page.waitForTimeout(700); };
/** How much of the ring's own colour is around a point on the real picture. */
async function ring(page: Page, a: { x: number; y: number }): Promise<number> {
  const png = (await page.screenshot()).toString('base64');
  return page.evaluate(async ([src, x, y]) => {
    const img = new Image(); img.src = `data:image/png;base64,${src}`; await img.decode();
    const k = img.width / innerWidth, c = document.createElement('canvas'); c.width = c.height = 80;
    const g = c.getContext('2d')!; g.drawImage(img, (x as number) * k - 40, (y as number) * k - 40, 80, 80, 0, 0, 80, 80);
    const d = g.getImageData(0, 0, 80, 80).data; let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] < 60 && d[i + 1] > 190 && d[i + 2] > 170) n++;
    return n;
  }, [png, a.x, a.y] as const);
}
const lit = (page: Page, name: string, index: number) => expect.poll(async () => ring(page, await where(page, name, index)), { timeout: 8000, message: `${name} pin ${index + 1} has its ring` }).toBeGreaterThan(40);
const unlit = (page: Page, name: string, index: number) => expect.poll(async () => ring(page, await where(page, name, index)), { timeout: 8000, message: `${name} pin ${index + 1} has no ring` }).toBeLessThan(5);

const point = async (page: Page, name: string, pin: string) => { await id(page, 'dx-find').fill(name); await id(page, 'dx-find').press('Enter'); if (await id(page, 'dx-pins').isVisible()) await id(page, 'dx-pins').getByRole('button', { name: new RegExp(`^${pin} `) }).click(); };
const cases = (page: Page) => page.evaluate(() => new Promise<{ measurements: { id: string; refdes: string; pin: string; net: string; note: string | null; judgement?: string | null; reading: { raw: string; value: number } }[] }[]>((ok, no) => {
  const o = indexedDB.open('irepairlab-cases', 1); o.onerror = () => no(o.error);
  o.onsuccess = () => { const q = o.result.transaction('cases').objectStore('cases').getAll(); q.onsuccess = () => { ok(q.result); o.result.close(); }; };
}));
const saved = async (page: Page) => (await cases(page)).flatMap(c => c.measurements);
const chosen = async (page: Page) => { const on: string[] = []; for (const [k] of RESULTS) if (await id(page, `dx-judge-${k}`).isChecked()) on.push(k); return on; };

for (const [name, viewport, touch] of [['desktop mouse', { width: 1366, height: 860 }, false], ['iPad touch', { width: 1180, height: 820 }, true], ['iPad touch portrait', { width: 820, height: 1180 }, true]] as const) {
  test.describe(name, () => {
    test.use({ viewport, hasTouch: touch, actionTimeout: 6000 });
    const press = (l: Locator) => (touch ? l.tap() : l.click());
    const hit = (page: Page, a: { x: number; y: number }) => (touch ? page.touchscreen.tap(a.x, a.y) : page.mouse.click(a.x, a.y));
    const card = (page: Page, text: string) => id(page, 'dx-readings').locator('li', { hasText: text });
    /** Away from its text and its list box: the whole card has to answer. */
    const pressCard = async (page: Page, text: string) => { const l = card(page, text); await l.scrollIntoViewIfNeeded(); const b = (await l.boundingBox())!; await hit(page, { x: b.x + b.width * 0.55, y: b.y + b.height - 5 }); };

    test('J10000.4: measure, mark as shorted, open the card, see the pin on the board, change the result', async ({ page }) => {
      const errors: string[] = []; page.on('pageerror', e => errors.push(String(e)));
      await open(page);
      // 1. The pin is chosen on the board itself.
      await point(page, 'J10000', '4'); await still(page);
      await hit(page, await where(page, 'J10000', 3));
      await expect(id(page, 'dx-point')).toContainText(`J10000.4 / ${NET}`);
      await lit(page, 'J10000', 3);
      // 2. Each answer can be chosen, one at a time, before anything is saved.
      await id(page, 'dx-reading').fill('0.009');
      for (const [k] of [...RESULTS].reverse()) { await press(id(page, `dx-judge-${k}`)); expect(await chosen(page)).toEqual([k]); }
      await press(id(page, 'dx-judge-short_suspected'));
      expect(await chosen(page)).toEqual(['short_suspected']);
      await expect(id(page, 'dx-readings')).toHaveCount(0);
      for (const [k] of RESULTS) { const b = (await page.locator(`.dx-judge label:has([data-testid="dx-judge-${k}"])`).boundingBox())!; expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(44); }
      // 3. Missing: the safety tick. The choice stays. Then it is saved, once, however often it is tapped.
      await press(id(page, 'dx-save'));
      await expect(id(page, 'dx-problems')).toContainText('disconnected and discharged');
      expect(await chosen(page)).toEqual(['short_suspected']);
      await id(page, 'dx-safe').check();
      await id(page, 'dx-save').evaluate((b: HTMLButtonElement) => { b.click(); b.click(); b.click(); });
      await expect(id(page, 'dx-readings').locator('li')).toHaveCount(1);
      await expect(card(page, 'J10000.4').getByLabel(/^Judgement of/)).toHaveValue('short_suspected');
      await expect(id(page, 'dx-done')).toContainText('Saved');
      const first = await saved(page); expect(first).toHaveLength(1); expect(first[0]).toMatchObject({ refdes: 'J10000', pin: '4', net: NET, judgement: 'short_suspected' });
      // A second reading, far away: the ring moves there.
      await point(page, 'C9', '1'); await still(page); await hit(page, await where(page, 'C9', 0));
      await expect(id(page, 'dx-point')).toContainText('C9.1 / PP3V3_FAR');
      await id(page, 'dx-reading').fill('0.45'); await press(id(page, 'dx-judge-open_suspected')); await press(id(page, 'dx-save'));
      await expect(id(page, 'dx-readings').locator('li')).toHaveCount(2);
      await lit(page, 'C9', 0);
      // 4 to 6. The other card: its pin is out of sight, comes into view, zoom unchanged, and has the ring.
      const before = await where(page, 'J10000', 3), area = (await page.locator('.board-panel-canvas canvas').first().boundingBox())!;
      expect(before.x < area.x || before.x > area.x + area.width || before.y < area.y || before.y > area.y + area.height, 'the pin is out of sight first').toBe(true);
      await pressCard(page, 'J10000.4'); await still(page);
      const now = await where(page, 'J10000', 3), box = (await page.locator('.board-panel-canvas canvas').first().boundingBox())!;
      expect(now.scale).toBeCloseTo(before.scale, 5);
      expect(now.x).toBeGreaterThan(box.x + 20); expect(now.x).toBeLessThan(box.x + box.width - 20); expect(now.y).toBeGreaterThan(box.y + 20); expect(now.y).toBeLessThan(box.y + box.height - 20);
      await lit(page, 'J10000', 3);
      await expect(card(page, 'J10000.4')).toHaveAttribute('data-open', 'true'); await expect(card(page, 'C9.1')).not.toHaveAttribute('data-open', 'true');
      await expect(id(page, 'dx-point')).toContainText(`J10000.4 / ${NET}`); await expect(id(page, 'dx-point')).toContainText('Looks shorted');
      await expect(id(page, 'dx-reading')).toHaveValue('0.009'); await expect(id(page, 'dx-kind')).toHaveValue('resistance'); expect(await chosen(page)).toEqual(['short_suspected']);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/reading-${name.replaceAll(' ', '-')}.png` });
      // 7 and 8. Another result, saved: the card, the record and the board stay together.
      await press(id(page, 'dx-judge-open_suspected')); expect(await chosen(page)).toEqual(['open_suspected']);
      expect((await saved(page)).find(m => m.refdes === 'J10000')!.judgement, 'nothing changes before it is saved').toBe('short_suspected');
      await press(id(page, 'dx-save')); await expect(id(page, 'dx-done')).toBeVisible();
      await expect(card(page, 'J10000.4').getByLabel(/^Judgement of/)).toHaveValue('open_suspected');
      await expect(id(page, 'dx-point')).toContainText('Looks open'); await lit(page, 'J10000', 3); expect(await chosen(page)).toEqual(['open_suspected']);
      const [far, j] = [(await saved(page)).find(m => m.refdes === 'C9')!, (await saved(page)).find(m => m.refdes === 'J10000')!];
      expect(j).toMatchObject({ id: first[0].id, pin: '4', net: NET, judgement: 'open_suspected', reading: first[0].reading }); expect(far.judgement).toBe('open_suspected'); expect(far.reading.raw).toBe('0.45');
      // The ring follows to the next card and goes away when the selection is cleared.
      await pressCard(page, 'C9.1'); await still(page); await lit(page, 'C9', 0); await expect(id(page, 'dx-reading')).toHaveValue('0.45');
      await press(id(page, 'dx-close')); await unlit(page, 'C9', 0); await expect(page.locator('[data-open="true"]')).toHaveCount(0);
      // Closed and opened again: the result is still there.
      await page.reload(); await open(page); await pressCard(page, 'J10000.4'); expect(await chosen(page)).toEqual(['open_suspected']); await still(page); await lit(page, 'J10000', 3);
      expect(errors).toEqual([]);
    });
  });
}

test.describe('details', () => {
  test.use({ viewport: { width: 1180, height: 820 }, actionTimeout: 6000 });
  const add = async (page: Page, part: string, pin: string, index: number, value: string, result: string) => {
    await point(page, part, pin); await still(page); const a = await where(page, part, index); await page.mouse.click(a.x, a.y); await expect(id(page, 'dx-point')).toContainText(`${part}.${pin}`);
    await id(page, 'dx-safe').check(); await id(page, 'dx-reading').fill(value); if (result) await id(page, `dx-judge-${result}`).click(); await id(page, 'dx-save').click(); await expect(id(page, 'dx-done')).toBeVisible();
  };
  const open1 = (page: Page, text: string) => id(page, 'dx-readings').locator('li', { hasText: text }).getByTestId('dx-open').click();

  test('every result is saved as itself and comes back, and only on its own reading', async ({ page }) => {
    await open(page); await add(page, 'J10000', '4', 3, '0.009', 'short_suspected'); await add(page, 'R1', '1', 0, '12', '');
    const other = (await saved(page)).find(m => m.refdes === 'R1')!; await open1(page, 'J10000.4');
    for (const [k, label] of RESULTS) {
      await id(page, `dx-judge-${k}`).click();
      if ((k === 'normal' || k === 'abnormal') && !await id(page, 'dx-note').inputValue()) { await id(page, 'dx-save').click(); await expect(id(page, 'dx-note')).toBeVisible(); expect(await chosen(page)).toEqual([k]); await id(page, 'dx-note').fill('Same as board 7'); }
      await id(page, 'dx-save').click(); await expect(id(page, 'dx-readings').locator('li', { hasText: 'J10000.4' }).getByLabel(/^Judgement of/)).toHaveValue(k);
      await expect(id(page, 'dx-point')).toContainText(label); await expect.poll(async () => (await saved(page)).find(m => m.refdes === 'J10000')!.judgement).toBe(k);
      await open1(page, 'R1.1'); expect(await chosen(page)).toEqual([]); await open1(page, 'J10000.4'); expect(await chosen(page)).toEqual([k]);
    }
    expect((await saved(page)).find(m => m.refdes === 'R1')).toEqual(other);
    // The list box on the card and the buttons are the same value.
    await id(page, 'dx-readings').locator('li', { hasText: 'J10000.4' }).getByLabel(/^Judgement of/).selectOption('short_suspected'); expect(await chosen(page)).toEqual(['short_suspected']);
  });
  test('top and bottom: the ring is on the side of the pin, also when two pins lie over each other', async ({ page }) => {
    await open(page); await add(page, 'J10000', '4', 3, '0.009', 'short_suspected');
    await point(page, 'U7000', '1'); await still(page); const u = await where(page, 'U7000', 0); expect([u.top, u.bottom]).toEqual([false, true]);
    await page.mouse.click(u.x, u.y); await expect(id(page, 'dx-point')).toContainText('U7000.1 / PP_BOTTOM'); await id(page, 'dx-reading').fill('5'); await id(page, 'dx-save').click(); await expect(id(page, 'dx-readings').locator('li')).toHaveCount(2);
    await open1(page, 'J10000.4'); await still(page); let a = await where(page, 'J10000', 3); expect([a.top, a.bottom]).toEqual([true, false]); await lit(page, 'J10000', 3); await expect(id(page, 'dx-point')).toContainText('J10000.4');
    await open1(page, 'U7000.1'); await still(page); a = await where(page, 'U7000', 0); expect([a.top, a.bottom]).toEqual([false, true]); await lit(page, 'U7000', 0); await expect(id(page, 'dx-point')).toContainText('U7000.1');
  });
  test('what is typed for one pin never lands on another, and is not lost', async ({ page }) => {
    await open(page); await add(page, 'J10000', '4', 3, '0.009', 'short_suspected');
    await point(page, 'R1', '1'); await still(page); const a = await where(page, 'R1', 0); await page.mouse.click(a.x, a.y); await id(page, 'dx-reading').fill('77'); await id(page, 'dx-judge-open_suspected').click();
    await open1(page, 'J10000.4'); await expect(id(page, 'dx-reading')).toHaveValue('0.009'); expect(await chosen(page)).toEqual(['short_suspected']);
    await expect(id(page, 'dx-unsaved')).toContainText('R1.1'); await id(page, 'dx-unsaved').getByRole('button').click(); await expect(id(page, 'dx-point')).toContainText('R1.1');
    await expect(id(page, 'dx-reading')).toHaveValue('77'); expect(await chosen(page)).toEqual(['open_suspected']); await lit(page, 'R1', 0); expect(await saved(page)).toHaveLength(1);
    // Tapping another pin on the board leaves the open reading and starts at that pin.
    await open1(page, 'J10000.4'); await still(page); const b = await where(page, 'R1', 1); await page.mouse.click(b.x, b.y); await expect(id(page, 'dx-point')).toContainText('R1.2'); await expect(page.locator('[data-open="true"]')).toHaveCount(0); await expect(id(page, 'dx-reading')).toHaveValue('');
  });
  test('a reading from another board is not shown on this one', async ({ page }) => {
    await open(page); await add(page, 'J10000', '4', 3, '0.009', 'short_suspected');
    await id(page, 'file-input').setInputFiles({ name: 'other.bvr', mimeType: 'text/plain', buffer: boardFile() }); await page.waitForTimeout(1500);
    await open1(page, 'J10000.4'); await expect(id(page, 'dx-elsewhere')).toContainText('charger-board.bvr'); await still(page); await unlit(page, 'J10000', 3);
  });
});

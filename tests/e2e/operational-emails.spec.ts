import { test, expect, type BrowserContext } from '@playwright/test';
import type { OperationalEmailOverview } from '@pizzaos/domain';
const clientUrl = process.env.PIZZAOS_E2E_CLIENT_URL ?? 'http://127.0.0.1:3701';
const adminUrl = process.env.PIZZAOS_E2E_ADMIN_URL ?? 'http://127.0.0.1:3702';
function localUrl(value: string): string { const parsed = new URL(value); if (parsed.hostname !== '127.0.0.1') throw new Error('Fixture email E2E deve essere locale'); return value; }
async function identify(context: BrowserContext, actor: 'alice' | 'operator', url: string) { await context.addCookies([{ name: 'pizzaos-e2e-actor', value: actor, url: localUrl(url) }]); }

test('cliente invia contanti, errore email non blocca accettazione e push mostra retry automatico', async ({ browser, request }) => {
  const marker = process.env.PIZZAOS_E2E_EMAIL_NOTE;
  if (!marker) throw new Error('Configurazione della prova email mancante');
  const fixture = 'http://127.0.0.1:3704/_test';
  const headers = {
    'x-pizzaos-proxy-secret': 'individual-e2e-proxy-secret-32-characters',
    'x-pizzaos-fixture-reset': 'menu-ordering-reset', 'x-pizzaos-origin': adminUrl, origin: adminUrl
  };
  const reset = await request.post(`${fixture}/reset-menu-state`, { headers, data: {} });
  expect(reset.ok(), await reset.text()).toBe(true);
  expect(await reset.json()).toEqual({ reset: true });
  async function attempts(): Promise<{ messageId: string; includesNote: boolean }[]> {
    const response = await request.get(`${fixture}/email-attempts`, { headers });
    expect(response.ok()).toBe(true);
    return response.json();
  }
  const customerContext = await browser.newContext(); const adminContext = await browser.newContext();
  await identify(customerContext, 'alice', clientUrl); await identify(adminContext, 'operator', adminUrl);
  const client = await customerContext.newPage(); const admin = await adminContext.newPage();
  try {
    await admin.goto(`${localUrl(adminUrl)}/operazioni`);
    const navigation = admin.getByRole('navigation', { name: 'Navigazione admin' });
    await navigation.getByRole('link', { name: 'Integrazioni', exact: true }).click();
    await expect(admin.getByRole('heading', { name: 'Email operative', exact: true })).toBeVisible();
    await client.goto(`${localUrl(clientUrl)}/ordina`); await client.getByRole('button', { name: 'Aggiungi Pizza', exact: true }).click();
    await client.getByRole("dialog").getByRole("button", { name: "Aggiungi", exact: true }).click();
    await client.getByRole("link", { name: /^Carrello/ }).click();
    await client.getByRole("link", { name: /Vai al checkout/ }).click();
    await client.getByLabel("Note per l'ordine").fill(marker); await expect(client.getByRole('region', { name: 'Riepilogo da confermare', exact: true })).toBeVisible();
    await expect(client.getByText(/3331234567/)).toBeVisible(); await client.getByRole('radio', { name: 'Contanti al ritiro o alla consegna', exact: true }).check();
    await client.getByRole('button', { name: 'Conferma e invia ordine', exact: true }).click();
    await client.getByRole('link', { name: "Segui l'ordine", exact: true }).click();
    let storeId = ''; let emailId = ''; let orderId = '';
    await expect.poll(async () => {
      const storesResponse = await admin.request.get(`${adminUrl}/api/pilot/v1/pilot/stores`); const stores: { id: string }[] = await storesResponse.json(); storeId = stores[0]!.id;
      const response = await admin.request.get(`${adminUrl}/api/pilot/v1/pilot/stores/${encodeURIComponent(storeId)}/emails`); const overview: OperationalEmailOverview = await response.json();
      const messages = overview.messages.filter((message) => message.event === 'received' && message.status === 'retrying'); const record = messages.at(-1); if (record) { emailId = record.id; orderId = record.orderId; } return Boolean(record);
    }, { timeout: 10000, intervals: [100, 250] }).toBe(true);
    const record = admin.getByRole('article', { name: `Email ${emailId}`, exact: true }); await expect(record).toContainText('Nuovo tentativo'); await expect(record).toContainText(/temporaneamente|disponibile/i);
    await navigation.getByRole('link', { name: 'Ordini', exact: true }).click();
    await admin.getByRole('button', { name: `Apri ordine ${orderId} di Alice`, exact: true }).click();
    const order = admin.getByRole('article').filter({ hasText: marker });
    await order.getByRole('button', { name: 'Accetta ordine', exact: true }).click();
    await expect(client.getByText(/accettato/i).first()).toBeVisible();
    await navigation.getByRole('link', { name: 'Integrazioni', exact: true }).click();
    await expect(record).toContainText('Nuovo tentativo');
    const first = await attempts();
    expect(first).toEqual([{ messageId: expect.any(String), includesNote: false }]);
    const advanced = await request.post(`${fixture}/advance-clock`, { headers, data: { milliseconds: 5000 } });
    expect(advanced.ok()).toBe(true);
    await expect(record).toContainText('Inviato', { timeout: 20000 });
    await expect(admin.getByRole('article').filter({ hasText: orderId }).filter({ hasText: 'Ordine ricevuto' })).toHaveCount(1);
    await expect(admin.getByRole('article').filter({ hasText: orderId }).filter({ hasText: 'Ordine accettato' })).toContainText('Inviato', { timeout: 20000 });
    const finalResponse = await admin.request.get(`${adminUrl}/api/pilot/v1/pilot/stores/${encodeURIComponent(storeId)}/emails`); const final: OperationalEmailOverview = await finalResponse.json(); expect(final.messages.filter((message) => message.id === emailId)).toHaveLength(1); expect(final.messages.find((message) => message.id === emailId)).toMatchObject({ status: 'sent', attempts: 2 });
    const sent = await attempts();
    expect(sent).toEqual([first[0], first[0], { messageId: expect.any(String), includesNote: false }]);
    expect(sent[2]?.messageId).not.toBe(first[0]?.messageId);
  } finally { await customerContext.close(); await adminContext.close(); }
});


import { test, expect } from '@playwright/test';

test('labels tab: print one label from its row, and print by a typed list', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Логін').fill('admin');
  await page.getByLabel('Пароль').fill('adminpass1');
  await page.getByRole('button', { name: 'Увійти' }).click();
  await page.getByRole('link', { name: 'Наклейки' }).click();
  await page.getByRole('tab', { name: /ФОП Кузнецов/ }).click();

  for (const [sku, text, noPrint] of [['1301', 'Брязкальце\nарт. 1301', false], ['1302', 'Не для друку\nарт. 1302', true]] as const) {
    await page.getByRole('button', { name: '+ Нова наклейка' }).click();
    await page.getByLabel('Артикул (4 цифри; порожньо — службова)').fill(sku);
    await page.getByLabel('Текст наклейки').fill(text);
    if (noPrint) await page.getByLabel('Не друкувати').check();
    await page.getByRole('button', { name: 'Зберегти' }).click();
    await expect(page.getByRole('row').filter({ hasText: sku })).toBeVisible();
    await page.getByRole('button', { name: 'Закрити' }).click();
  }

  // «не друкувати» — the row button is disabled
  await expect(page.getByRole('row').filter({ hasText: '1302' }).getByRole('button', { name: 'Друкувати' })).toBeDisabled();

  // row button: dialog with this article, qty 1, editable
  await page.getByRole('row').filter({ hasText: '1301' }).getByRole('button', { name: 'Друкувати' }).click();
  const dlg = page.getByRole('dialog', { name: 'Друк наклейок' });
  await expect(dlg).toContainText('ФОП Кузнецов');
  await expect(dlg).toContainText('Буде надруковано 1 наклейка');
  await dlg.getByLabel('К-ть 1301').fill('3');
  await expect(dlg).toContainText('Буде надруковано 3 наклейки');
  const [pdf] = await Promise.all([
    page.waitForResponse(r => /\/api\/label-sets\/\d+\/print$/.test(r.url())),
    dlg.getByRole('button', { name: 'Друкувати' }).click(),
  ]);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()['content-type']).toBe('application/pdf');
  expect(pdf.request().postDataJSON()).toEqual({ title: '1301', items: [{ sku: '1301', qty: 3 }] });
  await dlg.getByRole('button', { name: 'Закрити' }).click();

  // top button: empty dialog, add by article
  await page.getByRole('button', { name: 'Друк за списком' }).click();
  await expect(dlg).toContainText('Немає наклейок для друку');
  await dlg.getByLabel('Артикул').fill('1301');
  await dlg.getByLabel('Кількість').fill('2');
  await dlg.getByRole('button', { name: '+ Додати' }).click();
  await expect(dlg).toContainText('Буде надруковано 2 наклейки');
  const [pdf2] = await Promise.all([
    page.waitForResponse(r => /\/api\/label-sets\/\d+\/print$/.test(r.url())),
    dlg.getByRole('button', { name: 'Друкувати' }).click(),
  ]);
  expect(pdf2.status()).toBe(200);
  expect(pdf2.request().postDataJSON()).toEqual({ title: 'список', items: [{ sku: '1301', qty: 2 }] });
});

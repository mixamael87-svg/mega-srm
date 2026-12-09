import { test, expect, type Page } from '@playwright/test';
import { PDFDocument, cmyk } from 'pdf-lib';

async function signIn(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Логін').fill('admin');
  await page.getByLabel('Пароль').fill('adminpass1');
  await page.getByRole('button', { name: 'Увійти' }).click();
  await page.getByRole('link', { name: 'Картки' }).click();
  await expect(page.getByRole('heading', { name: 'Картки', level: 1 })).toBeVisible();
}

async function moveDialog(page: Page, button: string, field: string, value: string) {
  const row = page.getByRole('row').filter({ hasText: '0001' });
  await row.getByRole('button', { name: button }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel(field).fill(value);
  await dlg.getByRole('button', { name: 'Зберегти' }).click();
  await expect(dlg).toBeHidden();
}

test('cards: create, receive, write off, adjust, journal, inventory', async ({ page }) => {
  await signIn(page);

  await page.getByRole('button', { name: '+ Нова картка' }).click();
  await page.getByLabel('Артикул (4 цифри; порожньо — універсальна)').fill('0001');
  await page.getByLabel('Назва', { exact: true }).fill('Ніблер');
  await page.getByLabel('Вік').fill('6+');
  await page.getByLabel('Текст картки').fill('Призначення: для безпечного знайомства малюка з новими продуктами.');
  await page.getByRole('button', { name: 'Зберегти' }).click();

  const row = page.getByRole('row').filter({ hasText: '0001' });
  await expect(row).toContainText('6м+');
  await expect(row).toContainText('4826077000011');
  const balance = row.getByRole('cell').nth(5); // 0 checkbox, 1 sku, 2 title, 3 age, 4 barcode, 5 balance

  await moveDialog(page, '+ Оприходувати', 'Кількість', '100');
  await expect(balance).toHaveText('100');
  await moveDialog(page, '− Списати', 'Кількість', '120');
  await expect(balance).toHaveText('-20');
  await moveDialog(page, 'Коригування', 'Фактичний залишок', '10');
  await expect(balance).toHaveText('10');

  await page.getByRole('tab', { name: 'Журнал' }).click();
  const journal = page.getByRole('table', { name: 'Журнал руху карток' });
  await expect(journal.getByRole('row')).toHaveCount(4); // header + 3
  page.once('dialog', d => d.accept());
  await journal.getByRole('row').nth(1).getByRole('button', { name: 'Видалити' }).click();
  await expect(journal.getByRole('row')).toHaveCount(3);

  await page.getByRole('tab', { name: 'Картки' }).click();
  await expect(balance).toHaveText('-20');

  await page.getByRole('tab', { name: 'Інвентаризація' }).click();
  await page.getByRole('row').filter({ hasText: '0001' }).getByLabel('Факт').fill('0');
  await page.getByRole('button', { name: 'Зберегти інвентаризацію' }).click();
  await expect(page.getByText('Скориговано: 1')).toBeVisible();

  await page.getByRole('tab', { name: 'Картки' }).click();
  await expect(balance).toHaveText('0');
});

test('cards: admin uploads the template, sees the preview and downloads selected cards', async ({ page }) => {
  await signIn(page);
  const MM = 72 / 25.4;
  const d = await PDFDocument.create();
  d.addPage([100 * MM, 100 * MM]).drawRectangle({ x: 0, y: 0, width: 100 * MM, height: 100 * MM, color: cmyk(0.2, 0, 0.05, 0) });
  const tpl = Buffer.from(await d.save());

  await expect(page.getByText('PDF карток поки недоступні')).toBeVisible();
  await page.getByRole('button', { name: 'Шаблон картки' }).click();
  await page.getByLabel('Файл шаблону (PDF)').setInputFiles({ name: 'Картки.pdf', mimeType: 'application/pdf', buffer: tpl });
  await page.getByRole('button', { name: 'Завантажити шаблон' }).click();
  await expect(page.getByText('Активний шаблон: Картки.pdf')).toBeVisible();
  await expect(page.getByText('PDF карток поки недоступні')).toBeHidden();

  const row = page.getByRole('row').filter({ hasText: '0001' });
  await row.getByRole('button', { name: 'Змінити' }).click();
  await expect(page.locator('iframe[title="Перегляд картки"]')).toBeVisible();

  await row.getByRole('checkbox', { name: 'Вибрати' }).check();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'PDF вибраних' }).click();
  expect((await download).suggestedFilename()).toBe('Картка 0001 Ніблер.pdf');
});

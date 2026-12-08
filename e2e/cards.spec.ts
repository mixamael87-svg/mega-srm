import { test, expect, type Page } from '@playwright/test';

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
  const balance = row.getByRole('cell').nth(4);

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

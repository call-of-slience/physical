import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const photos = ['photo-two-problems.jpg', 'three-problems.png'].map(name =>
  fileURLToPath(new URL(`../../backend/fixtures/${name}`, import.meta.url)));

test('移动端题图经真实 OCR 和求解器完成三类题', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#camera')).toHaveAttribute('capture', 'environment');

  async function choosePhotoProblem(index: number) {
    await page.locator('#camera').setInputFiles(index === 2 ? photos[1] : photos[0]);
    const choices = page.getByRole('button', { name: '选择这题' });
    await expect(choices).toHaveCount(index === 2 ? 3 : 2, { timeout: 20_000 });
    await choices.nth(index).click();
    await expect(page.getByRole('heading', { name: '核对题目' })).toBeVisible();
    if (index === 2) {
      await expect(page.locator('[data-param="n1"]')).toHaveValue('');
      await expect(page.locator('[data-param="n2"]')).toHaveValue('');
      await page.locator('[data-param="n1"]').fill('1');
      await page.locator('[data-param="n2"]').fill('1.5');
    }
    await page.getByRole('button', { name: '确认并求解' }).click();
    await expect(page.getByRole('heading', { name: '答案与场景' })).toBeVisible();
  }

  await choosePhotoProblem(0);
  const answers = page.locator('#answers');
  await expect(answers.locator('article').filter({ hasText: '落地时间' })).toContainText('2 s');
  await expect(answers.locator('article').filter({ hasText: '水平射程' })).toContainText('20 m');
  await page.getByRole('button', { name: /求落地时间/ }).click();
  await expect(page.locator('[data-series="ground"]')).toHaveClass(/active/);
  await page.locator('[data-control="height"]').fill('45');
  await page.getByRole('button', { name: '应用参数' }).click();
  await expect(answers.locator('article').filter({ hasText: '落地时间' })).toContainText('3 s');
  await page.getByRole('button', { name: '恢复原题' }).click();
  await expect(page.locator('[data-control="height"]')).toHaveValue('20');
  await expect(answers.locator('article').filter({ hasText: '落地时间' })).toContainText('2 s');

  await page.getByRole('button', { name: '解另一题' }).click();
  await choosePhotoProblem(1);
  await expect(answers.locator('article').filter({ hasText: '回旋半径' })).toContainText('16 m');
  await expect(page.locator('[data-series="trajectory"]')).toBeVisible();

  await page.getByRole('button', { name: '解另一题' }).click();
  await choosePhotoProblem(2);
  await expect(answers.locator('article').filter({ hasText: '折射角' })).toContainText('19.47');
  await expect(page.locator('[data-series="refracted"]')).toBeVisible();
});

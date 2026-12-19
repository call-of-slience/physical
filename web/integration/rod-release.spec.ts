import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

async function checkSplit(page: Page) {
  const choices = page.getByRole('button', { name: '选择这题' });
  await expect(choices).toHaveCount(1, { timeout: 25_000 });
  await expect(page.locator('#draft-list h2')).toHaveText('轻杆脱离、反弹与分裂');
  await choices.click();
  await expect(page.locator('#optional-values')).not.toHaveAttribute('open');
  await expect(page.locator('#review-parameters input')).toHaveCount(5);
  for (const input of await page.locator('#review-parameters input').all()) await expect(input).toHaveValue('');
  await page.getByRole('button', { name: '确认并求解' }).click();
  const answers = page.locator('#answers');
  await expect(answers).toContainText('√(2gl)');
  await expect(answers).toContainText('√23 / 2');
  await expect(answers).toContainText('E(k)');
  await expect(answers).toContainText('8l √(23/27) tan θ');
  await expect(answers.locator('output')).toHaveCount(1);
  await expect(page.locator('#preview-note')).toContainText('绘图示例');
  await expect(page.locator('[data-series="swing"]')).toBeVisible();
  await page.getByRole('button', { name: /从俯视图求两落点间距/ }).click();
  await expect(page.locator('[data-series="spacing"]')).toHaveClass(/active/);
  await expect(page.getByRole('button', { name: '俯视图', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-legend="left"]').click();
  await expect(page.getByRole('button', { name: /反弹后沿速度方向/ })).toHaveClass(/active/);
  await page.getByRole('button', { name: /找到脱杆位置/ }).click();
  await expect(page.locator('[data-series="rod"]')).toHaveClass(/active/);
  await page.locator('[data-control="massRatio"]').fill('2');
  await page.getByRole('button', { name: '应用参数' }).click();
  await expect(answers).toContainText('4.47 m/s');
  await expect(answers).toContainText('10 J');
  await expect(answers).toContainText('6.67 J');
  await expect(answers).toContainText('4.26 m');
  await expect(page.locator('#preview-note')).toBeHidden();
  await page.locator('[data-control="length"]').fill('2');
  await page.getByRole('button', { name: '应用参数' }).click();
  await expect(answers).toContainText('8.53 m');
  await page.locator('[data-entry="gravity"]').fill('9.81');
  await page.getByRole('button', { name: '应用参数' }).click();
  await expect(answers).toContainText('6.26 m/s');
  await expect(answers).toContainText('8.53 m');
  await page.getByRole('button', { name: '恢复原题' }).click();
  await expect(answers.locator('output')).toHaveCount(1);
  await expect(page.locator('#preview-note')).toBeVisible();
  await expect(page.locator('[data-control="length"]')).toHaveValue('1');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

test('轻杆反弹分裂字母题的公式、视角、数值代入和恢复', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '试试轻杆分裂题' }).click();
  await checkSplit(page);
});

test('低分辨率题图经本地 OCR 合并小问并求解', async ({ page }) => {
  test.setTimeout(50_000);
  await page.goto('/');
  const image = process.env.PHYSICAL_ROD_PHOTO || fileURLToPath(new URL('../../backend/fixtures/rod-release-small.png', import.meta.url));
  await page.locator('#file').setInputFiles(image);
  await checkSplit(page);
});

test('只问脱杆落地时保留两问并支持核对数值', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('输入题目文字').fill('轻杆竖直放置，底端固定于地面，小球从最高点由静止下摆，杆力为零时脱离。杆长1 m，求落地速率与角度。');
  await page.getByRole('button', { name: '识别文字题目' }).click();
  await page.getByRole('button', { name: '选择这题' }).click();
  await expect(page.locator('[data-param="length"]')).toHaveValue('1');
  await page.locator('[data-param="gravity"]').fill('10');
  await page.getByRole('button', { name: '确认并求解' }).click();
  await expect(page.locator('#answers')).toContainText('4.47 m/s');
  await expect(page.locator('#answers article')).toHaveCount(2);
  await expect(page.locator('#views')).toBeHidden();
});

for (const [index, expected, sign] of [[0, '最高点杆力', '-0.5'], [1, '最高点绳拉力', '+6']] as const) {
  test(`最低点出发的真实题图及临界判断 · ${expected}`, async ({ page }) => {
    await page.goto('/');
    await page.locator('#camera').setInputFiles(fileURLToPath(new URL('../../backend/fixtures/vertical-circle.png', import.meta.url)));
    const choices = page.getByRole('button', { name: '选择这题' });
    await expect(choices).toHaveCount(2, { timeout: 25_000 });
    await choices.nth(index).click();
    await page.getByRole('button', { name: '确认并求解' }).click();
    await expect(page.locator('#error')).toContainText('临界速度');
    await page.locator('[data-param="initialSpeed"]').fill(index ? '8' : '7');
    await page.getByRole('button', { name: '确认并求解' }).click();
    await expect(page.locator('#answers article').filter({ hasText: expected })).toContainText(sign + ' N');
    await page.getByRole('button', { name: /判断能否通过最高点/ }).click();
    await expect(page.locator('[data-series="constraint-force-angle"]')).toHaveClass(/active/);
    await page.locator('[data-control="initialSpeed"]').fill('10');
    await page.getByRole('button', { name: '应用参数' }).click();
    const force = page.locator('#answers article').filter({ hasText: expected });
    await expect(force).toContainText(index ? '+15 N' : '+25 N');
    await page.getByRole('button', { name: '恢复原题' }).click();
    await expect(force).toContainText(sign + ' N');
  });
}

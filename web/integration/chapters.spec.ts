import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const cases = [
  ['物体初速度v0=5 m/s，以加速度a=2 m/s²匀变速运动t=3 s，求末速度和位移。', '末速度', '11 m/s'],
  ['物体由静止出发，受恒定合力F=10 N，质量m=2 kg，运动时间t=4 s，求加速度和末速度。', '末速度', '20 m/s'],
  ['闭合电路电动势E=6 V，内阻r=1 Ω，外电阻R=5 Ω，求电流和路端电压。', '路端电压', '5 V'],
  ['理想气体n=2 mol，初始压强p0=100 Pa，初始体积V0=0.5 m³，等温压缩至初始体积的一半，求末压强。', '终态压强', '200 Pa'],
  ['光的波长λ=500 nm，双缝间距d=1 mm，屏距L=2 m，求相邻亮纹间距。', '相邻亮纹间距', '1 mm'],
  ['某金属的逸出功W=2 eV，求光电效应的极限频率。', '极限频率', '483.6 THz'],
];

async function confirmProblem(page: Page) {
  await page.getByRole('button', { name: '确认并求解' }).click();
  await expect(page.getByRole('heading', { name: '答案与场景' })).toBeVisible();
}

for (const [statement, answer, value] of cases) {
  test(`新增章节文本联调：${statement}`, async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('输入题目文字').fill(statement);
    await page.getByRole('button', { name: '识别文字题目' }).click();
    await page.getByRole('button', { name: '选择这题' }).click();
    await confirmProblem(page);
    const quantity = page.locator('#answers article').filter({ hasText: answer }).locator('strong');
    await expect(quantity).toHaveText(value);
    await expect(page.locator('#plot [data-series]').first()).toBeVisible();
  });
}

test('匀变速题图经 OCR 后可联动曲线、调参和恢复', async ({ page }) => {
  await page.goto('/');
  const image = fileURLToPath(new URL('../../backend/fixtures/uniform-accelerated.png', import.meta.url));
  await page.locator('#camera').setInputFiles(image);
  await page.getByRole('button', { name: '选择这题' }).click();
  await expect(page.locator('[data-param="initialVelocity"]')).toHaveValue('5');
  await expect(page.locator('[data-param="duration"]')).toHaveValue('3');
  await expect(page.locator('#warnings')).toContainText('未识别到加速度');
  await page.locator('[data-param="acceleration"]').fill('2');
  await confirmProblem(page);

  const displacement = page.locator('#answers article').filter({ hasText: '位移' }).locator('strong');
  await expect(displacement).toHaveText('24 m');
  await page.getByRole('button', { name: /求位移/ }).click();
  await expect(page.locator('[data-series="trajectory"]')).toHaveClass(/active/);
  await page.locator('[data-control="acceleration"]').fill('4');
  await page.getByRole('button', { name: '应用参数' }).click();
  await expect(displacement).toHaveText('33 m');
  await page.getByRole('button', { name: '恢复原题' }).click();
  await expect(displacement).toHaveText('24 m');
});

import { test, expect } from '@playwright/test';

const draft = {
  id: 'api-projectile',
  source: 'text',
  statement: '从高 20 m 处以 10 m/s 的速度水平抛出小球。',
  topic: 'horizontal-projectile',
  parameters: {
    height: { value: 20, unit: 'm' },
    speed: { value: 10, unit: 'm/s' },
    gravity: { value: 10, unit: 'm/s²' },
  },
  questions: ['落地时间', '水平射程'],
  warnings: [],
};

function solution(height = 20, speed = 10, gravity = 10) {
  const time = Math.sqrt(2 * height / gravity);
  const range = speed * time;
  return {
    draft: {
      ...draft,
      parameters: {
        height: { value: height, unit: 'm' },
        speed: { value: speed, unit: 'm/s' },
        gravity: { value: gravity, unit: 'm/s²' },
      },
    },
    answers: [
      { label: '落地时间', quantity: { value: Number(time.toFixed(2)), unit: 's' } },
      { label: '水平射程', quantity: { value: Number(range.toFixed(2)), unit: 'm' } },
    ],
    steps: [
      { id: 'fall', title: '求落地时间', explanation: '代入高度和重力。', formula: `t = ${Number(time.toFixed(2))} s`, seriesIds: ['ground'] },
      { id: 'range', title: '求水平射程', explanation: '水平速度乘以时间。', formula: `x = ${Number(range.toFixed(2))} m`, seriesIds: ['trajectory'] },
    ],
    scene: {
      xLabel: '水平位移',
      yLabel: '距地高度',
      unit: 'm',
      series: [
        { id: 'ground', label: '地面', kind: 'guide', points: [{ x: 0, y: 0 }, { x: range, y: 0 }] },
        { id: 'trajectory', label: '小球轨迹', kind: 'trajectory', points: Array.from({ length: 21 }, (_, i) => {
          const t = time * i / 20;
          return { x: speed * t, y: height - 0.5 * gravity * t * t, t };
        }) },
      ],
    },
    controls: [
      { key: 'height', label: '高度', min: 1, max: 100, step: 1 },
      { key: 'speed', label: '初速度', min: 1, max: 50, step: 1 },
      { key: 'gravity', label: '重力加速度', min: 1, max: 30, step: 0.1 },
    ],
  };
}

test('离线示例调参后恢复原数值', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '打开离线示例' }).click();
  await expect(page.getByRole('heading', { name: '答案与场景' })).toBeVisible();

  await page.getByRole('button', { name: /求落地时间/ }).click();
  await expect(page.locator('[data-series="ground"]')).toHaveClass(/active/);

  await page.locator('[data-control="height"]').fill('45');
  await page.getByRole('button', { name: '应用参数' }).click();
  await expect(page.locator('#answers strong').first()).toContainText('3');

  await page.getByRole('button', { name: '恢复原题' }).click();
  await expect(page.locator('[data-control="height"]')).toHaveValue('20');
  await expect(page.locator('#answers strong').first()).toContainText('2');
});

test('上传文件、成功识别、多题选择和恢复核对后的原题', async ({ page }) => {
  await page.route('**/api/parse', async route => {
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        drafts: [draft, { ...draft, id: 'api-projectile-2', statement: '第二道题：小球平抛，求水平射程。', questions: ['水平射程'] }],
      }),
    });
  });
  await page.route('**/api/solve', async route => {
    const body = route.request().postDataJSON();
    const height = body.parameters.height.value;
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ ok: true, solution: solution(height) }),
    });
  });

  await page.goto('/');
  await page.locator('#file').setInputFiles({
    name: 'questions.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from('fake-image'),
  });
  await expect(page.getByRole('heading', { name: '选择要解的题目' })).toBeVisible();
  await expect(page.getByText('题目 2')).toBeVisible();
  await page.getByRole('button', { name: '选择这题' }).nth(1).click();
  await expect(page.getByRole('heading', { name: '核对题目' })).toBeVisible();
  await expect(page.locator('#review-statement')).toHaveValue(/第二道题/);
  await page.getByRole('button', { name: '确认并求解' }).click();
  await expect(page.getByRole('heading', { name: '答案与场景' })).toBeVisible();

  await page.locator('[data-control="height"]').fill('45');
  await page.getByRole('button', { name: '应用参数' }).click();
  await expect(page.locator('[data-control="height"]')).toHaveValue('45');
  await expect(page.locator('#answers strong').first()).toContainText('3');

  await page.getByRole('button', { name: '恢复原题' }).click();
  await expect(page.locator('[data-control="height"]')).toHaveValue('20');
  await expect(page.locator('#answers strong').first()).toContainText('2');
});

test('结构化解析错误保留文字且不出现假答案', async ({ page }) => {
  await page.route('**/api/parse', async route => {
    await route.fulfill({
      status: 422,
      contentType: 'application/json',
      body: JSON.stringify({ ok: false, error: { code: 'UNREADABLE', message: '无法识别题目文字' } }),
    });
  });
  await page.goto('/');
  await page.getByLabel('输入题目文字').fill('保留这段真实输入');
  await page.getByRole('button', { name: '识别文字题目' }).click();
  await expect(page.locator('#error')).toContainText('UNREADABLE');
  await expect(page.getByLabel('输入题目文字')).toHaveValue('保留这段真实输入');
  await expect(page.locator('#result')).toBeHidden();
  await expect(page.getByText('落地时间', { exact: true })).not.toBeVisible();
});

test('求解结构化错误和连接错误保留核对题目', async ({ page }) => {
  await page.route('**/api/parse', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ ok: true, drafts: [draft] }),
  }));
  await page.route('**/api/solve', route => route.fulfill({
    status: 422,
    contentType: 'application/json',
    body: JSON.stringify({ ok: false, error: { code: 'INVALID_PARAMETERS', message: '重力加速度无效' } }),
  }));

  await page.goto('/');
  await page.getByLabel('输入题目文字').fill(draft.statement);
  await page.getByRole('button', { name: '识别文字题目' }).click();
  await page.getByRole('button', { name: '选择这题' }).click();
  await page.getByRole('button', { name: '确认并求解' }).click();
  await expect(page.locator('#error')).toContainText('INVALID_PARAMETERS');
  await expect(page.getByRole('heading', { name: '核对题目' })).toBeVisible();
  await expect(page.locator('#review-statement')).toHaveValue(draft.statement);
  await expect(page.locator('#result')).toBeHidden();

  await page.unroute('**/api/solve');
  await page.route('**/api/solve', route => route.abort('internetdisconnected'));
  await page.getByRole('button', { name: '确认并求解' }).click();
  await expect(page.locator('#error')).toContainText('连接失败');
  await expect(page.getByRole('heading', { name: '核对题目' })).toBeVisible();
});

test('manifest、图标和离线应用壳可访问', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest');
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', '/icon-192.svg');
  expect((await page.request.get('/manifest.webmanifest')).ok()).toBeTruthy();
  expect((await page.request.get('/icon-192.svg')).ok()).toBeTruthy();

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('看见物理题里的运动')).toBeVisible();
  await page.getByRole('button', { name: '打开离线示例' }).click();
  await expect(page.getByRole('heading', { name: '答案与场景' })).toBeVisible();
});

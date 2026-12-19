import { test, expect } from '@playwright/test';

test('只有主动选择 AI 识题才使用 AI 上传入口', async ({ page }) => {
  const draft = {
    id: 'photo-1',
    source: 'photo',
    statement: '轻杆绕固定点无摩擦转动。',
    topic: 'unknown',
    parameters: {},
    questions: [],
    warnings: [],
  };
  const image = { name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('photo') };
  await page.route(/\/api\/parse(?:\/ai)?$/, route => route.fulfill({ json: { ok: true, drafts: [draft] } }));
  await page.goto('/');
  await expect(page.getByRole('radio', { name: '本地 OCR' })).toBeChecked();
  const local = page.waitForRequest(request => new URL(request.url()).pathname === '/api/parse');
  await page.locator('#file').setInputFiles(image);
  await local;
  await page.getByRole('button', { name: '返回输入' }).click();

  await page.getByRole('radio', { name: 'AI 识题' }).check();
  await expect(page.locator('#ai-photo-note')).toBeVisible();
  const external = page.waitForRequest(request => new URL(request.url()).pathname === '/api/parse/ai');
  await page.locator('#file').setInputFiles(image);
  const upload = await external;
  expect(upload.headers()['content-type']).toContain('multipart/form-data');
  await page.getByRole('button', { name: '选择这题' }).click();
  await expect(page.locator('#review-statement')).toHaveValue(draft.statement);
});

test('轻杆与轻绳竖直圆周题保留临界值、符号约束力、曲线和恢复', async ({ page }) => {
  const rod = {
    id: 'vertical-rod',
    source: 'text',
    statement: '轻杆长 1 m，球质量 1 kg，最低点初速度 8 m/s，取 g=10 m/s²。',
    topic: 'vertical-circle-rod',
    parameters: {
      length: { value: 1, unit: 'm' },
      mass: { value: 1, unit: 'kg' },
      initialSpeed: { value: 8, unit: 'm/s' },
      gravity: { value: 10, unit: 'm/s²' },
    },
    questions: ['最低点临界初速度', '杆力符号'],
    warnings: [],
  };
  const rope = {
    id: 'vertical-rope',
    source: 'text',
    statement: '轻绳长 1 m，球质量 1 kg，最低点初速度 8 m/s，取 g=10 m/s²。',
    topic: 'vertical-circle-rope',
    parameters: {
      length: { value: 1, unit: 'm' },
      mass: { value: 1, unit: 'kg' },
      initialSpeed: { value: 8, unit: 'm/s' },
      gravity: { value: 10, unit: 'm/s²' },
    },
    questions: ['最低点临界初速度', '绳中张力符号'],
    warnings: [],
  };

  await page.route('**/api/parse', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ ok: true, drafts: [rod, rope] }),
  }));
  await page.route('**/api/solve', route => {
    const draft = route.request().postDataJSON();
    const length = draft.parameters.length.value;
    const speed = draft.parameters.initialSpeed.value;
    const gravity = draft.parameters.gravity.value;
    const isRod = draft.topic === 'vertical-circle-rod';
    const critical = isRod
      ? Math.sqrt(4 * gravity * length)
      : Math.sqrt(5 * gravity * length);
    const solution = {
      draft,
      answers: [
        { label: '最低点临界初速度', quantity: { value: Number(critical.toFixed(2)), unit: 'm/s' } },
        {
          label: isRod ? '杆力（最高点）' : '绳中张力（最低点）',
          quantity: { value: isRod ? -10 : 1 * speed * speed / length + 10, unit: 'N' },
        },
      ],
      steps: [
        { id: 'critical', title: '求最低点临界初速度', explanation: '由最高点临界或恰好完整圆周条件得到临界值。', formula: isRod ? 'v₀ = √(4gL)' : 'v₀ = √(5gL)', seriesIds: ['circle'] },
        { id: 'force', title: '分析约束力符号', explanation: isRod ? '杆力可拉可推，正负表示方向。' : '轻绳只能提供指向圆心的拉力。', formula: isRod ? 'N_top < 0 表示杆向下推' : 'T_min = mv²/L + mg', seriesIds: ['constraint'] },
      ],
      scene: {
        xLabel: '角位置',
        yLabel: '约束力',
        unit: '',
        xUnit: 'rad',
        yUnit: 'N',
        series: [
          { id: 'circle', label: '竖直圆周轨迹', kind: 'trajectory', points: Array.from({ length: 13 }, (_, i) => ({ x: i / 12 * 2 * Math.PI, y: Math.cos(i / 12 * 2 * Math.PI) })) },
          { id: 'constraint', label: isRod ? '杆力符号曲线' : '绳拉力符号曲线', kind: 'guide', points: [{ x: 0, y: 1 }, { x: Math.PI, y: isRod ? -1 : 0 }] },
        ],
      },
      controls: [
        { key: 'length', label: '杆或绳长', min: 1, max: 5, step: 0.1 },
        { key: 'initialSpeed', label: '最低点初速度', min: 0, max: 20, step: 0.1 },
      ],
    };
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, solution }) });
  });

  await page.goto('/');
  await page.getByLabel('输入题目文字').fill('竖直圆周轻杆和轻绳题');
  await page.getByRole('button', { name: '识别文字题目' }).click();

  for (const [index, topic] of [
    { title: '轻杆竖直圆周运动', length: '杆长', constraint: '杆力（最高点）', constraintValue: '-10', critical: '6.32' },
    { title: '轻绳竖直圆周运动', length: '绳长', constraint: '绳中张力（最低点）', constraintValue: '+74', critical: '7.07' },
  ].entries()) {
    if (index > 0) {
      await page.getByLabel('输入题目文字').fill('竖直圆周轻杆和轻绳题');
      await page.getByRole('button', { name: '识别文字题目' }).click();
    }
    await page.getByRole('heading', { name: topic.title }).waitFor();
    await page.getByRole('button', { name: '选择这题' }).nth(topic.title.startsWith('轻杆') ? 0 : 1).click();
    await expect(page.getByRole('heading', { name: '核对题目' })).toBeVisible();
    await expect(page.locator('#review-parameters')).toContainText(topic.length);
    await expect(page.locator('#review-parameters')).toContainText('最低点初速度');
    await page.getByRole('button', { name: '确认并求解' }).click();
    await expect(page.getByRole('heading', { name: '答案与场景' })).toBeVisible();
    await expect(page.locator('#result-topic')).toHaveText(topic.title);
    await expect(page.locator('#answers')).toContainText(topic.critical);
    await expect(page.locator('#answers article').filter({ hasText: topic.constraint }).locator('strong')).toContainText(topic.constraintValue);
    await page.getByRole('button', { name: /求最低点临界初速度/ }).click();
    await expect(page.locator('[data-series="circle"]')).toHaveClass(/active/);
    await page.locator('[data-legend="constraint"]').click();
    await expect(page.locator('[data-series="constraint"]')).toHaveClass(/active/);
    await page.locator('[data-control="length"]').fill(topic.title.startsWith('轻杆') ? '2' : '3');
    await page.getByRole('button', { name: '应用参数' }).click();
    await expect(page.locator('[data-control="length"]')).toHaveValue(topic.title.startsWith('轻杆') ? '2' : '3');
    await page.getByRole('button', { name: '恢复原题' }).click();
    await expect(page.locator('[data-control="length"]')).toHaveValue('1');
    if (topic.title.startsWith('轻杆')) {
      await page.getByRole('button', { name: '解另一题' }).click();
    }
  }
});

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

test('首批六题型支持核对、双量纲曲线、调参和恢复', async ({ page }) => {
  const topics = [
    {
      id: 'uniform',
      topic: 'uniform-accelerated',
      title: '一维匀变速运动',
      statement: '物体以 2 m/s 初速度运动，加速度为 3 m/s²，运动 4 s。',
      parameters: {
        initialVelocity: { value: 2, unit: 'm/s' },
        duration: { value: 4, unit: 's' },
      },
      missingKey: 'acceleration',
      missingLabel: '加速度',
    },
    { id: 'newton', topic: 'newton-second-law', title: '牛顿第二定律', statement: '静止物体受 10 N 恒力，质量 2 kg，作用 3 s。', parameters: { force: { value: 10, unit: 'N' }, mass: { value: 2, unit: 'kg' }, duration: { value: 3, unit: 's' } } },
    { id: 'circuit', topic: 'circuit', title: '闭合电路', statement: '电动势 12 V，内阻 1 Ω，外电阻 5 Ω。', parameters: { emf: { value: 12, unit: 'V' }, internalResistance: { value: 1, unit: 'Ω' }, resistance: { value: 5, unit: 'Ω' } } },
    { id: 'gas', topic: 'gas-law-isothermal', title: '等温气体压缩', statement: '1 mol 理想气体初压 100 Pa，初体积 2 m³，等温压缩。', parameters: { moles: { value: 1, unit: 'mol' }, initialPressure: { value: 100, unit: 'Pa' }, initialVolume: { value: 2, unit: 'm³' } } },
    { id: 'double-slit', topic: 'double-slit-interference', title: '双缝干涉', statement: '波长 500 nm，缝距 0.2 mm，屏距 1 m。', parameters: { wavelengthNm: { value: 500, unit: 'nm' }, slitSeparationMm: { value: 0.2, unit: 'mm' }, screenDistanceM: { value: 1, unit: 'm' } } },
    { id: 'photoelectric', topic: 'photoelectric-threshold', title: '光电效应阈频', statement: '金属逸出功为 2 eV。', parameters: { workFunction: { value: 2, unit: 'eV' } } },
  ];

  await page.route('**/api/parse', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      ok: true,
      drafts: topics.map(item => ({
        id: item.id,
        source: 'text',
        statement: item.statement,
        topic: item.topic,
        parameters: item.parameters,
        questions: ['求解结果'],
        warnings: item.missingKey ? ['缺少加速度参数，请补充'] : [],
      })),
    }),
  }));
  await page.route('**/api/solve', route => {
    const body = route.request().postDataJSON();
    const topic = body.topic;
    const controlKey = Object.keys(body.parameters)[0];
    const quantity = body.parameters[controlKey];
    const adjusted = quantity?.value ?? 1;
    const solution = {
      draft: body,
      answers: [{ label: '求解结果', quantity: { value: adjusted, unit: quantity?.unit ?? '' } }],
      steps: [{ id: 'result', title: '代入公式', explanation: '使用题目参数完成计算。', formula: '按题型公式求解', seriesIds: ['main'] }],
      scene: {
        xLabel: '自变量',
        yLabel: '因变量',
        unit: '',
        xUnit: topic === 'double-slit-interference' ? 'm' : 's',
        yUnit: topic === 'circuit' ? 'V' : topic === 'photoelectric-threshold' ? 'Hz' : 'm',
        series: [
          { id: 'main', label: '计算曲线', kind: 'trajectory', points: [{ x: 0, y: 0 }, { x: 4, y: adjusted }] },
        ],
      },
      controls: [{ key: controlKey, label: '主参数', min: 0, max: 100, step: 0.1 }],
    };
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, solution }) });
  });

  await page.goto('/');
  await page.getByLabel('输入题目文字').fill('首批六题型');
  await page.getByRole('button', { name: '识别文字题目' }).click();
  await expect(page.getByRole('heading', { name: '选择要解的题目' })).toBeVisible();

  for (let index = 0; index < topics.length; index += 1) {
    if (index > 0) {
      await page.getByLabel('输入题目文字').fill(`首批题型 ${index + 1}`);
      await page.getByRole('button', { name: '识别文字题目' }).click();
      await expect(page.getByRole('heading', { name: '选择要解的题目' })).toBeVisible();
    }
    await expect(page.getByRole('heading', { name: topics[index].title })).toBeVisible();
    await page.getByRole('button', { name: '选择这题' }).nth(index).click();
    await expect(page.getByRole('heading', { name: '核对题目' })).toBeVisible();
    if (topics[index].missingKey) {
      await expect(page.locator(`[data-param="${topics[index].missingKey}"]`)).toBeVisible();
      await page.locator(`[data-param="${topics[index].missingKey}"]`).fill('3');
    }
    await page.getByRole('button', { name: '确认并求解' }).click();
    await expect(page.getByRole('heading', { name: '答案与场景' })).toBeVisible();
    await expect(page.locator('#plot svg')).toContainText('自变量');
    await expect(page.locator('#plot svg')).toContainText('因变量');
    await page.getByRole('button', { name: /代入公式/ }).click();
    await expect(page.locator('[data-series="main"]')).toHaveClass(/active/);

    if (index < topics.length - 1) {
      await page.getByRole('button', { name: '解另一题' }).click();
    }
  }

  await page.locator('[data-control]').fill('25');
  await page.getByRole('button', { name: '应用参数' }).click();
  await expect(page.locator('[data-control]')).toHaveValue('25');
  await page.getByRole('button', { name: '恢复原题' }).click();
  await expect(page.locator('[data-control]')).not.toHaveValue('25');
});

test('下一批四题型显示共享字段并支持联动、调参和恢复', async ({ page }) => {
  const topics = [
    {
      id: 'uniform-linear',
      topic: 'uniform-linear',
      title: '一维匀速运动',
      statement: '物体以 5 m/s 的速度运动 3 s。',
      parameters: {
        initialVelocity: { value: 5, unit: 'm/s' },
        duration: { value: 3, unit: 's' },
      },
      fields: [
        ['initialVelocity', '初速度', 'm/s'],
        ['duration', '时长', 's'],
      ],
    },
    {
      id: 'uniform-electric-field',
      topic: 'uniform-electric-field',
      title: '匀强电场中的粒子偏转',
      statement: '粒子在匀强电场中运动，忽略重力。',
      parameters: {
        charge: { value: 2, unit: 'C' },
        mass: { value: 3, unit: 'kg' },
        speed: { value: 5, unit: 'm/s' },
        duration: { value: 4, unit: 's' },
      },
      fields: [
        ['charge', '电荷量', 'C'],
        ['mass', '质量', 'kg'],
        ['electricFieldY', '电场强度（沿 y 轴）', 'N/C'],
        ['speed', '初速度', 'm/s'],
        ['duration', '时长', 's'],
      ],
      missingField: 'electricFieldY',
    },
    {
      id: 'spring-oscillator',
      topic: 'spring-oscillator',
      title: '弹簧振子',
      statement: '水平弹簧振子从最大位移处静止释放。',
      parameters: {
        springConstant: { value: 9, unit: 'N/m' },
        mass: { value: 1, unit: 'kg' },
        amplitude: { value: 2, unit: 'm' },
      },
      fields: [
        ['springConstant', '弹簧劲度系数', 'N/m'],
        ['mass', '质量', 'kg'],
        ['amplitude', '振幅', 'm'],
      ],
    },
    {
      id: 'inclined-plane',
      topic: 'inclined-plane',
      title: '光滑斜面下滑',
      statement: '物体由静止沿光滑斜面下滑。',
      parameters: {
        angle: { value: 30, unit: 'deg' },
        gravity: { value: 10, unit: 'm/s²' },
        duration: { value: 2, unit: 's' },
      },
      fields: [
        ['angle', '倾角', '°'],
        ['gravity', '重力加速度', 'm/s²'],
        ['duration', '时长', 's'],
      ],
    },
  ];

  await page.route('**/api/parse', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      ok: true,
      drafts: topics.map(topic => ({
        id: topic.id,
        source: 'text',
        statement: topic.statement,
        topic: topic.topic,
        parameters: topic.parameters,
        questions: ['求解结果'],
        warnings: topic.missingField ? ['未识别到电场强度'] : [],
      })),
    }),
  }));
  await page.route('**/api/solve', route => {
    const draft = route.request().postDataJSON();
    const parameterKeys = Object.keys(draft.parameters);
    const answerKey = draft.parameters.electricFieldY ? 'electricFieldY' : parameterKeys[0];
    const quantity = draft.parameters[answerKey];
    const adjusted = quantity.value;
    const solution = {
      draft,
      answers: [{ label: '求解结果', quantity: { value: adjusted, unit: quantity.unit } }],
      steps: [
        { id: 'calculate', title: '求解核心结果', explanation: '代入核对后的参数。', formula: '按题型关系求解', seriesIds: ['main'] },
        { id: 'check', title: '检查过程曲线', explanation: '查看结果随时间的变化。', formula: '', seriesIds: ['check'] },
      ],
      scene: {
        xLabel: '时间',
        yLabel: '位移',
        unit: '',
        xUnit: 's',
        yUnit: 'm',
        series: [
          { id: 'main', label: '运动曲线', kind: 'trajectory', points: [{ x: 0, y: 0 }, { x: 2, y: adjusted }] },
          { id: 'check', label: '参考线', kind: 'guide', points: [{ x: 0, y: 0 }, { x: 2, y: adjusted / 2 }] },
        ],
      },
      controls: parameterKeys.map(key => ({
        key,
        label: key,
        min: 0,
        max: 100,
        step: 1,
      })),
    };
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, solution }) });
  });

  await page.goto('/');
  for (let index = 0; index < topics.length; index += 1) {
    await page.getByLabel('输入题目文字').fill('下一批题型');
    await page.getByRole('button', { name: '识别文字题目' }).click();
    await expect(page.getByRole('heading', { name: '选择要解的题目' })).toBeVisible();
    for (const topic of topics) {
      await expect(page.locator('#draft-list')).toContainText(topic.title);
    }

    await page.getByRole('button', { name: '选择这题' }).nth(index).click();
    await expect(page.getByRole('heading', { name: '核对题目' })).toBeVisible();
    await expect(page.locator('#review-statement')).toHaveValue(topics[index].statement);
    for (const [key, label, unit] of topics[index].fields) {
      const field = page.locator('#review-parameters label').filter({ has: page.locator(`[data-param="${key}"]`) });
      await expect(field).toContainText(label);
      await expect(field.locator('.number-field > span')).toHaveText(unit);
    }
    if (topics[index].missingField) {
      await page.locator(`[data-param="${topics[index].missingField}"]`).fill('4');
    }
    await page.getByRole('button', { name: '确认并求解' }).click();
    await expect(page.getByRole('heading', { name: '答案与场景' })).toBeVisible();
    await expect(page.locator('#result-topic')).toHaveText(topics[index].title);
    await page.getByRole('button', { name: /求解核心结果/ }).click();
    await expect(page.locator('[data-series="main"]')).toHaveClass(/active/);
    await expect(page.locator('.step').first()).toHaveAttribute('aria-pressed', 'true');
    await page.locator('[data-legend="check"]').click();
    await expect(page.locator('[data-series="check"]')).toHaveClass(/active/);
    await expect(page.locator('.step').nth(1)).toHaveAttribute('aria-pressed', 'true');

    if (index === 1) {
      await page.locator('[data-control="electricFieldY"]').fill('8');
      await page.getByRole('button', { name: '应用参数' }).click();
      await expect(page.locator('#answers strong').first()).toContainText('8');
      await page.getByRole('button', { name: '恢复原题' }).click();
      await expect(page.locator('[data-control="electricFieldY"]')).toHaveValue('4');
      await expect(page.locator('#answers strong').first()).toContainText('4');
    }

    if (index < topics.length - 1) {
      await page.getByRole('button', { name: '解另一题' }).click();
    }
  }
});

test('第四批四题型保留8项并支持参数含义核对、图线联动和恢复', async ({ page }) => {
  const topics = [
    {
      id: 'inelastic',
      topic: 'collision-inelastic',
      title: '一维非弹性碰撞',
      statement: '物体 1 质量 2 kg、碰前速度 4 m/s，物体 2 质量 1 kg、碰前速度 -1 m/s，恢复系数为 0.5。',
      parameters: {
        m1: { value: 2, unit: 'kg' },
        m2: { value: 1, unit: 'kg' },
        v1: { value: 4, unit: 'm/s' },
        v2: { value: -1, unit: 'm/s' },
        restitution: { value: 0.5, unit: '1' },
      },
      fields: [
        ['m1', '物体 1 质量', 'kg'],
        ['m2', '物体 2 质量', 'kg'],
        ['v1', '物体 1 碰前速度', 'm/s'],
        ['v2', '物体 2 碰前速度', 'm/s'],
        ['restitution', '恢复系数', '无量纲'],
      ],
      adjustKey: 'restitution',
    },
    {
      id: 'friction',
      topic: 'sliding-friction',
      title: '滑动摩擦力',
      statement: '物体在水平面上匀速滑动，动摩擦因数 0.2，质量 5 kg，重力加速度 10 m/s²。',
      parameters: {
        frictionCoefficient: { value: 0.2, unit: '1' },
        mass: { value: 5, unit: 'kg' },
        gravity: { value: 10, unit: 'm/s²' },
      },
      fields: [
        ['frictionCoefficient', '动摩擦因数', '无量纲'],
        ['mass', '质量', 'kg'],
        ['gravity', '重力加速度', 'm/s²'],
      ],
      adjustKey: 'frictionCoefficient',
    },
    {
      id: 'resistance',
      topic: 'resistance-law',
      title: '电阻定律',
      statement: '室温下铜导线长度 2 m，直径 1 mm。',
      parameters: {
        length: { value: 2, unit: 'm' },
        diameter: { value: 1, unit: 'mm' },
      },
      fields: [
        ['length', '导线长度', 'm'],
        ['diameter', '导线直径', 'mm'],
      ],
      adjustKey: 'length',
    },
    {
      id: 'single-slit',
      topic: 'single-slit',
      title: '单缝衍射',
      statement: '单缝宽度 0.2 mm，波长 500 nm，缝屏距离 1 m。',
      parameters: {
        slitWidth: { value: 0.2, unit: 'mm' },
        wavelength: { value: 500, unit: 'nm' },
        screenDist: { value: 1, unit: 'm' },
      },
      fields: [
        ['slitWidth', '缝宽', 'mm'],
        ['wavelength', '光波长', 'nm'],
        ['screenDist', '缝屏距离', 'm'],
      ],
      adjustKey: 'screenDist',
    },
  ];
  const drafts = [...topics, ...topics.slice(0, 4)].map((topic, index) => ({
    id: `fourth-${index + 1}`,
    source: 'text',
    statement: topic.statement,
    topic: topic.topic,
    parameters: topic.parameters,
    questions: ['求解结果'],
    warnings: [],
  }));

  await page.route('**/api/parse', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ ok: true, drafts }),
  }));
  await page.route('**/api/solve', route => {
    const draft = route.request().postDataJSON();
    const topic = topics.find(item => item.topic === draft.topic)!;
    const quantity = draft.parameters[topic.adjustKey];
    const value = quantity.value;
    return route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        solution: {
          draft,
          answers: [{ label: '求解结果', quantity: { value, unit: quantity.unit } }],
          steps: [
            { id: 'result', title: '求解核心结果', explanation: '代入核对后的物理参数。', formula: '按题型公式求解', seriesIds: ['main'] },
            { id: 'reference', title: '检查参考曲线', explanation: '核对结果与图线的对应关系。', formula: '', seriesIds: ['reference'] },
          ],
          scene: {
            xLabel: '位置',
            yLabel: '相关量',
            unit: '',
            xUnit: 'm',
            yUnit: quantity.unit,
            series: [
              { id: 'main', label: '计算曲线', kind: 'trajectory', points: [{ x: 0, y: 0 }, { x: 2, y: value }] },
              { id: 'reference', label: '参考曲线', kind: 'guide', points: [{ x: 0, y: 0 }, { x: 2, y: value / 2 }] },
            ],
          },
          controls: Object.entries(draft.parameters).map(([key, parameter]) => ({
            key,
            label: key,
            min: 0,
            max: 100,
            step: 0.1,
          })),
        },
      }),
    });
  });

  await page.goto('/');
  await page.getByLabel('输入题目文字').fill('第四批题型');
  await page.getByRole('button', { name: '识别文字题目' }).click();
  await expect(page.getByRole('heading', { name: '选择要解的题目' })).toBeVisible();
  await expect(page.locator('#draft-list .draft')).toHaveCount(8);
  for (const topic of topics) {
    await expect(page.locator('#draft-list')).toContainText(topic.title);
  }

  await page.getByRole('button', { name: '选择这题' }).first().click();
  await expect(page.getByRole('heading', { name: '核对题目' })).toBeVisible();
  for (const [key, label, unit] of topics[0].fields) {
    const field = page.locator('#review-parameters label').filter({ has: page.locator(`[data-param="${key}"]`) });
    await expect(field).toContainText(label);
    await expect(field.locator('.parameter-description')).not.toBeEmpty();
    await expect(field.locator('.number-field > span')).toHaveText(unit);
  }
  await page.getByRole('button', { name: '确认并求解' }).click();
  await expect(page.getByRole('heading', { name: '答案与场景' })).toBeVisible();
  await expect(page.locator('#result-topic')).toHaveText('一维非弹性碰撞');
  await page.getByRole('button', { name: /求解核心结果/ }).click();
  await expect(page.locator('[data-series="main"]')).toHaveClass(/active/);
  await page.locator('[data-legend="reference"]').click();
  await expect(page.locator('[data-series="reference"]')).toHaveClass(/active/);
  await page.locator('[data-control="restitution"]').fill('0.8');
  await page.getByRole('button', { name: '应用参数' }).click();
  await expect(page.locator('#answers strong').first()).toContainText('0.8');
  await page.getByRole('button', { name: '恢复原题' }).click();
  await expect(page.locator('[data-control="restitution"]')).toHaveValue('0.5');
  await expect(page.locator('#answers strong').first()).toContainText('0.5');
});

test('第三批四题型显示共享字段并支持核对、场景联动和恢复', async ({ page }) => {
  const topics = [
    {
      id: 'circular',
      topic: 'uniform-circular-motion',
      title: '匀速圆周运动',
      statement: '物体以半径 3 m、角速度 4 rad/s 做匀速圆周运动，质量为 2 kg。',
      parameters: {
        radius: { value: 3, unit: 'm' },
        angularVelocity: { value: 4, unit: 'rad/s' },
      },
      fields: [
        ['radius', '半径', 'm'],
        ['angularVelocity', '角速度', 'rad/s'],
        ['mass', '质量', 'kg'],
      ],
      adjustKey: 'mass',
      missingField: 'mass',
    },
    {
      id: 'collision',
      topic: 'collision-elastic',
      title: '一维完全弹性碰撞',
      statement: '质量 2 kg 的物体以 5 m/s 运动，追上质量 3 kg、速度 1 m/s 的物体并发生完全弹性碰撞。',
      parameters: {
        m1: { value: 2, unit: 'kg' },
        m2: { value: 3, unit: 'kg' },
        v1: { value: 5, unit: 'm/s' },
        v2: { value: 1, unit: 'm/s' },
      },
      fields: [
        ['m1', '物体 1 质量', 'kg'],
        ['m2', '物体 2 质量', 'kg'],
        ['v1', '物体 1 碰前速度', 'm/s'],
        ['v2', '物体 2 碰前速度', 'm/s'],
      ],
      adjustKey: 'v1',
    },
    {
      id: 'composition',
      topic: 'force-composition',
      title: '两共点力的合成',
      statement: '两个共点力大小分别为 3 N 和 4 N，夹角为 90°。',
      parameters: {
        f1: { value: 3, unit: 'N' },
        f2: { value: 4, unit: 'N' },
        angleDeg: { value: 90, unit: 'deg' },
      },
      fields: [
        ['f1', '分力 1', 'N'],
        ['f2', '分力 2', 'N'],
        ['angleDeg', '两力夹角', '°'],
      ],
      adjustKey: 'angleDeg',
    },
    {
      id: 'combined-field',
      topic: 'em-combined-field',
      title: '匀强电磁场中的粒子运动',
      statement: '带电粒子沿 x 轴进入匀强电磁场，电场沿 y 轴、磁场沿 z 轴。',
      parameters: {
        charge: { value: 1, unit: 'C' },
        mass: { value: 2, unit: 'kg' },
        electricFieldY: { value: 3, unit: 'N/C' },
        magneticFieldZ: { value: 0.5, unit: 'T' },
        speed: { value: 4, unit: 'm/s' },
        duration: { value: 2, unit: 's' },
      },
      fields: [
        ['charge', '电荷量', 'C'],
        ['mass', '质量', 'kg'],
        ['electricFieldY', '电场强度（沿 y 轴）', 'N/C'],
        ['magneticFieldZ', '磁感应强度（沿 z 轴）', 'T'],
        ['speed', '初速度', 'm/s'],
        ['duration', '时长', 's'],
      ],
      adjustKey: 'magneticFieldZ',
    },
  ];

  await page.route('**/api/parse', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      ok: true,
      drafts: topics.map(topic => ({
        id: topic.id,
        source: 'text',
        statement: topic.statement,
        topic: topic.topic,
        parameters: topic.parameters,
        questions: ['求解结果'],
        warnings: topic.missingField ? ['未识别到质量'] : [],
      })),
    }),
  }));
  await page.route('**/api/solve', route => {
    const draft = route.request().postDataJSON();
    const topic = topics.find(item => item.topic === draft.topic)!;
    const quantity = draft.parameters[topic.adjustKey];
    const value = quantity.value;
    const solution = {
      draft,
      answers: [{ label: '求解结果', quantity: { value, unit: quantity.unit } }],
      steps: [
        { id: 'motion', title: '求解运动结果', explanation: '代入核对后的参数。', formula: '按题型关系求解', seriesIds: ['main'] },
        { id: 'reference', title: '检查参考场景', explanation: '对照场景曲线检查结果。', formula: '', seriesIds: ['reference'] },
      ],
      scene: {
        xLabel: '时间',
        yLabel: '位移',
        unit: '',
        xUnit: 's',
        yUnit: 'm',
        series: [
          { id: 'main', label: '运动曲线', kind: 'trajectory', points: [{ x: 0, y: 0 }, { x: 2, y: value }] },
          { id: 'reference', label: '参考曲线', kind: 'guide', points: [{ x: 0, y: 0 }, { x: 2, y: value / 2 }] },
        ],
      },
      controls: Object.entries(draft.parameters).map(([key, parameter]) => ({
        key,
        label: key,
        min: 0,
        max: 100,
        step: 1,
      })),
    };
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, solution }) });
  });

  await page.goto('/');
  for (let index = 0; index < topics.length; index += 1) {
    await page.getByLabel('输入题目文字').fill('第三批题型');
    await page.getByRole('button', { name: '识别文字题目' }).click();
    await expect(page.getByRole('heading', { name: '选择要解的题目' })).toBeVisible();
    for (const topic of topics) {
      await expect(page.locator('#draft-list')).toContainText(topic.title);
    }

    await page.getByRole('button', { name: '选择这题' }).nth(index).click();
    await expect(page.getByRole('heading', { name: '核对题目' })).toBeVisible();
    await expect(page.locator('#review-statement')).toHaveValue(topics[index].statement);
    for (const [key, label, unit] of topics[index].fields) {
      const field = page.locator('#review-parameters label').filter({ has: page.locator(`[data-param="${key}"]`) });
      await expect(field).toContainText(label);
      await expect(field.locator('.number-field > span')).toHaveText(unit);
    }
    if (topics[index].missingField) {
      await page.locator(`[data-param="${topics[index].missingField}"]`).fill('2');
    }
    await page.getByRole('button', { name: '确认并求解' }).click();
    await expect(page.getByRole('heading', { name: '答案与场景' })).toBeVisible();
    await expect(page.locator('#result-topic')).toHaveText(topics[index].title);
    await expect(page.locator('#plot svg')).toContainText('时间（s）');
    await expect(page.locator('#plot svg')).toContainText('位移（m）');

    await page.getByRole('button', { name: /求解运动结果/ }).click();
    await expect(page.locator('[data-series="main"]')).toHaveClass(/active/);
    await expect(page.locator('.step').first()).toHaveAttribute('aria-pressed', 'true');
    await page.locator('[data-legend="reference"]').click();
    await expect(page.locator('[data-series="reference"]')).toHaveClass(/active/);
    await expect(page.locator('.step').nth(1)).toHaveAttribute('aria-pressed', 'true');

    if (index === 0) {
      await page.locator('[data-control="mass"]').fill('8');
      await page.getByRole('button', { name: '应用参数' }).click();
      await expect(page.locator('#answers strong').first()).toContainText('8');
      await page.getByRole('button', { name: '恢复原题' }).click();
      await expect(page.locator('[data-control="mass"]')).toHaveValue('2');
      await expect(page.locator('#answers strong').first()).toContainText('2');
    }

    if (index < topics.length - 1) {
      await page.getByRole('button', { name: '解另一题' }).click();
    }
  }
});

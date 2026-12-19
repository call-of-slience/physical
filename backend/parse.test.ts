// POST /api/parse 的测试：文本识题、照片 OCR、多题拆分、参数与警告、结构化错误。
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import test from 'node:test';
import { handleParse } from './parse.ts';
import { closeOcr } from './ocr/engine.ts';

const ENDPOINT = 'http://localhost/api/parse';
const FIXTURES = new URL('./fixtures/', import.meta.url);

function postJson(body: unknown): Promise<Response> {
  return handleParse(new Request(ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }));
}

function postPhoto(name: string, field = 'photo', mode: 'local' | 'ai' = 'local'): Promise<Response> {
  const form = new FormData();
  const bytes = readFileSync(new URL(name, FIXTURES));
  form.append(field, new Blob([bytes], { type: name.endsWith('.png') ? 'image/png' : 'image/jpeg' }), name);
  return handleParse(new Request(ENDPOINT, { method: 'POST', body: form }), mode);
}

test('AI 识题使用服务端配置，保留多题与未知题型并处理上游错误', async () => {
  const keys = ['PHYSICAL_AI_BASE_URL', 'PHYSICAL_AI_MODEL', 'PHYSICAL_AI_API_KEY'];
  const previous = keys.map(key => process.env[key]);
  let upstreamStatus = 200;
  let content = JSON.stringify([
    '从高20 m处以10 m/s的速度水平抛出小球，取g=10 m/s²，求落地时间。',
    '轻杆绕固定点无摩擦转动，杆长［看不清］。',
  ]);
  let received: { path?: string; auth?: string; body: string } | undefined;
  const mock = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    received = { path: request.url, auth: request.headers.authorization, body: Buffer.concat(chunks).toString() };
    response.writeHead(upstreamStatus, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ choices: [{ message: { content } }] }));
  });
  mock.listen(0, '127.0.0.1');
  try {
    await once(mock, 'listening');
    process.env.PHYSICAL_AI_API_KEY = '';
    const unconfigured = await postPhoto('projectile.png', 'photo', 'ai');
    assert.equal(unconfigured.status, 503);
    const address = mock.address();
    assert.ok(address && typeof address !== 'string');
    process.env.PHYSICAL_AI_BASE_URL = `http://127.0.0.1:${address.port}/custom/v1/`;
    process.env.PHYSICAL_AI_MODEL = 'test-vision';
    process.env.PHYSICAL_AI_API_KEY = 'test-token';
    const result = await json(await postPhoto('projectile.png', 'photo', 'ai'));
    assert.ok(result.ok);
    assert.deepEqual(result.drafts.map(draft => draft.topic), ['horizontal-projectile', 'unknown']);
    assert.equal(result.drafts[0].parameters.height.value, 20);
    assert.ok(result.drafts[1].warnings.some(warning => warning.includes('模糊内容')));
    assert.equal(received?.path, '/custom/v1/chat/completions');
    assert.equal(received?.auth, 'Bearer test-token');
    const request = JSON.parse(received!.body);
    assert.equal(request.model, 'test-vision');
    assert.match(request.messages[1].content[0].image_url.url, /^data:image\/jpeg;base64,/);

    content = 'not JSON';
    const invalid = await json(await postPhoto('projectile.png', 'photo', 'ai'));
    assert.ok(!invalid.ok);
    assert.equal(invalid.error.code, 'AI_INVALID_RESPONSE');
    upstreamStatus = 429;
    const limited = await postPhoto('projectile.png', 'photo', 'ai');
    assert.equal(limited.status, 429);
    const failure = await json(limited);
    assert.ok(!failure.ok);
    assert.equal(failure.error.code, 'AI_RATE_LIMIT');
  } finally {
    keys.forEach((key, index) => {
      if (previous[index] === undefined) delete process.env[key];
      else process.env[key] = previous[index];
    });
    await new Promise<void>(resolve => mock.close(() => resolve()));
  }
});

async function json(response: Response) {
  return response.json() as Promise<
    | { ok: true; drafts: import('./../shared/contracts.ts').ProblemDraft[] }
    | { ok: false; error: { code: string; message: string } }
  >;
}

test.after(async () => {
  await closeOcr();
});

const releaseStem = '长为l的轻杆竖直放置，上端固定质量为m的小球，下端连接在水平地面的固定点，无摩擦转动。受轻微扰动后，小球和杆从静止开始一起运动。当两者间弹力为0时，小球脱离轻杆。重力加速度为g，不计空气阻力。';
const releaseQuestions = `（1）求小球接触地面瞬间的速度大小。
（2）求落地速度与水平面夹角α的正切值。
（3）小球与地面碰撞前后，竖直方向分速度大小相等、方向相反，水平方向分速度相等。碰撞后瞬间，弹射装置使小球分裂成两部分，两部分速度方向均与小球分裂前瞬间的速度方向成θ角，0<θ<π/2。设两部分质量之比为k，弹射装置释放的能量为E。
（i）求E与k的关系。
（ii）当E最小时，若分裂后两部分第一次落地时刻相同，求两部分第一次落地点的间距d。`;

test('最高点释放的三个小问共用题干，字母题不补造数值，下一大题独立', async () => {
  const text = [releaseStem, releaseQuestions, '2. 从高20 m处以10 m/s的速度水平抛出小球，取g=10 m/s²，求落地时间。'].join('\n');
  const result = await json(await postJson({ text }));
  assert.ok(result.ok);
  assert.deepEqual(result.drafts.map(d => d.topic), ['rod-release-split', 'horizontal-projectile']);
  assert.deepEqual(result.drafts[0].parameters, {});
  assert.equal(result.drafts[0].questions.length, 4);
  assert.match(result.drafts[0].statement, /落地点的间距/);
});

test('最高点释放支持纯脱杆和带数值的反弹分裂', async () => {
  const stem = releaseStem.replace('长为l', '长为1 m').replace('质量为m', '质量为2 kg').replace('为g', '为10 m/s²');
  const simple = await json(await postJson({ text: stem + '求小球落地速率。' }));
  assert.ok(simple.ok);
  assert.equal(simple.drafts[0].topic, 'rod-release');
  const parameters = { length: { value: 1, unit: 'm' }, gravity: { value: 10, unit: 'm/s²' } };
  assert.deepEqual(simple.drafts[0].parameters, parameters);
  const result = await json(await postJson({ text: stem + releaseQuestions.replace('成θ角', '成θ=30°角').replace('之比为k', '之比为k=2') }));
  assert.ok(result.ok);
  assert.equal(result.drafts[0].topic, 'rod-release-split');
  assert.deepEqual(result.drafts[0].parameters, {
    ...parameters, mass: { value: 2, unit: 'kg' }, angle: { value: 30, unit: 'deg' }, massRatio: { value: 2, unit: '1' },
  });
});

test('分裂半角范围不是已知数值，质量比可用比例表示', async () => {
  const result = await json(await postJson({ text: releaseStem + releaseQuestions
    .replace('0<θ<π/2', '0°＜θ＜90°')
    .replace('之比为k', '之比为k=2:3') }));
  assert.ok(result.ok);
  assert.equal(result.drafts[0].topic, 'rod-release-split');
  assert.deepEqual(result.drafts[0].parameters, { massRatio: { value: 2 / 3, unit: '1' } });
});

test('不符合零杆力脱离或空间分裂条件的题目不套用公式', async () => {
  for (const text of [
    releaseStem.replace('为0时', '为10 N时'),
    releaseStem.replace('不计空气阻力', '考虑空气阻力'),
    releaseStem.replace('无摩擦', '有摩擦'),
    releaseStem.replace('水平地面的固定点', '离地高度为h的固定点') + '求首次落地速率。',
    releaseStem + releaseQuestions.replace('方向相反', '方向相同'),
    releaseStem + releaseQuestions.replace('水平方向分速度相等', '水平分速度减半'),
    releaseStem + releaseQuestions + '分裂后仍在原竖直平面内运动。',
    '轻杆竖直放置，上端固定小球，小球内安装弹射装置，求速度。',
  ]) {
    const result = await json(await postJson({ text }));
    assert.ok(result.ok);
    assert.equal(result.drafts[0].topic, 'unknown', text);
  }
});

test('最低点题可以忽略空气阻力，并提示缺少的重力加速度', async () => {
  const result = await json(await postJson({ text: '轻杆末端小球在竖直平面内做圆周运动，在最低点以初速度8 m/s出发，杆长1 m，质量1 kg，忽略空气阻力，求最高点速度。' }));
  assert.ok(result.ok);
  assert.equal(result.drafts[0].topic, 'vertical-circle-rod');
  assert.deepEqual(result.drafts[0].warnings, ['未识别到重力加速度，请补充。']);
});

test('低清小图改用本地中文模型，一张题图的三个小问保留在同一份草稿', async () => {
  const result = await json(await postPhoto('rod-release-small.png'));
  assert.ok(result.ok);
  assert.equal(result.drafts.length, 1);
  const [draft] = result.drafts;
  assert.equal(draft.topic, 'rod-release-split');
  assert.equal(draft.source, 'photo');
  assert.equal(draft.questions.length, 4);
  assert.deepEqual(draft.parameters, {});
  assert.ok(draft.warnings.some(item => item.includes('图片较小')));
});

test('文本单题：平抛题提取全部参数和求解要求', async () => {
  const response = await postJson({ text: '从高20 m处以10 m/s的速度水平抛出小球，取g=10 m/s²，求落地时间和水平射程。' });
  assert.equal(response.status, 200);
  const result = await json(response);
  assert.ok(result.ok);
  assert.equal(result.drafts.length, 1);
  const [draft] = result.drafts;
  assert.equal(draft.source, 'text');
  assert.equal(draft.topic, 'horizontal-projectile');
  assert.deepEqual(draft.parameters, {
    height: { value: 20, unit: 'm' },
    speed: { value: 10, unit: 'm/s' },
    gravity: { value: 10, unit: 'm/s²' },
  });
  assert.deepEqual(draft.questions, ['落地时间', '水平射程']);
  assert.deepEqual(draft.warnings, []);
});

test('文本多题：按题号拆成三道题，题型和参数各自正确', async () => {
  const response = await postJson({
    text: [
      '1. 从高20 m处以10 m/s的速度水平抛出小球，取g=10 m/s²，求落地时间和水平射程。',
      '2. 一质量为m=0.1 kg、电荷量q=0.05 C的小球以v=4 m/s的速度垂直进入磁感应强度B=0.5 T的匀强磁场，求小球在磁场中运动的轨道半径。',
      '3. 光从折射率n1=1的介质射入折射率n2=1.5的介质，入射角为30°，求折射角。',
    ].join('\n'),
  });
  const result = await json(response);
  assert.ok(result.ok);
  assert.deepEqual(result.drafts.map((draft) => draft.topic), [
    'horizontal-projectile',
    'uniform-magnetic-field',
    'plane-refraction',
  ]);
  assert.deepEqual(result.drafts[1].parameters, {
    mass: { value: 0.1, unit: 'kg' },
    charge: { value: 0.05, unit: 'C' },
    speed: { value: 4, unit: 'm/s' },
    field: { value: 0.5, unit: 'T' },
  });
  assert.deepEqual(result.drafts[2].parameters, {
    n1: { value: 1, unit: '1' },
    n2: { value: 1.5, unit: '1' },
    angle: { value: 30, unit: 'deg' },
  });
  assert.deepEqual(result.drafts.map((draft) => draft.id), ['text-1', 'text-2', 'text-3']);
});

test('磁场题：电荷量和磁感应强度保留负号', async () => {
  const response = await postJson({ text: '一质量为2 kg的带电小球，电荷量q=-3 C，以v=1 m/s的速度进入B=-2 T的匀强磁场，求轨道半径。' });
  const result = await json(response);
  assert.ok(result.ok);
  assert.deepEqual(result.drafts[0].parameters.charge, { value: -3, unit: 'C' });
  assert.deepEqual(result.drafts[0].parameters.field, { value: -2, unit: 'T' });
});

test('缺失的数值不编造：参数留空并给出警告', async () => {
  const response = await postJson({ text: '从高20 m处以10 m/s的速度水平抛出小球，求落地时间。' });
  const result = await json(response);
  assert.ok(result.ok);
  const [draft] = result.drafts;
  assert.equal(draft.topic, 'horizontal-projectile');
  assert.equal('gravity' in draft.parameters, false);
  assert.deepEqual(draft.warnings, ['未识别到重力加速度，请补充。']);
});

test('扩展题型：匀变速运动提取参数并保留缺失量', async () => {
  const response = await postJson({ text: '物体初速度v0=5 m/s，以加速度a=2 m/s²匀变速运动t=3 s，求末速度和位移。' });
  const result = await json(response);
  assert.ok(result.ok);
  assert.equal(result.drafts[0].topic, 'uniform-accelerated');
  assert.deepEqual(result.drafts[0].parameters, {
    initialVelocity: { value: 5, unit: 'm/s' },
    acceleration: { value: 2, unit: 'm/s²' },
    duration: { value: 3, unit: 's' },
  });

  const missing = await postJson({ text: '物体以初速度匀变速运动，已知加速度为2 m/s²和运动时长为3 s，求末速度和位移。' });
  const missingResult = await json(missing);
  assert.ok(missingResult.ok);
  assert.equal(missingResult.drafts[0].topic, 'uniform-accelerated');
  assert.equal('initialVelocity' in missingResult.drafts[0].parameters, false);
  assert.deepEqual(missingResult.drafts[0].warnings, ['未识别到初速度，请补充。']);
});

test('显式负号：负初速度、负加速度和负合力保留符号', async () => {
  const accelerated = await postJson({ text: '物体初速度v0=-5 m/s，以加速度a=-2 m/s²匀变速运动t=3 s，求末速度和位移。' });
  const acceleratedResult = await json(accelerated);
  assert.ok(acceleratedResult.ok);
  assert.deepEqual(acceleratedResult.drafts[0].parameters.initialVelocity, { value: -5, unit: 'm/s' });
  assert.deepEqual(acceleratedResult.drafts[0].parameters.acceleration, { value: -2, unit: 'm/s²' });

  const newton = await postJson({ text: '物体由静止出发，受恒定合力F=-10 N，质量m=2 kg，运动时间t=4 s，求加速度和末速度。' });
  const newtonResult = await json(newton);
  assert.ok(newtonResult.ok);
  assert.deepEqual(newtonResult.drafts[0].parameters.force, { value: -10, unit: 'N' });
});

test('扩展题型：牛顿定律、电路、气体、双缝和光电效应', async () => {
  const cases = [
    ['物体由静止出发，受恒定合力F=10 N，质量m=2 kg，运动时间t=4 s，求加速度和末速度。', 'newton-second-law', {
      force: { value: 10, unit: 'N' }, mass: { value: 2, unit: 'kg' }, duration: { value: 4, unit: 's' },
    }],
    ['闭合电路电动势E=6 V，内阻r=1 Ω，外电阻R=5 Ω，求电流和路端电压。', 'circuit', {
      emf: { value: 6, unit: 'V' }, internalResistance: { value: 1, unit: 'Ω' }, resistance: { value: 5, unit: 'Ω' },
    }],
    ['一定量理想气体n=2 mol，初始压强p0=100 Pa，初始体积V0=0.5 m³，等温压缩至初始体积的一半，求末压强。', 'gas-law-isothermal', {
      moles: { value: 2, unit: 'mol' }, initialPressure: { value: 100, unit: 'Pa' }, initialVolume: { value: 0.5, unit: 'm³' },
    }],
    ['光的波长λ=500 nm，双缝间距d=1 mm，屏距L=2 m，求相邻亮纹间距。', 'double-slit-interference', {
      wavelengthNm: { value: 500, unit: 'nm' }, slitSeparationMm: { value: 1, unit: 'mm' }, screenDistanceM: { value: 2, unit: 'm' },
    }],
    ['某金属的逸出功W=2 eV，求光电效应的极限频率。', 'photoelectric-threshold', {
      workFunction: { value: 2, unit: 'eV' },
    }],
  ] as const;
  for (const [text, topic, parameters] of cases) {
    const result = await json(await postJson({ text }));
    assert.ok(result.ok);
    assert.equal(result.drafts[0].topic, topic);
    assert.deepEqual(result.drafts[0].parameters, parameters);
  }
});

test('首批范围之外不误识别为支持题型', async () => {
  for (const text of [
    '一定量理想气体n=2 mol，初始压强p0=100 Pa，初始体积V0=0.5 m³，等温压缩至初始体积的三分之一，求末压强。',
    '一定量理想气体等温膨胀至初始体积的两倍，初始压强p0=100 Pa，求末压强。',
    '一定量理想气体n=2 mol，初始压强p0=100 Pa，初始体积V0=0.5 m³，等温压缩至初始体积的四分之一，求末压强。',
  ]) {
    const result = await json(await postJson({ text }));
    assert.ok(result.ok);
    assert.equal(result.drafts[0].topic, 'unknown');
  }
});

test('弱关键词与错误约束不能归入新增章节', async () => {
  for (const text of [
    '物体初速度为5 m/s，运动后求末速度。',
    '一个回路中电流为2 A，求通过导线的电流。',
    '光的波长λ=500 nm，求相邻亮纹间距。',
    '光子的频率为5×10^14 Hz，求光电子的动能。',
    '物体初速度为5 m/s，受恒定合力F=10 N，质量m=2 kg，运动时间t=4 s，由静止出发求末速度。',
  ]) {
    const result = await json(await postJson({ text }));
    assert.ok(result.ok);
    assert.equal(result.drafts[0].topic, 'unknown');
  }
});

test('下一批四类题型：识别参数并保留符号', async () => {
  const cases = [
    ['物体沿x轴做匀速直线运动，初速度v0=-5 m/s，运动时间t=4 s，求位移。', 'uniform-linear', {
      initialVelocity: { value: -5, unit: 'm/s' }, duration: { value: 4, unit: 's' },
    }],
    ['带电粒子质量m=2 kg，以初速度v0=4 m/s沿+x方向射入沿+y方向的匀强电场，电荷量q=-3 C，电场强度Ey=-2 N/C，运动时间t=3 s，忽略重力，求竖直偏移和竖直加速度。', 'uniform-electric-field', {
      charge: { value: -3, unit: 'C' }, mass: { value: 2, unit: 'kg' }, electricFieldY: { value: -2, unit: 'N/C' },
      speed: { value: 4, unit: 'm/s' }, duration: { value: 3, unit: 's' },
    }],
    ['水平无阻尼弹簧振子质量m=1 kg，弹簧劲度系数k=4 N/m，振幅A=0.2 m，从正最大位移处静止释放，求周期。', 'spring-oscillator', {
      springConstant: { value: 4, unit: 'N/m' }, mass: { value: 1, unit: 'kg' }, amplitude: { value: 0.2, unit: 'm' },
    }],
    ['物体在倾角θ=30°的光滑斜面上由静止沿斜面下滑，取重力加速度g=10 m/s²，运动时间t=2 s，求沿斜面加速度和位移。', 'inclined-plane', {
      angle: { value: 30, unit: 'deg' }, gravity: { value: 10, unit: 'm/s²' }, duration: { value: 2, unit: 's' },
    }],
  ] as const;
  for (const [text, topic, parameters] of cases) {
    const result = await json(await postJson({ text }));
    assert.ok(result.ok);
    assert.equal(result.drafts[0].topic, topic);
    assert.deepEqual(result.drafts[0].parameters, parameters);
    assert.deepEqual(result.drafts[0].warnings, []);
  }
});

test('下一批题型：缺少的参数留空并逐项警告', async () => {
  const cases = [
    ['物体沿x轴做匀速直线运动，初速度v0=5 m/s，求位移。', 'uniform-linear', '未识别到运动时长，请补充。'],
    ['带电粒子质量m=2 kg，以初速度v0=4 m/s沿+x方向射入沿+y方向的匀强电场，电场强度Ey=2 N/C，运动时间t=3 s，忽略重力，求竖直偏移。', 'uniform-electric-field', '未识别到电荷量，请补充。'],
    ['水平无阻尼弹簧振子质量m=1 kg，弹簧劲度系数k=4 N/m，从正最大位移处静止释放，求周期。', 'spring-oscillator', '未识别到振幅，请补充。'],
    ['物体在倾角θ=30°的光滑斜面上由静止沿斜面下滑，运动时间t=2 s，求沿斜面加速度和位移。', 'inclined-plane', '未识别到重力加速度，请补充。'],
  ] as const;
  for (const [text, topic, warning] of cases) {
    const result = await json(await postJson({ text }));
    assert.ok(result.ok);
    assert.equal(result.drafts[0].topic, topic);
    assert.deepEqual(result.drafts[0].warnings, [warning]);
  }
});

test('下一批题型：超出支持范围及与既有题型相近的题目不误判', async () => {
  const cases = [
    ['物体沿x轴做匀变速直线运动，初速度v0=5 m/s，加速度a=2 m/s²，求位移。', 'uniform-accelerated'],
    ['带电粒子沿+x方向射入沿+x方向的匀强电场，忽略重力，求运动轨迹。', 'unknown'],
    ['竖直无阻尼弹簧振子质量m=1 kg，弹簧劲度系数k=4 N/m，从正最大位移处静止释放，求周期。', 'unknown'],
    ['物体在倾角θ=30°的粗糙斜面上由静止下滑，运动时间t=2 s，求位移。', 'unknown'],
    ['一个物体在斜面上匀速下滑，求摩擦力。', 'unknown'],
  ] as const;
  for (const [text, topic] of cases) {
    const result = await json(await postJson({ text }));
    assert.ok(result.ok);
    assert.equal(result.drafts[0].topic, topic);
  }
});

test('多题和题目数量上限：四类新题型均按题号拆分，最多保留20题', async () => {
  const statements = [
    '物体沿x轴做匀速直线运动，初速度v0=5 m/s，运动时间t=2 s，求位移。',
    '带电粒子质量m=2 kg，以初速度v0=4 m/s沿+x方向射入沿+y方向的匀强电场，电荷量q=3 C，电场强度Ey=2 N/C，运动时间t=3 s，忽略重力，求竖直偏移。',
    '水平无阻尼弹簧振子质量m=1 kg，弹簧劲度系数k=4 N/m，振幅A=0.2 m，从正最大位移处静止释放，求周期。',
    '物体在倾角θ=30°的光滑斜面上由静止沿斜面下滑，取重力加速度g=10 m/s²，运动时间t=2 s，求沿斜面位移。',
  ];
  const text = Array.from({ length: 21 }, (_, index) => `${index + 1}. ${statements[index % statements.length]}`).join('\n');
  const result = await json(await postJson({ text }));
  assert.ok(result.ok);
  assert.equal(result.drafts.length, 20);
  assert.deepEqual(result.drafts.slice(0, 4).map((draft) => draft.topic), [
    'uniform-linear', 'uniform-electric-field', 'spring-oscillator', 'inclined-plane',
  ]);
  assert.equal(result.drafts[19].id, 'text-20');
});

test('折射题：只给出一个折射率时，两个折射率都留空并说明', async () => {
  const response = await postJson({ text: '一束光从空气射入折射率n=1.5的透明介质，入射角为30°，求折射角。' });
  const result = await json(response);
  assert.ok(result.ok);
  const [draft] = result.drafts;
  assert.deepEqual(draft.parameters, { angle: { value: 30, unit: 'deg' } });
  assert.deepEqual(draft.warnings, ['未识别到入射介质的折射率，请补充。', '未识别到折射介质的折射率，请补充。']);
});

test('无法判断题型：topic 为 unknown，参数为空', async () => {
  const response = await postJson({ text: '一个物体在斜面上匀速下滑，求摩擦力。' });
  const result = await json(response);
  assert.ok(result.ok);
  const [draft] = result.drafts;
  assert.equal(draft.topic, 'unknown');
  assert.deepEqual(draft.parameters, {});
  assert.equal(draft.warnings.some((warning) => warning.includes('无法判断题型')), true);
});

test('照片成功：真实中文题目图片经 OCR 生成可核对的草稿', async () => {
  const response = await postPhoto('photo-two-problems.jpg');
  assert.equal(response.status, 200);
  const result = await json(response);
  assert.ok(result.ok);
  assert.equal(result.drafts.length, 2);
  assert.ok(result.drafts.every((draft) => draft.source === 'photo'));
  const [projectile, magnetic] = result.drafts;
  assert.equal(projectile.topic, 'horizontal-projectile');
  assert.deepEqual(projectile.parameters, {
    height: { value: 20, unit: 'm' },
    speed: { value: 10, unit: 'm/s' },
    gravity: { value: 10, unit: 'm/s²' },
  });
  assert.deepEqual(projectile.questions, ['落地时间', '水平射程']);
  assert.equal(magnetic.topic, 'uniform-magnetic-field');
  assert.deepEqual(magnetic.parameters, {
    mass: { value: 0.1, unit: 'kg' },
    charge: { value: 0.05, unit: 'C' },
    speed: { value: 4, unit: 'm/s' },
    field: { value: 0.5, unit: 'T' },
  });
  // 题面保留 OCR 原文，便于用户核对识别结果。
  assert.equal(projectile.statement.includes('水平抛出小球'), true);
});

test('照片多题：三道不同题型的题目各自成稿', async () => {
  const response = await postPhoto('three-problems.png');
  const result = await json(response);
  assert.ok(result.ok);
  assert.deepEqual(result.drafts.map((draft) => draft.topic), [
    'horizontal-projectile',
    'uniform-magnetic-field',
    'plane-refraction',
  ]);
  assert.deepEqual(result.drafts.map((draft) => draft.id), ['photo-1', 'photo-2', 'photo-3']);
});

test('照片识别：真实新增题型匀变速运动经 OCR 成稿', async () => {
  const response = await postPhoto('uniform-accelerated.png');
  assert.equal(response.status, 200);
  const result = await json(response);
  assert.ok(result.ok);
  assert.equal(result.drafts.length, 1);
  assert.equal(result.drafts[0].topic, 'uniform-accelerated');
  assert.equal(result.drafts[0].source, 'photo');
  assert.equal(result.drafts[0].statement.includes('匀变速'), true);
});

test('照片识别：真实匀强电场题经 OCR 保留正负参数', async () => {
  const response = await postPhoto('uniform-electric-field.png');
  assert.equal(response.status, 200);
  const result = await json(response);
  assert.ok(result.ok);
  assert.equal(result.drafts.length, 1);
  assert.equal(result.drafts[0].topic, 'uniform-electric-field');
  assert.equal(result.drafts[0].source, 'photo');
  assert.deepEqual(result.drafts[0].parameters, {
    charge: { value: -3, unit: 'C' },
    mass: { value: 2, unit: 'kg' },
    electricFieldY: { value: -2, unit: 'N/C' },
    speed: { value: 4, unit: 'm/s' },
    duration: { value: 3, unit: 's' },
  });
});

test('照片识别：真实第四批题型经 OCR 成稿', async () => {
  const response = await postPhoto('fourth-batch.png');
  assert.equal(response.status, 200);
  const result = await json(response);
  assert.ok(result.ok);
  assert.deepEqual(result.drafts.map((draft) => draft.topic), [
    'resistance-law',
    'sliding-friction',
  ]);
  assert.equal(result.drafts.every((draft) => draft.source === 'photo'), true);
});

test('照片失败：空白照片返回结构化错误', async () => {
  const response = await postPhoto('photo-blank.jpg');
  assert.equal(response.status, 422);
  assert.deepEqual(await json(response), {
    ok: false,
    error: { code: 'NO_TEXT_FOUND', message: '照片中没有识别到文字，请拍清楚题目后再试。' },
  });
});

test('照片失败：不是图片的文件', async () => {
  const form = new FormData();
  form.append('photo', new Blob([new TextEncoder().encode('这不是图片')], { type: 'image/png' }), 'x.png');
  const response = await handleParse(new Request(ENDPOINT, { method: 'POST', body: form }));
  assert.equal(response.status, 422);
  const result = await json(response);
  assert.ok(!result.ok);
  assert.equal(result.error.code, 'PHOTO_UNREADABLE');
});

test('请求失败：缺少 photo 字段', async () => {
  const response = await postPhoto('photo-blank.jpg', 'file');
  assert.equal(response.status, 400);
  const result = await json(response);
  assert.ok(!result.ok);
  assert.equal(result.error.code, 'MISSING_PHOTO');
});

test('请求失败：JSON 无效、缺少 text、text 为空', async () => {
  const invalid = await handleParse(new Request(ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{not json',
  }));
  assert.equal(invalid.status, 400);
  assert.equal((await json(invalid) as { error: { code: string } }).error.code, 'INVALID_JSON');

  const missing = await postJson({});
  assert.equal(missing.status, 400);
  assert.equal((await json(missing) as { error: { code: string } }).error.code, 'INVALID_REQUEST');

  const empty = await postJson({ text: '  \n ' });
  assert.equal(empty.status, 422);
  assert.equal((await json(empty) as { error: { code: string } }).error.code, 'EMPTY_INPUT');
});

test('请求失败：方法和不支持的Content-Type', async () => {
  const get = await handleParse(new Request(ENDPOINT, { method: 'GET' }));
  assert.equal(get.status, 405);
  assert.equal((await json(get) as { error: { code: string } }).error.code, 'METHOD_NOT_ALLOWED');

  const plain = await handleParse(new Request(ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'text/plain' },
    body: '题目',
  }));
  assert.equal(plain.status, 415);
  assert.equal((await json(plain) as { error: { code: string } }).error.code, 'UNSUPPORTED_MEDIA_TYPE');
});

test('请求失败：超过大小上限的请求体', async () => {
  const big = '题'.repeat(70000);
  const response = await postJson({ text: big });
  assert.equal(response.status, 413);
  assert.equal((await json(response) as { error: { code: string } }).error.code, 'PAYLOAD_TOO_LARGE');
});

test('第三批题型：匀速圆周运动提取参数并保留缺失量', async () => {
  const response = await postJson({
    text: '物体做匀速圆周运动，半径R=2 m，角速度ω=3 rad/s，质量m=4 kg，求线速度、周期和向心力。',
  });
  const result = await json(response);
  assert.ok(result.ok);
  assert.equal(result.drafts[0].topic, 'uniform-circular-motion');
  assert.deepEqual(result.drafts[0].parameters, {
    radius: { value: 2, unit: 'm' },
    angularVelocity: { value: 3, unit: 'rad/s' },
    mass: { value: 4, unit: 'kg' },
  });
  assert.deepEqual(result.drafts[0].warnings, []);

  const missing = await postJson({
    text: '物体做匀速圆周运动，半径R=2 m，质量m=4 kg，求线速度和周期。',
  });
  const missingResult = await json(missing);
  assert.ok(missingResult.ok);
  assert.equal(missingResult.drafts[0].topic, 'uniform-circular-motion');
  assert.equal('angularVelocity' in missingResult.drafts[0].parameters, false);
  assert.deepEqual(missingResult.drafts[0].warnings, ['未识别到角速度，请补充。']);
});

test('第三批题型：完全弹性碰撞保留速度符号和碰撞关系', async () => {
  const response = await postJson({
    text: '物体1和物体2在一维轨道上发生完全弹性碰撞，碰撞前物体1在左侧，物体1质量m1=2 kg，碰前速度v1=4 m/s，物体2质量m2=1 kg，碰前速度v2=-1 m/s，求碰后速度。',
  });
  const result = await json(response);
  assert.ok(result.ok);
  assert.equal(result.drafts[0].topic, 'collision-elastic');
  assert.deepEqual(result.drafts[0].parameters, {
    m1: { value: 2, unit: 'kg' },
    m2: { value: 1, unit: 'kg' },
    v1: { value: 4, unit: 'm/s' },
    v2: { value: -1, unit: 'm/s' },
  });
});

test('第三批题型：共点力和电磁复合场提取带符号参数', async () => {
  const force = await postJson({
    text: '两分力共点，分力1 F1=3 N沿+x方向，分力2 F2=-4 N与分力1夹角θ=90°，求合力大小。',
  });
  const forceResult = await json(force);
  assert.ok(forceResult.ok);
  assert.equal(forceResult.drafts[0].topic, 'force-composition');
  assert.deepEqual(forceResult.drafts[0].parameters, {
    f1: { value: 3, unit: 'N' },
    f2: { value: -4, unit: 'N' },
    angleDeg: { value: 90, unit: 'deg' },
  });

  const em = await postJson({
    text: '带电粒子沿+x方向射入匀强电磁复合场，质量m=2 kg，电荷量q=-3 C，速率v=4 m/s，电场沿+y方向且Ey=-2 N/C，磁场沿+z方向且Bz=1 T，运动时间t=3 s，忽略重力，求末位置和末速率。',
  });
  const emResult = await json(em);
  assert.ok(emResult.ok);
  assert.equal(emResult.drafts[0].topic, 'em-combined-field');
  assert.deepEqual(emResult.drafts[0].parameters, {
    charge: { value: -3, unit: 'C' },
    mass: { value: 2, unit: 'kg' },
    electricFieldY: { value: -2, unit: 'N/C' },
    magneticFieldZ: { value: 1, unit: 'T' },
    speed: { value: 4, unit: 'm/s' },
    duration: { value: 3, unit: 's' },
  });
});

test('第三批题型：缺少参数逐项警告且不编造数值', async () => {
  const force = await postJson({ text: '两共点分力F1=3 N和分力2夹角为60°，求合力大小。' });
  const forceResult = await json(force);
  assert.ok(forceResult.ok);
  assert.equal(forceResult.drafts[0].topic, 'force-composition');
  assert.equal('f2' in forceResult.drafts[0].parameters, false);
  assert.deepEqual(forceResult.drafts[0].warnings, ['未识别到分力2，请补充。']);

  const em = await postJson({
    text: '带电粒子沿+x方向射入匀强电磁复合场，质量m=2 kg，电荷量q=-3 C，速率v=4 m/s，电场沿+y方向且Ey=-2 N/C，磁场沿+z方向且Bz=1 T，忽略重力，求末位置。',
  });
  const emResult = await json(em);
  assert.ok(emResult.ok);
  assert.equal(emResult.drafts[0].topic, 'em-combined-field');
  assert.equal('duration' in emResult.drafts[0].parameters, false);
  assert.deepEqual(emResult.drafts[0].warnings, ['未识别到运动时长，请补充。']);
});

test('第三批题型：范围之外和相近题型不误判', async () => {
  const cases = [
    ['物体做匀变速圆周运动，半径R=2 m，角速度ω=3 rad/s，质量m=4 kg，求向心力。', 'unknown'],
    ['物体1和物体2在二维平面上发生完全弹性碰撞，碰撞前物体1在左侧，物体1质量m1=2 kg，碰前速度v1=4 m/s，物体2质量m2=1 kg，碰前速度v2=-1 m/s，求碰后速度。', 'unknown'],
    ['物体1和物体2在一维轨道上发生完全弹性碰撞，碰撞前物体1在左侧，碰前速度v1=-1 m/s，碰前速度v2=4 m/s，求碰后速度。', 'unknown'],
    ['两分力共点，夹角θ=181°，求合力大小。', 'unknown'],
    ['带电粒子沿+x方向射入匀强电场，质量m=2 kg，电荷量q=-3 C，沿+y方向的电场Ey=-2 N/C，忽略重力，求偏移。', 'uniform-electric-field'],
  ] as const;
  for (const [text, topic] of cases) {
    const result = await json(await postJson({ text }));
    assert.ok(result.ok);
    assert.equal(result.drafts[0].topic, topic);
  }
});

test('碰撞门槛：允许部分弹性，拒绝与粘连或恢复系数矛盾的配置', async () => {
  const cases = [
    ['物体1和物体2在一维轨道上发生非弹性碰撞，碰撞前物体1在左侧，物体1质量m1=2 kg，碰前速度v1=4 m/s，物体2质量m2=1 kg，碰前速度v2=-1 m/s，求碰后速度。', 'collision-inelastic'],
    ['物体1和物体2在一维轨道上发生完全非弹性碰撞并粘连，碰撞前物体1在左侧，物体1质量m1=2 kg，碰前速度v1=4 m/s，物体2质量m2=1 kg，碰前速度v2=-1 m/s，求碰后速度。', 'collision-inelastic'],
    ['物体1和物体2在一维轨道上发生部分弹性碰撞，碰撞前物体1在左侧，物体1质量m1=2 kg，碰前速度v1=4 m/s，物体2质量m2=1 kg，碰前速度v2=-1 m/s，恢复系数e=0.4，求碰后速度。', 'collision-inelastic'],
    ['物体1和物体2在一维轨道上发生完全非弹性碰撞并粘连，碰撞前物体1在左侧，物体1质量m1=2 kg，碰前速度v1=4 m/s，物体2质量m2=1 kg，碰前速度v2=-1 m/s，恢复系数e=0.4，求碰后速度。', 'unknown'],
    ['物体1和物体2在一维轨道上发生部分弹性碰撞，碰撞前物体1在左侧，物体1质量m1=2 kg，碰前速度v1=4 m/s，物体2质量m2=1 kg，碰前速度v2=-1 m/s，恢复系数e=0，求碰后速度。', 'unknown'],
  ];
  for (const [text, topic] of cases) {
    const result = await json(await postJson({ text }));
    assert.ok(result.ok);
    assert.equal(result.drafts[0].topic, topic);
  }
});

test('碰撞速度关系使用已提取数值，支持负号和科学计数法', async () => {
  const valid = await postJson({
    text: '物体1和物体2在一维轨道上发生完全弹性碰撞，碰撞前物体1在左侧，物体1质量m1=2 kg，碰前速度v1=4e0 m/s，物体2质量m2=1 kg，碰前速度v2=-1e0 m/s，求碰后速度。',
  });
  const validResult = await json(valid);
  assert.ok(validResult.ok);
  assert.equal(validResult.drafts[0].topic, 'collision-elastic');
  assert.deepEqual(validResult.drafts[0].parameters.v1, { value: 4, unit: 'm/s' });
  assert.deepEqual(validResult.drafts[0].parameters.v2, { value: -1, unit: 'm/s' });

  const invalid = await postJson({
    text: '物体1和物体2在一维轨道上发生完全弹性碰撞，碰撞前物体1在左侧，物体1质量m1=2 kg，碰前速度v1=-1e0 m/s，物体2质量m2=1 kg，碰前速度v2=4e0 m/s，求碰后速度。',
  });
  const invalidResult = await json(invalid);
  assert.ok(invalidResult.ok);
  assert.equal(invalidResult.drafts[0].topic, 'unknown');
});

test('第四批题型：非弹性碰撞提取负速度和恢复系数', async () => {
  const response = await postJson({
    text: '物体1和物体2在一维轨道上发生非弹性碰撞，碰撞前物体1在左侧，物体1质量m1=2 kg，碰前速度v1=-3 m/s，物体2质量m2=1 kg，碰前速度v2=-5 m/s，恢复系数e=0.4，求碰后速度。',
  });
  const result = await json(response);
  assert.ok(result.ok);
  assert.equal(result.drafts[0].topic, 'collision-inelastic');
  assert.deepEqual(result.drafts[0].parameters, {
    m1: { value: 2, unit: 'kg' },
    m2: { value: 1, unit: 'kg' },
    v1: { value: -3, unit: 'm/s' },
    v2: { value: -5, unit: 'm/s' },
    restitution: { value: 0.4, unit: '1' },
  });
  assert.deepEqual(result.drafts[0].warnings, []);
});

test('第四批题型：缺项保留为空、恢复系数0保留且警告逐项给出', async () => {
  const collision = await postJson({
    text: '物体1和物体2在一维轨道上发生完全非弹性碰撞，碰撞前物体1在左侧，物体1质量m1=2 kg，碰前速度v1=4 m/s，物体2质量m2=1 kg，碰前速度v2=-1 m/s，恢复系数e=0，求碰后速度。',
  });
  const collisionResult = await json(collision);
  assert.ok(collisionResult.ok);
  assert.equal(collisionResult.drafts[0].topic, 'collision-inelastic');
  assert.deepEqual(collisionResult.drafts[0].parameters.restitution, { value: 0, unit: '1' });

  const missing = await postJson({
    text: '物体沿水平面在水平拉力作用下匀速滑动，已知质量m=2 kg，求滑动摩擦力。',
  });
  const missingResult = await json(missing);
  assert.ok(missingResult.ok);
  assert.equal(missingResult.drafts[0].topic, 'sliding-friction');
  assert.equal('frictionCoefficient' in missingResult.drafts[0].parameters, false);
  assert.ok(missingResult.drafts[0].warnings.includes('未识别到动摩擦因数，请补充。'));
});

test('第四批题型：水平滑动摩擦提取参数并拒绝静摩擦或斜面', async () => {
  const response = await postJson({
    text: '物体质量m=5 kg，在水平面上沿+x方向受水平拉力匀速滑动，动摩擦因数μ=0.2，取重力加速度g=10 m/s²，求滑动摩擦力和拉力大小。',
  });
  const result = await json(response);
  assert.ok(result.ok);
  assert.equal(result.drafts[0].topic, 'sliding-friction');
  assert.deepEqual(result.drafts[0].parameters, {
    frictionCoefficient: { value: 0.2, unit: '1' },
    mass: { value: 5, unit: 'kg' },
    gravity: { value: 10, unit: 'm/s²' },
  });

  for (const text of [
    '物体质量m=5 kg，在斜面上匀速下滑，动摩擦因数μ=0.2，取g=10 m/s²，求摩擦力。',
    '物体质量m=5 kg，在水平面上静止不动，动摩擦因数μ=0.2，求摩擦力。',
    '物体质量m=5 kg，在水平面上受斜向上的拉力匀速滑动，动摩擦因数μ=0.2，取g=10 m/s²，求摩擦力。',
    '物体质量m=5 kg，在水平面上受到与水平方向夹角30°的拉力匀速滑动，动摩擦因数μ=0.2，取g=10 m/s²，求摩擦力。',
  ]) {
    const rejected = await json(await postJson({ text }));
    assert.ok(rejected.ok);
    assert.equal(rejected.drafts[0].topic, 'unknown');
  }
});

test('第四批题型：铜导线电阻和单缝衍射提取参数', async () => {
  const resistance = await postJson({
    text: '室温下粗细均匀、圆截面的铜导线，长度l=2 m，直径d=1 mm，求电阻。',
  });
  const resistanceResult = await json(resistance);
  assert.ok(resistanceResult.ok);
  assert.equal(resistanceResult.drafts[0].topic, 'resistance-law');
  assert.deepEqual(resistanceResult.drafts[0].parameters, {
    length: { value: 2, unit: 'm' },
    diameter: { value: 1, unit: 'mm' },
  });

  const slit = await postJson({
    text: '单色可见光发生远场夫琅禾费单缝衍射，缝宽a=0.5 mm，波长λ=500 nm，屏距L=2 m，求距中央亮纹中心最近的暗纹距离。',
  });
  const slitResult = await json(slit);
  assert.ok(slitResult.ok);
  assert.equal(slitResult.drafts[0].topic, 'single-slit');
  assert.deepEqual(slitResult.drafts[0].parameters, {
    slitWidth: { value: 0.5, unit: 'mm' },
    wavelength: { value: 500, unit: 'nm' },
    screenDist: { value: 2, unit: 'm' },
  });
});

test('竖直圆周：独立识别轻杆和轻绳并提取参数', async () => {
  const rod = await json(await postJson({
    text: '小球固定在无质量刚性轻杆的一端，绕光滑固定轴在竖直平面内做圆周运动。小球从最低点以切向初速度v0=6 m/s出发，杆长L=1 m，小球质量m=0.5 kg，取重力加速度g=10 m/s²，求最高点速度和杆对球的作用力。',
  }));
  assert.ok(rod.ok);
  assert.equal(rod.drafts[0].topic, 'vertical-circle-rod');
  assert.deepEqual(rod.drafts[0].parameters, {
    length: { value: 1, unit: 'm' },
    mass: { value: 0.5, unit: 'kg' },
    initialSpeed: { value: 6, unit: 'm/s' },
    gravity: { value: 10, unit: 'm/s²' },
  });
  assert.deepEqual(rod.drafts[0].warnings, []);

  const rope = await json(await postJson({
    text: '质量m=0.2 kg的小球系于轻绳末端，绳长L=0.8 m，在重力作用下于竖直平面内绕固定点做圆周运动。小球从最低点以初速度v0=5 m/s沿切线运动，取g=10 m/s²，求最高点速度和绳拉力。',
  }));
  assert.ok(rope.ok);
  assert.equal(rope.drafts[0].topic, 'vertical-circle-rope');
  assert.deepEqual(rope.drafts[0].parameters, {
    length: { value: 0.8, unit: 'm' },
    mass: { value: 0.2, unit: 'kg' },
    initialSpeed: { value: 5, unit: 'm/s' },
    gravity: { value: 10, unit: 'm/s²' },
  });
  assert.deepEqual(rope.drafts[0].warnings, []);
});

test('竖直圆周：缺项留空并拒绝静止释放、脱杆落地和弹射分裂', async () => {
  const missing = await json(await postJson({
    text: '小球固定在无质量轻杆一端，绕固定轴在竖直平面做圆周运动，从最低点以初速度v0=6 m/s出发，在重力作用下求杆长、质量和最高点速度。',
  }));
  assert.ok(missing.ok);
  assert.equal(missing.drafts[0].topic, 'vertical-circle-rod');
  assert.deepEqual(missing.drafts[0].parameters, {
    initialSpeed: { value: 6, unit: 'm/s' },
  });
  assert.deepEqual(missing.drafts[0].warnings, [
    '未识别到杆长，请补充。',
    '未识别到质量，请补充。',
    '未识别到重力加速度，请补充。',
  ]);

  const missingSpeed = await json(await postJson({
    text: '小球固定在无质量轻杆一端，绕固定轴在竖直平面内做圆周运动，从最低点以初速度沿切线运动，杆长L=1 m，质量m=1 kg，在重力作用下取g=10 m/s²，求最高点速度。',
  }));
  assert.ok(missingSpeed.ok);
  assert.equal(missingSpeed.drafts[0].topic, 'vertical-circle-rod');
  assert.equal('initialSpeed' in missingSpeed.drafts[0].parameters, false);
  assert.deepEqual(missingSpeed.drafts[0].warnings, ['未识别到最低点初速度，请补充。']);

  const unsupported = [
    '轻绳系着小球从最高点由静止释放，在竖直平面内做圆周运动，求绳拉力。',
    '小球固定在轻杆一端，从最低点以初速度v0=6 m/s在竖直平面内做圆周运动，脱离轻杆后做平抛并落地，杆长L=1 m，质量m=1 kg，取g=10 m/s²。',
    '轻杆端的小球从最低点以初速度v0=6 m/s开始竖直圆周运动，随后弹射分裂成两球，杆长L=1 m，质量m=1 kg，取g=10 m/s²。',
    '小球系在轻绳末端，从最低点以初速度v0=0 m/s在竖直平面内做圆周运动，绳长L=1 m，质量m=1 kg，取g=10 m/s²。',
  ];
  for (const text of unsupported) {
    const result = await json(await postJson({ text }));
    assert.ok(result.ok);
    assert.equal(result.drafts[0].topic, 'unknown');
    assert.deepEqual(result.drafts[0].parameters, {});
  }
});

test('竖直圆周：多题按题号拆分且各自提取参数', async () => {
  const result = await json(await postJson({
    text: [
      '1. 小球固定在轻杆一端，从最低点以初速度v0=6 m/s开始竖直圆周运动，杆长L=1 m，质量m=1 kg，取g=10 m/s²，求最高点速率。',
      '2. 小球系在轻绳一端，从最低点以初速度v0=5 m/s开始在竖直平面内做圆周运动，绳长L=0.8 m，质量m=0.2 kg，取g=10 m/s²，求绳拉力。',
    ].join('\n'),
  }));
  assert.ok(result.ok);
  assert.deepEqual(result.drafts.map((draft) => draft.topic), ['vertical-circle-rod', 'vertical-circle-rope']);
  assert.deepEqual(result.drafts.map((draft) => draft.parameters.initialSpeed.value), [6, 5]);
});

test('第四批题型：范围之外和既有题型相近的题目拒识别', async () => {
  const cases = [
    ['物体1和物体2在一维轨道上发生完全弹性碰撞，碰撞前物体1在左侧，物体1质量m1=2 kg，碰前速度v1=4 m/s，物体2质量m2=1 kg，碰前速度v2=-1 m/s，求碰后速度。', 'collision-elastic'],
    ['物体1和物体2在一维轨道上发生非弹性碰撞，碰撞前物体1在左侧，物体1质量m1=2 kg，碰前速度v1=-1 m/s，物体2质量m2=1 kg，碰前速度v2=4 m/s，恢复系数e=0.4，求碰后速度。', 'unknown'],
    ['物体1和物体2在一维轨道上发生非弹性碰撞，碰撞前物体1在左侧，物体1质量m1=2 kg，碰前速度v1=4 m/s，物体2质量m2=1 kg，碰前速度v2=-1 m/s，恢复系数e=1，求碰后速度。', 'unknown'],
    ['闭合电路电动势E=6 V，内阻r=1 Ω，外电阻R=5 Ω，求电流和路端电压。', 'circuit'],
    ['光的波长λ=500 nm，双缝间距d=1 mm，屏距L=2 m，求相邻亮纹间距。', 'double-slit-interference'],
    ['室温下粗细均匀、圆截面的铝导线，长度l=2 m，直径d=1 mm，求电阻。', 'unknown'],
    ['单色光发生近场单缝衍射，缝宽a=0.5 mm，波长λ=500 nm，屏距L=2 m，求暗纹距离。', 'unknown'],
    ['单色可见光发生远场夫琅禾费单缝衍射，缝宽a=0.5 mm，波长λ=500 nm，屏距L=2 m，求第二级暗纹距离。', 'unknown'],
    ['单色可见光发生远场夫琅禾费单缝衍射，缝宽a=0.5 mm，波长λ=500 nm，屏距L=2 m，求第三级暗纹距离。', 'unknown'],
  ] as const;
  for (const [text, topic] of cases) {
    const result = await json(await postJson({ text }));
    assert.ok(result.ok);
    assert.equal(result.drafts[0].topic, topic);
  }
});

test('第四批题型：多题拆分和缺失参数警告', async () => {
  const text = [
    '1. 在水平面上沿+x方向受水平拉力匀速滑动的物体，质量m=5 kg，动摩擦因数μ=0.2，取g=10 m/s²，求摩擦力。',
    '2. 室温下粗细均匀、圆截面的铜导线，长度l=2 m，直径d=1 mm，求电阻。',
    '3. 远场单缝衍射，缝宽a=0.5 mm，波长λ=500 nm，屏距L=2 m，求第一条暗纹距离。',
  ].join('\n');
  const result = await json(await postJson({ text }));
  assert.ok(result.ok);
  assert.deepEqual(result.drafts.map((draft) => draft.topic), [
    'sliding-friction',
    'resistance-law',
    'single-slit',
  ]);
  assert.equal(result.drafts[0].parameters.gravity.value, 10);
});

test('复合场门槛：必须同时明确电场磁场且轴方向正确', async () => {
  const cases = [
    ['带电粒子沿+x方向射入匀强电场，质量m=2 kg，电荷量q=-3 C，速率v=4 m/s，电场沿+y方向且Ey=-2 N/C，运动时间t=3 s，忽略重力，求末位置。', 'uniform-electric-field'],
    ['带电粒子沿+x方向射入匀强磁场，质量m=2 kg，电荷量q=-3 C，速率v=4 m/s，磁场沿+z方向且Bz=1 T，运动时间t=3 s，忽略重力，求轨道半径。', 'uniform-magnetic-field'],
    ['带电粒子沿+x方向射入匀强电磁复合场，质量m=2 kg，电荷量q=-3 C，速率v=4 m/s，电场沿+x方向且Ex=-2 N/C，磁场沿+z方向且Bz=1 T，运动时间t=3 s，忽略重力，求末位置。', 'unknown'],
    ['粒子沿+x方向入射，沿+y方向的匀强电场Ey=-2 N/C，沿+z方向的匀强磁场Bz=1 T，忽略重力。', 'em-combined-field'],
    ['粒子沿+x方向入射，电场沿+y方向且Ey=-2 N/C，磁场沿+z方向且Bz=1 T，忽略重力。', 'em-combined-field'],
    ['粒子沿+x方向入射，电场沿+z方向且Ez=-2 N/C，磁场沿+y方向且By=1 T，忽略重力。', 'unknown'],
    ['粒子沿+y方向入射，电场沿+y方向且Ey=-2 N/C，磁场沿+z方向且Bz=1 T，忽略重力。', 'unknown'],
    ['粒子沿+x方向入射，电场沿+z方向且Ez=-2 N/C，磁场沿+z方向且Bz=1 T，忽略重力。', 'unknown'],
  ] as const;
  for (const [text, topic] of cases) {
    const result = await json(await postJson({ text }));
    assert.ok(result.ok);
    assert.equal(result.drafts[0].topic, topic);
  }
});

test('第三批题型：多题拆分和题目数量上限', async () => {
  const statements = [
    '物体做匀速圆周运动，半径R=2 m，角速度ω=3 rad/s，质量m=4 kg，求线速度。',
    '物体1和物体2在一维轨道上发生完全弹性碰撞，碰撞前物体1在左侧，物体1质量m1=2 kg，碰前速度v1=4 m/s，物体2质量m2=1 kg，碰前速度v2=-1 m/s，求碰后速度。',
    '两共点分力，分力1 F1=3 N，分力2 F2=4 N，夹角θ=60°，求合力大小。',
    '带电粒子沿+x方向射入匀强电磁复合场，质量m=2 kg，电荷量q=-3 C，速率v=4 m/s，电场沿+y方向且Ey=-2 N/C，磁场沿+z方向且Bz=1 T，运动时间t=3 s，忽略重力，求末速率。',
  ];
  const text = Array.from({ length: 21 }, (_, index) => `${index + 1}. ${statements[index % statements.length]}`).join('\n');
  const result = await json(await postJson({ text }));
  assert.ok(result.ok);
  assert.equal(result.drafts.length, 20);
  assert.deepEqual(result.drafts.slice(0, 4).map((draft) => draft.topic), [
    'uniform-circular-motion',
    'collision-elastic',
    'force-composition',
    'em-combined-field',
  ]);
});

test('照片识别：真实电磁复合场题保留带符号参数', async () => {
  const response = await postPhoto('em-combined-field.png');
  assert.equal(response.status, 200);
  const result = await json(response);
  assert.ok(result.ok);
  assert.equal(result.drafts.length, 1);
  assert.equal(result.drafts[0].topic, 'em-combined-field');
  assert.equal(result.drafts[0].source, 'photo');
  assert.deepEqual(result.drafts[0].parameters, {
    charge: { value: -3, unit: 'C' },
    mass: { value: 2, unit: 'kg' },
    electricFieldY: { value: -2, unit: 'N/C' },
    magneticFieldZ: { value: 1, unit: 'T' },
    speed: { value: 4, unit: 'm/s' },
    duration: { value: 3, unit: 's' },
  });
});

test('照片识别：真实轻杆和轻绳竖直圆周题分别提取参数', async () => {
  const response = await postPhoto('vertical-circle.png');
  assert.equal(response.status, 200);
  const result = await json(response);
  assert.ok(result.ok);
  assert.equal(result.drafts.length, 2);
  assert.deepEqual(result.drafts.map((draft) => draft.topic), ['vertical-circle-rod', 'vertical-circle-rope']);
  assert.deepEqual(result.drafts.map((draft) => draft.parameters), [
    {
      length: { value: 1, unit: 'm' },
      mass: { value: 0.5, unit: 'kg' },
      initialSpeed: { value: 6, unit: 'm/s' },
      gravity: { value: 10, unit: 'm/s²' },
    },
    {
      length: { value: 0.8, unit: 'm' },
      mass: { value: 0.2, unit: 'kg' },
      initialSpeed: { value: 5, unit: 'm/s' },
      gravity: { value: 10, unit: 'm/s²' },
    },
  ]);
});

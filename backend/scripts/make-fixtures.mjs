// 生成测试用的题目图片。用法：node scripts/make-fixtures.mjs
// 图片由 Windows 自带的中文字体渲染，再模拟手机拍照的效果（轻微倾斜、模糊、JPEG 压缩）。
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '..', 'fixtures');

/** 独立生成低清多小问题图，不保存用户的照片。 */
async function makeSmallRodQuestion() {
  const lines = [
    '轻杆竖直放置，上端固定一个小球，下端固定在地面。',
    '小球由静止开始下摆。当杆力为零时小球脱离轻杆。',
    '（1）求落地速度。',
    '（2）求落地角的正切值。',
    '（3）小球与地面弹性碰撞后分裂成两部分，',
    '两部分速度方向均与反弹速度成相同角度。',
    '求能量最小且同时落地时的落点间距。',
  ];
  const text = lines.map((line, i) => `<text x="32" y="${60 + i * 65}" font-family="Microsoft YaHei" font-size="40">${line}</text>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="520"><rect width="1200" height="520" fill="white"/>${text}</svg>`;
  const full = await sharp(Buffer.from(svg)).png().toBuffer();
  await sharp(full).resize(315).png().toFile(join(out, 'rod-release-small.png'));
}

export const PROJECTILE = ['1. 从高20 m处以10 m/s的速度水平抛出小球，', '取g=10 m/s²，求落地时间和水平射程。'];
export const MAGNETIC = ['2. 一质量为m=0.1 kg、电荷量q=0.05 C的小球，', '以v=4 m/s的速度垂直进入磁感应强度B=0.5 T', '的匀强磁场，求小球在磁场中运动的轨道半径。'];
export const REFRACTION = ['3. 一束光从空气射入折射率n=1.5的透明介质，', '入射角为30°，求折射角。'];
export const UNIFORM_ACCELERATED = ['4. 一个物体初速度为v0=5 m/s，以加速度a=2 m/s²', '匀变速运动t=3 s，求末速度和位移。'];
export const UNIFORM_ELECTRIC_FIELD = [
  '5. 带电粒子质量m=2 kg，以初速度v0=4 m/s沿+x方向',
  '射入沿+y方向的匀强电场，电荷量q=-3 C，电场强度Ey=-2 N/C，',
  '运动时间t=3 s，忽略重力，求竖直偏移和竖直加速度。',
];
export const EM_COMBINED_FIELD = [
  '6. 带电粒子质量m=2 kg，电荷量q=-3 C，速率v=4 m/s',
  '沿+x方向射入沿+y方向的匀强电场Ey=-2 N/C和沿+z方向',
  '的匀强磁场Bz=1 T，运动时间t=3 s，忽略重力，求末位置和末速率。',
];
export const VERTICAL_CIRCLE = [
  [
    '第7题 无质量轻杆一端固定小球，绕固定轴在竖直平面内做圆周运动，',
    '小球从最低点以初速度v0=6 m/s出发，杆长L=1 m，',
    '质量m=0.5 kg，取重力加速度g=10 m/s²，求最高点速度和杆力。',
  ],
  [
    '第8题 质量m=0.2 kg的小球系于轻绳末端，绕固定点做竖直圆周运动，',
    '小球从最低点以初速度v0=5 m/s沿切线运动，绳长L=0.8 m，',
    '在重力作用下取g=10 m/s²，求最高点速度和绳拉力。',
  ],
];

function escapeXml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
}

/** 把若干行文字排成一页。 */
function page(blocks, { font = 'SimSun', size = 40, width = 1500 } = {}) {
  const lineHeight = Math.round(size * 1.6);
  const paragraphGap = Math.round(size * 0.9);
  let y = size * 2;
  let body = '';
  for (const block of blocks) {
    for (const line of block) {
      body += `<text x="80" y="${y}" font-family="${font}" font-size="${size}" fill="#111">${escapeXml(line)}</text>`;
      y += lineHeight;
    }
    y += paragraphGap;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${y + size}"><rect width="100%" height="100%" fill="#f6f3ec"/>${body}</svg>`;
  return sharp(Buffer.from(svg));
}

/** 模拟手机拍照：轻微旋转、失焦、偏暗、JPEG 压缩。 */
async function photoLike(image, { angle = -0.6, blur = 0.6, brightness = 0.97, quality = 72 } = {}) {
  return image.rotate(angle, { background: '#f6f3ec' }).blur(blur).modulate({ brightness }).jpeg({ quality, chromaSubsampling: '4:2:0' }).toBuffer();
}

await makeSmallRodQuestion();
if (process.argv.includes('--rod-only')) process.exit(0);
await page([PROJECTILE]).png().toFile(join(out, 'projectile.png'));
await page([MAGNETIC]).png().toFile(join(out, 'magnetic.png'));
await page([REFRACTION]).png().toFile(join(out, 'refraction.png'));
await page([PROJECTILE, MAGNETIC, REFRACTION]).png().toFile(join(out, 'three-problems.png'));
await page([UNIFORM_ACCELERATED]).png().toFile(join(out, 'uniform-accelerated.png'));
await page([UNIFORM_ELECTRIC_FIELD]).png().toFile(join(out, 'uniform-electric-field.png'));
await page([EM_COMBINED_FIELD]).png().toFile(join(out, 'em-combined-field.png'));
await page(VERTICAL_CIRCLE, { size: 40 }).png().toFile(join(out, 'vertical-circle.png'));
const photo = await photoLike(page([PROJECTILE, MAGNETIC], { font: 'Microsoft YaHei', size: 44 }));
await sharp(photo).toFile(join(out, 'photo-two-problems.jpg'));
const empty = await photoLike(page([['']], { font: 'Microsoft YaHei' }));
await sharp(empty).toFile(join(out, 'photo-blank.jpg'));
console.log('fixtures written to', out);

// Fun wake-up mini-quizzes designed to genuinely boot up the sleepy brain (2 correct answers)

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function makeMathQuestion() {
  const a = Math.floor(Math.random() * 14) + 7; // 7..20
  const b = Math.floor(Math.random() * 9) + 4;  // 4..12
  const useAdd = Math.random() > 0.35;
  const answer = useAdd ? a + b : a + b - 5;
  const prompt = useAdd
    ? `快速心算一下，唤醒前额叶：`
    : `小心符号！算一算这个结果：`;
  const visual = useAdd ? `${a} + ${b} = ?` : `${a} + ${b} - 5 = ?`;

  const distractors = new Set();
  while (distractors.size < 3) {
    const delta = shuffle([-3, -2, -1, 1, 2, 3, 4])[0];
    const cand = answer + delta;
    if (cand > 0 && cand !== answer) distractors.add(cand);
  }

  return {
    tag: '⚡ 极速心算',
    prompt,
    visual,
    visualColor: '#ffd479',
    options: shuffle([String(answer), ...[...distractors].map(String)]),
    answer: String(answer)
  };
}

function makeStroopQuestion() {
  const palette = [
    { name: '红色', hex: '#ff5c5c' },
    { name: '蓝色', hex: '#5ab4ff' },
    { name: '绿色', hex: '#63df98' },
    { name: '黄色', hex: '#ffd859' }
  ];
  const wordItem = palette[Math.floor(Math.random() * palette.length)];
  const colorChoices = palette.filter((p) => p.name !== wordItem.name);
  const colorItem = colorChoices[Math.floor(Math.random() * colorChoices.length)];

  return {
    tag: '🎨 视觉防迷糊（看颜色，别看字！）',
    prompt: '下面这个汉字「实际显示的颜色」是哪一种？',
    visual: wordItem.name,
    visualColor: colorItem.hex,
    options: shuffle(palette.map((p) => p.name)),
    answer: colorItem.name
  };
}

const LOGIC_POOL = [
  {
    tag: '❄️ 冬日清醒脑筋',
    prompt: '如果你 23:30 准时睡觉，07:00 起床，一共睡了多久？',
    visual: '23:30 → 07:00',
    options: ['7 小时 30 分', '8 小时 30 分', '6 小时 30 分', '7 小时整'],
    answer: '7 小时 30 分'
  },
  {
    tag: '☕ 防赖床常识',
    prompt: '冬天刚醒来时，下面哪个动作最容易让你重新睡死过去？',
    visual: '🛌 危险警报',
    options: ['躺被窝里刷 5 分钟手机', '动脚趾伸懒腰', '披外套下床喝温水', '拉开窗帘看日光'],
    answer: '躺被窝里刷 5 分钟手机'
  },
  {
    tag: '🧭 方向感开机',
    prompt: '早上太阳升起的方向，和你面对它时左手边的方向分别是？',
    visual: '🌅 晨光方向',
    options: ['东边 · 北边', '东边 · 南边', '西边 · 北边', '南边 · 东边'],
    answer: '东边 · 北边'
  },
  {
    tag: '🔥 找不同开机',
    prompt: '下面哪一组数字是严格「从小到大」排列的？',
    visual: '👀 仔细看清',
    options: ['14, 19, 23, 31', '18, 22, 21, 29', '12, 15, 27, 25', '31, 28, 19, 14'],
    answer: '14, 19, 23, 31'
  },
  {
    tag: '🧤 冬日升温小知识',
    prompt: '离开被窝前，先把什么拉进被窝里捂 30 秒穿起来最舒服？',
    visual: '🧥 暖呼呼',
    options: ['外套和袜子', '冰矿泉水', '手机充电器', '雨伞'],
    answer: '外套和袜子'
  }
];

function makeLogicQuestion(usedIndices) {
  const available = LOGIC_POOL.map((q, idx) => ({ q, idx })).filter((x) => !usedIndices.has(x.idx));
  const pick = available.length
    ? available[Math.floor(Math.random() * available.length)]
    : { q: LOGIC_POOL[0], idx: 0 };
  usedIndices.add(pick.idx);
  return {
    tag: pick.q.tag,
    prompt: pick.q.prompt,
    visual: pick.q.visual,
    visualColor: '#ffd479',
    options: shuffle(pick.q.options),
    answer: pick.q.answer
  };
}

export function generateWakeQuestion(index = 0, usedLogicIndices = new Set()) {
  if (index % 3 === 0) return makeStroopQuestion();
  if (index % 3 === 1) return makeMathQuestion();
  return makeLogicQuestion(usedLogicIndices);
}

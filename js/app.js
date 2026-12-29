import {
  DEFAULT_RITUALS,
  loadSettings,
  saveSettings,
  saveWakeLog,
  recordBedtimeCommit,
  computeStats,
  getTodayKey,
  savePhotoRecord,
  listPhotoRecords,
  deletePhotoRecord,
  clearAllData
} from './storage.js';
import { PRESET_CITIES, fetchWinterWeather } from './weather.js';
import {
  playAlarmPattern,
  startAlarmLoop,
  stopAlarmLoop,
  playSoftTick,
  playSuccessChime,
  playErrorBuzz,
  toggleFireplaceNoise,
  buildMorningScript,
  speakChinese,
  stopSpeaking
} from './audio.js';
import { generateWakeQuestion } from './quiz.js';
import {
  pickRandomMission,
  startLiveCamera,
  stopLiveCamera,
  renderPolaroid,
  loadImageFile
} from './camera.js';

// ================= Warm-up Steps =================
const WARMUP_STEPS = [
  {
    emoji: '🦶',
    title: '脚趾握拳舒展',
    desc: '在被窝里用力蜷缩脚趾 3 秒再张开，重复 5 次，先让脚底回暖。'
  },
  {
    emoji: '🙆',
    title: '伸个大懒腰 + 深呼吸',
    desc: '双手举过头顶用力伸展，深吸气 4 秒再缓缓呼出，把氧气送进大脑。'
  },
  {
    emoji: '🤲',
    title: '搓热双手敷眼敷脸',
    desc: '双手快速搓热 10 秒，轻轻捂在眼睛和脸颊上，瞬间赶走冬日寒意。'
  },
  {
    emoji: '🧥',
    title: '披上外套，准备离床！',
    desc: '坐起身披上床边厚外套，双脚踩地——最难的那 1 秒马上就过去了！'
  }
];

// ================= App State =================
let settings = loadSettings();
let currentWeather = null;
let wakeLock = null;

// Bedside mode timers
let bedsideInterval = null;
let bedsideTestTimeout = null;
let fireplaceOn = false;

// Wake sprint state
let wakeActive = false;
let wakeStartMs = 0;
let wakeElapsedInterval = null;
let warmupInterval = null;
let quizCorrectCount = 0;
let quizAttemptIndex = 0;
let quizUsedLogic = new Set();
let currentQuestion = null;
let currentMission = pickRandomMission();
let capturedPolaroidUrl = null;
let lightboxPhotoId = null;

// ================= Helpers =================
const $ = (id) => document.getElementById(id);

function showToast(msg) {
  const toast = $('toast');
  toast.textContent = msg;
  toast.classList.add('show');
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => toast.classList.remove('show'), 2400);
}

function formatSec(totalSec) {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatDurationZh(totalSec) {
  if (!totalSec) return '--';
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return m > 0 ? `${m}分${s}秒` : `${s}秒`;
}

async function acquireWakeLock() {
  if (!('wakeLock' in navigator)) return false;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    return true;
  } catch {
    return false;
  }
}

async function releaseWakeLock() {
  if (wakeLock) {
    try {
      await wakeLock.release();
    } catch {
      // ignore
    }
    wakeLock = null;
  }
}

// ================= Navigation =================
function initNavigation() {
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.target;
      switchTab(target);
    });
  });
}

function switchTab(tabName) {
  document.querySelectorAll('.nav-item').forEach((b) => {
    b.classList.toggle('active', b.dataset.target === tabName);
  });
  document.querySelectorAll('.tab-panel').forEach((p) => {
    p.classList.toggle('active', p.dataset.tab === tabName);
  });
  if (tabName === 'journal') {
    renderJournal();
  }
}

// ================= Home Dashboard =================
function updateGreetingAndClock() {
  const now = new Date();
  const h = now.getHours();
  const weekDays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  $('home-date-label').textContent = `${now.getMonth() + 1}月${now.getDate()}日 ${weekDays[now.getDay()]} · 冬日早起计划`;

  let title = '早安，开启温暖一天';
  if (h >= 0 && h < 5) title = '夜深了，别再熬夜啦';
  else if (h >= 5 && h < 11) title = '早安，战胜冬日被窝';
  else if (h >= 11 && h < 18) title = '午安，蓄力明日早起';
  else if (h >= 18 && h < 22) title = '晚安前，先定好早起契约';
  else title = '快放下手机，早睡才起得来';
  $('home-greeting').textContent = title;

  updateSleepMath();
}

function updateSleepMath() {
  const now = new Date();
  const [wh, wm] = settings.wakeTime.split(':').map(Number);
  const wakeDate = new Date(now);
  wakeDate.setHours(wh, wm, 0, 0);
  if (wakeDate <= now) {
    wakeDate.setDate(wakeDate.getDate() + 1);
  }
  const diffMin = Math.round((wakeDate - now) / 60000);
  const hours = Math.floor(diffMin / 60);
  const mins = diffMin % 60;

  // Estimate falling asleep in 15 mins
  const sleepMin = Math.max(0, diffMin - 15);
  const sH = Math.floor(sleepMin / 60);
  const sM = sleepMin % 60;

  const pill = $('sleep-status-pill');
  const main = $('sleep-math-main');
  const sub = $('sleep-math-sub');

  pill.classList.remove('warn', 'danger');

  if (diffMin > 14 * 60) {
    // Daytime view: show ideal bedtime for 7.5h sleep (5 cycles)
    const idealBed = new Date(wakeDate.getTime() - (7.5 * 60 + 15) * 60000);
    const ibStr = `${String(idealBed.getHours()).padStart(2, '0')}:${String(idealBed.getMinutes()).padStart(2, '0')}`;
    pill.textContent = '今日计划已就绪';
    main.textContent = `明早 ${settings.wakeTime} 起床 · 建议今晚 ${ibStr} 前入睡`;
    sub.textContent = '睡够 5 个完整睡眠周期（7.5 小时），冬日清晨起床才不痛苦。';
    return;
  }

  main.textContent = `现在放下手机入睡，可睡 ${sH} 小时 ${sM} 分钟`;

  if (sleepMin >= 7.5 * 60) {
    pill.textContent = '睡眠充足 🌿';
    sub.textContent = `距离 ${settings.wakeTime} 还有 ${hours}h${mins}m（已预留 15 分钟入睡缓冲），今晚状态很棒！`;
  } else if (sleepMin >= 6 * 60) {
    pill.textContent = '略微偏紧 ⚠️';
    pill.classList.add('warn');
    sub.textContent = '别再刷下一条视频了！现在闭眼还能保住 4 个完整睡眠周期。';
  } else {
    pill.textContent = '熬夜警报 🚨';
    pill.classList.add('danger');
    sub.textContent = '睡眠已经不足 6 小时，明早冷空气 + 缺觉会加倍难起，快进床头模式睡觉吧！';
  }
}

function renderHearthHero() {
  const stats = computeStats();
  $('hearth-tier-badge').textContent = stats.tierName;
  $('home-streak-num').textContent = String(stats.streak);

  // Scale flame slightly with streak
  const scale = Math.min(1.16, 0.92 + stats.streak * 0.03);
  const flameSvg = document.querySelector('.flame-svg');
  if (flameSvg) flameSvg.style.transform = `scale(${scale})`;

  if (stats.todayDone) {
    const todayLog = stats.logs.find((l) => l.date === getTodayKey());
    const dur = todayLog ? formatDurationZh(todayLog.elapsedSec) : '';
    $('home-today-status').textContent = `今日已成功点燃暖阳（离床用时 ${dur}），今晚记得早点添柴睡觉！`;
  } else {
    $('home-today-status').textContent =
      stats.streak > 0
        ? `已连胜 ${stats.streak} 天！今天完成离床打卡即可续燃壁炉`
        : '冬天冷不怕，完成 60 秒热身 + 离床打卡即可点燃第一团暖火';
  }
}

function renderRitualChips() {
  const container = $('home-ritual-chips');
  container.innerHTML = '';
  DEFAULT_RITUALS.forEach((ritual) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `chip ${settings.selectedRitual === ritual ? 'active' : ''}`;
    btn.textContent = ritual;
    btn.addEventListener('click', () => {
      settings = saveSettings({ selectedRitual: ritual });
      renderRitualChips();
      showToast(`已锁定明早暖事：${ritual}`);
    });
    container.appendChild(btn);
  });
}

async function refreshWeather(force = false) {
  $('weather-desc').textContent = '更新中...';
  const w = await fetchWinterWeather(settings.cityId, force);
  currentWeather = w;
  $('weather-icon').textContent = w.icon;
  $('weather-temp').textContent = `${w.temp}°C`;
  $('weather-feels').textContent = `体感 ${w.feelsLike}°C`;
  $('weather-city').textContent = w.cityName;
  $('weather-desc').textContent = w.desc;
  $('weather-tip').textContent = w.tip;
}

// ================= Journal & Stats Tab =================
async function renderJournal() {
  const stats = computeStats();
  $('stat-streak').textContent = String(stats.streak);
  $('stat-total').textContent = String(stats.total);
  $('stat-avg-sec').textContent = stats.avgSec ? formatDurationZh(stats.avgSec) : '--';
  $('stat-early-bed').textContent = String(stats.earlyBedCount);

  // Render 14-day heatmap
  const heat = $('heatmap-grid');
  heat.innerHTML = '';
  const doneDates = new Set(stats.logs.map((l) => l.date));
  const todayKey = getTodayKey();
  let recentDone = 0;

  for (let i = 13; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = getTodayKey(d);
    const isDone = doneDates.has(key);
    if (isDone) recentDone += 1;

    const cell = document.createElement('div');
    cell.className = `heat-cell ${isDone ? 'done' : ''} ${key === todayKey ? 'today' : ''}`;
    cell.innerHTML = `<span>${d.getDate()}</span><span>${isDone ? '🔥' : '·'}</span>`;
    cell.title = `${key} ${isDone ? '已早起打卡' : '未打卡'}`;
    heat.appendChild(cell);
  }
  $('heatmap-summary').textContent = `近 14 天完成 ${recentDone} 次`;

  // Render Polaroid Gallery
  const photos = await listPhotoRecords();
  $('gallery-count').textContent = `${photos.length} 张照片`;
  const grid = $('gallery-grid');
  if (!photos.length) {
    grid.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">📸</div>
        <p>完成一次早起离床拍照打卡后，你的冬日清晨拍立得会收藏在这里。</p>
      </div>
    `;
    return;
  }

  grid.innerHTML = '';
  photos.forEach((item) => {
    const card = document.createElement('div');
    card.className = 'polaroid-thumb';
    card.innerHTML = `
      <img src="${item.dataUrl}" alt="晨间打卡 ${item.date}" loading="lazy" />
      <div class="polaroid-caption">
        <span>${item.date.slice(5)} ${item.time}</span>
        <span>${formatDurationZh(item.elapsedSec)}</span>
      </div>
    `;
    card.addEventListener('click', () => openLightbox(item));
    grid.appendChild(card);
  });
}

function openLightbox(item) {
  lightboxPhotoId = item.id;
  $('lightbox-img').src = item.dataUrl;
  $('lightbox-meta').textContent = `${item.date} ${item.time} · 拍摄目标：${item.mission} · 离床用时 ${formatDurationZh(item.elapsedSec)}`;
  $('overlay-lightbox').classList.remove('hidden');
}

// ================= Settings & Automation Tab =================
function initSettingsUI() {
  // Populate cities
  const citySel = $('select-city');
  citySel.innerHTML = '';
  PRESET_CITIES.forEach((c) => {
    const opt = document.createElement('option');
    opt.value = c.id;
    opt.textContent = c.name;
    citySel.appendChild(opt);
  });

  // Populate deep-link URL
  const wakeUrl = `${window.location.origin}${window.location.pathname}?mode=wake`;
  $('wake-deeplink-text').textContent = wakeUrl;

  // Bind current settings
  $('input-wake-time').value = settings.wakeTime;
  $('input-bed-time').value = settings.bedTime;
  citySel.value = settings.cityId;
  $('select-persona').value = settings.persona;
  $('select-sound').value = settings.sound;
  $('select-warmup-sec').value = String(settings.warmupSeconds);
  $('toggle-voice').checked = settings.enableVoice;
  $('toggle-quiz').checked = settings.enableQuiz;
  $('toggle-photo').checked = settings.enablePhoto;

  // Listeners
  $('input-wake-time').addEventListener('change', (e) => {
    settings = saveSettings({ wakeTime: e.target.value || '07:30' });
    updateSleepMath();
  });
  $('input-bed-time').addEventListener('change', (e) => {
    settings = saveSettings({ bedTime: e.target.value || '23:30' });
    updateSleepMath();
  });
  citySel.addEventListener('change', (e) => {
    settings = saveSettings({ cityId: e.target.value });
    refreshWeather(true);
    showToast('已切换城市并更新天气');
  });
  $('select-persona').addEventListener('change', (e) => {
    settings = saveSettings({ persona: e.target.value });
  });
  $('select-sound').addEventListener('change', (e) => {
    settings = saveSettings({ sound: e.target.value });
  });
  $('select-warmup-sec').addEventListener('change', (e) => {
    settings = saveSettings({ warmupSeconds: Number(e.target.value) || 60 });
  });
  $('toggle-voice').addEventListener('change', (e) => {
    settings = saveSettings({ enableVoice: e.target.checked });
  });
  $('toggle-quiz').addEventListener('change', (e) => {
    settings = saveSettings({ enableQuiz: e.target.checked });
  });
  $('toggle-photo').addEventListener('change', (e) => {
    settings = saveSettings({ enablePhoto: e.target.checked });
  });

  $('btn-test-sound').addEventListener('click', () => {
    playAlarmPattern(settings.sound, 0.75);
  });

  $('btn-test-voice').addEventListener('click', () => {
    const stats = computeStats();
    const script = buildMorningScript({
      persona: settings.persona,
      weather: currentWeather,
      ritual: settings.selectedRitual,
      streak: stats.streak
    });
    const ok = speakChinese(script);
    showToast(ok ? '正在播报今日晨间语音...' : '当前浏览器不支持语音合成');
  });

  $('btn-copy-deeplink').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(wakeUrl);
      showToast('早起破冰链接已复制，去快捷指令粘贴吧！');
    } catch {
      showToast('请长按上方链接手动复制');
    }
  });

  $('btn-reset-data').addEventListener('click', async () => {
    if (!window.confirm('确定清空所有早起记录与拍立得相册吗？此操作无法撤销。')) return;
    await clearAllData();
    renderHearthHero();
    renderJournal();
    showToast('本地数据已清空');
  });
}

// ================= Bedside Night Mode =================
async function enterBedsideMode() {
  const { isOnTime } = recordBedtimeCommit(settings.bedTime);
  const locked = await acquireWakeLock();
  $('bedside-wakelock-status').textContent = locked
    ? '🌙 防息屏常亮已开启 · 床头暗光模式'
    : '🌙 床头暗光护眼模式（建议插电保持屏幕常亮）';

  $('bedside-target-time').textContent = settings.wakeTime;
  $('bedside-ritual-text').textContent = settings.selectedRitual;
  $('overlay-bedside').classList.remove('hidden');

  if (isOnTime) {
    showToast('🔥 准时添柴入睡！明早见');
  }

  let triggeredMinuteKey = '';
  const tick = () => {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const nowStr = `${hh}:${mm}`;
    $('bedside-clock').textContent = nowStr;

    const [wh, wm] = settings.wakeTime.split(':').map(Number);
    const target = new Date(now);
    target.setHours(wh, wm, 0, 0);
    if (target <= now) target.setDate(target.getDate() + 1);
    const minsLeft = Math.round((target - now) / 60000);
    const lh = Math.floor(minsLeft / 60);
    const lm = minsLeft % 60;
    $('bedside-remaining').textContent = `${lh}小时${lm}分`;

    const minuteKey = `${getTodayKey(now)}-${nowStr}`;
    if (nowStr === settings.wakeTime && triggeredMinuteKey !== minuteKey) {
      triggeredMinuteKey = minuteKey;
      exitBedsideMode();
      startWakeSprint({ ringAlarm: true });
    }
  };

  tick();
  clearInterval(bedsideInterval);
  bedsideInterval = setInterval(tick, 1000);
}

function exitBedsideMode() {
  clearInterval(bedsideInterval);
  clearTimeout(bedsideTestTimeout);
  bedsideInterval = null;
  bedsideTestTimeout = null;
  if (fireplaceOn) {
    fireplaceOn = toggleFireplaceNoise(false);
    $('btn-toggle-fireplace').textContent = '🔥 开启壁炉白噪音';
  }
  releaseWakeLock();
  $('overlay-bedside').classList.add('hidden');
}

// ================= Wake-up Sprint (Stages 0 -> 4) =================
function setWakeStage(stageIndex) {
  document.querySelectorAll('.wake-stage').forEach((el, idx) => {
    el.classList.toggle('active', idx === stageIndex);
  });
  document.querySelectorAll('.step-dot').forEach((dot) => {
    const s = Number(dot.dataset.step);
    dot.classList.toggle('active', s === stageIndex);
    dot.classList.toggle('done', s < stageIndex);
  });
}

function startWakeSprint({ ringAlarm = false, skipSunrise = false } = {}) {
  wakeActive = true;
  wakeStartMs = Date.now();
  capturedPolaroidUrl = null;
  quizCorrectCount = 0;
  quizAttemptIndex = 0;
  quizUsedLogic = new Set();

  acquireWakeLock();
  $('overlay-wake').classList.remove('hidden');

  clearInterval(wakeElapsedInterval);
  $('wake-elapsed-timer').textContent = '00:00';
  wakeElapsedInterval = setInterval(() => {
    const sec = Math.floor((Date.now() - wakeStartMs) / 1000);
    $('wake-elapsed-timer').textContent = formatSec(sec);
  }, 500);

  // Stage 0 clock & weather text
  const now = new Date();
  $('wake-big-clock').textContent = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  $('wake-stage0-weather').textContent = currentWeather
    ? `${currentWeather.cityName} ${currentWeather.temp}°C（体感 ${currentWeather.feelsLike}°C）· ${currentWeather.desc}，先在被窝里热身再下床`
    : '外面寒意正浓，但先不用急着掀被子，跟着暖醒一步步升温！';

  if (skipSunrise) {
    enterWarmupStage();
    return;
  }

  setWakeStage(0);
  if (ringAlarm) {
    startAlarmLoop(settings.sound);
  }
}

function exitWakeSprint() {
  wakeActive = false;
  stopAlarmLoop();
  stopSpeaking();
  clearInterval(wakeElapsedInterval);
  clearInterval(warmupInterval);
  stopLiveCamera($('camera-video'));
  releaseWakeLock();
  $('overlay-wake').classList.add('hidden');
}

// -------- Stage 1: 60s In-bed Warm-up + AI Voice Briefing --------
function enterWarmupStage() {
  stopAlarmLoop();
  setWakeStage(1);

  const stats = computeStats();
  const script = buildMorningScript({
    persona: settings.persona,
    weather: currentWeather,
    ritual: settings.selectedRitual,
    streak: stats.streak
  });
  $('voice-transcript').textContent = script;

  const wave = $('voice-wave');
  const statusLabel = $('voice-status-label');

  const triggerVoice = () => {
    if (!settings.enableVoice) {
      statusLabel.textContent = '语音播报已关闭（可阅读文字鼓励）';
      wave.classList.remove('speaking');
      return;
    }
    const started = speakChinese(script, {
      onStart: () => {
        wave.classList.add('speaking');
        statusLabel.textContent = 'AI 晨间语音播报中...';
      },
      onEnd: () => {
        wave.classList.remove('speaking');
        statusLabel.textContent = '播报完成 · 点击可重播';
      }
    });
    if (!started) {
      statusLabel.textContent = '当前设备不支持语音合成，请看暖心文案';
    }
  };
  triggerVoice();

  $('btn-replay-voice').onclick = () => {
    speakChinese(script, {
      onStart: () => {
        wave.classList.add('speaking');
        statusLabel.textContent = '正在重播晨间语音...';
      },
      onEnd: () => {
        wave.classList.remove('speaking');
        statusLabel.textContent = '播报完成 · 点击可重播';
      }
    });
  };

  // Warm-up countdown ring
  const totalSec = settings.warmupSeconds || 60;
  let remaining = totalSec;
  const ring = $('warmup-ring-progress');
  const circumference = 2 * Math.PI * 78; // ~490
  ring.style.strokeDasharray = String(circumference);

  let lastStepIdx = -1;
  const renderTick = () => {
    const progress = (totalSec - remaining) / totalSec;
    ring.style.strokeDashoffset = String(circumference * (1 - progress));
    $('warmup-countdown').textContent = `${remaining}s`;

    const stepIdx = Math.min(
      WARMUP_STEPS.length - 1,
      Math.floor(((totalSec - remaining) / totalSec) * WARMUP_STEPS.length)
    );
    if (stepIdx !== lastStepIdx) {
      if (lastStepIdx >= 0) playSoftTick();
      lastStepIdx = stepIdx;
      const step = WARMUP_STEPS[stepIdx];
      $('warmup-emoji').textContent = step.emoji;
      $('warmup-step-title').textContent = `动作 ${stepIdx + 1}/4：${step.title}`;
      $('warmup-step-desc').textContent = step.desc;
    }
  };

  renderTick();
  clearInterval(warmupInterval);
  warmupInterval = setInterval(() => {
    remaining -= 1;
    if (remaining <= 0) {
      clearInterval(warmupInterval);
      playSuccessChime();
      advanceAfterWarmup();
    } else {
      renderTick();
    }
  }, 1000);
}

function advanceAfterWarmup() {
  clearInterval(warmupInterval);
  stopSpeaking();
  if (settings.enableQuiz) {
    enterQuizStage();
  } else if (settings.enablePhoto) {
    enterPhotoStage();
  } else {
    completeWakeCheckin(null);
  }
}

// -------- Stage 2: 2-Question Fun Wake-up Quiz --------
function enterQuizStage() {
  setWakeStage(2);
  quizCorrectCount = 0;
  quizAttemptIndex = 0;
  quizUsedLogic = new Set();
  updateQuizPills();
  loadNextQuestion();
}

function updateQuizPills() {
  const p1 = $('quiz-pill-1');
  const p2 = $('quiz-pill-2');
  p1.className = `quiz-pill ${quizCorrectCount >= 1 ? 'done' : 'active'}`;
  p1.textContent = quizCorrectCount >= 1 ? '第 1 题 ✓' : '第 1 题';
  p2.className = `quiz-pill ${quizCorrectCount >= 2 ? 'done' : quizCorrectCount === 1 ? 'active' : ''}`;
  p2.textContent = quizCorrectCount >= 2 ? '第 2 题 ✓' : '第 2 题';
}

function loadNextQuestion() {
  currentQuestion = generateWakeQuestion(quizAttemptIndex, quizUsedLogic);
  quizAttemptIndex += 1;

  $('quiz-type-tag').textContent = currentQuestion.tag;
  $('quiz-prompt').textContent = currentQuestion.prompt;
  const vis = $('quiz-visual');
  vis.textContent = currentQuestion.visual;
  vis.style.color = currentQuestion.visualColor || '#ffd479';
  $('quiz-feedback').textContent = '';

  const optsWrap = $('quiz-options');
  optsWrap.innerHTML = '';
  let locked = false;

  currentQuestion.options.forEach((optText) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'quiz-opt-btn';
    btn.textContent = optText;
    btn.addEventListener('click', () => {
      if (locked) return;
      locked = true;
      if (optText === currentQuestion.answer) {
        btn.classList.add('correct');
        playSuccessChime();
        quizCorrectCount += 1;
        updateQuizPills();
        $('quiz-feedback').textContent =
          quizCorrectCount >= 2 ? '大脑完全开机！准备下床拍照打卡！' : '答对啦！再来 1 题彻底清醒～';

        setTimeout(() => {
          if (quizCorrectCount >= 2) {
            if (settings.enablePhoto) enterPhotoStage();
            else completeWakeCheckin(null);
          } else {
            loadNextQuestion();
          }
        }, 680);
      } else {
        btn.classList.add('wrong');
        playErrorBuzz();
        const card = $('quiz-card');
        card.classList.remove('shake');
        void card.offsetWidth;
        card.classList.add('shake');
        $('quiz-feedback').textContent = '哈哈还迷糊着呢！换一题再试一次～';
        setTimeout(() => loadNextQuestion(), 850);
      }
    });
    optsWrap.appendChild(btn);
  });
}

// -------- Stage 3: Off-Bed Photo Check-in --------
function enterPhotoStage() {
  setWakeStage(3);
  currentMission = pickRandomMission();
  $('photo-mission-target').textContent = currentMission;
  resetCameraUI();
}

function resetCameraUI() {
  stopLiveCamera($('camera-video'));
  capturedPolaroidUrl = null;
  $('camera-video').classList.add('hidden');
  $('photo-preview').classList.add('hidden');
  $('camera-placeholder').classList.remove('hidden');
  $('live-camera-controls').classList.add('hidden');
  $('preview-camera-controls').classList.add('hidden');
  $('input-camera-file').value = '';
}

function buildPolaroidMeta() {
  const now = new Date();
  const elapsedSec = Math.max(1, Math.floor((Date.now() - wakeStartMs) / 1000));
  return {
    dateStr: getTodayKey(now),
    timeStr: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
    tempText: currentWeather ? `${currentWeather.cityName} ${currentWeather.temp}°C` : '冬日清晨',
    elapsedText: formatDurationZh(elapsedSec),
    mission: currentMission
  };
}

function showPhotoPreview(dataUrl) {
  capturedPolaroidUrl = dataUrl;
  stopLiveCamera($('camera-video'));
  $('camera-video').classList.add('hidden');
  $('camera-placeholder').classList.add('hidden');
  $('live-camera-controls').classList.add('hidden');

  $('photo-preview').src = dataUrl;
  $('photo-preview').classList.remove('hidden');
  $('preview-camera-controls').classList.remove('hidden');
}

// -------- Stage 4: Celebration & Save --------
async function completeWakeCheckin(polaroidDataUrl) {
  clearInterval(wakeElapsedInterval);
  stopLiveCamera($('camera-video'));
  playSuccessChime();

  const now = new Date();
  const dateKey = getTodayKey(now);
  const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const elapsedSec = Math.max(1, Math.floor((Date.now() - wakeStartMs) / 1000));

  saveWakeLog({
    date: dateKey,
    time: timeStr,
    elapsedSec,
    ritual: settings.selectedRitual,
    hasPhoto: Boolean(polaroidDataUrl)
  });

  if (polaroidDataUrl) {
    await savePhotoRecord({
      id: `${dateKey}-${Date.now()}`,
      date: dateKey,
      time: timeStr,
      elapsedSec,
      mission: currentMission,
      dataUrl: polaroidDataUrl,
      createdAt: Date.now()
    });
  }

  const stats = computeStats();
  renderHearthHero();

  $('celebrate-stats').textContent = `本次仅用 ${formatDurationZh(elapsedSec)} 离开被窝 · 连续早起 ${stats.streak} 天`;
  $('celebrate-ritual-text').textContent = settings.selectedRitual;

  if (polaroidDataUrl) {
    $('celebrate-photo').src = polaroidDataUrl;
    $('celebrate-polaroid-wrap').classList.remove('hidden');
  } else {
    $('celebrate-polaroid-wrap').classList.add('hidden');
  }

  setWakeStage(4);
}

// ================= Event Binding =================
function bindActions() {
  $('btn-refresh-weather').addEventListener('click', () => {
    refreshWeather(true);
    showToast('已刷新当地实时气温');
  });

  $('btn-start-bedside').addEventListener('click', () => enterBedsideMode());

  $('btn-start-wake-now').addEventListener('click', () => {
    startWakeSprint({ ringAlarm: false, skipSunrise: true });
  });

  $('btn-quick-demo').addEventListener('click', () => {
    showToast('开启完整日出破冰体验！');
    startWakeSprint({ ringAlarm: true, skipSunrise: false });
  });

  // Bedside controls
  $('btn-exit-bedside').addEventListener('click', () => exitBedsideMode());
  $('btn-toggle-fireplace').addEventListener('click', () => {
    fireplaceOn = toggleFireplaceNoise(!fireplaceOn);
    $('btn-toggle-fireplace').textContent = fireplaceOn ? '🔇 关闭壁炉白噪音' : '🔥 开启壁炉白噪音';
  });
  $('btn-bedside-test-5s').addEventListener('click', () => {
    showToast('5 秒后将自动触发日出响铃...');
    clearTimeout(bedsideTestTimeout);
    bedsideTestTimeout = setTimeout(() => {
      exitBedsideMode();
      startWakeSprint({ ringAlarm: true, skipSunrise: false });
    }, 5000);
  });

  // Wake Stage 0
  $('btn-wake-begin').addEventListener('click', () => enterWarmupStage());
  $('btn-wake-cancel').addEventListener('click', () => exitWakeSprint());

  // Wake Stage 1
  $('btn-skip-warmup').addEventListener('click', () => advanceAfterWarmup());

  // Wake Stage 3 (Camera)
  $('btn-shuffle-mission').addEventListener('click', () => {
    currentMission = pickRandomMission(currentMission);
    $('photo-mission-target').textContent = currentMission;
  });

  $('btn-open-live-camera').addEventListener('click', async () => {
    const videoEl = $('camera-video');
    try {
      await startLiveCamera(videoEl);
      $('camera-placeholder').classList.add('hidden');
      videoEl.classList.remove('hidden');
      $('live-camera-controls').classList.remove('hidden');
    } catch (err) {
      showToast(err.message || '无法开启实时相机，请使用手机自带相机拍照');
    }
  });

  $('btn-capture-photo').addEventListener('click', () => {
    const videoEl = $('camera-video');
    const url = renderPolaroid(videoEl, buildPolaroidMeta());
    showPhotoPreview(url);
  });

  $('btn-stop-camera').addEventListener('click', () => resetCameraUI());

  $('input-camera-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const img = await loadImageFile(file);
      const url = renderPolaroid(img, buildPolaroidMeta());
      showPhotoPreview(url);
    } catch {
      showToast('读取照片失败，请重试');
    }
  });

  $('btn-retake-photo').addEventListener('click', () => resetCameraUI());
  $('btn-confirm-photo').addEventListener('click', () => completeWakeCheckin(capturedPolaroidUrl));
  $('btn-fallback-checkin').addEventListener('click', () => {
    showToast('已确认离床，正在点燃今日暖炉！');
    completeWakeCheckin(null);
  });

  // Wake Stage 4
  $('btn-finish-wake').addEventListener('click', () => {
    exitWakeSprint();
    switchTab('home');
    renderJournal();
  });

  // Lightbox
  $('btn-close-lightbox').addEventListener('click', () => {
    $('overlay-lightbox').classList.add('hidden');
  });
  $('btn-delete-photo').addEventListener('click', async () => {
    if (!lightboxPhotoId) return;
    await deletePhotoRecord(lightboxPhotoId);
    $('overlay-lightbox').classList.add('hidden');
    renderJournal();
    showToast('已删除这张晨间照片');
  });
}

// ================= Service Worker & Boot =================
function registerSW() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

async function boot() {
  initNavigation();
  initSettingsUI();
  renderRitualChips();
  renderHearthHero();
  updateGreetingAndClock();
  bindActions();
  registerSW();

  setInterval(updateGreetingAndClock, 30000);

  // Fetch live weather without blocking initial paint
  await refreshWeather(false);

  // Handle deep-link query params (?mode=wake or ?mode=bedside)
  const params = new URLSearchParams(window.location.search);
  const mode = params.get('mode');
  if (mode === 'wake') {
    startWakeSprint({ ringAlarm: false, skipSunrise: false });
  } else if (mode === 'bedside') {
    enterBedsideMode();
  }
}

boot();

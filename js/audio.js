// Pure Web Audio synthesizer (zero external MP3 dependencies) + Chinese Web Speech API broadcaster

let audioCtx = null;
let alarmTimer = null;
let fireplaceNodes = null;

function ensureContext() {
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    audioCtx = new AudioContextClass();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq, startTime, duration, type = 'sine', peakGain = 0.14) {
  const ctx = ensureContext();
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, startTime);

  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.exponentialRampToValueAtTime(peakGain, startTime + 0.04);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(startTime);
  osc.stop(startTime + duration + 0.04);
}

export function playAlarmPattern(style = 'chime', intensity = 1) {
  const ctx = ensureContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  const vol = Math.min(0.26, 0.07 + intensity * 0.13);

  if (style === 'chime') {
    // Warm sunrise pentatonic wind chime
    const notes = [523.25, 659.25, 783.99, 1046.5, 880.0];
    notes.forEach((f, idx) => {
      playTone(f, now + idx * 0.24, 0.9, 'sine', vol);
    });
  } else if (style === 'chord') {
    // Gentle warm sunrise major9 swell
    [261.63, 329.63, 392.0, 493.88, 587.33].forEach((f) => {
      playTone(f, now, 1.8, 'triangle', vol * 0.65);
    });
  } else {
    // Energetic morning pulse
    [587.33, 739.99, 880.0, 1174.66].forEach((f, idx) => {
      playTone(f, now + idx * 0.16, 0.28, 'triangle', vol);
    });
  }
}

export function startAlarmLoop(style = 'chime') {
  stopAlarmLoop();
  let step = 0;
  playAlarmPattern(style, 0.25);
  alarmTimer = setInterval(() => {
    step += 1;
    // Gently ramp up volume over ~20 seconds
    const intensity = Math.min(1, 0.25 + step * 0.15);
    playAlarmPattern(style, intensity);
  }, 2600);
}

export function stopAlarmLoop() {
  if (alarmTimer) {
    clearInterval(alarmTimer);
    alarmTimer = null;
  }
}

export function playSoftTick() {
  const ctx = ensureContext();
  if (!ctx) return;
  playTone(660, ctx.currentTime, 0.18, 'sine', 0.08);
}

export function playSuccessChime() {
  const ctx = ensureContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
    playTone(f, now + idx * 0.1, 0.45, 'triangle', 0.14);
  });
}

export function playErrorBuzz() {
  const ctx = ensureContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  playTone(210, now, 0.16, 'sawtooth', 0.07);
  playTone(175, now + 0.14, 0.18, 'sawtooth', 0.07);
}

// Cozy bedside fireplace rumble + gentle crackle noise
export function toggleFireplaceNoise(enable) {
  if (!enable) {
    if (fireplaceNodes) {
      try {
        fireplaceNodes.source.stop();
        fireplaceNodes.gain.disconnect();
      } catch {
        // ignore
      }
      fireplaceNodes = null;
    }
    return false;
  }

  const ctx = ensureContext();
  if (!ctx) return false;
  if (fireplaceNodes) return true;

  const bufferSize = ctx.sampleRate * 3;
  const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let lastOut = 0;
  for (let i = 0; i < bufferSize; i++) {
    const white = Math.random() * 2 - 1;
    // Warm brown noise base
    lastOut = (lastOut + 0.025 * white) / 1.025;
    // Occasional gentle wood crackle
    const crackle = Math.random() > 0.9994 ? (Math.random() * 0.55 - 0.275) : 0;
    data[i] = lastOut * 2.2 + crackle;
  }

  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 520;

  const gain = ctx.createGain();
  gain.gain.value = 0.18;

  source.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  source.start();

  fireplaceNodes = { source, filter, gain };
  return true;
}

// ================= Chinese Morning Voice Broadcaster =================
export function buildMorningScript({ persona = 'warm', weather, ritual, streak = 0 }) {
  const now = new Date();
  const hh = now.getHours();
  const mm = String(now.getMinutes()).padStart(2, '0');
  const timeStr = `${hh}点${mm}分`;
  const temp = weather ? `${weather.temp}度，体感${weather.feelsLike}度，${weather.desc}` : '天气微凉';

  if (persona === 'savage') {
    return `醒醒！现在已经${timeStr}啦！外面${temp}，被窝虽然像封印，但手机刷下去只会越躺越冷。先跟着屏幕在被窝里动动脚趾热身60秒，然后麻溜下床去完成「${ritual}」！你已经连续早起${streak}天了，别在冬天认输！`;
  }
  if (persona === 'crisp') {
    return `早安。现在是${timeStr}，${weather?.cityName || '当前位置'}${temp}。请先完成60秒被窝热身，随后通过两道清醒问答并离床拍照。今日第一件暖事：${ritual}。现在开始。`;
  }
  // warm (default)
  return `早安呀，辛苦啦！现在是${timeStr}，外面${temp}，确实有点冷，所以不用立刻掀被子。先跟着屏幕在被窝里暖身60秒，把身体叫醒。等会儿下床先去「${ritual}」，今天的暖阳正在等你哦！`;
}

export function speakChinese(text, { onStart, onEnd } = {}) {
  stopSpeaking();
  if (!('speechSynthesis' in window)) {
    onEnd?.();
    return false;
  }

  try {
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'zh-CN';
    utter.rate = 1.02;
    utter.pitch = 1.02;

    const voices = window.speechSynthesis.getVoices();
    const zhVoice =
      voices.find((v) => v.lang.includes('zh-CN') && (v.name.includes('Ting') || v.name.includes('Xiaoxiao') || v.name.includes('Google'))) ||
      voices.find((v) => v.lang.toLowerCase().startsWith('zh'));
    if (zhVoice) utter.voice = zhVoice;

    utter.onstart = () => onStart?.();
    utter.onend = () => onEnd?.();
    utter.onerror = () => onEnd?.();

    window.speechSynthesis.speak(utter);
    return true;
  } catch {
    onEnd?.();
    return false;
  }
}

export function stopSpeaking() {
  if ('speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

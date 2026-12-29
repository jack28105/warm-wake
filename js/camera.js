// Live rear camera + native file camera fallback + cozy winter Polaroid watermark rendering

export const PHOTO_MISSIONS = [
  '浴室洗手台或牙刷',
  '你的水杯 / 热饮杯',
  '拉开窗帘后的窗外天色',
  '书桌或客厅的一角',
  '放在门边的鞋子或冬日外套'
];

let activeStream = null;

export function pickRandomMission(exclude = '') {
  const pool = PHOTO_MISSIONS.filter((m) => m !== exclude);
  return pool[Math.floor(Math.random() * pool.length)] || PHOTO_MISSIONS[0];
}

export async function startLiveCamera(videoEl) {
  stopLiveCamera(videoEl);
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error('当前浏览器不支持实时相机，请使用「调用手机相机拍照」');
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 960 }, height: { ideal: 720 } },
    audio: false
  });
  activeStream = stream;
  videoEl.srcObject = stream;
  await videoEl.play();
  return stream;
}

export function stopLiveCamera(videoEl) {
  if (activeStream) {
    activeStream.getTracks().forEach((t) => t.stop());
    activeStream = null;
  }
  if (videoEl) {
    videoEl.srcObject = null;
  }
}

// Render captured image into a cozy winter Polaroid card (compressed JPEG dataURL)
export function renderPolaroid(sourceEl, { dateStr, timeStr, tempText, elapsedText, mission }) {
  const canvas = document.createElement('canvas');
  const W = 720;
  const H = 640;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // Warm cream Polaroid paper background
  ctx.fillStyle = '#fbf5ec';
  ctx.fillRect(0, 0, W, H);

  // Draw cropped 4:3 photo in top area
  const pad = 28;
  const photoW = W - pad * 2;
  const photoH = 480;

  const srcW = sourceEl.videoWidth || sourceEl.naturalWidth || 640;
  const srcH = sourceEl.videoHeight || sourceEl.naturalHeight || 480;
  const targetRatio = photoW / photoH;
  const srcRatio = srcW / srcH;

  let sx = 0, sy = 0, sw = srcW, sh = srcH;
  if (srcRatio > targetRatio) {
    sw = srcH * targetRatio;
    sx = (srcW - sw) / 2;
  } else {
    sh = srcW / targetRatio;
    sy = (srcH - sh) / 2;
  }

  ctx.save();
  roundRect(ctx, pad, pad, photoW, photoH, 16);
  ctx.clip();
  ctx.drawImage(sourceEl, sx, sy, sw, sh, pad, pad, photoW, photoH);

  // Subtle warm sunrise corner badge on photo
  const grad = ctx.createLinearGradient(pad, pad + photoH - 96, pad, pad + photoH);
  grad.addColorStop(0, 'rgba(18, 12, 9, 0)');
  grad.addColorStop(1, 'rgba(18, 12, 9, 0.62)');
  ctx.fillStyle = grad;
  ctx.fillRect(pad, pad + photoH - 96, photoW, 96);

  ctx.fillStyle = '#ffe1a8';
  ctx.font = 'bold 24px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText(`🔥 暖醒打卡 · ${mission}`, pad + 20, pad + photoH - 26);
  ctx.restore();

  // Polaroid bottom handwriting/caption strip
  ctx.fillStyle = '#2e1f17';
  ctx.font = 'bold 28px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText(`${dateStr}  ${timeStr}`, pad + 4, pad + photoH + 52);

  ctx.fillStyle = '#7b5c4a';
  ctx.font = '22px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText(`离床用时 ${elapsedText}  ·  ${tempText}`, pad + 4, pad + photoH + 92);

  ctx.fillStyle = '#d95b2b';
  ctx.font = 'bold 22px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  const brand = 'WarmWake ☀️';
  const bw = ctx.measureText(brand).width;
  ctx.fillText(brand, W - pad - bw - 4, pad + photoH + 92);

  return canvas.toDataURL('image/jpeg', 0.82);
}

export function loadImageFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

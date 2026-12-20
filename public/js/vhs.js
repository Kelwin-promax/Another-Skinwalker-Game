// Analog horror: the whole game is an old VHS tape somebody found. Tape grain, a tracking band that
// crawls down the picture, an on-screen display (PLAY / REC, tape counter, a date stamp), the picture
// tearing when something is close, emergency broadcast cards at nightfall and the odd frame that
// should not be on the tape at all.
// Everything is drawn on one small canvas and a few DOM elements over the game: no extra render pass.

const FLASHES = [
  'DO NOT LOOK AT THE DEER',
  'IT KNOWS YOUR NAME',
  'IT IS WEARING THEM',
  'IT WAS NEVER A DEER',
  'DO NOT LET IT IN',
  'THE WINDOWS',
  'IT IS ON THE ROOF',
  'COUNT THE HUNTERS AGAIN',
];
const ALERT = [
  'EMERGENCY ALERT SYSTEM',
  'THE FOLLOWING MESSAGE IS TRANSMITTED AT THE REQUEST OF THE ISLAND WARDEN',
  'A CIVIL DANGER WARNING IS IN EFFECT UNTIL SUNRISE',
  'STAY INDOORS. BAR ALL DOORS. COVER ALL WINDOWS.',
  'DO NOT LOOK OUT OF THE WINDOWS. IF SOMETHING LOOKS IN, DO NOT MOVE.',
  'IF YOU HEAR A VOICE YOU KNOW CALLING FROM OUTSIDE, IT IS NOT THEM.',
  'THIS IS NOT A TEST.',
];

export class Vhs {
  constructor(light = false) {
    this.light = light;
    this.t = 0;
    this.glitchT = 0; this.glitchK = 0;
    this.band = 0.3; this.bandV = 0.05;
    this.fear = 0;
    this.nextFlash = 40;
    this.counter = 0;
    const css = document.createElement('style');
    css.textContent = `
#vhs { position: fixed; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 4; opacity: .2; mix-blend-mode: screen; }
#vhsLines { position: fixed; inset: 0; pointer-events: none; z-index: 4;
  background: repeating-linear-gradient(to bottom, rgba(0,0,0,.18) 0px, rgba(0,0,0,.18) 1px, transparent 2px, transparent 3px); }
#vhsOsd { position: fixed; inset: 0; pointer-events: none; z-index: 6; font: 600 22px/1.1 'Courier New', monospace; color: #e8e8e8; letter-spacing: 1px;
  text-shadow: 2px 0 rgba(255,0,60,.55), -2px 0 rgba(0,200,255,.5), 0 0 4px rgba(255,255,255,.35); }
#vhsOsd .tl { position: absolute; left: 4%; top: 13%; }
#vhsOsd .bl { position: absolute; left: 4%; bottom: 9%; }
#vhsOsd .rec { color: #ff2a2a; }
#vhsCard { position: fixed; inset: 0; pointer-events: none; z-index: 7; display: none; flex-direction: column; align-items: center; justify-content: center;
  background: #000; color: #f2f2f2; font: 700 26px/1.35 'Courier New', monospace; text-align: center; padding: 0 8%;
  text-shadow: 3px 0 rgba(255,0,60,.6), -3px 0 rgba(0,200,255,.55); }
#vhsCard.alert { background: linear-gradient(#06103a, #000 70%); }
#vhsCard .head { font-size: 34px; color: #ff3b3b; margin-bottom: 18px; letter-spacing: 3px; }
#vhsCard .line { font-size: 21px; margin: 6px 0; opacity: .92; }
#vhsCard.flash { font-size: 9vw; line-height: 1; color: #ddd; }
@media (max-width: 700px) { #vhsOsd { font-size: 15px; } #vhsCard { font-size: 18px; } #vhsCard .head { font-size: 22px; } #vhsCard .line { font-size: 14px; } }`;
    document.head.appendChild(css);
    this.cv = document.createElement('canvas');
    this.cv.id = 'vhs';
    this.cv.width = 192; this.cv.height = 108;
    this.ctx = this.cv.getContext('2d');
    this.lines = Object.assign(document.createElement('div'), { id: 'vhsLines' });
    this.osd = Object.assign(document.createElement('div'), { id: 'vhsOsd' });
    this.osd.innerHTML = '<div class="tl"></div><div class="bl"></div>';
    this.card = Object.assign(document.createElement('div'), { id: 'vhsCard' });
    document.body.append(this.cv, this.lines, this.osd, this.card);
    this.tl = this.osd.querySelector('.tl'); this.bl = this.osd.querySelector('.bl');
    // a few frames of tape grain, made once
    this.noise = [];
    for (let k = 0; k < 4; k++) {
      const img = this.ctx.createImageData(192, 108);
      for (let i = 0; i < img.data.length; i += 4) {
        const v = Math.random() < 0.5 ? 0 : Math.random() * 255;
        img.data[i] = v; img.data[i + 1] = v * 0.95; img.data[i + 2] = v; img.data[i + 3] = v * 0.35;
      }
      this.noise.push(img);
    }
    this.gameCanvas = null;
    this.cardUntil = 0;
    this.visible(false);
  }

  visible(on) {
    for (const el of [this.cv, this.lines, this.osd]) el.style.display = on ? '' : 'none';
  }

  // the picture tears for a moment. k: how badly (about 0.3 to 2)
  glitch(k = 1) {
    this.glitchT = Math.max(this.glitchT, 0.25 + k * 0.45);
    this.glitchK = Math.max(this.glitchK, k);
  }

  // an emergency broadcast over the picture for a few seconds
  alert(lines = ALERT, secs = 5.5) {
    this.card.className = 'alert';
    this.card.innerHTML = `<div class="head">${lines[0]}</div>` + lines.slice(1).map((l) => `<div class="line">${l}</div>`).join('');
    this.showCard(secs);
    this.glitch(1.2);
  }
  // a title card: TAPE 2, DAY 3...
  title(big, small = '', secs = 2.2) {
    this.card.className = '';
    this.card.innerHTML = `<div class="head" style="color:#eee">${big}</div>${small ? `<div class="line">${small}</div>` : ''}`;
    this.showCard(secs);
    this.glitch(0.8);
  }
  showCard(secs) {
    this.card.style.display = 'flex';
    this.card.style.opacity = '0.93';
    this.cardUntil = this.t + secs;
  }

  // a frame that shouldn't be on the tape
  flash() {
    this.card.className = 'flash';
    this.card.textContent = FLASHES[(Math.random() * FLASHES.length) | 0];
    this.card.style.display = 'flex';
    this.card.style.opacity = '1';
    this.cardUntil = this.t + 0.09 + Math.random() * 0.06;
    this.glitch(0.6);
    return true;
  }

  // dt; night: is it night; fear: 0..1, how close the thing is; recording: show REC; joined: in the game
  update(dt, { night, fear, joined, canvas }) {
    this.t += dt;
    this.gameCanvas = canvas;
    this.visible(joined);
    if (this.cardUntil && this.t > this.cardUntil) {
      const left = this.cardUntil + 0.5 - this.t;
      this.card.style.opacity = String(Math.max(0, left / 0.5) * 0.93);
      if (left <= 0) { this.card.style.display = 'none'; this.cardUntil = 0; }
    }
    if (!joined) { if (canvas) canvas.style.transform = ''; return; }
    this.fear += (fear - this.fear) * Math.min(1, dt * 3);
    this.counter += dt;
    // the creature close by is enough to make the tape go bad
    if (this.fear > 0.35 && Math.random() < dt * this.fear * 1.4) this.glitch(0.25 + this.fear * 0.5);
    if (night) {
      this.nextFlash -= dt;
      if (this.nextFlash <= 0) { this.nextFlash = 45 + Math.random() * 60; this.flash(); }
    }
    this.glitchT = Math.max(0, this.glitchT - dt);
    if (this.glitchT <= 0) this.glitchK = 0;
    const g = this.glitchT > 0 ? this.glitchK * Math.min(1, this.glitchT * 3) : 0;

    // on-screen display
    if ((this._osdT = (this._osdT ?? 0) - dt) <= 0) {
      this._osdT = 0.25;
      const s = Math.floor(this.counter), hh = String(Math.floor(s / 3600)).padStart(1, '0'), mm = String(Math.floor(s / 60) % 60).padStart(2, '0'), ss = String(s % 60).padStart(2, '0');
      const blink = Math.floor(this.t * 2) % 2 === 0;
      this.tl.innerHTML = night ? `<span class="rec">${blink ? '●' : '&nbsp;'}</span> REC` : 'PLAY ▶';
      const clock = night ? `AM 0${3 + Math.floor(s / 600) % 3}:${mm}:${ss}` : `PM 0${4 + Math.floor(s / 600) % 3}:${mm}:${ss}`;
      this.bl.innerHTML = `SP &nbsp;${hh}:${mm}:${ss}<br>OCT.31 1994 &nbsp;${clock}`;
    }

    // the picture itself: grain, the tracking band, and tearing
    const x = this.ctx, W = 192, H = 108;
    if ((this._drawT = (this._drawT ?? 0) - dt) <= 0) {
      this._drawT = this.light ? 1 / 12 : 1 / 20;
      x.putImageData(this.noise[(Math.random() * 4) | 0], 0, 0);
      this.band += this.bandV * this._drawT * 20 * (1 + g * 4);
      if (this.band > 1.2 || Math.random() < 0.004) { this.band = -0.2; this.bandV = 0.03 + Math.random() * 0.05; }
      const by = this.band * H, bh = 3 + g * 10 + this.fear * 4;
      x.fillStyle = `rgba(255,255,255,${0.1 + g * 0.25})`;
      for (let i = 0; i < bh * 3; i++) x.fillRect(Math.random() * W, by + Math.random() * bh, 2 + Math.random() * 20, 1);
      if (g > 0) {
        // torn lines, colour fringes
        for (let i = 0; i < 6 * g; i++) {
          const y = Math.random() * H;
          x.fillStyle = ['rgba(255,0,80,.35)', 'rgba(0,220,255,.3)', 'rgba(255,255,255,.4)'][i % 3];
          x.fillRect(0, y, W, 1 + Math.random() * 3 * g);
        }
      }
      this.cv.style.opacity = String(0.13 + this.fear * 0.2 + g * 0.35);
    }
    if (canvas) {
      // the picture jumps sideways, the way a worn tape does
      if (g > 0.05) {
        const dx = (Math.random() - 0.5) * 26 * g, sk = (Math.random() - 0.5) * 3 * g;
        canvas.style.transform = `translateX(${dx.toFixed(1)}px) skewX(${sk.toFixed(2)}deg)`;
        canvas.style.filter = Math.random() < 0.12 * g ? 'invert(1) hue-rotate(180deg)' : this.light ? '' : 'contrast(1.12) saturate(0.55) sepia(0.15)';
      } else if (canvas.style.transform) {
        canvas.style.transform = '';
        canvas.style.filter = this.light ? '' : 'contrast(1.12) saturate(0.55) sepia(0.15)';
      } else if (!this.light && !canvas.style.filter) canvas.style.filter = 'contrast(1.12) saturate(0.55) sepia(0.15)';
    }
  }
}

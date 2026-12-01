
(function () {
  "use strict";
  var probe = window.__tropikalMusic || (window.__tropikalMusic = {
    src: "", playing: false, loop: false, volume: 0, muted: false,
    blocked: false, plays: 0, stops: 0, failures: 0
  });
  function volumeOf(value) {
    return typeof value === "number" && isFinite(value) ? Math.max(0, Math.min(1, value)) : 0.8;
  }
  function parse(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    var src = typeof value.src === "string" ? value.src : "";
    if (!/^data:audio\/[a-z0-9.+-]+;base64,/i.test(src)) return null;
    var asset = typeof value.asset === "string" ? value.asset : "";
    return {
      pack_id: typeof value.pack_id === "string" ? value.pack_id : "",
      asset: asset,
      name: typeof value.name === "string" && value.name.trim() ? value.name.trim() : "",
      src: src,
      volume: volumeOf(value.volume),
      loop: typeof value.loop === "boolean" ? value.loop : true
    };
  }
  function mount(value, button, labels) {
    var music = parse(value);
    probe.src = music ? music.src : "";
    probe.playing = false;
    probe.loop = music ? music.loop : false;
    probe.volume = music ? music.volume : 0;
    probe.muted = false;
    probe.blocked = false;
    if (!music) {
      if (button) button.hidden = true;
      window.__tropikalMusicApi = null;
      return null;
    }
    var text = labels || {};
    var audio = new Audio(music.src);
    audio.preload = "auto";
    audio.loop = music.loop;
    audio.volume = music.volume;
    /* Silencio global (M): la música se pausa, no sólo se mutea el volumen.
     * "wanted" recuerda la intención para reanudar al desilenciar y
     * "suspended" la pausa de partida (H/P), que manda sobre M. */
    var wanted = false;
    var suspended = false;
    var muteApi = window.__tropikalGameAudio || null;
    function gameMuted() { return !!(muteApi && muteApi.isMuted && muteApi.isMuted()); }
    audio.addEventListener("ended", function () {
      probe.playing = false;
      wanted = false;
      refresh();
    });
    function refresh() {
      if (!button) return;
      button.hidden = false;
      var title = probe.blocked ? (text.blocked || "Play music")
        : probe.muted ? (text.unmute || "Unmute music")
        : (text.mute || "Mute music");
      button.title = title;
      button.setAttribute("aria-label", title);
      button.textContent = probe.muted ? "\u266a \u00d7" : probe.blocked ? "\u266a \u25b6" : "\u266a";
      button.classList.toggle("music-blocked", !!probe.blocked);
      button.classList.toggle("music-muted", !!probe.muted);
      button.classList.toggle("music-game-muted", gameMuted());
    }
    function fail() {
      probe.playing = false;
      probe.blocked = true;
      probe.failures += 1;
      refresh();
    }
    function play() {
      wanted = true;
      if (gameMuted() || suspended) {
        try { audio.pause(); } catch (e) {}
        probe.playing = false;
        refresh();
        return false;
      }
      var attempt;
      try { attempt = audio.play(); } catch (e) { fail(); return false; }
      if (attempt && typeof attempt.then === "function") {
        attempt.then(function () {
          probe.playing = true;
          probe.blocked = false;
          probe.plays += 1;
          refresh();
        }, fail);
        return true;
      }
      probe.playing = true;
      probe.blocked = false;
      probe.plays += 1;
      refresh();
      return true;
    }
    function stop() {
      wanted = false;
      try { audio.pause(); } catch (e) {}
      try { audio.currentTime = 0; } catch (e) {}
      probe.playing = false;
      probe.stops += 1;
      refresh();
    }
    function setMuted(muted) {
      probe.muted = !!muted;
      audio.muted = probe.muted;
      refresh();
    }
    function setSuspended(value) {
      suspended = value === true;
      if (suspended || gameMuted()) {
        try { audio.pause(); } catch (e) {}
        probe.playing = false;
      } else if (wanted) {
        play();
      }
      refresh();
    }
    var muteUnsubscribe = null;
    if (muteApi && muteApi.onChange) {
      muteUnsubscribe = muteApi.onChange(function (muted) {
        if (muted) {
          try { audio.pause(); } catch (e) {}
          probe.playing = false;
          probe.blocked = false;
          refresh();
        } else if (wanted && !suspended) {
          play();
        }
      });
    }
    var api = {
      audio: audio,
      music: music,
      play: play,
      stop: stop,
      setMuted: setMuted,
      setSuspended: setSuspended,
      dispose: function () {
        stop();
        if (typeof muteUnsubscribe === "function") muteUnsubscribe();
        try { if (window.__tropikalMusicApi === api) window.__tropikalMusicApi = null; } catch (e) {}
        try { audio.removeAttribute("src"); audio.load(); } catch (e) {}
      },
      isMuted: function () { return !!probe.muted; },
      isPlaying: function () { return !!probe.playing; }
    };
    if (button) button.addEventListener("click", function () {
      if (probe.blocked || !probe.playing) { play(); return; }
      setMuted(!probe.muted);
    });
    if (muteApi && muteApi.register) muteApi.register(audio, { autoResume: false });
    var started = false;
    function gesture() {
      if (started) return;
      started = true;
      window.removeEventListener("pointerdown", gesture, true);
      window.removeEventListener("keydown", gesture, true);
      window.removeEventListener("touchstart", gesture, true);
      if (!probe.playing) play();
    }
    window.addEventListener("pointerdown", gesture, true);
    window.addEventListener("keydown", gesture, true);
    window.addEventListener("touchstart", gesture, true);
    /* La app ya abrió la vista previa con un clic: intenta sonar de inmediato.
     * Si la política del navegador lo bloquea, los gestos de arriba reintentan
     * y el botón de música queda como reintento visible. */
    play();
    window.addEventListener("pagehide", stop);
    window.__tropikalMusicApi = api;
    refresh();
    return api;
  }
  window.__tropikalMusicParse = parse;
  window.__tropikalMusicMount = mount;
})();

(function () {
  "use strict";
  var KEY = "tropikal.gameMuted";
  var api = window.__tropikalGameAudio || (window.__tropikalGameAudio = {});
  var entries = [];
  var listeners = [];
  function readStored() {
    try { return window.localStorage.getItem(KEY) === "1"; } catch (e) { return false; }
  }
  function store(value) {
    try { window.localStorage.setItem(KEY, value ? "1" : "0"); } catch (e) {}
  }
  var muted = readStored();
  function find(el) {
    for (var i = 0; i < entries.length; i++) if (entries[i].el === el) return entries[i];
    return null;
  }
  function playingOf(entry) {
    try {
      return entry.isPlaying ? !!entry.isPlaying()
        : !!entry.el && !entry.el.paused && !entry.el.ended;
    } catch (e) { return false; }
  }
  function emit() {
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i](muted); } catch (e) {}
    }
  }
  function syncIndicator() {
    var button = document.querySelector('[data-testid="game-mute-toggle"]');
    if (!button) return;
    var label = button.querySelector('[data-testid="game-mute-indicator"]');
    var icon = button.querySelector('[data-testid="game-mute-icon"]');
    var sound = button.getAttribute("data-sound-label") || "Sonido";
    var silence = button.getAttribute("data-mute-label") || "Silencio";
    var title = muted
      ? (button.getAttribute("data-sound-title") || "Activar el sonido (M)")
      : (button.getAttribute("data-mute-title") || "Silenciar todo el sonido (M)");
    if (label) label.textContent = muted ? silence : sound;
    if (icon) icon.textContent = muted ? "\uD83D\uDD07" : "\uD83D\uDD0A";
    button.setAttribute("aria-pressed", muted ? "true" : "false");
    button.setAttribute("aria-label", title);
    button.title = title;
    if (muted) button.classList.add("game-muted");
    else button.classList.remove("game-muted");
  }
  function resumeEntry(entry) {
    entry.resume = false;
    try {
      if (entry.resumeFn) entry.resumeFn();
      else {
        var attempt = entry.el.play();
        if (attempt && typeof attempt.catch === "function") attempt.catch(function () {});
      }
    } catch (e) {}
  }
  function setMuted(value) {
    var next = value === true;
    if (next === muted) { emit(); syncIndicator(); return muted; }
    muted = next;
    api.muted = muted;
    store(next);
    for (var i = 0; i < entries.length; i++) {
      var entry = entries[i];
      if (next) {
        var playing = playingOf(entry);
        entry.resume = entry.autoResume !== false && playing;
        if (playing) {
          try {
            if (entry.pause) entry.pause();
            else entry.el.pause();
          } catch (e) {}
        }
      } else if (entry.resume) {
        resumeEntry(entry);
      }
    }
    emit();
    syncIndicator();
    return muted;
  }
  function register(el, opts) {
    if (!el) return el;
    var entry = find(el);
    if (!entry) {
      entry = { el: el, resume: false, autoResume: !(opts && opts.autoResume === false), pause: opts && opts.pause, resumeFn: opts && opts.resume };
      entries.push(entry);
    } else {
      if (opts && typeof opts.autoResume === "boolean") entry.autoResume = opts.autoResume;
      if (opts && opts.pause) entry.pause = opts.pause;
      if (opts && opts.resume) entry.resumeFn = opts.resume;
    }
    if (muted) {
      entry.resume = false;
      if (playingOf(entry)) {
        try {
          if (entry.pause) entry.pause();
          else el.pause();
        } catch (e) {}
      }
    }
    return el;
  }
  function unregister(el) {
    for (var i = 0; i < entries.length; i++) {
      if (entries[i].el === el) { entries.splice(i, 1); return; }
    }
  }
  api.isMuted = function () { return muted; };
  api.setMuted = setMuted;
  api.toggle = function () { return setMuted(!muted); };
  api.register = register;
  api.unregister = unregister;
  api.isPlaying = function (el) {
    var entry = find(el);
    return entry ? playingOf(entry) : !!el && !el.paused && !el.ended;
  };
  api.wasPlaying = function (el) { var entry = find(el); return !!(entry && entry.resume); };
  api.onChange = function (fn) {
    if (typeof fn !== "function") return function () {};
    listeners.push(fn);
    return function () {
      for (var i = 0; i < listeners.length; i++) if (listeners[i] === fn) { listeners.splice(i, 1); return; }
    };
  };
  api.list = function () {
    var out = [];
    for (var i = 0; i < entries.length; i++) {
      out.push({ src: entries[i].el ? entries[i].el.src : "", playing: playingOf(entries[i]), resumeOnUnmute: entries[i].resume === true });
    }
    return out;
  };
  api.syncIndicator = syncIndicator;
  api.muted = muted;
  var button = document.querySelector('[data-testid="game-mute-toggle"]');
  if (button) button.addEventListener("click", function () { setMuted(!muted); });
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", syncIndicator);
  } else {
    syncIndicator();
  }
})();

(function () {
  "use strict";
  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }
  function keysNode(row) {
    var keys = el("span", "tk-help-keys");
    (row.keys || []).forEach(function (key, index) {
      if (index > 0) {
        var sep = el("span", "tk-help-sep", "/");
        sep.setAttribute("aria-hidden", "true");
        keys.appendChild(sep);
      }
      keys.appendChild(el("kbd", "tk-help-key", key));
    });
    return keys;
  }
  function bodyNode(row) {
    var body = el("span", "tk-help-body");
    body.appendChild(el("span", "tk-help-action", row.action));
    if (row.note) body.appendChild(el("span", "tk-help-note", row.note));
    return body;
  }
  function sectionNode(section) {
    var id = section.id || "system";
    var box = el("section", "tk-help-section tk-help-section--" + id);
    var title = el("h3", "tk-help-section-title", section.title);
    title.id = "tk-help-sec-" + id;
    box.setAttribute("aria-labelledby", title.id);
    box.appendChild(title);
    var list = el("ul", "tk-help-list");
    (section.rows || []).forEach(function (row) {
      var item = el("li", "tk-help-row");
      item.appendChild(keysNode(row));
      item.appendChild(bodyNode(row));
      list.appendChild(item);
    });
    box.appendChild(list);
    return box;
  }
  window.__tkGameHelp = {
    create: function (root) {
      var data = null;
      var open = false;
      var panel = null;
      var api = { onClose: null, isOpen: function () { return open; } };
      api.render = function (next) {
        data = next || null;
        panel = null;
        if (!root) return;
        root.textContent = "";
        if (!data) { root.hidden = true; open = false; return; }
        panel = el("div", "tk-help-panel");
        panel.setAttribute("role", "document");
        panel.setAttribute("tabindex", "-1");
        var head = el("div", "tk-help-head");
        var heading = el("div", "tk-help-heading");
        var title = el("h2", "tk-help-title", data.title);
        title.id = "tk-help-title";
        heading.appendChild(title);
        var sub = el("p", "tk-help-sub", data.subtitle);
        sub.id = "tk-help-sub";
        heading.appendChild(sub);
        if (data.note) heading.appendChild(el("p", "tk-help-note tk-help-data-note", data.note));
        head.appendChild(heading);
        var close = el("button", "tk-help-close", "\u00d7");
        close.type = "button";
        close.setAttribute("aria-label", data.closeLabel || "Close");
        close.addEventListener("click", function () { api.setOpen(false); });
        head.appendChild(close);
        panel.appendChild(head);
        var sections = data.sections || [];
        var layout = sections.length >= 3 ? " tk-help-sections--3"
          : sections.length === 2 ? " tk-help-sections--2" : "";
        var wrap = el("div", "tk-help-sections" + layout);
        sections.forEach(function (section) {
          wrap.appendChild(sectionNode(section));
        });
        panel.appendChild(wrap);
        panel.appendChild(el("div", "tk-help-foot", data.footer));
        root.appendChild(panel);
        root.setAttribute("role", "dialog");
        root.setAttribute("aria-modal", "true");
        root.setAttribute("aria-labelledby", "tk-help-title");
        root.setAttribute("aria-describedby", "tk-help-sub");
      };
      api.setOpen = function (next) {
        var value = next === true && !!data;
        if (value === open) return;
        open = value;
        if (root) root.hidden = !open;
        if (open && panel) {
          try { panel.focus({ preventScroll: true }); }
          catch (error) { try { panel.focus(); } catch (ignored) {} }
        }
        if (!open && typeof api.onClose === "function") api.onClose();
      };
      if (root) {
        root.addEventListener("keydown", function (event) {
          if (event.key === "Escape" || event.code === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            api.setOpen(false);
          }
        });
      }
      return api;
    }
  };
})();

/* Nacimiento del clima: espejo exacto de ambientBirth (particles.ts). */
function tkAmbientBirth(spec, view, ax, ay, rnd) {
  var s = spec || {};
  var area = s.area || {};
  var v = view || {};
  function finite(value, fallback) {
    return typeof value === "number" && isFinite(value) ? value : fallback;
  }
  var viewX = finite(v.x, 0);
  var viewY = finite(v.y, 0);
  var viewW = Math.max(1, finite(v.w, 1));
  var viewH = Math.max(1, finite(v.h, 1));
  var margin = Math.max(16, Math.min(160, viewH * 0.12));
  var rawAreaW = finite(area.width, 0);
  var rawAreaH = finite(area.height, 0);
  var areaW = rawAreaW > 0 ? rawAreaW : viewW;
  var areaH = rawAreaH > 0 ? rawAreaH : viewH;
  var speed = Math.max(0, finite(s.speed, 0));
  var spread = Math.max(0, finite(s.spread, 0));
  var wind = finite(s.wind, 0);
  var anchorX = finite(ax, viewX + viewW / 2);
  var anchorY = finite(ay, viewY + viewH / 2);
  var origin = s.origin;
  var x = 0;
  var y = 0;
  var vx = 0;
  var vy = 0;
  if (origin === "sky") {
    var fall = speed * (0.85 + 0.3 * rnd());
    var angle = Math.PI / 2 + (rnd() - 0.5) * spread;
    x = viewX + rnd() * viewW;
    y = viewY - margin * (0.4 + 0.6 * rnd());
    vx = Math.cos(angle) * fall + wind * (0.8 + 0.4 * rnd());
    vy = Math.sin(angle) * fall;
  } else if (origin === "ground") {
    var rise = speed * (0.85 + 0.3 * rnd());
    var riseAngle = -Math.PI / 2 + (rnd() - 0.5) * spread;
    x = viewX + rnd() * viewW;
    y = viewY + viewH + margin * (0.5 + 0.5 * rnd());
    vx = Math.cos(riseAngle) * rise + wind * (0.8 + 0.4 * rnd());
    vy = Math.sin(riseAngle) * rise;
  } else if (origin === "source") {
    var sourceRise = speed * (0.85 + 0.3 * rnd());
    var sourceAngle = -Math.PI / 2 + (rnd() - 0.5) * spread;
    x = anchorX + (rnd() - 0.5) * areaW;
    y = anchorY - rnd() * Math.max(2, Math.min(18, areaH * 0.2));
    vx = Math.cos(sourceAngle) * sourceRise + wind * (0.8 + 0.4 * rnd());
    vy = Math.sin(sourceAngle) * sourceRise;
  } else {
    var drift = speed * (0.25 + 0.5 * rnd());
    var driftAngle = (rnd() - 0.5) * spread;
    x = anchorX + (rnd() - 0.5) * areaW;
    y = anchorY + (rnd() - 0.5) * areaH;
    vx = Math.cos(driftAngle) * drift + wind * (0.6 + 0.8 * rnd());
    vy = Math.sin(driftAngle) * drift * 0.35;
  }
  var life = Math.max(0.05, finite(s.life, 1) * (0.75 + 0.5 * rnd()));
  if (origin === "sky" || origin === "ground") {
    var distance = viewH + margin * 2;
    var v0 = Math.abs(vy);
    var gravity = finite(s.gravity, 0);
    var accel = origin === "sky" ? Math.max(0, gravity) : Math.max(0, -gravity);
    var travel = accel > 0
      ? (-v0 + Math.sqrt(v0 * v0 + 2 * accel * distance)) / accel
      : distance / Math.max(1, v0);
    var needed = Math.min(24, travel * 1.05);
    if (needed > life) life = needed;
  }
  var size = Math.max(0.25, finite(s.size, 1) * (0.7 + 0.6 * rnd()));
  var colors = Object.prototype.toString.call(s.colors) === "[object Array]" && s.colors.length > 0
    ? s.colors
    : ["#ffffff"];
  var color = colors[Math.min(colors.length - 1, Math.floor(rnd() * colors.length))] || "#ffffff";
  var rotation = rnd() * Math.PI * 2;
  var spin = (rnd() - 0.5) * 9;
  if (origin === "sky" && s.shape === "spark") {
    rotation = Math.atan2(vy, vx);
    spin = 0;
  }
  if (s.shape === "bubble" || s.shape === "fog") {
    rotation = 0;
    spin = 0;
  }
  return {
    x: x,
    y: y,
    vx: vx,
    vy: vy,
    life: life,
    size: size,
    rotation: rotation,
    spin: spin,
    color: color,
    layer: s.layer === "back" ? "back" : "front"
  };
}
var tkPaintAmbientParticle = function G(e,t,i,a,o,m){const s=Math.max(.5,i),f=Math.max(0,Math.min(1,o/Math.max(1e-6,m)));function p(n,c){const d=String(n||"#ffffff").replace(/^#/,""),b=d.length===3?d.split("").map(function(h){return h+h}).join(""):d.padEnd(6,"0").slice(0,6),w=parseInt(b.slice(0,2),16)||0,y=parseInt(b.slice(2,4),16)||0,u=parseInt(b.slice(4,6),16)||0;return"rgba("+w+","+y+","+u+","+Math.max(0,Math.min(1,c))+")"}if(t==="fog"){const n=s/2,c=Math.sin(Math.PI*f);if(c<=.001)return;e.globalAlpha=c,e.scale(1.35,.78);const d=e.createRadialGradient(0,0,n*.04,0,0,n);d.addColorStop(0,p(a,.34)),d.addColorStop(.45,p(a,.2)),d.addColorStop(.75,p(a,.06)),d.addColorStop(1,p(a,0)),e.fillStyle=d,e.beginPath(),e.arc(0,0,n,0,Math.PI*2),e.fill();return}if(t==="leaf"){const n=s,c=Math.min(1,f*5);e.globalAlpha=c,e.fillStyle=a,e.beginPath(),e.moveTo(0,-.58*n),e.bezierCurveTo(.48*n,-.36*n,.44*n,.32*n,0,.58*n),e.bezierCurveTo(-.44*n,.32*n,-.48*n,-.36*n,0,-.58*n),e.closePath(),e.fill(),e.strokeStyle=p(a,.9),e.lineWidth=Math.max(.75,n*.06),e.lineCap="round",e.beginPath(),e.moveTo(0,.5*n),e.lineTo(0,.8*n),e.stroke(),e.strokeStyle="rgba(28,22,14,0.28)",e.lineWidth=Math.max(.6,n*.045),e.beginPath(),e.moveTo(0,.4*n),e.lineTo(0,-.4*n),e.stroke();return}if(t==="bubble"){const n=s/2,c=Math.min(1,f*6);e.globalAlpha=c;const d=e.createRadialGradient(-n*.35,-n*.4,n*.05,0,0,n*1.05);d.addColorStop(0,"rgba(255,255,255,0.42)"),d.addColorStop(.45,p(a,.14)),d.addColorStop(.82,p(a,.22)),d.addColorStop(1,p(a,.08)),e.beginPath(),e.arc(0,0,n,0,Math.PI*2),e.fillStyle=d,e.fill(),e.lineWidth=Math.max(1.2,n*.07),e.strokeStyle=p(a,.85),e.stroke(),e.beginPath(),e.arc(0,0,n*.82,-2.65,-1.55),e.lineWidth=Math.max(1.4,n*.12),e.strokeStyle="rgba(255,255,255,0.7)",e.stroke(),e.beginPath(),e.arc(-n*.34,-n*.36,Math.max(1,n*.18),0,Math.PI*2),e.fillStyle="rgba(255,255,255,0.9)",e.fill(),e.beginPath(),e.arc(n*.26,n*.3,Math.max(.75,n*.1),0,Math.PI*2),e.fillStyle="rgba(255,255,255,0.4)",e.fill();return}e.globalAlpha=f,e.fillStyle=a,t==="square"?e.fillRect(-s/2,-s/2,s,s):t==="spark"?e.fillRect(-s*.7,-s*.18,s*1.4,s*.36):(e.beginPath(),e.arc(0,0,s/2,0,Math.PI*2),e.fill())};
(function () {
  "use strict";
  function random(state) {
    var t = ((state >>> 0) + 0x6d2b79f5) >>> 0;
    var r = Math.imul(t ^ (t >>> 15), t | 1);
    r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
    return [((r ^ (r >>> 14)) >>> 0) / 4294967296, t];
  }
  function pieceById(spec, id) {
    for (var i = 0; i < spec.pieces.length; i++) {
      if (spec.pieces[i].id === id) return spec.pieces[i];
    }
    return null;
  }
  function rotationCells(piece, rotation) {
    if (!piece || !piece.rotations || piece.rotations.length === 0) return [];
    var len = piece.rotations.length;
    var index = ((rotation % len) + len) % len;
    return piece.rotations[index] || piece.rotations[0];
  }
  function poseCells(spec, pieceId, rotation, x, y) {
    var piece = pieceById(spec, pieceId);
    if (!piece) return [];
    var cells = rotationCells(piece, rotation);
    var out = [];
    for (var i = 0; i < cells.length; i++) out.push({ x: x + cells[i].x, y: y + cells[i].y });
    return out;
  }
  function widthOf(cells) {
    var max = -1;
    for (var i = 0; i < cells.length; i++) if (cells[i].x > max) max = cells[i].x;
    return max + 1;
  }
  function cellAt(board, col, row) {
    var line = board[row];
    if (!line) return null;
    return line[col] == null ? null : line[col];
  }
  function collides(spec, board, pieceId, rotation, x, y) {
    var cells = poseCells(spec, pieceId, rotation, x, y);
    for (var i = 0; i < cells.length; i++) {
      var cell = cells[i];
      if (cell.x < 0 || cell.x >= spec.columns || cell.y >= spec.rows) return true;
      if (cell.y >= 0 && cellAt(board, cell.x, cell.y) !== null) return true;
    }
    return false;
  }
  function ghostY(state, spec) {
    var active = state.active;
    if (!active || state.over) return 0;
    var y = active.y;
    while (!collides(spec, state.board, active.pieceId, active.rotation, active.x, y + 1)) y += 1;
    return y;
  }
  function activeCells(state, spec) {
    var active = state.active;
    if (!active) return [];
    return poseCells(spec, active.pieceId, active.rotation, active.x, active.y);
  }
  function ghostCells(state, spec) {
    var active = state.active;
    if (!active || state.over) return [];
    return poseCells(spec, active.pieceId, active.rotation, active.x, ghostY(state, spec));
  }
  function emptyBoard(spec) {
    var board = [];
    for (var row = 0; row < spec.rows; row++) {
      var line = [];
      for (var col = 0; col < spec.columns; col++) line.push(null);
      board.push(line);
    }
    return board;
  }
  function drawFromBag(spec, bag, rng) {
    var nextBag = bag.slice();
    var nextRng = rng >>> 0;
    if (nextBag.length === 0) {
      nextBag = [];
      for (var p = 0; p < spec.pieces.length; p++) nextBag.push(spec.pieces[p].id);
      for (var i = nextBag.length - 1; i > 0; i -= 1) {
        var roll = random(nextRng);
        nextRng = roll[1];
        var j = Math.floor(roll[0] * (i + 1));
        var tmp = nextBag[i];
        nextBag[i] = nextBag[j];
        nextBag[j] = tmp;
      }
    }
    var id = nextBag.pop() || (spec.pieces[0] ? spec.pieces[0].id : "o");
    return { id: id, bag: nextBag, rng: nextRng };
  }
  function spawnFromQueue(spec, state) {
    var queue = state.next.slice();
    var bag = state.bag.slice();
    var rng = state.rng;
    while (queue.length < spec.nextCount + 1) {
      var drawn = drawFromBag(spec, bag, rng);
      queue.push(drawn.id);
      bag = drawn.bag;
      rng = drawn.rng;
    }
    var pieceId = queue.shift() || (spec.pieces[0] ? spec.pieces[0].id : "o");
    while (queue.length < spec.nextCount) {
      var more = drawFromBag(spec, bag, rng);
      queue.push(more.id);
      bag = more.bag;
      rng = more.rng;
    }
    var piece = pieceById(spec, pieceId);
    var cells = piece ? rotationCells(piece, 0) : [];
    var x = Math.floor((spec.columns - widthOf(cells)) / 2);
    var y = 0;
    var blocked = !piece || collides(spec, state.board, pieceId, 0, x, y);
    return {
      version: state.version,
      board: state.board,
      active: blocked ? null : { pieceId: pieceId, rotation: 0, x: x, y: y },
      next: queue,
      bag: bag,
      score: state.score,
      lines: state.lines,
      level: state.level,
      fallMs: state.fallMs,
      time: state.time,
      over: state.over || blocked,
      seed: state.seed,
      rng: rng,
      pieces: state.pieces + 1,
      rowsCleared: state.rowsCleared,
      colsCleared: state.colsCleared,
      lastClear: state.lastClear,
      revision: state.revision + 1
    };
  }
  function create(spec, seed) {
    var initialSeed = typeof seed === "number" && isFinite(seed) ? Math.round(seed) : spec.seed;
    initialSeed = Math.max(0, Math.min(0xffffffff, initialSeed));
    var base = {
      version: 1,
      board: emptyBoard(spec),
      active: null,
      next: [],
      bag: [],
      score: 0,
      lines: 0,
      level: 1,
      fallMs: 0,
      time: 0,
      over: false,
      seed: initialSeed,
      rng: initialSeed >>> 0,
      pieces: 0,
      rowsCleared: 0,
      colsCleared: 0,
      lastClear: null,
      revision: 0
    };
    return spawnFromQueue(spec, base);
  }
  function emptyResult(state) {
    return {
      state: state,
      changed: false,
      locked: false,
      clearedRows: [],
      clearedCols: [],
      clearedCells: 0,
      scoreGained: 0,
      gameOver: state.over,
      levelUp: false
    };
  }
  function fullLines(board, spec) {
    var rows = [];
    var cols = [];
    for (var row = 0; row < spec.rows; row++) {
      var full = true;
      for (var col = 0; col < spec.columns; col++) {
        if (cellAt(board, col, row) === null) { full = false; break; }
      }
      if (full) rows.push(row);
    }
    if (spec.clearColumns) {
      for (var c = 0; c < spec.columns; c++) {
        var colFull = true;
        for (var r = 0; r < spec.rows; r++) {
          if (cellAt(board, c, r) === null) { colFull = false; break; }
        }
        if (colFull) cols.push(c);
      }
    }
    return { rows: rows, cols: cols };
  }
  function cascade(board, spec) {
    var out = [];
    for (var i = 0; i < board.length; i++) out.push(board[i].slice());
    for (var col = 0; col < spec.columns; col++) {
      var stack = [];
      for (var row = 0; row < spec.rows; row++) {
        var value = cellAt(out, col, row);
        if (value !== null) stack.push(value);
      }
      var cursor = spec.rows - 1;
      for (var s = stack.length - 1; s >= 0; s--) {
        out[cursor][col] = stack[s];
        cursor -= 1;
      }
      while (cursor >= 0) {
        out[cursor][col] = null;
        cursor -= 1;
      }
    }
    return out;
  }
  function clearLines(board, spec, rows, cols) {
    var out = [];
    for (var i = 0; i < board.length; i++) out.push(board[i].slice());
    var marked = {};
    var order = [];
    function mark(col, row) {
      var key = col + "," + row;
      if (marked[key]) return;
      marked[key] = true;
      order.push(key);
    }
    for (var r = 0; r < rows.length; r++) {
      for (var col = 0; col < spec.columns; col++) mark(col, rows[r]);
    }
    for (var c = 0; c < cols.length; c++) {
      for (var row = 0; row < spec.rows; row++) mark(cols[c], row);
    }
    var clearedCells = 0;
    for (var k = 0; k < order.length; k++) {
      var parts = order[k].split(",");
      var x = Number(parts[0]);
      var y = Number(parts[1]);
      if (cellAt(out, x, y) !== null) clearedCells += 1;
      out[y][x] = null;
    }
    return { board: spec.cascade ? cascade(out, spec) : out, clearedCells: clearedCells };
  }
  function clearScore(spec, lines) {
    if (lines <= 0) return 0;
    if (lines === 1) return spec.scoring.single;
    if (lines === 2) return spec.scoring.double;
    if (lines === 3) return spec.scoring.triple;
    return spec.scoring.four + (lines - 4) * spec.scoring.extra;
  }
  function lockResolve(state, spec) {
    var active = state.active;
    if (!active) return emptyResult(state);
    var board = [];
    for (var i = 0; i < state.board.length; i++) board.push(state.board[i].slice());
    var cells = activeCells(state, spec);
    for (var c = 0; c < cells.length; c++) {
      var cell = cells[c];
      if (cell.x < 0 || cell.x >= spec.columns || cell.y < 0 || cell.y >= spec.rows) continue;
      board[cell.y][cell.x] = active.pieceId;
    }
    var full = fullLines(board, spec);
    var totalLines = full.rows.length + full.cols.length;
    var nextBoard = board;
    var clearedCells = 0;
    var scoreGained = 0;
    var nextLines = state.lines;
    var nextLevel = state.level;
    var levelUp = false;
    if (totalLines > 0) {
      var cleared = clearLines(board, spec, full.rows, full.cols);
      nextBoard = cleared.board;
      clearedCells = cleared.clearedCells;
      scoreGained = clearScore(spec, totalLines) * (spec.scoring.levelFactor ? state.level : 1);
      nextLines = state.lines + totalLines;
      nextLevel = Math.min(spec.maxLevel, Math.max(state.level, 1 + Math.floor(nextLines / spec.linesPerLevel)));
      levelUp = nextLevel > state.level;
    }
    var resolved = {
      version: state.version,
      board: nextBoard,
      active: null,
      next: state.next,
      bag: state.bag,
      score: state.score + scoreGained,
      lines: nextLines,
      level: nextLevel,
      fallMs: 0,
      time: state.time,
      over: state.over,
      seed: state.seed,
      rng: state.rng,
      pieces: state.pieces,
      rowsCleared: state.rowsCleared + full.rows.length,
      colsCleared: state.colsCleared + full.cols.length,
      lastClear: totalLines > 0 ? { rows: full.rows.slice(), cols: full.cols.slice(), cells: clearedCells } : state.lastClear,
      revision: state.revision + 1
    };
    var spawned = spawnFromQueue(spec, resolved);
    return {
      state: spawned,
      changed: true,
      locked: true,
      clearedRows: full.rows,
      clearedCols: full.cols,
      clearedCells: clearedCells,
      scoreGained: scoreGained,
      gameOver: spawned.over,
      levelUp: levelUp
    };
  }
  function move(state, spec, dx) {
    var active = state.active;
    if (state.over || !active || dx === 0) return emptyResult(state);
    var step = Math.sign(dx) * Math.max(1, Math.abs(Math.round(dx)));
    var nextX = active.x + step;
    if (collides(spec, state.board, active.pieceId, active.rotation, nextX, active.y)) return emptyResult(state);
    var next = {};
    for (var key in state) if (Object.prototype.hasOwnProperty.call(state, key)) next[key] = state[key];
    next.active = { pieceId: active.pieceId, rotation: active.rotation, x: nextX, y: active.y };
    next.revision = state.revision + 1;
    var result = emptyResult(next);
    result.changed = true;
    return result;
  }
  var KICKS = [
    { x: 0, y: 0 }, { x: -1, y: 0 }, { x: 1, y: 0 }, { x: -2, y: 0 }, { x: 2, y: 0 },
    { x: 0, y: -1 }, { x: -1, y: -1 }, { x: 1, y: -1 }
  ];
  function rotate(state, spec, direction) {
    var active = state.active;
    if (state.over || !active) return emptyResult(state);
    var piece = pieceById(spec, active.pieceId);
    if (!piece || piece.rotations.length <= 1) return emptyResult(state);
    var dir = direction === -1 ? -1 : 1;
    var rotation = ((active.rotation + dir) % piece.rotations.length + piece.rotations.length) % piece.rotations.length;
    for (var i = 0; i < KICKS.length; i++) {
      var x = active.x + KICKS[i].x;
      var y = active.y + KICKS[i].y;
      if (collides(spec, state.board, active.pieceId, rotation, x, y)) continue;
      var next = {};
      for (var key in state) if (Object.prototype.hasOwnProperty.call(state, key)) next[key] = state[key];
      next.active = { pieceId: active.pieceId, rotation: rotation, x: x, y: y };
      next.revision = state.revision + 1;
      var result = emptyResult(next);
      result.changed = true;
      return result;
    }
    return emptyResult(state);
  }
  function soft(state, spec) {
    var active = state.active;
    if (state.over || !active) return emptyResult(state);
    if (collides(spec, state.board, active.pieceId, active.rotation, active.x, active.y + 1)) {
      return lockResolve(state, spec);
    }
    var next = {};
    for (var key in state) if (Object.prototype.hasOwnProperty.call(state, key)) next[key] = state[key];
    next.active = { pieceId: active.pieceId, rotation: active.rotation, x: active.x, y: active.y + 1 };
    next.fallMs = 0;
    next.score = state.score + spec.scoring.softDrop;
    next.revision = state.revision + 1;
    var result = emptyResult(next);
    result.changed = true;
    result.scoreGained = spec.scoring.softDrop;
    return result;
  }
  function hard(state, spec) {
    var active = state.active;
    if (state.over || !active) return emptyResult(state);
    var targetY = ghostY(state, spec);
    var distance = Math.max(0, targetY - active.y);
    var dropped = distance * spec.scoring.hardDrop;
    var next = {};
    for (var key in state) if (Object.prototype.hasOwnProperty.call(state, key)) next[key] = state[key];
    next.active = { pieceId: active.pieceId, rotation: active.rotation, x: active.x, y: targetY };
    next.fallMs = 0;
    next.score = state.score + dropped;
    next.revision = state.revision + 1;
    var result = lockResolve(next, spec);
    result.changed = true;
    result.scoreGained = dropped + result.scoreGained;
    return result;
  }
  function dropInterval(spec, level) {
    var safeLevel = Math.max(1, Math.round(level));
    var raw = spec.dropMs * Math.pow(spec.speedup, safeLevel - 1);
    return Math.max(spec.minDropMs, Math.round(raw));
  }
  function tick(state, spec, dtSeconds) {
    if (state.over || !state.active || !isFinite(dtSeconds) || dtSeconds <= 0) return emptyResult(state);
    var dtMs = Math.min(1000, dtSeconds * 1000);
    var current = {};
    for (var key in state) if (Object.prototype.hasOwnProperty.call(state, key)) current[key] = state[key];
    current.fallMs = state.fallMs + dtMs;
    current.time = state.time + dtSeconds;
    var lockedResult = null;
    var steps = 0;
    while (current.active && steps < 60) {
      var interval = dropInterval(spec, current.level);
      if (current.fallMs < interval) break;
      steps += 1;
      var active = current.active;
      if (collides(spec, current.board, active.pieceId, active.rotation, active.x, active.y + 1)) {
        current.fallMs = 0;
        lockedResult = lockResolve(current, spec);
        current = lockedResult.state;
        break;
      }
      current.active = { pieceId: active.pieceId, rotation: active.rotation, x: active.x, y: active.y + 1 };
      current.fallMs = current.fallMs - interval;
      current.revision = current.revision + 1;
    }
    if (lockedResult) {
      lockedResult.state = current;
      return lockedResult;
    }
    var result = emptyResult(current);
    result.state = current;
    result.changed = current.revision !== state.revision;
    return result;
  }
  function matches(board, spec, minRun) {
    var minimum = Math.max(2, Math.min(6, Math.round(minRun || 3)));
    var out = [];
    for (var row = 0; row < spec.rows; row++) {
      var start = 0;
      while (start < spec.columns) {
        var value = cellAt(board, start, row);
        var end = start + 1;
        while (end < spec.columns && cellAt(board, end, row) === value) end += 1;
        if (value !== null && end - start >= minimum) {
          var cells = [];
          for (var col = start; col < end; col++) cells.push({ x: col, y: row });
          out.push({ orientation: "row", index: row, start: start, length: end - start, value: value, cells: cells });
        }
        start = end;
      }
    }
    for (var c = 0; c < spec.columns; c++) {
      var runStart = 0;
      while (runStart < spec.rows) {
        var runValue = cellAt(board, c, runStart);
        var runEnd = runStart + 1;
        while (runEnd < spec.rows && cellAt(board, c, runEnd) === runValue) runEnd += 1;
        if (runValue !== null && runEnd - runStart >= minimum) {
          var runCells = [];
          for (var r = runStart; r < runEnd; r++) runCells.push({ x: c, y: r });
          out.push({ orientation: "col", index: c, start: runStart, length: runEnd - runStart, value: runValue, cells: runCells });
        }
        runStart = runEnd;
      }
    }
    return out;
  }
  function swapCells(board, spec, a, b) {
    if (!a || !b) return null;
    if (a.x < 0 || a.x >= spec.columns || a.y < 0 || a.y >= spec.rows) return null;
    if (b.x < 0 || b.x >= spec.columns || b.y < 0 || b.y >= spec.rows) return null;
    var out = [];
    for (var i = 0; i < board.length; i++) out.push(board[i].slice());
    var tmp = out[a.y][a.x];
    out[a.y][a.x] = out[b.y][b.x];
    out[b.y][b.x] = tmp;
    return out;
  }
  function adjacent(a, b) {
    if (!a || !b) return false;
    return Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1;
  }
  function setCell(board, spec, col, row, value) {
    var out = [];
    for (var i = 0; i < board.length; i++) out.push(board[i].slice());
    if (col >= 0 && col < spec.columns && row >= 0 && row < spec.rows) out[row][col] = value;
    return out;
  }
  function writeCell(state, spec, col, row, value) {
    if (col < 0 || col >= spec.columns || row < 0 || row >= spec.rows) return state;
    var next = {};
    for (var key in state) if (Object.prototype.hasOwnProperty.call(state, key)) next[key] = state[key];
    next.board = setCell(state.board, spec, col, row, value);
    next.revision = state.revision + 1;
    return next;
  }
  function snapshot(state) {
    var board = [];
    for (var i = 0; i < state.board.length; i++) board.push(state.board[i].slice());
    return {
      score: state.score,
      lines: state.lines,
      level: state.level,
      over: state.over,
      pieces: state.pieces,
      active: state.active ? { pieceId: state.active.pieceId, rotation: state.active.rotation, x: state.active.x, y: state.active.y } : null,
      next: state.next.slice(),
      board: board
    };
  }
  window.__tkGridCore = {
    random: random,
    create: create,
    move: move,
    rotate: rotate,
    soft: soft,
    hard: hard,
    tick: tick,
    dropInterval: dropInterval,
    ghostY: ghostY,
    activeCells: activeCells,
    ghostCells: ghostCells,
    fullLines: fullLines,
    cascade: cascade,
    clearLines: clearLines,
    matches: matches,
    swapCells: swapCells,
    adjacent: adjacent,
    setCell: setCell,
    writeCell: writeCell,
    snapshot: snapshot,
    pieceById: pieceById
  };
})();

(function () {
  "use strict";
  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }
  function roundRect(ctx, x, y, w, h, r) {
    if (typeof ctx.roundRect === "function") {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      return;
    }
    var radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }
  function fallbackTexts() {
    return {
      points: "Puntos", lines: "Líneas", level: "Nivel", next: "Siguiente",
      paused: "Pausa", pausedHint: "Pulsa P para continuar.", resume: "Reanudar",
      restart: "Reiniciar", gameOver: "Fin de la partida", gameOverHint: "Reinicia para volver a intentarlo.",
      boardLabel: "Tablero", controls: "", touchLeft: "Izquierda", touchRight: "Derecha",
      touchRotate: "Rotar", touchDown: "Bajar", touchDrop: "Caída", touchPause: "Pausa",
      helpTitle: "Cómo jugar", helpSubtitle: "", helpFooter: "", close: "Cerrar"
    };
  }
  window.__tkGridBoot = function (spec) {
    var grid = spec && spec.grid;
    var core = window.__tkGridCore;
    var stage = document.getElementById("tk-stage");
    if (!grid || !core || !stage || document.getElementById("tk-grid")) return false;
    var texts = spec.gridTexts || fallbackTexts();
    var es = spec.es === true;
    var state = core.create(grid, grid.seed);
    var paused = false;
    var helpOpen = false;
    var helpWasPaused = false;
    var touched = false;
    var imageCache = {};
    var pieceMap = {};
    for (var p = 0; p < grid.pieces.length; p++) pieceMap[grid.pieces[p].id] = grid.pieces[p];

    var root = el("div", "tk-grid");
    root.id = "tk-grid";
    var hud = el("div", "tk-grid-hud");
    var sceneName = el("span", "tk-grid-scene", spec.sceneName || "");
    var statScore = el("span", "tk-grid-stat", "");
    var statLines = el("span", "tk-grid-stat", "");
    var statLevel = el("span", "tk-grid-stat", "");
    hud.appendChild(sceneName);
    hud.appendChild(statScore);
    hud.appendChild(statLines);
    hud.appendChild(statLevel);

    var main = el("div", "tk-grid-main");
    var boardWrap = el("div", "tk-grid-board-wrap");
    var canvas = document.createElement("canvas");
    canvas.id = "tk-grid-canvas";
    canvas.width = grid.columns * grid.cell;
    canvas.height = grid.rows * grid.cell;
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", texts.boardLabel || "Grid board");
    boardWrap.appendChild(canvas);
    main.appendChild(boardWrap);

    var side = el("aside", "tk-grid-side");
    side.appendChild(el("div", "tk-grid-next-label", texts.next || "Siguiente"));
    var nextCanvas = document.createElement("canvas");
    nextCanvas.id = "tk-grid-next";
    nextCanvas.width = 120;
    nextCanvas.height = Math.max(1, grid.nextCount) * 70;
    side.appendChild(nextCanvas);
    main.appendChild(side);
    root.appendChild(hud);
    root.appendChild(main);

    var touch = el("div", "tk-grid-touch");
    function touchButton(testid, label, glyph) {
      var button = el("button", "tk-grid-btn", glyph);
      button.type = "button";
      button.setAttribute("data-testid", testid);
      button.setAttribute("aria-label", label);
      button.title = label;
      touch.appendChild(button);
      return button;
    }
    var btnLeft = touchButton("tk-grid-touch-left", texts.touchLeft || "Left", "\u2190");
    var btnRight = touchButton("tk-grid-touch-right", texts.touchRight || "Right", "\u2192");
    var btnRotate = touchButton("tk-grid-touch-rotate", texts.touchRotate || "Rotate", "\u21bb");
    var btnDown = touchButton("tk-grid-touch-down", texts.touchDown || "Down", "\u2193");
    var btnDrop = touchButton("tk-grid-touch-drop", texts.touchDrop || "Drop", "\u23ec");
    var btnPause = touchButton("tk-grid-touch-pause", texts.touchPause || "Pause", "\u23f8");
    root.appendChild(touch);

    var pauseBox = el("div", "tk-grid-pause");
    pauseBox.setAttribute("data-testid", "tk-grid-pause");
    pauseBox.hidden = true;
    pauseBox.appendChild(el("strong", "", texts.paused || "Pausa"));
    pauseBox.appendChild(el("span", "", texts.pausedHint || ""));
    var resumeBtn = el("button", "tk-grid-action", texts.resume || "Reanudar");
    resumeBtn.type = "button";
    resumeBtn.setAttribute("data-testid", "tk-grid-resume");
    pauseBox.appendChild(resumeBtn);
    root.appendChild(pauseBox);

    var overBox = el("div", "tk-grid-over");
    overBox.setAttribute("data-testid", "tk-grid-over");
    overBox.hidden = true;
    overBox.appendChild(el("strong", "", texts.gameOver || "Game over"));
    overBox.appendChild(el("span", "", texts.gameOverHint || ""));
    var overScore = el("b", "tk-grid-over-score", "0");
    overBox.appendChild(overScore);
    var restartBtn = el("button", "tk-grid-action", texts.restart || "Reiniciar");
    restartBtn.type = "button";
    restartBtn.setAttribute("data-testid", "tk-grid-restart");
    overBox.appendChild(restartBtn);
    root.appendChild(overBox);
    stage.appendChild(root);

    var livesEl = document.getElementById("tk-lives");
    if (livesEl) livesEl.hidden = true;
    var scoreEl = document.getElementById("tk-score");
    if (scoreEl) scoreEl.hidden = true;
    var statusEl = document.getElementById("tk-status");
    if (statusEl) statusEl.textContent = "";

    var helpApi = window.__tkGameHelp && window.__tkGameHelp.create(document.getElementById("tk-help"));
    if (helpApi && spec.help) helpApi.render(spec.help);

    function imageOf(id) {
      var piece = pieceMap[id];
      if (!piece || !piece.image) return null;
      var cached = imageCache[piece.image];
      if (cached) return cached.complete && cached.naturalWidth > 0 ? cached : null;
      var image = new Image();
      image.src = piece.image;
      imageCache[piece.image] = image;
      return null;
    }
    function drawCell(ctx, x, y, size, id, alpha) {
      var piece = pieceMap[id];
      if (!piece) return;
      ctx.globalAlpha = alpha == null ? 1 : alpha;
      var image = imageOf(id);
      if (image) {
        ctx.drawImage(image, x + 1, y + 1, size - 2, size - 2);
      } else {
        ctx.fillStyle = piece.color;
        roundRect(ctx, x + 1.5, y + 1.5, size - 3, size - 3, Math.max(2, size * 0.16));
        ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,0.22)";
        ctx.fillRect(x + 4, y + 4, Math.max(2, size - 8), Math.max(1, size * 0.1));
      }
      ctx.globalAlpha = 1;
    }
    function drawGhost(ctx, x, y, size, id) {
      var piece = pieceMap[id];
      if (!piece) return;
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = piece.color;
      roundRect(ctx, x + 2, y + 2, size - 4, size - 4, Math.max(2, size * 0.16));
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = piece.color;
      ctx.lineWidth = 1.5;
      roundRect(ctx, x + 2, y + 2, size - 4, size - 4, Math.max(2, size * 0.16));
      ctx.stroke();
    }
    function drawBoard() {
      var ctx = canvas.getContext("2d");
      if (!ctx) return;
      var size = grid.cell;
      var w = canvas.width;
      var h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = grid.theme.background;
      roundRect(ctx, 0, 0, w, h, 10);
      ctx.fill();
      ctx.strokeStyle = grid.theme.gridLine;
      ctx.lineWidth = 1;
      for (var col = 1; col < grid.columns; col++) {
        var x = col * size;
        ctx.beginPath();
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, h);
        ctx.stroke();
      }
      for (var row = 1; row < grid.rows; row++) {
        var y = row * size;
        ctx.beginPath();
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(w, y + 0.5);
        ctx.stroke();
      }
      for (var r = 0; r < grid.rows; r++) {
        for (var c = 0; c < grid.columns; c++) {
          var value = state.board[r][c];
          if (value !== null && value !== undefined) drawCell(ctx, c * size, r * size, size, value);
        }
      }
      var ghost = core.ghostCells(state, grid);
      for (var g = 0; g < ghost.length; g++) {
        var gc = ghost[g];
        if (gc.y >= 0) drawGhost(ctx, gc.x * size, gc.y * size, size, state.active ? state.active.pieceId : "");
      }
      var active = core.activeCells(state, grid);
      for (var a = 0; a < active.length; a++) {
        var ac = active[a];
        if (ac.y >= 0) drawCell(ctx, ac.x * size, ac.y * size, size, state.active ? state.active.pieceId : "");
      }
      ctx.strokeStyle = grid.theme.frame;
      ctx.lineWidth = 1.5;
      roundRect(ctx, 0.75, 0.75, w - 1.5, h - 1.5, 10);
      ctx.stroke();
    }
    function drawNext() {
      var ctx = nextCanvas.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, nextCanvas.width, nextCanvas.height);
      for (var i = 0; i < state.next.length && i < grid.nextCount; i++) {
        var piece = pieceMap[state.next[i]];
        if (!piece) continue;
        var cells = piece.rotations[0] || piece.cells;
        var maxX = 0, maxY = 0;
        for (var c = 0; c < cells.length; c++) {
          if (cells[c].x > maxX) maxX = cells[c].x;
          if (cells[c].y > maxY) maxY = cells[c].y;
        }
        var cellSize = 14;
        var ox = (nextCanvas.width - (maxX + 1) * cellSize) / 2;
        var oy = i * 70 + (70 - (maxY + 1) * cellSize) / 2;
        for (var k = 0; k < cells.length; k++) {
          drawCell(ctx, ox + cells[k].x * cellSize, oy + cells[k].y * cellSize, cellSize, piece.id);
        }
      }
    }
    var lastRevision = -1;
    function updateHud(force) {
      if (!force && state.revision === lastRevision) return;
      lastRevision = state.revision;
      statScore.textContent = (texts.points || "Puntos") + " " + String(state.score).padStart(6, "0");
      statLines.textContent = (texts.lines || "Líneas") + " " + state.lines;
      statLevel.textContent = (texts.level || "Nivel") + " " + state.level;
      overScore.textContent = String(state.score);
      overBox.hidden = !state.over;
      pauseBox.hidden = !paused || state.over;
      if (state.over) {
        overBox.hidden = false;
        pauseBox.hidden = true;
      }
    }
    function draw() {
      drawBoard();
      drawNext();
      updateHud(false);
    }
    function syncOverlays() {
      pauseBox.hidden = !paused || state.over;
      overBox.hidden = !state.over;
      draw();
    }
    function apply(result) {
      if (!result || !result.changed) return;
      state = result.state;
      if (result.gameOver) {
        overBox.hidden = false;
        pauseBox.hidden = true;
      }
      draw();
    }
    function act(name) {
      if (paused || helpOpen || state.over) return;
      if (name === "left") apply(core.move(state, grid, -1));
      else if (name === "right") apply(core.move(state, grid, 1));
      else if (name === "rotate") apply(core.rotate(state, grid, 1));
      else if (name === "rotate-ccw") apply(core.rotate(state, grid, -1));
      else if (name === "down") apply(core.soft(state, grid));
      else if (name === "drop") apply(core.hard(state, grid));
    }
    function restart() {
      state = core.create(grid, grid.seed);
      paused = false;
      helpOpen = false;
      if (helpApi) helpApi.setOpen(false);
      syncOverlays();
      draw();
      updateHud(true);
    }
    function setPaused(value) {
      if (state.over) return;
      paused = value === true;
      syncOverlays();
    }
    function openHelp() {
      if (!helpApi || helpOpen || state.over) return;
      helpOpen = true;
      helpWasPaused = paused;
      paused = true;
      helpApi.setOpen(true);
      syncOverlays();
    }
    function closeHelp() {
      if (!helpOpen) return;
      helpOpen = false;
      if (helpApi) helpApi.setOpen(false);
      paused = helpWasPaused;
      syncOverlays();
    }
    if (helpApi) {
      helpApi.onClose = function () {
        if (helpOpen) closeHelp();
      };
    }
    resumeBtn.addEventListener("click", function () { setPaused(false); });
    restartBtn.addEventListener("click", restart);
    btnPause.addEventListener("click", function () { setPaused(!paused); });

    function startRepeat(button, action) {
      var timer = 0;
      function stop() {
        if (timer) { window.clearInterval(timer); timer = 0; }
      }
      button.addEventListener("pointerdown", function (event) {
        event.preventDefault();
        if (paused || helpOpen || state.over) return;
        act(action);
        var delay = action === "down" ? 70 : 150;
        timer = window.setInterval(function () { act(action); }, delay);
        try { button.setPointerCapture(event.pointerId); } catch (e) {}
      });
      button.addEventListener("pointerup", stop);
      button.addEventListener("pointercancel", stop);
      button.addEventListener("pointerleave", stop);
      button.addEventListener("contextmenu", function (event) { event.preventDefault(); });
    }
    startRepeat(btnLeft, "left");
    startRepeat(btnRight, "right");
    startRepeat(btnDown, "down");
    btnRotate.addEventListener("click", function () { act("rotate"); });
    btnDrop.addEventListener("click", function () { act("drop"); });

    function onKey(event) {
      var code = event.code || "";
      var lower = String(event.key || "").toLowerCase();
      var isHelp = code === "KeyH" || lower === "h";
      var isPause = code === "KeyP" || lower === "p";
      var isMute = code === "KeyM" || lower === "m";
      var gameKey =
        code === "ArrowLeft" || code === "KeyA" || code === "ArrowRight" || code === "KeyD" ||
        code === "ArrowUp" || code === "KeyW" || code === "KeyX" || code === "KeyZ" ||
        code === "ArrowDown" || code === "KeyS" || code === "Space";
      if (!isHelp && !isPause && !isMute && !gameKey && code !== "Escape" && code !== "KeyR") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (helpOpen) {
        if (!event.repeat && (isHelp || code === "Escape")) closeHelp();
        if (!event.repeat && isMute) {
          var audioHelp = window.__tropikalGameAudio;
          if (audioHelp && audioHelp.toggle) audioHelp.toggle();
        }
        return;
      }
      if (isMute) {
        if (!event.repeat) {
          var audio = window.__tropikalGameAudio;
          if (audio && audio.toggle) audio.toggle();
        }
        return;
      }
      if (isHelp) {
        if (!event.repeat) openHelp();
        return;
      }
      if (isPause) {
        if (!event.repeat) setPaused(!paused);
        return;
      }
      if (code === "KeyR") {
        if (!event.repeat) restart();
        return;
      }
      if (state.over) return;
      if (paused) {
        if (!event.repeat) setPaused(false);
        return;
      }
      if (code === "ArrowLeft" || code === "KeyA") act("left");
      else if (code === "ArrowRight" || code === "KeyD") act("right");
      else if (code === "ArrowUp" || code === "KeyW" || code === "KeyX") {
        if (!event.repeat) act("rotate");
      } else if (code === "KeyZ") {
        if (!event.repeat) act("rotate-ccw");
      } else if (code === "ArrowDown" || code === "KeyS") act("down");
      else if (code === "Space") {
        if (!event.repeat) act("drop");
      }
    }
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", draw);

    window.__tkGridProbe = function () {
      return {
        state: core.snapshot(state),
        paused: paused,
        help: helpOpen,
        grid: { columns: grid.columns, rows: grid.rows, cell: grid.cell, seed: grid.seed }
      };
    };
    window.__tkGridInput = function (name) {
      if (name === "pause") setPaused(!paused);
      else if (name === "help") openHelp();
      else if (name === "restart") restart();
      else act(name);
      return window.__tkGridProbe();
    };
    window.__tkGridTick = function (dt) {
      if (!paused && !helpOpen && !state.over) apply(core.tick(state, grid, dt));
      return window.__tkGridProbe();
    };

    var lastNow = 0;
    var acc = 0;
    var FIXED = 1 / 60;
    function frame(now) {
      if (!lastNow) lastNow = now;
      var elapsed = Math.max(0, (now - lastNow) / 1000);
      lastNow = now;
      if (!paused && !helpOpen && !state.over) {
        acc += elapsed;
        if (acc > 0.25) acc = 0.25;
        var steps = 0;
        while (acc >= FIXED && steps < 8) {
          var result = core.tick(state, grid, FIXED);
          if (result.changed) state = result.state;
          else state = result.state;
          if (result.gameOver) break;
          acc -= FIXED;
          steps += 1;
        }
        if (steps >= 8) acc = 0;
      }
      draw();
      window.requestAnimationFrame(frame);
    }
    updateHud(true);
    drawBoard();
    drawNext();
    window.requestAnimationFrame(frame);
    return true;
  };
})();

function tkShapePaint(ctx, draws, x, y) {
  if (!ctx || !draws || !draws.length) return;
  var ox = Number(x) || 0;
  var oy = Number(y) || 0;
  function alpha(value, fallback) {
    var n = typeof value === "number" && isFinite(value) ? value : fallback;
    return Math.max(0, Math.min(1, n));
  }
  function dashOf(d) {
    if (!d || typeof d !== "string") return [];
    var parts = d.split(" ");
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var n = Number(parts[i]);
      if (isFinite(n) && n >= 0) out.push(n);
    }
    return out;
  }
  function path(d) {
    ctx.beginPath();
    if (d.kind === "rect") {
      if (d.rx > 0 && ctx.roundRect) ctx.roundRect(d.x + ox, d.y + oy, d.w, d.h, d.rx);
      else ctx.rect(d.x + ox, d.y + oy, d.w, d.h);
    } else if (d.kind === "ellipse") {
      ctx.ellipse(d.cx + ox, d.cy + oy, Math.max(0.1, d.rx), Math.max(0.1, d.ry), 0, 0, Math.PI * 2);
    } else if (d.kind === "circle") {
      ctx.arc(d.cx + ox, d.cy + oy, Math.max(0.1, d.r), 0, Math.PI * 2);
    } else if (d.kind === "polygon") {
      var pts = (d.points || "").trim().split(/\s+/);
      for (var i = 0; i < pts.length; i++) {
        var pair = pts[i].split(",");
        var px = Number(pair[0]) + ox;
        var py = Number(pair[1]) + oy;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
    } else if (d.kind === "line") {
      ctx.moveTo(d.x1 + ox, d.y1 + oy);
      ctx.lineTo(d.x2 + ox, d.y2 + oy);
    }
  }
  for (var i = 0; i < draws.length; i++) {
    var d = draws[i];
    if (d.kind === "text") {
      ctx.save();
      ctx.globalAlpha = alpha(d.opacity, 1);
      ctx.fillStyle = d.fill || "#0b1220";
      ctx.font = (d.bold ? "700 " : "400 ") + d.fontSize + "px 'Segoe UI', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(d.text || "", d.x + ox, d.y + oy);
      ctx.restore();
      continue;
    }
    ctx.save();
    path(d);
    if (d.lineJoin) ctx.lineJoin = d.lineJoin;
    if (d.lineCap) ctx.lineCap = d.lineCap;
    var dashed = dashOf(d.dash);
    if (ctx.setLineDash) ctx.setLineDash(dashed);
    if (d.fill && d.fill !== "none") {
      ctx.globalAlpha = alpha(d.fillOpacity !== undefined ? d.fillOpacity : d.opacity, 1);
      ctx.fillStyle = d.fill;
      ctx.fill();
    }
    if (d.stroke && (d.strokeWidth === undefined || d.strokeWidth > 0)) {
      ctx.globalAlpha = alpha(d.strokeOpacity !== undefined ? d.strokeOpacity : d.opacity, 1);
      ctx.strokeStyle = d.stroke;
      ctx.lineWidth = d.strokeWidth !== undefined ? d.strokeWidth : 1;
      ctx.stroke();
    }
    if (ctx.setLineDash) ctx.setLineDash([]);
    ctx.restore();
  }
}

  var TKR_DEG = Math.PI / 180;
  var TKR_SKIN = 1e-4;
  function tkrFinite(value, fallback) {
    return typeof value === "number" && isFinite(value) ? value : fallback;
  }
  function tkrClamp(value, lo, hi) {
    return Math.max(lo, Math.min(hi, value));
  }
  function tkrSurfacePoint(raw, fx, fy) {
    var p = raw && typeof raw === "object" ? raw : {};
    return {
      x: tkrClamp(tkrFinite(p.x, fx), 0, 1),
      y: tkrClamp(tkrFinite(p.y, fy), 0, 1)
    };
  }
  function tkrNormalizeSurface(raw, facing) {
    var up = facing === "left";
    var a = tkrSurfacePoint(raw && raw.a, 0, up ? 0 : 1);
    var b = tkrSurfacePoint(raw && raw.b, 1, up ? 1 : 0);
    if (a.x > b.x) { var tmp = a; a = b; b = tmp; }
    if (b.x - a.x < 0.01) {
      b = { x: Math.min(1, a.x + 0.01), y: b.y };
      if (b.x - a.x < 0.01) a = { x: Math.max(0, b.x - 0.01), y: a.y };
    }
    if (a.y >= 1 - 1e-9 && b.y >= 1 - 1e-9) {
      a = { x: a.x, y: 0.98 };
      b = { x: b.x, y: 0.98 };
    }
    return { a: a, b: b };
  }
  function tkrSurfaceAngle(surface, w, h) {
    var dx = Math.abs(surface.b.x - surface.a.x) * Math.max(1, w);
    var dy = Math.abs(surface.b.y - surface.a.y) * Math.max(1, h);
    return Math.atan2(dy, Math.max(1e-9, dx)) / TKR_DEG;
  }
  function tkrNormalize(raw) {
    var s = raw || {};
    var kind = s.kind === "slab" ? "slab" : (s.kind === "custom" ? "custom" : "hill");
    var x = tkrFinite(s.x, 0);
    var y = tkrFinite(s.y, 0);
    var w = tkrFinite(s.w, 64);
    var h = tkrFinite(s.h, 32);
    if (w < 0) { x += w; w = -w; }
    if (h < 0) { y += h; h = -h; }
    x = tkrClamp(x, -1e9, 1e9);
    y = tkrClamp(y, -1e9, 1e9);
    w = tkrClamp(w, 1, 1e6);
    h = tkrClamp(h, 1, 1e6);
    var facing = s.facing === "left" ? "left" : "right";
    var friction = tkrClamp(tkrFinite(s.friction, 0.2), 0, 1);
    var maxSlope = tkrClamp(tkrFinite(s.maxSlope, 45), 0, 89);
    var slippery = s.slippery === true;
    var surface = kind === "custom" ? tkrNormalizeSurface(s.surface, facing) : null;
    var angle = kind === "hill"
      ? tkrClamp(Math.atan2(h, w) / TKR_DEG, 0, 80)
      : (kind === "custom"
        ? tkrClamp(tkrSurfaceAngle(surface, w, h), 0, 89)
        : tkrClamp(tkrFinite(s.angle, 30), 0, 80));
    if (kind === "custom") {
      if (surface.b.y < surface.a.y - 1e-9) facing = "right";
      else if (surface.b.y > surface.a.y + 1e-9) facing = "left";
    }
    var out = {
      kind: kind, x: x, y: y, w: w, h: h,
      angle: angle, facing: facing, friction: friction, maxSlope: maxSlope,
      slippery: slippery
    };
    if (surface) out.surface = surface;
    var rotation = tkrFinite(s.rotation, 0);
    if (rotation !== 0) out.rotation = rotation;
    if (s.flipX === true) out.flipX = true;
    if (s.flipY === true) out.flipY = true;
    return out;
  }
  function tkrPolygon(raw) {
    var spec = tkrNormalize(raw);
    var points;
    var topEdge;
    var bottomEdge;
    if (spec.kind === "hill") {
      if (spec.facing === "right") {
        points = [
          { x: spec.x + spec.w, y: spec.y },
          { x: spec.x + spec.w, y: spec.y + spec.h },
          { x: spec.x, y: spec.y + spec.h }
        ];
        topEdge = 2;
        bottomEdge = 1;
      } else {
        points = [
          { x: spec.x, y: spec.y },
          { x: spec.x + spec.w, y: spec.y + spec.h },
          { x: spec.x, y: spec.y + spec.h }
        ];
        topEdge = 0;
        bottomEdge = 1;
      }
    } else if (spec.kind === "slab") {
      var rad = spec.angle * TKR_DEG;
      var phi = spec.facing === "right" ? -rad : rad;
      var cos = Math.cos(phi);
      var sin = Math.sin(phi);
      var cx = spec.x + spec.w / 2;
      var cy = spec.y + spec.h / 2;
      var hw = spec.w / 2;
      var hh = spec.h / 2;
      points = [
        { x: cx - cos * hw + sin * hh, y: cy - sin * hw - cos * hh },
        { x: cx + cos * hw + sin * hh, y: cy + sin * hw - cos * hh },
        { x: cx + cos * hw - sin * hh, y: cy + sin * hw + cos * hh },
        { x: cx - cos * hw - sin * hh, y: cy - sin * hw + cos * hh }
      ];
      topEdge = 0;
      bottomEdge = 2;
    } else {
      var surface = spec.surface || tkrNormalizeSurface(null, spec.facing);
      var ax = spec.x + surface.a.x * spec.w;
      var ay = spec.y + surface.a.y * spec.h;
      var bx = spec.x + surface.b.x * spec.w;
      var by = spec.y + surface.b.y * spec.h;
      var baseY = spec.y + spec.h;
      var rawPoints = [
        { x: ax, y: ay },
        { x: bx, y: by },
        { x: bx, y: baseY },
        { x: ax, y: baseY }
      ];
      points = [];
      for (var rp = 0; rp < rawPoints.length; rp++) {
        var rawPoint = rawPoints[rp];
        var prev = points[points.length - 1];
        if (prev && Math.abs(prev.x - rawPoint.x) <= 1e-9 && Math.abs(prev.y - rawPoint.y) <= 1e-9) continue;
        points.push(rawPoint);
      }
      if (points.length > 2) {
        var firstP = points[0];
        var lastP = points[points.length - 1];
        if (Math.abs(firstP.x - lastP.x) <= 1e-9 && Math.abs(firstP.y - lastP.y) <= 1e-9) points.pop();
      }
      topEdge = 0;
      bottomEdge = 0;
      var bottomScore = -Infinity;
      for (var be = 1; be < points.length; be++) {
        var ba = points[be];
        var bb = points[(be + 1) % points.length];
        var score = (ba.y + bb.y) / 2;
        if (score > bottomScore + 1e-9) {
          bottomScore = score;
          bottomEdge = be;
        }
      }
    }
    var rot = tkrFinite(spec.rotation, 0);
    var fx = spec.flipX === true;
    var fy = spec.flipY === true;
    if (rot !== 0 || fx || fy) {
      var ccx = spec.x + spec.w / 2;
      var ccy = spec.y + spec.h / 2;
      var rrad = rot * TKR_DEG;
      var rcos = Math.cos(rrad);
      var rsin = Math.sin(rrad);
      points = points.map(function (p) {
        var ddx = p.x - ccx;
        var ddy = p.y - ccy;
        if (fx) ddx = -ddx;
        if (fy) ddy = -ddy;
        return { x: ccx + ddx * rcos - ddy * rsin, y: ccy + ddx * rsin + ddy * rcos };
      });
      if (fx !== fy) points.reverse();
      var up = 0;
      var down = 0;
      var bestUp = Infinity;
      var bestDown = -Infinity;
      for (var ei = 0; ei < points.length; ei++) {
        var ea = points[ei];
        var eb = points[(ei + 1) % points.length];
        var ex = eb.x - ea.x;
        var ey = eb.y - ea.y;
        var elen = Math.hypot(ex, ey) || 1;
        var eny = -ex / elen;
        if (eny < bestUp) { bestUp = eny; up = ei; }
        if (eny > bestDown) { bestDown = eny; down = ei; }
      }
      topEdge = up;
      bottomEdge = down;
    }
    var a = points[topEdge];
    var b = points[(topEdge + 1) % points.length];
    var dx = b.x - a.x;
    var dy = b.y - a.y;
    var length = Math.hypot(dx, dy) || 1;
    var normal = { x: dy / length, y: -dx / length };
    var angle = Math.atan2(Math.abs(dy), Math.abs(dx)) / TKR_DEG;
    return {
      spec: spec, points: points,
      top: { a: a, b: b, normal: normal, angle: angle },
      topEdge: topEdge, bottomEdge: bottomEdge
    };
  }
  function tkrSurface(raw, x) {
    if (!isFinite(x)) return null;
    var poly = tkrPolygon(raw);
    var a = poly.top.a;
    var b = poly.top.b;
    var lo = Math.min(a.x, b.x);
    var hi = Math.max(a.x, b.x);
    if (x < lo - 1e-9 || x > hi + 1e-9) return null;
    var span = b.x - a.x;
    if (Math.abs(span) <= 1e-9) return null;
    var t = tkrClamp((x - a.x) / span, 0, 1);
    return {
      y: a.y + (b.y - a.y) * t,
      angle: poly.top.angle,
      normal: poly.top.normal,
      spec: poly.spec
    };
  }
  function tkrSupport(ramps, cx, feet, above, below) {
    if (!ramps || !ramps.length) return null;
    var up = tkrFinite(above, 0.75);
    var down = tkrFinite(below, 0.75);
    var best = null;
    var bestDistance = Infinity;
    for (var i = 0; i < ramps.length; i++) {
      var hit = tkrSurface(ramps[i], cx);
      if (!hit) continue;
      var diff = feet - hit.y;
      if (diff < -up || diff > down) continue;
      var distance = Math.abs(diff);
      if (distance < bestDistance - 1e-9) {
        bestDistance = distance;
        best = { spec: hit.spec, y: hit.y, angle: hit.angle, normal: hit.normal };
      }
    }
    return best;
  }
  function tkrLanding(ramps, cx, oldFeet, newFeet, snap) {
    if (!ramps || !ramps.length) return null;
    var tol = tkrFinite(snap, 0.5);
    var best = null;
    for (var i = 0; i < ramps.length; i++) {
      var hit = tkrSurface(ramps[i], cx);
      if (!hit) continue;
      if (oldFeet > hit.y + tol) continue;
      if (newFeet < hit.y - tol) continue;
      if (!best || hit.y < best.y) {
        best = { spec: hit.spec, y: hit.y, angle: hit.angle, normal: hit.normal };
      }
    }
    return best;
  }
  function tkrAhead(ramps, x0, x1, feet, tolerance) {
    if (!ramps || !ramps.length) return false;
    var tol = tkrFinite(tolerance, 40);
    var lo = Math.min(x0, x1);
    var hi = Math.max(x0, x1);
    for (var i = 0; i < ramps.length; i++) {
      var poly = tkrPolygon(ramps[i]);
      var spanLo = Math.min(poly.top.a.x, poly.top.b.x);
      var spanHi = Math.max(poly.top.a.x, poly.top.b.x);
      if (spanHi < lo || spanLo > hi) continue;
      for (var k = 0; k <= 4; k++) {
        var x = lo + ((hi - lo) * k) / 4;
        if (x < spanLo || x > spanHi) continue;
        var hit = tkrSurface(ramps[i], x);
        if (hit && Math.abs(hit.y - feet) <= tol) return true;
      }
    }
    return false;
  }
  function tkrSideOf(normal, edge, poly) {
    if (edge === poly.topEdge || edge === poly.bottomEdge) {
      var up = normal.x * poly.top.normal.x + normal.y * poly.top.normal.y;
      return up >= 0 ? "top" : "bottom";
    }
    if (edge !== null) return normal.x < 0 ? "left" : "right";
    if (normal.y < -0.5) return "top";
    if (normal.y > 0.5) return "bottom";
    return normal.x < 0 ? "left" : "right";
  }
  function tkrCollide(body, raw) {
    if (!body) return null;
    var bx = tkrFinite(body.x, 0);
    var by = tkrFinite(body.y, 0);
    var bw = Math.max(1, tkrFinite(body.w, 1));
    var bh = Math.max(1, tkrFinite(body.h, 1));
    var poly = tkrPolygon(raw);
    var points = poly.points;
    var bodyCx = bx + bw / 2;
    var bodyCy = by + bh / 2;
    var polyCx = 0;
    var polyCy = 0;
    for (var p = 0; p < points.length; p++) {
      polyCx += points[p].x;
      polyCy += points[p].y;
    }
    polyCx /= points.length;
    polyCy /= points.length;
    function projectPoints(nx, ny) {
      var min = Infinity;
      var max = -Infinity;
      for (var i = 0; i < points.length; i++) {
        var value = points[i].x * nx + points[i].y * ny;
        if (value < min) min = value;
        if (value > max) max = value;
      }
      return [min, max];
    }
    function projectRect(nx, ny) {
      var x0 = bx * nx + by * ny;
      var x1 = (bx + bw) * nx + by * ny;
      var x2 = bx * nx + (by + bh) * ny;
      var x3 = (bx + bw) * nx + (by + bh) * ny;
      return [Math.min(x0, x1, x2, x3), Math.max(x0, x1, x2, x3)];
    }
    var bestDepth = Infinity;
    var bestAxis = null;
    var bestEdge = null;
    var separated = false;
    function testAxis(ax, ay, edge) {
      if (separated) return;
      var length = Math.hypot(ax, ay);
      if (length <= 1e-9) return;
      var nx = ax / length;
      var ny = ay / length;
      var pp = projectPoints(nx, ny);
      var bb = projectRect(nx, ny);
      var overlap = Math.min(pp[1], bb[1]) - Math.max(pp[0], bb[0]);
      if (overlap <= 1e-9) { separated = true; return; }
      if (overlap < bestDepth - 1e-9) {
        bestDepth = overlap;
        bestAxis = { x: nx, y: ny };
        bestEdge = edge;
      }
    }
    testAxis(1, 0, null);
    testAxis(0, 1, null);
    for (var i = 0; i < points.length; i++) {
      var a = points[i];
      var b = points[(i + 1) % points.length];
      var dx = b.x - a.x;
      var dy = b.y - a.y;
      var length = Math.hypot(dx, dy);
      if (length <= 1e-9) continue;
      testAxis(dy / length, -dx / length, i);
    }
    if (separated || !bestAxis) return null;
    var nx2 = bestAxis.x;
    var ny2 = bestAxis.y;
    var towardBody = (bodyCx - polyCx) * nx2 + (bodyCy - polyCy) * ny2;
    if (towardBody < 0) { nx2 = -nx2; ny2 = -ny2; }
    var normal = { x: nx2, y: ny2 };
    return {
      spec: poly.spec,
      side: tkrSideOf(normal, bestEdge, poly),
      normal: normal,
      depth: bestDepth,
      cx: nx2 * (bestDepth + TKR_SKIN),
      cy: ny2 * (bestDepth + TKR_SKIN)
    };
  }
  function tkrSlideVx(raw, vx, gravity, dt) {
    var poly = tkrPolygon(raw);
    var spec = poly.spec;
    if (!spec.slippery) return vx;
    if (!(poly.top.angle > spec.maxSlope + 1e-9)) return vx;
    var downhill = spec.facing === "right" ? -1 : 1;
    if (vx * downhill < 0) vx = 0;
    var rad = poly.top.angle * TKR_DEG;
    var sin = Math.sin(rad);
    var cos = Math.cos(rad);
    var g = Math.abs(tkrFinite(gravity, 0));
    var tangentSlope = sin / Math.max(cos, 1e-9);
    var resistance = Math.min(spec.friction, 0.9 * tangentSlope) * g * cos;
    var accel = Math.max(0, g * sin - resistance) * cos;
    return vx + downhill * accel * Math.max(0, tkrFinite(dt, 0));
  }
  /* Variante para resbaladiza DENTRO del límite: la gravedad tangencial menos
   * la fricción también empuja. Si la fricción sostiene, devuelve vx. */
  function tkrSlipperyVx(raw, vx, gravity, dt) {
    var poly = tkrPolygon(raw);
    var spec = poly.spec;
    if (!spec.slippery) return vx;
    var downhill = spec.facing === "right" ? -1 : 1;
    if (vx * downhill < 0) vx = 0;
    var rad = poly.top.angle * TKR_DEG;
    var sin = Math.sin(rad);
    var cos = Math.cos(rad);
    if (sin <= 1e-9) return vx;
    var g = Math.abs(tkrFinite(gravity, 0));
    var tangentSlope = sin / Math.max(cos, 1e-9);
    var resistance = Math.min(spec.friction, 0.9 * tangentSlope) * g * cos;
    var accel = Math.max(0, g * sin - resistance) * cos;
    return vx + downhill * accel * Math.max(0, tkrFinite(dt, 0));
  }
  function tkrSteep(raw) {
    var poly = tkrPolygon(raw);
    return poly.spec.slippery === true && poly.top.angle > poly.spec.maxSlope + 1e-9;
  }
  function tkrSlideDir(raw) {
    return tkrNormalize(raw).facing === "right" ? -1 : 1;
  }

  var TK_STOMP_MIN_FALL = 60;
  var TK_STOMP_HEAD_FRACTION = 0.5;
  var TK_STOMP_BOUNCE_FACTOR = 0.6;
  var TK_STOMP_HELD_FACTOR = 1;
  function tkStompContact(px, py, pw, ph, ex, ey, ew, eh, vy, enabled, alive) {
    if (!enabled) return false;
    if (alive === false) return false;
    if (!(vy > TK_STOMP_MIN_FALL)) return false;
    if (!(px < ex + ew && px + pw > ex && py < ey + eh && py + ph > ey)) return false;
    return py + ph <= ey + eh * TK_STOMP_HEAD_FRACTION;
  }
  function tkStompBounce(jump, held) {
    var base = typeof jump === "number" && isFinite(jump) && jump > 0 ? jump : 0;
    return Math.round(base * (held ? TK_STOMP_HELD_FACTOR : TK_STOMP_BOUNCE_FACTOR));
  }
  var ROPE_BRIDGE = {dip: 0.18, minDip: 4, maxDip: 180, maxOvershoot: 1.8, maxLift: 0.35, sigma: 0.18, maxDt: 0.1, maxFree: 30, maxFollow: 28, landTolerance: 4};
  var ROPE_DECK = {spacing: 26, minSamples: 3, maxSamples: 96, lengthBase: 6, lengthPerThickness: 3, minLength: 10, maxLength: 26, plankPerThickness: 0.7, minPlankWidth: 1.2, maxPlankWidth: 5, railPerThickness: 0.32, minRailWidth: 0.8, maxRailWidth: 2, railAlpha: 0.72};
  var ROPE_DEFAULTS = {x: 0, y: 0, w: 160, h: 80, segments: 16, thickness: 3, sag: 0.25, swayAmp: 0.06, swayHz: 0.5, phase: 0, speed: 1, color: "#d9b382", alpha: 1, blend: "normal", walkable: false, stiffness: 2.4, damping: 0.35, cut: false, cuts: 1};
  var ROPE_LIMITS = {segments: [6, 64], thickness: [1, 12], sag: [0, 1], swayAmp: [0, 0.5], swayHz: [0, 4], phase: [0, 6.283185307179586], speed: [0, 3], alpha: [0, 1], stiffness: [0.5, 8], damping: [0.05, 1.2], cuts: [1, 3]};

  function ropeFinite(value, fallback) {
    return typeof value === "number" && isFinite(value) ? value : fallback;
  }
  function ropeNum(value, fallback) {
    if (typeof value === "number" && isFinite(value)) return value;
    if (typeof value === "string" && value.trim() !== "") {
      var parsed = Number(value);
      if (isFinite(parsed)) return parsed;
    }
    return fallback;
  }
  function ropeClamp(value, min, max) {
    return value < min ? min : value > max ? max : value;
  }
  function ropeClamp01(value) {
    return ropeClamp(ropeFinite(value, 0), 0, 1);
  }
  function ropeBool(value, fallback) {
    if (typeof value === "boolean") return value;
    if (value === 1 || value === "1" || value === "true") return true;
    if (value === 0 || value === "0" || value === "false") return false;
    return fallback;
  }
  /* Normalización defensiva: la spec ya llega normalizada del proyecto, pero un
   * documento viejo o un valor corrupto nunca debe producir NaN. */
  function ropeNormalize(spec) {
    var r = spec || {};
    return {
      x: ropeClamp(ropeNum(r.x, ROPE_DEFAULTS.x), -100000, 100000),
      y: ropeClamp(ropeNum(r.y, ROPE_DEFAULTS.y), -100000, 100000),
      w: ropeClamp(Math.abs(ropeNum(r.w, ROPE_DEFAULTS.w)), 1, 8192),
      h: ropeClamp(Math.abs(ropeNum(r.h, ROPE_DEFAULTS.h)), 0, 8192),
      segments: Math.round(ropeClamp(
        Math.round(ropeNum(r.segments, ROPE_DEFAULTS.segments)),
        ROPE_LIMITS.segments[0], ROPE_LIMITS.segments[1]
      )),
      thickness: ropeClamp(ropeNum(r.thickness, ROPE_DEFAULTS.thickness),
        ROPE_LIMITS.thickness[0], ROPE_LIMITS.thickness[1]),
      sag: ropeClamp(ropeNum(r.sag, ROPE_DEFAULTS.sag), ROPE_LIMITS.sag[0], ROPE_LIMITS.sag[1]),
      swayAmp: ropeClamp(ropeNum(r.swayAmp, ROPE_DEFAULTS.swayAmp),
        ROPE_LIMITS.swayAmp[0], ROPE_LIMITS.swayAmp[1]),
      swayHz: ropeClamp(ropeNum(r.swayHz, ROPE_DEFAULTS.swayHz),
        ROPE_LIMITS.swayHz[0], ROPE_LIMITS.swayHz[1]),
      phase: ropeClamp(ropeNum(r.phase, ROPE_DEFAULTS.phase), ROPE_LIMITS.phase[0], ROPE_LIMITS.phase[1]),
      speed: ropeClamp(ropeNum(r.speed, ROPE_DEFAULTS.speed), ROPE_LIMITS.speed[0], ROPE_LIMITS.speed[1]),
      color: typeof r.color === "string" && r.color ? r.color : ROPE_DEFAULTS.color,
      alpha: ropeClamp(ropeNum(r.alpha, ROPE_DEFAULTS.alpha), ROPE_LIMITS.alpha[0], ROPE_LIMITS.alpha[1]),
      blend: typeof r.blend === "string" ? r.blend : "normal",
      walkable: ropeBool(r.walkable, ROPE_DEFAULTS.walkable),
      stiffness: ropeClamp(ropeNum(r.stiffness, ROPE_DEFAULTS.stiffness),
        ROPE_LIMITS.stiffness[0], ROPE_LIMITS.stiffness[1]),
      damping: ropeClamp(ropeNum(r.damping, ROPE_DEFAULTS.damping),
        ROPE_LIMITS.damping[0], ROPE_LIMITS.damping[1]),
      cut: ropeBool(r.cut, ROPE_DEFAULTS.cut),
      cuts: Math.round(ropeClamp(ropeNum(r.cuts, ROPE_DEFAULTS.cuts),
        ROPE_LIMITS.cuts[0], ROPE_LIMITS.cuts[1]))
    };
  }
  function ropeBridgeIdle() {
    return { contact: null, hold: 0, release: 0, releaseU: 0.5, free: 0 };
  }
  function ropeBridgeTarget(spec) {
    var s = ropeNormalize(spec);
    if (!s.walkable) return 0;
    var firm = ropeClamp(2.4 / s.stiffness, 0.45, 1.6);
    return ropeClamp(s.w * ROPE_BRIDGE.dip * firm, ROPE_BRIDGE.minDip, ROPE_BRIDGE.maxDip);
  }
  function ropeBridgeStepResponse(spec, seconds) {
    var s = ropeNormalize(spec);
    var t = ropeClamp(ropeFinite(seconds, 0), 0, ROPE_BRIDGE.maxFree);
    var omega = Math.PI * 2 * ropeClamp(s.stiffness, ROPE_LIMITS.stiffness[0], ROPE_LIMITS.stiffness[1]);
    var zeta = ropeClamp(s.damping, ROPE_LIMITS.damping[0], ROPE_LIMITS.damping[1]);
    if (zeta >= 1 - 1e-6) return 1 - Math.exp(-omega * t) * (1 + omega * t);
    var alpha = zeta * omega;
    var omegaD = omega * Math.sqrt(1 - zeta * zeta);
    return 1 - Math.exp(-alpha * t) *
      (Math.cos(omegaD * t) + (alpha / omegaD) * Math.sin(omegaD * t));
  }
  function ropeBridgeDecay(spec, seconds) {
    var s = ropeNormalize(spec);
    var t = ropeClamp(ropeFinite(seconds, 0), 0, ROPE_BRIDGE.maxFree);
    var omega = Math.PI * 2 * ropeClamp(s.stiffness, ROPE_LIMITS.stiffness[0], ROPE_LIMITS.stiffness[1]);
    var zeta = ropeClamp(s.damping, ROPE_LIMITS.damping[0], ROPE_LIMITS.damping[1]);
    if (zeta >= 1 - 1e-6) return Math.exp(-omega * t) * (1 + omega * t);
    var alpha = zeta * omega;
    var omegaD = omega * Math.sqrt(1 - zeta * zeta);
    return Math.exp(-alpha * t) *
      (Math.cos(omegaD * t) + (alpha / omegaD) * Math.sin(omegaD * t));
  }
  function ropeBridgeBump(u, center) {
    var at = ropeClamp01(u);
    var c = ropeClamp01(center);
    var dx = at - c;
    var envelope = Math.sin(Math.PI * at);
    var bell = Math.exp(-(dx * dx) / (2 * ROPE_BRIDGE.sigma * ROPE_BRIDGE.sigma));
    return envelope * bell;
  }
  function ropeBridgeDents(spec, state) {
    var s = ropeNormalize(spec);
    if (!s.walkable || !state) return [];
    var target = ropeBridgeTarget(s);
    if (!(target > 0)) return [];
    var dents = [];
    if (state.contact) {
      var hold = ropeClamp(ropeFinite(state.hold, 0), 0, ROPE_BRIDGE.maxFree);
      dents.push({
        u: ropeClamp01(state.contact.u),
        depth: ropeClamp(target * ropeBridgeStepResponse(s, hold), 0, target * ROPE_BRIDGE.maxOvershoot)
      });
    }
    var release = ropeClamp(ropeFinite(state.release, 0), 0, target * ROPE_BRIDGE.maxOvershoot);
    if (release > 0) {
      var free = ropeClamp(ropeFinite(state.free, 0), 0, ROPE_BRIDGE.maxFree);
      dents.push({
        u: ropeClamp01(state.releaseU),
        depth: ropeClamp(
          release * ropeBridgeDecay(s, free),
          -target * ROPE_BRIDGE.maxLift,
          target * ROPE_BRIDGE.maxOvershoot
        )
      });
    }
    return dents;
  }
  function ropeBridgeDent(spec, state) {
    var dents = ropeBridgeDents(spec, state);
    var total = 0;
    for (var i = 0; i < dents.length; i++) total += dents[i].depth;
    return total;
  }
  function advanceRopeBridge(spec, state, contactU, dtSeconds) {
    var s = ropeNormalize(spec);
    if (!s.walkable) return ropeBridgeIdle();
    var base = state || ropeBridgeIdle();
    var dt = ropeClamp(ropeFinite(dtSeconds, 0), 0, ROPE_BRIDGE.maxDt);
    var baseHold = ropeClamp(ropeFinite(base.hold, 0), 0, ROPE_BRIDGE.maxFree);
    var baseFree = ropeClamp(ropeFinite(base.free, 0), 0, ROPE_BRIDGE.maxFree);
    if (dt <= 0) {
      if (contactU == null) return {
        contact: null,
        hold: baseHold,
        release: base.release,
        releaseU: base.releaseU,
        free: baseFree
      };
      return {
        contact: { u: ropeClamp01(contactU) },
        hold: base.contact ? baseHold : 0,
        release: base.release,
        releaseU: base.releaseU,
        free: baseFree
      };
    }
    if (contactU != null) return {
      contact: { u: ropeClamp01(contactU) },
      hold: (base.contact ? baseHold : 0) + dt,
      release: Math.max(0, ropeFinite(base.release, 0)),
      releaseU: ropeClamp01(base.releaseU),
      free: Math.min(ROPE_BRIDGE.maxFree, baseFree + dt)
    };
    var target = ropeBridgeTarget(s);
    if (base.contact) {
      /* La amplitud liberada se congela al soltar; free la hace oscilar con
       * ropeBridgeDecay (no se re-amortigua paso a paso). */
      var carried = ropeBridgeDent(s, base);
      return {
        contact: null,
        hold: 0,
        release: ropeClamp(
          carried,
          0,
          Math.max(0, target) * ROPE_BRIDGE.maxOvershoot
        ),
        releaseU: ropeClamp01(base.contact.u),
        free: 0
      };
    }
    return {
      contact: null,
      hold: 0,
      release: ropeClamp(
        ropeFinite(base.release, 0),
        0,
        Math.max(0, target) * ROPE_BRIDGE.maxOvershoot
      ),
      releaseU: ropeClamp01(base.releaseU),
      free: Math.min(ROPE_BRIDGE.maxFree, baseFree + dt)
    };
  }
  /* Espejo de ropePoints() del núcleo TS (sin redondeo: el canvas dibuja). */
  function ropeBasePoints(spec, timeSeconds) {
    var s = ropeNormalize(spec);
    var count = s.segments;
    var time = ropeFinite(ropeNum(timeSeconds, 0), 0);
    var tau = time * s.speed;
    var osc = Math.sin(Math.PI * 2 * s.swayHz * tau + s.phase);
    var drop = s.sag * s.w * 0.45;
    var amp = s.swayAmp * s.w;
    var ymid = s.y + s.h / 2;
    var points = new Array(count + 1);
    for (var i = 0; i <= count; i += 1) {
      if (i === 0 || i === count) {
        points[i] = { x: i === 0 ? s.x : s.x + s.w, y: ymid };
        continue;
      }
      var u = i / count;
      var shape = 4 * u * (1 - u);
      var envelope = Math.sin(Math.PI * u);
      points[i] = {
        x: s.x + s.w * u,
        y: ymid + drop * shape + amp * osc * envelope
      };
    }
    return points;
  }
  function ropeBridgePoints(spec, timeSeconds, state) {
    var s = ropeNormalize(spec);
    var base = ropeBasePoints(s, timeSeconds);
    if (!s.walkable) return base;
    var dents = ropeBridgeDents(s, state);
    if (!dents.length) return base;
    var count = s.segments;
    var points = new Array(base.length);
    for (var i = 0; i < base.length; i += 1) {
      if (i === 0 || i === count) {
        points[i] = { x: base[i].x, y: base[i].y };
        continue;
      }
      var u = i / count;
      var y = base[i].y;
      for (var d = 0; d < dents.length; d += 1) y += dents[d].depth * ropeBridgeBump(u, dents[d].u);
      points[i] = { x: base[i].x, y: isFinite(y) ? y : base[i].y };
    }
    return points;
  }
  function ropeSurfaceAt(points, x) {
    if (!points || points.length < 2 || !isFinite(x)) return null;
    var best = null;
    for (var i = 1; i < points.length; i += 1) {
      var a = points[i - 1];
      var b = points[i];
      var lo = Math.min(a.x, b.x);
      var hi = Math.max(a.x, b.x);
      if (x < lo || x > hi) continue;
      var dx = b.x - a.x;
      var t = dx !== 0 ? ropeClamp((x - a.x) / dx, 0, 1) : 0;
      var y = a.y + (b.y - a.y) * t;
      if (!isFinite(y)) continue;
      if (!best || y < best.y) {
        best = { y: y, u: ropeClamp01((i - 1 + t) / (points.length - 1)) };
      }
    }
    return best;
  }
  function ropeSupportAt(points, footX, feet, prevFeet, vy, attached) {
    var surface = ropeSurfaceAt(points, footX);
    if (!surface) return null;
    if (ropeFinite(vy, 0) < -1e-6) return null;
    if (attached) {
      var gap = surface.y - ropeFinite(feet, surface.y);
      /* Hueco positivo = cuerda hundida bajo los pies: se sigue. Sólo se
       * suelta si los pies quedan muy por debajo de la curva. */
      if (gap < -ROPE_BRIDGE.maxFollow) return null;
      return surface;
    }
    if (ropeFinite(feet, 0) < surface.y - 1) return null;
    if (ropeFinite(prevFeet, surface.y) > surface.y + ROPE_BRIDGE.landTolerance) return null;
    return surface;
  }
  /* Mismo punto/tangente que ropeSampleAt del TS. */
  function ropeSampleAt(points, u) {
    var n = points.length;
    if (n < 2) return null;
    var scaled = ropeClamp01(u) * (n - 1);
    var index = Math.min(n - 2, Math.floor(scaled));
    var t = scaled - index;
    var a = points[index];
    var b = points[index + 1];
    var point = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    var prev = points[Math.max(0, index - 1)];
    var next = points[Math.min(n - 1, index + 2)];
    var tx = next.x - prev.x;
    var ty = next.y - prev.y;
    var len = Math.sqrt(tx * tx + ty * ty);
    if (!(len > 1e-9)) {
      tx = b.x - a.x;
      ty = b.y - a.y;
    }
    var tail = Math.sqrt(tx * tx + ty * ty) || 1;
    return { point: point, tangent: { x: tx / tail, y: ty / tail } };
  }
  /* Misma geometría de tablones que ropeDeckGeometry del TS. */
  function ropeDeckGeometry(points, spec) {
    var s = ropeNormalize(spec);
    if (!s.walkable || !points || points.length < 2) return null;
    var samples = Math.round(
      ropeClamp(s.w / ROPE_DECK.spacing, ROPE_DECK.minSamples, ROPE_DECK.maxSamples)
    );
    var half = ropeClamp(
      ROPE_DECK.lengthBase + s.thickness * ROPE_DECK.lengthPerThickness,
      ROPE_DECK.minLength,
      ROPE_DECK.maxLength
    ) / 2;
    var plankWidth = ropeClamp(
      s.thickness * ROPE_DECK.plankPerThickness,
      ROPE_DECK.minPlankWidth,
      ROPE_DECK.maxPlankWidth
    );
    var railWidth = ropeClamp(
      s.thickness * ROPE_DECK.railPerThickness,
      ROPE_DECK.minRailWidth,
      ROPE_DECK.maxRailWidth
    );
    var planks = [];
    var railA = [];
    var railB = [];
    for (var j = 1; j < samples; j += 1) {
      var sample = ropeSampleAt(points, j / samples);
      if (!sample) continue;
      var px = -sample.tangent.y * half;
      var py = sample.tangent.x * half;
      planks.push({
        x1: sample.point.x + px,
        y1: sample.point.y + py,
        x2: sample.point.x - px,
        y2: sample.point.y - py
      });
    }
    for (var i = 0; i < points.length; i += 1) {
      var prev = points[Math.max(0, i - 1)];
      var next = points[Math.min(points.length - 1, i + 1)];
      var tx = next.x - prev.x;
      var ty = next.y - prev.y;
      var len = Math.sqrt(tx * tx + ty * ty);
      if (!(len > 1e-9)) {
        tx = 1;
        ty = 0;
      }
      var tail = Math.sqrt(tx * tx + ty * ty) || 1;
      var rx = (-ty / tail) * half;
      var ry = (tx / tail) * half;
      railA.push({ x: points[i].x + rx, y: points[i].y + ry });
      railB.push({ x: points[i].x - rx, y: points[i].y - ry });
    }
    return {
      planks: planks,
      railA: railA,
      railB: railB,
      plankWidth: plankWidth,
      railWidth: railWidth
    };
  }
  /* Coloca puntos locales en el mundo con el espejo y el giro de la pieza,
   * en el mismo orden que ropePlacePoints del TS. */
  function ropePlacePoints(item, points) {
    var boxX = item && isFinite(item.x) ? item.x : 0;
    var boxY = item && isFinite(item.y) ? item.y : 0;
    var boxW = item && isFinite(item.w) ? item.w : 0;
    var boxH = item && isFinite(item.h) ? item.h : 0;
    var cx = boxX + boxW / 2;
    var cy = boxY + boxH / 2;
    var fx = item && item.flipX === true ? -1 : 1;
    var fy = item && item.flipY === true ? -1 : 1;
    var rad = (item && isFinite(item.rotation) ? item.rotation : 0) * Math.PI / 180;
    var cos = Math.cos(rad);
    var sin = Math.sin(rad);
    var out = [];
    for (var i = 0; i < points.length; i += 1) {
      var wx = boxX + points[i].x;
      var wy = boxY + points[i].y;
      var dx = (wx - cx) * fx;
      var dy = (wy - cy) * fy;
      out.push({
        x: isFinite(cx + dx * cos - dy * sin) ? cx + dx * cos - dy * sin : wx,
        y: isFinite(cy + dx * sin + dy * cos) ? cy + dx * sin + dy * cos : wy
      });
    }
    return out;
  }
  /* Cuerda base de la pieza en el mundo (contrato de verify_rope_parity). */
  function tkRopePoints(item, time) {
    var spec = item && item.spec ? item.spec : {};
    return ropePlacePoints(item, ropeBasePoints(spec, time || 0));
  }
  /* Cuerda viva: misma colocación, con la deformación del puente. */
  function tkRopeBridgePoints(item, time, state) {
    var spec = item && item.spec ? item.spec : {};
    return ropePlacePoints(item, ropeBridgePoints(spec, time || 0, state));
  }
  /* Tablones en el mundo de la pieza (null si la cuerda no es caminable). */
  function tkRopeDeck(item, time, state) {
    var spec = item && item.spec ? item.spec : {};
    var points = tkRopeBridgePoints(item, time, state);
    return ropeDeckGeometry(points, spec);
  }
  /* Traza la misma Catmull-Rom → Bézier que ropeSvgPath() del editor, para que
   * la silueta del canvas coincida con el lienzo SVG. */
  function ropeCanvasPath(ctx, points) {
    if (!points || points.length === 0) return;
    ctx.moveTo(points[0].x, points[0].y);
    if (points.length === 1) return;
    if (points.length === 2) {
      ctx.lineTo(points[1].x, points[1].y);
      return;
    }
    function at(index) {
      return points[Math.max(0, Math.min(points.length - 1, index))];
    }
    for (var i = 0; i < points.length - 1; i += 1) {
      var prev = at(i - 1);
      var from = at(i);
      var to = at(i + 1);
      var next = at(i + 2);
      ctx.bezierCurveTo(
        from.x + (to.x - prev.x) / 6,
        from.y + (to.y - prev.y) / 6,
        to.x - (next.x - from.x) / 6,
        to.y - (next.y - from.y) / 6,
        to.x,
        to.y
      );
    }
  }
  function ropePaintPolyline(painter, points) {
    if (!points || !points.length) return;
    painter.moveTo(points[0].x, points[0].y);
    for (var i = 1; i < points.length; i += 1) painter.lineTo(points[i].x, points[i].y);
  }
  /* Pinta tablones y cuerdas laterales con un adaptador con la forma de
   * Phaser.Graphics (lineStyle/beginPath/moveTo/lineTo/strokePath). La vista
   * previa pasa un wrapper de Canvas2D y el export pasa el Graphics real. */
  function ropePaintDeck(painter, deck, color, alpha) {
    if (!painter || !deck) return;
    painter.lineStyle(deck.railWidth, color, alpha * ROPE_DECK.railAlpha);
    painter.beginPath();
    ropePaintPolyline(painter, deck.railA);
    painter.strokePath();
    painter.beginPath();
    ropePaintPolyline(painter, deck.railB);
    painter.strokePath();
    painter.lineStyle(deck.plankWidth, color, alpha);
    for (var i = 0; i < deck.planks.length; i += 1) {
      var plank = deck.planks[i];
      painter.beginPath();
      painter.moveTo(plank.x1, plank.y1);
      painter.lineTo(plank.x2, plank.y2);
      painter.strokePath();
    }
  }

  var ROPE_CUT = {presets: [1, 2, 3], tolerance: 10, fallSeconds: 0.4, drop: 0.4, minDrop: 16, maxDrop: 220, maxHits: 32, maxDt: 0.1};

  function ropeCutRequired(cuts) {
    var n = Math.round(ropeNum(cuts, ROPE_DEFAULTS.cuts));
    return ropeClamp(n, ROPE_LIMITS.cuts[0], ROPE_LIMITS.cuts[1]);
  }
  function ropeCutIdle(cuts) {
    return { left: ropeCutRequired(cuts), cut: false, u: 0.5, since: 0, points: null, hits: [] };
  }
  function ropeCutSafePoints(points) {
    var out = [];
    if (!points || !points.length) return out;
    var lastX = 0;
    var lastY = 0;
    for (var i = 0; i < points.length; i += 1) {
      var point = points[i];
      var x = point && typeof point.x === "number" && isFinite(point.x) ? point.x : lastX;
      var y = point && typeof point.y === "number" && isFinite(point.y) ? point.y : lastY;
      out.push({ x: x, y: y });
      lastX = x;
      lastY = y;
    }
    return out;
  }
  function ropeCutFall(state) {
    if (!state || !state.cut) return 0;
    var since = ropeClamp(ropeFinite(state.since, 0), 0, ROPE_CUT.fallSeconds);
    var t = since / ROPE_CUT.fallSeconds;
    return 1 - (1 - t) * (1 - t);
  }
  function ropeCutDrop(points) {
    var pts = ropeCutSafePoints(points);
    if (pts.length < 2) return ROPE_CUT.minDrop;
    var span = Math.abs(pts[pts.length - 1].x - pts[0].x);
    return ropeClamp(span * ROPE_CUT.drop, ROPE_CUT.minDrop, ROPE_CUT.maxDrop);
  }
  /* Hunde una mitad hacia su extremo libre; el ancla queda exacta. */
  function ropeCutDroop(points, amount, anchorAtEnd) {
    var last = points.length - 1;
    if (last <= 0) return points;
    for (var i = 0; i <= last; i += 1) {
      var s = anchorAtEnd ? (last - i) / last : i / last;
      points[i] = { x: points[i].x, y: points[i].y + amount * s * s };
    }
    return points;
  }
  function ropeCutHalves(points, u, fall) {
    var pts = ropeCutSafePoints(points);
    if (pts.length < 2) return { left: pts, right: [] };
    var n = pts.length - 1;
    var scaled = ropeClamp01(u) * n;
    var index = Math.min(n - 1, Math.max(0, Math.floor(scaled)));
    var t = scaled - index;
    var a = pts[index];
    var b = pts[index + 1];
    var cutX = a.x + (b.x - a.x) * t;
    var cutY = a.y + (b.y - a.y) * t;
    var left = [];
    for (var i = 0; i <= index; i += 1) left.push({ x: pts[i].x, y: pts[i].y });
    left.push({ x: cutX, y: cutY });
    var right = [{ x: cutX, y: cutY }];
    for (var j = index + 1; j < pts.length; j += 1) right.push({ x: pts[j].x, y: pts[j].y });
    var amount = ropeCutDrop(pts) * ropeClamp01(fall);
    if (amount > 0) {
      ropeCutDroop(left, amount, false);
      ropeCutDroop(right, amount, true);
    }
    return { left: left, right: right };
  }
  function ropeCutImpact(state, u, points) {
    if (!state || state.cut || !(state.left > 0)) return state;
    var left = state.left - 1;
    if (left > 0) {
      return { left: left, cut: false, u: state.u, since: state.since, points: state.points, hits: state.hits };
    }
    return {
      left: 0,
      cut: true,
      u: ropeClamp01(u),
      since: 0,
      points: ropeCutSafePoints(points),
      hits: state.hits ? state.hits.slice() : []
    };
  }
  function ropeCutProjectile(state, id, u, points) {
    var key = typeof id === "string" ? id : "";
    if (!key || !state || state.cut || !state.hits || state.hits.indexOf(key) >= 0) return state;
    var hits = state.hits.slice();
    hits.push(key);
    if (hits.length > ROPE_CUT.maxHits) hits.splice(0, hits.length - ROPE_CUT.maxHits);
    return ropeCutImpact({
      left: state.left, cut: state.cut, u: state.u, since: state.since,
      points: state.points, hits: hits
    }, u, points);
  }
  function advanceRopeCut(state, dtSeconds) {
    if (!state || !state.cut) return state;
    var dt = ropeClamp(ropeFinite(dtSeconds, 0), 0, ROPE_CUT.maxDt);
    var since = ropeClamp(ropeFinite(state.since, 0) + dt, 0, ROPE_CUT.fallSeconds);
    if (since === state.since) return state;
    return { left: state.left, cut: true, u: state.u, since: since, points: state.points, hits: state.hits };
  }
  /* Punto más cercano entre dos segmentos (Ericson), con sus parámetros. */
  function ropeClosestSegments(ax, ay, bx, by, cx, cy, dx, dy) {
    var d1x = bx - ax;
    var d1y = by - ay;
    var d2x = dx - cx;
    var d2y = dy - cy;
    var rx = ax - cx;
    var ry = ay - cy;
    var a = d1x * d1x + d1y * d1y;
    var e = d2x * d2x + d2y * d2y;
    var f = d2x * rx + d2y * ry;
    var s = 0;
    var t = 0;
    var EPS = 1e-12;
    if (a <= EPS && e <= EPS) {
      s = 0;
      t = 0;
    } else if (a <= EPS) {
      t = ropeClamp(f / e, 0, 1);
    } else {
      var c = d1x * rx + d1y * ry;
      if (e <= EPS) {
        s = ropeClamp(-c / a, 0, 1);
      } else {
        var b = d1x * d2x + d1y * d2y;
        var denom = a * e - b * b;
        s = denom > EPS ? ropeClamp((b * f - c * e) / denom, 0, 1) : 0;
        t = (b * s + f) / e;
        if (t < 0) {
          t = 0;
          s = ropeClamp(-c / a, 0, 1);
        } else if (t > 1) {
          t = 1;
          s = ropeClamp((b - c) / a, 0, 1);
        }
      }
    }
    var px = ax + d1x * s;
    var py = ay + d1y * s;
    var qx = cx + d2x * t;
    var qy = cy + d2y * t;
    return { s: s, t: t, dist: Math.sqrt((px - qx) * (px - qx) + (py - qy) * (py - qy)) };
  }
  function ropeCurveHitU(points, a, b, tolerance) {
    var pts = ropeCutSafePoints(points);
    if (pts.length < 2 || !a || !b) return null;
    if (!isFinite(a.x) || !isFinite(a.y) || !isFinite(b.x) || !isFinite(b.y)) return null;
    var tol = Math.max(0, ropeFinite(tolerance, ROPE_CUT.tolerance));
    var n = pts.length - 1;
    var bestS = Infinity;
    var bestU = null;
    for (var i = 0; i < n; i += 1) {
      var hit = ropeClosestSegments(a.x, a.y, b.x, b.y, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y);
      if (hit.dist > tol) continue;
      if (hit.s < bestS - 1e-12) {
        bestS = hit.s;
        bestU = ropeClamp01((i + hit.t) / n);
      }
    }
    return bestU;
  }
  /* Entrada (0..1) del segmento en el rectángulo, o null (Liang-Barsky). */
  function ropeSegmentRectEntry(px, py, qx, qy, minX, minY, maxX, maxY) {
    var t0 = 0;
    var t1 = 1;
    var dx = qx - px;
    var dy = qy - py;
    function clip(p, q) {
      if (p === 0) return q >= 0;
      var r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
      return true;
    }
    if (!clip(-dx, px - minX)) return null;
    if (!clip(dx, maxX - px)) return null;
    if (!clip(-dy, py - minY)) return null;
    if (!clip(dy, maxY - py)) return null;
    return t0 <= t1 ? t0 : null;
  }
  function ropeRectHitU(points, rect, tolerance) {
    var pts = ropeCutSafePoints(points);
    if (pts.length < 2 || !rect) return null;
    var tol = Math.max(0, ropeFinite(tolerance, ROPE_CUT.tolerance));
    var minX = Math.min(rect.x, rect.x + rect.w) - tol;
    var maxX = Math.max(rect.x, rect.x + rect.w) + tol;
    var minY = Math.min(rect.y, rect.y + rect.h) - tol;
    var maxY = Math.max(rect.y, rect.y + rect.h) + tol;
    if (!isFinite(minX) || !isFinite(maxX) || !isFinite(minY) || !isFinite(maxY)) return null;
    var n = pts.length - 1;
    for (var i = 0; i < n; i += 1) {
      var t = ropeSegmentRectEntry(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y, minX, minY, maxX, maxY);
      if (t === null) continue;
      return ropeClamp01((i + t) / n);
    }
    return null;
  }
  /* Misma caja melee que atkMeleeBox del motor (frente, alcance y offset). */
  function ropeMeleeRect(body, attack, facing) {
    var range = ropeClamp(ropeFinite(attack && attack.range, 72), 8, 4096);
    var offset = attack && attack.spawnOffset ? attack.spawnOffset : null;
    var ox = ropeClamp(ropeFinite(offset ? offset.x : 0, 0), -4096, 4096);
    var oy = ropeClamp(ropeFinite(offset ? offset.y : 0, 0), -4096, 4096);
    var front = ropeFinite(facing, 1) < 0 ? -1 : 1;
    return {
      x: front > 0 ? body.x + body.w + ox : body.x - range - ox,
      y: body.y + oy,
      w: range,
      h: body.h
    };
  }
  function ropeAutoAimFacing(body, attack, targets) {
    var roles = attack && attack.targetRoles && attack.targetRoles.length
      ? attack.targetRoles
      : ["enemy"];
    if (roles.indexOf("enemy") < 0) return null;
    var cx = body.x + body.w / 2;
    var cy = body.y + body.h / 2;
    var range = ropeClamp(ropeFinite(attack && attack.range, 72), 8, 4096);
    var maxDistance = range * range + 1e-9;
    var best = null;
    var bestDistance = Infinity;
    for (var i = 0; i < targets.length; i += 1) {
      var target = targets[i];
      var dx = target.x + target.w / 2 - cx;
      var dy = target.y + target.h / 2 - cy;
      var distance = dx * dx + dy * dy;
      if (distance > maxDistance || distance >= bestDistance) continue;
      bestDistance = distance;
      best = dx >= 0 ? 1 : -1;
    }
    return best;
  }

/* Emisores (#29): hash/LCG deterministas y área de nacimiento. */
function tkEmitterHash(text) {
  var hash = 2166136261;
  var value = String(text == null ? "" : text);
  for (var i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
function tkEmitterRandom(seed, step) {
  var value = (seed + Math.imul(step + 1, 2654435761)) >>> 0;
  value = (Math.imul(1664525, value) + 1013904223) >>> 0;
  return value / 4294967296;
}
function tkEmitterPoint(emitterId, index, area, spawnW, spawnH, worldW, worldH) {
  var seed = tkEmitterHash(emitterId);
  var maxX = Math.max(0, area.w - spawnW);
  var maxY = Math.max(0, area.h - spawnH);
  var u = tkEmitterRandom(seed, index * 2);
  var v = tkEmitterRandom(seed, index * 2 + 1);
  var x = area.x + u * maxX;
  var y = area.y + v * maxY;
  return {
    x: Math.max(0, Math.min(Math.max(0, worldW - spawnW), x)),
    y: Math.max(0, Math.min(Math.max(0, worldH - spawnH), y))
  };
}
function tkEmitterHitsPlayer(point, spawnW, spawnH, player, pad) {
  pad = pad == null ? 24 : pad;
  return point.x < player.x + player.w + pad &&
    point.x + spawnW > player.x - pad &&
    point.y < player.y + player.h + pad &&
    point.y + spawnH > player.y - pad;
}
function tkEmitterSafePoint(emitterId, index, area, spawnW, spawnH, worldW, worldH, player, pad) {
  var point = tkEmitterPoint(emitterId, index, area, spawnW, spawnH, worldW, worldH);
  for (var attempt = 0; attempt < 5; attempt++) {
    if (!tkEmitterHitsPlayer(point, spawnW, spawnH, player, pad)) return point;
    point = tkEmitterPoint(emitterId, index + attempt + 1, area, spawnW, spawnH, worldW, worldH);
  }
  return point;
}
function tkEmitterActive(emitter, player) {
  var radius = Math.max(0, Number(emitter.radius) || 0);
  if (radius <= 0) return true;
  var dx = emitter.x + emitter.w / 2 - (player.x + player.w / 2);
  var dy = emitter.y + emitter.h / 2 - (player.y + player.h / 2);
  return dx * dx + dy * dy <= radius * radius + 0.001;
}
/* Isométrico táctico (movimiento por celdas). */
function tkIsoCenter(iso, cx, cy) {
  var mx = (cx - cy + iso.height) * iso.tileWidth / 2;
  var my = (cx + cy + 1) * iso.tileHeight / 2;
  return {
    x: iso.x + (mx - iso.view.x) * iso.scaleX,
    y: iso.y + (my - iso.view.y) * iso.scaleY
  };
}
function tkIsoCellValue(iso, cx, cy) {
  /* Fuera del mapa cuenta como sólido: el jugador no se sale. */
  if (cx < 0 || cy < 0 || cx >= iso.width || cy >= iso.height) return "1";
  return iso.grid.charAt(cy * iso.width + cx) || "0";
}
function tkIsoSolid(iso, cx, cy) { return tkIsoCellValue(iso, cx, cy) === "1"; }
function tkIsoHazardAt(iso, cx, cy) { return tkIsoCellValue(iso, cx, cy) === "4"; }
function tkIsoCellAt(iso, px, py) {
  if (!isFinite(px) || !isFinite(py)) return null;
  var mx = iso.view.x + (px - iso.x) / iso.scaleX;
  var my = iso.view.y + (py - iso.y) / iso.scaleY;
  var u = mx / (iso.tileWidth / 2);
  var v = my / (iso.tileHeight / 2);
  var cx = Math.round((u + v - iso.height - 1) / 2);
  var cy = Math.round((v - u + iso.height - 1) / 2);
  if (cx < 0 || cy < 0 || cx >= iso.width || cy >= iso.height) return null;
  return { x: cx, y: cy };
}
function tkIsoNearest(iso, px, py) {
  var candidate = tkIsoCellAt(iso, px, py);
  if (candidate && !tkIsoSolid(iso, candidate.x, candidate.y)) return candidate;
  var best = null;
  var bestDistance = Infinity;
  for (var y = 0; y < iso.height; y++) {
    for (var x = 0; x < iso.width; x++) {
      if (tkIsoSolid(iso, x, y)) continue;
      var center = tkIsoCenter(iso, x, y);
      var dx = center.x - px;
      var dy = center.y - py;
      var distance = dx * dx + dy * dy;
      if (distance < bestDistance) { bestDistance = distance; best = { x: x, y: y }; }
    }
  }
  if (best) return best;
  if (candidate) return candidate;
  var mx = iso.view.x + (px - iso.x) / iso.scaleX;
  var my = iso.view.y + (py - iso.y) / iso.scaleY;
  var u = mx / (iso.tileWidth / 2);
  var v = my / (iso.tileHeight / 2);
  var fx = (u + v - iso.height - 1) / 2;
  var fy = (v - u + iso.height - 1) / 2;
  if (!isFinite(fx)) fx = 0;
  if (!isFinite(fy)) fy = 0;
  return {
    x: Math.max(0, Math.min(iso.width - 1, Math.round(fx))),
    y: Math.max(0, Math.min(iso.height - 1, Math.round(fy)))
  };
}
function tkIsoAnchor(iso, cell, w, h) {
  var center = tkIsoCenter(iso, cell.x, cell.y);
  return { x: center.x - w / 2, y: center.y - h, w: w, h: h };
}
function tkIsoSnapRect(iso, x, y, w, h) {
  var cell = tkIsoNearest(iso, x + w / 2, y + h);
  return tkIsoAnchor(iso, cell, w, h);
}
function tkIsoStep(iso, cell, input, timer, dt) {
  /* Prioridad fija (arriba, abajo, izquierda, derecha): dos teclas nunca
   * dependen del orden de eventos. Cada dirección es una diagonal del rombo. */
  var dx = 0;
  var dy = 0;
  if (input.up) dx = -1;
  else if (input.down) dx = 1;
  else if (input.left) dy = 1;
  else if (input.right) dy = -1;
  var interval = Math.max(0.08, iso.step);
  var next = Math.max(0, timer) + Math.max(0, dt);
  var x = cell.x;
  var y = cell.y;
  var stepped = false;
  var moved = false;
  var blocked = false;
  var hazard = false;
  if (dx !== 0 || dy !== 0) {
    var guard = 0;
    while (next >= interval - 1e-9 && guard < 8) {
      next -= interval;
      stepped = true;
      guard += 1;
      var tx = x + dx;
      var ty = y + dy;
      if (tkIsoSolid(iso, tx, ty)) {
        blocked = true;
        next = Math.min(next, interval);
        break;
      }
      x = tx;
      y = ty;
      moved = true;
      if (tkIsoHazardAt(iso, x, y)) hazard = true;
    }
  } else {
    next = Math.min(next, interval);
  }
  return {
    x: x, y: y, timer: next, stepped: stepped, moved: moved,
    blocked: blocked, hazard: hazard, dx: dx, dy: dy
  };
}

function tkTimelineEase(easing, p) {
  var t = Math.min(1, Math.max(0, isFinite(p) ? p : 0));
  if (easing === "linear") return t;
  if (easing === "ease-in") return t * t;
  if (easing === "ease-out") return 1 - (1 - t) * (1 - t);
  if (easing === "ease-in-out") return t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t);
  if (easing === "back") {
    var c1 = 1.70158, c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  }
  if (easing === "bounce") {
    var n1 = 7.5625, d1 = 2.75, u;
    if (t < 1 / d1) return n1 * t * t;
    if (t < 2 / d1) { u = t - 1.5 / d1; return n1 * u * u + 0.75; }
    if (t < 2.5 / d1) { u = t - 2.25 / d1; return n1 * u * u + 0.9375; }
    u = t - 2.625 / d1; return n1 * u * u + 0.984375;
  }
  if (easing === "elastic") {
    if (t === 0 || t === 1) return t;
    var c4 = (2 * Math.PI) / 3;
    return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c4) + 1;
  }
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}
function tkTimelineVector(direction) {
  if (direction === "right") return { x: 1, y: 0 };
  if (direction === "up") return { x: 0, y: -1 };
  if (direction === "down") return { x: 0, y: 1 };
  return { x: -1, y: 0 };
}
/* Trayectoria «path»: misma geometría lineal que pathPointAt (TS). */
function tkTimelinePath(fx, t) {
  var pts = fx.pts;
  var v = tkTimelineVector(fx.direction);
  var d = fx.distance || 0;
  if (!pts || pts.length < 2) return { x: v.x * d, y: v.y * d };
  if (t === 1) {
    var last = pts[pts.length - 1];
    return { x: last[0], y: last[1] };
  }
  var xs = [0], ys = [0], i;
  for (i = 0; i < pts.length; i++) { xs.push(pts[i][0]); ys.push(pts[i][1]); }
  var legs = xs.length - 1;
  var scaled = t * legs;
  var leg = Math.min(legs - 1, Math.floor(scaled));
  var local = scaled - leg;
  return {
    x: xs[leg] + (xs[leg + 1] - xs[leg]) * local,
    y: ys[leg] + (ys[leg + 1] - ys[leg]) * local
  };
}
function tkTimelineFrame(fx, progress) {
  var t = Math.min(1, Math.max(0, isFinite(progress) ? progress : 0));
  var f = { o: 1, x: 0, y: 0, s: 1, r: 0, b: 1, w: 100 };
  var v = tkTimelineVector(fx.direction);
  var d = fx.distance || 0;
  var rem = 1 - t;
  var pi = Math.PI;
  var kind = fx.effect;
  if (kind === "fade-in") f.o = t;
  else if (kind === "fly-in") { f.o = t; f.x = v.x * d * rem; f.y = v.y * d * rem; }
  else if (kind === "zoom-in") { f.o = t; f.s = 0.6 + 0.4 * t; }
  else if (kind === "wipe-in") f.w = t * 100;
  else if (kind === "drop-in") { f.o = t; f.y = -18 * rem; }
  else if (kind === "scene-fade") f.o = t;
  else if (kind === "scene-curtain") f.w = t * 100;
  else if (kind === "scene-slide") { var ts = Math.max(120, d); f.x = v.x * ts * rem; f.y = v.y * ts * rem; }
  else if (kind === "scene-zoom") { f.o = t; f.s = 1.6 - 0.6 * t; }
  else if (kind === "scene-wipe") { f.y = -Math.max(120, d) * rem; f.o = Math.min(1, t * 2); }
  else if (kind === "scene-black") f.b = t;
  else if (kind === "pulse") {
    f.s = 1 + 0.12 * Math.sin(t * pi * 2);
    f.b = 1 + 0.22 * Math.abs(Math.sin(t * pi * 2));
  }
  else if (kind === "spin") f.r = 360 * t;
  else if (kind === "shake") f.x = Math.sin(t * pi * 8) * 8 * rem;
  else if (kind === "flash") f.b = 1 + 0.8 * Math.abs(Math.sin(t * pi * 4)) * rem;
  else if (kind === "bob") f.y = -12 * Math.sin(t * pi);
  else if (kind === "wobble") f.r = Math.sin(t * pi * 5) * 10 * rem;
  else if (kind === "teeter") f.r = Math.sin(t * pi * 3) * 16 * rem;
  else if (kind === "swing") f.r = Math.sin(t * pi * 4) * 20 * rem;
  else if (kind === "grow-shrink") f.s = 1 + 0.4 * Math.sin(t * pi);
  else if (kind === "glow") f.b = 1 + 0.55 * Math.sin(t * pi);
  else if (kind === "float") { f.y = -16 * Math.sin(t * pi); f.x = 6 * Math.sin(t * pi * 2); }
  else if (kind === "spin-out") f.r = 720 * t * rem;
  else if (kind === "fade-spin") { f.r = 360 * t; f.o = 1 - 0.6 * Math.sin(t * pi); }
  else if (kind === "fade-out") f.o = rem;
  else if (kind === "fly-out") { f.o = rem; f.x = v.x * d * t; f.y = v.y * d * t; }
  else if (kind === "zoom-out") { f.o = rem; f.s = 1 - 0.4 * t; }
  else if (kind === "wipe-out") f.w = 100 - t * 100;
  else if (kind === "move") { f.x = v.x * d * t; f.y = v.y * d * t; }
  else if (kind === "arc") { f.x = d * t; f.y = -Math.sin(pi * t) * Math.min(60, d * 0.6); }
  else if (kind === "path") { var pp = tkTimelinePath(fx, t); f.x = pp.x; f.y = pp.y; }
  else if (kind === "orbit") { f.x = d * Math.sin(t * pi * 2); f.y = -d * (1 - Math.cos(t * pi * 2)); }
  else if (kind === "zigzag") {
    var za = Math.abs(Math.sin(t * pi * 4)) * Math.min(30, d * 0.4);
    f.x = v.x * d * t - v.y * za; f.y = v.y * d * t + v.x * za;
  }
  else if (kind === "steps") {
    var n = 4, st = Math.min(n, Math.floor(t * n)), lc = t * n - st;
    var travel = d * (st + lc) / n, rise = d * 0.25 * st;
    f.x = v.x * travel - v.y * rise; f.y = v.y * travel + v.x * rise;
  }
  else if (kind === "serpentine") {
    var sa = Math.sin(t * pi * 2) * Math.min(40, d * 0.45);
    f.x = v.x * d * t - v.y * sa; f.y = v.y * d * t + v.x * sa;
  }
  else if (kind === "drift") {
    var da = Math.sin(t * pi * 3) * Math.min(14, d * 0.2);
    f.x = v.x * d * t - v.y * da; f.y = v.y * d * t + v.x * da - Math.sin(pi * t) * Math.min(22, d * 0.35);
  }
  return f;
}
function tkTimelineTotal(fx) {
  var plays = (fx.repeat === 0 || fx.repeat === -1) ? 1 : fx.repeat;
  return fx.durationMs * plays;
}
function tkTimelineFrameAt(fx, elapsed) {
  var ms = isFinite(elapsed) ? Math.max(0, elapsed) : 0;
  var total = tkTimelineTotal(fx);
  if (fx.repeat !== 0 && fx.repeat !== -1 && ms >= total) return tkTimelineFrame(fx, 1);
  var cycle = Math.max(1, fx.durationMs);
  var local = ((ms % cycle) + cycle) % cycle;
  return tkTimelineFrame(fx, tkTimelineEase(fx.easing, local / cycle));
}
function tkTimelineCombine(frames) {
  var out = { o: 1, x: 0, y: 0, s: 1, r: 0, b: 1, w: 100 };
  for (var i = 0; i < frames.length; i++) {
    var f = frames[i];
    out.o *= f.o; out.x += f.x; out.y += f.y; out.s *= f.s; out.r += f.r;
    out.b = Math.max(out.b, f.b); out.w = Math.min(out.w, f.w);
  }
  return out;
}
function tkTimelinePrepare(spec, events) {
  var layers = [];
  if (!spec || !spec.layers) return layers;
  events = events || {};
  for (var li = 0; li < spec.layers.length; li++) {
    var flat = [];
    var tracks = spec.layers[li] || [];
    for (var ti = 0; ti < tracks.length; ti++) {
      var fxList = tracks[ti].effects || [];
      for (var ei = 0; ei < fxList.length; ei++) {
        var fx = fxList[ei];
        fx.target = tracks[ti].target;
        flat.push(fx);
      }
    }
    flat.sort(function (a, b) { return a.order - b.order; });
    var entries = [];
    var prevByTarget = {};
    for (var fi = 0; fi < flat.length; fi++) {
      var effect = flat[fi];
      var prev = prevByTarget[effect.target] || null;
      var base = 0;
      var blocked = null;
      if (effect.start === "with-previous") {
        base = prev ? prev.start : 0;
        if (base === null) blocked = prev ? prev.blocked : null;
      } else if (effect.start === "after-previous") {
        base = prev ? prev.end : 0;
        if (base === null) blocked = prev ? prev.blocked : null;
      } else if (effect.start === "on-event") {
        var key = effect.trigger;
        base = key === "scene-start" ? 0 : (events[key] != null ? events[key] : null);
        if (base === null) blocked = key;
      }
      var pending = base === null;
      var entry = {
        fx: effect, target: effect.target, phase: effect.phase,
        start: pending ? null : base + (effect.delayMs || 0),
        end: null, pending: pending, blocked: blocked
      };
      if (entry.start !== null) entry.end = entry.start + tkTimelineTotal(effect);
      entries.push(entry);
      prevByTarget[effect.target] = entry;
    }
    layers.push({ entries: entries });
  }
  return layers;
}
function tkTimelineTargetFrame(prepared, target, elapsedMs) {
  var elapsed = isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  var frames = [];
  for (var li = 0; li < prepared.length; li++) {
    var entries = prepared[li].entries;
    var own = [];
    for (var i = 0; i < entries.length; i++) {
      if (entries[i].target === target || entries[i].target === "@scene") own.push(entries[i]);
    }
    if (!own.length) continue;
    var started = 0;
    for (var j = 0; j < own.length; j++) {
      if (own[j].start !== null && elapsed >= own[j].start) {
        started++;
        frames.push(tkTimelineFrameAt(own[j].fx, elapsed - own[j].start));
      }
    }
    if (!started) {
      for (var k = 0; k < own.length; k++) {
        if (own[k].phase === "entrance") { frames.push(tkTimelineFrame(own[k].fx, 0)); break; }
      }
    }
  }
  return frames.length ? tkTimelineCombine(frames) : null;
}
function tkTimelineIdentity(frame) {
  return !frame || (frame.o === 1 && frame.x === 0 && frame.y === 0 &&
    frame.s === 1 && frame.r === 0 && frame.b === 1 && frame.w === 100);
}

  /* ---- Diálogo (espejo de src/lib/dialogEngine.ts) ---- */
  var TK_DLG_MAX_LINES = 60;
  var TK_DLG_MAX_CHOICES = 8;
  var TK_DLG_CLOSED = { phase: "closed", script: null, line: 0, choice: 0 };

  function tkDlgStr(props, key) {
    var value = props ? props[key] : null;
    return typeof value === "string" ? value : "";
  }

  function tkDlgNormalizeKey(value) {
    if (typeof value !== "string") return null;
    if (value === " ") return "space";
    var raw = value.replace(/^\s+|\s+$/g, "").toLowerCase();
    if (!raw) return null;
    if (raw === "space" || raw === "spacebar") return "space";
    if (raw === "enter" || raw === "return") return "enter";
    return /^[a-z0-9]$/.test(raw) ? raw : null;
  }

  function tkDlgLinesOf(value) {
    var raw = Object.prototype.toString.call(value) === "[object Array]"
      ? value
      : (typeof value === "string" && value.replace(/^\s+|\s+$/g, "") ? [value] : []);
    var lines = [];
    for (var i = 0; i < raw.length; i++) {
      if (typeof raw[i] !== "string") continue;
      var line = raw[i].replace(/^\s+|\s+$/g, "");
      if (!line) continue;
      lines.push(line);
      if (lines.length >= TK_DLG_MAX_LINES) break;
    }
    return lines;
  }

  function tkDlgChoicesOf(value) {
    if (Object.prototype.toString.call(value) !== "[object Array]") return [];
    var choices = [];
    for (var i = 0; i < value.length; i++) {
      var entry = value[i];
      if (!entry || typeof entry !== "object") continue;
      var text = typeof entry.text === "string" ? entry.text.replace(/^\s+|\s+$/g, "") : "";
      if (!text) continue;
      var goto = typeof entry.goto === "string" && entry.goto.replace(/^\s+|\s+$/g, "")
        ? entry.goto.replace(/^\s+|\s+$/g, "")
        : null;
      choices.push({ text: text, goto: goto });
      if (choices.length >= TK_DLG_MAX_CHOICES) break;
    }
    return choices;
  }

  /* Guión del elemento que habla: interactive/character con action "talk". */
  function tkDlgScriptOf(el) {
    if (!el || (el.type !== "interactive" && el.type !== "character")) return null;
    var props = el.properties || {};
    if (tkDlgStr(props, "action").replace(/^\s+|\s+$/g, "").toLowerCase() !== "talk") return null;
    var lines = tkDlgLinesOf(props.dialog);
    var choices = tkDlgChoicesOf(props.dialogChoices);
    if (!lines.length && !choices.length) return null;
    var key = tkDlgNormalizeKey(props.prompt) || tkDlgNormalizeKey(props.key) || "e";
    var name = typeof el.name === "string" ? el.name.replace(/^\s+|\s+$/g, "") : "";
    return {
      id: el.id,
      speaker: tkDlgStr(props, "speaker").replace(/^\s+|\s+$/g, "") || name,
      lines: lines,
      choices: choices,
      key: key
    };
  }

  function tkDlgOpen(script) {
    if (!script) return TK_DLG_CLOSED;
    if (!script.lines.length && !script.choices.length) return TK_DLG_CLOSED;
    if (!script.lines.length) return { phase: "choices", script: script, line: 0, choice: 0 };
    return { phase: "lines", script: script, line: 0, choice: 0 };
  }

  function tkDlgNotice(speaker, text) {
    var line = typeof text === "string" ? text.replace(/^\s+|\s+$/g, "") : "";
    if (!line) return TK_DLG_CLOSED;
    return tkDlgOpen({
      id: "",
      speaker: typeof speaker === "string" ? speaker.replace(/^\s+|\s+$/g, "") : "",
      lines: [line],
      choices: [],
      key: "e"
    });
  }

  function tkDlgIsOpen(state) {
    return !!state && state.phase !== "closed" && !!state.script;
  }

  function tkDlgLine(state) {
    if (!state || state.phase !== "lines" || !state.script) return null;
    var line = state.script.lines[state.line];
    return typeof line === "string" ? line : null;
  }

  function tkDlgChoices(state) {
    if (!state || state.phase !== "choices" || !state.script) return null;
    return state.script.choices;
  }

  function tkDlgSame(state) {
    return { state: state, changed: false, closed: false, chosen: null, goto: null };
  }

  function tkDlgClose() {
    return { state: TK_DLG_CLOSED, changed: true, closed: true, chosen: null, goto: null };
  }

  /* Reglas idénticas a applyDialogEvent del módulo TS. */
  function tkDlgEvent(state, event) {
    if (!tkDlgIsOpen(state) || !event) return tkDlgSame(state || TK_DLG_CLOSED);
    var script = state.script;
    if (event.kind === "close") return tkDlgClose();
    if (state.phase === "lines") {
      if (event.kind !== "advance") return tkDlgSame(state);
      if (state.line < script.lines.length - 1) {
        return {
          state: { phase: "lines", script: script, line: state.line + 1, choice: 0 },
          changed: true, closed: false, chosen: null, goto: null
        };
      }
      if (script.choices.length > 0) {
        return {
          state: { phase: "choices", script: script, line: state.line, choice: 0 },
          changed: true, closed: false, chosen: null, goto: null
        };
      }
      return tkDlgClose();
    }
    var choices = script.choices;
    if (event.kind === "move") {
      if (choices.length <= 1) return tkDlgSame(state);
      var next = ((state.choice + event.delta) % choices.length + choices.length) % choices.length;
      if (next === state.choice) return tkDlgSame(state);
      return {
        state: { phase: "choices", script: script, line: state.line, choice: next },
        changed: true, closed: false, chosen: null, goto: null
      };
    }
    if (event.kind === "advance" || event.kind === "select") {
      var index = event.kind === "select"
        ? Math.max(0, Math.min(choices.length - 1, Math.floor(event.index)))
        : state.choice;
      var chosen = choices[index] || null;
      return {
        state: TK_DLG_CLOSED, changed: true, closed: true,
        chosen: chosen, goto: chosen && chosen.goto ? chosen.goto : null
      };
    }
    return tkDlgSame(state);
  }

  /* Tecla cruda → evento del cuadro; null si la tecla no es del diálogo. */
  function tkDlgKey(state, rawKey) {
    if (!tkDlgIsOpen(state) || typeof rawKey !== "string" || !rawKey) return null;
    /* Sin recorte para la barra espaciadora: e.key === " " es un espacio. */
    var raw = rawKey.toLowerCase();
    if (raw === "escape" || raw === "esc") return { kind: "close" };
    if (raw === "enter" || raw === " " || raw === "space" || raw === "spacebar" ||
        raw === "e" || raw.replace(/^\s+|\s+$/g, "") === state.script.key) {
      return { kind: "advance" };
    }
    var key = raw.replace(/^\s+|\s+$/g, "");
    if (state.phase === "choices") {
      if (key === "arrowup" || key === "w") return { kind: "move", delta: -1 };
      if (key === "arrowdown" || key === "s") return { kind: "move", delta: 1 };
    }
    return null;
  }

  /* ---- Inventario (espejo de src/lib/inventoryRules.ts) ---- */
  function tkInvEmpty() { return { items: [] }; }

  function tkInvKeeps(props) {
    if (!props) return false;
    if (props.keep === true) return true;
    return typeof props.keep === "string" &&
      props.keep.replace(/^\s+|\s+$/g, "").toLowerCase() === "true";
  }

  function tkInvRefOf(el) {
    var own = tkDlgStr(el.properties || {}, "ref").replace(/^\s+|\s+$/g, "");
    return own || el.id;
  }

  function tkInvItemOf(el, points) {
    var value = typeof points === "number" && isFinite(points) ? points : 0;
    return {
      id: el.id,
      ref: tkInvRefOf(el),
      name: typeof el.name === "string" ? el.name.replace(/^\s+|\s+$/g, "") : "",
      src: tkDlgStr(el.properties || {}, "src").replace(/^\s+|\s+$/g, ""),
      points: Math.max(0, Math.round(value))
    };
  }

  function tkInvMatches(item, ref) {
    var wanted = typeof ref === "string" ? ref.replace(/^\s+|\s+$/g, "") : "";
    if (!wanted) return false;
    if (item.id === wanted || item.ref === wanted || item.name === wanted) return true;
    var lower = wanted.toLowerCase();
    return item.id.toLowerCase() === lower ||
      item.ref.toLowerCase() === lower ||
      item.name.toLowerCase() === lower;
  }

  function tkInvAdd(inv, item) {
    var base = inv && inv.items ? inv : tkInvEmpty();
    for (var i = 0; i < base.items.length; i++) {
      if (base.items[i].ref === item.ref || base.items[i].id === item.id) return base;
    }
    return { items: base.items.concat([item]) };
  }

  function tkInvHas(inv, ref) {
    if (!inv || !inv.items) return false;
    for (var i = 0; i < inv.items.length; i++) if (tkInvMatches(inv.items[i], ref)) return true;
    return false;
  }

  function tkInvItem(inv, ref) {
    if (!inv || !inv.items) return null;
    for (var i = 0; i < inv.items.length; i++) if (tkInvMatches(inv.items[i], ref)) return inv.items[i];
    return null;
  }

  function tkInvRequires(props) {
    var raw = props && typeof props.requiresItem === "string"
      ? props.requiresItem.replace(/^\s+|\s+$/g, "")
      : "";
    return raw || null;
  }

  function tkInvRequiredName(ref, candidates) {
    var wanted = typeof ref === "string" ? ref.replace(/^\s+|\s+$/g, "") : "";
    var list = candidates || [];
    for (var i = 0; i < list.length; i++) {
      var candidate = list[i] || {};
      var candRef = typeof candidate.ref === "string" ? candidate.ref : "";
      if (candidate.id === wanted || candRef === wanted || candidate.name === wanted) {
        return String(candidate.name || "").replace(/^\s+|\s+$/g, "") || wanted;
      }
      var lower = wanted.toLowerCase();
      if (candidate.id.toLowerCase() === lower || candRef.toLowerCase() === lower ||
          String(candidate.name || "").toLowerCase() === lower) {
        return String(candidate.name || "").replace(/^\s+|\s+$/g, "") || wanted;
      }
    }
    return wanted;
  }

  function tkInvMissingNotice(props, ref, candidates, es) {
    var own = tkDlgStr(props || {}, "text").replace(/^\s+|\s+$/g, "");
    if (own) return own;
    var name = tkInvRequiredName(ref, candidates);
    return es ? "Necesitas: " + name : "You need: " + name;
  }

  /* Foto plana del inventario para la sesión (espejo de inventorySnapshot). */
  function tkInvSnapshot(inv) {
    var items = inv && inv.items ? inv.items : [];
    var out = [];
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      out.push({ id: item.id, ref: item.ref, name: item.name, src: item.src, points: item.points });
    }
    return out;
  }

  /* Inventario reconstruido desde una foto de sesión (espejo de
   * inventoryFromSnapshot): tolerante a basura y sin duplicados por ref/id. */
  function tkInvFromList(raw) {
    if (Object.prototype.toString.call(raw) !== "[object Array]") return tkInvEmpty();
    var items = [];
    for (var i = 0; i < raw.length; i++) {
      var entry = raw[i];
      if (!entry || typeof entry !== "object") continue;
      var id = typeof entry.id === "string" ? entry.id : "";
      var ref = typeof entry.ref === "string" && entry.ref.replace(/^\s+|\s+$/g, "")
        ? entry.ref.replace(/^\s+|\s+$/g, "")
        : id;
      if (!id && !ref) continue;
      var dup = false;
      for (var j = 0; j < items.length; j++) {
        if ((ref && items[j].ref === ref) || (id && items[j].id === id)) { dup = true; break; }
      }
      if (dup) continue;
      var points = typeof entry.points === "number" && isFinite(entry.points)
        ? Math.max(0, Math.round(entry.points))
        : 0;
      items.push({
        id: id,
        ref: ref,
        name: typeof entry.name === "string" ? entry.name : "",
        src: typeof entry.src === "string" ? entry.src : "",
        points: points
      });
    }
    return { items: items };
  }

  /* Ítems visibles en el HUD inventory (espejo de inventoryHudItems): los
   * primeros N según los slots declarados por el panel (1..24). */
  function tkInvHudItems(inv, slots) {
    var count = typeof slots === "number" && isFinite(slots) ? slots : 5;
    var visible = Math.max(1, Math.min(24, Math.round(count)));
    var items = inv && inv.items ? inv.items : [];
    return items.slice(0, visible);
  }

  /* ---- Minimapa (espejo de src/lib/minimapProjection.ts) ---- */
  var TK_MAP_COLORS = {
    player: "#4ade80", goal: "#facc15", pickup: "#22d3ee", enemy: "#f87171"
  };
  var TK_MAP_BG = "#0b1220";
  var TK_MAP_BORDER = "#334155";

  function tkMapPositive(value) {
    return typeof value === "number" && isFinite(value) && value > 0 ? value : 0;
  }

  function tkMapPoint(world, panel, wx, wy) {
    var worldW = tkMapPositive(world.w);
    var worldH = tkMapPositive(world.h);
    var rawX = typeof wx === "number" && isFinite(wx) ? wx : 0;
    var rawY = typeof wy === "number" && isFinite(wy) ? wy : 0;
    var nx = worldW > 0 ? Math.max(0, Math.min(1, rawX / worldW)) : 0;
    var ny = worldH > 0 ? Math.max(0, Math.min(1, rawY / worldH)) : 0;
    return {
      x: panel.x + nx * tkMapPositive(panel.w),
      y: panel.y + ny * tkMapPositive(panel.h)
    };
  }

  function tkMapRadius(panel) {
    var side = Math.min(tkMapPositive(panel.w), tkMapPositive(panel.h));
    return Math.max(1.5, Math.min(4, side / 30));
  }

  function tkMapInner(hudW, hudH) {
    var margin = Math.max(2, Math.min(8, Math.min(hudW, hudH) / 4));
    return {
      x: margin, y: margin,
      w: Math.max(1, hudW - margin * 2),
      h: Math.max(1, hudH - margin * 2)
    };
  }
(function () {
  "use strict";
  
  var RULE_SOUND_CUES = ["jump","land","fly","attack","shoot","hit","die","pickup","goal"];
  var RULE_VIDEO_OPS = ["play", "pause", "restart", "mute", "unmute", "seek"];
  function tkRuleNum(value) {
    return typeof value === "number" && isFinite(value) ? value : 0;
  }
  function tkRuleFlag(ctx, name) {
    if (!ctx || !ctx.flags) return 0;
    var value = ctx.flags[name];
    return typeof value === "number" && isFinite(value) ? value : 0;
  }
  function tkRuleVariable(ctx, name) {
    if (name === "score") return tkRuleNum(ctx && ctx.score);
    if (name === "lives") return tkRuleNum(ctx && ctx.lives);
    if (name === "taken" || name === "pickups") return tkRuleNum(ctx && ctx.taken);
    if (!ctx || !ctx.flags) return 0;
    var value = ctx.flags[name];
    if (typeof value === "string") return value;
    if (typeof value === "boolean") return value ? 1 : 0;
    return typeof value === "number" && isFinite(value) ? value : 0;
  }
  function tkRuleCompare(left, right, op) {
    if (typeof left === "number" && typeof right === "number") {
      if (op === "==") return left === right;
      if (op === "!=") return left !== right;
      if (op === ">") return left > right;
      if (op === ">=") return left >= right;
      if (op === "<") return left < right;
      return left <= right;
    }
    if (op === "==") return String(left) === String(right);
    if (op === "!=") return String(left) !== String(right);
    return false;
  }
  function tkRuleCondition(condition, ctx) {
    if (!condition) return false;
    if (condition.kind === "scene") {
      var raw = String(condition.value == null ? "" : condition.value);
      var clean = raw.charAt(0) === "@" ? raw.slice(1).trim() : raw.trim();
      var matches = clean.length > 0 && (clean === ctx.sceneId || clean === ctx.sceneName);
      return condition.op === "!=" ? !matches : matches;
    }
    var left = condition.kind === "lives" ? tkRuleNum(ctx.lives) : tkRuleVariable(ctx, condition.name);
    var right = condition.value;
    if (typeof right === "number") return tkRuleCompare(left, right, condition.op);
    return tkRuleCompare(String(left), String(right), condition.op);
  }
  function tkRuleEntityMatch(filter, entity) {
    if (!filter) return true;
    if (!entity) return false;
    function norm(value) {
      return String(value == null ? "" : value).trim().toLowerCase();
    }
    if (filter.id) {
      var wanted = norm(filter.id);
      if (norm(entity.id) !== wanted && norm(entity.blueprintId) !== wanted) return false;
    }
    if (filter.type && norm(filter.type) !== norm(entity.type)) return false;
    if (filter.role && norm(filter.role) !== norm(entity.role)) return false;
    if (filter.name && norm(filter.name) !== norm(entity.name)) return false;
    return true;
  }
  function tkRuleEventPayload(event) {
    var out = { kind: event.kind };
    if (event.elementId) out.elementId = event.elementId;
    if (event.entity) {
      out.entity = {
        id: event.entity.id,
        type: event.entity.type || "",
        role: event.entity.role || "",
        name: event.entity.name || "",
        blueprintId: event.entity.blueprintId || ""
      };
    }
    if (event.reason) out.reason = event.reason;
    if (event.flag) out.flag = { name: event.flag.name, from: event.flag.from, to: event.flag.to };
    if (event.signal) out.signal = event.signal;
    if (event.clip) out.clip = event.clip;
    if (event.key) out.key = event.key;
    return out;
  }
  function tkRuleEventMatch(rule, event) {
    if (!rule || !rule.event || !event) return false;
    if (rule.event.kind !== event.kind) return false;
    var kind = rule.event.kind;
    if (kind === "appear" || kind === "disappear") {
      return tkRuleEntityMatch(rule.event.filter, event.entity || null);
    }
    if (kind === "flag") {
      return !!(event.flag && rule.event.flag === event.flag.name);
    }
    if (kind === "signal") {
      return !!(event.signal && rule.event.signal === event.signal);
    }
    if (kind === "clipEnd") {
      if (!event.clip || (rule.event.clip || "") !== event.clip) return false;
      var target = String(rule.event.entity == null ? "" : rule.event.entity).trim().toLowerCase();
      if (!target) return true;
      var ids = [
        event.entity && event.entity.id,
        event.elementId,
        event.entity && event.entity.name
      ];
      for (var i = 0; i < ids.length; i++) {
        if (ids[i] && String(ids[i]).trim().toLowerCase() === target) return true;
      }
      return false;
    }
    if (kind !== "key") return true;
    var keyValue = String(event.key == null ? "" : event.key);
    var raw = (keyValue === " " ? "space" : keyValue.trim().toLowerCase());
    var pressed = raw === " " || raw === "space" || raw === "spacebar" ? "space"
      : raw === "enter" || raw === "return" ? "enter"
      : /^[a-z0-9]$/.test(raw) ? raw : null;
    return pressed != null && pressed === (rule.event.key || "e");
  }
  function tkRuleEmpty() {
    return {
      score: 0, lives: 0, message: null, nav: null,
      sound: null, animation: null, pause: null,
      visibility: null, moves: [], restart: false, exit: false, video: null, script: null,
      projectile: null, flags: [], signals: []
    };
  }
  function tkRuleApply(rules, event, ctx, fired) {
    var out = tkRuleEmpty();
    out.fired = [];
    if (!rules || !rules.length) return out;
    var seen = fired || {};
    for (var i = 0; i < rules.length; i++) {
      var rule = rules[i];
      if (!rule || rule.enabled === false) continue;
      if (!tkRuleEventMatch(rule, event)) continue;
      if (rule.once && seen[rule.id]) continue;
      var pass = true;
      var conditions = rule.conditions || [];
      for (var c = 0; c < conditions.length; c++) {
        if (!tkRuleCondition(conditions[c], ctx)) { pass = false; break; }
      }
      if (!pass) continue;
      out.fired.push(rule.id);
      var actions = rule.actions || [];
      for (var a = 0; a < actions.length; a++) {
        var action = actions[a];
        if (action.kind === "script" && action.code && action.enabled === true) {
          var scriptSelf = rule.owner || ctx.self || event.entity || null;
          var scriptOther = event.entity && (!scriptSelf || event.entity.id !== scriptSelf.id)
            ? event.entity
            : null;
          out.script = {
            code: action.code,
            event: tkRuleEventPayload(event),
            self: scriptSelf,
            other: scriptOther
          };
        } else {
          tkRuleAction(out, action);
        }
      }
    }
    return out;
  }
  /* Aplicador único de una acción ya normalizada. Espejo de
   * applyEventRuleAction: lo usan las reglas y las acciones que devuelve un
   * script, para que ambas vías produzcan el mismo desenlace. */
  function tkRuleAction(out, action) {
    if (!action) return;
    if (action.kind === "score") out.score += tkRuleNum(action.amount);
    else if (action.kind === "lives") out.lives += tkRuleNum(action.amount);
    else if (action.kind === "message") out.message = action.text || null;
    else if (action.kind === "goto" && action.target) {
      out.nav = { kind: "goto", target: action.target };
    } else if (action.kind === "back") {
      out.nav = { kind: "back" };
    } else if (action.kind === "sound" && action.cue) {
      out.sound = { target: action.target || null, cue: action.cue };
    } else if (action.kind === "animation" && action.clip) {
      out.animation = { target: action.target || null, clip: action.clip };
    } else if (action.kind === "projectile" && action.projectile) {
      out.projectile = {
        projectile: action.projectile,
        seconds: tkRuleNum(action.seconds)
      };
    } else if (action.kind === "visibility" && action.target) {
      out.visibility = { target: action.target, visible: action.visible !== false };
    } else if (action.kind === "move" && action.target) {
      out.moves.push({
        target: action.target,
        dx: tkRuleNum(action.dx),
        dy: tkRuleNum(action.dy)
      });
    } else if (action.kind === "restart") out.restart = true;
    else if (action.kind === "exit") out.exit = true;
    else if (action.kind === "video" && action.target) {
      out.video = { target: action.target, op: action.videoOp || "play" };
      if (action.seconds != null) out.video.seconds = tkRuleNum(action.seconds);
    }
    else if (action.kind === "flag" && action.flag && action.value != null) {
      out.flags.push({ name: action.flag, value: action.value });
    }
    else if (action.kind === "signal" && action.signal) {
      if (out.signals.indexOf(action.signal) < 0) out.signals.push(action.signal);
    }
    else if (action.kind === "pause") out.pause = true;
    else if (action.kind === "resume") out.pause = false;
  }
  /* Acciones cerradas de un script: mismo filtro y límites que
   * normalizeEventRuleScriptActions del estudio. Sin script anidado. */
  function tkRuleScriptAction(raw) {
    if (!raw || typeof raw !== "object") return null;
    var kind = String(raw.kind == null ? "" : raw.kind).trim().toLowerCase();
    var action = null;
    if (kind === "score" || kind === "lives") {
      var amount = typeof raw.amount === "number" && isFinite(raw.amount) ? Math.round(raw.amount) : null;
      if (amount != null) {
        var lo = kind === "score" ? -10000 : -9;
        var hi = kind === "score" ? 10000 : 9;
        amount = Math.max(lo, Math.min(hi, amount));
        if (amount !== 0) action = { kind: kind, amount: amount };
      }
    } else if (kind === "message") {
      var text = String(raw.text == null ? "" : raw.text).trim().slice(0, 160);
      if (text) action = { kind: kind, text: text };
    } else if (kind === "goto") {
      var target = String(raw.target == null ? "" : raw.target).trim().slice(0, 120);
      if (target) action = { kind: kind, target: target };
    } else if (kind === "sound") {
      var cue = String(raw.cue == null ? "" : raw.cue).trim().toLowerCase();
      if (RULE_SOUND_CUES.indexOf(cue) >= 0) {
        action = { kind: kind, cue: cue };
        var soundTarget = String(raw.target == null ? "" : raw.target).trim().slice(0, 120);
        if (soundTarget) action.target = soundTarget;
      }
    } else if (kind === "animation") {
      var clip = String(raw.clip == null ? "" : raw.clip).trim().slice(0, 48);
      if (clip) {
        action = { kind: kind, clip: clip };
        var animTarget = String(raw.target == null ? "" : raw.target).trim().slice(0, 120);
        if (animTarget) action.target = animTarget;
      }
    } else if (kind === "projectile") {
      var projectile = String(raw.projectile == null ? "" : raw.projectile).trim().slice(0, 64);
      if (projectile) {
        var seconds = typeof raw.seconds === "number" && isFinite(raw.seconds) ? raw.seconds : 0;
        seconds = Math.max(0, Math.min(3600, seconds));
        action = { kind: kind, projectile: projectile, seconds: Math.round(seconds * 100) / 100 };
      }
    } else if (kind === "visibility") {
      var visTarget = String(raw.target == null ? "" : raw.target).trim().slice(0, 120);
      if (visTarget) action = { kind: kind, target: visTarget, visible: raw.visible !== false };
    } else if (kind === "move") {
      var moveTarget = String(raw.target == null ? "" : raw.target).trim().slice(0, 120);
      var dx = typeof raw.dx === "number" && isFinite(raw.dx)
        ? Math.round(Math.max(-2000, Math.min(2000, raw.dx)))
        : null;
      var dy = typeof raw.dy === "number" && isFinite(raw.dy)
        ? Math.round(Math.max(-2000, Math.min(2000, raw.dy)))
        : null;
      if (moveTarget && (dx != null || dy != null)) {
        var moveX = dx == null ? 0 : dx;
        var moveY = dy == null ? 0 : dy;
        if (moveX !== 0 || moveY !== 0) {
          action = { kind: kind, target: moveTarget, dx: moveX, dy: moveY };
        }
      }
    } else if (kind === "restart" || kind === "back" ||
               kind === "pause" || kind === "resume" || kind === "exit") {
      action = { kind: kind };
    } else if (kind === "video") {
      var videoTarget = String(raw.target == null ? "" : raw.target).trim().slice(0, 120);
      var op = String(raw.videoOp == null ? "play" : raw.videoOp).trim().toLowerCase();
      if (videoTarget && RULE_VIDEO_OPS.indexOf(op) >= 0) {
        action = { kind: kind, target: videoTarget, videoOp: op };
        if (op === "seek") {
          if (typeof raw.seconds === "number" && isFinite(raw.seconds) && raw.seconds >= 0) {
            action.seconds = Math.min(86400, raw.seconds);
          } else {
            action = null;
          }
        }
      }
    } else if (kind === "flag") {
      var flagName = String(raw.flag == null ? "" : raw.flag).trim().slice(0, 40);
      var flagValue = raw.value;
      var flagOk = typeof flagValue === "boolean" ||
        (typeof flagValue === "number" && isFinite(flagValue)) ||
        (typeof flagValue === "string" && flagValue.trim().length > 0);
      if (flagName && flagOk) {
        action = {
          kind: kind,
          flag: flagName,
          value: typeof flagValue === "string" ? flagValue.trim().slice(0, 80) : flagValue
        };
      }
    } else if (kind === "signal") {
      var signalName = String(raw.signal == null ? "" : raw.signal).trim().slice(0, 40);
      if (signalName) action = { kind: kind, signal: signalName };
    }
    return action;
  }
  function tkRuleScriptActions(list) {
    var out = [];
    if (!list || typeof list.length !== "number") return out;
    var seen = {};
    for (var i = 0; i < list.length && out.length < 8; i++) {
      var action = tkRuleScriptAction(list[i]);
      if (!action) continue;
      var key = JSON.stringify(action);
      if (seen[key]) continue;
      seen[key] = true;
      out.push(action);
    }
    return out;
  }
  function tkRuleScriptResult(value) {
    if (value === null || value === undefined) {
      return { score: 0, lives: 0, message: null, actions: [] };
    }
    if (typeof value !== "object" || value instanceof Array) return null;
    var score = typeof value.score === "number" && isFinite(value.score) ? Math.round(value.score) : 0;
    var lives = typeof value.lives === "number" && isFinite(value.lives) ? Math.round(value.lives) : 0;
    var message = typeof value.message === "string" ? value.message.slice(0, 160) : null;
    return {
      score: Math.max(-10000, Math.min(10000, score)),
      lives: Math.max(-9, Math.min(9, lives)),
      message: message || null,
      actions: tkRuleScriptActions(value.actions)
    };
  }
  function tkRuleScriptOutcome(value) {
    var result = tkRuleScriptResult(value);
    var out = tkRuleEmpty();
    if (!result) return out;
    out.score = result.score;
    out.lives = result.lives;
    out.message = result.message;
    for (var i = 0; i < result.actions.length; i++) tkRuleAction(out, result.actions[i]);
    return out;
  }
  function tkRuleTimers(rules, elapsed, last, fired) {
    var due = [];
    var seen = fired || {};
    var state = last || {};
    if (!rules || !rules.length) return due;
    for (var i = 0; i < rules.length; i++) {
      var rule = rules[i];
      if (!rule || rule.enabled === false || !rule.event || rule.event.kind !== "timer") continue;
      if (rule.once && seen[rule.id]) continue;
      var seconds = tkRuleNum(rule.event.seconds) || 5;
      var prev = state[rule.id];
      var fire = prev == null
        ? elapsed >= seconds
        : rule.event.repeat === true && elapsed >= prev + seconds;
      if (!fire) continue;
      state[rule.id] = elapsed;
      due.push(rule);
    }
    return due;
  }
  /* Espejo de zoneOverlapEvents (lib/eventRules.ts): flancos enter/exit y
   * cadencia de inside (1 s por zona). Los runtimes generados lo usan tal
   * cual; la sonda compara ambos con la misma secuencia. */
  function tkZoneEvents(prev, next, elapsed, lastInside) {
    var events = [];
    var last = lastInside == null ? null : lastInside;
    if (next && !prev) {
      events.push("enter");
      last = elapsed;
    } else if (!next && prev) {
      events.push("exit");
      last = null;
    }
    if (next) {
      if (last == null) last = elapsed;
      else if (elapsed >= last + 1) {
        events.push("inside");
        last = elapsed;
      }
    }
    return { events: events, lastInside: last };
  }

  var game = window.__TROPIKAL_GAME || null;
  var scenes = game && game.scenes ? game.scenes : null;
  var spec = window.__TROPIKAL_SPEC || (scenes && scenes[game.start]) || null;
  if (!spec) return;
  var ui = spec.ui;
  /* Modo tablero de rejilla: no hay jugador, spawn ni motor Phaser. Todo el
   * resto del runtime (reglas, física, HUD de actores) no se monta. */
  if (spec.grid && typeof window.__tkGridBoot === "function") {
    window.__tkGridBoot(spec);
    return;
  }
  /* Presets de calidad y textos del panel: inyectados desde src/lib/quality.ts
   * al compilar el HTML. El runtime no duplica la tabla ni los textos. */
  var QUALITY = {"caps":{"high":{"level":"high","antialias":true,"pixelArt":false,"roundPixels":false,"particleCap":240,"lightCap":8,"effects":"full","maxFps":0,"shadows":true},"medium":{"level":"medium","antialias":true,"pixelArt":false,"roundPixels":true,"particleCap":140,"lightCap":4,"effects":"reduced","maxFps":60,"shadows":false},"low":{"level":"low","antialias":false,"pixelArt":true,"roundPixels":true,"particleCap":60,"lightCap":2,"effects":"minimal","maxFps":30,"shadows":false}},"menu":{"es":{"options":[{"value":"auto","label":"Auto","description":"Elige sola según el equipo.","selected":true},{"value":"high","label":"Alto","description":"Todo el detalle y los efectos. Para equipos potentes.","selected":false},{"value":"medium","label":"Medio","description":"Equilibrio entre detalle y fluidez. Funciona en casi cualquier equipo.","selected":false},{"value":"low","label":"Bajo","description":"Lo esencial para que corra fluido en equipos modestos.","selected":false}],"autoResolved":{"high":"Elige sola según el equipo (ahora: Alto).","medium":"Elige sola según el equipo (ahora: Medio).","low":"Elige sola según el equipo (ahora: Bajo)."}},"en":{"options":[{"value":"auto","label":"Auto","description":"Picks for you based on this device.","selected":true},{"value":"high","label":"High","description":"Full detail and effects. For powerful devices.","selected":false},{"value":"medium","label":"Medium","description":"Balance between detail and smoothness. Works on most devices.","selected":false},{"value":"low","label":"Low","description":"Just enough to stay smooth on modest devices.","selected":false}],"autoResolved":{"high":"Picks for you based on this device (now: High).","medium":"Picks for you based on this device (now: Medium).","low":"Picks for you based on this device (now: Low)."}}},"text":{"es":{"title":"Calidad","restart":"Se aplica al reiniciar","live":"Límite de FPS aplicado al instante"},"en":{"title":"Quality","restart":"Applies on restart","live":"FPS limit applied instantly"}},"storageKey":"tropikal.quality.v1","targetFps":60};
  /* Videos locales del juego: bytes ya resueltos (data URI o media/ del ZIP),
   * nunca una URL de red. */
  var media = game && game.media ? game.media : {};
  /* #38 — reglas visuales: alias de escenas y memoria de disparos. Se
   * reinician en cada create (visita) y nunca escriben en el proyecto. */
  var sceneAliases = game && game.aliases ? game.aliases : {};
  var ruleFired = {};
  var ruleTimers = {};
  var ruleEndFired = false;
  var ruleDieFired = false;
  var ruleStartFired = false;
  /* Cola determinista de sucesos: reglas de escena primero, luego objetos,
   * tope por fotograma y profundidad de señales acotada (anti-recursión). */
  var RULE_EVENT_BUDGET = 64;
  var RULE_SIGNAL_DEPTH = 8;
  var RULE_EVENT_LOG_MAX = 50;
  var ruleQueue = [];
  var ruleFlushing = false;
  var ruleDepth = 0;
  var ruleFrameEvents = 0;
  /* Secuencia por entidad: una animación nueva cancela el aviso clipEnd anterior. */
  var ruleClipSeq = {};
  /* Sandbox del código opcional: mismo worker y mismos límites que Probar. */
  var RULE_SANDBOX_SOURCE = "\nself.onmessage = function (event) {\n  var data = event.data || {};\n  var names = [\n    \"fetch\", \"XMLHttpRequest\", \"WebSocket\", \"EventSource\", \"importScripts\",\n    \"Worker\", \"SharedWorker\", \"indexedDB\", \"caches\", \"BroadcastChannel\",\n    \"navigator\", \"location\"\n  ];\n  for (var i = 0; i < names.length; i++) {\n    try { self[names[i]] = undefined; } catch (e) {}\n    try { delete self[names[i]]; } catch (e) {}\n  }\n  try {\n    var fn = new Function(\"ctx\", '\"use strict\";' + String(data.code || \"\"));\n    var value = fn(data.ctx || {});\n    self.postMessage({ ok: true, value: value === undefined ? null : value });\n  } catch (err) {\n    self.postMessage({ ok: false, error: String((err && err.message) || err).slice(0, 160) });\n  }\n};\n";
  /* Bindings de lectura compartidos con Probar: la MISMA constante de
   * lib/codeNames.ts compila el cuerpo con objeto/escena/variables. */
  var RULE_BINDINGS_RUNTIME = "\nfunction tkScriptFreezeBinding(value) {\n  if (!value || typeof value !== \"object\") return value;\n  var copy = {};\n  for (var key in value) {\n    if (Object.prototype.hasOwnProperty.call(value, key)) copy[key] = value[key];\n  }\n  try { Object.freeze(copy); } catch (error) {}\n  return copy;\n}\nfunction tkScriptScope(bindings) {\n  var scope = {};\n  var variables = bindings && bindings.variables ? bindings.variables : {};\n  for (var name in variables) {\n    if (!Object.prototype.hasOwnProperty.call(variables, name)) continue;\n    scope[name] = tkScriptFreezeBinding(variables[name]);\n  }\n  scope.objeto = bindings && bindings.objeto ? tkScriptFreezeBinding(bindings.objeto) : null;\n  scope.escena = tkScriptFreezeBinding(bindings && bindings.escena ? bindings.escena : { nombre: \"\" });\n  return scope;\n}\nfunction tkScriptRun(code, ctx, bindings) {\n  var scope = tkScriptScope(bindings);\n  var names = [\"ctx\"];\n  var values = [ctx];\n  for (var name in scope) {\n    if (!Object.prototype.hasOwnProperty.call(scope, name)) continue;\n    if (name === \"ctx\" || names.indexOf(name) >= 0) continue;\n    if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)) continue;\n    names.push(name);\n    values.push(scope[name]);\n  }\n  var body = '\"use strict\";\\n' + String(code == null ? \"\" : code);\n  var fn = Function.apply(null, names.concat([body]));\n  return fn.apply(null, values);\n}\n";
  var RULE_SCRIPT_TIMEOUT = 250;
  /* #198/#203 — Perfil cenital con los números de engine2d/topdown.ts. */
  var TD = spec.topdown || null;
  /* Modo táctico isométrico: rejilla de celdas con la que el jugador se mueve
   * sin gravedad ni salto (mismo contrato que Probar). */
  var ISO = spec.iso || null;
  var TD_FIXED = 0.016666666666666666;
  var TD_MAX_DT = 0.25;
  var TD_EPS = 1e-9;
  /* Ventana visible del clip de ataque (jugador y enemigos), igual que Probar. */
  var ATTACK_ANIM_SECONDS = 0.28;
  var sceneItem = document.getElementById("tk-nav");
  var playSceneRef = null;
  /* Sonda de paralaje (sólo lectura; no cambia la API pública): devuelve la
   * cámara visible y las capas con factor, incluido el scroll factor real y
   * la posición del mosaico en el último fotograma. */
  window.__playParallax = function () {
    var scene = playSceneRef;
    if (!scene) return null;
    var current = window.__TROPIKAL_SPEC || spec;
    var backgrounds = current && current.backgrounds ? current.backgrounds : [];
    var layers = [];
    for (var i = 0; i < backgrounds.length; i++) {
      var bg = backgrounds[i];
      if (typeof bg.parallax !== "number") continue;
      var sprite = scene.ruleSprites ? scene.ruleSprites[bg.id] : null;
      layers.push({
        id: bg.id,
        factor: bg.parallax,
        tile: bg.tile === true,
        path: bg.path ? true : false,
        scrollFactorX: sprite && typeof sprite.scrollFactorX === "number" ? sprite.scrollFactorX : null,
        scrollFactorY: sprite && typeof sprite.scrollFactorY === "number" ? sprite.scrollFactorY : null,
        tilePositionX: sprite && typeof sprite.tilePositionX === "number" ? sprite.tilePositionX : null,
        tilePositionY: sprite && typeof sprite.tilePositionY === "number" ? sprite.tilePositionY : null
      });
    }
    return {
      camera: scene.cam ? { x: scene.cam.x, y: scene.cam.y } : null,
      tiles: (scene.parallaxTiles || []).length,
      layers: layers
    };
  };
  /* ---- Fondo vivo -------------------------------------------------------
   * El canvas del fondo lo pinta el runtime de lib/backgroundEffects.ts.
   * Aquí sólo se le habla: spec al cambiar de escena, cámara del juego y
   * eventos de daño/derrota/meta. postMessage a la propia ventana lo recibe
   * su listener; origin "*" es seguro porque el mensaje no lleva datos del
   * usuario y el receptor vuelve a validar la spec. */
  var backdropLastCamera = "";
  function backdropContainer() {
    return document.getElementById("tk-backdrop");
  }
  function backdropSpecOf(target) {
    var spec = target && target.backdropEffect ? target.backdropEffect : null;
    return spec && spec.layers && spec.layers.length ? spec : null;
  }
  function backdropPost(message) {
    var box = backdropContainer();
    if (!box) return;
    try { window.postMessage(message, "*"); } catch (err) { /* sin fondo montado */ }
  }
  function mountBackdrop(target) {
    var box = backdropContainer();
    if (!box) return;
    var spec = backdropSpecOf(target);
    box.hidden = !spec;
    backdropLastCamera = "";
    backdropPost({
      type: "tk-bg-spec",
      spec: spec || { version: 1, sky: null, layers: [] }
    });
  }
  function backdropCamera(x, y) {
    var box = backdropContainer();
    if (!box || box.hidden) return;
    var nx = Math.round((Number(x) || 0) * 10) / 10;
    var ny = Math.round((Number(y) || 0) * 10) / 10;
    var key = nx + "," + ny;
    if (key === backdropLastCamera) return;
    backdropLastCamera = key;
    backdropPost({ type: "tk-bg-camera", x: nx, y: ny });
  }
  function backdropEvent(name, value) {
    var box = backdropContainer();
    if (!box || box.hidden) return;
    backdropPost({ type: "tk-bg-event", name: name, value: value });
  }
  /* FPS del juego: siempre encendido en Probar, Vista previa y «Probar en
   * navegador»; en el juego publicado queda oculto salvo ?debug=1 o Shift+Z.
   * Mide el reloj real de Phaser, no el de la app. */
  var fpsEl = document.getElementById("tk-fps");
  var fpsOn = !!(game && game.fps) || /[?&]debug=1(?:&|$)/.test(location.search);
  var fpsShownAt = 0;
  if (fpsEl) {
    fpsEl.hidden = !fpsOn;
    fpsEl.textContent = fpsOn ? "— FPS" : "";
  }
  document.addEventListener("keydown", function (event) {
    if (event.repeat || !event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
    if (!event.key || event.key.toLowerCase() !== "z") return;
    var node = event.target && event.target.nodeType === 3 ? event.target.parentElement : event.target;
    if (node && (node.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].indexOf(node.tagName) >= 0)) return;
    event.preventDefault();
    fpsOn = !fpsOn;
    if (fpsEl) {
      fpsEl.hidden = !fpsOn;
      fpsEl.textContent = fpsOn ? "— FPS" : "";
    }
  }, true);
  /* Pantalla completa: tecla F y botón discreto en el pie. Esc la cierra el
   * propio navegador; el botón alterna y nunca deja la ventana atrapada. */
  var fsButton = document.getElementById("tk-fullscreen");
  function tkFullscreenSync() {
    if (!fsButton) return;
    var on = !!document.fullscreenElement;
    fsButton.textContent = on ? "⤡" : "⛶";
    fsButton.setAttribute("aria-pressed", on ? "true" : "false");
    var label = on ? fsButton.getAttribute("data-exit") : fsButton.getAttribute("data-enter");
    if (label) {
      fsButton.title = label;
      fsButton.setAttribute("aria-label", label);
    }
  }
  function tkPreviewFullscreen() {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ __tropikalPreviewFullscreen: true }, "*");
      }
    } catch (e) {}
  }
  /* En la vista previa del estudio el iframe no puede ir a pantalla completa:
   * el mensaje lo resuelve el anfitrión. El cargador web se marca con
   * __tropikalLoaderFrame y sí concede «fullscreen», así que ahí el iframe
   * pide la pantalla completa para sí mismo (publicado en la web). */
  var tkEmbedded = !!(window.parent && window.parent !== window);
  var tkLoaderFrame = !!window.__tropikalLoaderFrame;
  function tkToggleFullscreen() {
    if (tkEmbedded && !tkLoaderFrame) {
      tkPreviewFullscreen();
      return;
    }
    if (document.fullscreenElement) {
      if (document.exitFullscreen) document.exitFullscreen().catch(function () {});
      return;
    }
    var target = document.documentElement;
    if (target && target.requestFullscreen) {
      target.requestFullscreen().catch(function () { tkPreviewFullscreen(); });
    }
  }
  /* Pantalla completa por defecto: el navegador exige un gesto, así que al
   * primero del jugador (clic o tecla) se entra una sola vez. F y los
   * controles del pie quedan fuera para no invertir sus botones; Esc sale y
   * no se vuelve a entrar solo hasta recargar. */
  var fsAutoTried = false;
  var fsOptOut = false;
  function tkFsAutoAllowed(target) {
    if (!target || target.nodeType !== 1) return true;
    if (!target.closest) return true;
    return !target.closest(".tk-foot, #tk-fullscreen, #tk-music, #tk-mute, #tk-share, #tk-pause, #tk-quality, #tk-help, #tk-touch");
  }
  function tkAutoFullscreen(event) {
    if (fsAutoTried || fsOptOut) return;
    if (/[?&](?:probe|e2e)=1(?:&|$)/.test(location.search)) return;
    if (tkEmbedded && !tkLoaderFrame) return;
    if (document.fullscreenElement || !document.fullscreenEnabled) return;
    if (event) {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      /* F y Esc tienen su propio significado; Esc abre la confirmación de
       * terminar y no debe entrar en pantalla completa. */
      if (event.type === "keydown" && (event.code === "KeyF" || event.key === "Escape")) return;
      if (event.type !== "keydown" && !tkFsAutoAllowed(event.target)) return;
    }
    fsAutoTried = true;
    tkToggleFullscreen();
  }
  document.addEventListener("fullscreenchange", function () {
    if (document.fullscreenElement) {
      fsAutoTried = true;
    } else if (fsAutoTried) {
      fsOptOut = true;
    }
  });
  window.addEventListener("pointerdown", tkAutoFullscreen, true);
  window.addEventListener("keydown", tkAutoFullscreen, true);
  document.addEventListener("keydown", function (event) {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (!event.key || event.key.toLowerCase() !== "f") return;
    var node = event.target && event.target.nodeType === 3 ? event.target.parentElement : event.target;
    if (node && (node.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].indexOf(node.tagName) >= 0)) return;
    event.preventDefault();
    tkToggleFullscreen();
  }, true);
  document.addEventListener("fullscreenchange", tkFullscreenSync);
  if (fsButton) {
    if (!document.fullscreenEnabled) fsButton.hidden = true;
    fsButton.addEventListener("click", tkToggleFullscreen);
    tkFullscreenSync();
  }
  /* El video arranca silenciado si el objeto lo pide; el primer gesto real del
   * jugador (clic o tecla) arma el sonido de los que no están silenciados.
   * Nunca hay autoplay con sonido sin gesto. */
  var videoSoundArmed = false;
  function armVideoSound() {
    if (videoSoundArmed || tkGameMuted()) return;
    videoSoundArmed = true;
    var items = (playSceneRef && playSceneRef.videoItems) || [];
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (!item || !item.obj || !item.spec || item.spec.muted !== false) continue;
      try { item.obj.setMute(false); } catch (e) {}
    }
  }
  document.addEventListener("pointerdown", armVideoSound, true);
  document.addEventListener("keydown", armVideoSound, true);
  /* Música de fondo de la escena: data URL embebida, loop y volumen del
   * modelo. Arranca con el primer gesto; si el navegador la bloquea, el botón
   * ♪ queda visible como reintento. Nunca pide red. Al cambiar de escena se
   * detiene la anterior y se monta la de la nueva. */
  function mountMusic(nextSpec) {
    try {
      var previous = window.__tropikalMusicApi;
      if (previous && previous.dispose) previous.dispose();
      else if (previous && previous.stop) previous.stop();
    } catch (e) {}
    var button = document.getElementById("tk-music");
    if (button && button.parentNode) {
      var clean = button.cloneNode(true);
      button.parentNode.replaceChild(clean, button);
    }
    window.__tropikalMusicMount(nextSpec.music, document.getElementById("tk-music"), {
      mute: nextSpec.ui.musicMute, unmute: nextSpec.ui.musicUnmute, blocked: nextSpec.ui.musicBlocked
    });
  }
  mountMusic(spec);
  /* Reglas compartidas con la vista previa (gameRules.ts). */
  var INVULN_MS = 1500;
  /* La herida visible es corta y no depende de la invuln larga (Probar). */
  var HURT_ANIM_MS = 350;
  var FLY_AMP = 60;
  var FLY_RATE = 2.2;
  /* Física 2D compartida con Probar y la vista previa
   * (engine2d/platformPhysics.ts): mismas constantes y fórmulas. */
  var PHYS = {"maxFall":2400,"subStep":4,"landTolerance":2,"ledgeProbe":2,"playerClimbSpeed":150,"enemyClimbSpeed":110,"climbThreshold":8,"climbLock":0.25,"ladderReach":2,"breakDelayMs":300,"breakRespawnMs":2500,"breakRespawnMinMs":100,"breakRespawnMaxMs":10000,"slipperyAccel":1000,"slipperyFriction":180};

  function ladderAt(ladders, body) {
    if (!ladders || !ladders.length) return null;
    var cx = body.x + body.w / 2;
    for (var i = 0; i < ladders.length; i++) {
      var l = ladders[i];
      if (!(l.w > 0 && l.h > 0)) continue;
      if (cx < l.x - PHYS.ladderReach || cx > l.x + l.w + PHYS.ladderReach) continue;
      if (body.y + body.h < l.y) continue;
      if (body.y >= l.y + l.h) continue;
      return l;
    }
    return null;
  }
  /* Agarre persistente: los pies pueden pasar la boca antes de alcanzar la
   * salida estable (plataforma que solapa la escalera). Igual que Probar. */
  function ladderHeld(ladders, body) {
    if (!ladders || !ladders.length) return null;
    var cx = body.x + body.w / 2;
    for (var i = 0; i < ladders.length; i++) {
      var l = ladders[i];
      if (!(l.w > 0 && l.h > 0)) continue;
      if (cx < l.x - PHYS.ladderReach || cx > l.x + l.w + PHYS.ladderReach) continue;
      if (body.y >= l.y + l.h) continue;
      return l;
    }
    return null;
  }
  /* La escalera perfora el tramo de plataforma que ocupa: mientras trepa, ese
   * sólido deja pasar al jugador. Misma regla que engine2d/platformPhysics.ts:
   * sólo queda fuera el techo que está ENTERO por encima de la boca, porque la
   * plataforma de llegada suele dibujarse a ras de la boca o solapándola. */
  function ladderPiercesSolid(ladder, solid) {
    if (!(ladder.w > 0 && ladder.h > 0 && solid.w > 0 && solid.h > 0)) return false;
    if (solid.x >= ladder.x + ladder.w || solid.x + solid.w <= ladder.x) return false;
    if (solid.y + solid.h <= ladder.y + 0.5) return false;
    return solid.y + solid.h <= ladder.y + ladder.h + 0.5;
  }
  function ladderExitTop(ladder, solids) {
    if (!solids || !solids.length) return null;
    var best = null;
    for (var i = 0; i < solids.length; i++) {
      var solid = solids[i];
      if (!ladderPiercesSolid(ladder, solid)) continue;
      if (best === null || solid.y < best) best = solid.y;
    }
    return best;
  }
  function supportAhead(solids, x, w, feet, dir) {
    var probe = PHYS.ledgeProbe;
    var columnX = dir > 0 ? x + w : x - probe;
    for (var i = 0; i < solids.length; i++) {
      var s = solids[i];
      if (!(s.w > 0 && s.h > 0)) continue;
      if (Math.abs(feet - s.y) > PHYS.landTolerance) continue;
      if (columnX < s.x + s.w && columnX + probe > s.x) return true;
    }
    return false;
  }
  function supportTopBelow(solids, columnX, feet, maxTop) {
    var best = null;
    for (var i = 0; i < solids.length; i++) {
      var s = solids[i];
      if (!(s.w > 0 && s.h > 0)) continue;
      if (s.y <= feet + 1 || s.y > maxTop) continue;
      if (columnX < s.x || columnX > s.x + s.w) continue;
      if (best === null || s.y < best) best = s.y;
    }
    return best;
  }
  /* Banderas de plataforma (engine2d/platformPhysics.ts): un solo sentido,
   * hielo y rotura. Las tres salidas comparten estas mismas fórmulas. */
  function platformBroken(solid) {
    return !!solid && (solid.breakRemaining || 0) > 0;
  }
  function platformRespawnSeconds(ms) {
    var raw = typeof ms === "number" && isFinite(ms) ? ms : PHYS.breakRespawnMs;
    return Math.max(PHYS.breakRespawnMinMs, Math.min(PHYS.breakRespawnMaxMs, raw)) / 1000;
  }
  function stepPlatformBreak(solid, standing, dt) {
    if (!solid || solid.breakable !== true) return false;
    if (!(dt > 0)) return (solid.breakRemaining || 0) > 0;
    if ((solid.breakRemaining || 0) > 0) {
      solid.breakRemaining = Math.max(0, (solid.breakRemaining || 0) - dt);
      if (solid.breakRemaining === 0) solid.breakPress = 0;
      return solid.breakRemaining > 0;
    }
    if (standing) {
      solid.breakPress = (solid.breakPress || 0) + dt;
      if (solid.breakPress >= PHYS.breakDelayMs / 1000) {
        solid.breakPress = 0;
        solid.breakRemaining = platformRespawnSeconds(solid.breakRespawnMs);
        return true;
      }
    } else {
      solid.breakPress = 0;
    }
    return false;
  }
  function slipperyVx(currentVx, inputDir, speed, dt, onIce) {
    if (!onIce || !(dt > 0)) return inputDir * speed;
    var target = inputDir * speed;
    var rate = inputDir !== 0 ? PHYS.slipperyAccel : PHYS.slipperyFriction;
    var delta = target - currentVx;
    var maxDelta = rate * dt;
    if (Math.abs(delta) <= maxDelta) return target;
    return currentVx + (delta > 0 ? maxDelta : -maxDelta);
  }
  function platformsStandingOn(solids, body, tolerance) {
    var out = [];
    if (!solids || !solids.length) return out;
    var tol = typeof tolerance === "number" ? tolerance : PHYS.landTolerance;
    var feet = body.y + body.h;
    for (var i = 0; i < solids.length; i++) {
      var s = solids[i];
      if (!(s.w > 0 && s.h > 0)) continue;
      if (Math.abs(feet - s.y) > tol) continue;
      if (body.x + body.w <= s.x || body.x >= s.x + s.w) continue;
      out.push(s);
    }
    return out;
  }
  function stepBodyY(body, vy, gravity, dt, solids) {
    var nextVy = vy, y = body.y, onGround = false;
    if (!(dt > 0)) return { y: y, vy: nextVy, onGround: onGround };
    if (gravity > 0) nextVy += gravity * dt;
    if (nextVy > PHYS.maxFall) nextVy = PHYS.maxFall;
    if (nextVy < -PHYS.maxFall) nextVy = -PHYS.maxFall;
    var dy = nextVy * dt;
    var count = Math.max(1, Math.min(64, Math.ceil(Math.abs(dy) / PHYS.subStep)));
    var step = dy / count;
    if (!solids || !solids.length || step === 0) {
      return { y: y + dy, vy: nextVy, onGround: false };
    }
    for (var i = 0; i < count; i++) {
      var previousFeet = y + body.h;
      y += step;
      for (var s = 0; s < solids.length; s++) {
        var solid = solids[s];
        if (!(solid.w > 0 && solid.h > 0)) continue;
        /* Un solo sentido: sólo frena la caída que venía por encima. */
        if (solid.oneWay === true) {
          if (step < 0) continue;
          if (previousFeet > solid.y + PHYS.landTolerance) continue;
        }
        if (!(body.x < solid.x + solid.w && body.x + body.w > solid.x &&
              y < solid.y + solid.h && y + body.h > solid.y)) continue;
        if (step > 0) { y = solid.y - body.h; nextVy = 0; onGround = true; }
        else if (step < 0) { y = solid.y + solid.h; nextVy = 0; }
      }
    }
    return { y: y, vy: nextVy, onGround: onGround };
  }
  function climbBodyY(body, goalY, speed, dt, solids, out) {
    var distance = goalY - body.y;
    if (!(dt > 0) || !(speed > 0) || Math.abs(distance) <= 0.5) {
      out.y = goalY;
      out.done = true;
      out.onGround = false;
      return out;
    }
    var move = Math.min(Math.abs(distance), speed * dt) * (distance > 0 ? 1 : -1);
    var res = stepBodyY(body, move, 0, 1, solids);
    out.done = Math.abs(goalY - res.y) <= 0.5;
    out.y = out.done ? goalY : res.y;
    out.onGround = res.onGround;
    return out;
  }
  /* Sólidos que detienen a los enemigos con gravedad: estáticos + móviles.
   * Las plataformas rotas dejan de frenarlos mientras faltan. */
  function enemySolids(scene) {
    return scene.movingSolids.concat(scene.staticSolids || []).filter(function (solid) {
      return !(solid.sprite && platformBroken(solid.sprite));
    });
  }
  var state = {
    x: 0, y: 0, vx: 0, vy: 0, grounded: true, score: 0, taken: 0, total: spec.coins.length,
    totalPoints: 0,
    won: false, over: false, running: false, paused: false, hits: 0, respawns: 0,
    /* Herida visible corta (s), separada de vulnerableUntil (invuln larga). */
    hurtTimer: 0,
    t: 0, lastHit: null, lastHitId: null, hitX: 0, hitY: 0, anim: null,
    climbLock: 0,
    ruleContacts: {}, ruleHidden: {}, ruleOffsets: {},
    /* Sonda del puente: contacto y depresión viva por cuerda caminable. El
     * estado real vive en la escena y se reinicia al recrearla. */
    ropes: {},
    /* Zonas enter/inside/exit: solapamiento del paso anterior y reloj del
     * inside por zona (cadencia de 1 s, espejo de zoneOverlapEvents). */
    zoneInside: {}, zoneInsideAt: {},
    /* Navegación entre escenas: escena actual, recogidos por escena y la
     * conexión que se está ofreciendo. «keepProgress» sobrevive al reinicio
     * de Phaser para no perder score/vidas al cambiar de escena. */
    sceneId: spec.sceneId || (game && game.start) || "scene",
    collected: {},
    /* Inventario real: ítems keep:true recogidos; viaja entre escenas con la
     * sesión (espejo JS de src/lib/inventoryRules.ts). */
    inventory: tkInvEmpty(),
    /* Cuadro de diálogo HUD: guión del NPC o aviso de puerta bloqueada. */
    dialog: TK_DLG_CLOSED,
    blockedId: null,
    activeTalker: null,
    keepProgress: false,
    entry: null,
    activeNav: null,
    navArmed: false,
    navBusy: false,
    /* Banderas de historia y escenas visitadas: mismo contrato que
     * designers/play/session.ts. Sirven para «continuar» y para #38. */
    flags: {},
    visited: [],
    lastSceneId: null,
    /* Carrera cenital (#198/#203): reloj, vueltas y control esperado. */
    race: null,
    /* Sokoban: partida viva (movimientos, cajas, cobertura) y la acción
     * deshacer/reiniciar que se ofrece por proximidad. null sin mecánica. */
    sk: null,
    activeSkAction: null,
    /* Oleadas: plan lanzado, índices y jefe vivo. */
    waves: null,
    /* Sonda de cámara (#191): ventana visible en coordenadas de mundo. */
    camera: null,
    /* Auto-scroll: y inicial de la ventana (abajo del mundo) para el altímetro. */
    camStartY: null,
    /* Sonda #114: [{id,x,y}] de las plataformas con motion, actualizado por frame. */
    platforms: [],
    /* Sonda de paridad: props visuales con ruta (posición y espejo). */
    visuals: [],
    /* Sonda de paridad: posición y velocidad de cada enemigo por frame. */
    enemies: [],
    /* Ataques: proyectiles vivos, disparos y derribos (sonda y HUD). */
    projectiles: [],
    /* Sonda de video local: reproducción, silencio y congelación por partida. */
    videos: [],
    /* Línea de tiempo visual: hora (ms) de los eventos y capas programadas. */
    tlEv: {},
    tlPrepared: null,
    shots: 0,
    kills: 0,
    attackCooldown: 0,
    playerAttack: spec.player.attack || null,
    lives: spec.lives ? spec.lives.value : 3,
    maxLives: spec.lives ? spec.lives.max : 3
  };
  /* Puntos posibles de todo el juego (no sólo de la escena inicial). */
  if (scenes) {
    for (var sk in scenes) {
      if (!Object.prototype.hasOwnProperty.call(scenes, sk)) continue;
      var sc = scenes[sk];
      for (var sp = 0; sp < sc.coins.length; sp++) state.totalPoints += sc.coins[sp].points || 0;
    }
  } else {
    for (var tp = 0; tp < spec.coins.length; tp++) state.totalPoints += spec.coins[tp].points || 0;
  }
  /* Ataques compartidos con la vista previa: mismo tick, misma cadencia y daño
   * que engine2d/attacks.ts (la fuente que ejecuta Probar). */
  var atkPlayer = {
    id: "player", side: "player", x: 0, y: 0,
    w: spec.player.w, h: spec.player.h, facing: 1, invuln: 0, attackCooldown: 0
  };
  var atkWorld = {
    w: spec.width, h: spec.height,
    playerAttack: spec.player.attack || null
  };
  /* «Ambas»: K golpea con «attackMelee» y J/X dispara; cada modo con su
   * cooldown. Sin segundo modo todo sigue como siempre. */
  var meleeAttack = spec.player.attackMelee || null;
  var shootCd = 0;
  var meleeCd = 0;
  /* Tipo de ataque del jugador para elegir el clip (shoot/attack). */
  var playerAttackKind = spec.player.attack
    ? (spec.player.attack.kind === "melee" ? "melee" : "projectile")
    : (meleeAttack ? "melee" : null);
  var playerAttackKindNow = playerAttackKind;
  var atkState = { tick: 0, player: atkPlayer, enemies: [], solids: [], projectiles: [] };
  window.__tropikalPlay = state;
  var scoreEl = document.getElementById("tk-score");
  var livesEl = document.getElementById("tk-lives");
  var statusEl = document.getElementById("tk-status");
  var extraEl = document.getElementById("tk-extra");
  var altEl = document.getElementById("tk-altitude");
  var winEl = document.getElementById("tk-win");
  var winText = document.getElementById("tk-win-text");
  var hookMessageEl = document.getElementById("tk-hook-message");
  var hookMessageUntil = -1;
  /* Cuadro de diálogo por defecto: si el diseño no trae un HUD variante
   * «dialog», el guión del NPC se muestra aquí (abajo al centro). */
  var defaultDialogEl = document.getElementById("tk-dialog-default");

  /* ---- Game feel (sacudida, destello, fundido, hit-stop) ---------------
   * Espejo exacto de src/lib/gameFeel.ts: las constantes y la matemática
   * viajan compiladas; el HTML no importa módulos. Un feel ausente en la
   * escena deja todo apagado (comportamiento anterior). */
  var FEEL = {"shakeIntensity":{"min":0,"max":64},"shakeDurationMs":{"min":0,"max":5000},"shakeFrequency":{"min":0,"max":240},"flashDurationMs":{"min":0,"max":5000},"flashAlpha":{"min":0,"max":1},"fadeDurationMs":{"min":0,"max":10000},"hitStopMs":{"min":0,"max":2000}};
  var feel = {
    shake: null, shakeAt: 0, shakeX: 0, shakeY: 0,
    flash: null, flashAt: 0,
    fade: null, fadeAt: 0, fadeDone: null, fadeFired: false,
    hitStopUntil: 0
  };
  var flashEl = document.getElementById("tk-flash");
  var fadeEl = document.getElementById("tk-fade");
  function tkNow() {
    return window.performance && typeof performance.now === "function"
      ? performance.now()
      : Date.now();
  }
  function tkClamp(value, min, max) {
    return value < min ? min : value > max ? max : value;
  }
  function tkFiniteOr(value, fallback) {
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() !== "") {
      var parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
    }
    return fallback;
  }
  function tkHash32(value) {
    var x = value | 0;
    x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
    x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
    return (x ^ (x >>> 16)) >>> 0;
  }
  function tkTidy(value) {
    var rounded = Math.round(value * 10000) / 10000;
    return Object.is(rounded, -0) ? 0 : rounded;
  }
  function tkShakeOffset(elapsedMs, shakeSpec, seed) {
    if (!shakeSpec || !Number.isFinite(elapsedMs)) return { x: 0, y: 0 };
    var durationMs = tkClamp(
      tkFiniteOr(shakeSpec.durationMs, 0),
      FEEL.shakeDurationMs.min,
      FEEL.shakeDurationMs.max
    );
    if (durationMs <= 0 || elapsedMs < 0 || elapsedMs >= durationMs) return { x: 0, y: 0 };
    var intensity = tkClamp(
      tkFiniteOr(shakeSpec.intensity, 0),
      FEEL.shakeIntensity.min,
      FEEL.shakeIntensity.max
    );
    if (intensity <= 0) return { x: 0, y: 0 };
    var frequency = tkClamp(
      tkFiniteOr(shakeSpec.frequency, 24),
      FEEL.shakeFrequency.min,
      FEEL.shakeFrequency.max
    );
    var progress = elapsedMs / durationMs;
    var envelope = (1 - progress) * (1 - progress);
    var amplitude = intensity * envelope;
    var seedValue = tkHash32(Math.round(tkFiniteOr(seed, tkFiniteOr(shakeSpec.seed, 1))));
    var phaseX = ((seedValue % 997) / 997) * Math.PI * 2;
    var phaseY = (((seedValue >>> 11) % 991) / 991) * Math.PI * 2;
    var omega = (Math.PI * 2 * frequency * elapsedMs) / 1000;
    return {
      x: tkTidy(amplitude * Math.sin(omega + phaseX)),
      y: tkTidy(amplitude * 0.62 * Math.sin(omega * 1.31 + phaseY))
    };
  }
  function tkFlashAlpha(elapsedMs, flashSpec) {
    if (!flashSpec || !Number.isFinite(elapsedMs) || elapsedMs < 0) return 0;
    var durationMs = tkClamp(
      tkFiniteOr(flashSpec.durationMs, 0),
      FEEL.flashDurationMs.min,
      FEEL.flashDurationMs.max
    );
    if (durationMs <= 0 || elapsedMs >= durationMs) return 0;
    var alpha = tkClamp(
      tkFiniteOr(flashSpec.alpha, 0.6),
      FEEL.flashAlpha.min,
      FEEL.flashAlpha.max
    );
    var progress = elapsedMs / durationMs;
    return tkTidy(alpha * (1 - progress) * (1 - progress));
  }
  function tkFadeAlpha(elapsedMs, fadeSpec) {
    if (!fadeSpec) return 0;
    var mode = fadeSpec.mode === "out" ? "out" : "in";
    var start = mode === "in" ? 1 : 0;
    var end = mode === "in" ? 0 : 1;
    if (!Number.isFinite(elapsedMs)) return start;
    var durationMs = tkClamp(
      tkFiniteOr(fadeSpec.durationMs, 0),
      FEEL.fadeDurationMs.min,
      FEEL.fadeDurationMs.max
    );
    if (durationMs <= 0) return end;
    if (elapsedMs <= 0) return start;
    if (elapsedMs >= durationMs) return end;
    return tkTidy(start + (end - start) * (elapsedMs / durationMs));
  }
  function tkCssColor(value) {
    var n = Math.round(tkFiniteOr(value, 0));
    n = ((n % 0x1000000) + 0x1000000) % 0x1000000;
    return "#" + ("000000" + n.toString(16)).slice(-6);
  }
  /* Y-sort: espejo exacto de src/lib/ySort.ts (banda 1.6–2.3). La profundidad
   * se recalcula por frame; fondo (<0) y HUD (DOM, 2.5+) quedan fuera. */
  var YSORT_MIN = 1.6;
  var YSORT_MAX = 2.3;
  function tkYSortDepth(y, minY, maxY, base, span) {
    var safeBase = tkClamp(tkFiniteOr(base, YSORT_MIN), YSORT_MIN, YSORT_MAX);
    var safeSpan = tkClamp(
      tkFiniteOr(span, YSORT_MAX - YSORT_MIN),
      0,
      YSORT_MAX - safeBase
    );
    var middle = safeBase + safeSpan / 2;
    if (!Number.isFinite(minY) || !Number.isFinite(maxY) || maxY <= minY) {
      return Math.round(middle * 1e6) / 1e6;
    }
    if (!Number.isFinite(y)) return Math.round(middle * 1e6) / 1e6;
    if (y <= minY) return Math.round(safeBase * 1e6) / 1e6;
    if (y >= maxY) return Math.round((safeBase + safeSpan) * 1e6) / 1e6;
    var progress = (y - minY) / (maxY - minY);
    return Math.round((safeBase + safeSpan * progress) * 1e6) / 1e6;
  }
  /* Ancla de profundidad (#152): y es el borde superior en coordenadas de
   * diseño. Semi-3D usa los pies (y + h); sin el modo, centro (y + h/2). */
  function tkYSortAnchorY(y, h) {
    return spec.semi3D === true ? y + h : y + h / 2;
  }
  /* Los sprites de Phaser viven en su CENTRO (origin 0.5): el ancla histórica
   * del export (centro + h/2) ya son los pies de la pieza. Con el modo apagado
   * se conserva esa fórmula exacta: cero regresión al top-down existente. */
  function tkYSortSpriteAnchorY(y, h) {
    return spec.semi3D === true ? tkYSortAnchorY(y - h / 2, h) : y + h / 2;
  }
  /* Profundidad de una pieza ordenable. Sin semi-3D: banda Y de siempre. Con
   * semi-3D el z manual MANDA y la base Y sólo desempata a igual z (decisión 4):
   * el paso de z (0.0006) supera el aporte máximo de Y (0.00055) y todo queda
   * dentro de la banda segura 1.6–2.3, por encima del terreno (1.5). */
  function tkYSortPieceDepth(anchorY, z) {
    if (spec.semi3D !== true) return tkYSortDepth(anchorY, 0, spec.height);
    var zc = tkClamp(tkFiniteOr(z, 0), -500, 500);
    var yn = tkClamp(tkFiniteOr(anchorY / spec.height, 0.5), 0, 1);
    return Math.round((1.95 + zc * 0.0006 + yn * 0.00055) * 1e6) / 1e6;
  }
  function tkFeelConfigFor(kind, ids) {
    var byElement = spec.feelByElement || {};
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      if (!id || !Object.prototype.hasOwnProperty.call(byElement, id)) continue;
      var own = byElement[id];
      if (own && own[kind] !== undefined) return own[kind];
    }
    var conf = spec.feel || null;
    return conf && conf[kind] !== undefined ? conf[kind] : null;
  }
  function tkFeelTrigger(kind, ids) {
    var event = tkFeelConfigFor(kind, ids || []);
    if (!event) return;
    var now = tkNow();
    if (event.shake && event.shake.intensity > 0 && event.shake.durationMs > 0) {
      feel.shake = event.shake;
      feel.shakeAt = now;
    }
    if (event.flash && event.flash.alpha > 0 && event.flash.durationMs > 0) {
      feel.flash = event.flash;
      feel.flashAt = now;
      if (flashEl) flashEl.style.background = tkCssColor(event.flash.color);
    }
    var stop = tkFiniteOr(event.hitStopMs, 0);
    if (stop > 0) {
      feel.hitStopUntil = Math.max(feel.hitStopUntil, now + tkClamp(stop, FEEL.hitStopMs.min, FEEL.hitStopMs.max));
    }
  }
  function tkFeelStartFade(fadeSpec, done) {
    if (!fadeSpec || !(fadeSpec.durationMs > 0)) {
      feel.fade = null;
      feel.fadeDone = null;
      feel.fadeFired = false;
      if (fadeEl) {
        fadeEl.style.opacity = "0";
        if (fadeEl.setAttribute) fadeEl.setAttribute("data-alpha", "0");
      }
      return false;
    }
    feel.fade = fadeSpec;
    feel.fadeAt = tkNow();
    feel.fadeDone = typeof done === "function" ? done : null;
    feel.fadeFired = false;
    if (fadeEl) {
      fadeEl.style.background = tkCssColor(fadeSpec.color);
      fadeEl.style.opacity = String(tkFadeAlpha(0, fadeSpec));
    }
    return true;
  }
  function tkFeelReset() {
    feel.shake = null;
    feel.shakeX = 0;
    feel.shakeY = 0;
    feel.flash = null;
    feel.hitStopUntil = 0;
    if (flashEl) {
      flashEl.style.opacity = "0";
      if (flashEl.setAttribute) flashEl.setAttribute("data-alpha", "0");
    }
    if (playSceneRef && playSceneRef.physics && playSceneRef.physics.world &&
        playSceneRef.physics.world.isPaused) {
      playSceneRef.physics.world.resume();
    }
  }
  function tkFeelStep() {
    var now = tkNow();
    var moving = false;
    if (feel.shake) {
      var elapsed = now - feel.shakeAt;
      var offset = tkShakeOffset(elapsed, feel.shake);
      if (elapsed >= (feel.shake.durationMs || 0)) feel.shake = null;
      if (offset.x !== feel.shakeX || offset.y !== feel.shakeY) {
        feel.shakeX = offset.x;
        feel.shakeY = offset.y;
        moving = true;
      }
    } else if (feel.shakeX !== 0 || feel.shakeY !== 0) {
      feel.shakeX = 0;
      feel.shakeY = 0;
      moving = true;
    }
    if (moving && playSceneRef && playSceneRef.applyCameraShake) {
      playSceneRef.applyCameraShake();
    }
    if (flashEl) {
      var flashA = feel.flash ? tkFlashAlpha(now - feel.flashAt, feel.flash) : 0;
      if (feel.flash && now - feel.flashAt >= (feel.flash.durationMs || 0)) feel.flash = null;
      flashEl.style.opacity = String(flashA);
      if (flashEl.setAttribute) flashEl.setAttribute("data-alpha", flashA.toFixed(4));
    }
    if (fadeEl) {
      var fadeA = feel.fade ? tkFadeAlpha(now - feel.fadeAt, feel.fade) : 0;
      fadeEl.style.opacity = String(fadeA);
      if (fadeEl.setAttribute) fadeEl.setAttribute("data-alpha", fadeA.toFixed(4));
    }
    if (feel.fade && !feel.fadeFired && now - feel.fadeAt >= (feel.fade.durationMs || 0)) {
      feel.fadeFired = true;
      var done = feel.fadeDone;
      feel.fadeDone = null;
      if (done) done();
    }
  }
  if (window.__TROPIKAL_PROBE !== false && /[?&]probe=1(?:&|$)/.test(location.search)) {
    window.__exportFeel = function () {
      return {
        shake: feel.shake ? { intensity: feel.shake.intensity, durationMs: feel.shake.durationMs, seed: feel.shake.seed } : null,
        shakeX: feel.shakeX,
        shakeY: feel.shakeY,
        flash: feel.flash ? { color: feel.flash.color, durationMs: feel.flash.durationMs, alpha: feel.flash.alpha } : null,
        fade: feel.fade ? { color: feel.fade.color, durationMs: feel.fade.durationMs, mode: feel.fade.mode } : null,
        fadeAlpha: fadeEl ? Number(fadeEl.getAttribute("data-alpha") || 0) : 0,
        flashAlpha: flashEl ? Number(flashEl.getAttribute("data-alpha") || 0) : 0,
        hitStop: tkNow() < feel.hitStopUntil,
        ysort: spec.ysort === true,
        semi3D: spec.semi3D === true
      };
    };
    window.__exportFeelTrigger = function (kind, id) {
      tkFeelTrigger(kind, [id || spec.player.elementId || "player"]);
      return true;
    };
  }

  /* ---- Guardado: récord y última escena por proyecto (saveGame.ts) -----
   * Storage tolerante: si WebView/localStorage falla, la partida sigue y el
   * récord vive en memoria. Nunca lanza y no guarda inventario. */
  var SAVE_KEY = (game && game.saveKey) || "tropikal.save.v1.default";
  var saveStore = null;
  try { saveStore = window.localStorage || null; } catch (e) { saveStore = null; }
  function tkSaveCleanText(value, maxLength) {
    if (typeof value !== "string") return null;
    var text = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, maxLength).trim();
    return text.length > 0 ? text : null;
  }
  function tkSaveParse(raw) {
    var value = raw;
    if (typeof raw === "string") {
      if (raw.trim() === "") return tkSaveDefault();
      try { value = JSON.parse(raw); } catch (e) { return tkSaveDefault(); }
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) return tkSaveDefault();
    if (tkFiniteOr(value.version, NaN) !== 1) return tkSaveDefault();
    var bestScore = tkClamp(tkFiniteOr(value.bestScore, 0), 0, Number.MAX_SAFE_INTEGER);
    var updatedAt = tkClamp(tkFiniteOr(value.updatedAt, 0), 0, 8.64e15);
    var lastSceneId = tkSaveCleanText(value.lastSceneId, 200);
    var lastSceneName = lastSceneId ? tkSaveCleanText(value.lastSceneName, 120) : null;
    return {
      version: 1,
      bestScore: bestScore,
      lastSceneId: lastSceneId,
      ...(lastSceneName ? { lastSceneName: lastSceneName } : {}),
      updatedAt: updatedAt
    };
  }
  function tkSaveDefault() {
    return { version: 1, bestScore: 0, lastSceneId: null, updatedAt: 0 };
  }
  var savedGame = tkSaveDefault();
  try {
    savedGame = tkSaveParse(saveStore ? saveStore.getItem(SAVE_KEY) : null);
  } catch (e) {
    savedGame = tkSaveDefault();
  }
  function tkSaveTouch(sceneId, sceneName, score) {
    var id = tkSaveCleanText(sceneId, 200);
    var name = id ? tkSaveCleanText(sceneName, 120) : null;
    var nextScore = Math.max(savedGame.bestScore, tkClamp(tkFiniteOr(score, 0), 0, Number.MAX_SAFE_INTEGER));
    var changed = nextScore > savedGame.bestScore ||
      id !== savedGame.lastSceneId ||
      (name || null) !== (savedGame.lastSceneName || null);
    if (!changed) return savedGame;
    savedGame = {
      version: 1,
      bestScore: nextScore,
      lastSceneId: id,
      ...(name ? { lastSceneName: name } : {}),
      updatedAt: Date.now()
    };
    try {
      if (saveStore) saveStore.setItem(SAVE_KEY, JSON.stringify(savedGame));
    } catch (e) { /* storage bloqueado: la partida sigue en memoria */ }
    renderSaveRecord();
    return savedGame;
  }
  function renderSaveRecord() {
    var recordEl = document.getElementById("tk-record");
    if (recordEl) {
      recordEl.textContent = (ui.record || "Récord") + ": " +
        Math.max(savedGame.bestScore, state.score || 0);
    }
    var contScene = document.getElementById("tk-continue-scene");
    if (contScene) {
      var target = savedGame.lastSceneId ? sceneSpecOf(savedGame.lastSceneId) : null;
      if (target && target.sceneId !== state.sceneId) {
        contScene.hidden = false;
        contScene.textContent = (ui.continueScene || "Continuar en {name}")
          .replace("{name}", target.sceneName || target.sceneId);
      } else {
        contScene.hidden = true;
      }
    }
  }
  var tkContinueBtn = document.getElementById("tk-continue");
  if (tkContinueBtn) {
    tkContinueBtn.addEventListener("click", function () {
      tkQualitySetPaused(false);
    });
  }
  var tkContinueSceneBtn = document.getElementById("tk-continue-scene");
  if (tkContinueSceneBtn) {
    tkContinueSceneBtn.addEventListener("click", function () {
      var id = savedGame.lastSceneId;
      if (!id || !sceneSpecOf(id)) return;
      tkQualitySetPaused(false);
      navigateToScene({ targetSceneId: id, entry: null });
    });
  }
  window.addEventListener("beforeunload", function () {
    tkSaveTouch(state.sceneId, spec.sceneName, state.score);
  });


  /* ---- Calidad: elección, almacenamiento y panel de pausa -----------------
   * Los topes y los textos vienen de src/lib/quality.ts (inyectados al
   * compilar). Aquí sólo se espeja la decisión Auto, se elige el storage
   * disponible y se aplican los fragmentos Phaser antes de crear el juego. */
  var qStorage = null;
  var qHints = null;
  var qChoice = "auto";
  var qResolved = "medium";
  var qCaps = QUALITY.caps.medium;
  var qNote = "";
  var qRestartRequired = false;
  /* El panel de calidad nace cerrado en cada pausa: P muestra sólo el aviso
   * de pausa y el botón Ajustes lo revela. */
  var qPanelOpen = false;
  var qApplied = {
    antialias: true,
    pixelArt: false,
    roundPixels: false,
    fpsTarget: QUALITY.targetFps,
    fpsLimit: 0,
    maxLights: 4
  };
  
function tkDecideAutoLevel(hints) {
  var h = hints || {};
  function positiveNumber(value) {
    return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
  }
  var renderer = typeof h.webglRenderer === "string" ? h.webglRenderer.trim() : "";
  var cores = positiveNumber(h.hardwareConcurrency);
  var dpr = positiveNumber(h.devicePixelRatio) || 1;
  if (renderer && /swiftshader|software|llvmpipe|softpipe|microsoft basic|basic render/i.test(renderer)) return "low";
  if (cores !== null && cores <= 4) return "low";
  if (dpr >= 2 && cores !== null && cores >= 8 && !/intel.*\b(uhd|hd graphics)\b|iris plus/i.test(renderer)) {
    var width = positiveNumber(h.screenWidth);
    var height = positiveNumber(h.screenHeight);
    var effectivePixels = width !== null && height !== null ? width * height * dpr * dpr : null;
    if (effectivePixels === null || effectivePixels <= 8294400) return "high";
  }
  return "medium";
}
  function tkQualityNormalize(value) {
    if (typeof value !== "string") return "auto";
    var clean = value.trim().toLowerCase().replace(/^["']|["']$/g, "");
    return ["auto", "high", "medium", "low"].indexOf(clean) >= 0 ? clean : "auto";
  }
  function tkQualityMemStorage() {
    var data = {};
    return {
      getItem: function (key) {
        return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
      },
      setItem: function (key, value) { data[key] = String(value); },
      removeItem: function (key) { delete data[key]; }
    };
  }
  function tkQualityPickStorage() {
    var candidates = [];
    try { if (window.localStorage) candidates.push({ kind: "localStorage", api: window.localStorage }); } catch (e) {}
    try { if (window.sessionStorage) candidates.push({ kind: "sessionStorage", api: window.sessionStorage }); } catch (e) {}
    for (var i = 0; i < candidates.length; i++) {
      try {
        var api = candidates[i].api;
        var probeKey = QUALITY.storageKey + ".probe";
        api.setItem(probeKey, "1");
        if (api.getItem(probeKey) !== "1") throw new Error("storage sin lectura");
        api.removeItem(probeKey);
        return candidates[i];
      } catch (e) { /* bloqueado o roto: se prueba el siguiente */ }
    }
    return { kind: "memory", api: tkQualityMemStorage() };
  }
  function tkQualityHints() {
    var hints = {};
    try { hints.devicePixelRatio = window.devicePixelRatio; } catch (e) {}
    try { hints.hardwareConcurrency = navigator.hardwareConcurrency; } catch (e) {}
    try {
      var canvas = document.createElement("canvas");
      var gl = canvas.getContext("webgl2") || canvas.getContext("webgl") || canvas.getContext("experimental-webgl");
      if (gl) {
        var ext = gl.getExtension("WEBGL_debug_renderer_info");
        hints.webglRenderer = ext
          ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
          : (gl.getParameter(gl.RENDERER) || null);
        var lose = gl.getExtension("WEBGL_lose_context");
        if (lose) lose.loseContext();
      }
    } catch (e) { hints.webglRenderer = null; }
    try {
      if (window.screen) {
        hints.screenWidth = window.screen.width;
        hints.screenHeight = window.screen.height;
      }
    } catch (e) {}
    return hints;
  }
  function tkQualityResolve(requested) {
    var value = tkQualityNormalize(requested);
    var level = value === "auto" ? tkDecideAutoLevel(qHints || {}) : value;
    return { requested: value, level: level, caps: QUALITY.caps[level] };
  }
  function tkQualityStart() {
    qHints = tkQualityHints();
    qStorage = tkQualityPickStorage();
    var saved = "auto";
    try {
      var raw = qStorage.api.getItem(QUALITY.storageKey);
      if (raw != null) saved = tkQualityNormalize(raw);
    } catch (e) { saved = "auto"; }
    qChoice = saved;
    var res = tkQualityResolve(qChoice);
    qResolved = res.level;
    qCaps = res.caps;
    qApplied.antialias = qCaps.antialias;
    qApplied.pixelArt = qCaps.pixelArt;
    qApplied.roundPixels = qCaps.roundPixels;
    qApplied.fpsTarget = QUALITY.targetFps;
    qApplied.fpsLimit = tkQualityFpsLimit(qCaps);
    qApplied.maxLights = qCaps.lightCap;
    return res;
  }
  function tkQualityPhaserConfig(caps) {
    /* Phaser 4.2.1 limita el bucle con «limit»; un límite igual al target
     * recorta pasos de física en headless y rompe la paridad medida del
     * motor. Sólo se impone cuando recorta por debajo del target (30). */
    return {
      antialias: caps.antialias,
      pixelArt: caps.pixelArt,
      roundPixels: caps.roundPixels,
      fps: { target: QUALITY.targetFps, limit: tkQualityFpsLimit(caps), smoothStep: true }
    };
  }
  function tkQualityFpsLimit(caps) {
    return caps.maxFps > 0 && caps.maxFps < QUALITY.targetFps ? caps.maxFps : 0;
  }
  function tkQualityBindGame(game) {
    try {
      var cfg = game && game.config ? game.config : null;
      if (cfg) {
        if (typeof cfg.antialias === "boolean") qApplied.antialias = cfg.antialias;
        if (typeof cfg.pixelArt === "boolean") qApplied.pixelArt = cfg.pixelArt;
        if (typeof cfg.roundPixels === "boolean") qApplied.roundPixels = cfg.roundPixels;
        if (cfg.render && typeof cfg.render.maxLights === "number") qApplied.maxLights = cfg.render.maxLights;
      }
      if (game && game.loop) {
        if (typeof game.loop.targetFps === "number") qApplied.fpsTarget = game.loop.targetFps;
        if (typeof game.loop.fpsLimit === "number") qApplied.fpsLimit = game.loop.fpsLimit;
      }
    } catch (e) {}
  }
  function tkQualityPanelLang() {
    return spec.es === false ? "en" : "es";
  }
  function tkQualityRender() {
    var panel = document.getElementById("tk-quality");
    if (!panel) return;
    var lang = tkQualityPanelLang();
    var title = document.getElementById("tk-quality-title");
    if (title) title.textContent = QUALITY.text[lang].title;
    var box = document.getElementById("tk-quality-options");
    if (!box) return;
    var menu = QUALITY.menu[lang];
    box.textContent = "";
    for (var i = 0; i < menu.options.length; i++) {
      var option = menu.options[i];
      var btn = document.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = "tk-q-option" + (option.value === qChoice ? " on" : "");
      btn.setAttribute("data-quality", option.value);
      btn.setAttribute("aria-pressed", option.value === qChoice ? "true" : "false");
      var label = document.createElement("span");
      label.className = "tk-q-label";
      label.textContent = option.label;
      var desc = document.createElement("span");
      desc.className = "tk-q-desc";
      desc.textContent = option.value === "auto" && menu.autoResolved[qResolved]
        ? menu.autoResolved[qResolved]
        : option.description;
      btn.appendChild(label);
      btn.appendChild(desc);
      /* El panel no roba el foco al juego: sin tab-stop y sin foco al pulsar. */
      btn.addEventListener("pointerdown", function (event) {
        if (event && event.preventDefault) event.preventDefault();
      });
      (function (value) {
        btn.addEventListener("click", function (event) {
          if (event && event.preventDefault) event.preventDefault();
          tkQualityChoose(value);
        });
      })(option.value);
      box.appendChild(btn);
    }
    var note = document.getElementById("tk-quality-note");
    if (note) {
      note.textContent = qNote || "";
      note.hidden = !qNote;
    }
  }
  function tkQualityChoose(value) {
    var next = tkQualityResolve(value);
    var prevFps = qApplied.fpsLimit;
    var restart = next.caps.antialias !== qApplied.antialias ||
      next.caps.pixelArt !== qApplied.pixelArt ||
      next.caps.roundPixels !== qApplied.roundPixels ||
      next.caps.lightCap !== qApplied.maxLights;
    var saved = false;
    try {
      qStorage.api.setItem(QUALITY.storageKey, next.requested);
      saved = true;
    } catch (e) {}
    if (!saved) {
      qStorage = { kind: "memory", api: tkQualityMemStorage() };
      try {
        qStorage.api.setItem(QUALITY.storageKey, next.requested);
        saved = true;
      } catch (e) {}
    }
    /* Phaser 4 sí permite cambiar el límite en vivo (TimeStep.setFPSLimit). */
    var liveLimit = tkQualityFpsLimit(next.caps);
    var live = false;
    if (phaserGame && phaserGame.loop && typeof phaserGame.loop.setFPSLimit === "function") {
      try {
        phaserGame.loop.setFPSLimit(liveLimit);
        qApplied.fpsLimit = liveLimit;
        live = true;
      } catch (e) {}
    }
    if (!live && liveLimit !== prevFps) restart = true;
    var fpsChanged = liveLimit !== prevFps;
    qChoice = next.requested;
    qResolved = next.level;
    qCaps = next.caps;
    qRestartRequired = restart;
    var text = QUALITY.text[tkQualityPanelLang()];
    qNote = restart ? text.restart : (live && fpsChanged ? text.live : "");
    tkQualityRender();
  }
  function tkQualityPanelSync() {
    tkPausePanelSync();
    var panel = document.getElementById("tk-quality");
    if (!panel) return;
    panel.hidden = !state.paused || helpOpen || quitOpen || !qPanelOpen;
    if (!panel.hidden) {
      tkQualityRender();
      renderSaveRecord();
    }
  }
  /* Aviso limpio de pausa: texto y botón «Ajustes». La pausa de ayuda (H) usa
   * su propia capa y no muestra este aviso ni el panel de calidad. */
  function tkPausePanelSync() {
    var notice = document.getElementById("tk-pause");
    var text = document.getElementById("tk-pause-text");
    var button = document.getElementById("tk-pause-settings");
    if (text) text.textContent = spec.help && !spec.hub ? ui.pauseNotice : ui.paused;
    if (button) {
      button.textContent = ui.settings;
      button.setAttribute("aria-expanded", state.paused && qPanelOpen && !helpOpen ? "true" : "false");
    }
    if (notice) notice.hidden = !state.paused || helpOpen || quitOpen;
  }
  var tkPauseSettings = document.getElementById("tk-pause-settings");
  if (tkPauseSettings) {
    /* Sin foco ni tab-stop: el teclado sigue siendo del juego (P reanuda). */
    tkPauseSettings.tabIndex = -1;
    tkPauseSettings.addEventListener("pointerdown", function (event) {
      if (event && event.preventDefault) event.preventDefault();
    });
    tkPauseSettings.addEventListener("click", function (event) {
      if (event && event.preventDefault) event.preventDefault();
      if (!state.paused) return;
      qPanelOpen = !qPanelOpen;
      tkQualityPanelSync();
    });
  }
  /* Ayuda estándar (H) y pausa (P), iguales que Probar y la vista previa. */
  var helpOpen = false;
  var helpWasPaused = false;
  var tkHelp = window.__tkGameHelp.create(document.getElementById("tk-help"));
  /* Los menús (HUB) no traen ayuda de rol, pero H debe responder siempre:
   * la ayuda de sistema explica F, M y H en cualquier escena. */
  function tkHelpData() { return spec.help || window.__TROPIKAL_SYSTEM_HELP || null; }
  tkHelp.render(tkHelpData());
  function tkGameMuted() {
    var api = window.__tropikalGameAudio;
    return !!(api && api.isMuted && api.isMuted());
  }
  function tkToggleGameMute() {
    var api = window.__tropikalGameAudio;
    if (api && api.toggle) api.toggle();
    return tkGameMuted();
  }
  function tkMusicPause(next) {
    var api = window.__tropikalMusicApi;
    if (api && api.setSuspended) {
      api.setSuspended(next === true);
    } else if (next) {
      if (api && api.isPlaying && api.isPlaying()) {
        try { api.audio.pause(); } catch (e) {}
      }
    } else if (api && api.play) {
      api.play();
    }
  }
  /* Congela la partida de verdad: física de Phaser, videos, música y relojes
   * (update sale antes de step). "opts.help" evita el estado «pausa por una
   * regla» mientras el panel de ayuda es quien manda. */
  function tkApplyPaused(value, opts) {
    var next = value === true;
    var was = state.paused === true;
    /* Cada transición de pausa nace con los ajustes cerrados. */
    if (next !== was) qPanelOpen = false;
    state.paused = next;
    if (next !== was) {
      tkMusicPause(next);
      for (var i = 0; i < youtubeItems.length; i++) {
        youtubePost(youtubeItems[i], next ? "pauseVideo" : "playVideo");
      }
      var scene = playSceneRef;
      if (scene && scene.physics && scene.physics.world) {
        try { next ? scene.physics.world.pause() : scene.physics.world.resume(); } catch (e) {}
      }
    }
    if (next) {
      if (!(opts && opts.help)) setStatus(ui.paused, "warn");
    } else if (was) {
      qNote = "";
      if (!(opts && opts.help)) idleStatus();
    }
    tkQualityPanelSync();
  }
  function tkQualitySetPaused(value) {
    tkApplyPaused(value, null);
  }
  function tkSetHelp(open) {
    var next = open === true;
    if (!tkHelp) return;
    if (next === helpOpen) return;
    if (next) {
      helpOpen = true;
      helpWasPaused = state.paused === true;
      tkHelp.render(tkHelpData());
      tkHelp.setOpen(true);
      /* En el menú no hay partida que pausar: la ayuda se superpone sin tocar
       * el estado del juego. */
      if (!spec.hub) tkApplyPaused(true, { help: true });
      tkQualityPanelSync();
    } else {
      helpOpen = false;
      tkHelp.setOpen(false);
      if (!spec.hub) {
        if (!helpWasPaused) tkApplyPaused(false, null);
        else tkQualityPanelSync();
      }
    }
  }
  tkHelp.onClose = function () { if (helpOpen) tkSetHelp(false); };
  /* ---- Terminar la partida (Esc): confirmación y vuelta a la escena 1 ----
   * En partida, Esc pregunta antes de cerrar la sesión; «Terminar» reinicia
   * el progreso y navega a la escena de arranque. En menús (HUB) Esc conserva
   * su conducta y con la ayuda abierta el primer Esc la cierra. */
  var quitEl = document.getElementById("tk-quit");
  var quitOpen = false;
  var quitWasPaused = false;
  function tkQuitSet(open) {
    var next = open === true;
    if (next === quitOpen) return;
    quitOpen = next;
    if (next) {
      quitWasPaused = state.paused === true;
      qPanelOpen = false;
      /* Pausa de cortesía: no pinta el estado «pausa por una regla» ni el
       * aviso de P; la tarjeta de confirmación manda. */
      if (!quitWasPaused) tkApplyPaused(true, { help: true });
      if (quitEl) {
        quitEl.hidden = false;
        var stay = document.getElementById("tk-quit-stay");
        if (stay && stay.focus) stay.focus();
      }
    } else {
      if (quitEl) quitEl.hidden = true;
      if (!quitWasPaused && state.paused && !state.over && !state.won) tkApplyPaused(false, null);
      quitWasPaused = false;
    }
    tkQualityPanelSync();
  }
  function tkQuitFinish() {
    var start = game && game.start ? game.start : null;
    quitOpen = false;
    quitWasPaused = false;
    if (quitEl) quitEl.hidden = true;
    state.keepProgress = false;
    state.entry = null;
    if (!start || !sceneSpecOf(start)) return;
    navigateToScene({ targetSceneId: start, entry: null, fresh: true });
  }
  var quitStayBtn = document.getElementById("tk-quit-stay");
  var quitLeaveBtn = document.getElementById("tk-quit-leave");
  if (quitStayBtn) quitStayBtn.addEventListener("click", function (event) {
    if (event && event.preventDefault) event.preventDefault();
    tkQuitSet(false);
  });
  if (quitLeaveBtn) quitLeaveBtn.addEventListener("click", function (event) {
    if (event && event.preventDefault) event.preventDefault();
    tkQuitFinish();
  });
  /* Captura antes que Phaser, el cuadro modal y las reglas de tecla: H/P no
   * disparan ataques ni reglas, y con la ayuda abierta ninguna tecla de juego
   * atraviesa. Esc sigue perteneciendo al diálogo cuando está cerrada. */
  window.addEventListener("keydown", function (event) {
    var lower = String(event.key || "").toLowerCase();
    var isHelpKey = event.code === "KeyH" || lower === "h";
    var isPauseKey = event.code === "KeyP" || lower === "p";
    var isMuteKey = event.code === "KeyM" || lower === "m";
    var isFullscreenKey = event.code === "KeyF" || lower === "f";
    if (tkDlgIsOpen(state.dialog)) {
      /* El diálogo es modal: H/P/M no abren, pausan ni silencian, pero
       * tampoco llegan al rol como teclas de ataque. */
      if (isHelpKey || isPauseKey || isMuteKey) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      return;
    }
    /* La confirmación de terminar es modal: ninguna tecla de juego atraviesa;
     * Esc la cierra como «Seguir jugando». */
    if (quitOpen) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat && event.key === "Escape") tkQuitSet(false);
      return;
    }
    if (helpOpen) {
      /* F sigue disponible con la ayuda abierta; el atajo global la alterna. */
      if (!event.repeat && isFullscreenKey) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat && isMuteKey) tkToggleGameMute();
      if (!event.repeat && (isHelpKey || event.key === "Escape")) tkSetHelp(false);
      return;
    }
    /* Esc en partida: pregunta antes de terminar y volver a la escena 1.
     * No aplica en menús (HUB), con la partida perdida/ganada ni a mitad de
     * una navegación; ahí Esc conserva su conducta. */
    if (event.key === "Escape" && !event.repeat) {
      if (spec.hub || state.over || state.won || state.navBusy) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      tkQuitSet(true);
      return;
    }
    /* Silencio global (M): se consume antes que Phaser, las reglas de tecla y
     * cualquier rol, también en escenas sin música. */
    if (isMuteKey) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) tkToggleGameMute();
      return;
    }
    /* H responde en cualquier escena: el nivel trae su ayuda de rol y el menú
     * la de sistema. */
    if (isHelpKey && !event.repeat) {
      event.preventDefault();
      event.stopImmediatePropagation();
      tkSetHelp(true);
      return;
    }
    if (isPauseKey && !event.repeat && !spec.hub) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!state.over && !state.won && !state.navBusy) tkQualitySetPaused(!state.paused);
      return;
    }
    if (isHelpKey || isPauseKey) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);

  /* ---- Capa HUD fija (paneles colocados en el diseño) --------------------
   * El mundo llena la etapa (Scale ENVELOP) y el HUD vive en el área segura
   * visible: una caja virtual de pantalla anclada arriba a la izquierda. */
  var stageEl = document.getElementById("tk-stage");
  var hudLayerEl = document.getElementById("tk-hud-layer");
  var hudSpaceEl = document.getElementById("tk-hud-space");
  var hudWarningEl = document.getElementById("tk-hud-warning");
  var hudPanels = [];
  var hudFrameW = 1280;
  var hudFrameH = 720;
  function hudHexColor(value) {
    var n = Number(value);
    if (!isFinite(n)) return "#10141c";
    n = n >>> 0;
    return "#" + ("000000" + n.toString(16)).slice(-6);
  }
  function hudTextureSrc(key) {
    if (!key) return "";
    var list = spec.textures || [];
    for (var i = 0; i < list.length; i++) if (list[i].key === key) return list[i].src;
    return "";
  }
  /* El lienzo del juego es hijo directo del escenario; los lienzos del clima
   * y de los paneles HUD también viven ahí o dentro de ellos y no miden la
   * ventana. Medir el primero ocultaba la capa HUD. */
  function stageGameCanvas() {
    if (!stageEl) return null;
    for (var i = 0; i < stageEl.children.length; i++) {
      var child = stageEl.children[i];
      if (child.tagName === "CANVAS") return child;
    }
    return null;
  }
  function layoutHudLayer() {
    if (!hudLayerEl || !stageEl) return;
    var canvas = stageGameCanvas();
    if (!canvas || !canvas.getBoundingClientRect) { hudLayerEl.hidden = true; return; }
    var cr = canvas.getBoundingClientRect();
    var sr = stageEl.getBoundingClientRect();
    if (cr.width < 1 || cr.height < 1 || sr.width < 1 || sr.height < 1) {
      hudLayerEl.hidden = true;
      return;
    }
    hudLayerEl.hidden = false;
    hudLayerEl.style.left = "0px";
    hudLayerEl.style.top = "0px";
    hudLayerEl.style.width = sr.width + "px";
    hudLayerEl.style.height = sr.height + "px";
    var space = hudSpaceEl;
    if (space) {
      var scale = Math.min(sr.width / hudFrameW, sr.height / hudFrameH);
      space.style.width = hudFrameW + "px";
      space.style.height = hudFrameH + "px";
      space.style.transformOrigin = "0 0";
      space.style.transform = "scale(" + scale + ")";
    }
  }
  /* ---- Videos de YouTube: iframe DOM, nunca textura de Phaser ---------- */
  var youtubeItems = [];
  function youtubePost(item, func, args) {
    if (!item || !item.frame || !item.frame.contentWindow) return;
    try {
      item.frame.contentWindow.postMessage(
        JSON.stringify({ event: "command", func: func, args: args || [] }),
        "*"
      );
    } catch (e) {}
  }
  function mountYoutubes(nextSpec) {
    var bg = document.getElementById("tk-video-bg");
    var fg = document.getElementById("tk-video-fg");
    if (bg) bg.innerHTML = "";
    if (fg) fg.innerHTML = "";
    youtubeItems = [];
    (nextSpec.youtubes || []).forEach(function (y) {
      var host = y.layer === "background" ? bg : fg;
      if (!host) return;
      var box = document.createElement("div");
      box.className = "tk-yt";
      box.setAttribute("data-youtube-id", y.id);
      /* El fondo no crea contexto de apilamiento: su iframe queda bajo el
       * canvas y su botón de sonido puede subir por encima del HUD. */
      box.style.zIndex = y.layer === "background" ? "" : String(10 + (y.z || 0));
      if (y.layer === "background") {
        box.style.left = "0";
        box.style.top = "0";
        box.style.width = "100%";
        box.style.height = "100%";
        box.style.borderRadius = "0";
      } else {
        box.style.left = y.x + "px";
        box.style.top = y.y + "px";
        box.style.width = Math.max(2, y.w) + "px";
        box.style.height = Math.max(2, y.h) + "px";
      }
      /* YouTube no permite incrustarse desde file:// (error 153). El HTML
       * exportado se abre con doble clic; en ese caso se muestra una tarjeta
       * honesta con enlace en vez de un reproductor roto. Servido por http(s)
       * sí se incrusta y conserva autoplay, sonido y comandos. */
      if (location.protocol === "file:") {
        var card = document.createElement("a");
        card.className = "tk-yt-fallback";
        card.href = "https://www.youtube.com/watch?v=" + encodeURIComponent(y.videoId);
        card.target = "_blank";
        card.rel = "noopener noreferrer";
        card.setAttribute("data-youtube-fallback", "1");
        var title = document.createElement("strong");
        title.textContent = "YouTube";
        var note = document.createElement("span");
        note.textContent = document.documentElement.lang === "en"
          ? "Browsers block embedded YouTube from a local file. Open the video on YouTube."
          : "El navegador bloquea YouTube incrustado desde un archivo local. Abre el video en YouTube.";
        var action = document.createElement("span");
        action.className = "tk-yt-fallback-action";
        action.textContent = document.documentElement.lang === "en" ? "Watch on YouTube" : "Ver en YouTube";
        card.appendChild(title);
        card.appendChild(note);
        card.appendChild(action);
        box.appendChild(card);
        host.appendChild(box);
        youtubeItems.push({ spec: y, frame: null, box: box, fallback: true });
        return;
      }
      var params = new URLSearchParams({
        rel: "0",
        playsinline: "1",
        enablejsapi: "1",
        autoplay: y.autoplay === false ? "0" : "1",
        mute: y.muted === false ? "0" : "1",
        controls: y.controls === false ? "0" : "1"
      });
      if (y.loop) {
        params.set("loop", "1");
        params.set("playlist", y.videoId);
      }
      var frame = document.createElement("iframe");
      frame.src = "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(y.videoId) + "?" + params.toString();
      frame.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
      frame.setAttribute("allowfullscreen", "");
      frame.referrerPolicy = "strict-origin-when-cross-origin";
      frame.title = y.name || y.videoId;
      box.appendChild(frame);
      var sound = document.createElement("button");
      sound.type = "button";
      sound.className = "tk-yt-sound";
      var soundOn = y.muted === false;
      sound.textContent = soundOn ? "\uD83D\uDD0A" : "\uD83D\uDD07";
      sound.setAttribute("aria-label", soundOn ? "Silenciar video" : "Activar sonido del video");
      var item = {
        spec: y,
        frame: frame,
        box: box,
        sound: sound,
        soundOn: soundOn,
        started: y.autoplay !== false
      };
      sound.onclick = function () {
        item.soundOn = !item.soundOn;
        item.sound.textContent = item.soundOn ? "\uD83D\uDD0A" : "\uD83D\uDD07";
        youtubePost(item, item.soundOn && !tkGameMuted() ? "unMute" : "mute");
      };
      box.appendChild(sound);
      host.appendChild(box);
      frame.addEventListener("load", function () {
        youtubePost(item, item.soundOn && !tkGameMuted() ? "unMute" : "mute");
        if (item.started) youtubePost(item, "playVideo");
      });
      youtubeItems.push(item);
    });
  }
  function layoutYoutubes(cam) {
    if (!youtubeItems.length || !stageEl) return;
    var canvas = stageGameCanvas();
    if (!canvas || !cam) return;
    var view = cam.worldView;
    if (!view || view.width < 1 || view.height < 1) return;
    var sx = canvas.clientWidth / view.width;
    var sy = canvas.clientHeight / view.height;
    for (var i = 0; i < youtubeItems.length; i++) {
      var item = youtubeItems[i];
      if (item.spec.layer === "background") continue;
      item.box.style.left = (canvas.offsetLeft + (item.spec.x - view.x) * sx) + "px";
      item.box.style.top = (canvas.offsetTop + (item.spec.y - view.y) * sy) + "px";
      item.box.style.width = Math.max(2, item.spec.w * sx) + "px";
      item.box.style.height = Math.max(2, item.spec.h * sy) + "px";
    }
  }
  function applyVideoCommand(command, scene) {
    if (!command) return;
    for (var i = 0; i < youtubeItems.length; i++) {
      var item = youtubeItems[i];
      if (item.spec.id !== command.target) continue;
      if (command.op === "play") {
        item.started = true;
        youtubePost(item, "playVideo");
      } else if (command.op === "pause") youtubePost(item, "pauseVideo");
      else if (command.op === "restart") {
        item.started = true;
        youtubePost(item, "seekTo", [0, true]);
        youtubePost(item, "playVideo");
      } else if (command.op === "seek") youtubePost(item, "seekTo", [Math.max(0, Number(command.seconds) || 0), true]);
      else if (command.op === "mute") {
        item.soundOn = false;
        item.sound.textContent = "\uD83D\uDD07";
        youtubePost(item, "mute");
      } else if (command.op === "unmute") {
        item.soundOn = true;
        item.sound.textContent = "\uD83D\uDD0A";
        youtubePost(item, tkGameMuted() ? "mute" : "unMute");
      }
      return;
    }
    /* Videos locales de Phaser: mismos comandos cuando el destino es su id. */
    var items = scene && scene.videoItems ? scene.videoItems : [];
    for (var j = 0; j < items.length; j++) {
      var local = items[j];
      if (!local.spec || local.spec.id !== command.target || !local.obj) continue;
      if (command.op === "play" || command.op === "restart") {
        if (command.op === "restart") {
          try { local.obj.seekTo ? local.obj.seekTo(0) : (local.obj.video.currentTime = 0); } catch (e) {}
        }
        try { local.obj.play(local.spec.loop === true); } catch (e) {}
      } else if (command.op === "pause") {
        try { local.obj.pause(); } catch (e) {}
      } else if (command.op === "seek") {
        var sec = Math.max(0, Number(command.seconds) || 0);
        try { local.obj.seekTo ? local.obj.seekTo(sec) : (local.obj.video.currentTime = sec); } catch (e) {}
      } else if (command.op === "mute" || command.op === "unmute") {
        try { local.obj.setMute(command.op === "mute" || tkGameMuted()); } catch (e) {}
      }
      return;
    }
  }
  /* Audio del video (YouTube y clips locales) dentro del silencio global. El
   * botón propio de cada video se conserva: al desilenciar, un video que ya
   * estaba silenciado por el usuario sigue mudo. */
  function tkSyncVideoMute() {
    var muted = tkGameMuted();
    for (var i = 0; i < youtubeItems.length; i++) {
      var item = youtubeItems[i];
      youtubePost(item, muted || !item.soundOn ? "mute" : "unMute");
    }
    var items = (playSceneRef && playSceneRef.videoItems) || [];
    for (var j = 0; j < items.length; j++) {
      var local = items[j];
      if (!local || !local.obj || !local.spec) continue;
      if (local.spec.muted !== false) continue;
      try { local.obj.setMute(muted); } catch (e) {}
    }
  }
  if (window.__tropikalGameAudio && window.__tropikalGameAudio.onChange) {
    window.__tropikalGameAudio.onChange(function () {
      pendingSound = "";
      hideSoundHint();
      if (tkGameMuted() && flyAudio) flyStop();
      tkSyncVideoMute();
    });
  }

  /* La línea de tiempo también alcanza los paneles HUD: se aplica a su DOM
   * fijo (opacidad, desplazamiento, escala, giro, brillo y barrido) sin tocar
   * la caja virtual de pantalla ni las métricas vivas. */
  function applyHudTimeline() {
    if (!spec.timeline || !hudPanels.length) return;
    var prepared = state.tlPrepared;
    if (!prepared) return;
    var ms = state.t * 1000;
    for (var i = 0; i < hudPanels.length; i++) {
      var panel = hudPanels[i];
      var el = panel.el;
      if (!el || !panel.id) continue;
      var f = tkTimelineTargetFrame(prepared, panel.id, ms);
      if (!f || tkTimelineIdentity(f)) {
        el.style.transform = panel.baseTransform;
        el.style.opacity = String(panel.baseOpacity);
        el.style.filter = "";
        el.style.clipPath = "";
        continue;
      }
      var parts = [];
      var tx = panel.w * f.x / 100;
      var ty = panel.h * f.y / 100;
      if (tx || ty) parts.push("translate(" + tx + "px," + ty + "px)");
      if (f.r) parts.push("rotate(" + f.r + "deg)");
      if (f.s !== 1) parts.push("scale(" + f.s + ")");
      el.style.transform = parts.join(" ") + (panel.baseTransform ? " " + panel.baseTransform : "");
      el.style.opacity = String(panel.baseOpacity * f.o);
      el.style.filter = f.b !== 1 ? "brightness(" + f.b + ")" : "";
      el.style.clipPath = f.w < 100 ? "inset(0 " + (100 - f.w) + "% 0 0)" : "";
    }
  }
  /* Corazón SVG: se escala al área interior del panel sin depender de la
   * altura de línea de la fuente, que hacía desbordar el glifo «♥». */
  function tkHeartMark(on) {
    return '<span class="' + (on ? "on" : "off") + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7.2-4.6-9.6-9.1C.6 8.3 2.6 4.5 6.2 4.5c2 0 3.4 1 4.3 2.3l1.5 2 1.5-2c.9-1.3 2.3-2.3 4.3-2.3 3.6 0 5.6 3.8 3.8 7.4C19.2 16.4 12 21 12 21z"/></svg></span>';
  }
  function renderHudLive() {
    for (var i = 0; i < hudPanels.length; i++) {
      var panel = hudPanels[i];
      if (panel.live === "score" && panel.valueEl) {
        /* Sokoban: el panel «score» muestra los MOVIMIENTOS de la partida
         * (mismo contrato que Probar y la previa), no los puntos. */
        var skMoves = spec.sokoban && state.sk ? state.sk.game.moves : state.score;
        panel.valueEl.textContent = String(Math.max(0, Math.round(skMoves))).padStart(6, "0");
      } else if (panel.live === "lives" && panel.heartsEl) {
        var row = "";
        for (var h = 0; h < state.maxLives; h++) {
          row += tkHeartMark(h < state.lives);
        }
        panel.heartsEl.innerHTML = row;
      } else if (panel.variable && panel.variableEl) {
        var raw = "";
        if (panel.variable === "lives") raw = String(Math.max(0, Math.round(state.lives)));
        else if (panel.variable === "coins") raw = String(Math.max(0, Math.round(state.taken)));
        else if (panel.variable === "enemies") raw = String((state.enemies || []).length);
        else if (panel.variable === "time") {
          var tt = Math.max(0, Math.floor(state.t || 0));
          raw = String(Math.floor(tt / 60)).padStart(2, "0") + ":" + String(tt % 60).padStart(2, "0");
        } else raw = String(Math.max(0, Math.round(state.score)));
        panel.variableEl.textContent = (panel.variableLabel ? panel.variableLabel + ": " : "") + raw;
      }
    }
    if (window.__tropikalPlay) window.__tropikalPlay.hudPanels = hudPanels.length;
  }
  /* ---- Paneles vivos de diálogo / inventario / minimapa ------------------
   * Mismo contrato que Probar y preview: el guión sale del estado del juego
   * (tkDlg*), los slots del inventario de state.inventory (tkInv*) y el
   * minimapa proyecta el mundo real (tkMap*), no posiciones inventadas. */
  function tkEsc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
  function fillDialogDom(el) {
    var dlg = state.dialog;
    var script = dlg.script || {};
    var html = '<div class="tk-panel-speaker">' +
      tkEsc(script.speaker || (spec.es !== false ? "Di\u00e1logo" : "Dialog")) + "</div>";
    var choices = tkDlgChoices(dlg);
    if (choices && choices.length) {
      for (var i = 0; i < choices.length; i++) {
        var on = i === dlg.choice;
        html += '<div class="tk-dlg-choice' + (on ? " on" : "") + '" data-choice="' + i + '">' +
          (on ? "\u25B6 " : "") + tkEsc(choices[i].text) + "</div>";
      }
    } else {
      html += '<div class="tk-dlg-line">' + tkEsc(tkDlgLine(dlg) || "") + "</div>" +
        '<div class="tk-dlg-hint">Enter \u25B8</div>';
    }
    el.innerHTML = html;
    var nodes = el.querySelectorAll("[data-choice]");
    for (var n = 0; n < nodes.length; n++) {
      (function (node) {
        node.addEventListener("click", function () {
          applyExportDialogEvent({ kind: "select", index: Number(node.getAttribute("data-choice")) || 0 });
        });
      })(nodes[n]);
    }
  }
  function renderDialogLive() {
    var open = tkDlgIsOpen(state.dialog);
    var hasPanel = false;
    for (var i = 0; i < hudPanels.length; i++) {
      var panel = hudPanels[i];
      if (!panel.dialogLiveEl) continue;
      hasPanel = true;
      if (panel.dialogMockEl) panel.dialogMockEl.hidden = open;
      panel.dialogLiveEl.hidden = !open;
      if (open) fillDialogDom(panel.dialogLiveEl);
    }
    if (defaultDialogEl) {
      defaultDialogEl.hidden = !open || hasPanel;
      if (open && !hasPanel) fillDialogDom(defaultDialogEl);
    }
  }
  function renderInventoryLive() {
    for (var i = 0; i < hudPanels.length; i++) {
      var panel = hudPanels[i];
      if (!panel.inventoryEl) continue;
      var slots = Math.max(1, Math.min(24, Math.round(panel.slots || 4)));
      var items = tkInvHudItems(state.inventory, slots);
      var html = "";
      for (var s = 0; s < slots; s++) {
        var item = items[s];
        html += '<div class="tk-inv-slot' + (item ? " on" : "") + '">';
        if (item) {
          html += item.src
            ? '<img src="' + tkEsc(item.src) + '" alt="">'
            : '<span>' + tkEsc(String(item.name || item.ref || item.id || "?").slice(0, 2).toUpperCase()) + "</span>";
        }
        html += "</div>";
      }
      panel.inventoryEl.innerHTML = html;
      panel.inventoryEl.setAttribute("data-items", String(items.length));
    }
  }
  function renderMinimapLive(force) {
    return tkFrameMinimap(hudPanels, spec, playSceneRef, tkNow(), force === true);
  }
  function mountHudPanels(nextSpec) {
    var huds = nextSpec.huds || [];
    var baseW = nextSpec.camera && nextSpec.camera.w > 0
      ? nextSpec.camera.w
      : Math.min(nextSpec.width || 640, 1280);
    var baseH = nextSpec.camera && nextSpec.camera.h > 0
      ? nextSpec.camera.h
      : Math.min(nextSpec.height || 360, 720);
    /* La caja es la ventana, no el mundo; un panel que se sale se recorta
     * contra el borde en vez de encoger todos los paneles. */
    hudFrameW = Math.max(320, baseW);
    hudFrameH = Math.max(240, baseH);
    hudPanels = [];
    if (!hudLayerEl) return;
    if (!hudSpaceEl) {
      hudSpaceEl = document.createElement("div");
      hudSpaceEl.id = "tk-hud-space";
      hudLayerEl.appendChild(hudSpaceEl);
    }
    hudSpaceEl.innerHTML = "";
    hudSpaceEl.setAttribute("data-hud-view", hudFrameW + "x" + hudFrameH);
    for (var i = 0; i < huds.length; i++) {
      var h = huds[i];
      var panelEl = document.createElement("div");
      panelEl.className = "tk-panel";
      panelEl.setAttribute("data-hud-id", h.id);
      panelEl.setAttribute("data-hud-live", h.live || "");
      panelEl.style.left = Math.max(0, Math.min(h.x, Math.max(0, hudFrameW - h.w))) + "px";
      panelEl.style.top = Math.max(0, Math.min(h.y, Math.max(0, hudFrameH - h.h))) + "px";
      panelEl.style.width = Math.max(1, h.w) + "px";
      panelEl.style.height = Math.max(1, h.h) + "px";
      if (typeof h.opacity === "number") panelEl.style.opacity = String(h.opacity);
      var rotation = Number(h.rotation) || 0;
      var flip = h.flipX === true || h.flipY === true;
      if (rotation || flip) {
        panelEl.style.transform = "rotate(" + rotation + "deg)" +
          (flip ? " scale(" + (h.flipX ? -1 : 1) + "," + (h.flipY ? -1 : 1) + ")" : "");
      }
      var src = h.image ? hudTextureSrc(h.image) : "";
      var hasShape = !!(h.shape && h.shape.draws && h.shape.draws.length);
      if (src) {
        var img = document.createElement("img");
        img.className = "tk-panel-img";
        img.src = src;
        img.alt = "";
        panelEl.appendChild(img);
      } else if (hasShape) {
        var shapeCanvas = document.createElement("canvas");
        shapeCanvas.className = "tk-panel-shape";
        shapeCanvas.width = Math.max(1, Math.ceil(h.w));
        shapeCanvas.height = Math.max(1, Math.ceil(h.h));
        tkShapePaint(shapeCanvas.getContext("2d"), h.shape.draws, 0, 0);
        panelEl.appendChild(shapeCanvas);
      } else {
        panelEl.style.background = hudHexColor(h.color);
      }
      var body = document.createElement("div");
      body.className = "tk-panel-body";
      var valueEl = null;
      var heartsEl = null;
      var variableEl = null;
      var dialogMockEl = null;
      var dialogLiveEl = null;
      var inventoryEl = null;
      var minimapCanvas = null;
      if (h.type === "hud" && h.variant === "score") {
        var titleEl = document.createElement("div");
        titleEl.className = "tk-panel-title";
        titleEl.textContent = h.text || nextSpec.ui.points || "PUNTOS";
        titleEl.style.fontSize = Math.max(8, Math.min(h.h * 0.18, 14)) + "px";
        valueEl = document.createElement("div");
        valueEl.className = "tk-panel-value";
        valueEl.style.fontSize = Math.max(12, Math.min(h.h * 0.43, 34)) + "px";
        valueEl.textContent = String(Math.max(0, Math.round(h.score || 0))).padStart(6, "0");
        body.appendChild(titleEl);
        body.appendChild(valueEl);
      } else if (h.live === "lives") {
        /* Los corazones usan el alto útil del panel: el relleno general de
         * 6 px los dejaría diminutos en paneles bajos. */
        panelEl.style.padding = "2px 6px";
        heartsEl = document.createElement("div");
        heartsEl.className = "tk-panel-hearts";
        body.appendChild(heartsEl);
      } else if (h.type === "indicator" && h.kind === "variable") {
        variableEl = document.createElement("div");
        variableEl.className = "tk-panel-text tk-panel-variable";
        variableEl.setAttribute("data-hud-variable", h.variable);
        variableEl.style.fontSize = Math.max(8, Math.min(h.h - 4, h.fontSize)) + "px";
        variableEl.style.color = h.textColor || "#e2e8f0";
        variableEl.style.textAlign = h.align || "left";
        body.appendChild(variableEl);
      } else if (h.type === "indicator") {
        if (h.kind === "timer") {
          var timerEl = document.createElement("div");
          timerEl.className = "tk-panel-timer";
          var secs = Number(h.seconds) || 0;
          timerEl.textContent = "\u23F1 " + String(Math.floor(secs / 60)).padStart(2, "0") + ":" +
            String(Math.floor(secs % 60)).padStart(2, "0");
          body.appendChild(timerEl);
        } else if (h.kind === "bar" || h.kind === "ammo") {
          var frac = h.kind === "bar"
            ? Math.max(0, Math.min(1, h.value > 1 ? h.value / 100 : h.value))
            : Math.max(0, Math.min(1, h.value / Math.max(1, h.max)));
          var barEl = document.createElement("div");
          barEl.className = "tk-panel-bar";
          var fillEl = document.createElement("span");
          fillEl.style.width = (frac * 100).toFixed(1) + "%";
          barEl.appendChild(fillEl);
          body.appendChild(barEl);
          var barText = document.createElement("div");
          barText.className = "tk-panel-text";
          barText.textContent = h.kind === "ammo"
            ? Math.round(h.value) + "/" + h.max
            : Math.round(frac * 100) + "%";
          body.appendChild(barText);
        } else {
          var indicatorText = document.createElement("div");
          indicatorText.className = "tk-panel-text";
          indicatorText.textContent = (h.name || h.kind || "indicador") + ": " +
            Math.round(h.value) + "/" + h.max;
          body.appendChild(indicatorText);
        }
      } else if (h.variant === "healthbar") {
        var hbEl = document.createElement("div");
        hbEl.className = "tk-panel-bar";
        var hbFill = document.createElement("span");
        hbFill.style.width = (Math.max(0, Math.min(1, h.value > 1 ? h.value / 100 : h.value)) * 100).toFixed(1) + "%";
        hbEl.appendChild(hbFill);
        body.appendChild(hbEl);
      } else if (h.variant === "dialog") {
        /* Maqueta del editor (speaker + texto) mientras el cuadro está
         * cerrado; al abrirse manda el guión vivo del NPC. */
        dialogMockEl = document.createElement("div");
        dialogMockEl.className = "tk-panel-dialog-mock";
        var speakerEl = document.createElement("div");
        speakerEl.className = "tk-panel-speaker";
        speakerEl.textContent = h.speaker || h.name;
        dialogMockEl.appendChild(speakerEl);
        var dialogEl = document.createElement("div");
        dialogEl.className = "tk-panel-text";
        dialogEl.textContent = h.text || "\u2026";
        dialogMockEl.appendChild(dialogEl);
        body.appendChild(dialogMockEl);
        dialogLiveEl = document.createElement("div");
        dialogLiveEl.className = "tk-panel-dialog-live";
        dialogLiveEl.hidden = true;
        body.appendChild(dialogLiveEl);
      } else if (h.variant === "inventory") {
        inventoryEl = document.createElement("div");
        inventoryEl.className = "tk-panel-inventory";
        inventoryEl.setAttribute("data-items", "0");
        body.appendChild(inventoryEl);
      } else if (h.variant === "minimap") {
        minimapCanvas = document.createElement("canvas");
        minimapCanvas.className = "tk-panel-minimap";
        minimapCanvas.width = Math.max(1, Math.ceil(h.w));
        minimapCanvas.height = Math.max(1, Math.ceil(h.h));
        body.appendChild(minimapCanvas);
      } else if (h.text) {
        var textEl = document.createElement("div");
        textEl.className = "tk-panel-text";
        textEl.style.fontSize = Math.max(9, Math.min(h.h * 0.16, 16)) + "px";
        textEl.textContent = h.text;
        body.appendChild(textEl);
      } else if (!src && !hasShape) {
        var nameEl = document.createElement("div");
        nameEl.className = "tk-panel-text";
        nameEl.textContent = h.name || h.variant || h.type;
        body.appendChild(nameEl);
      }
      if (body.childNodes.length) panelEl.appendChild(body);
      hudSpaceEl.appendChild(panelEl);
      hudPanels.push({
        id: h.id,
        el: panelEl,
        w: Math.max(1, h.w),
        h: Math.max(1, h.h),
        baseTransform: panelEl.style.transform,
        baseOpacity: typeof h.opacity === "number" ? h.opacity : 1,
        live: h.live || null,
        valueEl: valueEl,
        heartsEl: heartsEl,
        variableEl: variableEl,
        variable: h.variable || null,
        variableLabel: h.variableLabel || h.name || "",
        variant: h.variant || null,
        slots: typeof h.slots === "number" ? h.slots : 4,
        dialogMockEl: dialogMockEl,
        dialogLiveEl: dialogLiveEl,
        inventoryEl: inventoryEl,
        minimapCanvas: minimapCanvas,
      });
    }
    if (hudWarningEl) {
      var hudWarn = (nextSpec.hudWarnings || []).join(" \u00b7 ");
      hudWarningEl.textContent = hudWarn;
      hudWarningEl.hidden = !hudWarn;
    }
    renderHudLive();
    renderDialogLive();
    renderInventoryLive();
    renderMinimapLive(true);
    layoutHudLayer();
    applyHudTimeline();
  }
  mountHudPanels(spec);
  mountYoutubes(spec);
  if (window.ResizeObserver && stageEl) {
    try { new ResizeObserver(function () { layoutHudLayer(); }).observe(stageEl); } catch (e) {}
  }
  window.addEventListener("resize", layoutHudLayer);

  /* Controles táctiles: se muestran solos en pantallas con puntero grueso y se
   * ocultan si la persona los cierra. Alimentan las mismas acciones que el
   * teclado (keyDown), así que Probar y export comparten reglas. */
  var touchEl = document.getElementById("tk-touch");
  var touchShowEl = document.getElementById("tk-touch-show");
  var tkTouchKeys = Object.create(null);
  var tkTouchDevice = false;
  var tkTouchHidden = false;
  try {
    tkTouchDevice = (navigator.maxTouchPoints || 0) > 0 ||
      ("ontouchstart" in window) ||
      !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
  } catch (e) { /* sin matchMedia: sólo teclado */ }
  function tkTouchActions() {
    var bindings = (spec.player && spec.player.input && spec.player.input.bindings) || {};
    var bound = function (action) {
      return !!(bindings[action] && bindings[action].length);
    };
    return {
      up: bound("up"),
      down: bound("down"),
      left: bound("left"),
      right: bound("right"),
      jump: bound("jump"),
      attack: !!(spec.player && spec.player.attack) && bound("attack"),
      melee: !!(spec.player && spec.player.attackMelee) && bound("melee")
    };
  }
  function tkSyncTouch() {
    if (!touchEl) return;
    var can = tkTouchActions();
    var anyMove = can.up || can.down || can.left || can.right;
    var anyAction = can.jump || can.attack || can.melee;
    var playable = !spec.hub && (anyMove || anyAction);
    var buttons = touchEl.querySelectorAll("[data-tk-action]");
    for (var i = 0; i < buttons.length; i++) {
      var action = buttons[i].getAttribute("data-tk-action");
      buttons[i].hidden = !can[action];
    }
    var pad = touchEl.querySelector(".tk-touch-dpad");
    if (pad) pad.hidden = !anyMove;
    var acts = touchEl.querySelector(".tk-touch-actions");
    if (acts) acts.hidden = !anyAction;
    touchEl.hidden = !(tkTouchDevice && playable && !tkTouchHidden);
    if (touchShowEl) touchShowEl.hidden = !(tkTouchDevice && playable && tkTouchHidden);
    if (!playable) {
      for (var key in tkTouchKeys) tkTouchKeys[key] = false;
    }
  }
  if (touchEl) {
    var touchButtons = touchEl.querySelectorAll("[data-tk-action]");
    for (var tb = 0; tb < touchButtons.length; tb++) {
      (function (button) {
        var action = button.getAttribute("data-tk-action");
        var press = function (event) {
          event.preventDefault();
          tkTouchKeys[action] = true;
          button.classList.add("on");
          try { button.setPointerCapture(event.pointerId); } catch (e) { /* sin captura */ }
        };
        var release = function (event) {
          if (event && event.preventDefault) event.preventDefault();
          tkTouchKeys[action] = false;
          button.classList.remove("on");
        };
        button.addEventListener("pointerdown", press);
        button.addEventListener("pointerup", release);
        button.addEventListener("pointercancel", release);
        button.addEventListener("lostpointercapture", release);
        button.addEventListener("contextmenu", function (event) { event.preventDefault(); });
      })(touchButtons[tb]);
    }
    var touchHide = document.getElementById("tk-touch-hide");
    if (touchHide) touchHide.addEventListener("click", function () {
      tkTouchHidden = true;
      tkSyncTouch();
    });
    if (touchShowEl) touchShowEl.addEventListener("click", function () {
      tkTouchHidden = false;
      tkSyncTouch();
    });
  }
  tkSyncTouch();

  /* Compartir: sólo en una página http(s) (o con URL pública configurada).
   * Abierto como archivo local no hay enlace que compartir. */
  var shareEl = document.getElementById("tk-share");
  var shareNoteEl = document.getElementById("tk-share-note");
  if (shareEl) {
    var shareUrl = shareEl.getAttribute("data-share-url") || "";
    var shareTitle = shareEl.getAttribute("data-share-title") || document.title;
    var shareText = shareEl.getAttribute("data-share-text") || "";
    var shareCopied = shareEl.getAttribute("data-share-copied") || "Link copied";
    var canShare = /^https?:/i.test(window.location.protocol) || /^https?:/i.test(shareUrl);
    shareEl.hidden = !canShare;
    if (canShare) {
      shareEl.addEventListener("click", function () {
        var url = shareUrl || window.location.href;
        var note = function (message) {
          if (!shareNoteEl) return;
          shareNoteEl.textContent = message;
          shareNoteEl.hidden = false;
          window.setTimeout(function () { shareNoteEl.hidden = true; }, 2200);
        };
        if (navigator.share) {
          navigator.share({ title: shareTitle, text: shareText, url: url }).catch(function () {});
          return;
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(url).then(
            function () { note(shareCopied); },
            function () { window.prompt(shareTitle, url); }
          );
          return;
        }
        window.prompt(shareTitle, url);
      });
    }
  }

  /* #112 — Sonidos por evento: el elemento ya trae su audio como data URL.
   * Se reproduce con HTMLAudio (Phaser sigue sin audio). Si el navegador exige
   * un gesto, el botón 🔊 ▶ queda visible para reintentar; nada falla en
   * silencio. La sonda __tropikalAudio permite verificar el disparo en e2e. */
  var audioCache = Object.create(null);
  var audioProbe = window.__tropikalAudio || (window.__tropikalAudio = { played: [], failed: [] });
  var pendingSound = "";
  var soundHint = document.getElementById("tk-sound");
  function showSoundHint() { if (soundHint && !tkGameMuted()) soundHint.hidden = false; }
  function hideSoundHint() { if (soundHint) soundHint.hidden = true; }
  /* Navegación entre escenas: botón único que sirve al aviso y a la tecla.
   * «state.activeNav» sólo existe mientras el jugador pisa la conexión. */
  function navKeyFrom(value) {
    var text = String(value || "");
    if (text === " ") return "space";
    var raw = text.trim().toLowerCase();
    if (!raw) return null;
    if (raw === "space" || raw === "spacebar") return "space";
    if (raw === "enter" || raw === "return") return "enter";
    return /^[a-z0-9]$/.test(raw) ? raw : null;
  }
  function navKeyLabel(key) {
    if (key === "space") return "Espacio / Space";
    if (key === "enter") return "Enter";
    return String(key || "e").toUpperCase();
  }
  function hideNavButton() {
    state.activeNav = null;
    state.activeTalker = null;
    state.activeSkAction = null;
    if (sceneItem) sceneItem.hidden = true;
  }
  function showNavButton(text, nav) {
    state.activeNav = nav;
    state.activeTalker = null;
    state.activeSkAction = null;
    if (!sceneItem) return;
    sceneItem.textContent = text;
    sceneItem.hidden = false;
  }
  /* Aviso «Pulsa E para hablar»: el mismo botón de la navegación, pero el
   * clic abre el cuadro de diálogo del NPC en vez de saltar de escena. */
  function showTalkButton(text, talker) {
    state.activeNav = null;
    state.activeTalker = talker;
    state.activeSkAction = null;
    if (!sceneItem) return;
    sceneItem.textContent = text;
    sceneItem.hidden = false;
  }
  /* Sokoban: el mismo botón ofrece deshacer (U) / reiniciar (R) cuando el
   * interactivo está en rango. El clic o la tecla restauran el puzzle. */
  function showSkButton(text, action) {
    state.activeNav = null;
    state.activeTalker = null;
    state.activeSkAction = action;
    if (!sceneItem) return;
    sceneItem.textContent = text;
    sceneItem.hidden = false;
  }
  /* Deshacer/reiniciar: restaura jugador + cajas + movimientos con el espejo
   * (skUndo/skReset) y resincroniza el núcleo cenital y los sprites. */
  function applySkAction(action) {
    var scene = playSceneRef;
    if (!scene || !scene.td || !state.sk || state.over || state.won) return;
    var td = scene.td;
    var player = { x: td.x, y: td.y };
    if (action === "undo") {
      if (!skUndo(state.sk.game, state.sk.boxes, player)) return;
    } else {
      skReset(state.sk.game, state.sk.boxes, player);
    }
    td.x = player.x; td.y = player.y;
    td.vx = 0; td.vy = 0;
    scene.player.setPosition(td.x + spec.player.w / 2, td.y + spec.player.h / 2);
    if (scene.player.body && scene.player.body.updateFromGameObject) scene.player.body.updateFromGameObject();
    state.x = Math.round(td.x); state.y = Math.round(td.y);
    state.vx = 0; state.vy = 0;
    if (scene.input && scene.input.keyboard && scene.input.keyboard.resetKeys) scene.input.keyboard.resetKeys();
    scene.syncSkBoxes();
    state.sk.covered = skCoveredPlateCount(state.sk.boxes, state.sk.plates, state.sk.threshold);
    state.sk.won = state.sk.plates.length > 0 && state.sk.covered >= state.sk.plates.length;
  }
  /* ---- Diálogo vivo (espejo de dialogEngine.ts vía DIALOG_INVENTORY_JS) ---- */
  function itemCandidates() {
    return (spec.coins || []).map(function (coin) {
      return { id: coin.id || "", ref: coin.ref || coin.id || "", name: coin.name || "" };
    });
  }
  function openTalkerDialog(talker) {
    if (!talker || tkDlgIsOpen(state.dialog)) return;
    state.dialog = tkDlgOpen(talker);
    /* El cuadro es modal: el jugador queda congelado mientras se muestra. */
    if (playSceneRef && playSceneRef.player) playSceneRef.player.setVelocity(0, 0);
    state.vx = 0;
    state.vy = 0;
    hideNavButton();
    renderDialogLive();
  }
  function applyExportDialogEvent(event) {
    if (!tkDlgIsOpen(state.dialog)) return;
    var script = state.dialog.script;
    var out = tkDlgEvent(state.dialog, event);
    state.dialog = out.state;
    renderDialogLive();
    if (out.goto && script && script.choices) {
      /* El goto se resuelve con la navegación existente: la decisión trae su
       * escena jugable (targetSceneId); si no existe, sólo cierra el cuadro. */
      for (var i = 0; i < script.choices.length; i++) {
        var choice = script.choices[i];
        if (choice.goto === out.goto && choice.targetSceneId) {
          navigateToScene({ targetSceneId: choice.targetSceneId, entry: null });
          break;
        }
      }
    }
  }
  /* Aviso de puerta/meta bloqueada por requiresItem: una vez por bloqueo
   * (disparo por flanco vía state.blockedId), igual que Probar y preview. */
  function noticeBlocked(blocker) {
    if (!blocker || !blocker.requiresItem) { state.blockedId = null; return; }
    if (state.blockedId !== blocker.id && !tkDlgIsOpen(state.dialog)) {
      state.dialog = tkDlgNotice(
        blocker.name || blocker.targetName || "",
        tkInvMissingNotice({ text: blocker.notice }, blocker.requiresItem, itemCandidates(), spec.es !== false)
      );
      renderDialogLive();
    }
    state.blockedId = blocker.id;
  }
  if (sceneItem) {
    sceneItem.addEventListener("click", function () {
      if (state.activeSkAction) { applySkAction(state.activeSkAction.action); return; }
      if (state.activeTalker) { openTalkerDialog(state.activeTalker); return; }
      var nav = state.activeNav;
      if (!nav) return;
      if (!nav.targetSceneId) { setStatus(ui.navMissing, "warn"); return; }
      navigateToScene(nav);
    });
  }
  /* Teclas del diálogo primero (captura): con el cuadro abierto es modal y
   * ninguna tecla suya llega a la navegación, a las reglas ni a Phaser. */
  document.addEventListener("keydown", function (event) {
    if (tkDlgIsOpen(state.dialog)) {
      var dlgEvent = tkDlgKey(state.dialog, event.key);
      if (dlgEvent) {
        event.preventDefault();
        event.stopImmediatePropagation();
        applyExportDialogEvent(dlgEvent);
      }
      return;
    }
    /* Sokoban en rango: U deshace / R reinicia el puzzle (antes del hablador
     * y de la navegación, igual que Probar y la previa). */
    var skAct = state.activeSkAction;
    if (
      skAct && state.sk && !state.over && !state.won && !state.navBusy &&
      navKeyFrom(event.key) === (skAct.key || (skAct.action === "undo" ? "u" : "r"))
    ) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) applySkAction(skAct.action);
      return;
    }
    var talker = state.activeTalker;
    if (talker && navKeyFrom(event.key) === (talker.key || "e")) {
      event.preventDefault();
      event.stopImmediatePropagation();
      openTalkerDialog(talker);
    }
  }, true);
  document.addEventListener("keydown", function (event) {
    var nav = state.activeNav;
    if (!nav || nav.trigger !== "key" || !nav.targetSceneId) return;
    if (navKeyFrom(event.key) === (nav.key || "e")) {
      event.preventDefault();
      navigateToScene(nav);
    }
  }, true);
  function sceneSpecOf(id) {
    return id && scenes && Object.prototype.hasOwnProperty.call(scenes, id) ? scenes[id] : null;
  }
  function navigateToScene(nav) {
    if (!nav || state.navBusy) return;
    var target = sceneSpecOf(nav.targetSceneId);
    if (!target) {
      setStatus(ui.navMissing, "warn");
      return;
    }
    /* Fundido de salida configurado: se congela la navegación (navBusy) y la
     * escena cambia al terminar. Sin fundido el salto sigue siendo inmediato. */
    var outFade = spec.feel ? spec.feel.sceneOut : null;
    if (outFade && outFade.durationMs > 0) {
      state.navBusy = true;
      tkFeelStartFade(outFade, function () { navigateToSceneNow(nav, target); });
      return;
    }
    navigateToSceneNow(nav, target);
  }
  function navigateToSceneNow(nav, target) {
    /* La partida del proyecto registra el récord y la escena que se deja; el
     * create de la nueva marcará el destino. */
    if (helpOpen) tkSetHelp(false);
    tkSaveTouch(state.sceneId, spec.sceneName, state.score);
    state.navBusy = true;
    /* Salir de un HUB (menú/créditos) hacia una escena jugable empieza una
     * partida nueva: el HUB no tiene jugador ni vidas propias, así que no
     * puede prestar su sesión al nivel. Entre niveles sí se conserva. */
    /* Terminar desde Esc pide partida nueva: "fresh" gana sobre la regla de
     * conservar progreso entre escenas. */
    state.keepProgress = nav.fresh === true ? false : !(spec && spec.hub && !target.hub);
    state.entry = nav.entry || null;
    state.lastSceneId = state.sceneId;
    if (state.visited.indexOf(state.sceneId) < 0) state.visited.push(state.sceneId);
    state.sceneId = target.sceneId || nav.targetSceneId;
    if (state.visited.indexOf(state.sceneId) < 0) state.visited.push(state.sceneId);
    state.lastSceneId = state.sceneId;
    spec = target;
    window.__TROPIKAL_SPEC = spec;
    ui = target.ui;
    tkHelp.render(tkHelpData());
    TD = target.topdown || null;
    hideNavButton();
    mountMusic(target);
    mountHudPanels(target);
    mountYoutubes(target);
    tkSyncTouch();
    if (playSceneRef) playSceneRef.scene.restart();
  }
  window.__tropikalGoto = function (sceneId, entry) {
    if (!sceneSpecOf(sceneId)) return false;
    navigateToScene({ targetSceneId: sceneId, entry: entry || null });
    return true;
  };
  /* Reglas de tecla: mismas teclas normalizadas que la navegación. Siguen
   * activas durante una pausa para que una regla «reanudar» funcione. */
  document.addEventListener("keydown", function (event) {
    var token = navKeyFrom(event.key);
    if (!token) return;
    ruleRunEvent(
      { kind: "key", key: token, elementId: spec.player.elementId || "player" },
      playSceneRef
    );
  }, true);
  function playSound(sound, name) {
    if (!sound || typeof sound.src !== "string" || !/^data:audio\//i.test(sound.src)) return;
    if (tkGameMuted()) return;
    var label = name || "sound";
    audioProbe.played.push(label);
    var audio = audioCache[sound.src];
    if (!audio) {
      audio = new Audio(sound.src);
      audio.preload = "auto";
      audioCache[sound.src] = audio;
      if (window.__tropikalGameAudio && window.__tropikalGameAudio.register) {
        window.__tropikalGameAudio.register(audio);
      }
    }
    try { audio.currentTime = 0; } catch (e) {}
    var attempt = audio.play();
    if (attempt && typeof attempt.then === "function") {
      attempt.then(function () { pendingSound = ""; hideSoundHint(); }, function () {
        audioProbe.failed.push(label);
        if (tkGameMuted()) return;
        pendingSound = sound.src;
        showSoundHint();
      });
    } else {
      pendingSound = "";
      hideSoundHint();
    }
  }
  /* Vuelo por aleteo: un clip en bucle, con tono más agudo al mantener salto
   * y un acento corto por pulsación nueva. Sin cambio de física. */
  var FLY = {"baseRate":1,"heldRate":1.1,"accentRate":1.2,"accentSeconds":0.16,"rateEase":12,"volume":0.34,"heldVolume":0.42,"fadeInSeconds":0.12,"fadeOutSeconds":0.24};
  var flyAudio = null, flySrc = "", flyRate = FLY.baseRate, flyAccent = 0, flyFade = 0, flyBlocked = false;
  function flyStop() {
    if (flyAudio) {
      if (window.__tropikalGameAudio && window.__tropikalGameAudio.unregister) {
        window.__tropikalGameAudio.unregister(flyAudio);
      }
      try { flyAudio.pause(); flyAudio.src = ""; } catch (e) {}
    }
    flyAudio = null;
    flySrc = "";
    flyRate = FLY.baseRate;
    flyAccent = 0;
    flyFade = 0;
    flyBlocked = false;
  }
  function flyTone(active, held, pressed, dt) {
    var sound = spec.player && spec.player.sounds ? spec.player.sounds.fly : null;
    var src = sound && typeof sound.src === "string" && /^data:audio\//i.test(sound.src) ? sound.src : "";
    /* Silencio global: bucle en pausa real (no volumen 0) y sin reintentos. */
    if (tkGameMuted()) {
      if (flyAudio) flyStop();
      window.__flyLoop = { active: false, held: !!held, rate: flyRate, volume: 0, src: "", paused: true };
      return;
    }
    if (active && src) {
      if (!flyAudio || flySrc !== src) {
        flyStop();
        flyAudio = new Audio(src);
        flyAudio.loop = true;
        flyAudio.preload = "auto";
        flyAudio.volume = 0;
        flySrc = src;
        flyRate = FLY.baseRate;
        flyAccent = pressed ? FLY.accentSeconds : 0;
        flyFade = 0;
        audioProbe.played.push("fly");
        if (window.__tropikalGameAudio && window.__tropikalGameAudio.register) {
          window.__tropikalGameAudio.register(flyAudio);
        }
        var startAttempt = flyAudio.play();
        if (startAttempt && typeof startAttempt.then === "function") {
          startAttempt.then(null, function () {
            flyBlocked = true;
            audioProbe.failed.push("fly");
            if (tkGameMuted()) return;
            pendingSound = src;
            showSoundHint();
          });
        }
      } else if (pressed) {
        flyAccent = FLY.accentSeconds;
      }
      flyFade = Math.min(1, flyFade + dt / FLY.fadeInSeconds);
      var targetRate = flyAccent > 0 ? FLY.accentRate : held ? FLY.heldRate : FLY.baseRate;
      flyRate += (targetRate - flyRate) * Math.min(1, dt * FLY.rateEase);
      try { flyAudio.playbackRate = flyRate; } catch (e) {}
      flyAudio.volume = Math.max(0, Math.min(1, (held ? FLY.heldVolume : FLY.volume) * flyFade));
      if (flyAudio.paused && !flyBlocked && !tkGameMuted()) {
        var retry = flyAudio.play();
        if (retry && typeof retry.catch === "function") {
          retry.catch(function () { flyBlocked = true; if (!tkGameMuted()) showSoundHint(); });
        }
      }
      flyAccent = Math.max(0, flyAccent - dt);
    } else if (flyAudio) {
      flyFade = Math.max(0, flyFade - dt / FLY.fadeOutSeconds);
      flyAudio.volume = Math.max(0, Math.min(1, (held ? FLY.heldVolume : FLY.volume) * flyFade));
      if (flyFade <= 0) flyStop();
    }
    window.__flyLoop = {
      active: !!active,
      held: !!held,
      rate: flyRate,
      volume: flyAudio ? flyAudio.volume : 0,
      src: flySrc,
      paused: flyAudio ? flyAudio.paused : true
    };
  }
  if (soundHint) {
    soundHint.addEventListener("click", function () {
      if (tkGameMuted()) { hideSoundHint(); return; }
      var src = pendingSound;
      pendingSound = "";
      hideSoundHint();
      if (src) {
        var audio = audioCache[src];
        if (!audio) {
          audio = new Audio(src);
          audioCache[src] = audio;
          if (window.__tropikalGameAudio && window.__tropikalGameAudio.register) {
            window.__tropikalGameAudio.register(audio);
          }
        }
        try { audio.currentTime = 0; } catch (e) {}
        var attempt = audio.play();
        if (attempt && typeof attempt.catch === "function") {
          attempt.catch(function () { if (!tkGameMuted()) { pendingSound = src; showSoundHint(); } });
        }
      }
      if (flyAudio && !tkGameMuted()) {
        flyBlocked = false;
        var flyAttempt = flyAudio.play();
        if (flyAttempt && typeof flyAttempt.catch === "function") {
          flyAttempt.catch(function () { flyBlocked = true; if (!tkGameMuted()) showSoundHint(); });
        }
      }
    });
  }

  function missing(n) { return ui.missing.replace("{n}", String(n)); }
  function setStatus(text, kind) {
    if (!statusEl) return;
    statusEl.textContent = text;
    statusEl.className = kind || "";
  }
  function renderScore() {
    if (scoreEl) {
      /* Sokoban: la cabecera muestra el contador de movimientos con su
       * etiqueta, igual que el HUD de la previa cuando no hay panel. */
      if (spec.sokoban && state.sk) {
        scoreEl.textContent = (spec.sokoban.movesLabel || ui.points) + ": " + state.sk.game.moves;
      } else {
        scoreEl.textContent = ui.points + ": " + state.score + " / " + state.totalPoints +
          " \u00b7 " + state.taken + " / " + state.total;
      }
    }
    renderHudLive();
  }
  function renderLives() {
    if (!livesEl || !spec.lives) return;
    var row = "";
    for (var i = 0; i < state.maxLives; i++) row += i < state.lives ? "\u2665" : "\u2661";
    livesEl.textContent = row + " " + state.lives + "/" + state.maxLives;
    renderHudLive();
  }
  function showHookMessage(text) {
    if (!hookMessageEl) return;
    hookMessageEl.textContent = text;
    hookMessageEl.hidden = false;
    hookMessageUntil = state.t + 3.5;
  }
  /* #249 — Hooks declarativos del rol. Mismo contrato que Probar: acciones
   * cerradas, sin código arbitrario. */
  function applyRoleHooks(hooks, event, scene) {
    if (!hooks || !hooks.length) return;
    for (var i = 0; i < hooks.length; i++) {
      var hook = hooks[i];
      if (hook.event !== event) continue;
      if (hook.action === "score") {
        state.score = Math.max(0, state.score + (hook.amount || 0));
        renderScore();
      } else if (hook.action === "lives") {
        state.lives = Math.max(0, Math.min(state.maxLives, state.lives + (hook.amount || 0)));
        renderLives();
        if (state.lives <= 0) {
          if (!state.over) playSound(spec.player.sounds && spec.player.sounds.die, "die");
          state.over = true;
          state.hurtTimer = 0;
          if (scene) scene.hurtUntil = 0;
          gamePlayPlayerClip(scene, "die", false);
          if (scene && scene.player) scene.player.setVelocity(0, 0);
          if (winEl) { winEl.className = "on over"; }
          if (winText) { winText.textContent = ui.gameOver; }
          setStatus(ui.gameOver, "warn");
          ruleDie(scene);
          ruleEnd(scene);
          return;
        }
      } else if (hook.action === "message") {
        if (hook.text) showHookMessage(hook.text);
      } else if (hook.action === "win") {
        doWin(scene);
      } else if (hook.action === "lose") {
        if (!state.over) playSound(spec.player.sounds && spec.player.sounds.die, "die");
        state.over = true;
        state.hurtTimer = 0;
        if (scene) scene.hurtUntil = 0;
        gamePlayPlayerClip(scene, "die", false);
        if (scene && scene.player) scene.player.setVelocity(0, 0);
        if (winEl) { winEl.className = "on over"; }
        if (winText) { winText.textContent = ui.gameOver; }
        setStatus(ui.gameOver, "warn");
        ruleDie(scene);
        ruleEnd(scene);
        return;
      }
    }
  }
  /* #38 — reglas visuales. Mismo contrato que Probar: acciones cerradas,
   * condiciones evaluadas contra la sesión y ninguna escritura al modelo. */
  function ruleSetOf() {
    return spec.eventRules || { scene: [], byElement: {} };
  }
  function ruleContext(event) {
    var ctx = {
      score: state.score,
      lives: state.lives,
      maxLives: state.maxLives,
      taken: state.taken,
      sceneId: state.sceneId,
      sceneName: spec.sceneName,
      flags: state.flags || {}
    };
    if (event) {
      ctx.event = tkRuleEventPayload(event);
      if (event.entity) ctx.self = event.entity;
      if (event.entity && event.elementId && event.entity.id !== event.elementId) {
        ctx.other = event.entity;
      }
    }
    return ctx;
  }
  function ruleIsScoped(kind) {
    return kind === "tap" || kind === "enemy" || kind === "damage" ||
      kind === "pickup" || kind === "hit" || kind === "die" ||
      kind === "shoot" || kind === "gather" ||
      kind === "enter" || kind === "inside" || kind === "exit";
  }
  function ruleRulesFor(event) {
    var set = ruleSetOf();
    var out = (set.scene || []).slice();
    var byElement = set.byElement || {};
    if (ruleIsScoped(event.kind)) {
      if (event.elementId && byElement[event.elementId]) {
        out = out.concat(byElement[event.elementId]);
      }
      return out;
    }
    for (var id in byElement) {
      if (Object.prototype.hasOwnProperty.call(byElement, id)) out = out.concat(byElement[id]);
    }
    return out;
  }
  function ruleAllTimerRules() {
    var set = ruleSetOf();
    var out = [];
    for (var i = 0; i < (set.scene || []).length; i++) out.push(set.scene[i]);
    var byElement = set.byElement || {};
    for (var id in byElement) {
      if (!Object.prototype.hasOwnProperty.call(byElement, id)) continue;
      for (var j = 0; j < byElement[id].length; j++) out.push(byElement[id][j]);
    }
    return out;
  }
  function ruleGameOver(scene) {
    if (!state.over) playSound(spec.player.sounds && spec.player.sounds.die, "die");
    state.over = true;
    state.hurtTimer = 0;
    if (scene) {
      scene.hurtUntil = 0;
      gamePlayPlayerClip(scene, "die", false);
    }
    if (scene && scene.player) scene.player.setVelocity(0, 0);
    if (winEl) { winEl.className = "on over"; }
    if (winText) { winText.textContent = ui.gameOver; }
    setStatus(ui.gameOver, "warn");
    ruleDie(scene);
    ruleEnd(scene);
  }
  /* «Al morir» se emite una vez por visita, antes de «al terminar»; mismo
   * orden que Probar (ruleEventsBetween empuja die y luego end). */
  function ruleDie(scene) {
    if (ruleDieFired) return;
    ruleDieFired = true;
    var playerId = spec.player.elementId || "player";
    tkFeelTrigger("death", [playerId]);
    ruleRunEvent({
      kind: "disappear",
      elementId: playerId,
      entity: ruleEntityFor(playerId),
      reason: "defeat"
    }, scene);
    ruleRunEvent({ kind: "die", elementId: playerId }, scene);
  }
  function ruleEnd(scene) {
    if (ruleEndFired) return;
    ruleEndFired = true;
    /* «Al terminar» (meta, derrota, carrera): récord y última escena. */
    tkSaveTouch(state.sceneId, spec.sceneName, state.score);
    ruleRunEvent({ kind: "end" }, scene);
  }
  function ruleFindSprite(id, scene) {
    if (!scene) return null;
    var playerId = spec.player.elementId || "player";
    if (id === playerId || id === "player") {
      return { sprite: scene.player, anims: scene.playerAnims || null };
    }
    var enemies = scene.enemyItems || [];
    for (var i = 0; i < enemies.length; i++) {
      var enemy = enemies[i];
      if (enemy.gone) continue;
      if (enemy.id === id || enemy.blueprintId === id) {
        return { sprite: enemy.sprite, anims: enemy.anims || null };
      }
    }
    var allies = scene.allyItems || [];
    for (var a = 0; a < allies.length; a++) {
      if (allies[a].rect && allies[a].rect.id === id) {
        return { sprite: allies[a].sprite, anims: allies[a].anims || null };
      }
    }
    return null;
  }
  /* Objetos decorativos registrados al crear la escena: botones de menú,
   * formas y fondos. Mostrar/ocultar y mover sólo tocan estos props. */
  function ruleDecorSprite(id, scene) {
    if (!scene || !scene.ruleSprites) return null;
    return scene.ruleSprites[id] || null;
  }
  function ruleMoveDecor(id, dx, dy, scene) {
    var sprite = ruleDecorSprite(id, scene);
    if (!sprite) return;
    var off = state.ruleOffsets[id] || { dx: 0, dy: 0 };
    state.ruleOffsets[id] = { dx: off.dx + dx, dy: off.dy + dy };
    if (scene.rulePathIds && scene.rulePathIds[id]) return;
    if (typeof sprite.x === "number") sprite.x += dx;
    if (typeof sprite.y === "number") sprite.y += dy;
  }
  /* Bindings de la ejecución: el dueño (si la regla es de un objeto), la
   * escena y todas las variables con nombre de código. */
  function ruleScriptBindings(script) {
    var base = spec.scriptBindings;
    if (!base) return null;
    var ownerId = script && script.self && script.self.id ? script.self.id : null;
    return {
      objeto: ownerId && base.byId ? (base.byId[ownerId] || null) : null,
      escena: base.escena || { nombre: spec.sceneName },
      variables: base.variables || {}
    };
  }
  function ruleRunScript(script, scene) {
    var code = script && script.code;
    if (typeof code !== "string" || !code || typeof Worker === "undefined" || typeof Blob === "undefined") {
      setStatus(ui.ruleScriptFailed, "warn");
      return;
    }
    var worker = null;
    var url = null;
    var finished = false;
    try {
      var blob = new Blob([RULE_SANDBOX_SOURCE], { type: "text/javascript" });
      url = URL.createObjectURL(blob);
      worker = new Worker(url);
      var timer = setTimeout(function () {
        if (finished) return;
        finished = true;
        try { worker.terminate(); } catch (e) {}
        try { URL.revokeObjectURL(url); } catch (e) {}
        setStatus(ui.ruleScriptFailed, "warn");
      }, RULE_SCRIPT_TIMEOUT);
      worker.onmessage = function (event) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        try { worker.terminate(); } catch (e) {}
        try { URL.revokeObjectURL(url); } catch (e) {}
        var data = event.data || {};
        if (data.ok) {
          ruleApply(tkRuleScriptOutcome(data.value), scene);
          /* El guion corre fuera del cuadro (worker): sus banderas y señales
           * encolan sucesos anidados que ruleBeginFrame vaciaría antes de
           * drenarse. Mismo drenaje que ruleRunRule para que la cascada de
           * reglas funcione igual que en Probar. */
          if (ruleQueue.length > 0) ruleFlush(scene);
        } else setStatus(ui.ruleScriptFailed, "warn");
      };
      worker.onerror = function () {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        try { worker.terminate(); } catch (e) {}
        try { URL.revokeObjectURL(url); } catch (e) {}
        setStatus(ui.ruleScriptFailed, "warn");
      };
      var scriptCtx = ruleContext();
      if (script.event) scriptCtx.event = script.event;
      if (script.self) scriptCtx.self = script.self;
      if (script.other) scriptCtx.other = script.other;
      var bindings = ruleScriptBindings(script);
      scriptCtx.__tkBindings = bindings;
      /* El cuerpo viaja como dato y el runtime compartido lo compila con los
       * mismos parámetros que Probar (objeto, escena, variables). */
      var wrapped = RULE_BINDINGS_RUNTIME +
        "\nreturn tkScriptRun(" + JSON.stringify(code) + ", ctx, ctx.__tkBindings || null);";
      worker.postMessage({ code: wrapped, ctx: scriptCtx, bindings: bindings });
    } catch (e) {
      try { if (worker) worker.terminate(); } catch (inner) {}
      try { if (url) URL.revokeObjectURL(url); } catch (inner) {}
      setStatus(ui.ruleScriptFailed, "warn");
    }
  }
  function ruleApply(out, scene) {
    if (!out) return;
    if (out.restart) {
      state.keepProgress = false;
      state.entry = null;
      if (scene && scene.scene && scene.scene.restart) scene.scene.restart();
      return;
    }
    if (out.exit) {
      try { if (window && window.close) window.close(); } catch (err) { /* el navegador puede bloquearlo */ }
      showHookMessage(ui.exitHint);
      return;
    }
    if (out.score) {
      state.score = Math.max(0, state.score + Math.round(tkRuleNum(out.score)));
      renderScore();
    }
    if (out.lives) {
      state.lives = Math.max(0, Math.min(state.maxLives, state.lives + Math.round(out.lives)));
      renderLives();
      if (state.lives <= 0 && !state.over) ruleGameOver(scene);
    }
    if (out.message) showHookMessage(out.message);
    if (out.sound) {
      var target = out.sound.target || spec.player.elementId || "player";
      var bank = spec.soundBank || {};
      var sounds = bank[target] || bank[spec.player.elementId] || bank.player || null;
      if (sounds && sounds[out.sound.cue]) playSound(sounds[out.sound.cue], "rule");
    }
    if (out.animation) {
      var animTarget = out.animation.target && out.animation.target !== "player"
        ? out.animation.target
        : (spec.player.elementId || "player");
      var found = ruleFindSprite(animTarget, scene);
      if (found && found.sprite && found.anims && found.anims[out.animation.clip]) {
        found.sprite.anims.play(found.anims[out.animation.clip], true);
        /* clipEnd sólo para clips NO bucle: una animación nueva de la misma
         * entidad cancela el aviso pendiente (secuencia por entidad). */
        var clipDef = found.anims[out.animation.clip];
        var clipSeq = (ruleClipSeq[animTarget] || 0) + 1;
        ruleClipSeq[animTarget] = clipSeq;
        if (clipDef && clipDef.loop !== true) {
          var clipFrames = Math.abs((clipDef.to || 0) - (clipDef.from || 0)) + 1;
          var clipMs = Math.max(0, clipFrames / (clipDef.fps || 10) * 1000);
          var clipName = out.animation.clip;
          if (scene && scene.time && scene.time.delayedCall) {
            scene.time.delayedCall(clipMs, function () {
              if (ruleClipSeq[animTarget] !== clipSeq) return;
              ruleRunEvent({
                kind: "clipEnd",
                elementId: animTarget,
                clip: clipName,
                entity: ruleEntityFor(animTarget)
              }, playSceneRef);
            });
          }
        }
      }
    }
    /* Banderas: escribir sólo si el valor cambia de verdad y avisar con el
     * valor anterior y el nuevo. Señales: se encolan para las demás reglas. */
    if (out.flags && out.flags.length) {
      for (var fi = 0; fi < out.flags.length; fi++) {
        var change = out.flags[fi] || {};
        var flagName = String(change.name == null ? "" : change.name).slice(0, 40);
        if (!flagName) continue;
        var flagValue = change.value;
        var before = state.flags[flagName];
        if (before === flagValue && typeof before === typeof flagValue) continue;
        state.flags[flagName] = flagValue;
        ruleEmitNested({
          kind: "flag",
          flag: {
            name: flagName,
            from: before === undefined ? null : before,
            to: flagValue
          }
        }, scene);
      }
    }
    if (out.signals) {
      for (var si = 0; si < out.signals.length; si++) {
        var signalName = String(out.signals[si] == null ? "" : out.signals[si]).slice(0, 40);
        if (signalName) ruleEmitNested({ kind: "signal", signal: signalName }, scene);
      }
    }
    if (out.visibility) {
      var decor = ruleDecorSprite(out.visibility.target, scene);
      if (decor && decor.setVisible) decor.setVisible(out.visibility.visible !== false);
      state.ruleHidden[out.visibility.target] = out.visibility.visible === false;
    }
    if (out.moves) {
      for (var mi = 0; mi < out.moves.length; mi++) {
        ruleMoveDecor(
          out.moves[mi].target,
          tkRuleNum(out.moves[mi].dx),
          tkRuleNum(out.moves[mi].dy),
          scene
        );
      }
    }
    if (out.video) applyVideoCommand(out.video, scene);
    if (out.script && out.script.code) ruleRunScript(out.script, scene);
    if (out.pause === true) {
      tkQualitySetPaused(true);
    } else if (out.pause === false) {
      tkQualitySetPaused(false);
    }
    if (out.nav) {
      if (out.nav.kind === "back") {
        var previous = null;
        for (var v = state.visited.length - 1; v >= 0; v--) {
          if (state.visited[v] !== state.sceneId) { previous = state.visited[v]; break; }
        }
        if (previous && sceneSpecOf(previous)) {
          navigateToScene({ targetSceneId: previous, entry: null });
        } else {
          setStatus(ui.ruleMissing, "warn");
        }
      } else {
        var rawTarget = String(out.nav.target == null ? "" : out.nav.target).trim();
        if (rawTarget.charAt(0) === "@") rawTarget = rawTarget.slice(1).trim();
        var targetId = sceneAliases[rawTarget] || null;
        if (targetId && sceneSpecOf(targetId)) {
          navigateToScene({ targetSceneId: targetId, entry: null });
        } else {
          setStatus(ui.ruleMissing, "warn");
        }
      }
    }
  }
  function ruleRunRule(rule, event, scene) {
    var out = tkRuleApply([rule], event, ruleContext(event), ruleFired);
    for (var i = 0; i < out.fired.length; i++) ruleFired[out.fired[i]] = true;
    ruleApply(out, scene);
    if (ruleQueue.length > 0) ruleFlush(scene);
    return out;
  }
  function ruleRunEventNow(event, scene) {
    /* Registro acotado para la sonda: últimos N sucesos con su payload. */
    var log = state.ruleEvents || (state.ruleEvents = []);
    var entry = tkRuleEventPayload(event);
    entry.t = Math.round(state.t * 1000) / 1000;
    log.push(entry);
    if (log.length > RULE_EVENT_LOG_MAX) log.splice(0, log.length - RULE_EVENT_LOG_MAX);
    var rules = ruleRulesFor(event);
    var out = tkRuleApply(rules, event, ruleContext(event), ruleFired);
    for (var i = 0; i < out.fired.length; i++) ruleFired[out.fired[i]] = true;
    ruleApply(out, scene);
    return out;
  }
  /* Un suceso entra en la cola de la escena y se resuelve en orden FIFO. Las
   * señales encoladas heredan profundidad+1; más allá de RULE_SIGNAL_DEPTH se
   * descartan (guardia anti-recursión) y el tope por fotograma corta el resto. */
  function ruleFlush(scene) {
    if (ruleFlushing) return null;
    ruleFlushing = true;
    var last = null;
    while (ruleQueue.length > 0 && ruleFrameEvents < RULE_EVENT_BUDGET) {
      var item = ruleQueue.shift();
      if (item.depth > RULE_SIGNAL_DEPTH) continue;
      ruleDepth = item.depth;
      last = ruleRunEventNow(item.event, item.scene || scene);
      ruleFrameEvents += 1;
      if (state.over || state.won || state.navBusy) break;
    }
    ruleQueue.length = 0;
    ruleDepth = 0;
    ruleFlushing = false;
    return last;
  }
  function ruleRunEvent(event, scene) {
    ruleQueue.push({ event: event, scene: scene, depth: 0 });
    return ruleFlush(scene);
  }
  /* Suceso interno (bandera o señal) que nace de una acción ya aplicada. */
  function ruleEmitNested(event, scene) {
    ruleQueue.push({ event: event, scene: scene || playSceneRef, depth: ruleDepth + 1 });
  }
  function ruleBeginFrame() {
    ruleFrameEvents = 0;
    ruleQueue.length = 0;
    ruleDepth = 0;
    ruleFlushing = false;
  }
  /* Identidad de una copia: hereda del molde (template/blueprint) y conserva
   * su id vivo; el filtro por id del molde también la encuentra. */
  function ruleTemplateEntity(copyId, templateId, fallbackType, fallbackName) {
    var map = spec.ruleEntities || {};
    var base = (templateId && map[templateId]) || { id: templateId || copyId, type: fallbackType };
    return Object.assign({}, base, {
      id: copyId,
      name: base.name || fallbackName || "",
      blueprintId: templateId || ""
    });
  }
  function ruleEntityFor(id) {
    var map = spec.ruleEntities || {};
    var playerId = spec.player.elementId || "player";
    if (id === playerId || id === "player") {
      return map[id] || { id: id, type: "character", role: "player" };
    }
    var direct = map[id];
    if (direct) return direct;
    function templateOfEmitter(emitterId) {
      if (!emitterId) return "";
      var list = spec.emitters || [];
      for (var e = 0; e < list.length; e++) {
        if (list[e].id === emitterId && list[e].template) return list[e].template.id || "";
      }
      return "";
    }
    var scene = playSceneRef;
    if (scene) {
      var enemies = scene.enemyItems || [];
      for (var i = 0; i < enemies.length; i++) {
        var enemy = enemies[i];
        if (enemy.id === id) {
          var enemyTemplate = enemy.blueprintId || templateOfEmitter(enemy.emitterId);
          return ruleTemplateEntity(id, enemyTemplate, "enemy", enemy.name);
        }
      }
      var coins = scene.coinItems || [];
      for (var c = 0; c < coins.length; c++) {
        if (coins[c].rect && coins[c].rect.id === id) {
          return ruleTemplateEntity(
            id,
            templateOfEmitter(coins[c].emitterId),
            "object",
            coins[c].rect.name
          );
        }
      }
      var allies = scene.allyItems || [];
      for (var a = 0; a < allies.length; a++) {
        if (allies[a].rect && allies[a].rect.id === id) {
          return ruleTemplateEntity(
            id,
            templateOfEmitter(allies[a].emitterId),
            "character",
            allies[a].rect.name
          );
        }
      }
    }
    return { id: id };
  }
  /* appear al arrancar: jugador y piezas de diseño vivas de la escena. */
  function ruleSceneStart(scene) {
    var list = spec.startEntities || [];
    for (var i = 0; i < list.length; i++) {
      var info = list[i];
      ruleRunEvent({ kind: "appear", elementId: info.id, entity: info, reason: "start" }, scene);
    }
  }
  /* Ciclo de vida de las entidades vivas: copias de emisor y oleadas nacen,
   * las derrotas/retiradas y las recogidas desaparecen. Un diff por fotograma
   * contra la foto sembrada al crear la escena; el orden recorre las listas
   * vivas, igual que playLifecycleEvents en Probar. */
  function ruleLifecycleStep(scene) {
    var alive = state.ruleAlive;
    if (!alive) return;
    var i, id;
    var enemies = scene.enemyItems || [];
    var seenE = {};
    for (i = 0; i < enemies.length; i++) {
      if (enemies[i].gone) continue;
      seenE[enemies[i].id] = true;
      if (alive.enemies[enemies[i].id]) continue;
      alive.enemies[enemies[i].id] = true;
      ruleRunEvent({
        kind: "appear",
        elementId: enemies[i].id,
        entity: ruleEntityFor(enemies[i].id),
        reason: "spawn"
      }, scene);
    }
    for (id in alive.enemies) {
      if (!Object.prototype.hasOwnProperty.call(alive.enemies, id) || seenE[id]) continue;
      delete alive.enemies[id];
      var gone = null;
      for (i = 0; i < enemies.length; i++) {
        if (enemies[i].id === id) { gone = enemies[i]; break; }
      }
      var retired = !!gone && gone.hp > 0 && (
        gone.wave > 0 || (gone.until > 0 && !gone.boss) ||
        (gone.homing && gone.homing.expired === true)
      );
      ruleRunEvent({
        kind: "disappear",
        elementId: id,
        entity: ruleEntityFor(id),
        reason: retired ? "retire" : "defeat"
      }, scene);
    }
    var coins = scene.coinItems || [];
    var seenC = {};
    for (i = 0; i < coins.length; i++) {
      var cid = coins[i].rect && coins[i].rect.id;
      if (!cid || coins[i].taken) continue;
      seenC[cid] = true;
      if (alive.coins[cid]) continue;
      alive.coins[cid] = true;
      ruleRunEvent({
        kind: "appear",
        elementId: cid,
        entity: ruleEntityFor(cid),
        reason: "spawn"
      }, scene);
    }
    for (id in alive.coins) {
      if (!Object.prototype.hasOwnProperty.call(alive.coins, id) || seenC[id]) continue;
      delete alive.coins[id];
      ruleRunEvent({
        kind: "disappear",
        elementId: id,
        entity: ruleEntityFor(id),
        reason: "pickup"
      }, scene);
    }
    var allies = scene.allyItems || [];
    var seenA = {};
    for (i = 0; i < allies.length; i++) {
      var aid = allies[i].rect && allies[i].rect.id;
      if (!aid) continue;
      seenA[aid] = true;
      if (alive.allies[aid]) continue;
      alive.allies[aid] = true;
      ruleRunEvent({
        kind: "appear",
        elementId: aid,
        entity: ruleEntityFor(aid),
        reason: "spawn"
      }, scene);
    }
    for (id in alive.allies) {
      if (!Object.prototype.hasOwnProperty.call(alive.allies, id) || seenA[id]) continue;
      delete alive.allies[id];
      ruleRunEvent({
        kind: "disappear",
        elementId: id,
        entity: ruleEntityFor(id),
        reason: "retire"
      }, scene);
    }
  }
  function ruleTimerStep(scene) {
    var rules = ruleAllTimerRules();
    var due = tkRuleTimers(rules, state.t, ruleTimers, ruleFired);
    for (var i = 0; i < due.length; i++) {
      ruleRunRule(due[i], { kind: "timer" }, scene);
      if (state.over || state.won) break;
    }
  }
  /* Zonas (#38): flancos enter/exit e inside con cadencia de 1 s por zona.
   * tkZoneEvents es el espejo de zoneOverlapEvents (Probar); la caja del
   * jugador ya lleva el inset de hitbox (tkFitBody) y la zona se inseta con
   * tkHitboxRect: el mismo solapamiento que rectsOverlap en Probar. */
  function ruleZoneStep(scene) {
    var zones = spec.zones || [];
    if (!zones.length || !scene.player || !scene.player.body) return;
    var body = scene.player.body;
    for (var i = 0; i < zones.length; i++) {
      var zone = zones[i];
      var zr = tkHitboxRect(zone);
      var now = body.x < zr.x + zr.w && body.x + body.width > zr.x &&
        body.y < zr.y + zr.h && body.y + body.height > zr.y;
      var prev = state.zoneInside[zone.id] === true;
      var zs = tkZoneEvents(
        prev,
        now,
        state.t,
        state.zoneInsideAt[zone.id] == null ? null : state.zoneInsideAt[zone.id]
      );
      state.zoneInside[zone.id] = now;
      state.zoneInsideAt[zone.id] = zs.lastInside;
      for (var e = 0; e < zs.events.length; e++) {
        var zkind = zs.events[e];
        if (zkind === "enter") ruleRunEvent({ kind: "enter", elementId: zone.id }, scene);
        else if (zkind === "inside") ruleRunEvent({ kind: "inside", elementId: zone.id }, scene);
        else if (zkind === "exit") ruleRunEvent({ kind: "exit", elementId: zone.id }, scene);
        if (state.over || state.won || state.navBusy || state.paused) return;
      }
    }
  }
  function ruleTapTarget(x, y, scene) {
    function hit(rect) {
      return rect && x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
    }
    var i;
    var enemies = scene.enemyItems || [];
    for (i = 0; i < enemies.length; i++) {
      if (!enemies[i].gone && hit(enemies[i])) return enemies[i].id;
    }
    var coins = scene.coinItems || [];
    for (i = 0; i < coins.length; i++) {
      if (!coins[i].taken && hit(coins[i].rect)) return coins[i].rect.id || null;
    }
    var hazards = scene.hazardItems || [];
    for (i = 0; i < hazards.length; i++) if (hit(hazards[i].rect)) return hazards[i].rect.id || null;
    var goals = scene.goalItems || [];
    for (i = 0; i < goals.length; i++) if (hit(goals[i])) return goals[i].id || null;
    var navs = scene.navItems || [];
    for (i = 0; i < navs.length; i++) if (!state.ruleHidden[navs[i].id] && hit(navs[i])) return navs[i].id || null;
    if (spec.player.elementId && !state.ruleHidden[spec.player.elementId] && hit({
      x: scene.player.x - spec.player.w / 2,
      y: scene.player.y - spec.player.h / 2,
      w: spec.player.w,
      h: spec.player.h
    })) return spec.player.elementId;
    for (i = 0; i < (spec.statics || []).length; i++) {
      var st = spec.statics[i];
      if (state.ruleHidden[st.id]) continue;
      var off = state.ruleOffsets[st.id];
      if (hit({
        x: st.x + (off ? off.dx : 0),
        y: st.y + (off ? off.dy : 0),
        w: st.w,
        h: st.h
      })) return st.id;
    }
    for (i = 0; i < (spec.solids || []).length; i++) if (hit(spec.solids[i])) return spec.solids[i].id;
    /* Fondos y decoraciones de capa completa también son botones de menú:
     * mismo orden que Probar (visuals al final) y respetan oculto/movido. */
    for (i = 0; i < (spec.backgrounds || []).length; i++) {
      var bg = spec.backgrounds[i];
      if (state.ruleHidden[bg.id]) continue;
      var bgOff = state.ruleOffsets[bg.id];
      if (hit({
        x: bg.x + (bgOff ? bgOff.dx : 0),
        y: bg.y + (bgOff ? bgOff.dy : 0),
        w: bg.w,
        h: bg.h
      })) return bg.id;
    }
    return null;
  }
  function renderWaves() {
    if (!extraEl || !spec.waves || !state.waves) return;
    var w = state.waves;
    var text;
    if (w.boss && w.boss.active) {
      text = ui.boss + " " + w.boss.name + " \u00b7 " +
        (w.boss.down ? ui.bossDown : w.boss.hp + "/" + w.boss.maxHp);
    } else if (w.done) {
      text = ui.wave + " " + Math.max(0, spec.waves.total) + "/" + spec.waves.total;
    } else {
      text = ui.wave + " " + w.index + "/" + spec.waves.total;
    }
    if (extraEl.textContent !== text) extraEl.textContent = text;
  }
  function renderRace() {
    if (!extraEl || !state.race) return;
    var race = state.race;
    var text = ui.raceLaps
      .replace("{n}", String(Math.min(race.laps + 1, race.totalLaps)))
      .replace("{t}", String(race.totalLaps)) +
      " \u00b7 " + ui.raceTime.replace("{t}", race.time.toFixed(2));
    if (!race.finished) text += " \u00b7 " + raceNextLabel(race);
    if (extraEl.textContent !== text) extraEl.textContent = text;
  }
  function raceNextLabel(race) {
    if (!race) return "";
    var next = race.next >= race.checkpoints.length - 1 ? ui.goal : String(race.next + 1);
    return ui.raceNext.replace("{n}", next);
  }
  /* Altímetro del auto-scroll (Vuelo 1945): metros recorridos desde el arranque
   * abajo (10 px = 1 m). Mismo valor que muestran Probar y preview. */
  function renderAltitude() {
    if (!altEl) return;
    if (!spec.camera || !(spec.camera.autoScrollSpeed > 0) || state.camStartY == null || !state.camera) {
      if (altEl.textContent !== "") altEl.textContent = "";
      return;
    }
    var meters = Math.max(0, Math.round((state.camStartY - state.camera.y) / 10));
    var text = ui.altitude.replace("{m}", String(meters));
    if (altEl.textContent !== text) altEl.textContent = text;
  }
  function goalOpenNow() {
    /* Sokoban: la salida sólo se abre cuando todas las placas están cubiertas. */
    if (spec.sokoban && !(state.sk && state.sk.won)) return false;
    var pickupOpen = !spec.goalNeedsAllPickups || state.taken >= state.total;
    var bossOpen = !spec.waves || !spec.waves.hasBoss || !!(state.waves && state.waves.boss && state.waves.boss.down);
    return waveGoalOpen(spec.waves ? spec.waves.goal : "pickups", pickupOpen, bossOpen);
  }
  function idleStatus() {
    if (!spec.goals.length) { setStatus(ui.noGoal, ""); return; }
    if (goalOpenNow()) { setStatus(ui.open, "ok"); return; }
    var bossOpen = !spec.waves || !spec.waves.hasBoss || !!(state.waves && state.waves.boss && state.waves.boss.down);
    if (!bossOpen) { setStatus(ui.bossLocked, "warn"); return; }
    /* Sokoban: el aviso de salida bloqueada habla de placas, no de recogibles
     * (mismo texto que el banner de Probar). */
    if (spec.sokoban && !(state.sk && state.sk.won)) {
      setStatus(
        (spec.es !== false
          ? "La salida se abre al cubrir todas las placas: "
          : "The exit opens once every plate is covered: ") +
          (state.sk ? state.sk.covered : 0) + "/" + spec.sokoban.plates.length,
        "warn"
      );
      return;
    }
    setStatus(ui.needAll + " (" + state.taken + "/" + state.total + ")", "");
  }
  function doWin(scene) {
    if (state.won) return;
    state.won = true;
    backdropEvent("flash", 0.4);
    if (winEl) winEl.className = "on";
    if (winText) winText.textContent = ui.win;
    setStatus(ui.win, "win");
    if (scene && scene.player) scene.player.setVelocityX(0);
    ruleEnd(scene);
  }
  function ensureTexture(scene, role, w, h) {
    w = Math.max(6, Math.round(w));
    h = Math.max(6, Math.round(h));
    var key = "vec-" + role + "-" + w + "x" + h;
    if (scene.textures.exists(key)) return key;
    var g = scene.add.graphics();
    if (role === "player") {
      g.fillStyle(0x8b5cf6, 1);
      g.fillTriangle(w * 0.5, 2, w - 4, h - 14, 4, h - 14);
      g.fillStyle(0xf59e0b, 1);
      g.fillCircle(w * 0.5, h * 0.4, Math.max(2, Math.min(w, h) * 0.12));
    } else if (role === "enemy") {
      g.fillStyle(0xf87171, 1);
      g.fillTriangle(w * 0.5, 3, w - 3, h * 0.5, 3, h * 0.5);
      g.fillTriangle(w * 0.5, h - 3, w - 3, h * 0.5, 3, h * 0.5);
    } else if (role === "coin") {
      g.fillStyle(0xfbbf24, 1);
      g.fillCircle(w * 0.5, h * 0.5, Math.max(3, Math.min(w, h) * 0.48));
      g.fillStyle(0x92400e, 1);
      g.fillCircle(w * 0.5, h * 0.5, Math.max(1, Math.min(w, h) * 0.16));
    } else if (role === "hazard") {
      g.fillStyle(0xef4444, 1);
      g.fillTriangle(w * 0.5, 2, w - 2, h - 2, 2, h - 2);
      g.fillStyle(0xfef2f2, 1);
      g.fillRect(w * 0.45, h * 0.35, Math.max(2, w * 0.1), Math.max(4, h * 0.4));
    } else {
      g.fillStyle(0x94a3b8, 1);
      g.fillRect(0, 0, w, h);
    }
    g.generateTexture(key, w, h);
    g.destroy();
    return key;
  }
  function fitImage(img, w, h) {
    var fw = img.width || w;
    var fh = img.height || h;
    var scale = Math.min(w / fw, h / fh);
    img.setDisplaySize(Math.max(1, Math.round(fw * scale)), Math.max(1, Math.round(fh * scale)));
  }
  function textureKey(scene, image, role, w, h) {
    return image && scene.textures.exists(image) ? image : ensureTexture(scene, role, w, h);
  }
  function sheetOf(key) {
    var list = spec.sheets || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].key === key) return list[i];
    }
    return null;
  }
  /* repeatAlways fuerza el bucle: la decoración animada reproduce su idle
   * en bucle aunque el clip se haya guardado sin loop. */
  function ensureAnims(scene, sheet, prefix, repeatAlways) {
    var out = {};
    if (!sheet) return out;
    for (var i = 0; i < sheet.clips.length; i++) {
      var clip = sheet.clips[i];
      // Una animación por hoja: sin el id de la hoja, el primer enemigo creaba
      // «enemy_walk» y los demás reutilizaban su sprite (águila para todos).
      var key = prefix + sheet.key + "_" + clip.name;
      if (!scene.anims.exists(key)) {
        var frames = [];
        for (var f = 0; f < clip.frames.length; f++) {
          frames.push({ key: sheet.key, frame: clip.frames[f] });
        }
        scene.anims.create({ key: key, frames: frames, frameRate: clip.fps, repeat: repeatAlways || clip.loop ? -1 : 0 });
      }
      if (clip.markers && clip.markers.length) {
        scene.__tropikalClipMarkers = scene.__tropikalClipMarkers || {};
        var byFrame = scene.__tropikalClipMarkers[key] || {};
        for (var m = 0; m < clip.markers.length; m++) {
          var marker = clip.markers[m];
          var abs = clip.frames[marker.frame];
          if (typeof abs !== "number") continue;
          byFrame[abs] = byFrame[abs] || [];
          byFrame[abs].push(marker);
        }
        scene.__tropikalClipMarkers[key] = byFrame;
      }
      out[clip.name] = key;
    }
    return out;
  }

  function directionalClipDirection(vx, vy) {
    if (!(Math.abs(vx) > 1e-6) && !(Math.abs(vy) > 1e-6)) return null;
    var ax = Math.abs(vx), ay = Math.abs(vy);
    var diagonal = Math.min(ax, ay) >= Math.max(ax, ay) * 0.41421356237 && ax > 1e-6 && ay > 1e-6;
    var x = vx > 0 ? "right" : vx < 0 ? "left" : "";
    var y = vy > 0 ? "down" : vy < 0 ? "up" : "";
    if (diagonal) return y + "-" + x;
    if (ax >= ay) return x || y;
    return y || x;
  }
  function directionalClipSigns(name) {
    return {
      x: name.indexOf("right") >= 0 ? 1 : name.indexOf("left") >= 0 ? -1 : 0,
      y: name.indexOf("down") >= 0 ? 1 : name.indexOf("up") >= 0 ? -1 : 0
    };
  }
  function directionalClipVariant(clips, base, dir) {
    var variants = [];
    for (var name in clips) {
      if (name.indexOf(base + "-") === 0) variants.push(name);
    }
    if (!variants.length) return null;
    var target = directionalClipSigns(dir);
    function score(name) {
      var signs = directionalClipSigns(name.slice(base.length + 1));
      var value = 0;
      if (target.x !== 0 && signs.x === target.x) value += 3;
      if (target.y !== 0 && signs.y === target.y) value += 2;
      if (target.x === 0 && signs.x === 0) value += 1;
      if (target.y === 0 && signs.y === 0) value += 1;
      return value;
    }
    variants.sort(function (a, b) { return score(b) - score(a) || (a < b ? -1 : a > b ? 1 : 0); });
    return variants[0];
  }
  function resolveDirectionalClipJS(clips, base, fallback, vx, vy) {
    var dir = directionalClipDirection(vx, vy);
    if (dir) {
      var specific = base + "-" + dir;
      if (clips && clips[specific]) return { clip: specific, flipX: false, direction: dir };
    }
    if (clips && clips[base]) {
      var baseFlip = dir === "left" || dir === "up-left" || dir === "down-left";
      return { clip: base, flipX: baseFlip, direction: dir };
    }
    if (dir && clips) {
      var variant = directionalClipVariant(clips, base, dir);
      if (variant) {
        var target = directionalClipSigns(dir);
        var source = directionalClipSigns(variant.slice(base.length + 1));
        return { clip: variant, flipX: target.x !== 0 && source.x !== target.x, direction: dir };
      }
    }
    var fallbackFlip = dir === "left" || dir === "up-left" || dir === "down-left";
    var clip = fallback && clips && clips[fallback] ? fallback : base;
    return { clip: clip, flipX: fallbackFlip, direction: dir };
  }


  function tkEntityFrameDest(bw, bh, fw, fh, body, ground) {
    if (body && body.w > 0 && body.h > 0) {
      var bs = bh / body.h;
      var bwid = fw * bs;
      var bhgt = fh * bs;
      return {
        x: (bw - body.w * bs) / 2 - body.x * bs,
        y: bh - (body.y + body.h) * bs,
        w: bwid,
        h: bhgt
      };
    }
    var scale = bh / Math.max(1, fh);
    var w = fw * scale;
    var h = fh * scale;
    var foot = (ground != null && ground > 0 ? Math.min(fh, ground) : fh);
    return { x: (bw - w) / 2, y: bh - foot * scale, w: w, h: h };
  }


  var tkGroundCache = {};
  function tkGroundedClip(clip) {
    return !!clip && !/jump|fall|climb|air|fly|swim|hang/i.test(clip);
  }
  function tkFrameGrounds(anim, image) {
    var key = anim && anim.sheet;
    if (!key || !image || !image.naturalWidth) return null;
    if (Object.prototype.hasOwnProperty.call(tkGroundCache, key)) return tkGroundCache[key];
    try {
      var canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      var ctx = canvas.getContext("2d");
      if (!ctx) { tkGroundCache[key] = null; return null; }
      ctx.drawImage(image, 0, 0);
      var data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      var grounds = [];
      for (var row = 0; row < anim.rows; row++) {
        for (var col = 0; col < anim.columns; col++) {
          var last = -1;
          for (var y = anim.frame_h - 1; y >= 0 && last < 0; y--) {
            for (var x = 0; x < anim.frame_w; x++) {
              var offset = (((row * anim.frame_h + y) * canvas.width) + (col * anim.frame_w + x)) * 4 + 3;
              if (data[offset] > 4) { last = y; break; }
            }
          }
          grounds.push(last >= 0 ? last + 1 : null);
        }
      }
      tkGroundCache[key] = grounds;
      return grounds;
    } catch (e) {
      tkGroundCache[key] = null;
      return null;
    }
  }


  /* Caja de colisión efectiva: el rect de diseño insetado por properties.hitbox
   * (fracciones 0..1 de la celda; tkHitboxRect = insetRect en lib/hitboxTrim). */
  function tkHitboxRect(r) {
    var hb = r && r.hitbox;
    if (!hb || !(hb.w > 0) || !(hb.h > 0) || hb.w > 1 || hb.h > 1) return r;
    var hx = hb.x > 0 ? hb.x : 0, hy = hb.y > 0 ? hb.y : 0;
    if (hx + hb.w > 1.0001 || hy + hb.h > 1.0001) return r;
    if (hx === 0 && hy === 0 && hb.w === 1 && hb.h === 1) return r;
    return { x: r.x + hx * r.w, y: r.y + hy * r.h, w: hb.w * r.w, h: hb.h * r.h };
  }


  /* Snapshot de actores con ruta (state.visuals). Reusa el array y sus
   * objetos: sólo asigna al crecer la membresía. Mismos campos y orden. */
  function tkFrameVisuals(out, actors) {
    if (!out || typeof out.length !== "number") out = [];
    var n = actors.length;
    for (var i = 0; i < n; i++) {
      var actor = actors[i];
      var item = out[i];
      if (!item) item = out[i] = { x: 0, y: 0, rotation: 0, flipX: false, flipY: false };
      item.x = Math.round(actor.sprite.x);
      item.y = Math.round(actor.sprite.y);
      item.rotation = Math.round(((actor.rotation || 0) + (actor.routeAngle || 0)) * 10) / 10;
      item.flipX = (actor.flipX === true) !== (actor.routeFlipX === true);
      item.flipY = (actor.flipY === true) !== (actor.routeFlipY === true);
    }
    out.length = n;
    return out;
  }

  /* Snapshot de plataformas móviles (state.platforms), mismos campos. */
  function tkFramePlatforms(out, platforms) {
    if (!out || typeof out.length !== "number") out = [];
    var n = platforms.length;
    for (var i = 0; i < n; i++) {
      var p = platforms[i];
      var item = out[i];
      if (!item) item = out[i] = { id: null, x: 0, y: 0, flipX: false, flipY: false, rotation: 0 };
      item.id = p.id;
      item.x = Math.round(p.x);
      item.y = Math.round(p.y);
      item.flipX = (p.flipX === true) !== (p.routeFlipX === true);
      item.flipY = (p.flipY === true) !== (p.routeFlipY === true);
      item.rotation = Math.round(((p.rotation || 0) + (p.routeAngle || 0)) * 10) / 10;
    }
    out.length = n;
    return out;
  }

  /* Sólidos cenitales: los estáticos se resuelven UNA vez (identidad + tamaño
   * de la fuente) y se copian por referencia a dos arrays scratch, uno para
   * tdBaseSolids (muros) y otro para tdSolids (muros + cajas sokoban). Ningún
   * llamador retiene el array más allá del paso. */
  function tkFrameSolidRects() {
    var staticsSource = null;
    var staticsLen = -1;
    var staticsRects = [];
    var baseOut = [];
    var allOut = [];
    function staticsOf(statics) {
      if (statics === staticsSource && statics.length === staticsLen) return staticsRects;
      staticsSource = statics;
      staticsLen = statics.length;
      staticsRects.length = 0;
      for (var i = 0; i < statics.length; i++) staticsRects.push(tkHitboxRect(statics[i]));
      return staticsRects;
    }
    function fill(out, statics, moving, boxes) {
      out.length = 0;
      var rects = staticsOf(statics);
      for (var i = 0; i < rects.length; i++) out.push(rects[i]);
      for (var j = 0; j < moving.length; j++) {
        var m = moving[j];
        if (m.solid === false) continue;
        if (m.w > 0 && m.h > 0) out.push(tkHitboxRect(m));
      }
      if (boxes) {
        for (var bi = 0; bi < boxes.length; bi++) out.push(boxes[bi]);
      }
      return out;
    }
    return {
      base: function (statics, moving) { return fill(baseOut, statics, moving, null); },
      all: function (statics, moving, boxes) { return fill(allOut, statics, moving, boxes); }
    };
  }

  /* Minimapa: mismo dibujo que antes (colores, recorte y orden), pero el
   * contexto se cachea por panel, los puntos se proyectan sin arrays ni
   * objetos intermedios y el repintado se limita a ~10 Hz (§3.3). */
  var TK_FRAME_MINIMAP_MS = 100;
  var tkFrameMinimapAt = -Infinity;
  var tkFrameMinimapScene = null;

  function tkFrameMinimapDot(g, inner, radius, worldW, worldH, wx, wy, color) {
    var rawX = typeof wx === "number" && isFinite(wx) ? wx : 0;
    var rawY = typeof wy === "number" && isFinite(wy) ? wy : 0;
    var nx = worldW > 0 ? Math.max(0, Math.min(1, rawX / worldW)) : 0;
    var ny = worldH > 0 ? Math.max(0, Math.min(1, rawY / worldH)) : 0;
    g.fillStyle = color;
    g.beginPath();
    g.arc(inner.x + nx * inner.w, inner.y + ny * inner.h, radius, 0, Math.PI * 2);
    g.fill();
  }

  function tkFrameMinimap(panels, spec, scene, nowMs, force) {
    var sceneId = spec.sceneId || null;
    if (!force && sceneId === tkFrameMinimapScene && nowMs - tkFrameMinimapAt < TK_FRAME_MINIMAP_MS) return 0;
    tkFrameMinimapScene = sceneId;
    tkFrameMinimapAt = nowMs;
    var drawn = 0;
    var worldW = tkMapPositive(spec.width);
    var worldH = tkMapPositive(spec.height);
    var goals = spec.goals || [];
    for (var i = 0; i < panels.length; i++) {
      var panel = panels[i];
      var canvas = panel.minimapCanvas;
      if (!canvas) continue;
      var g = panel.tkMapCtx || (panel.tkMapCtx = canvas.getContext("2d"));
      if (!g) continue;
      var w = canvas.width;
      var h = canvas.height;
      g.clearRect(0, 0, w, h);
      g.fillStyle = TK_MAP_BG;
      g.fillRect(0, 0, w, h);
      var inner = tkMapInner(w, h);
      g.strokeStyle = TK_MAP_BORDER;
      g.lineWidth = 1;
      g.strokeRect(inner.x + 0.5, inner.y + 0.5, Math.max(1, inner.w - 1), Math.max(1, inner.h - 1));
      var radius = tkMapRadius(inner);
      for (var gi = 0; gi < goals.length; gi++) {
        var goal = goals[gi];
        tkFrameMinimapDot(g, inner, radius, worldW, worldH,
          goal.x + goal.w / 2, goal.y + goal.h / 2, TK_MAP_COLORS.goal);
      }
      if (scene && scene.coinItems) {
        for (var ci = 0; ci < scene.coinItems.length; ci++) {
          var coin = scene.coinItems[ci];
          if (coin.taken) continue;
          tkFrameMinimapDot(g, inner, radius, worldW, worldH,
            coin.rect.x + coin.rect.w / 2, coin.rect.y + coin.rect.h / 2, TK_MAP_COLORS.pickup);
        }
      }
      if (scene && scene.enemyItems) {
        for (var ei = 0; ei < scene.enemyItems.length; ei++) {
          var foe = scene.enemyItems[ei];
          if (foe.gone || foe.active === false || !(foe.hp > 0)) continue;
          tkFrameMinimapDot(g, inner, radius, worldW, worldH,
            foe.sprite ? foe.sprite.x : foe.x, foe.sprite ? foe.sprite.y : foe.y, TK_MAP_COLORS.enemy);
        }
      }
      if (scene && scene.player) {
        tkFrameMinimapDot(g, inner, radius, worldW, worldH,
          scene.player.x, scene.player.y, TK_MAP_COLORS.player);
      }
      drawn += 1;
    }
    return drawn;
  }

  /* Cuerpo arcade con el inset de alfa (properties.hitbox, fracciones 0..1 de
   * la celda): tamaño y offset en píxeles de origen; el sprite sigue dibujando
   * la celda completa. Espejo de collideX/collideY de Probar y de la previa. */
  function tkFitBody(sprite, w, h, hitbox, sheet) {
    var sx = Math.abs(sprite.scaleX) || 1, sy = Math.abs(sprite.scaleY) || 1;
    var hb = hitbox && hitbox.w > 0 && hitbox.h > 0 && hitbox.w <= 1 && hitbox.h <= 1 ? hitbox : null;
    var bw = hb ? w * hb.w : w, bh = hb ? h * hb.h : h;
    sprite.__tkFit = { w: w, h: h };
    sprite.__tkHb = hb;
    sprite.body.setSize(bw / sx, bh / sy, true);
    if (hb) {
      sprite.body.offset.x += (w * (hb.x || 0) - (w - bw) / 2) / sx;
      sprite.body.offset.y += (h * (hb.y || 0) - (h - bh) / 2) / sy;
    }
    /* fitSheet movió el origen al centro del cuerpo en reposo para que el
     * dibujo llene la caja; el cuerpo arcade se compensa para seguir centrado
     * en la posición del jugador (que es el centro de la caja de diseño). */
    var bodyRef = sheet && sheet.body;
    if (bodyRef && sprite.body) {
      var ox = (bodyRef.x + bodyRef.w / 2) / sheet.frameWidth;
      var oy = (bodyRef.y + bodyRef.h / 2) / sheet.frameHeight;
      sprite.body.offset.x += (ox - 0.5) * sheet.frameWidth;
      sprite.body.offset.y += (oy - 0.5) * sheet.frameHeight;
    } else if (sheet && sprite.body) {
      /* Sin body, fitSheet movió el origen para apoyar la suela visible. El
       * cuerpo de diseño se coloca desde cero (no se suma al offset que dejó
       * setSize ni al de un animationstart anterior): sumar la compensación
       * dos veces hundía al jugador bajo la plataforma. */
      var oxSin = (sprite.originX != null ? sprite.originX : 0.5) * sheet.frameWidth;
      var oySin = (sprite.originY != null ? sprite.originY : 0.5) * sheet.frameHeight;
      var hbx = hb ? (hb.x || 0) : 0;
      var hby = hb ? (hb.y || 0) : 0;
      sprite.body.offset.x = (-w / 2 + w * hbx) / sx + oxSin;
      sprite.body.offset.y = (-h / 2 + h * hby) / sy + oySin;
    }
  }

  var GAME_ANIM_FALLBACKS = {
    jumpStart: ["jumpLoop", "jump", "fallStart", "idle"],
    jumpLoop: ["jump", "jumpStart", "fallLoop", "fall", "idle"],
    fallStart: ["fallLoop", "fall", "jumpLoop", "jump", "idle"],
    fallLoop: ["fall", "fallStart", "jump", "idle"],
    crouchWalk: ["crouchIdle", "walk", "idle"],
    crouchIdle: ["crouchWalk", "idle"],
    run: ["walk", "idle"], walk: ["run", "idle"],
    attack: ["idle", "walk", "run"], hurt: ["idle"], die: ["hurt", "idle"],
    climbUp: ["climb", "climbDown", "walk", "idle"],
    climbDown: ["climb", "climbUp", "walk", "idle"],
    idle: ["idle"], climb: ["walk", "idle"], swim: ["walk", "idle"]
  };
  var GAME_ANIM_ALIASES = {
    idle: ["idle", "idle_0"],
    walk: ["walk", "walking"],
    run: ["run", "running"],
    jumpStart: ["jumpStart", "jump_start", "jump_0", "jump"],
    jumpLoop: ["jumpLoop", "jump_loop", "jump"],
    fallStart: ["fallStart", "fall_start", "fall_0", "fall"],
    fallLoop: ["fallLoop", "fall_loop", "fall"],
    crouchIdle: ["crouchIdle", "crouch_idle", "crouch", "idle"],
    crouchWalk: ["crouchWalk", "crouch_walk", "crouch_idle", "walk"],
    attack: ["attack", "punch", "kick", "throw", "shoot"],
    hurt: ["hurt", "hit", "hit_0", "damage"],
    die: ["die", "die_0", "death", "dead"],
    climbUp: ["climbUp", "climb_up", "climb-up", "climb", "ladder", "ladder_up", "ladder-up", "trepar", "escalera", "subir"],
    climbDown: ["climbDown", "climb_down", "climb-down", "climb", "ladder", "ladder_down", "ladder-down", "trepar", "escalera", "bajar"],
    climb: ["climb", "ladder"], swim: ["swim", "swim_0", "swim_1"]
  };
  function gameClipFor(anims, refs, state, fallbacks) {
    if (!anims) return null;
    var ref = refs && refs[state];
    if (ref && anims[ref]) return ref;
    var aliases = GAME_ANIM_ALIASES[state] || [];
    for (var i = 0; i < aliases.length; i++) if (anims[aliases[i]]) return aliases[i];
    var chain = fallbacks || GAME_ANIM_FALLBACKS[state] || [];
    for (var j = 0; j < chain.length; j++) {
      var next = chain[j];
      var nextRef = refs && refs[next];
      if (nextRef && anims[nextRef]) return nextRef;
      var nextAliases = GAME_ANIM_ALIASES[next] || [];
      for (var k = 0; k < nextAliases.length; k++) if (anims[nextAliases[k]]) return nextAliases[k];
    }
    return null;
  }
  /* Clip del ataque según su tipo, espejo de attackClipForKind de Probar:
   * primero el clip elegido en el wizard, luego proyectil→«shoot» y
   * melee→«attack»; sin clip, el ref del rol. */
  function gameAttackClipForKind(anims, refs, kind, preferred) {
    if (!anims) return null;
    if (preferred && anims[preferred]) return preferred;
    var names = kind === "projectile" ? ["shoot", "attack"] : ["attack", "hit", "melee"];
    for (var i = 0; i < names.length; i++) if (anims[names[i]]) return names[i];
    return refs && refs.attack && anims[refs.attack] ? refs.attack : null;
  }
  function gamePlayerState(grounded, moving, vy, airTime, crouch, running, attackTimer, hurtTimer, lost) {
    if (lost) return "die";
    if (hurtTimer > 0) return "hurt";
    if (attackTimer > 0) return "attack";
    if (!grounded) {
      return vy < -10
        ? (airTime < 0.14 ? "jumpStart" : "jumpLoop")
        : (airTime < 0.22 ? "fallStart" : "fallLoop");
    }
    if (crouch) return moving ? "crouchWalk" : "crouchIdle";
    if (moving) return running ? "run" : "walk";
    return "idle";
  }
  /* Un clip del jugador por nombre de estado (hurt/die), con la misma cadena
   * de respaldos que Probar. Se usa al herir y al perder: el die final nunca
   * se sustituye por idle hasta reiniciar. */
  function gamePlayPlayerClip(scene, name, loop) {
    if (!scene || !scene.player || !scene.playerAnims) return;
    var clip = gameClipFor(scene.playerAnims, scene.playerRefs, name) || scene.playerDefaultClip;
    var key = scene.playerAnims[clip] || scene.playerAnims[scene.playerDefaultClip];
    if (!key) return;
    try { scene.player.anims.play(key, loop === true); } catch (e) {}
    state.anim = clip;
  }

  /* Destino del frame de una hoja dentro de su caja: tkEntityFrameDest
   * (entityFrameDest en lib/animationFrames), el contrato común de los tres
   * runtimes. Escala uniforme mandada por el alto de la caja, ancho por
   * proporción de celda; el sprite Phaser sigue centrado en el centro de la
   * caja (su alto de destino ES el alto de la caja, así que centrar y apoyar
   * el pie coinciden) y los estados más anchos desbordan por los lados en vez
   * de encogerse con un Math.min. */
  function tkSheetGround(sprite, sheet) {
    if (!sheet || !sheet.src) return null;
    var frame = sprite.frame;
    if (!frame) return null;
    var abs = typeof frame.textureFrame === "number" ? frame.textureFrame
      : typeof frame.index === "number" ? frame.index : Number(frame.name);
    if (!Number.isFinite(abs)) return null;
    var image = sprite.texture && sprite.texture.getSourceImage
      ? sprite.texture.getSourceImage() : null;
    if (!image) return null;
    var grounds = tkFrameGrounds({
      sheet: sheet.src,
      frame_w: sheet.frameWidth,
      frame_h: sheet.frameHeight,
      columns: sheet.columns,
      rows: sheet.rows
    }, image);
    return grounds ? grounds[abs] : null;
  }
  /* El origen vertical sea el pie del fotograma: el cuerpo manda la escala y,
   * en estados apoyados, la suela visible manda la altura. El cuerpo arcade se
   * compensa para no arrastrar la colisión con el dibujo. Una hoja SIN body
   * (prefabs con la celda entera como caja) también apoya la suela visible:
   * antes se dejaba la celda centrada y los márgenes transparentes hacían
   * flotar al personaje sólo en la vista previa/export, no en Probar. */
  function tkApplySheetGround(sprite, sheet) {
    if (!sheet || !sprite.setOrigin) return;
    var body = sheet.body;
    var ground = null;
    /* Caja de diseño que dejó fitSheet: sin body, el cuerpo arcade se recoloca
     * desde cero en cada cambio de pie; sumar deltas acumulaba la corrección
     * dos veces (el jugador se hundía bajo la plataforma). */
    var caja = sprite.__tkFit;
    var hbCaja = sprite.__tkHb;
    if (body) {
      /* Compatibilidad: el origen de una hoja con body ya se apoyaba en la
       * suela visible de cada fotograma. */
      ground = tkSheetGround(sprite, sheet);
    } else {
      /* Sin body, el pie visible sólo manda en estados apoyados; en salto,
       * caída o escalera la altura la fija la física. */
      var animKey = sprite.anims && sprite.anims.currentAnim ? sprite.anims.currentAnim.key : "";
      if (!animKey || tkGroundedClip(animKey)) ground = tkSheetGround(sprite, sheet);
    }
    if (body) {
      if (ground == null) ground = body.y + body.h;
      var ox = (body.x + body.w / 2) / sheet.frameWidth;
      var oy = (ground - body.h / 2) / sheet.frameHeight;
      var before = sprite.originY;
      sprite.setOrigin(ox, oy);
      if (sprite.body && Number.isFinite(before) && before !== oy) {
        sprite.body.offset.y += (oy - before) * sheet.frameHeight;
      }
      return;
    }
    /* Sin body el sprite se centra en la caja y la celda mide su alto; el
     * origen que apoya el pie visible (o la celda entera si es aéreo) es
     * foot/frameH - 0.5. */
    var foot = ground != null ? ground : sheet.frameHeight;
    var oySinCuerpo = foot / sheet.frameHeight - 0.5;
    sprite.setOrigin(0.5, oySinCuerpo);
    if (sprite.body) {
      if (caja) {
        var sxCaja = Math.abs(sprite.scaleX) || 1;
        var syCaja = Math.abs(sprite.scaleY) || 1;
        var hbx = hbCaja ? (hbCaja.x || 0) : 0;
        var hby = hbCaja ? (hbCaja.y || 0) : 0;
        sprite.body.offset.x = (-caja.w / 2 + caja.w * hbx) / sxCaja + 0.5 * sheet.frameWidth;
        sprite.body.offset.y = (-caja.h / 2 + caja.h * hby) / syCaja + oySinCuerpo * sheet.frameHeight;
      } else {
        var beforeSinCuerpo = sprite.originY;
        if (Number.isFinite(beforeSinCuerpo) && beforeSinCuerpo !== oySinCuerpo) {
          sprite.body.offset.y += (oySinCuerpo - beforeSinCuerpo) * sheet.frameHeight;
        }
      }
    }
  }
  function fitSheet(sprite, sheet, w, h) {
    sprite.__tkFit = { w: w, h: h };
    var dest = tkEntityFrameDest(w, h, sheet.frameWidth, sheet.frameHeight, sheet.body);
    sprite.setDisplaySize(Math.max(1, dest.w), Math.max(1, dest.h));
    tkApplySheetGround(sprite, sheet);
    if (sprite.on) {
      sprite.on("animationupdate", function () { tkApplySheetGround(sprite, sheet); });
      sprite.on("animationstart", function () { tkApplySheetGround(sprite, sheet); });
    }
  }
  function intersects(rect, body) {
    return body.x < rect.x + rect.w && body.x + body.width > rect.x &&
           body.y < rect.y + rect.h && body.y + body.height > rect.y;
  }
  function overlapBox(a, b) {
    return b.x < a.x + a.width && b.x + b.width > a.x &&
           b.y < a.y + a.height && b.y + b.height > a.y;
  }

  /* Ruta cíclica, órbita, activación y persecución: misma matemática que
   * engine2d/pathOrbit.ts, activation.ts y chase.ts (Probar y vista previa).
   * Todo se muestrea con el tiempo del tick; los perseguidores llevan su
   * pequeño estado serializable (aviso, gracia, última posición vista). */
  function prepSpecPath(sp) {
    if (sp && sp.segs) return sp;
    if (sp && sp.segments && sp.segments.length) {
      var smoothSegs = [];
      for (var si = 0; si < sp.segments.length; si++) {
        var ss = sp.segments[si];
        var sa = sp.points[ss.aIndex] || {};
        var sb = sp.points[ss.bIndex] || {};
        smoothSegs.push({
          a: { x: ss.ax, y: ss.ay, flipX: sa.flipX, flipY: sa.flipY },
          b: { x: ss.bx, y: ss.by, flipX: sb.flipX, flipY: sb.flipY },
          len: ss.len, start: ss.start, angle: (ss.angle || 0) * Math.PI / 180,
          aAngle: (ss.angleStart != null ? ss.angleStart : ss.angle || 0) * Math.PI / 180,
          bAngle: (ss.angleEnd != null ? ss.angleEnd : ss.angle || 0) * Math.PI / 180
        });
      }
      sp.segs = smoothSegs;
      sp.total = smoothSegs.length
        ? smoothSegs[smoothSegs.length - 1].start + smoothSegs[smoothSegs.length - 1].len
        : 0;
      return sp;
    }
    var closed = !sp || sp.closed !== false;
    var count = closed ? sp.points.length : sp.points.length - 1;
    var segs = [], total = 0;
    for (var i = 0; i < count; i++) {
      var a = sp.points[i], b = sp.points[(i + 1) % sp.points.length];
      var dx = b.x - a.x, dy = b.y - a.y;
      var len = Math.sqrt(dx * dx + dy * dy);
      if (!(len > 0)) continue;
      segs.push({ a: a, b: b, len: len, start: total, angle: Math.atan2(dy, dx) });
      total += len;
    }
    sp.segs = segs;
    sp.total = total;
    return sp;
  }
  function evalPath(sp, t) {
    sp = prepSpecPath(sp);
    if (!sp || !(sp.total > 0)) return null;
    var d, pathDir = 1, raw = sp.speed * (t + (sp.phase || 0));
    if (sp.mode === "once") {
      d = Math.max(0, Math.min(sp.total, raw));
    } else if (sp.mode === "pingpong") {
      var period = sp.total * 2, folded = raw % period;
      if (folded < 0) folded += period;
      if (folded > sp.total) { d = period - folded; pathDir = -1; }
      else d = folded;
    } else {
      d = raw % sp.total;
      if (d < 0) d += sp.total;
    }
    for (var i = 0; i < sp.segs.length; i++) {
      var sg = sp.segs[i];
      if (d <= sg.start + sg.len || i === sp.segs.length - 1) {
        var f = sg.len > 0 ? Math.max(0, Math.min(1, (d - sg.start) / sg.len)) : 0;
        /* El punto de origen del sentido actual aporta el flip manual; la
         * auto-orientación suma la tangente a la rotación en el dibujo. */
        var source = pathDir === 1 ? sg.a : sg.b;
        var aAng = sg.aAngle != null ? sg.aAngle : sg.angle;
        var bAng = sg.bAngle != null ? sg.bAngle : sg.angle;
        var turn = bAng - aAng;
        turn = ((turn % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
        var heading = aAng + turn * f;
        if (pathDir !== 1) heading += Math.PI;
        var flipX = source && typeof source.flipX === "boolean" ? source.flipX : false;
        var flipY = !!(source && source.flipY === true);
        return {
          x: sg.a.x + (sg.b.x - sg.a.x) * f,
          y: sg.a.y + (sg.b.y - sg.a.y) * f,
          flipX: flipX, flipY: flipY, dir: pathDir,
          angle: (heading * 180) / Math.PI
        };
      }
    }
    return null;
  }
  function evalOrbit(o, t) {
    var theta = (o.startAngle || 0) + (o.direction === -1 ? -1 : 1) * o.angularSpeed * (t + (o.phase || 0));
    return { x: o.cx + Math.cos(theta) * o.radius, y: o.cy + Math.sin(theta) * o.radius };
  }
  function insideActivation(actor, px, py, pw, ph, radius) {
    var dx = actor.x + actor.w / 2 - (px + pw / 2);
    var dy = actor.y + actor.h / 2 - (py + ph / 2);
    return dx * dx + dy * dy <= radius * radius + 1e-9;
  }
  function activationStep(actor, px, py, pw, ph, dt) {
    var a = actor.activationCfg;
    if (!a) return;
    var inside = insideActivation(actor, px, py, pw, ph, a.radius);
    if (!actor.active) {
      if (!inside) { actor.activationTimer = 0; return; }
      var delay = Math.max(0, a.delayMs || 0) / 1000;
      if (delay <= 0) { actor.active = true; actor.activationTimer = 0; return; }
      if (actor.activationTimer <= 0) actor.activationTimer = delay;
      actor.activationTimer = Math.max(0, actor.activationTimer - dt);
      if (actor.activationTimer <= 0) { actor.active = true; actor.activationTimer = 0; }
    } else if (a.deactivateOnExit && !inside) {
      actor.active = false;
      actor.activationTimer = 0;
      if (actor.chase) {
        actor.chase.phase = "idle";
        actor.chase.alertTimer = 0;
        actor.chase.graceTimer = 0;
        actor.chase.lastSeen = null;
      }
    }
  }
  function segHitsRect(a, b, r) {
    var tMin = 0, tMax = 1, dx = b.x - a.x, dy = b.y - a.y;
    if (Math.abs(dx) <= 1e-9) {
      if (a.x < r.x - 1e-9 || a.x > r.x + r.w + 1e-9) return false;
    } else {
      var t1 = (r.x - a.x) / dx, t2 = (r.x + r.w - a.x) / dx;
      if (t1 > t2) { var tx = t1; t1 = t2; t2 = tx; }
      tMin = Math.max(tMin, t1); tMax = Math.min(tMax, t2);
      if (tMin > tMax + 1e-9) return false;
    }
    if (Math.abs(dy) <= 1e-9) {
      if (a.y < r.y - 1e-9 || a.y > r.y + r.h + 1e-9) return false;
    } else {
      var u1 = (r.y - a.y) / dy, u2 = (r.y + r.h - a.y) / dy;
      if (u1 > u2) { var uy = u1; u1 = u2; u2 = uy; }
      tMin = Math.max(tMin, u1); tMax = Math.min(tMax, u2);
      if (tMin > tMax + 1e-9) return false;
    }
    return tMin <= tMax + 1e-9;
  }
  function hasLos(from, to, blockers, self) {
    for (var i = 0; i < blockers.length; i++) {
      var bl = blockers[i];
      if (bl === self || !(bl.w > 0 && bl.h > 0)) continue;
      if (segHitsRect(from, to, bl)) return false;
    }
    return true;
  }
  function chaseStep(actor, cfg, tx, ty, tw, th, blockers, dt) {
    var c = actor.chase;
    if (!c || !cfg) return;
    if (actor.active === false) {
      c.phase = "idle";
      c.alertTimer = 0;
      c.graceTimer = 0;
      c.lastSeen = null;
      actor.x = actor.homeX;
      actor.y = actor.homeY;
      return;
    }
    var cx = actor.x + actor.w / 2, cy = actor.y + actor.h / 2;
    var gx = tx + tw / 2, gy = ty + th / 2;
    var blocked = cfg.lineOfSight === true && !hasLos({ x: cx, y: cy }, { x: gx, y: gy }, blockers, actor);
    var dxc = cx - gx, dyc = cy - gy;
    var inside = dxc * dxc + dyc * dyc <= cfg.radius * cfg.radius + 1e-9;
    var detected = inside && !blocked;
    c.blocked = blocked;
    c.detected = detected;
    if (c.phase === "idle") {
      if (detected) {
        c.alertTimer = Math.max(0, cfg.alertMs || 0) / 1000;
        if (c.alertTimer > 1e-9) c.phase = "alert";
        else { c.phase = "chase"; c.graceTimer = Math.max(0, cfg.graceMs || 0) / 1000; c.lastSeen = { x: gx, y: gy }; }
      }
    } else if (c.phase === "alert") {
      if (!detected) {
        c.phase = "idle"; c.alertTimer = 0; c.lastSeen = null;
      } else {
        c.lastSeen = { x: gx, y: gy };
        c.alertTimer = Math.max(0, c.alertTimer - dt);
        if (c.alertTimer <= 1e-9) { c.phase = "chase"; c.graceTimer = Math.max(0, cfg.graceMs || 0) / 1000; }
      }
    } else if (c.phase === "chase") {
      if (detected) {
        c.graceTimer = Math.max(0, cfg.graceMs || 0) / 1000;
        c.lastSeen = { x: gx, y: gy };
      } else if (c.graceTimer > 1e-9) {
        c.graceTimer = Math.max(0, c.graceTimer - dt);
        if (c.graceTimer <= 1e-9) c.phase = "return";
      } else {
        c.phase = "return";
      }
    } else if (c.phase === "return") {
      if (detected) { c.phase = "chase"; c.graceTimer = Math.max(0, cfg.graceMs || 0) / 1000; c.lastSeen = { x: gx, y: gy }; }
    }
    var speed = c.phase === "return" ? (cfg.returnSpeed != null ? cfg.returnSpeed : cfg.speed) : cfg.speed;
    var travel = Math.max(0, speed) * Math.max(0, dt);
    var target = c.phase === "chase" && c.lastSeen
      ? c.lastSeen
      : c.phase === "return"
        ? { x: actor.homeX + actor.w / 2, y: actor.homeY + actor.h / 2 }
        : null;
    if (!target || travel <= 0) return;
    var dx = target.x - (actor.x + actor.w / 2), dy = target.y - (actor.y + actor.h / 2);
    if (Math.abs(dx) > 1e-9) c.facing = dx > 0 ? 1 : -1;
    if (cfg.axis === "x") {
      if (Math.abs(dx) > 1e-9) actor.x += (dx > 0 ? 1 : -1) * Math.min(Math.abs(dx), travel);
    } else if (cfg.axis === "y") {
      if (Math.abs(dy) > 1e-9) actor.y += (dy > 0 ? 1 : -1) * Math.min(Math.abs(dy), travel);
    } else {
      var dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > 1e-9) {
        var ratio = Math.min(dist, travel) / dist;
        actor.x += dx * ratio;
        actor.y += dy * ratio;
      }
    }
    if (c.phase === "return" &&
        Math.abs(actor.x - actor.homeX) <= 1e-9 && Math.abs(actor.y - actor.homeY) <= 1e-9) {
      c.phase = "idle";
      c.alertTimer = 0;
      c.graceTimer = 0;
      c.lastSeen = null;
    }
  }

  /* Misil teledirigido: misma física que Probar (runtime.stepHoming). El
   * combustible y el reenganche se descuentan por dt; el rumbo sólo cambia
   * por un giro acotado a turnRate*dt, nunca por teletransporte. */
  function homingStep(enemy, targetX, targetY, dt) {
    var h = enemy.homing;
    if (!h || h.expired) return false;
    h.fuelLeft = Math.max(0, h.fuelLeft - dt);
    if (h.fuelLeft <= 1e-9) { h.fuelLeft = 0; h.expired = true; return false; }
    h.retarget = Math.max(0, h.retarget - dt);
    if (h.retarget <= 0) {
      h.targetX = targetX;
      h.targetY = targetY;
      h.retarget = Math.max(0.05, h.retargetMs / 1000);
    }
    var cx = enemy.x + enemy.w / 2, cy = enemy.y + enemy.h / 2;
    var dx = h.targetX - cx, dy = h.targetY - cy;
    if (Math.abs(dx) > 1e-6 || Math.abs(dy) > 1e-6) {
      var desired = Math.atan2(dy, dx) * 180 / Math.PI;
      var delta = ((desired - h.angle + 540) % 360 + 360) % 360 - 180;
      var maxTurn = h.turnRate * dt;
      h.angle = ((h.angle + Math.max(-maxTurn, Math.min(maxTurn, delta)) + 540) % 360 + 360) % 360 - 180;
    }
    var rad = h.angle * Math.PI / 180;
    var nx = cx + Math.cos(rad) * h.speed * dt;
    var ny = cy + Math.sin(rad) * h.speed * dt;
    enemy.x = Math.min(Math.max(0, nx - enemy.w / 2), Math.max(0, spec.width - enemy.w));
    enemy.y = Math.min(Math.max(0, ny - enemy.h / 2), Math.max(0, spec.height - enemy.h));
    enemy.dir = Math.cos(rad) >= 0 ? 1 : -1;
    return true;
  }

  /* Cámara (#191): misma matemática que engine2d/camera.ts. El mundo conserva
   * spec.width/height; la ventana es spec.camera (px de pantalla) y el zoom
   * decide cuánto mundo cabe. */
  var CAM_DZ = 0.125;
  var CAM_LEAD = 0.15;
  function camVisible(c) {
    var z = c.zoom > 0 ? c.zoom : 1;
    return { w: c.w / z, h: c.h / z, zoom: z };
  }
  function camClamp(c, x, y, view) {
    var v = view || camVisible(c);
    var maxX = Math.max(0, spec.width - v.w);
    var maxY = Math.max(0, spec.height - v.h);
    return {
      x: Math.max(0, Math.min(maxX, x)),
      y: Math.max(0, Math.min(maxY, y)),
      zoom: v.zoom
    };
  }

  /* Cenital (#198/#203): espejo de engine2d/topdown.ts. Barrido por eje,
   * deslizamiento, paso fijo y carrera en orden con cronómetro congelado. */
  function tdOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }
  function tdApproach(value, target, maxDelta) {
    if (maxDelta <= 0) return value;
    var diff = target - value;
    if (Math.abs(diff) <= maxDelta) return target;
    return value + (diff > 0 ? 1 : -1) * maxDelta;
  }
  function tdRaceInit() {
    if (!TD.race || !TD.race.checkpoints.length) return null;
    var checkpoints = TD.race.checkpoints.map(function (c) {
      return { id: c.id, x: c.x, y: c.y, w: c.w, h: c.h };
    });
    var start = { x: TD.spawn.x, y: TD.spawn.y, w: TD.spawn.w, h: TD.spawn.h };
    return {
      checkpoints: checkpoints,
      totalLaps: TD.race.laps,
      time: 0,
      laps: 0,
      next: 0,
      lapTimes: [],
      bestLap: null,
      finished: false,
      inside: checkpoints.map(function (c) { return tdOverlap(start, c); }),
      lapStart: 0
    };
  }
  function tdRaceStep(race, rect, dt) {
    if (!race || race.finished) return;
    race.time += dt;
    if (race.inside.length !== race.checkpoints.length) {
      race.inside = race.checkpoints.map(function () { return false; });
    }
    var triggered = -1;
    for (var i = 0; i < race.checkpoints.length; i++) {
      var inside = tdOverlap(rect, race.checkpoints[i]);
      var was = race.inside[i] || false;
      race.inside[i] = inside;
      if (inside && !was && i === race.next) triggered = i;
    }
    if (triggered < 0) return;
    if (triggered === race.checkpoints.length - 1) {
      var lapTime = race.time - race.lapStart;
      race.lapTimes.push(lapTime);
      if (race.bestLap === null || lapTime < race.bestLap) race.bestLap = lapTime;
      race.laps += 1;
      race.lapStart = race.time;
      race.next = 0;
      if (race.laps >= race.totalLaps) race.finished = true;
    } else {
      race.next = triggered + 1;
    }
  }
  function tdSweepX(actor, solids, dx) {
    if (!dx) return;
    var next = actor.x + dx;
    var hit = false;
    if (dx > 0) {
      var oldRight = actor.x + actor.w;
      for (var i = 0; i < solids.length; i++) {
        var s = solids[i];
        if (!(actor.y < s.y + s.h && actor.y + actor.h > s.y)) continue;
        if (s.x >= oldRight - TD_EPS && s.x < next + actor.w) {
          next = Math.min(next, s.x - actor.w);
          hit = true;
        }
      }
    } else {
      var oldLeft = actor.x;
      for (var j = 0; j < solids.length; j++) {
        var r = solids[j];
        if (!(actor.y < r.y + r.h && actor.y + actor.h > r.y)) continue;
        var right = r.x + r.w;
        if (right <= oldLeft + TD_EPS && right > next) {
          next = Math.max(next, right);
          hit = true;
        }
      }
    }
    var bounded = Math.max(0, Math.min(Math.max(0, spec.width - actor.w), next));
    if (bounded !== next) hit = true;
    actor.x = bounded;
    if (hit) actor.vx = 0;
  }
  function tdSweepY(actor, solids, dy) {
    if (!dy) return;
    var next = actor.y + dy;
    var hit = false;
    if (dy > 0) {
      var oldBottom = actor.y + actor.h;
      for (var i = 0; i < solids.length; i++) {
        var s = solids[i];
        if (!(actor.x < s.x + s.w && actor.x + actor.w > s.x)) continue;
        if (s.y >= oldBottom - TD_EPS && s.y < next + actor.h) {
          next = Math.min(next, s.y - actor.h);
          hit = true;
        }
      }
    } else {
      var oldTop = actor.y;
      for (var j = 0; j < solids.length; j++) {
        var r = solids[j];
        if (!(actor.x < r.x + r.w && actor.x + actor.w > r.x)) continue;
        var bottom = r.y + r.h;
        if (bottom <= oldTop + TD_EPS && bottom > next) {
          next = Math.max(next, bottom);
          hit = true;
        }
      }
    }
    var bounded = Math.max(0, Math.min(Math.max(0, spec.height - actor.h), next));
    if (bounded !== next) hit = true;
    actor.y = bounded;
    if (hit) actor.vy = 0;
  }

  /* Oleadas: mismas reglas puras que Probar. waveSpawnDue lanza los planes
   * cuyo at ya pasó, en orden; el jefe aparece al final y limpia la arena. */
  function waveGoalOpen(mode, pickupOpen, bossOpen) {
    if (mode === "boss") return bossOpen;
    if (mode === "pickups") return pickupOpen;
    if (mode === "any") return pickupOpen || bossOpen;
    return pickupOpen && bossOpen;
  }
  function waveSpawnDue(wavesState, plans, t, spawn, clear) {
    if (!wavesState) return;
    while (wavesState.spawned < plans.length && t + 1e-9 >= plans[wavesState.spawned].at) {
      var plan = plans[wavesState.spawned];
      if (plan.clear && clear) clear();
      for (var i = 0; i < plan.units.length; i++) spawn(plan.units[i], plan);
      wavesState.spawned += 1;
      if (plan.boss) {
        var unit = plan.units[0];
        wavesState.boss = {
          name: plan.name,
          hp: unit ? unit.hp : 1,
          maxHp: unit ? unit.hp : 1,
          active: true,
          down: false
        };
      } else {
        wavesState.index += 1;
        wavesState.name = plan.name;
      }
    }
    wavesState.done = wavesState.spawned >= plans.length;
  }

  
  var ATK_EPS = 1e-9;
  var ATK_STEP = 6;
  var ATK_DEF = {
    cooldownMs: 500, damage: 1, range: 480, meleeRange: 72, speed: 420,
    w: 12, h: 12, lifetime: 1.6, gravity: 0
  };
  function atkNum(value, fallback, lo, hi) {
    var n = typeof value === "number" && isFinite(value) ? value : fallback;
    return Math.max(lo, Math.min(hi, n));
  }
  /* Mismo contrato que engine2d/attacks.ts: 0 = derecha, 90 = abajo. */
  function atkAngle(value) {
    if (typeof value !== "number" || !isFinite(value)) return null;
    var wrapped = ((value + 180) % 360 + 360) % 360 - 180;
    return wrapped === -180 ? 180 : wrapped;
  }
  function atkNormalize(raw) {
    if (!raw || typeof raw !== "object") return null;
    var kind = raw.kind === "melee" ? "melee" : "projectile";
    var out = {
      kind: kind,
      trigger: raw.trigger === "auto" ? "auto" : "button",
      cooldownMs: atkNum(raw.cooldownMs, ATK_DEF.cooldownMs, 50, 10000),
      damage: atkNum(raw.damage, ATK_DEF.damage, 1, 100),
      range: atkNum(raw.range, kind === "melee" ? ATK_DEF.meleeRange : ATK_DEF.range, 8, 4096)
    };
    if (kind === "projectile") {
      var proj = raw.projectile && typeof raw.projectile === "object" ? raw.projectile : {};
      out.speed = atkNum(raw.speed, ATK_DEF.speed, 10, 3000);
      out.projectile = {
        w: atkNum(proj.w, ATK_DEF.w, 2, 256),
        h: atkNum(proj.h, ATK_DEF.h, 2, 256),
        lifetime: atkNum(proj.lifetime, ATK_DEF.lifetime, 0.05, 10),
        gravity: atkNum(proj.gravity, ATK_DEF.gravity, 0, 3000)
      };
    }
    if (raw.targetRoles && raw.targetRoles.length) {
      var roles = [];
      for (var ri = 0; ri < raw.targetRoles.length; ri++) {
        var role = raw.targetRoles[ri];
        if ((role === "player" || role === "enemy") && roles.indexOf(role) < 0) roles.push(role);
      }
      if (roles.length) out.targetRoles = roles;
    }
    if (raw.spawnOffset && typeof raw.spawnOffset === "object") {
      out.spawnOffset = {
        x: atkNum(raw.spawnOffset.x, 0, -4096, 4096),
        y: atkNum(raw.spawnOffset.y, 0, -4096, 4096)
      };
    }
    var fireAngle = atkAngle(raw.fireAngle);
    if (fireAngle !== null) out.fireAngle = fireAngle;
    return out;
  }
  function atkOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }
  function atkRoles(side, atk) {
    return atk.targetRoles && atk.targetRoles.length
      ? atk.targetRoles
      : [side === "player" ? "enemy" : "player"];
  }
  function atkTargetList(S, side, atk, ownerId) {
    var roles = atkRoles(side, atk);
    var list = [];
    if (roles.indexOf("player") >= 0 && side !== "player") list.push(S.player);
    if (roles.indexOf("enemy") >= 0) {
      for (var i = 0; i < S.enemies.length; i++) {
        var enemy = S.enemies[i];
        if (enemy.id === ownerId || enemy.hp <= 0) continue;
        list.push(enemy);
      }
    }
    return list;
  }
  function atkAutoAim(S, body, side, atk, ownerId) {
    var roles = atkRoles(side, atk);
    var cx = body.x + body.w / 2;
    var cy = body.y + body.h / 2;
    var maxDistance = atk.range * atk.range + ATK_EPS;
    var bestFacing = null;
    var bestDistance = Infinity;
    if (roles.indexOf("player") >= 0 && side !== "player") {
      var p = S.player;
      var dx = p.x + p.w / 2 - cx;
      var dy = p.y + p.h / 2 - cy;
      var distance = dx * dx + dy * dy;
      if (distance <= maxDistance) {
        bestFacing = dx >= 0 ? 1 : -1;
        bestDistance = distance;
      }
    }
    if (roles.indexOf("enemy") >= 0) {
      for (var i = 0; i < S.enemies.length; i++) {
        var enemy = S.enemies[i];
        if (enemy.id === ownerId || enemy.hp <= 0) continue;
        var ex = enemy.x + enemy.w / 2 - cx;
        var ey = enemy.y + enemy.h / 2 - cy;
        var ed = ex * ex + ey * ey;
        if (ed > maxDistance || ed >= bestDistance) continue;
        bestDistance = ed;
        bestFacing = ex >= 0 ? 1 : -1;
      }
    }
    return bestFacing;
  }
  function atkApplyHit(S, attackerId, target, damage, out) {
    if (target.side === "player") {
      if (S.player.invuln > 0) return;
      S.player.invuln = 0.35;
      out.damage += damage;
      out.source = attackerId;
      return;
    }
    target.hp = Math.max(0, target.hp - damage);
  }
  function atkMeleeBox(body, atk, facing) {
    var ox = atk.spawnOffset ? atk.spawnOffset.x : 0;
    var oy = atk.spawnOffset ? atk.spawnOffset.y : 0;
    return {
      x: facing > 0 ? body.x + body.w + ox : body.x - atk.range - ox,
      y: body.y + oy,
      w: atk.range,
      h: body.h
    };
  }
  /* Misma caja de nacimiento libre de sólidos que engine2d/attacks.ts: una
   * bala más alta que el dueño no nace dentro del suelo/techo. */
  function atkSpawnRect(rect, body, solids, vx, vy) {
    var list = solids || [];
    function blocked(box) {
      for (var i = 0; i < list.length; i++) {
        if (atkOverlap(box, list[i])) return true;
      }
      return false;
    }
    if (!blocked(rect)) return rect;
    var centerX = rect.x + rect.w / 2;
    var centerY = rect.y + rect.h / 2;
    var candidates = [];
    function push(x, y, penalty) {
      var box = { x: x, y: y, w: rect.w, h: rect.h };
      var dx = box.x + box.w / 2 - centerX;
      var dy = box.y + box.h / 2 - centerY;
      candidates.push({ box: box, distance: dx * dx + dy * dy + (penalty || 0) });
    }
    var bodyBottom = body.y + body.h;
    var fitY = rect.h <= body.h
      ? Math.max(body.y, Math.min(rect.y, bodyBottom - rect.h))
      : bodyBottom - rect.h;
    var fitX = rect.w <= body.w
      ? Math.max(body.x, Math.min(rect.x, body.x + body.w - rect.w))
      : body.x + body.w / 2 - rect.w / 2;
    push(rect.x, fitY);
    push(fitX, body.y);
    push(rect.x, body.y - rect.h);
    push(rect.x, rect.y);
    var FAR = 1e9;
    for (var s = 0; s < list.length; s++) {
      var solid = list[s];
      if (!atkOverlap(rect, solid)) continue;
      push(rect.x, solid.y - rect.h, vy < 0 ? FAR : 0);
      push(fitX, solid.y - rect.h, vy < 0 ? FAR : 0);
      push(rect.x, solid.y + solid.h, vy > 0 ? FAR : 0);
      push(fitX, solid.y + solid.h, vy > 0 ? FAR : 0);
      push(solid.x - rect.w, rect.y, vx < 0 ? FAR : 0);
      push(solid.x + solid.w, rect.y, vx > 0 ? FAR : 0);
      push(solid.x - rect.w, fitY, vx < 0 ? FAR : 0);
      push(solid.x + solid.w, fitY, vx > 0 ? FAR : 0);
    }
    push(body.x + body.w / 2 - rect.w / 2, rect.y);
    push(rect.x, body.y + body.h / 2 - rect.h / 2);
    candidates.sort(function (a, b) { return a.distance - b.distance; });
    for (var c = 0; c < candidates.length; c++) {
      if (!blocked(candidates[c].box)) return candidates[c].box;
    }
    return rect;
  }
  function atkFire(S, body, side, facing, atk, out) {
    body.attackCooldown = atk.cooldownMs / 1000;
    out.attacks += 1;
    /* Quién atacó y de qué tipo: preview y export eligen el clip del evento
     * «attack» (melee) o «shoot» (proyectil) sin adivinar por el estado. */
    out.fired.push({ id: body.id, side: side, kind: atk.kind });
    if (atk.kind === "melee") {
      var box = atkMeleeBox(body, atk, facing);
      var targets = atkTargetList(S, side, atk, body.id);
      for (var i = 0; i < targets.length; i++) {
        if (!atkOverlap(box, targets[i])) continue;
        atkApplyHit(S, body.id, targets[i], atk.damage, out);
      }
      return;
    }
    var proj = atk.projectile || { w: ATK_DEF.w, h: ATK_DEF.h, lifetime: ATK_DEF.lifetime, gravity: ATK_DEF.gravity };
    var speed = atk.speed || ATK_DEF.speed;
    var centerX;
    var centerY;
    var vx;
    var vy;
    if (atk.fireAngle != null) {
      /* Disparo con ángulo absoluto (#43): el offset rota con el cañón y la
       * bala nace en la boca real, igual que engine2d/attacks.ts. */
      var radians = atk.fireAngle * Math.PI / 180;
      var cos = Math.cos(radians);
      var sin = Math.sin(radians);
      var bodyCenterX = body.x + body.w / 2;
      var bodyCenterY = body.y + body.h / 2;
      if (atk.spawnOffset) {
        centerX = bodyCenterX + atk.spawnOffset.x * cos - atk.spawnOffset.y * sin;
        centerY = bodyCenterY + atk.spawnOffset.x * sin + atk.spawnOffset.y * cos;
      } else {
        var advance = body.w / 2 + proj.w / 2;
        centerX = bodyCenterX + cos * advance;
        centerY = bodyCenterY + sin * advance;
      }
      vx = cos * speed;
      vy = sin * speed;
    } else {
      var forward = atk.spawnOffset ? atk.spawnOffset.x : body.w / 2 + proj.w / 2;
      var shiftY = atk.spawnOffset ? atk.spawnOffset.y : 0;
      centerX = body.x + body.w / 2 + facing * forward;
      centerY = body.y + body.h / 2 + shiftY;
      vx = facing * speed;
      vy = 0;
    }
    var spawn = atkSpawnRect(
      { x: centerX - proj.w / 2, y: centerY - proj.h / 2, w: proj.w, h: proj.h },
      body,
      S.solids,
      vx,
      vy
    );
    S.projectiles.push({
      id: body.id + ":p" + S.tick,
      owner: body.id,
      side: side,
      x: spawn.x,
      y: spawn.y,
      w: proj.w,
      h: proj.h,
      vx: vx,
      vy: vy,
      gravity: proj.gravity || 0,
      traveled: 0,
      range: atk.range,
      lifetime: proj.lifetime,
      damage: atk.damage,
      targets: atkRoles(side, atk).slice()
    });
    if (side === "player") out.shots += 1;
  }
  function atkUpdateProjectiles(S, W, dt, out) {
    var survivors = [];
    for (var i = 0; i < S.projectiles.length; i++) {
      var p = S.projectiles[i];
      p.lifetime -= dt;
      p.vy += p.gravity * dt;
      if (p.lifetime <= ATK_EPS) continue;
      var dx = p.vx * dt;
      var dy = p.vy * dt;
      var steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / ATK_STEP));
      var stepX = dx / steps;
      var stepY = dy / steps;
      var spent = false;
      for (var step = 0; step < steps; step++) {
        p.x += stepX;
        p.y += stepY;
        p.traveled += Math.sqrt(stepX * stepX + stepY * stepY);
        if (p.traveled > p.range + ATK_EPS) { spent = true; break; }
        if (p.x + p.w <= 0 || p.x >= W.w || p.y + p.h <= 0 || p.y >= W.h) { spent = true; break; }
        var hitSolid = false;
        for (var s = 0; s < S.solids.length; s++) {
          if (atkOverlap(p, S.solids[s])) { hitSolid = true; break; }
        }
        if (hitSolid) { spent = true; break; }
        var targets = [];
        if (p.targets.indexOf("player") >= 0) targets.push(S.player);
        if (p.targets.indexOf("enemy") >= 0) {
          for (var e = 0; e < S.enemies.length; e++) {
            var enemy = S.enemies[e];
            if (enemy.id === p.owner || enemy.hp <= 0) continue;
            targets.push(enemy);
          }
        }
        var consumed = false;
        for (var t = 0; t < targets.length; t++) {
          if (!atkOverlap(p, targets[t])) continue;
          atkApplyHit(S, p.owner, targets[t], p.damage, out);
          consumed = true;
          break;
        }
        if (consumed) { spent = true; break; }
      }
      if (!spent) survivors.push(p);
    }
    S.projectiles = survivors;
  }
  function atkTick(S, W, wantAttack, dt) {
    var out = { damage: 0, source: "", attacks: 0, shots: 0, killed: [], fired: [] };
    S.player.attackCooldown = Math.max(0, S.player.attackCooldown - dt);
    for (var c = 0; c < S.enemies.length; c++) {
      S.enemies[c].attackCooldown = Math.max(0, S.enemies[c].attackCooldown - dt);
    }
    atkUpdateProjectiles(S, W, dt, out);
    var playerAttack = W.playerAttack ? atkNormalize(W.playerAttack) : null;
    if (playerAttack) {
      if (playerAttack.trigger === "button") {
        if (wantAttack && S.player.attackCooldown <= ATK_EPS) {
          atkFire(S, S.player, "player", S.player.facing, playerAttack, out);
        }
      } else if (S.player.attackCooldown <= ATK_EPS) {
        var playerFacing = atkAutoAim(S, S.player, "player", playerAttack, S.player.id);
        if (playerFacing !== null) atkFire(S, S.player, "player", playerFacing, playerAttack, out);
      }
    }
    for (var i = 0; i < S.enemies.length; i++) {
      var enemy = S.enemies[i];
      var attack = enemy.attack;
      if (!attack || attack.trigger !== "auto" || enemy.hp <= 0) continue;
      if (enemy.active === false) continue;
      if (enemy.attackCooldown > ATK_EPS) continue;
      var facing = atkAutoAim(S, enemy, "enemy", attack, enemy.id);
      if (facing !== null) atkFire(S, enemy, "enemy", facing, attack, out);
    }
    for (var k = 0; k < S.enemies.length; k++) {
      if (S.enemies[k].hp <= 0) out.killed.push(S.enemies[k].id);
    }
    return out;
  }


  
  var TK_AIM_DIR_MODES = { sides: 1, four: 1, eight: 1 };
  function tkAimDirMode(value) {
    return typeof value === "string" && TK_AIM_DIR_MODES[value] === 1 ? value : "sides";
  }
  function tkAimDirVector(o) {
    var input = o || {};
    var aim = tkAimDirMode(input.aim);
    var facing = input.facing < 0 ? -1 : 1;
    if (aim === "sides") return { x: facing, y: 0 };
    var vertical = (input.down === true ? 1 : 0) - (input.up === true ? 1 : 0);
    var horizontal = (input.right === true ? 1 : 0) - (input.left === true ? 1 : 0);
    if (aim === "four") {
      if (vertical !== 0 && horizontal === 0) return { x: 0, y: vertical };
      return { x: horizontal !== 0 ? horizontal : facing, y: 0 };
    }
    if (horizontal === 0 && vertical === 0) return { x: facing, y: 0 };
    var length = Math.sqrt(horizontal * horizontal + vertical * vertical);
    return { x: horizontal / length, y: vertical / length };
  }
  function tkAimDirAngle(o) {
    if (tkAimDirMode(o && o.aim) === "sides") return null;
    var vector = tkAimDirVector(o);
    return Math.atan2(vector.y, vector.x) * 180 / Math.PI;
  }
  function tkAimDirShot(base, o) {
    if (!base || base.kind !== "projectile") return base;
    var input = o || {};
    var angle = tkAimDirAngle({
      aim: base.aim !== undefined && base.aim !== null ? base.aim : input.aim,
      up: input.up, down: input.down,
      left: input.left, right: input.right,
      facing: input.facing
    });
    if (angle === null) return base;
    var out = {};
    for (var key in base) {
      if (Object.prototype.hasOwnProperty.call(base, key)) out[key] = base[key];
    }
    out.fireAngle = angle;
    return out;
  }


  
  var TK_AIM_EPS = 1e-9;
  function tkAimNum(value, fallback) {
    return typeof value === "number" && isFinite(value) ? value : fallback;
  }
  function tkAimClamp(value, lo, hi) {
    return Math.max(lo, Math.min(hi, value));
  }
  function tkAimNormalize(raw) {
    var source = raw || {};
    var lo = tkAimClamp(tkAimNum(source.min, -10), -90, 90);
    var hi = tkAimClamp(tkAimNum(source.max, 80), -90, 90);
    return {
      min: Math.min(lo, hi),
      max: Math.max(lo, hi),
      speed: tkAimClamp(tkAimNum(source.speed, 90), 0, 360),
      pivotX: tkAimClamp(tkAimNum(source.pivotX, 0.5), 0, 1),
      pivotY: tkAimClamp(tkAimNum(source.pivotY, 0.3), 0, 1),
      length: tkAimClamp(tkAimNum(source.length, 48), 0, 512),
      width: tkAimClamp(tkAimNum(source.width, 6), 1, 64)
    };
  }
  function tkAimElevation(value, spec) {
    var fallback = (spec.min + spec.max) / 2;
    return Math.max(spec.min, Math.min(spec.max, tkAimNum(value, fallback)));
  }
  function tkAimStep(aim, up, down, spec, dt) {
    var delta = tkAimNum(dt, 0);
    if (!(delta > 0)) return tkAimElevation(aim, spec);
    var direction = (up ? 1 : 0) - (down ? 1 : 0);
    if (direction === 0) return tkAimElevation(aim, spec);
    return tkAimElevation(tkAimElevation(aim, spec) + direction * spec.speed * delta, spec);
  }
  function tkAimAngle(elevation, facing) {
    var raw = facing < 0 ? 180 + elevation : -elevation;
    var wrapped = ((raw % 360) + 360) % 360;
    var normalized = wrapped > 180 ? wrapped - 360 : wrapped;
    return normalized === -180 ? 180 : normalized;
  }
  function tkAimOffset(body, spec) {
    return {
      x: body.w * (spec.pivotX - 0.5) + spec.length,
      y: body.h * (spec.pivotY - 0.5)
    };
  }
  function tkAimPivot(body, spec) {
    return {
      x: body.x + body.w * spec.pivotX,
      y: body.y + body.h * spec.pivotY
    };
  }
  function tkAimMuzzle(body, spec, elevation, facing) {
    var angle = tkAimAngle(tkAimElevation(elevation, spec), facing);
    var radians = angle * Math.PI / 180;
    var offset = tkAimOffset(body, spec);
    var centerX = body.x + body.w / 2;
    var centerY = body.y + body.h / 2;
    return {
      x: centerX + offset.x * Math.cos(radians) - offset.y * Math.sin(radians),
      y: centerY + offset.x * Math.sin(radians) + offset.y * Math.cos(radians),
      angle: angle
    };
  }
  function tkAimShot(base, body, spec, elevation, facing) {
    var angle = tkAimAngle(tkAimElevation(elevation, spec), facing);
    var offset = tkAimOffset(body, spec);
    var out = {};
    for (var key in base) {
      if (Object.prototype.hasOwnProperty.call(base, key)) out[key] = base[key];
    }
    out.fireAngle = angle;
    out.spawnOffset = offset;
    return out;
  }


  /* Sokoban: espejo JS exacto del paso por frame (src/lib/sokoban.ts), el
   * mismo que incrusta la vista previa. Empuje, cobertura, undo y reset. */
  
  var SK_EPS = 2;
  var SK_MAX_UNDO = 500;
  function skRectsOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }
  function skOverlapArea(a, b) {
    var w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    var h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    return w > 0 && h > 0 ? w * h : 0;
  }
  function skPlateCoverRatio(box, plate) {
    var area = plate.w * plate.h;
    if (area <= 0) return 0;
    return skOverlapArea(box, plate) / area;
  }
  function skCoveredPlateCount(boxes, plates, threshold) {
    var covered = 0;
    for (var i = 0; i < plates.length; i++) {
      var plate = plates[i];
      for (var j = 0; j < boxes.length; j++) {
        if (skPlateCoverRatio(boxes[j], plate) >= threshold) { covered += 1; break; }
      }
    }
    return covered;
  }
  function skWon(boxes, plates, threshold) {
    return plates.length > 0 && skCoveredPlateCount(boxes, plates, threshold) >= plates.length;
  }
  function skBoxBlockedAt(world, box, x, y, ignoreId) {
    var rect = { x: x, y: y, w: box.w, h: box.h };
    if (rect.x < 0 || rect.y < 0 || rect.x + rect.w > world.w || rect.y + rect.h > world.h) return true;
    var i;
    for (i = 0; i < world.walls.length; i++) {
      if (skRectsOverlap(rect, world.walls[i])) return true;
    }
    for (i = 0; i < world.boxes.length; i++) {
      var other = world.boxes[i];
      if (ignoreId != null && other.id === ignoreId) continue;
      if (other === box) continue;
      if (skRectsOverlap(rect, other)) return true;
    }
    return false;
  }
  function skClampBoxAxis(world, box, axis, delta) {
    if (!isFinite(delta) || delta === 0) return 0;
    var EPS = 1e-9;
    var pos = axis === 'x' ? box.x : box.y;
    var size = axis === 'x' ? box.w : box.h;
    var perpMin = axis === 'x' ? box.y : box.x;
    var perpMax = axis === 'x' ? box.y + box.h : box.x + box.w;
    var worldMax = axis === 'x' ? world.w : world.h;
    var blockers = world.walls.concat(world.boxes);
    function perpOverlaps(b) {
      var bMin = axis === 'x' ? b.y : b.x;
      var bMax = axis === 'x' ? b.y + b.h : b.x + b.w;
      return perpMin < bMax && perpMax > bMin;
    }
    function bPos(b) { return axis === 'x' ? b.x : b.y; }
    function bSize(b) { return axis === 'x' ? b.w : b.h; }
    var i, b, start, end, front, max, min;
    if (delta > 0) {
      front = pos + size;
      max = Math.min(delta, worldMax - front);
      for (i = 0; i < blockers.length; i++) {
        b = blockers[i];
        if (b === box || !perpOverlaps(b)) continue;
        start = bPos(b);
        if (start >= front - EPS && start < front + delta) max = Math.min(max, start - front);
      }
      return max > 0 ? max : 0;
    }
    min = Math.max(delta, -pos);
    for (i = 0; i < blockers.length; i++) {
      b = blockers[i];
      if (b === box || !perpOverlaps(b)) continue;
      end = bPos(b) + bSize(b);
      if (end <= pos + EPS && end > pos + delta) min = Math.max(min, end - pos);
    }
    return min < 0 ? min : 0;
  }
  function skFindPushedBox(boxes, player, axis, dirSign, eps) {
    if (dirSign === 0) return null;
    if (eps == null) eps = SK_EPS;
    for (var i = 0; i < boxes.length; i++) {
      var box = boxes[i];
      if (axis === 'x') {
        var facing = dirSign > 0
          ? Math.abs(box.x - (player.x + player.w)) <= eps
          : Math.abs(player.x - (box.x + box.w)) <= eps;
        var sideOverlap = Math.min(player.y + player.h, box.y + box.h) - Math.max(player.y, box.y);
        if (facing && sideOverlap > 0) return box;
      } else {
        var facingY = dirSign > 0
          ? Math.abs(box.y - (player.y + player.h)) <= eps
          : Math.abs(player.y - (box.y + box.h)) <= eps;
        var sideOverlapY = Math.min(player.x + player.w, box.x + box.w) - Math.max(player.x, box.x);
        if (facingY && sideOverlapY > 0) return box;
      }
    }
    return null;
  }
  function skSnapshot(player, boxes, moves) {
    var out = [];
    for (var i = 0; i < boxes.length; i++) out.push({ id: boxes[i].id, x: boxes[i].x, y: boxes[i].y });
    return { px: player.x, py: player.y, boxes: out, moves: moves };
  }
  function skCreateGame(player, boxes) {
    return { initial: skSnapshot(player, boxes, 0), moves: 0, undoStack: [], pushingBoxId: null };
  }
  function skBeginPush(game, player, boxes, boxId) {
    if (game.pushingBoxId === boxId) return false;
    game.undoStack.push(skSnapshot(player, boxes, game.moves));
    if (game.undoStack.length > SK_MAX_UNDO) game.undoStack.shift();
    game.moves += 1;
    game.pushingBoxId = boxId;
    return true;
  }
  function skEndPush(game) { game.pushingBoxId = null; }
  function skApplySnapshot(snapshot, player, boxes) {
    player.x = snapshot.px;
    player.y = snapshot.py;
    for (var i = 0; i < snapshot.boxes.length; i++) {
      var entry = snapshot.boxes[i];
      for (var j = 0; j < boxes.length; j++) {
        if (boxes[j].id === entry.id) { boxes[j].x = entry.x; boxes[j].y = entry.y; break; }
      }
    }
  }
  function skUndo(game, boxes, player) {
    if (game.pushingBoxId !== null) skEndPush(game);
    var snapshot = game.undoStack.pop();
    if (!snapshot) return false;
    game.moves = snapshot.moves;
    skApplySnapshot(snapshot, player, boxes);
    return true;
  }
  function skReset(game, boxes, player) {
    skEndPush(game);
    game.undoStack.length = 0;
    game.moves = game.initial.moves;
    skApplySnapshot(game.initial, player, boxes);
  }
  function skStepFrame(game, boxes, player, input, world, dt) {
    var hDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    var vDir = (input.down ? 1 : 0) - (input.up ? 1 : 0);
    var step = world.moveSpeed * Math.max(0, dt);
    var axis = null, dirSign = 0, box = null, found;
    if (hDir !== 0) {
      found = skFindPushedBox(boxes, player, 'x', hDir, SK_EPS);
      if (found) { axis = 'x'; dirSign = hDir; box = found; }
    }
    if (box === null && vDir !== 0) {
      found = skFindPushedBox(boxes, player, 'y', vDir, SK_EPS);
      if (found) { axis = 'y'; dirSign = vDir; box = found; }
    }
    var pushed = false;
    if (box !== null && axis !== null) {
      var free = skClampBoxAxis({ w: world.w, h: world.h, walls: world.walls, boxes: boxes }, box, axis, dirSign * step);
      if (free !== 0) {
        skBeginPush(game, player, boxes, box.id);
        if (axis === 'x') { box.x += free; player.x += free; }
        else { box.y += free; player.y += free; }
        pushed = true;
      } else {
        skEndPush(game);
      }
    } else {
      skEndPush(game);
    }
    var covered = skCoveredPlateCount(boxes, world.plates, world.threshold);
    return { won: skWon(boxes, world.plates, world.threshold), covered: covered, pushed: pushed };
  }


  /* Línea de tiempo en Phaser: compone opacidad, escala, giro, traslado y
   * barrido sobre el sprite. La posición base se deduce comparando con el
   * valor aplicado antes, así física y rutas no acumulan desplazamientos. */
  function tkTimelineApplySprite(scene, id, sprite, frame) {
    if (!sprite || typeof sprite.setAlpha !== "function") return;
    if (frame === null || frame === undefined) return;
    if (sprite.__tkBase !== true) {
      sprite.__tkBase = true;
      sprite.__tkAlpha = typeof sprite.alpha === "number" ? sprite.alpha : 1;
      sprite.__tkSX = typeof sprite.scaleX === "number" ? sprite.scaleX : 1;
      sprite.__tkSY = typeof sprite.scaleY === "number" ? sprite.scaleY : 1;
      sprite.__tkDx = 0;
      sprite.__tkDy = 0;
      sprite.__tkRotAdd = 0;
    }
    sprite.setAlpha(sprite.__tkAlpha * frame.o);
    if (typeof sprite.setScale === "function") {
      sprite.setScale(sprite.__tkSX * frame.s, sprite.__tkSY * frame.s);
    }
    if (typeof sprite.setRotation === "function") {
      var rotAdd = frame.r * Math.PI / 180;
      var rotExternal = sprite.__tkRotApplied === undefined || sprite.rotation !== sprite.__tkRotApplied;
      var rotBase = rotExternal ? sprite.rotation : sprite.rotation - sprite.__tkRotAdd;
      sprite.setRotation(rotBase + rotAdd);
      sprite.__tkRotAdd = rotAdd;
      sprite.__tkRotApplied = sprite.rotation;
    }
    var dx = (sprite.displayWidth || 0) * frame.x / 100;
    var dy = (sprite.displayHeight || 0) * frame.y / 100;
    if (typeof sprite.x === "number") {
      var xExternal = sprite.__tkAppliedX === undefined || sprite.x !== sprite.__tkAppliedX;
      var baseX = xExternal ? sprite.x : sprite.x - sprite.__tkDx;
      sprite.x = baseX + dx;
      sprite.__tkDx = dx;
      sprite.__tkAppliedX = sprite.x;
    }
    if (typeof sprite.y === "number") {
      var yExternal = sprite.__tkAppliedY === undefined || sprite.y !== sprite.__tkAppliedY;
      var baseY = yExternal ? sprite.y : sprite.y - sprite.__tkDy;
      sprite.y = baseY + dy;
      sprite.__tkDy = dy;
      sprite.__tkAppliedY = sprite.y;
    }
    /* Barrido: recorte en píxeles de la textura; al completarse se quita. */
    if (typeof sprite.setCrop === "function") {
      if (frame.w < 100) {
        var fw = sprite.frame ? sprite.frame.width : (sprite.width || 1);
        var fh = sprite.frame ? sprite.frame.height : (sprite.height || 1);
        sprite.setCrop(0, 0, Math.max(1, fw * frame.w / 100), Math.max(1, fh));
        sprite.__tkCropped = true;
      } else if (sprite.__tkCropped) {
        sprite.setCrop();
        sprite.__tkCropped = false;
      }
    }
    /* Destello: rectángulo blanco aditivo encima del objetivo. Brillo menor que
     * 1 (p. ej. la salida de negro «scene-black») oscurece con un velo negro. */
    var flash = frame.b > 1.001 ? Math.min(0.85, (frame.b - 1) * 0.7) : 0;
    var dark = frame.b < 0.999 ? Math.min(1, 1 - frame.b) : 0;
    var overlay = sprite.__tkFlash;
    if (flash <= 0 && dark <= 0) {
      if (overlay) overlay.setVisible(false);
      return;
    }
    if (!overlay) {
      overlay = scene.add.rectangle(0, 0, 1, 1, 0xffffff, 0).setDepth((sprite.depth || 0) + 0.75);
      sprite.__tkFlash = overlay;
    }
    if (overlay.setFillStyle) overlay.setFillStyle(dark > 0 ? 0x000000 : 0xffffff, 1);
    overlay.setVisible(true);
    overlay.setAlpha(Math.max(flash, dark));
    overlay.setDisplaySize(sprite.displayWidth || 1, sprite.displayHeight || 1);
    overlay.setPosition(sprite.x, sprite.y);
    if (overlay.setRotation) overlay.setRotation(sprite.rotation || 0);
  }

  /* Dispara un efecto «on-event»: guarda la hora de simulación (ms) y vuelve a
   * programar la línea de tiempo. Nada más cambia en el estado del juego. */
  function tkTimelineTrigger(key) {
    if (!spec.timeline) return;
    state.tlEv[key] = state.t * 1000;
    state.tlPrepared = tkTimelinePrepare(spec.timeline, state.tlEv);
  }

  /* Encuadre de una imagen dentro de su rectángulo, igual que el lienzo y la
   * vista previa: cover recorta el excedente (setCrop) y conserva el centro;
   * contain escala sin deformar. Sin fit se mantiene el estiramiento
   * histórico de fondos y props. */
  function tkApplyImageFit(sprite, fit, w, h) {
    if (!sprite || !sprite.frame || !(w > 0) || !(h > 0)) return sprite;
    var nw = sprite.width || sprite.frame.realWidth || w;
    var nh = sprite.height || sprite.frame.realHeight || h;
    if (!(nw > 0) || !(nh > 0)) return sprite;
    if (fit === "contain" && typeof sprite.setScale === "function") {
      sprite.setScale(Math.min(w / nw, h / nh));
      return sprite;
    }
    if (fit !== "cover" || typeof sprite.setCrop !== "function") return sprite;
    var cw = nw;
    var ch = nh;
    if (nw * h > nh * w) cw = nh * (w / h);
    else ch = nw * (h / w);
    sprite.setCrop((nw - cw) / 2, (nh - ch) / 2, cw, ch);
    /* El recorte no cambia el tamaño nativo: la escala se calcula sobre la
     * región visible para que ocupe exactamente w×h. */
    if (typeof sprite.setScale === "function") sprite.setScale(w / cw, h / ch);
    return sprite;
  }
  /* Relleno de la barra de vida por tramos, igual que EnemyHealthBar.tsx. */
  function enemyBarFillColor(ratio) {
    if (ratio > 0.5) return 0x4ade80;
    if (ratio > 0.25) return 0xfacc15;
    return 0xf87171;
  }
  function enemyBarWidth(w, boss) {
    var min = boss ? 56 : 34;
    var max = boss ? 180 : 120;
    return Math.max(min, Math.min(max, Math.round(Math.max(1, w) * 0.9)));
  }

  var tkFxState = null;
  function tkFxRgb(color, alpha) {
    var raw = String(color || "#000000").replace("#", "");
    if (raw.length === 3) raw = raw.charAt(0) + raw.charAt(0) + raw.charAt(1) + raw.charAt(1) + raw.charAt(2) + raw.charAt(2);
    var n = parseInt(raw.slice(0, 6), 16);
    if (!isFinite(n)) n = 0;
    return "rgba(" + ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + alpha + ")";
  }
  /* Cuerda decorativa: misma geometría que Probar/vista previa (lib/rope.ts).
   * tkRopePoints convierte las anclas locales a mundo, refleja la curva
   * según el giro de la pieza y la rota alrededor del centro de su caja;
   * aquí sólo se pinta en el canvas del motor. */
  function tkRopeColor(color) {
    var ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) return 0xd9b382;
    ctx.fillStyle = "#000000";
    ctx.fillStyle = String(color || "#d9b382");
    var raw = String(ctx.fillStyle || "#000000");
    if (raw.charAt(0) === "#") {
      var hex = raw.length === 4
        ? raw.charAt(1) + raw.charAt(1) + raw.charAt(2) + raw.charAt(2) + raw.charAt(3) + raw.charAt(3)
        : raw.slice(1);
      var n = parseInt(hex.slice(0, 6), 16);
      return isFinite(n) ? n : 0xd9b382;
    }
    var m = raw.match(/^rgba?\(([^)]+)\)$/);
    if (!m) return 0xd9b382;
    var parts = m[1].split(",");
    var r = Math.max(0, Math.min(255, parseInt(parts[0], 10) || 0));
    var g = Math.max(0, Math.min(255, parseInt(parts[1], 10) || 0));
    var b = Math.max(0, Math.min(255, parseInt(parts[2], 10) || 0));
    return (r << 16) | (g << 8) | b;
  }
  /* Catmull-Rom → cúbicas muestreadas: la misma curva que ropeSvgPath. */
  function tkRopeCurve(g, pts) {
    if (!pts.length) return;
    g.moveTo(pts[0].x, pts[0].y);
    if (pts.length < 3) {
      for (var q = 1; q < pts.length; q += 1) g.lineTo(pts[q].x, pts[q].y);
      return;
    }
    for (var i = 0; i < pts.length - 1; i += 1) {
      var prev = pts[Math.max(0, i - 1)];
      var from = pts[i];
      var to = pts[i + 1];
      var next = pts[Math.min(pts.length - 1, i + 2)];
      var c1x = from.x + (to.x - prev.x) / 6;
      var c1y = from.y + (to.y - prev.y) / 6;
      var c2x = to.x - (next.x - from.x) / 6;
      var c2y = to.y - (next.y - from.y) / 6;
      for (var step = 1; step <= 5; step += 1) {
        var t = step / 5;
        var mt = 1 - t;
        g.lineTo(
          mt * mt * mt * from.x + 3 * mt * mt * t * c1x + 3 * mt * t * t * c2x + t * t * t * to.x,
          mt * mt * mt * from.y + 3 * mt * mt * t * c1y + 3 * mt * t * t * c2y + t * t * t * to.y
        );
      }
    }
  }
  function tkRopeDraw(item, time, state, cutState) {
    if (!item || !item.graphics || !item.spec) return;
    var s = item.spec;
    var g = item.graphics;
    var alpha = Math.max(0, Math.min(1, s.alpha == null ? 1 : s.alpha));
    var thickness = Math.max(1, s.thickness || 3);
    g.clear();
    /* Cortada: las dos mitades cuelgan de sus anclas hacia el punto de corte,
     * congeladas con los puntos que se pintaban al cortar y sin tablones. */
    if (cutState && cutState.cut && cutState.points && cutState.points.length >= 2) {
      var halves = ropeCutHalves(cutState.points, cutState.u, ropeCutFall(cutState));
      var leftPts = ropePlacePoints(item, halves.left);
      var rightPts = ropePlacePoints(item, halves.right);
      if (alpha > 0) {
        g.lineStyle(thickness, item.color, alpha);
        g.beginPath();
        tkRopeCurve(g, leftPts);
        g.strokePath();
        g.beginPath();
        tkRopeCurve(g, rightPts);
        g.strokePath();
        var radiusCut = Math.max(1.5, thickness * 0.85);
        g.fillStyle(item.color, alpha);
        if (leftPts.length) g.fillCircle(leftPts[0].x, leftPts[0].y, radiusCut);
        if (rightPts.length) {
          var tailCut = rightPts[rightPts.length - 1];
          g.fillCircle(tailCut.x, tailCut.y, radiusCut);
        }
      }
      return;
    }
    var pts = tkRopeBridgePoints(item, time || 0, state);
    if (!pts.length || !(alpha > 0)) return;
    g.lineStyle(thickness, item.color, alpha);
    g.beginPath();
    tkRopeCurve(g, pts);
    g.strokePath();
    /* Tablones y cuerdas laterales: misma geometría y mismo pintor que la
     * vista previa (ropeDeckGeometry/ropePaintDeck en ropeRuntime). */
    var deck = ropeDeckGeometry(pts, s);
    if (deck) ropePaintDeck(g, deck, item.color, alpha);
    var radius = Math.max(1.5, thickness * 0.85);
    g.fillStyle(item.color, alpha);
    g.fillCircle(pts[0].x, pts[0].y, radius);
    g.fillCircle(pts[pts.length - 1].x, pts[pts.length - 1].y, radius);
  }
  function tkFxConePath(l, cx, cy, r) {
    var half = Math.max(0.05, (l.spec.spread || 1.0472) / 2);
    var a0 = (l.spec.aim || 0) - half;
    var a1 = (l.spec.aim || 0) + half;
    var x0 = cx + Math.cos(a0) * r;
    var y0 = cy + Math.sin(a0) * r;
    var x1 = cx + Math.cos(a1) * r;
    var y1 = cy + Math.sin(a1) * r;
    return "M" + cx + " " + cy + " L" + x0 + " " + y0 +
      " A" + r + " " + r + " 0 0 1 " + x1 + " " + y1 + " Z";
  }
  function tkFxColor(value) {
    if (typeof value === "number" && isFinite(value)) {
      return "#" + ("000000" + (value >>> 0).toString(16)).slice(-6);
    }
    if (typeof value === "string" && value) return value;
    return "#0b1220";
  }
  function tkFxSetup(sceneSpec) {
    var root = document.getElementById("tk-fx");
    var svg = document.getElementById("tk-fx-svg");
    var weatherCanvas = document.getElementById("tk-fx-weather");
    var behindRoot = document.getElementById("tk-fx-behind");
    var behindCanvas = document.getElementById("tk-fx-weather-behind");
    if (!root || !svg || !weatherCanvas) return;
    /* Fondo plano de la escena en su propia capa: el canvas de Phaser queda
     * transparente y el clima trasero se ve entre el fondo y las piezas. */
    var solid = document.getElementById("tk-bg-solid");
    if (solid) solid.style.background = tkFxColor(sceneSpec && sceneSpec.background);
    var ambient = sceneSpec && sceneSpec.ambient ? sceneSpec.ambient : null;
    var lights = sceneSpec && sceneSpec.lights ? sceneSpec.lights : [];
    var weather = sceneSpec && sceneSpec.weather ? sceneSpec.weather : null;
    var localWeather = sceneSpec && sceneSpec.localWeather ? sceneSpec.localWeather : [];
    var has = (ambient && ambient.darkness > 0.001) || lights.length > 0 || weather != null || localWeather.length > 0;
    root.classList.toggle("on", !!has);
    if (!has) {
      svg.innerHTML = "";
      if (behindRoot) behindRoot.classList.remove("on");
      tkFxState = null;
      return;
    }
    var hasBack = (weather != null && weather.layer === "back") ||
      localWeather.some(function (lw) { return !!(lw && lw.spec && lw.spec.layer === "back"); });
    var hasFront = (weather != null && weather.layer !== "back") ||
      localWeather.some(function (lw) { return !!(lw && lw.spec && lw.spec.layer !== "back"); });
    if (behindRoot) behindRoot.classList.toggle("on", !!hasBack);
    var w = Math.max(1, root.clientWidth);
    var h = Math.max(1, root.clientHeight);
    svg.setAttribute("viewBox", "0 0 " + w + " " + h);
    var defs = [];
    var glows = [];
    var holes = [];
    var hasMask = !!(ambient && ambient.darkness > 0.001);
    if (hasMask) {
      defs.push('<radialGradient id="tk-fx-vig" cx="50%" cy="50%" r="72%"><stop offset="0%" stop-color="#000" stop-opacity="0"/><stop offset="55%" stop-color="#000" stop-opacity="' + ((ambient.vignette || 0) * 0.45).toFixed(3) + '"/><stop offset="100%" stop-color="#000" stop-opacity="' + (ambient.vignette || 0).toFixed(3) + '"/></radialGradient>');
      defs.push('<mask id="tk-fx-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="100%" height="100%"><rect width="100%" height="100%" fill="#fff"/>');
    }
    lights.forEach(function (l, i) {
      var color = l.spec.color || "#ffd9a0";
      var intensity = Math.max(0, Math.min(1, l.spec.intensity || 0.8));
      defs.push('<radialGradient id="tk-fxg-' + i + '" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="' + color + '" stop-opacity="' + intensity + '"/><stop offset="55%" stop-color="' + color + '" stop-opacity="' + (intensity * 0.45).toFixed(3) + '"/><stop offset="100%" stop-color="' + color + '" stop-opacity="0"/></radialGradient>');
      var clip = "";
      if (l.spec.shape === "cone") {
        defs.push('<clipPath id="tk-fxc-' + i + '"><path data-tk-clip="' + i + '" d=""/></clipPath>');
        clip = ' clip-path="url(#tk-fxc-' + i + ')"';
      }
      glows.push('<circle data-tk-glow="' + i + '" cx="0" cy="0" r="10" fill="url(#tk-fxg-' + i + ')" opacity="' + intensity + '"' + clip + "/>");
      if (hasMask) {
        if (l.spec.shape === "cone") {
          holes.push('<path data-tk-hole="' + i + '" d="" fill="#000"/>');
        } else {
          holes.push('<circle data-tk-hole="' + i + '" cx="0" cy="0" r="10" fill="#000"/>');
        }
      }
    });
    if (hasMask) {
      defs.push(holes.join("") + "</mask>");
    }
    var body = "";
    if (hasMask) {
      body += '<g mask="url(#tk-fx-mask)"><rect width="100%" height="100%" fill="' + (ambient.tint || "#0a1028") + '" fill-opacity="' + Math.max(0, Math.min(0.95, ambient.darkness || 0)) + '"/><rect width="100%" height="100%" fill="url(#tk-fx-vig)"/></g>';
    }
    body += glows.join("");
    svg.innerHTML = "<defs>" + defs.join("") + "</defs>" + body;
    var entries = lights.map(function (l, i) {
      return {
        light: l,
        hole: svg.querySelector('[data-tk-hole="' + i + '"]'),
        glow: svg.querySelector('[data-tk-glow="' + i + '"]'),
        clip: svg.querySelector('[data-tk-clip="' + i + '"]'),
      };
    });
    var wctx = weatherCanvas.getContext("2d");
    var bctx = behindCanvas ? behindCanvas.getContext("2d") : null;
    tkFxState = {
      root: root,
      svg: svg,
      canvas: weatherCanvas,
      ctx: wctx,
      behindRoot: behindRoot,
      behindCanvas: behindCanvas,
      backCtx: bctx,
      hasFront: !!hasFront,
      hasBack: !!hasBack,
      entries: entries,
      ambient: ambient,
      weather: weather,
      locals: localWeather,
      parts: [],
      acc: 0,
      localAcc: [],
      time: 0,
      w: 0,
      h: 0,
      dpr: 1,
      backTex: null,
      backTexW: 0,
      backTexH: 0,
      backImg: null
    };
    tkFxFrame(null, 0);
  }
  function tkFxFrame(game, dt) {
    var s = tkFxState;
    if (!s) return;
    var root = s.root;
    var stage = document.getElementById("tk-stage");
    /* En update llega la escena de Phaser (this), no el juego: la escena no
     * tiene canvas y el respaldo por selector encontraba el lienzo oculto del
     * clima. Se resuelve el juego real y, si falta, el hijo directo del stage. */
    var gameObj = game && game.sys && game.sys.game ? game.sys.game : game;
    var gameCanvas = gameObj && gameObj.canvas ? gameObj.canvas : stageGameCanvas();
    if (!stage || !gameCanvas) return;
    var sr = stage.getBoundingClientRect();
    var cr = gameCanvas.getBoundingClientRect();
    var sw = Math.max(1, sr.width);
    var sh = Math.max(1, sr.height);
    var vw = (gameObj && gameObj.scale && gameObj.scale.width) || sw;
    var vh = (gameObj && gameObj.scale && gameObj.scale.height) || sh;
    var sx = cr.width / Math.max(1, vw);
    var sy = cr.height / Math.max(1, vh);
    if (Math.abs(sw - s.w) > 0.5 || Math.abs(sh - s.h) > 0.5) {
      s.w = sw;
      s.h = sh;
      s.svg.setAttribute("viewBox", "0 0 " + sw + " " + sh);
    }
    var cam = game && game.cameras && game.cameras.main ? game.cameras.main : null;
    var view = cam && cam.worldView ? cam.worldView : { x: 0, y: 0 };
    var zoom = cam && cam.zoom ? cam.zoom : 1;
    var sScale = (sx + sy) / 2;
    s.time += dt || 0;
    var t = s.time;
    for (var i = 0; i < s.entries.length; i++) {
      var e = s.entries[i];
      var l = e.light;
      var cx = cr.left - sr.left + (l.x - view.x) * zoom * sx;
      var cy = cr.top - sr.top + (l.y - view.y) * zoom * sy;
      var r = Math.max(4, (l.spec.radius || 160) * zoom * sScale);
      var depth = Math.max(0, Math.min(1, l.spec.flickerDepth || 0));
      var hz = Math.max(0, l.spec.flickerHz || 0);
      var gain = depth > 0 && hz > 0
        ? 1 - depth * (0.5 + 0.5 * Math.sin(t * Math.PI * 2 * hz + (l.spec.phase || 0)))
        : 1;
      if (l.spec.shape === "cone") {
        var cone = tkFxConePath(l, cx, cy, r);
        if (e.hole) e.hole.setAttribute("d", cone);
        if (e.clip) e.clip.setAttribute("d", cone);
      } else if (e.hole) {
        e.hole.setAttribute("cx", cx);
        e.hole.setAttribute("cy", cy);
        e.hole.setAttribute("r", r);
      }
      if (e.glow) {
        e.glow.setAttribute("cx", cx);
        e.glow.setAttribute("cy", cy);
        e.glow.setAttribute("r", r);
        e.glow.setAttribute("opacity", gain);
      }
    }
    if ((!s.weather && (!s.locals || s.locals.length === 0)) || !s.ctx) {
      s.canvas.style.display = "none";
      if (s.behindCanvas) s.behindCanvas.style.display = "none";
      if (s.behindRoot) s.behindRoot.classList.remove("on");
      return;
    }
    /* Ventana visible del clima: el rectángulo real del lienzo del juego dentro
     * de la etapa. Cielo y suelo nacen fuera de SUS bordes, no del stage. */
    var viewRect = {
      x: cr.left - sr.left,
      y: cr.top - sr.top,
      w: Math.max(1, cr.width),
      h: Math.max(1, cr.height)
    };
    var wScale = zoom * sScale;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var pw = Math.max(1, Math.round(sw * dpr));
    var ph = Math.max(1, Math.round(sh * dpr));
    if (s.canvas.width !== pw || s.canvas.height !== ph) {
      s.canvas.width = pw;
      s.canvas.height = ph;
      s.dpr = dpr;
    }
    var frontCtx = s.ctx;
    frontCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    frontCtx.clearRect(0, 0, sw, sh);
    var backCtx = s.backCtx;
    if (backCtx && s.behindCanvas) {
      if (s.behindCanvas.width !== pw || s.behindCanvas.height !== ph) {
        s.behindCanvas.width = pw;
        s.behindCanvas.height = ph;
      }
      backCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      backCtx.clearRect(0, 0, sw, sh);
    }
    /* Spec de nacimiento en píxeles de pantalla (misma matemática que Probar y
     * la vista previa; el espejo tkAmbientBirth está probado por sonda). */
    function screenSpec(raw) {
      return {
        origin: raw.origin,
        layer: raw.layer,
        shape: raw.shape,
        colors: raw.colors,
        life: raw.life,
        wind: (raw.wind || 0) * wScale,
        speed: (raw.speed || 0) * wScale,
        gravity: (raw.gravity || 0) * wScale,
        size: (raw.size || 1) * wScale,
        area: {
          width: (raw.area && raw.area.width > 0 ? raw.area.width : 0) * wScale,
          height: (raw.area && raw.area.height > 0 ? raw.area.height : 0) * wScale
        }
      };
    }
    function pushWeather(raw, cx, cy, due) {
      var scaled = screenSpec(raw);
      var colors = raw.colors && raw.colors.length ? raw.colors : ["#ffffff"];
      for (var k = 0; k < due && s.parts.length < 420; k++) {
        var birth = tkAmbientBirth(scaled, viewRect, cx, cy, Math.random);
        s.parts.push({
          x: birth.x,
          y: birth.y,
          vx: birth.vx,
          vy: birth.vy,
          life: birth.life,
          max: birth.life,
          color: birth.color || colors[0] || "#ffffff",
          size: birth.size,
          shape: raw.shape || "dot",
          rot: birth.rotation,
          spin: birth.spin,
          gravity: scaled.gravity,
          layer: birth.layer
        });
      }
    }
    var w = s.weather;
    if (dt > 0) {
      if (w) {
        s.acc += w.rate * dt;
        var due = Math.floor(s.acc);
        if (due > 0) {
          s.acc -= due;
          due = Math.min(due, Math.max(0, Math.floor(w.max)));
          pushWeather(w, viewRect.x + viewRect.w / 2, viewRect.y + viewRect.h / 2, due);
        }
      }
      /* Climas locales: ancla en la BASE de la pieza, proyectada a pantalla. */
      var locals = s.locals || [];
      s.localAcc = s.localAcc || [];
      for (var wl = 0; wl < locals.length && s.parts.length < 420; wl++) {
        var lw = locals[wl];
        var lspec = lw && lw.spec;
        if (!lspec || !lspec.enabled) continue;
        s.localAcc[wl] = (s.localAcc[wl] || 0) + lspec.rate * dt;
        var ldue = Math.floor(s.localAcc[wl]);
        if (ldue <= 0) continue;
        s.localAcc[wl] -= ldue;
        ldue = Math.min(ldue, Math.max(0, Math.floor(lspec.max)));
        var lcx = cr.left - sr.left + (lw.x - view.x) * zoom * sx;
        var lcy = cr.top - sr.top + (lw.y + (lw.h || 0) / 2 - view.y) * zoom * sy;
        pushWeather(lspec, lcx, lcy, ldue);
      }
      for (var p = s.parts.length - 1; p >= 0; p--) {
        var part = s.parts[p];
        part.life -= dt;
        if (part.life <= 0) {
          s.parts.splice(p, 1);
          continue;
        }
        part.x += part.vx * dt;
        part.y += part.vy * dt;
        part.vy += part.gravity * dt;
        part.rot += part.spin * dt;
      }
    }
    /* Capas: cada partícula va a su canvas (atrás = bajo las piezas). */
    s.canvas.style.display = s.hasFront ? "block" : "none";
    if (s.behindRoot) s.behindRoot.classList.toggle("on", !!s.hasBack);
    if (s.behindCanvas) s.behindCanvas.style.display = s.hasBack ? "block" : "none";
    for (var j = 0; j < s.parts.length; j++) {
      var pt = s.parts[j];
      var ctx = backCtx && pt.layer === "back" ? backCtx : frontCtx;
      var size = Math.max(1, pt.size);
      ctx.save();
      ctx.translate(pt.x, pt.y);
      ctx.rotate(pt.rot || 0);
      /* Pintor compartido: niebla difusa, hoja y burbuja; mismas formas en
       * Probar, vista previa y export. */
      tkPaintAmbientParticle(
        ctx,
        pt.shape || "dot",
        size,
        pt.color || "#e2e8f0",
        pt.life,
        pt.max
      );
      ctx.restore();
    }
    /* La capa trasera externa vive BAJO el lienzo de Phaser: cualquier fondo
     * dibujado dentro del juego la tapaba y el efecto sólo se veía en Probar.
     * Se copia a una textura Phaser a profundidad -15 (sobre fondos, bajo
     * actores). Si el motor no la admite, queda el canvas externo de respaldo. */
    if (s.hasBack && backCtx && s.behindCanvas && playSceneRef && game && game.textures) {
      try {
        if (!s.backTex || s.backTexW !== pw || s.backTexH !== ph) {
          var backKey = "tk-weather-back";
          if (game.textures.exists(backKey)) game.textures.remove(backKey);
          s.backTex = game.textures.createCanvas(backKey, pw, ph);
          s.backTexW = pw;
          s.backTexH = ph;
          if (s.backImg) { try { s.backImg.destroy(); } catch (e0) {} }
          s.backImg = playSceneRef.add.image(0, 0, backKey)
            .setOrigin(0, 0)
            .setDepth(-15)
            .setScrollFactor(0);
          s.backImg.setDisplaySize(sw, sh);
        }
        var backTexCtx = s.backTex.context;
        backTexCtx.clearRect(0, 0, pw, ph);
        backTexCtx.drawImage(s.behindCanvas, 0, 0);
        s.backTex.refresh();
        s.behindCanvas.style.display = "none";
      } catch (e1) {
        s.behindCanvas.style.display = "block";
      }
    }
  }

  class PlayScene extends Phaser.Scene {
    constructor() { super("tropikal-playable"); }
    preload() {
      var self = this;
      spec.textures.forEach(function (tex) { self.load.image(tex.key, tex.src); });
      (spec.sheets || []).forEach(function (sheet) {
        self.load.spritesheet(sheet.key, sheet.src, {
          frameWidth: sheet.frameWidth,
          frameHeight: sheet.frameHeight
        });
      });
      /* Videos locales: la textura se comparte entre escenas (misma clave).
       * El póster se carga una vez y evita un hueco negro antes del primer
       * fotograma. load.video llena la caché de VIDEO del juego, no la de
       * texturas: comprobar textures.exists daba siempre falso y el export
       * pintaba un marcador en vez del video. */
      (spec.videos || []).forEach(function (v) {
        var m = media[v.media];
        if (!m || !m.src) return;
        try {
          if (!self.sys.cache.video.exists(v.media)) self.load.video(v.media, m.src);
        } catch (e) {}
      });
      Object.keys(media).forEach(function (key) {
        var m = media[key];
        if (!m || typeof m.poster !== "string" || m.poster.indexOf("data:image/") !== 0) return;
        var pkey = key + ":poster";
        try {
          if (!self.textures.exists(pkey)) self.load.image(pkey, m.poster);
        } catch (e) {}
      });
    }
    create() {
      var self = this;
      playSceneRef = this;
      ui = spec.ui;
      /* La escena visitada manda: al navegar puede cambiar el fondo vivo. */
      mountBackdrop(spec);
      /* Cada visita arranca con sus efectos limpios; el fundido de entrada se
       * dispara al final, cuando la escena ya está montada. */
      tkFeelReset();
      /* Cada visita arranca con su propia memoria de reglas. */
      ruleFired = {};
      ruleTimers = {};
      ruleEndFired = false;
      ruleDieFired = false;
      ruleStartFired = false;
      state.paused = false;
      qNote = "";
      tkQualityPanelSync();
      state.ruleContacts = {};
      state.ruleHidden = {};
      state.ruleOffsets = {};
      state.zoneInside = {};
      state.zoneInsideAt = {};
      this.ruleSprites = {};
      this.rulePathIds = {};
      /* Y-sort opt-in: la escena o alguna pieza lo declaran. Sin ninguna
       * marca no se toca ninguna profundidad existente. */
      this.ysortSprites = [];
      this.ysortAny = spec.ysort === true ||
        (spec.player && spec.player.ysort === true) ||
        (spec.enemies || []).some(function (e) { return e.ysort === true; }) ||
        (spec.allies || []).some(function (a) { return a.ysort === true; }) ||
        (spec.statics || []).some(function (s) { return s.ysort === true; }) ||
        (spec.visuals || []).some(function (v) { return v.ysort === true; });
      /* Copia del perfil cenital: la entrada de la conexión puede mover el
       * Spawn de esta visita sin tocar la spec compartida. */
      TD = spec.topdown
        ? Object.assign({}, spec.topdown, { spawn: Object.assign({}, spec.topdown.spawn) })
        : null;
      state.sceneId = spec.sceneId || state.sceneId;
      state.total = spec.coins.length;
      state.activeNav = null;
      state.navBusy = false;
      this.navArmed = false;
      if (sceneItem) sceneItem.hidden = true;
      var prior = state.collected[state.sceneId] || [];
      /* Reinicio (R) = partida nueva: nada de conservar puntos ni rellenar
       * vidas a escondidas. Cambiar de escena activa «keepProgress», que
       * conserva score, vidas y recogidos de la sesión. */
      if (!state.keepProgress) {
        state.score = 0;
        state.lives = spec.lives ? spec.lives.value : 3;
        state.maxLives = spec.lives ? spec.lives.max : 3;
        state.collected = {};
        state.inventory = tkInvEmpty();
        state.flags = {};
        state.visited = state.sceneId ? [state.sceneId] : [];
        state.lastSceneId = state.sceneId || null;
        prior = [];
        state.hits = 0;
        state.respawns = 0;
      }
      /* El inventario de la sesión entra vivo a la escena: la llave sigue
       * contigo. El cuadro de diálogo arranca cerrado en cada visita. */
      state.inventory = tkInvFromList(state.inventory.items);
      state.dialog = TK_DLG_CLOSED;
      state.blockedId = null;
      state.activeTalker = null;
      state.activeSkAction = null;
      state.sk = null;
      state.keepProgress = false;
      var priorCount = 0;
      for (var pc = 0; pc < spec.coins.length; pc++) {
        if (prior.indexOf(spec.coins[pc].id) >= 0) priorCount += 1;
      }
      state.taken = priorCount;
      state.won = false;
      state.over = state.lives <= 0;
      state.t = 0;
      state.tlEv = {};
      state.tlPrepared = spec.timeline ? tkTimelinePrepare(spec.timeline, state.tlEv) : null;
      state.lastHit = null;
      state.hitX = 0;
      state.hitY = 0;
      state.enemies = [];
      state.projectiles = [];
      state.shots = 0;
      state.kills = 0;
      state.attackCooldown = 0;
      atkState.projectiles = [];
      atkState.tick = 0;
      atkPlayer.attackCooldown = 0;
      atkPlayer.invuln = 0;
      /* Reinicio de partida: los dos cooldowns y el último modo vuelven a cero. */
      shootCd = 0;
      meleeCd = 0;
      playerAttackKindNow = playerAttackKind;
      this.bulletSprites = {};
      state.vx = 0;
      state.vy = 0;
      state.race = null;
      state.waves = spec.waves
        ? {
            spawned: 0,
            total: spec.waves.total,
            index: 0,
            name: "",
            done: false,
            boss: spec.waves.hasBoss && spec.waves.bossIndex >= 0
              ? (function () {
                  var plan = spec.waves.plan[spec.waves.bossIndex];
                  var unit = plan && plan.units[0];
                  return {
                    name: plan ? plan.name : ui.boss,
                    hp: unit ? unit.hp : 1,
                    maxHp: unit ? unit.hp : 1,
                    active: false,
                    down: false
                  };
                })()
              : null
          }
        : null;
      this.physics.world.setBounds(0, 0, spec.width, spec.height);
      this.physics.world.setBoundsCollision(true, true, true, false);
      /* La cámara SIEMPRE es transparente: el color de fondo lo pinta
       * #tk-bg-solid y entre ambos vive el clima trasero (#tk-fx-behind).
       * Así el cielo del juego no tapa fondo vivo, video ni clima de atrás. */
      this.cameras.main.setBackgroundColor("rgba(0,0,0,0)");
      var spawnPick = null;
      if (spec.spawnOptions && spec.spawnOptions.length > 1) {
        var spawnIdx = window.location.search.indexOf("e2e") >= 0
          ? 0
          : Math.floor(Math.random() * spec.spawnOptions.length);
        spawnPick = spec.spawnOptions[spawnIdx] || null;
      }
      if (TD && spawnPick && !state.entry) {
        TD.spawn = { x: spawnPick.x, y: spawnPick.y, w: spec.player.w, h: spec.player.h };
      }
      this.start = state.entry
        ? { x: state.entry.x + spec.player.w / 2, y: state.entry.y + spec.player.h / 2 }
        : spawnPick
          ? { x: spawnPick.x + spec.player.w / 2, y: spawnPick.y + spec.player.h / 2 }
          : { x: spec.start.x, y: spec.start.y };
      /* Isométrico: la salida (spec, entrada de puerta o Spawn alternativo) se
       * imanta al pie de una celda válida y nace el estado de celda. */
      if (ISO) {
        var isoStartCell = tkIsoNearest(ISO, this.start.x, this.start.y + spec.player.h / 2);
        var isoStartAnchor = tkIsoAnchor(ISO, isoStartCell, spec.player.w, spec.player.h);
        this.start = {
          x: isoStartAnchor.x + spec.player.w / 2,
          y: isoStartAnchor.y + spec.player.h / 2
        };
        this.isoCell = isoStartCell;
        this.isoTimer = 0;
        this.isoLastBlocked = false;
        this.isoLastHazard = false;
      }
      /* La gravedad y el tamaño del lienzo son del juego, no de la escena:
       * al cambiar de escena se ajustan al perfil de la nueva. */
      if (this.physics && this.physics.world) {
        this.physics.world.gravity.y = TD ? 0 : spec.gravity;
      }
      /* Scale.RESIZE llena la etapa. La cámara conserva la ventana de diseño
       * y amplía el campo visible por el lado que sobre: se ve más mundo,
       * nunca se recorta el suelo ni la altura jugable. */
      this.applyViewZoom();
      this.cam = null;
      if (spec.camera) {
        var cv = this.currentView();
        /* Auto-scroll: la ventana arranca abajo del mundo (y = height - visible.h)
         * y sube sola; el altímetro mide desde este arranque. */
        var cx = spec.camera.follow ? this.start.x - cv.w / 2 : spec.camera.x;
        var cy = spec.camera.autoScrollSpeed > 0
          ? Math.max(0, spec.height - cv.h)
          : (spec.camera.follow ? this.start.y - cv.h / 2 : spec.camera.y);
        this.cam = camClamp(spec.camera, cx, cy, cv);
        if (spec.camera.autoScrollSpeed > 0) state.camStartY = this.cam.y;
      } else {
        this.cameras.main.centerOn(spec.width / 2, spec.height / 2);
      }
      this.applyCamera();
      /* Capa de noche, luces y clima: DOM sobre el canvas, independiente del
       * render de Phaser; se reconstruye en cada visita a la escena. */
      tkFxSetup(spec);
      /* El canvas ya existe: alinear la capa HUD y seguir sus cambios de
       * tamaño para que los paneles no se despeguen del encuadre. */
      layoutHudLayer();
      if (this.scale && this.scale.on) {
        this.scale.on("resize", this.handleResize, this);
        this.events.once("shutdown", function () {
          this.scale.off("resize", this.handleResize, this);
          flyStop();
        }, this);
      }

      this.visualActors = [];
      /* Capas con paralaje en mosaico: TileSprite fijo a la cámara cuyo
       * tilePosition se actualiza con la esquina visible (parallaxStep). */
      this.parallaxTiles = [];
      spec.backgrounds.forEach(function (bg, bgi) {
        var bgSprite;
        /* La profundidad refleja el orden compartido: imagen a sangre (0) →
         * decoración (1) → estructura (2); el z ordena dentro del rango. */
        var bgDepth = -20 + (bg.rank || 0);
        if (bg.z) bgDepth += Math.max(-500, Math.min(500, bg.z)) * 0.001;
        /* Paralaje: sólo con factor declarado y sin ruta (la ruta manda).
         * Sin parallax no se toca nada: el HTML se comporta como siempre. */
        var bgParallax = (typeof bg.parallax === "number" && !bg.path)
          ? Math.max(0, Math.min(1, bg.parallax))
          : null;
        if (bg.image && self.textures.exists(bg.image) && bgParallax != null && bg.tile) {
          var tv = self.currentView();
          var source = null;
          try { source = self.textures.get(bg.image).getSourceImage(); } catch (e) { source = null; }
          var scaleX = source && source.width ? bg.w / source.width : 1;
          var scaleY = source && source.height ? bg.h / source.height : 1;
          bgSprite = self.add.tileSprite(0, 0, tv.w, tv.h, bg.image)
            .setOrigin(0, 0)
            .setDepth(bgDepth)
            .setScrollFactor(0);
          bgSprite.setTileScale(scaleX, scaleY);
          if (typeof bg.opacity === "number") bgSprite.setAlpha(bg.opacity);
          self.parallaxTiles.push({
            id: bg.id,
            sprite: bgSprite,
            factor: bgParallax,
            scaleX: Math.abs(scaleX) > 1e-6 ? scaleX : 1,
            scaleY: Math.abs(scaleY) > 1e-6 ? scaleY : 1
          });
        } else if (bg.image && self.textures.exists(bg.image)) {
          bgSprite = self.add.image(bg.x + bg.w / 2, bg.y + bg.h / 2, bg.image).setDepth(bgDepth);
          bgSprite.setDisplaySize(bg.w, bg.h);
          tkApplyImageFit(bgSprite, bg.fit, bg.w, bg.h);
          if (bg.rotation) bgSprite.setRotation(bg.rotation * Math.PI / 180);
          bgSprite.setFlipX(bg.flipX === true);
          bgSprite.setFlipY(bg.flipY === true);
          if (typeof bg.opacity === "number") bgSprite.setAlpha(bg.opacity);
          if (bgParallax != null) {
            bgSprite.setScrollFactor(bgParallax, bgParallax);
            /* Una capa a sangre más pequeña que el recorrido de la cámara
             * descubre su borde al desplazarse: se agranda anclada arriba a
             * la izquierda para cubrir cámara inicial + recorrido × factor. */
            var pv = self.currentView();
            var fullBleed = bg.x <= 0.5 && bg.y <= 0.5 &&
              bg.w >= pv.w - 0.5 && bg.h >= pv.h - 0.5;
            if (fullBleed && bgParallax < 1) {
              var travelX = Math.max(0, spec.width - pv.w);
              var travelY = Math.max(0, spec.height - pv.h);
              var needW = bg.w + travelX * bgParallax;
              var needH = bg.h + travelY * bgParallax;
              var grow = Math.max(1, needW / Math.max(1, bg.w), needH / Math.max(1, bg.h));
              if (grow > 1.0001) {
                bgSprite.setScale(bgSprite.scaleX * grow, bgSprite.scaleY * grow);
                bgSprite.setPosition(bg.x + (bg.w * grow) / 2, bg.y + (bg.h * grow) / 2);
              }
            }
          }
        } else {
          bgSprite = self.add.rectangle(bg.x + bg.w / 2, bg.y + bg.h / 2, bg.w, bg.h, bg.color, 1).setDepth(bgDepth);
          if (bg.rotation) bgSprite.setRotation(bg.rotation * Math.PI / 180);
          if (typeof bg.opacity === "number") bgSprite.setAlpha(bg.opacity);
          if (bgParallax != null) bgSprite.setScrollFactor(bgParallax, bgParallax);
        }
        self.ruleSprites[bg.id] = bgSprite;
        if (bg.path) self.rulePathIds[bg.id] = true;
        if (bg.path) {
          self.visualActors.push({
            id: bg.id,
            sprite: bgSprite,
            path: prepSpecPath({
              points: bg.path.points, speed: bg.path.speed, mode: bg.path.mode,
              closed: bg.path.closed, autoOrient: bg.path.autoOrient === true,
              smooth: bg.path.smooth, segments: bg.path.segments,
              phase: bg.path.phase != null ? bg.path.phase : bgi * 0.7
            }),
            rotation: bg.rotation || 0,
            flipX: bg.flipX === true,
            flipY: bg.flipY === true
          });
        }
      });
      /* Primer frame de los mosaicos antes de que corra update(). */
      self.parallaxStep();

      /* Videos locales: objeto Video de Phaser (textura) con el encaje y el
       * recorte del editor. Sin controles nativos; el sonido sólo se arma con
       * el primer gesto del jugador y respeta «silenciado». */
      this.videoItems = [];
      (spec.videos || []).forEach(function (v) {
        var m = media[v.media] || {};
        var depth = v.layer === "background" ? -25 + (v.z || 0) * 0.001
          : v.layer === "hud" ? 2.6 + (v.z || 0) * 0.001
            : 1.5 + (v.z || 0) * 0.001;
        if (!m.src || !self.sys.cache.video.exists(v.media)) {
          /* Sin bytes (p. ej. un HTML antiguo): marcador visible, nunca un
           * hueco silencioso. */
          self.add.rectangle(v.x + v.w / 2, v.y + v.h / 2, v.w, v.h, 0x0f172a, 0.92)
            .setStrokeStyle(1, 0x64748b, 0.7).setDepth(depth);
          self.add.text(v.x + v.w / 2, v.y + v.h / 2, "\u25B6 " + (m.name || v.name), {
            fontFamily: "Segoe UI, sans-serif", fontSize: "13px", color: "#cbd5e1"
          }).setOrigin(0.5).setDepth(depth + 0.01);
          return;
        }
        var obj;
        try {
          obj = self.add.video(v.x + v.w / 2, v.y + v.h / 2, v.media);
        } catch (e) {
          obj = null;
        }
        if (!obj) {
          self.add.rectangle(v.x + v.w / 2, v.y + v.h / 2, v.w, v.h, 0x0f172a, 0.92)
            .setStrokeStyle(1, 0x64748b, 0.7).setDepth(depth);
          return;
        }
        /* La escala se fija con el tamaño REAL del fotograma. setDisplaySize
         * antes de existir la textura usaba el lienzo provisional 256x256 y
         * dejaba el video estirado (800x253 en vez de 640x360); videoStep la
         * vuelve a corregir en cuanto hay videoWidth. Phaser 4 no admite
         * setMask en WebGL, así que cover desborda centrado en vez de usar
         * una máscara geométrica (que el motor descartaba con aviso). */
        var vw = m.width || (obj.video ? obj.video.videoWidth : 0) || v.w;
        var vh = m.height || (obj.video ? obj.video.videoHeight : 0) || v.h;
        var scale = v.fit === "cover" ? Math.max(v.w / vw, v.h / vh) : Math.min(v.w / vw, v.h / vh);
        obj.setScale(Math.max(0.001, scale));
        obj.setDepth(depth);
        if (v.rotation) obj.setRotation(v.rotation * Math.PI / 180);
        obj.setFlipX(v.flipX === true);
        obj.setFlipY(v.flipY === true);
        if (typeof v.opacity === "number") obj.setAlpha(v.opacity);
        obj.setMute(v.muted !== false || tkGameMuted());
        obj.__tkLoop = v.loop === true;
        obj.__tkEnded = false;
        try {
          obj.play(v.loop === true, Math.max(0, v.trimStart || 0),
            v.trimEnd > 0 ? v.trimEnd : undefined);
        } catch (e) {}
        var poster = null;
        var pkey = v.media + ":poster";
        if (self.textures.exists(pkey)) {
          try {
            poster = self.add.image(v.x + v.w / 2, v.y + v.h / 2, pkey)
              .setDepth(depth - 0.01).setDisplaySize(v.w, v.h);
            if (v.rotation) poster.setRotation(v.rotation * Math.PI / 180);
            self.videoPosters = self.videoPosters || [];
            self.videoPosters.push(poster);
            self.time.delayedCall(1400, function () {
              if (poster && obj && obj.isPlaying && obj.isPlaying()) poster.destroy();
            });
          } catch (e) { poster = null; }
        }
        self.videoItems.push({ spec: v, obj: obj, poster: poster });
      });

      this.goalItems = spec.goals.map(function (goal) {
        self.add.rectangle(goal.x + goal.w / 2, goal.y + goal.h / 2, goal.w, goal.h, 0xf59e0b, 0.2)
          .setStrokeStyle(2, 0xf59e0b, 0.9).setDepth(2);
        self.add.text(goal.x + goal.w / 2, goal.y + goal.h / 2, ui.goal, {
          fontFamily: "Segoe UI, sans-serif", fontSize: "14px", color: "#fbbf24", fontStyle: "bold"
        }).setOrigin(0.5).setDepth(3);
        return goal;
      });

      /* Puertas: marcador azul (rojo si el destino no existe). No son metas,
       * no se recogen y no bloquean el paso. */
      this.navItems = (spec.navs || []).map(function (nav) {
        var color = nav.targetSceneId ? 0x60a5fa : 0xf87171;
        self.add.rectangle(nav.x + nav.w / 2, nav.y + nav.h / 2, nav.w, nav.h, color, 0.14)
          .setStrokeStyle(2, color, 0.9).setDepth(2);
        self.add.text(nav.x + nav.w / 2, nav.y + nav.h / 2, nav.targetSceneId ? "\u2192" : "!", {
          fontFamily: "Segoe UI, sans-serif", fontSize: "16px", color: "#bfdbfe", fontStyle: "bold"
        }).setOrigin(0.5).setDepth(3);
        if (nav.targetSceneId) {
          self.add.text(nav.x + nav.w / 2, nav.y + nav.h + 10, nav.targetName, {
            fontFamily: "Segoe UI, sans-serif", fontSize: "11px", color: "#93c5fd"
          }).setOrigin(0.5).setDepth(3);
        }
        return nav;
      });

      /* NPC que habla: rect de proximidad invisible; su guión viaja en
       * spec.talkers y lo abre la tecla o el botón (mismo contrato que Probar). */
      this.talkerItems = (spec.talkers || []).map(function (talker) { return talker; });

      /* Controles de carrera (#198/#203): rectángulos con su orden; la meta
       * comparte el rótulo dorado de las metas de nivel. */
      if (TD && TD.race) {
        TD.race.checkpoints.forEach(function (checkpoint, index) {
          var finish = index === TD.race.checkpoints.length - 1;
          var color = finish ? 0xfacc15 : 0x60a5fa;
          self.add.rectangle(checkpoint.x + checkpoint.w / 2, checkpoint.y + checkpoint.h / 2,
            checkpoint.w, checkpoint.h, color, 0.1)
            .setStrokeStyle(2, color, 0.9).setDepth(2);
          self.add.text(checkpoint.x + checkpoint.w / 2, checkpoint.y + checkpoint.h / 2,
            finish ? ui.goal : String(index + 1), {
              fontFamily: "Segoe UI, sans-serif", fontSize: "16px",
              color: finish ? "#fde68a" : "#bfdbfe", fontStyle: "bold"
            }).setOrigin(0.5).setDepth(3);
        });
      }

      this.solidBodies = [];
      this.timelineSolids = [];
      this.movingSolids = [];
      this.staticSolids = [];
      /* Hitboxes estáticos del paso cenital: se resuelven una vez y se reusan
       * cada frame (sólo los móviles cambian de rect). */
      this.solidRects = tkFrameSolidRects();
      this.ladders = (spec.ladders || []).map(function (ladder) {
        return {
          x: ladder.x, y: ladder.y, w: ladder.w, h: ladder.h,
          speed: ladder.speed, snapTop: ladder.snapTop
        };
      });
      /* Escalera que está trepando el jugador en este paso; el collider la
       * consulta para dejar pasar el tramo de plataforma perforado. */
      this.playerClimbLadder = null;
      /* Rampas: pies del paso anterior (para detectar el cruce de la cara) y
       * velocidad de resbalón acumulada. */
      this.lastRampFeet = null;
      this.rampSlide = 0;
      /* Impulso horizontal conservado sobre plataformas resbaladizas. */
      this.slideVx = 0;
      spec.solids.forEach(function (solid, sidx) {
        var sprite;
        if (solid.image && self.textures.exists(solid.image)) {
          sprite = self.add.image(solid.x + solid.w / 2, solid.y + solid.h / 2, solid.image)
            .setDisplaySize(solid.w, solid.h).setDepth(1);
          if (sprite.setFlipX) sprite.setFlipX(solid.flipX === true);
          if (sprite.setFlipY) sprite.setFlipY(solid.flipY === true);
        } else {
          sprite = self.add.rectangle(solid.x + solid.w / 2, solid.y + solid.h / 2, solid.w, solid.h, solid.color, 1)
            .setDepth(1);
        }
        if (solid.rotation && sprite.setRotation) sprite.setRotation(solid.rotation * Math.PI / 180);
        if (solid.hidden) sprite.setAlpha(0);
        self.physics.add.existing(sprite, true);
        /* Banderas de la plataforma y estado vivo de rotura en el sprite:
         * el collider y el paso de enemigos consultan el mismo objeto. */
        sprite.__tkSolid = solid;
        sprite.breakable = solid.breakable === true;
        sprite.breakRespawnMs = solid.breakRespawnMs;
        sprite.breakPress = 0;
        sprite.breakRemaining = 0;
        sprite.__tkBroken = false;
        sprite.__tkBaseVisible = solid.hidden !== true;
        if (solid.oneWay && sprite.body && sprite.body.checkCollision) {
          sprite.body.checkCollision.down = false;
          sprite.body.checkCollision.left = false;
          sprite.body.checkCollision.right = false;
        }
        self.solidBodies.push(sprite);
        if (solid.id) { sprite.__tkId = solid.id; self.timelineSolids.push(sprite); }
        // #114/#182: cuerpo estático que se desplaza (vaivén, ruta, órbita o
        // persecución). El cuerpo físico se refresca al mover el sprite y el
        // jugador apoyado viaja con él.
        var path = solid.path
          ? prepSpecPath({
              points: solid.path.points,
              speed: solid.path.speed,
              mode: solid.path.mode,
              closed: solid.path.closed,
              autoOrient: solid.path.autoOrient === true,
              smooth: solid.path.smooth,
              segments: solid.path.segments,
              phase: solid.path.phase != null ? solid.path.phase : sidx * 0.7
            })
          : null;
        var orbit = solid.orbit
          ? {
              cx: solid.orbit.cx, cy: solid.orbit.cy, radius: solid.orbit.radius,
              angularSpeed: solid.orbit.angularSpeed,
              phase: solid.orbit.phase != null ? solid.orbit.phase : sidx * 0.7,
              direction: solid.orbit.direction, startAngle: solid.orbit.startAngle
            }
          : null;
        var chase = solid.chase
          ? { cfg: solid.chase, phase: "idle", alertTimer: 0, graceTimer: 0, lastSeen: null, detected: false, blocked: false, facing: 1 }
          : null;
        if (solid.motion || path || orbit || chase) {
          self.movingSolids.push({
            id: solid.id || ("platform-" + self.movingSolids.length),
            sprite: sprite,
            motion: solid.motion || null,
            path: path,
            orbit: orbit,
            chase: chase,
            chaseCfg: solid.chase || null,
            baseX: solid.x,
            baseY: solid.y,
            homeX: solid.x,
            homeY: solid.y,
            x: solid.x,
            y: solid.y,
            w: solid.w,
            h: solid.h,
            rotation: solid.rotation || 0,
            flipX: solid.flipX === true,
            flipY: solid.flipY === true,
            routeFlipX: false,
            routeFlipY: false,
            routeAngle: 0,
            solid: solid.solid !== false,
            offset: 0,
            dir: 1
          });
        } else {
          self.staticSolids.push({ x: solid.x, y: solid.y, w: solid.w, h: solid.h, sprite: sprite });
        }
      });
      state.platforms = tkFramePlatforms(state.platforms, this.movingSolids);

      /* Caja de texto: se rasteriza con las mismas palabras, fuente,
       * alineación, subrayado y lista que el editor. Así Phaser no pierde
       * ningún formato (su Text no dibuja subrayado ni viñetas). */
      function tkWrapLabelText(c, text, maxWidth) {
        var lines = [];
        var paragraphs = String(text == null ? "" : text).split("\\n");
        for (var p = 0; p < paragraphs.length; p += 1) {
          var words = paragraphs[p].split(" ");
          var line = "";
          for (var w = 0; w < words.length; w += 1) {
            var word = words[w];
            var candidate = line ? line + " " + word : word;
            if (line && c.measureText(candidate).width > maxWidth) {
              lines.push(line);
              line = word;
            } else {
              line = candidate;
            }
            while (c.measureText(line).width > maxWidth && line.length > 1) {
              var cut = line.length - 1;
              while (cut > 1 && c.measureText(line.slice(0, cut)).width > maxWidth) cut -= 1;
              lines.push(line.slice(0, cut));
              line = line.slice(cut);
            }
          }
          if (line || words.length === 1) lines.push(line);
        }
        return lines;
      }

      function tkPaintLabelText(c, t, w, h, scale) {
        c.save();
        c.clearRect(0, 0, w * scale, h * scale);
        c.scale(scale, scale);
        var size = Math.max(6, t.fontSize || 28);
        c.font = (t.italic ? "italic " : "") + (t.bold ? "700 " : "400 ") +
          size + "px " + (t.fontFamily || "'Segoe UI', system-ui, sans-serif");
        c.fillStyle = t.color || "#e2e8f0";
        c.textBaseline = "middle";
        var align = t.align === "center" ? "center" : t.align === "right" ? "right" : "left";
        c.textAlign = align;
        var pad = 4;
        var lines = tkWrapLabelText(c, t.display != null ? t.display : t.text, Math.max(8, w - pad * 2));
        var lineHeight = size * 1.25;
        var top = (h - lines.length * lineHeight) / 2 + lineHeight / 2;
        var tx = align === "center" ? w / 2 : align === "right" ? w - pad : pad;
        c.beginPath();
        c.rect(0, 0, w, h);
        c.clip();
        for (var i = 0; i < lines.length; i += 1) {
          var base = top + i * lineHeight;
          c.fillText(lines[i], tx, base);
          if (t.underline) {
            var width = c.measureText(lines[i]).width;
            var ux = align === "center" ? tx - width / 2 : align === "right" ? tx - width : tx;
            c.fillRect(ux, base + size * 0.38, width, Math.max(1, size / 16));
          }
        }
        c.restore();
      }

      var ropeIds = {};
      (spec.ropes || []).forEach(function (r) { ropeIds[r.id] = true; });
      spec.statics.forEach(function (st, sti) {
        /* Estatuas y props: la capa del diseño decide el plano; el rango de
         * fondo y el z ordenan dentro de ella, como en Probar. */
        var depth = st.layer === "background" ? -10 + (st.rank || 0) : st.layer === "hud" ? 2.5 : 1.5;
        if (st.z) depth += Math.max(-500, Math.min(500, st.z)) * 0.001;
        var statSprite;
        var shapeKey = null;
        if (st.shape && st.shape.draws && st.shape.draws.length && self.textures && self.textures.createCanvas) {
          /* Figura de Formas: se pinta en una textura con la misma geometría
           * del editor y se coloca como cualquier prop (giro, espejo, capa). */
          shapeKey = "tkshape-" + sti;
          if (!self.textures.exists(shapeKey)) {
            var shapeTex = self.textures.createCanvas(shapeKey, Math.max(1, Math.ceil(st.w)), Math.max(1, Math.ceil(st.h)));
            if (shapeTex) {
              tkShapePaint(shapeTex.getContext(), st.shape.draws, 0, 0);
              shapeTex.refresh();
            } else {
              shapeKey = null;
            }
          }
        }
        if (st.text) {
          var textAlign = st.text.align === "center" ? 0.5 : st.text.align === "right" ? 1 : 0;
          var textX = st.x + st.w * textAlign;
          var textKey = "tktext-" + sti;
          var textScale = st.w <= 900 ? 2 : 1;
          var textImage = false;
          if (self.textures && self.textures.createCanvas) {
            if (self.textures.exists(textKey)) self.textures.remove(textKey);
            var textTex = self.textures.createCanvas(
              textKey,
              Math.max(1, Math.ceil(st.w * textScale)),
              Math.max(1, Math.ceil(st.h * textScale))
            );
            if (textTex) {
              tkPaintLabelText(textTex.getContext(), st.text, st.w, st.h, textScale);
              textTex.refresh();
              statSprite = self.add.image(textX, st.y + st.h / 2, textKey)
                .setOrigin(textAlign, 0.5).setDisplaySize(st.w, st.h).setDepth(depth);
              textImage = true;
            }
          }
          if (!textImage) {
            var textStyle = {
              fontFamily: st.text.fontFamily || "'Segoe UI', system-ui, sans-serif",
              fontSize: Math.max(6, st.text.fontSize) + "px",
              color: st.text.color || "#e2e8f0",
              fontStyle: (st.text.bold ? "bold " : "") + (st.text.italic ? "italic" : "") || "normal",
              align: st.text.align || "left",
              wordWrap: { width: Math.max(1, st.w), useAdvancedWrap: true }
            };
            statSprite = self.add.text(textX, st.y + st.h / 2, st.text.display || st.text.text || " ", textStyle)
              .setOrigin(textAlign, 0.5).setDepth(depth);
          }
          if (st.rotation) statSprite.setRotation(st.rotation * Math.PI / 180);
          statSprite.setFlipX(st.flipX === true);
          statSprite.setFlipY(st.flipY === true);
          if (typeof st.opacity === "number") statSprite.setAlpha(st.opacity);
        } else if (shapeKey) {
          statSprite = self.add.image(st.x + st.w / 2, st.y + st.h / 2, shapeKey)
            .setDisplaySize(st.w, st.h).setDepth(depth);
          if (st.rotation) statSprite.setRotation(st.rotation * Math.PI / 180);
          statSprite.setFlipX(st.flipX === true);
          statSprite.setFlipY(st.flipY === true);
          if (typeof st.opacity === "number") statSprite.setAlpha(st.opacity);
        } else if (st.sheet && self.textures.exists(st.sheet)) {
          /* Decoración animada (objeto estático marcado decorativo, NPC sin
           * rol…): sprite con su hoja y el clip idle en bucle. Sin física, sin
           * controles y sin barra de vida: se mueve sólo si su ruta lo dice. */
          var dsheet = sheetOf(st.sheet);
          statSprite = self.add.sprite(st.x + st.w / 2, st.y + st.h / 2, st.sheet, 0).setDepth(depth);
          if (dsheet) fitSheet(statSprite, dsheet, st.w, st.h);
          else statSprite.setDisplaySize(st.w, st.h);
          var danims = ensureAnims(self, dsheet, "decor_", true);
          var dclip = danims[st.clip || (dsheet && dsheet.defaultClip)] ||
            (dsheet ? danims[dsheet.defaultClip] : null);
          if (dclip) statSprite.anims.play(dclip, true);
          if (st.rotation) statSprite.setRotation(st.rotation * Math.PI / 180);
          statSprite.setFlipX(st.flipX === true);
          statSprite.setFlipY(st.flipY === true);
          if (typeof st.opacity === "number") statSprite.setAlpha(st.opacity);
        } else if (st.image && self.textures.exists(st.image)) {
          statSprite = self.add.image(st.x + st.w / 2, st.y + st.h / 2, st.image)
            .setDepth(depth);
          statSprite.setDisplaySize(st.w, st.h);
          tkApplyImageFit(statSprite, st.fit, st.w, st.h);
          if (st.rotation) statSprite.setRotation(st.rotation * Math.PI / 180);
          statSprite.setFlipX(st.flipX === true);
          statSprite.setFlipY(st.flipY === true);
          if (typeof st.opacity === "number") statSprite.setAlpha(st.opacity);
        } else if (ropeIds[st.id]) {
          /* Una cuerda sola no lleva marcador gris: el efecto ES el dibujo.
           * El rectángulo queda invisible para conservar reglas y y-sort. */
          statSprite = self.add.rectangle(st.x + st.w / 2, st.y + st.h / 2, st.w, st.h, 0x000000, 0)
            .setDepth(depth);
          if (st.rotation) statSprite.setRotation(st.rotation * Math.PI / 180);
        } else {
          statSprite = self.add.rectangle(st.x + st.w / 2, st.y + st.h / 2, st.w, st.h, st.color, 0.3)
            .setStrokeStyle(1, st.color, 0.8).setDepth(depth);
          if (st.rotation) statSprite.setRotation(st.rotation * Math.PI / 180);
          if (typeof st.opacity === "number") statSprite.setAlpha(0.3 * st.opacity);
          /* La etiqueta viaja con el sprite: si la pieza es una caja sokoban,
           * el empuje la desplaza junto al rectángulo (syncSkBoxes). */
          statSprite.__tkSkLabel = self.add.text(st.x + 4, st.y + 4, st.label, {
            fontFamily: "Segoe UI, sans-serif", fontSize: "11px", color: "#cbd5e1"
          }).setDepth(2.6);
        }
        if (st.ysort) {
          self.ysortSprites.push({ sprite: statSprite, h: st.h, z: st.z || 0 });
        }
        self.ruleSprites[st.id] = statSprite;
        if (st.path) self.rulePathIds[st.id] = true;
        if (st.path) {
          self.visualActors.push({
            id: st.id,
            sprite: statSprite,
            path: prepSpecPath({
              points: st.path.points, speed: st.path.speed, mode: st.path.mode,
              closed: st.path.closed, autoOrient: st.path.autoOrient === true,
              smooth: st.path.smooth, segments: st.path.segments,
              phase: st.path.phase != null ? st.path.phase : sti * 0.7
            }),
            rotation: st.rotation || 0,
            flipX: st.flipX === true,
            flipY: st.flipY === true,
            ysort: st.ysort === true,
            z: st.z || 0,
            h: st.h
          });
        }
      });

      /* Cuerdas (properties.rope): una capa por pieza con la geometría de Probar.
       * Las anclas locales se convierten a mundo y el giro de la pieza se
       * refleja en la curva al dibujar. El estado del puente se reinicia aquí:
       * un restart de la escena vuelve a empezar sin depresión pendiente. */
      this.ropeStates = {};
      /* Corte de cuerda: estado de sesión por cuerda cortable; el restart de
       * la escena rehace este mapa y todo vuelve a estar intacto. */
      this.ropeCutStates = {};
      this.ropePrevFeet = null;
      this.ropeOnBridge = false;
      state.ropes = {};
      this.ropeItems = (spec.ropes || []).map(function (r) {
        var g = self.add.graphics();
        var depth = r.layer === "background" ? -10 : r.layer === "hud" ? 2.5 : 1.5;
        if (r.layer === "objects" && r.ysort === true) {
          /* Misma profundidad por Y que su pieza, un pelo por delante para
           * que la cuerda nunca quede oculta por su propio sprite. */
          depth = tkYSortPieceDepth(tkYSortAnchorY(r.y, r.h), r.z) + 0.001;
        }
        if (r.z && !(spec.semi3D === true && r.layer === "objects" && r.ysort === true)) {
          depth += Math.max(-500, Math.min(500, r.z)) * 0.001;
        }
        g.setDepth(depth + 0.02);
        if (typeof r.opacity === "number") g.setAlpha(Math.max(0, Math.min(1, r.opacity)));
        /* Mezcla declarativa: mismos enteros que Phaser.BlendModes. */
        if (r.spec && r.spec.blend === "add") g.setBlendMode(1);
        else if (r.spec && r.spec.blend === "multiply") g.setBlendMode(2);
        else if (r.spec && r.spec.blend === "screen") g.setBlendMode(3);
        var item = {
          id: r.id,
          graphics: g,
          x: r.x,
          y: r.y,
          w: r.w,
          h: r.h,
          flipX: r.flipX === true,
          flipY: r.flipY === true,
          rotation: Number(r.rotation) || 0,
          spec: r.spec,
          color: tkRopeColor(r.spec && r.spec.color)
        };
        var bridge = r.spec && r.spec.walkable ? ropeBridgeIdle() : null;
        if (bridge) {
          self.ropeStates[r.id] = bridge;
          state.ropes[r.id] = { contact: null, dent: 0 };
        }
        if (r.spec && r.spec.cut) {
          self.ropeCutStates[r.id] = ropeCutIdle(r.spec.cuts);
        }
        tkRopeDraw(item, 0, bridge);
        return item;
      });

      var psheet = spec.player.sheet ? sheetOf(spec.player.sheet) : null;
      if (psheet) {
        this.player = this.physics.add.sprite(this.start.x, this.start.y, psheet.key, 0);
        fitSheet(this.player, psheet, spec.player.w, spec.player.h);
        /* El cuerpo usa el rect de diseño (w×h), no el fotograma sin escalar:
         * la colisión visible coincide con Probar y la vista previa. Phaser
         * multiplica el tamaño por la escala del sprite, así que se pasa en
         * píxeles de origen y se centra sobre la posición del jugador. Con el
         * fotograma 33×32 escalado a 48×64, pasar 48×64 dejaba el cuerpo
         * 69×94 y 16 px por debajo de los pies: el jugador se hundía en el
         * suelo al arrancar. */
        tkFitBody(this.player, spec.player.w, spec.player.h, spec.player.hitbox, psheet);
        this.playerAnims = ensureAnims(this, psheet, "player_");
        this.playerDefaultClip = psheet.defaultClip;
        this.playerRefs = spec.player.refs || null;
        this.playerBaseFlip = spec.player.flipX === true;
        this.playerAttackTimer = 0;
        this.playerAirTime = 0;
        this.playerFace = 1;
        state.anim = this.playerAnims.idle ? "idle" : this.playerDefaultClip;
        var pstart = this.playerAnims.idle || this.playerAnims[this.playerDefaultClip];
        if (pstart) this.player.anims.play(pstart, true);
        this.player.on("animationupdate", function (anim, frame) {
          var byFrame = self.__tropikalClipMarkers && self.__tropikalClipMarkers[anim.key];
          if (!byFrame) return;
          var abs = frame && (typeof frame.textureFrame === "number"
            ? frame.textureFrame
            : typeof frame.index === "number" ? frame.index : Number(frame.frame));
          if (!Number.isFinite(abs)) return;
          var markers = byFrame[abs];
          if (!markers) return;
          for (var i = 0; i < markers.length; i++) {
            var marker = markers[i];
            self.markerPulse(marker.kind, self.player.x, self.player.y);
            var probe = window.__tropikalMarkers || (window.__tropikalMarkers = []);
            probe.push({
              kind: marker.kind,
              clip: anim.key,
              value: marker.value || "",
              at: Math.round(state.t * 1000)
            });
          }
        });
      } else {
        var ptex = textureKey(this, spec.player.image, "player", spec.player.w, spec.player.h);
        this.player = this.physics.add.image(this.start.x, this.start.y, ptex);
        fitImage(this.player, spec.player.w, spec.player.h);
        tkFitBody(this.player, spec.player.w, spec.player.h, spec.player.hitbox);
        this.playerBaseFlip = spec.player.flipX === true;
      }
      this.player.setDepth(10);
      this.playerFace = 1;
      this.playerAttackTimer = 0;
      /* Tanque lateral (#43): barra orientable con el pivote del cuerpo. */
      this.tankAim = spec.player.tank ? tkAimElevation(0, spec.player.tank) : 0;
      this.tankBar = null;
      if (spec.player.tank) {
        this.tankBar = this.add.rectangle(
          0, 0, spec.player.tank.length, spec.player.tank.width, spec.player.tank.color, 1
        ).setOrigin(0, 0.5).setDepth(11);
        if (this.tankBar.setStrokeStyle) this.tankBar.setStrokeStyle(1, 0x0f172a, 1);
      }
      /* Sentido vertical del último movimiento (cenital): el reposo
       * direccional elige idle-up/idle-down igual que Probar/preview. */
      this.playerFaceY = 0;
      this.player.setCollideWorldBounds(true, 0.1, 0);
      if (spec.hub) {
        /* El HUB no tiene personaje: la spec lleva un cuerpo mínimo para no
         * bifurcar el motor, pero nunca se ve ni colisiona. */
        this.player.setVisible(false);
        if (this.player.body) {
          this.player.body.setAllowGravity(false);
          this.player.setVelocity(0, 0);
        }
      }
      if (TD) {
        /* Sin gravedad ni salto: el cuerpo lo mueve el núcleo cenital con su
         * propio barrido contra sólidos; el collider arcade no participa. */
        this.player.setBounce(0, 0);
        this.player.body.setAllowGravity(false);
        this.td = { x: TD.spawn.x, y: TD.spawn.y, vx: 0, vy: 0, acc: 0 };
        /* Sokoban: partida nueva con cajas vivas copiadas del spec; el espejo
         * skCreateGame arranca movimientos 0 y pila de deshacer vacía. */
        state.sk = spec.sokoban ? (function () {
          var boxes = spec.sokoban.boxes.map(function (b) {
            return { id: b.id, x: b.x, y: b.y, w: b.w, h: b.h };
          });
          var game = skCreateGame({ x: TD.spawn.x, y: TD.spawn.y }, boxes);
          var covered = skCoveredPlateCount(boxes, spec.sokoban.plates, spec.sokoban.threshold);
          return {
            game: game, boxes: boxes,
            plates: spec.sokoban.plates, threshold: spec.sokoban.threshold,
            actions: spec.sokoban.actions || [],
            covered: covered,
            won: spec.sokoban.plates.length > 0 && covered >= spec.sokoban.plates.length,
            actionId: null
          };
        })() : null;
        this.syncSkBoxes();
        this.player.setPosition(TD.spawn.x + spec.player.w / 2, TD.spawn.y + spec.player.h / 2);
        state.x = Math.round(TD.spawn.x);
        state.y = Math.round(TD.spawn.y);
        state.race = tdRaceInit();
      } else if (ISO) {
        /* Isométrico: la celda manda. El cuerpo no integra velocidad ni
         * colisiona con cajas (el mapa no aporta sólidos en este modo); su
         * posición la fija cada paso el ancla al pie de la celda. */
        this.player.setBounce(0, 0);
        if (this.player.body) {
          this.player.body.setAllowGravity(false);
          this.player.body.moves = false;
          if (this.player.body.checkCollision) this.player.body.checkCollision.none = true;
        }
        this.player.setCollideWorldBounds(false);
        this.player.setVelocity(0, 0);
        this.player.setPosition(this.start.x, this.start.y);
        state.x = Math.round(this.start.x - spec.player.w / 2);
        state.y = Math.round(this.start.y - spec.player.h / 2);
        state.vx = 0;
        state.vy = 0;
      } else {
        this.player.setBounce(0.1, 0);
        /* Gravedad extra sólo del jugador: Phaser suma el gravity del cuerpo a
         * la del mundo. En cenital (gravedad 0) no se toca. */
        var jumpSpeed = spec.player.jumpSpeed || 1;
        if (jumpSpeed !== 1 && this.player.body) {
          this.player.body.setGravityY(spec.gravity * (jumpSpeed - 1));
        }
        this.physics.add.collider(this.player, this.solidBodies, null, function (player, solid) {
          var ladder = self.playerClimbLadder;
          if (!ladder || !solid.body) return true;
          return !ladderPiercesSolid(ladder, {
            x: solid.body.x, y: solid.body.y,
            w: solid.body.width, h: solid.body.height
          });
        });
      }

      this.coinItems = spec.coins.map(function (coin) {
        return self.makeCoinItem(coin);
      });

      this.hazardItems = spec.hazards.map(function (haz) {
        var htex = textureKey(self, haz.image, "hazard", haz.w, haz.h);
        var sprite = self.add.image(haz.x + haz.w / 2, haz.y + haz.h / 2, htex).setDepth(7);
        fitImage(sprite, haz.w, haz.h);
        if (haz.hidden) sprite.setVisible(false);
        return { rect: haz, sprite: sprite };
      });

      this.enemyItems = spec.enemies.map(function (enemy, idx) {
        return self.makeEnemy(enemy, idx);
      });

      this.allyItems = (spec.allies || []).map(function (ally) {
        return self.makeAllyItem(ally);
      });
      /* Emisores: estado propio por pieza. El spec trae el molde ya resuelto
       * y el runtime sólo cuenta copias y dispara. */
      this.emitterItems = (spec.emitters || []).map(function (emitter) {
        return { spec: emitter, nextAt: 0, spawned: 0 };
      });
      /* Foto inicial del ciclo de vida: las piezas de diseño vivas. El diff
       * de cada fotograma avisa de copias de emisor, oleadas, derrotas,
       * recogidas y retiradas; los ids ya presentes no repiten su appear. */
      state.ruleAlive = { enemies: {}, coins: {}, allies: {} };
      for (var seedE = 0; seedE < this.enemyItems.length; seedE++) {
        if (this.enemyItems[seedE].id) state.ruleAlive.enemies[this.enemyItems[seedE].id] = true;
      }
      for (var seedC = 0; seedC < this.coinItems.length; seedC++) {
        var seedCoinId = this.coinItems[seedC].rect && this.coinItems[seedC].rect.id;
        if (seedCoinId && !this.coinItems[seedC].taken) state.ruleAlive.coins[seedCoinId] = true;
      }
      for (var seedA = 0; seedA < this.allyItems.length; seedA++) {
        var seedAllyId = this.allyItems[seedA].rect && this.allyItems[seedA].rect.id;
        if (seedAllyId) state.ruleAlive.allies[seedAllyId] = true;
      }
      state.ruleEvents = [];
      ruleClipSeq = {};

      /* Teclas del rol: las mismas que Probar. Un rol sin capacidad de salto,
         carrera o ataque no registra esas acciones. */
      var bindings = (spec.player.input && spec.player.input.bindings) || {};
      var keyCodeOf = function (token) {
        var t = String(token || "").toLowerCase();
        if (t === " " || t === "space" || t === "spacebar") return Phaser.Input.Keyboard.KeyCodes.SPACE;
        if (t === "arrowleft") return Phaser.Input.Keyboard.KeyCodes.LEFT;
        if (t === "arrowright") return Phaser.Input.Keyboard.KeyCodes.RIGHT;
        if (t === "arrowup") return Phaser.Input.Keyboard.KeyCodes.UP;
        if (t === "arrowdown") return Phaser.Input.Keyboard.KeyCodes.DOWN;
        if (t === "shift") return Phaser.Input.Keyboard.KeyCodes.SHIFT;
        if (t === "control") return Phaser.Input.Keyboard.KeyCodes.CTRL;
        if (t === "alt") return Phaser.Input.Keyboard.KeyCodes.ALT;
        if (t === "enter") return Phaser.Input.Keyboard.KeyCodes.ENTER;
        if (t === "escape") return Phaser.Input.Keyboard.KeyCodes.ESC;
        if (t === "tab") return Phaser.Input.Keyboard.KeyCodes.TAB;
        if (t.length === 1) {
          var upper = t.toUpperCase();
          if (Phaser.Input.Keyboard.KeyCodes[upper] != null) {
            return Phaser.Input.Keyboard.KeyCodes[upper];
          }
          return t.charCodeAt(0);
        }
        return Phaser.Input.Keyboard.KeyCodes[t.toUpperCase()] || null;
      };
      var roleKeys = {};
      var allCodes = [];
      Object.keys(bindings).forEach(function (action) {
        roleKeys[action] = [];
        (bindings[action] || []).forEach(function (token) {
          var code = keyCodeOf(token);
          if (code == null) return;
          try {
            roleKeys[action].push(self.input.keyboard.addKey(code));
            if (allCodes.indexOf(code) < 0) allCodes.push(code);
          } catch (e) { /* tecla no válida: se ignora */ }
        });
      });
      this.roleKeys = roleKeys;
      /* Escaleras: en plataformas la tecla «arriba» comparte binding con el
       * salto y puede venir vacía; el jugador debe poder trepar con ↑/W. */
      if (!roleKeys.up || roleKeys.up.length === 0) {
        roleKeys.up = [];
        ["arrowup", "w"].forEach(function (token) {
          var code = keyCodeOf(token);
          if (code == null) return;
          try {
            roleKeys.up.push(self.input.keyboard.addKey(code));
            if (allCodes.indexOf(code) < 0) allCodes.push(code);
          } catch (e) { /* tecla no válida: se ignora */ }
        });
      }
      this.keyDown = function (action) {
        /* Controles táctiles: misma acción que la tecla, sin duplicar reglas. */
        if (tkTouchKeys[action]) return true;
        /* Clic izquierdo sobre el lienzo = misma acción que la tecla de
         * disparo. Sólo con proyectil por botón; el golpe cuerpo a cuerpo no
         * secuestra el ratón y los botones del HUD viven fuera del canvas. */
        if (action === "attack" && spec.player.input && spec.player.input.attack === true
            && spec.player.attack && spec.player.attack.kind !== "melee"
            && self.input.activePointer && self.input.activePointer.leftButtonDown()) {
          return true;
        }
        var list = self.roleKeys[action] || [];
        for (var i = 0; i < list.length; i += 1) if (list[i].isDown) return true;
        return false;
      };
      if (allCodes.length > 0) this.input.keyboard.addCapture(allCodes);
      // R reinicia la partida desde cero (misma tecla que la vista previa).
      this.input.keyboard.on("keydown-R", function () {
        state.entry = null;
        state.keepProgress = false;
        self.scene.restart();
      });
      this.lastJump = -10000;
      this.lastGrounded = -10000;
      /* Vuelo por aleteo: flanco de salto, si el vuelo sigue activo y el tope
       * de caída original del cuerpo para restaurarlo al aterrizar. */
      this.lastJumpHeld = false;
      this.flightActive = false;
      this.baseMaxFall = this.player.body ? this.player.body.maxVelocity.y : 10000;
      this.inGoal = false;
      this.respawnAt = 0;
      this.vulnerableUntil = 0;
      this.hurtUntil = 0;
      state.hurtTimer = 0;
      state.x = TD
        ? Math.round(TD.spawn.x)
        : ISO
          ? Math.round(this.start.x - spec.player.w / 2)
          : Math.round(this.start.x);
      state.y = TD
        ? Math.round(TD.spawn.y)
        : ISO
          ? Math.round(this.start.y - spec.player.h / 2)
          : Math.round(this.start.y);
      state.grounded = true;
      state.running = true;
      this.visualStep();
      renderScore();
      renderLives();
      if (extraEl && spec.hud.length) extraEl.textContent = spec.hud.join(" \u00b7 ");
      if (winText) winText.textContent = ui.win;
      if (winEl) winEl.className = "";
      if (state.race) {
        renderRace();
        setStatus(raceNextLabel(state.race), "");
      } else {
        idleStatus();
        if (spec.waves) renderWaves();
      }
      /* Fundido de entrada y partida: récord + última escena por proyecto. */
      tkFeelStartFade(spec.feel ? spec.feel.sceneIn : null, null);
      tkSaveTouch(state.sceneId, spec.sceneName, state.score);
      renderSaveRecord();
      var ruleScene = this;
      this.time.delayedCall(0, function () {
        if (ruleStartFired) return;
        ruleStartFired = true;
        ruleRunEvent({ kind: "start" }, ruleScene);
        ruleSceneStart(ruleScene);
      });
      this.input.on("pointerdown", function (pointer) {
        var px = pointer.worldX != null ? pointer.worldX : pointer.x;
        var py = pointer.worldY != null ? pointer.worldY : pointer.y;
        var targetId = ruleTapTarget(px, py, ruleScene);
        ruleRunEvent({ kind: "tap", elementId: targetId }, ruleScene);
      });
    }
    /* Fábrica común de enemigos de escena y de oleada. Añade hp, marca de jefe
     * y caducidad de oleada; así el spawn dinámico no duplica código. */
    makeEnemy(enemy, idx) {
      var self = this;
      var esheet = enemy.sheet ? sheetOf(enemy.sheet) : null;
      var x = enemy.x;
      var y = enemy.y;
      if (enemy.max - enemy.min >= 1) {
        if (enemy.axis === "y") y = Math.max(enemy.min, Math.min(enemy.max, y));
        else x = Math.max(enemy.min, Math.min(enemy.max, x));
      }
      /* Ni al nacer ni al moverse un enemigo puede quedar fuera del mundo. */
      x = Math.max(0, Math.min(x, Math.max(0, spec.width - enemy.w)));
      y = Math.max(0, Math.min(y, Math.max(0, spec.height - enemy.h)));
      /* Isométrico: nace anclado al pie de una celda válida. La patrulla
       * conserva su recorrido ampliado para incluir el punto real. */
      var minEdge = enemy.min;
      var maxEdge = enemy.max;
      if (ISO) {
        var isoSpot = tkIsoSnapRect(ISO, x, y, enemy.w, enemy.h);
        x = isoSpot.x;
        y = isoSpot.y;
        if (enemy.max - enemy.min >= 1) {
          var edge = enemy.axis === "y" ? y : x;
          minEdge = Math.min(enemy.min, edge);
          maxEdge = Math.max(enemy.max, edge);
        }
      }
      var sprite;
      var enemyAnims = null;
      var enemyDefault = null;
      if (esheet) {
        sprite = self.add.sprite(x + enemy.w / 2, y + enemy.h / 2, esheet.key, 0).setDepth(6);
        fitSheet(sprite, esheet, enemy.w, enemy.h);
        enemyAnims = ensureAnims(self, esheet, "enemy_");
        enemyDefault = esheet.defaultClip;
        var enemyClipName = gameClipFor(enemyAnims, enemy.refs, "walk") || esheet.defaultClip;
        var eclip = enemyAnims[enemyClipName] || enemyAnims[esheet.defaultClip];
        if (eclip) sprite.anims.play(eclip, true);
      } else {
        var etex = textureKey(self, enemy.image, "enemy", enemy.w, enemy.h);
        sprite = self.add.image(x + enemy.w / 2, y + enemy.h / 2, etex).setDepth(6);
        fitImage(sprite, enemy.w, enemy.h);
      }
      if (sprite.setFlipX) sprite.setFlipX(enemy.flipX === true);
      if (sprite.setFlipY) sprite.setFlipY(enemy.flipY === true);
      if (enemy.rotation && sprite.setRotation) sprite.setRotation(enemy.rotation * Math.PI / 180);
      return {
        id: enemy.id || ("enemy-" + idx),
        sprite: sprite, dir: 1, hp: enemy.hp, maxHp: enemy.hp, gone: false, sounds: enemy.sounds || null,
        damage: enemy.damage || 1, points: enemy.points || 0,
        attack: enemy.attack ? atkNormalize(enemy.attack) : null,
        attackCooldown: 0, side: "enemy",
        /* Ventana del clip de ataque y barra de vida por enemigo. */
        attackTimer: 0,
        showHealthBar: enemy.showHealthBar !== false,
        projectileArt: enemy.projectileArt || null,
        hpBar: null,
        clip: enemyAnims ? enemyClipName : null,
        anims: enemyAnims, defaultClip: enemyDefault, animFlip: false, hooks: enemy.hooks || null,
        rotation: enemy.rotation || 0,
        flipX: enemy.flipX === true, flipY: enemy.flipY === true,
        routeFlipX: null, routeFlipY: null,
        routeAngle: 0,
        x: x, y: y, w: enemy.w, h: enemy.h,
        hitbox: enemy.hitbox || null,
        min: minEdge, max: maxEdge, axis: enemy.axis,
        speed: enemy.speed, flying: enemy.flying, phase: idx * 0.7,
        useGravity: ISO ? false : enemy.useGravity === true,
        useLadders: ISO ? false : enemy.useLadders === true,
        vy: 0, onGround: false, climbing: false, climbGoalY: null,
        rampSlide: 0,
        homeX: x, homeY: y,
        insideWorld() {
          var maxX = Math.max(0, spec.width - this.w);
          var maxY = Math.max(0, spec.height - this.h);
          this.x = tkClamp(this.x, 0, maxX);
          this.y = tkClamp(this.y, 0, maxY);
          if (!this.sprite) return;
          var minSx = Math.min(this.w / 2, spec.width / 2);
          var maxSx = Math.max(minSx, spec.width - this.w / 2);
          var minSy = Math.min(this.h / 2, spec.height / 2);
          var maxSy = Math.max(minSy, spec.height - this.h / 2);
          this.sprite.x = tkClamp(this.sprite.x, minSx, maxSx);
          this.sprite.y = tkClamp(this.sprite.y, minSy, maxSy);
        },
        active: !enemy.activation,
        activationTimer: 0,
        activationCfg: enemy.activation || null,
        wave: enemy.wave || 0,
        until: enemy.until || 0,
        boss: enemy.boss === true,
        blueprintId: enemy.blueprintId || "",
        ysort: enemy.ysort === true,
        path: enemy.path
          ? prepSpecPath({
              points: enemy.path.points, speed: enemy.path.speed,
              mode: enemy.path.mode, closed: enemy.path.closed,
              autoOrient: enemy.path.autoOrient === true,
              smooth: enemy.path.smooth, segments: enemy.path.segments,
              phase: enemy.path.phase != null ? enemy.path.phase : idx * 0.7
            })
          : null,
        orbit: enemy.orbit
          ? {
              cx: enemy.orbit.cx, cy: enemy.orbit.cy, radius: enemy.orbit.radius,
              angularSpeed: enemy.orbit.angularSpeed,
              phase: enemy.orbit.phase != null ? enemy.orbit.phase : idx * 0.7,
              direction: enemy.orbit.direction, startAngle: enemy.orbit.startAngle
            }
          : null,
        chaseCfg: enemy.chase || null,
        chase: enemy.chase
          ? { phase: "idle", alertTimer: 0, graceTimer: 0, lastSeen: null, detected: false, blocked: false, facing: 1 }
          : null,
        homing: enemy.homing
          ? {
              speed: enemy.homing.speed,
              turnRate: enemy.homing.turnRate,
              fuel: enemy.homing.fuel,
              fuelLeft: enemy.homing.fuel,
              damage: enemy.homing.damage,
              retargetMs: enemy.homing.retargetMs,
              retarget: 0,
              angle: 0,
              targetX: 0,
              targetY: 0,
              expired: false
            }
          : null
      };
    }
    /* Fábrica de recogibles: la usan las monedas de diseño y los emisores. */
    makeCoinItem(coin) {
      var self = this;
      /* Las copias de un emisor son botín de la visita: no se confunden con
       * un recogible de diseño ya tomado en otra vuelta a la escena. */
      var wasTaken = !coin.emitterId &&
        (state.collected[state.sceneId] || []).indexOf(coin.id) >= 0;
      if (wasTaken) {
        return { rect: coin, sprite: null, taken: true, emitterId: coin.emitterId || "" };
      }
      /* Isométrico: el recogible aparece al pie de una celda válida. */
      if (ISO) {
        var coinSpot = tkIsoSnapRect(ISO, coin.x, coin.y, coin.w, coin.h);
        coin = Object.assign({}, coin, { x: coinSpot.x, y: coinSpot.y });
      }
      var csheet = coin.sheet ? sheetOf(coin.sheet) : null;
      var sprite;
      if (csheet) {
        sprite = self.add.sprite(coin.x + coin.w / 2, coin.y + coin.h / 2, csheet.key, 0).setDepth(5);
        fitSheet(sprite, csheet, coin.w, coin.h);
        var canims = ensureAnims(self, csheet, "coin_");
        var cclip = canims.spin || canims[csheet.defaultClip];
        if (cclip) sprite.anims.play(cclip, true);
      } else {
        var ctex = textureKey(self, coin.image, "coin", coin.w, coin.h);
        sprite = self.add.image(coin.x + coin.w / 2, coin.y + coin.h / 2, ctex).setDepth(5);
        fitImage(sprite, coin.w, coin.h);
      }
      return { rect: coin, sprite: sprite, taken: false, emitterId: coin.emitterId || "" };
    }
    /* Fábrica de recolectores: misma animación y contrato que la pieza. */
    makeAllyItem(ally) {
      var self = this;
      /* Isométrico: el aliado aparece al pie de una celda válida. */
      if (ISO) {
        var allySpot = tkIsoSnapRect(ISO, ally.x, ally.y, ally.w, ally.h);
        ally = Object.assign({}, ally, { x: allySpot.x, y: allySpot.y });
      }
      var asheet = ally.sheet ? sheetOf(ally.sheet) : null;
      var sprite;
      var anims = null;
      var defaultClip = "";
      if (asheet) {
        sprite = self.add.sprite(ally.x + ally.w / 2, ally.y + ally.h / 2, asheet.key, 0).setDepth(6);
        fitSheet(sprite, asheet, ally.w, ally.h);
        anims = ensureAnims(self, asheet, "ally_");
        defaultClip = asheet.defaultClip;
        var aclip = gameClipFor(anims, ally.refs, "walk") || anims[defaultClip];
        if (aclip) sprite.anims.play(aclip, true);
      } else {
        var atex = textureKey(self, ally.image, "ally", ally.w, ally.h);
        sprite = self.add.image(ally.x + ally.w / 2, ally.y + ally.h / 2, atex).setDepth(6);
        fitImage(sprite, ally.w, ally.h);
      }
      return {
        rect: ally,
        sprite: sprite,
        x: ally.x,
        y: ally.y,
        homeX: ally.x + ally.w / 2,
        homeY: ally.y + ally.h / 2,
        speed: ally.speed,
        radius: ally.radius,
        targetId: "",
        carrying: 0,
        moving: false,
        anims: anims,
        defaultClip: defaultClip,
        refs: ally.refs || null,
        hooks: ally.hooks || null,
        face: 1,
        emitterId: ally.emitterId || ""
      };
    }
    /* Barra continua de vida sobre el enemigo: fondo + relleno con dos
     * rectángulos del mundo (el zoom de cámara los escala como al sprite).
     * Sólo aparece con daño real; el jefe la muestra siempre. */
    destroyEnemyBar(item) {
      if (!item || !item.hpBar) return;
      try { item.hpBar.bg.destroy(); } catch (e) {}
      try { item.hpBar.fill.destroy(); } catch (e) {}
      item.hpBar = null;
    }
    syncEnemyBar(item) {
      if (!item) return;
      var boss = item.boss === true;
      var show = item.showHealthBar !== false || boss;
      var damaged = item.maxHp > 0 && item.hp > 0 && item.hp < item.maxHp;
      if (!show || !damaged || item.gone || !item.sprite) {
        this.destroyEnemyBar(item);
        return;
      }
      var width = enemyBarWidth(item.w, boss);
      var height = boss ? 7 : 5;
      var cx = item.sprite.x;
      var top = item.sprite.y - item.h / 2 - 6 - height;
      var ratio = Math.max(0, Math.min(1, item.hp / Math.max(1, item.maxHp)));
      if (!item.hpBar) {
        var bg = this.add.rectangle(cx, top, width, height, 0x111827, 0.92).setDepth(12);
        if (bg.setStrokeStyle) bg.setStrokeStyle(1, 0xf8fafc, 0.9);
        var fill = this.add.rectangle(cx, top, width, height, enemyBarFillColor(ratio), 1)
          .setDepth(12.05).setOrigin(0, 0.5);
        item.hpBar = { bg: bg, fill: fill };
      }
      var bar = item.hpBar;
      bar.bg.x = cx;
      bar.bg.y = top;
      bar.fill.x = cx - width / 2;
      bar.fill.y = top;
      bar.fill.setDisplaySize(Math.max(1, width * ratio), height);
      bar.fill.setFillStyle(enemyBarFillColor(ratio), 1);
    }
    /* Consumo visible de marcadores del clip: paso, disparo e impacto dejan una
     * marca breve en el punto del jugador. La animación sigue mandando: el
     * marcador no crea física ni cambia el ataque, sólo hace visible el fotograma
     * exacto en que ocurre. */
    markerPulse(kind, x, y) {
      var color = kind === "step" ? 0xd8b4fe : kind === "shoot" ? 0xf59e0b : 0xef4444;
      var shape = kind === "step"
        ? this.add.ellipse(x, y + 18, 18, 6, color, 0.75)
        : this.add.circle(x, y, 9, color, 0.15).setStrokeStyle(2, color, 0.9);
      shape.setDepth(11);
      this.tweens.add({
        targets: shape,
        alpha: 0,
        scaleX: 2.4,
        scaleY: 2.4,
        duration: 260,
        onComplete: function () { shape.destroy(); }
      });
    }
    /* Recolectores: mismos números que Probar. Eligen el recogible libre más
     * cercano dentro de su radio, lo cargan y vuelven a su origen; depositar
     * suma puntos y cuenta como recogido. */
    allyStep(dt) {
      var self = this;
      if (!this.allyItems || this.allyItems.length === 0) return;
      var claimed = {};
      this.allyItems.forEach(function (ally) {
        if (ally.targetId && !ally.carrying) claimed[ally.targetId] = true;
      });
      this.allyItems.forEach(function (ally) {
        var cx = ally.x + ally.rect.w / 2;
        var cy = ally.y + ally.rect.h / 2;
        var target = null;
        var coin = null;
        if (ally.carrying) {
          target = { x: ally.homeX, y: ally.homeY };
          var homeDx = target.x - cx;
          var homeDy = target.y - cy;
          if (Math.hypot(homeDx, homeDy) <= Math.max(4, ally.speed * dt)) {
            state.score += ally.carrying;
            state.taken += 1;
            tkTimelineTrigger("pickup");
            ally.x = ally.homeX - ally.rect.w / 2;
            ally.y = ally.homeY - ally.rect.h / 2;
            ally.carrying = 0;
            ally.moving = false;
            renderScore();
            idleStatus();
          }
        } else {
          var best = Infinity;
          for (var ci = 0; ci < self.coinItems.length; ci++) {
            var candidate = self.coinItems[ci];
            if (candidate.taken || claimed[candidate.rect.id]) continue;
            var ccx = candidate.rect.x + candidate.rect.w / 2;
            var ccy = candidate.rect.y + candidate.rect.h / 2;
            var dist = Math.hypot(ccx - cx, ccy - cy);
            if (dist > ally.radius || dist >= best) continue;
            best = dist;
            coin = candidate;
          }
          if (coin) {
            ally.targetId = coin.rect.id;
            claimed[coin.rect.id] = true;
            target = {
              x: coin.rect.x + coin.rect.w / 2,
              y: coin.rect.y + coin.rect.h / 2
            };
          } else {
            ally.targetId = "";
            target = { x: ally.homeX, y: ally.homeY };
          }
        }
        var dx = target.x - cx;
        var dy = target.y - cy;
        var distance = Math.hypot(dx, dy);
        if (distance > 0.001) {
          var step = Math.min(distance, ally.speed * dt);
          ally.x = Math.max(0, Math.min(spec.width - ally.rect.w, ally.x + (dx / distance) * step));
          ally.y = Math.max(0, Math.min(spec.height - ally.rect.h, ally.y + (dy / distance) * step));
          ally.moving = step > 0.001;
          if (Math.abs(dx) > 0.5) ally.face = dx < 0 ? -1 : 1;
        } else {
          ally.moving = false;
        }
        if (coin && intersects(coin.rect, {
          x: ally.x, y: ally.y, width: ally.rect.w, height: ally.rect.h
        })) {
          coin.taken = true;
          coin.sprite.destroy();
          ally.carrying = coin.rect.points || 0;
          ally.targetId = "";
          ally.moving = false;
          playSound(coin.rect.sounds && coin.rect.sounds.pickup, "pickup");
        }
        ally.sprite.setPosition(ally.x + ally.rect.w / 2, ally.y + ally.rect.h / 2);
        if (ally.anims) {
          var clipName = gameClipFor(ally.anims, ally.refs, ally.moving ? "walk" : "idle") || ally.defaultClip;
          var animKey = ally.anims[clipName] || ally.anims[ally.defaultClip];
          if (animKey && (!ally.sprite.anims.currentAnim || ally.sprite.anims.currentAnim.key !== animKey)) {
            ally.sprite.anims.play(animKey, true);
          }
          ally.sprite.setFlipX(ally.face < 0);
        }
      });
    }
    /* Ventana de diseño de la escena: la cámara declarada o el mundo entero. */
    baseView() {
      if (spec.camera) {
        return { w: spec.camera.w, h: spec.camera.h, zoom: spec.camera.zoom };
      }
      return { w: spec.width, h: spec.height, zoom: 1 };
    }
    /* El zoom se recalcula con la etapa real para que la ventana de diseño
     * quepa entera y el espacio sobrante descubra más mundo. */
    applyViewZoom() {
      var base = this.baseView();
      var sw = Math.max(1, this.scale.width);
      var sh = Math.max(1, this.scale.height);
      var baseAspect = base.w / base.h;
      var stageAspect = sw / sh;
      var zoom = (stageAspect >= baseAspect ? sh / base.h : sw / base.w) * base.zoom;
      this.viewZoom = zoom;
      this.cameras.main.setZoom(zoom);
    }
    currentView() {
      var zoom = this.viewZoom > 0 ? this.viewZoom : 1;
      var sw = Math.max(1, this.scale.width);
      var sh = Math.max(1, this.scale.height);
      return { w: sw / zoom, h: sh / zoom, zoom: zoom };
    }
    handleResize() {
      this.applyViewZoom();
      if (spec.camera && this.cam) {
        var v = this.currentView();
        this.cam = camClamp(spec.camera, this.cam.x, this.cam.y, v);
      } else if (!spec.camera) {
        this.cameras.main.centerOn(spec.width / 2, spec.height / 2);
      }
      this.applyCamera();
      layoutHudLayer();
    }
    /* Aplica la ventana al camera de Phaser. Phaser centra el zoom: su scroll
     * es el centro visible menos media ventana, no la esquina del mundo. */
    applyCamera() {
      if (!spec.camera || !this.cam) return;
      var v = this.currentView();
      var main = this.cameras.main;
      main.setZoom(v.zoom);
      var sx = (feel.shakeX || 0) / (v.zoom || 1);
      var sy = (feel.shakeY || 0) / (v.zoom || 1);
      main.setScroll(
        this.cam.x + v.w / 2 - main.width / 2 + sx,
        this.cam.y + v.h / 2 - main.height / 2 + sy
      );
      state.camera = { x: Math.round(this.cam.x), y: Math.round(this.cam.y), zoom: v.zoom };
      backdropCamera(this.cam.x, this.cam.y);
    }
    /* Aplica sólo el desplazamiento de sacudida sobre el encuadre actual. Sin
     * cámara declarada la escena se centra; el temblor se suma en píxeles de
     * pantalla (dividido por el zoom, como en Probar). */
    applyCameraShake() {
      if (!this.player) return;
      var main = this.cameras.main;
      var zoom = this.viewZoom > 0 ? this.viewZoom : 1;
      var sx = (feel.shakeX || 0) / zoom;
      var sy = (feel.shakeY || 0) / zoom;
      if (spec.camera && this.cam) {
        this.applyCamera();
        return;
      }
      main.setScroll(
        spec.width / 2 - main.width / 2 + sx,
        spec.height / 2 - main.height / 2 + sy
      );
      backdropCamera(0, 0);
    }
    /* Mosaicos de fondo: el TileSprite vive fijo a la cámara (scrollFactor 0)
     * y su tilePosition avanza con la esquina visible × factor. La posición
     * compensa el zoom (Phaser escala los objetos de scroll 0 alrededor del
     * centro) y el tamaño cubre la ventana actual, así funciona con cámara
     * follow, auto-scroll y redimensionado. */
    parallaxStep() {
      if (!this.parallaxTiles || !this.parallaxTiles.length) return;
      var v = this.currentView();
      var zoom = v.zoom > 0 ? v.zoom : 1;
      var ox = (this.scale.width / 2) * (1 - 1 / zoom);
      var oy = (this.scale.height / 2) * (1 - 1 / zoom);
      var camX = this.cam ? this.cam.x : 0;
      var camY = this.cam ? this.cam.y : 0;
      for (var i = 0; i < this.parallaxTiles.length; i++) {
        var item = this.parallaxTiles[i];
        var ts = item.sprite;
        ts.setPosition(ox, oy);
        if (ts.width !== v.w || ts.height !== v.h) ts.setSize(v.w, v.h);
        ts.tilePositionX = (camX * item.factor) / item.scaleX;
        ts.tilePositionY = (camY * item.factor) / item.scaleY;
      }
    }
    cameraStep(dt) {
      if (!spec.camera || !this.cam) { state.camera = null; backdropCamera(0, 0); return; }
      var c = spec.camera;
      /* Auto-scroll: la ventana sube sola a velocidad fija hasta la cima
       * (y = 0); no sigue al jugador. Mismo contrato que Probar y preview. */
      if (c.autoScrollSpeed > 0) {
        var av = this.currentView();
        var aNextY = Math.max(0, this.cam.y - c.autoScrollSpeed * Math.max(0, dt));
        var nextCam = camClamp(c, this.cam.x, aNextY, av);
        /* Pared de frente al ascenso: el empuje del borde se mide contra la
         * ventana que se pinta y, si metería al jugador en un sólido, la
         * ventana ESPERA este paso; al liberarse el scroll continúa. */
        var aPush = this.autoScrollPlayerBottom() - (nextCam.y + av.h);
        if (!(aPush > 1e-9 && this.autoScrollPushBlocked(aPush))) this.cam = nextCam;
        this.applyCamera();
        this.autoScrollClamp(av);
        renderAltitude();
        return;
      }
      if (!c.follow) { this.applyCamera(); return; }
      var v = this.currentView();
      var body = this.player.body;
      var vx = TD ? state.vx || 0 : body ? body.velocity.x : 0;
      var speed = TD ? TD.move.moveSpeed : spec.player.speed > 1 ? spec.player.speed : 300;
      var ratio = Math.abs(vx) > 1 ? Math.max(-1, Math.min(1, vx / speed)) : 0;
      var tx = this.player.x + ratio * v.w * CAM_LEAD;
      var ty = this.player.y;
      var ccx = this.cam.x + v.w / 2;
      var ccy = this.cam.y + v.h / 2;
      var dzW = v.w * CAM_DZ;
      var dzH = v.h * CAM_DZ;
      var dx = ccx;
      var dy = ccy;
      if (tx > ccx + dzW / 2) dx = tx - dzW / 2;
      else if (tx < ccx - dzW / 2) dx = tx + dzW / 2;
      if (ty > ccy + dzH / 2) dy = ty - dzH / 2;
      else if (ty < ccy - dzH / 2) dy = ty + dzH / 2;
      var alpha = 1 - Math.pow(1 - c.smoothing, Math.max(0, dt) * 60);
      var nx = ccx + (dx - ccx) * alpha;
      var ny = ccy + (dy - ccy) * alpha;
      this.cam = camClamp(c, nx - v.w / 2, ny - v.h / 2, v);
      this.applyCamera();
    }
    /* Auto-scroll: borde inferior del jugador en coordenadas de mundo. En
     * cenital td.y es la esquina; el sprite de Phaser va centrado. */
    autoScrollPlayerBottom() {
      if (TD && this.td) return this.td.y + spec.player.h;
      return this.player.y + spec.player.h / 2;
    }
    /* Caja efectiva (inset de hitbox) del jugador, esquina superior izquierda. */
    autoScrollPlayerBody() {
      var pw = spec.player.w, ph = spec.player.h;
      var hb = spec.player.hitbox || null;
      var ox = hb ? hb.x * pw : 0, oy = hb ? hb.y * ph : 0;
      var x, y;
      if (TD && this.td) { x = this.td.x; y = this.td.y; }
      else { x = this.player.x - pw / 2; y = this.player.y - ph / 2; }
      return {
        x: x + ox, y: y + oy,
        w: hb ? hb.w * pw : pw,
        h: hb ? hb.h * ph : ph
      };
    }
    /* Auto-scroll: ¿el empuje hacia arriba metería al jugador en un sólido?
     * Barre sólo la franja nueva con la caja efectiva; un sólido debajo o
     * tocando el cuerpo no frena el ascenso. Mismo contrato que Probar y
     * preview. */
    autoScrollPushBlocked(dy) {
      if (!(dy > 0)) return false;
      var body = this.autoScrollPlayerBody();
      var strip = { x: body.x, y: body.y - dy, w: body.w, h: dy };
      var solids = TD ? this.tdSolids() : this.movingSolids.concat(this.staticSolids || []);
      for (var i = 0; i < solids.length; i++) {
        var s = tkHitboxRect(solids[i]);
        if (!(s.w > 0) || !(s.h > 0)) continue;
        if (strip.x < s.x + s.w - 1e-7 && strip.x + strip.w > s.x + 1e-7 &&
            strip.y < s.y + s.h - 1e-7 && strip.y + strip.h > s.y + 1e-7) {
          return true;
        }
      }
      return false;
    }
    /* Auto-scroll: el jugador se mueve libre dentro de la ventana visible pero
     * no puede salirse: se clampa a los cuatro bordes del rect visible. Mismo
     * contrato que Probar y preview. El argumento v es la ventana visible. */
    autoScrollClamp(v) {
      var pw = spec.player.w, ph = spec.player.h;
      var minX = this.cam.x + pw / 2;
      var maxX = Math.max(minX, this.cam.x + v.w - pw / 2);
      var minY = this.cam.y + ph / 2;
      var maxY = Math.max(minY, this.cam.y + v.h - ph / 2);
      if (TD && this.td) {
        var tcx = this.td.x + pw / 2;
        var tcy = this.td.y + ph / 2;
        var tnx = Math.max(minX, Math.min(maxX, tcx));
        var tny = Math.max(minY, Math.min(maxY, tcy));
        if (tnx !== tcx || tny !== tcy) {
          this.td.x = tnx - pw / 2;
          this.td.y = tny - ph / 2;
          /* Sólo se corta la velocidad que empuja CONTRA el borde; el empuje
           * del scroll lleva al jugador con la ventana y conserva su input. */
          if ((tnx < tcx && this.td.vx < 0) || (tnx > tcx && this.td.vx > 0)) this.td.vx = 0;
          if ((tny < tcy && this.td.vy > 0) || (tny > tcy && this.td.vy < 0)) this.td.vy = 0;
          this.player.setPosition(tnx, tny);
          if (this.player.body && this.player.body.updateFromGameObject) this.player.body.updateFromGameObject();
          state.x = Math.round(this.td.x);
          state.y = Math.round(this.td.y);
        }
        return;
      }
      var px = Math.max(minX, Math.min(maxX, this.player.x));
      var py = Math.max(minY, Math.min(maxY, this.player.y));
      if (px !== this.player.x || py !== this.player.y) {
        var pvy = this.player.body ? this.player.body.velocity.y : 0;
        var stopY = (py < this.player.y && pvy > 0) || (py > this.player.y && pvy < 0);
        this.player.setPosition(px, py);
        if (stopY) this.player.setVelocityY(0);
        if (this.player.body && this.player.body.updateFromGameObject) this.player.body.updateFromGameObject();
        state.x = Math.round(px - pw / 2);
        state.y = Math.round(py - ph / 2);
      }
    }
    flightMode(on) {
      if (TD || !this.player || !this.player.body) return;
      var flap = spec.player.flap;
      var active = on === true && !!flap;
      if (active) {
        /* Phaser suma la gravedad del cuerpo a la del mundo: el extra se
         * ajusta para que la gravedad total sea escena × flapGravity. */
        this.player.body.setGravityY(spec.gravity * (flap.gravityScale - 1));
        this.player.body.setMaxVelocity(this.player.body.maxVelocity.x, flap.fallMax);
      } else {
        this.player.body.setGravityY(
          spec.gravity * ((spec.player.jumpSpeed || 1) - 1)
        );
        this.player.body.setMaxVelocity(
          this.player.body.maxVelocity.x,
          this.baseMaxFall || 10000
        );
      }
      this.flightActive = active;
    }
    respawn(time) {
      var sx = TD ? TD.spawn.x + spec.player.w / 2 : this.start.x;
      var sy = TD ? TD.spawn.y + spec.player.h / 2 : this.start.y;
      flyStop();
      if (this.flightActive) this.flightMode(false);
      this.player.setPosition(sx, sy);
      this.player.setVelocity(0, 0);
      /* Isométrico: el cuerpo reaparece en su celda de salida, anclado al pie. */
      if (ISO) {
        this.isoCell = { x: ISO.spawn.x, y: ISO.spawn.y };
        this.isoTimer = 0;
        state.vx = 0;
        state.vy = 0;
        state.x = Math.round(this.start.x - spec.player.w / 2);
        state.y = Math.round(this.start.y - spec.player.h / 2);
      }
      if (TD && this.td) {
        this.td.x = TD.spawn.x;
        this.td.y = TD.spawn.y;
        this.td.vx = 0;
        this.td.vy = 0;
        this.td.acc = 0;
        state.x = Math.round(TD.spawn.x);
        state.y = Math.round(TD.spawn.y);
        state.vx = 0;
        state.vy = 0;
      }
      state.respawns += 1;
      /* Reaparición: el jugador vuelve a estar vivo. Mismo suceso y motivo
       * que Probar (appear con reason respawn). */
      var respawnId = spec.player.elementId || "player";
      ruleRunEvent({
        kind: "appear",
        elementId: respawnId,
        entity: ruleEntityFor(respawnId),
        reason: "respawn"
      }, this);
      this.respawnAt = time + 900;
      this.vulnerableUntil = time + INVULN_MS;
      /* Reaparición limpia: la herida anterior no sobrevive al cuerpo nuevo. */
      this.hurtUntil = 0;
      state.hurtTimer = 0;
    }
    hurt(time, sounds, cause, amount, sourceId) {
      if (state.over || state.won || time < this.vulnerableUntil) return;
      state.lastHit = cause || "hit";
      state.lastHitId = sourceId || null;
      state.hitX = Math.round(this.player.x);
      state.hitY = Math.round(this.player.y);
      playSound((sounds && sounds.hit) || (spec.player.sounds && spec.player.sounds.hit), "hit");
      state.hits += 1;
      backdropEvent("damage", 0.7);
      tkFeelTrigger("hurt", [spec.player.elementId || "player"]);
      tkTimelineTrigger("player-hit");
      state.lives -= Math.max(1, Math.round(amount || 1));
      /* #38 — reglas de daño y del evento de rol hit antes de los hooks. */
      ruleRunEvent({ kind: "damage", elementId: sourceId || null }, this);
      ruleRunEvent({ kind: "hit", elementId: sourceId || null }, this);
      if (state.over) return;
      applyRoleHooks(spec.player.hooks, "hit", this);
      if (state.over || state.won) return;
      renderLives();
      if (state.lives <= 0) {
        // Derrota real: sin rellenar vidas. R reinicia desde cero. El clip de
        // muerte se reproduce y se conserva (no hay respawn silencioso).
        state.lives = 0;
        state.over = true;
        backdropEvent("danger");
        this.hurtUntil = 0;
        state.hurtTimer = 0;
        playSound(spec.player.sounds && spec.player.sounds.die, "die");
        this.player.setVelocity(0, 0);
        gamePlayPlayerClip(this, "die", false);
        applyRoleHooks(spec.player.hooks, "die", this);
        if (winEl) winEl.className = "on over";
        if (winText) winText.textContent = ui.gameOver;
        setStatus(ui.gameOver, "warn");
        ruleDie(this);
        ruleEnd(this);
        return;
      }
      setStatus(ui.hit + " (" + state.lives + "/" + state.maxLives + ")", "warn");
      this.respawn(time);
      /* Latido corto de daño al reaparecer; después vuelve a idle aunque la
       * invulnerabilidad siga activa. */
      this.hurtUntil = time + HURT_ANIM_MS;
      state.hurtTimer = HURT_ANIM_MS / 1000;
      gamePlayPlayerClip(this, "hurt", true);
    }
    /* Emisores: una copia por paso como mucho, con tope de vivos y radio de
     * activación. Mismo reloj, tope y punto determinista que Probar. */
    emitterStep() {
      if (!this.emitterItems || this.emitterItems.length === 0) return;
      if (state.won || state.over || state.paused) return;
      var self = this;
      var playerRect = { x: state.x, y: state.y, w: spec.player.w, h: spec.player.h };
      for (var i = 0; i < this.emitterItems.length; i++) {
        var item = this.emitterItems[i];
        var emitter = item.spec;
        if (!emitter || !emitter.template) continue;
        if (!tkEmitterActive(emitter, playerRect)) continue;
        var alive = 0;
        if (emitter.kind === "enemy") {
          for (var e = 0; e < this.enemyItems.length; e++) {
            if (!this.enemyItems[e].gone && this.enemyItems[e].emitterId === emitter.id) alive++;
          }
        } else if (emitter.kind === "pickup") {
          for (var c = 0; c < this.coinItems.length; c++) {
            if (!this.coinItems[c].taken && this.coinItems[c].emitterId === emitter.id) alive++;
          }
        } else {
          for (var a = 0; a < this.allyItems.length; a++) {
            if (this.allyItems[a].emitterId === emitter.id) alive++;
          }
        }
        if (alive >= emitter.maxAlive) continue;
        if (state.t + 1e-9 < item.nextAt) continue;
        var index = item.spawned;
        var template = emitter.template;
        var spawnW = template.w;
        var spawnH = template.h;
        var point = tkEmitterSafePoint(
          emitter.id, index, emitter, spawnW, spawnH,
          spec.width, spec.height, playerRect, 24
        );
        if (emitter.kind === "enemy") {
          var unit = Object.assign({}, template, {
            id: "emit-" + emitter.id + "-" + index,
            x: point.x,
            y: point.y,
            activation: undefined,
            until: 0,
            wave: 0,
            boss: false
          });
          /* La patrulla del molde se recentra en el punto de nacimiento: si
           * no, el runtime la recortaba al rango del molde original. */
          var span = Math.max(0, (Number(template.max) || 0) - (Number(template.min) || 0));
          if (unit.axis === "y") {
            var maxY = Math.max(0, spec.height - unit.h);
            var halfY = span / 2;
            unit.min = tkClamp(point.y - halfY, 0, maxY);
            unit.max = tkClamp(point.y + halfY, 0, maxY);
          } else {
            var maxX = Math.max(0, spec.width - unit.w);
            var halfX = span / 2;
            unit.min = tkClamp(point.x - halfX, 0, maxX);
            unit.max = tkClamp(point.x + halfX, 0, maxX);
          }
          var enemyItem = self.makeEnemy(unit, self.enemyItems.length);
          enemyItem.emitterId = emitter.id;
          self.enemyItems.push(enemyItem);
        } else if (emitter.kind === "pickup") {
          var coin = Object.assign({}, template, {
            id: "emit-" + emitter.id + "-" + index,
            x: point.x,
            y: point.y,
            emitterId: emitter.id
          });
          var coinItem = self.makeCoinItem(coin);
          self.coinItems.push(coinItem);
        } else {
          var ally = Object.assign({}, template, {
            id: "emit-" + emitter.id + "-" + index,
            x: point.x,
            y: point.y
          });
          var allyItem = self.makeAllyItem(ally);
          allyItem.emitterId = emitter.id;
          self.allyItems.push(allyItem);
        }
        item.nextAt = state.t + emitter.interval;
        item.spawned = index + 1;
      }
    }
    /* Lanza las oleadas declaradas con el mismo reloj y plan que Probar.
     * Los planes caducados se retiran sin sonido ni daño; el jefe no caduca. */
    waveStep() {
      if (!spec.waves || !state.waves || state.won || state.over) return;
      var self = this;
      waveSpawnDue(
        state.waves,
        spec.waves.plan,
        state.t,
        function (unit) { self.enemyItems.push(self.makeEnemy(unit, self.enemyItems.length)); },
        function () {
          for (var i = 0; i < self.enemyItems.length; i++) {
            var item = self.enemyItems[i];
            if (!item.gone && item.wave && !item.boss) {
              item.gone = true;
              if (item.sprite) item.sprite.destroy();
              self.destroyEnemyBar(item);
            }
          }
        }
      );
      for (var j = 0; j < this.enemyItems.length; j++) {
        var enemy = this.enemyItems[j];
        if (!enemy.gone && enemy.until && !enemy.boss && state.t >= enemy.until) {
          enemy.gone = true;
          if (enemy.sprite) enemy.sprite.destroy();
          this.destroyEnemyBar(enemy);
        }
      }
      renderWaves();
    }
    /* Cuerdas y puente colgante. Apoyo y deformación usan la misma decisión
     * (ropeSupportAt) y la misma respuesta analítica que Probar y la vista
     * previa; aquí sólo se aplica al cuerpo arcade (plataforma de un lado).
     * Sin walkable, la cuerda es decorativa y no toca la física. */
    ropeStep(dt) {
      var list = this.ropeItems || [];
      if (!list.length) return;
      var i;
      /* Trepando manda la escalera: la cuerda no debe arrancar al jugador de
       * ella (Probar y la previa tampoco la consultan durante el trepado). */
      var active = !TD && !state.won && !state.over &&
        this.player && this.player.body && !this.playerClimbLadder;
      var contact = {};
      if (active) {
        var body = this.player.body;
        var feet = body.bottom != null ? body.bottom : body.y + spec.player.h;
        var footX = body.center ? body.center.x : body.x + spec.player.w / 2;
        var prevFeet = this.ropePrevFeet == null ? feet : this.ropePrevFeet;
        var vy = body.velocity.y;
        var best = null;
        for (i = 0; i < list.length; i++) {
          var rope = list[i];
          /* Sólo las caminables son plataforma: una cuerda decorativa no debe
           * cambiar la física ni aunque su curva pase bajo los pies. Una
           * cuerda cortada tampoco sostiene: la gente cae. */
          if (!rope.spec || !rope.spec.walkable) continue;
          var cutRope = this.ropeCutStates[rope.id];
          if (cutRope && cutRope.cut) continue;
          var before = this.ropeStates[rope.id] || ropeBridgeIdle();
          var points = tkRopeBridgePoints(rope, state.t, before);
          var hit = ropeSupportAt(
            points, footX, feet, prevFeet, vy,
            before.contact !== null
          );
          if (!hit) continue;
          if (!best || hit.y < best.y) best = { rope: rope, hit: hit };
        }
        if (best) {
          /* Los pies reales son body.bottom, que puede estar insetado por
           * properties.hitbox o por el origen de una hoja. Mover el sprite por
           * la misma diferencia deja los pies exactos en la curva, igual que
           * la caja efectiva de Probar y la previa. */
          this.player.setY(best.hit.y - (feet - this.player.y));
          this.player.setVelocityY(0);
          this.player.body.setAllowGravity(false);
          this.ropePrevFeet = best.hit.y;
          this.ropeOnBridge = true;
          state.grounded = true;
          state.x = Math.round(this.player.x);
          state.y = Math.round(this.player.y);
          contact[best.rope.id] = best.hit.u;
        } else {
          /* Los pies previos avanzan también sin apoyo: un valor viejo (de una
           * cuerda que ya se recuperó) impediría volver a aterrizar al caer de
           * nuevo desde arriba. */
          this.ropePrevFeet = feet;
          this.ropeOnBridge = false;
          if (this.player.body.allowGravity === false) {
            this.player.body.setAllowGravity(true);
          }
        }
      } else if (!TD && this.player && this.player.body && this.player.body.allowGravity === false) {
        /* Salió del puente (fin de partida, cambio de escena o caída): la
         * gravedad vuelve para no dejar el cuerpo flotando. */
        this.ropeOnBridge = false;
        this.player.body.setAllowGravity(true);
      }
      for (i = 0; i < list.length; i++) {
        var item = list[i];
        /* Una cuerda cortada la pinta ropeCutStep (mitades y caída); su apoyo
         * y su deformación ya no se avanzan aquí. */
        var cutNow = this.ropeCutStates[item.id];
        if (cutNow && cutNow.cut) continue;
        if (!item.spec || !item.spec.walkable) continue;
        var prev = this.ropeStates[item.id] || ropeBridgeIdle();
        this.ropeStates[item.id] = advanceRopeBridge(
          item.spec, prev,
          contact[item.id] != null ? contact[item.id] : null,
          dt
        );
        var live = this.ropeStates[item.id];
        state.ropes[item.id] = {
          contact: live.contact ? live.contact.u : null,
          dent: Math.round(ropeBridgeDent(item.spec, live) * 10) / 10
        };
      }
      this.drawRopes();
    }
    drawRopes() {
      var list = this.ropeItems || [];
      if (!list.length) return;
      for (var i = 0; i < list.length; i++) {
        var item = list[i];
        var cutState = this.ropeCutStates[item.id];
        /* Cortada: sus mitades las dibuja ropeCutStep cada cuadro. */
        if (cutState && cutState.cut) continue;
        if (!item.spec || !item.spec.walkable) continue;
        tkRopeDraw(item, state.t, this.ropeStates[item.id] || null);
      }
    }
    /* Corte de cuerda: avanza la caída de las mitades y aplica los impactos
     * del último tick de ataques (caja melee del jugador y barrido de sus
     * proyectiles). La decisión y la geometría son las mismas que Probar
     * (ropeMeleeRect/ropeRectHitU/ropeCurveHitU de lib/rope.ts). */
    ropeCutStep(dt) {
      var list = this.ropeItems || [];
      if (!list.length || !this.ropeCutStates) return;
      var meleeRect = this.ropeCutMelee
        ? ropeMeleeRect(this.ropeCutMelee.body, this.ropeCutMelee.attack, this.ropeCutMelee.facing)
        : null;
      var sweeps = this.ropeCutSweeps || [];
      var hit = !!meleeRect || sweeps.length > 0;
      for (var i = 0; i < list.length; i++) {
        var item = list[i];
        var state0 = this.ropeCutStates[item.id];
        if (!state0) continue;
        var next = state0;
        if (hit && !next.cut) {
          /* Mismos puntos que se están pintando: apoyo vivo incluido y ya
           * colocados con el espejo y el giro de la pieza. */
          var local = tkRopeBridgePoints(item, state.t, this.ropeStates[item.id] || null);
          var world = ropePlacePoints(item, local);
          if (meleeRect) {
            var uMelee = ropeRectHitU(world, meleeRect);
            if (uMelee !== null) next = ropeCutImpact(next, uMelee, local);
          }
          for (var sw = 0; sw < sweeps.length; sw += 1) {
            if (next.cut) break;
            var sweep = sweeps[sw];
            var uShot = ropeCurveHitU(
              world,
              { x: sweep.ax, y: sweep.ay },
              { x: sweep.bx, y: sweep.by },
              ROPE_CUT.tolerance + sweep.radius
            );
            if (uShot === null) continue;
            next = ropeCutProjectile(next, sweep.id, uShot, local);
          }
        }
        var advanced = next.cut ? advanceRopeCut(next, dt) : next;
        if (advanced !== state0) this.ropeCutStates[item.id] = advanced;
        if (advanced.cut) {
          tkRopeDraw(item, state.t, null, advanced);
        }
        if (advanced.cut || hit) {
          state.ropes[item.id] = {
            contact: null,
            dent: 0,
            cut: advanced.cut === true,
            left: advanced.left,
            u: advanced.cut ? advanced.u : null
          };
        }
      }
      this.ropeCutSweeps = null;
      this.ropeCutMelee = null;
    }
    visualStep() {
      if (!this.visualActors || !this.visualActors.length) return;
      for (var i = 0; i < this.visualActors.length; i++) {
        var actor = this.visualActors[i];
        var pose = evalPath(actor.path, state.t);
        if (!pose) continue;
        var moveOff = state.ruleOffsets[actor.id] || null;
        actor.sprite.x = pose.x + (moveOff ? moveOff.dx : 0);
        actor.sprite.y = pose.y + (moveOff ? moveOff.dy : 0);
        if (actor.sprite.setFlipX) actor.sprite.setFlipX((actor.flipX === true) !== (pose.flipX === true));
        if (actor.sprite.setFlipY) actor.sprite.setFlipY((actor.flipY === true) !== (pose.flipY === true));
        actor.routeAngle = actor.path.autoOrient === true ? (pose.angle || 0) : 0;
        if (actor.sprite.setRotation) {
          actor.sprite.setRotation(((actor.rotation || 0) + actor.routeAngle) * Math.PI / 180);
        }
        actor.routeFlipX = pose.flipX === true;
        actor.routeFlipY = pose.flipY === true;
        if (actor.ysort && actor.sprite.setDepth) {
          actor.sprite.setDepth(tkYSortPieceDepth(tkYSortSpriteAnchorY(actor.sprite.y, actor.h || 0), actor.z));
        }
      }
      state.visuals = tkFrameVisuals(state.visuals, this.visualActors);
    }
    /* Y-sort por frame: jugador, enemigos, aliados y props de la capa de
     * objetos que lo declaran. Fondo (<0) y HUD (DOM) quedan fuera. */
    ysortStep() {
      if (!this.ysortAny) return;
      var i;
      if (this.player && (spec.ysort === true || (spec.player && spec.player.ysort === true))) {
        this.player.setDepth(tkYSortPieceDepth(tkYSortSpriteAnchorY(this.player.y, spec.player.h), 0));
      }
      var enemies = this.enemyItems || [];
      for (i = 0; i < enemies.length; i++) {
        var enemy = enemies[i];
        if (enemy.gone || !enemy.sprite) continue;
        if (spec.ysort !== true && enemy.ysort !== true) continue;
        enemy.sprite.setDepth(tkYSortPieceDepth(tkYSortSpriteAnchorY(enemy.sprite.y, enemy.h), enemy.z));
      }
      var allies = this.allyItems || [];
      for (i = 0; i < allies.length; i++) {
        var ally = allies[i];
        if (!ally.sprite || !ally.rect) continue;
        if (spec.ysort !== true && ally.rect.ysort !== true) continue;
        ally.sprite.setDepth(tkYSortPieceDepth(tkYSortSpriteAnchorY(ally.sprite.y, ally.rect.h), ally.rect.z));
      }
      for (i = 0; i < this.ysortSprites.length; i++) {
        var item = this.ysortSprites[i];
        if (!item || !item.sprite) continue;
        item.sprite.setDepth(tkYSortPieceDepth(tkYSortSpriteAnchorY(item.sprite.y, item.h || 0), item.z));
      }
    }
    /* Sólidos que consumen un proyectil: los estáticos y los móviles del paso. */
    atkSolids() {
      var out = [];
      for (var i = 0; i < this.staticSolids.length; i++) {
        var solid = this.staticSolids[i];
        if (solid.sprite && platformBroken(solid.sprite)) continue;
        if (solid.w > 0 && solid.h > 0) out.push(solid);
      }
      for (var j = 0; j < this.movingSolids.length; j++) {
        var moving = this.movingSolids[j];
        if (moving.solid === false) continue;
        if (moving.sprite && platformBroken(moving.sprite)) continue;
        if (moving.w > 0 && moving.h > 0) out.push({ x: moving.x, y: moving.y, w: moving.w, h: moving.h });
      }
      return out;
    }
    /* Pinta los proyectiles vivos: con arte declarado (projectileArt) se usa
     * su textura y se orienta hacia la velocidad; si no, el rectángulo de
     * siempre. Los consumidos se retiran del mundo. */
    syncBullets() {
      var seen = {};
      var shots = atkState.projectiles;
      for (var i = 0; i < shots.length; i++) {
        var p = shots[i];
        seen[p.id] = 1;
        /* Arte del disparo: el del jugador o el del enemigo dueño. */
        var art = null;
        if (p.side === "player") {
          art = spec.player.projectileArt || null;
        } else {
          for (var a = 0; a < this.enemyItems.length; a++) {
            if (this.enemyItems[a].id === p.owner) { art = this.enemyItems[a].projectileArt || null; break; }
          }
        }
        var artKey = null;
        if (art && art.sheet && this.textures.exists(art.sheet)) {
          artKey = art.sheet + "|" + (art.clip || "");
        } else if (art && art.src && this.textures.exists(art.src)) {
          artKey = art.src;
        }
        var box = this.bulletSprites[p.id];
        if (box && (box.__tkArt !== artKey)) {
          box.destroy();
          box = null;
          delete this.bulletSprites[p.id];
        }
        if (!box && artKey) {
          if (art.sheet) {
            /* GIF convertido: la hoja ya está cargada por spec.sheets; se
             * crean sus clips una vez y el sprite los repite en bucle. */
            var psheet = sheetOf(art.sheet);
            var panims = ensureAnims(this, psheet, "proj_");
            var pkey = panims[art.clip || (psheet && psheet.defaultClip) || ""];
            box = this.add.sprite(p.x + p.w / 2, p.y + p.h / 2, art.sheet, 0).setDepth(8);
            if (pkey) box.play(pkey);
            fitImage(box, p.w, p.h);
          } else {
            box = this.add.image(p.x + p.w / 2, p.y + p.h / 2, artKey).setDepth(8);
            fitImage(box, p.w, p.h);
          }
          box.__tkArt = artKey;
          this.bulletSprites[p.id] = box;
        }
        if (!box) {
          box = this.add.rectangle(
            p.x + p.w / 2, p.y + p.h / 2, p.w, p.h,
            p.side === "player" ? 0xfbbf24 : 0xf87171, 1
          ).setDepth(8);
          if (box.setStrokeStyle) box.setStrokeStyle(1, p.side === "player" ? 0xfde68a : 0xfecaca, 1);
          this.bulletSprites[p.id] = box;
        }
        box.x = p.x + p.w / 2;
        box.y = p.y + p.h / 2;
        /* La imagen del proyectil apunta en la dirección de su velocidad. */
        if (box.__tkArt && box.setRotation) {
          box.setRotation(Math.atan2(p.vy || 0, (p.vx || 0) || 1));
        }
      }
      for (var id in this.bulletSprites) {
        if (seen[id]) continue;
        this.bulletSprites[id].destroy();
        delete this.bulletSprites[id];
      }
    }
    /* Un tick de ataques: misma cadencia, daño y reglas que Probar. Los
     * enemigos con attack.trigger "auto" disparan al jugador; los derribados
     * desaparecen, suman puntos y dejan de colisionar. */
    attackStep(time, dt) {
      atkPlayer.x = this.player.x - spec.player.w / 2;
      atkPlayer.y = this.player.y - spec.player.h / 2;
      atkPlayer.w = spec.player.w;
      atkPlayer.h = spec.player.h;
      atkPlayer.facing = this.playerFace < 0 ? -1 : 1;
      atkPlayer.invuln = Math.max(0, (this.vulnerableUntil - time) / 1000);
      atkState.tick += 1;
      atkState.player = atkPlayer;
      atkState.solids = this.atkSolids();
      var roster = [];
      for (var i = 0; i < this.enemyItems.length; i++) {
        var enemy = this.enemyItems[i];
        if (!enemy.gone) roster.push(enemy);
      }
      atkState.enemies = roster;
      /* Posición previa de cada proyectil: el corte de cuerda usa el segmento
       * barrido del tick, igual que Probar. */
      var prevShots = {};
      for (var ps0 = 0; ps0 < atkState.projectiles.length; ps0 += 1) {
        var psPrev = atkState.projectiles[ps0];
        prevShots[psPrev.id] = { x: psPrev.x, y: psPrev.y };
      }
      /* Dos modos: K golpea y J/X dispara; cada uno conserva su cooldown. */
      var inputSpec = spec.player.input || {};
      var wantMelee = !!meleeAttack && inputSpec.melee === true && this.keyDown("melee");
      var wantShoot = inputSpec.attack === true && this.keyDown("attack");
      var tickAttack = wantMelee ? meleeAttack : (spec.player.attack || null);
      var want = wantMelee ? true : wantShoot;
      atkPlayer.attackCooldown = wantMelee ? meleeCd : shootCd;
      /* Tanque lateral (#43): el ataque del paso nace en la boca real y viaja
       * con el ángulo apuntado; el resto de roles usa su ataque intacto. */
      var atkWorldNow = {
        w: atkWorld.w,
        h: atkWorld.h,
        playerAttack: tickAttack
      };
      if (!wantMelee && spec.player.tank && spec.player.attack) {
        atkWorldNow = {
          w: atkWorld.w,
          h: atkWorld.h,
          playerAttack: tkAimShot(
            spec.player.attack, atkPlayer, spec.player.tank, this.tankAim, atkPlayer.facing
          )
        };
      } else if (!wantMelee && tickAttack) {
        /* Disparo dirigido (#23): el proyectil del jugador sale hacia donde
         * apunta con sus controles. «tkAimDirShot» es el espejo de la función
         * pura de Probar (engine2d/aim.ts); los enemigos no pasan por aquí. */
        atkWorldNow = {
          w: atkWorld.w,
          h: atkWorld.h,
          playerAttack: tkAimDirShot(tickAttack, {
            up: !!this.keyDown("up"),
            down: !!this.keyDown("down"),
            left: !!this.keyDown("left"),
            right: !!this.keyDown("right"),
            facing: atkPlayer.facing
          })
        };
      }
      var out = atkTick(atkState, atkWorldNow, want, dt);
      state.projectiles = atkState.projectiles;
      /* Corte de cuerda: sólo el ataque del jugador. El melee guarda su caja
       * (misma que daña enemigos) y los proyectiles suyos su barrido; los de
       * enemigos no entran. ropeCutStep aplica esto tras el tick. */
      this.ropeCutMelee = null;
      this.ropeCutSweeps = [];
      for (var mf = 0; mf < out.fired.length; mf += 1) {
        var meleeShot = out.fired[mf];
        if (meleeShot.side !== "player" || meleeShot.kind !== "melee") continue;
        var swingSpec = wantMelee
          ? meleeAttack
          : (spec.player.attack && spec.player.attack.kind === "melee" ? spec.player.attack : tickAttack);
        if (!swingSpec) break;
        var swingFacing = atkPlayer.facing;
        /* Ataque «auto»: el frente lo decide el objetivo más cercano, igual
         * que atkAutoAim del motor. */
        if (swingSpec.trigger === "auto") {
          var autoTargets = [];
          for (var at = 0; at < roster.length; at += 1) {
            if (roster[at].hp > 0) autoTargets.push(roster[at]);
          }
          var autoFacing = ropeAutoAimFacing(atkPlayer, swingSpec, autoTargets);
          if (autoFacing !== null) swingFacing = autoFacing;
        }
        this.ropeCutMelee = {
          body: { x: atkPlayer.x, y: atkPlayer.y, w: atkPlayer.w, h: atkPlayer.h },
          attack: swingSpec,
          facing: swingFacing
        };
        break;
      }
      for (var pk = 0; pk < atkState.projectiles.length; pk += 1) {
        var shotNow = atkState.projectiles[pk];
        if (shotNow.side !== "player") continue;
        var shotPrev = prevShots[shotNow.id];
        var shotCx = shotNow.x + shotNow.w / 2;
        var shotCy = shotNow.y + shotNow.h / 2;
        this.ropeCutSweeps.push({
          id: shotNow.id,
          ax: shotPrev ? shotPrev.x + shotNow.w / 2 : shotCx - (shotNow.vx || 0) * dt,
          ay: shotPrev ? shotPrev.y + shotNow.h / 2 : shotCy - (shotNow.vy || 0) * dt,
          bx: shotCx,
          by: shotCy,
          radius: Math.max(shotNow.w, shotNow.h) / 2
        });
      }
      /* El motor descontó el cooldown del modo pedido; el otro corre en
       * paralelo para que disparar no bloquee el golpe ni al revés. */
      if (wantMelee) {
        meleeCd = atkPlayer.attackCooldown;
        shootCd = Math.max(0, shootCd - dt);
      } else {
        shootCd = atkPlayer.attackCooldown;
        meleeCd = Math.max(0, meleeCd - dt);
      }
      state.attackCooldown = shootCd;
      state.shots += out.shots;
      if (out.shots > 0) {
        applyRoleHooks(spec.player.hooks, "shoot", this);
        ruleRunEvent({ kind: "shoot", elementId: spec.player.elementId || "player" }, this);
      }
      /* Ataque/disparo: un clip por acción ejecutada, con el sonido del tirador
       * (jugador o enemigo); melee → «attack», proyectil → «shoot». */
      for (var f = 0; f < out.fired.length; f++) {
        var shot = out.fired[f];
        var shotKind = shot.kind === "melee" ? "attack" : "shoot";
        var shotSounds = null;
        if (shot.side === "player") {
          shotSounds = spec.player.sounds || null;
          /* El disparo del jugador abre su ventana de clip de ataque con el
           * clip del modo que disparó (disparo o golpe). */
          this.playerAttackTimer = ATTACK_ANIM_SECONDS;
          playerAttackKindNow = shot.kind === "melee" ? "melee" : "projectile";
        } else {
          for (var fs = 0; fs < this.enemyItems.length; fs++) {
            if (this.enemyItems[fs].id === shot.id) {
              shotSounds = this.enemyItems[fs].sounds || null;
              this.enemyItems[fs].attackTimer = ATTACK_ANIM_SECONDS;
              break;
            }
          }
        }
        playSound(shotSounds && shotSounds[shotKind], shotKind);
      }
      var killed = {};
      var anyKilled = false;
      for (var k = 0; k < roster.length; k++) {
        var foe = roster[k];
        if (foe.hp > 0 || foe.gone) continue;
        foe.gone = true;
        if (foe.sprite) foe.sprite.destroy();
        this.destroyEnemyBar(foe);
        killed[foe.id] = 1;
        anyKilled = true;
        state.kills += 1;
        tkFeelTrigger("explosion", [foe.id, foe.blueprintId]);
        applyRoleHooks(foe.hooks, "die", this);
        playSound(foe.sounds && foe.sounds.die, "die");
        state.score += foe.points || 0;
        if (foe.boss) {
          if (state.waves && state.waves.boss) {
            state.waves.boss.hp = 0;
            state.waves.boss.active = false;
            state.waves.boss.down = true;
          }
          renderWaves();
        }
      }
      if (anyKilled) {
        renderScore();
        idleStatus();
        state.enemies = state.enemies.filter(function (entry) { return !killed[entry.id]; });
      }
      /* Vida dañada sin derribo: la barra aparece o cambia de color ya. */
      for (var sb = 0; sb < roster.length; sb++) {
        if (!roster[sb].gone) this.syncEnemyBar(roster[sb]);
      }
      this.syncBullets();
      if (out.damage > 0) {
        var hitter = null;
        for (var hs = 0; hs < this.enemyItems.length; hs++) {
          if (this.enemyItems[hs].id === out.source) { hitter = this.enemyItems[hs]; break; }
        }
        this.hurt(time, hitter ? hitter.sounds : null, "enemy", out.damage, out.source || null);
      }
    }
    /* #114 — desplaza las plataformas con motion y arrastra al jugador que
     * está de pie sobre cada una. Los enemigos no se mueven con la plataforma.
     * "range" es el recorrido total desde la posición de diseño: el offset
     * siempre queda en [0, range]; en Y el vaivén sube desde la base. */
    movePlatforms(dt) {
      if (!this.movingSolids.length) return;
      var body = this.player.body;
      var blockers = this.movingSolids.concat(this.staticSolids || []);
      for (var i = 0; i < this.movingSolids.length; i++) {
        var p = this.movingSolids[i];
        var nx, ny;
        if (p.chase) {
          chaseStep(p, p.chaseCfg, this.player.x, this.player.y, spec.player.w, spec.player.h, blockers, dt);
          nx = p.x;
          ny = p.y;
          p.sprite.setFlipX(p.chase.facing < 0);
        } else if (p.path) {
          var pp = evalPath(p.path, state.t);
          if (!pp) continue;
          nx = pp.x - p.w / 2;
          ny = pp.y - p.h / 2;
          p.routeFlipX = pp.flipX === true;
          p.routeFlipY = pp.flipY === true;
          p.routeAngle = p.path.autoOrient === true ? (pp.angle || 0) : 0;
          if (p.sprite.setRotation) p.sprite.setRotation(((p.rotation || 0) + (p.routeAngle || 0)) * Math.PI / 180);
          if (p.sprite.setFlipX) p.sprite.setFlipX((p.flipX === true) !== (pp.flipX === true));
          if (p.sprite.setFlipY) p.sprite.setFlipY((p.flipY === true) !== (pp.flipY === true));
        } else if (p.orbit) {
          var op = evalOrbit(p.orbit, state.t);
          nx = op.x - p.w / 2;
          ny = op.y - p.h / 2;
        } else {
          var m = p.motion;
          if (!m) continue;
          p.offset += p.dir * m.speed * dt;
          if (p.offset >= m.range) { p.offset = m.range; p.dir = -1; }
          else if (p.offset <= 0) { p.offset = 0; p.dir = 1; }
          nx = p.baseX + (m.axis === "x" ? p.offset : 0);
          ny = p.baseY - (m.axis === "y" ? p.offset : 0);
        }
        var dx = nx - p.x;
        var dy = ny - p.y;
        if (!dx && !dy) continue;
        var feet = body.y + body.height;
        var onTop = body.x + body.width > p.x + 1 && body.x < p.x + p.w - 1 &&
                    feet >= p.y - 8 && feet <= p.y + 12 && body.velocity.y >= -1;
        p.x = nx;
        p.y = ny;
        p.sprite.x = nx + p.w / 2;
        p.sprite.y = ny + p.h / 2;
        if (p.sprite.body && p.sprite.body.updateFromGameObject) p.sprite.body.updateFromGameObject();
        if (onTop && !state.won) {
          if (dx) this.player.x += dx;
          if (dy) this.player.y += dy;
          if (this.player.body.updateFromGameObject) this.player.body.updateFromGameObject();
        }
      }
      state.platforms = tkFramePlatforms(state.platforms, this.movingSolids);
    }
    tdBaseSolids() {
      var statics = TD && TD.solids ? TD.solids : this.staticSolids;
      return this.solidRects.base(statics, this.movingSolids);
    }
    tdSolids() {
      var statics = TD && TD.solids ? TD.solids : this.staticSolids;
      /* Sokoban: las cajas vivas también frenan al jugador (las desplaza el
       * empuje por frame). Los muros para skStepFrame son tdBaseSolids(). */
      return this.solidRects.all(statics, this.movingSolids, state.sk ? state.sk.boxes : null);
    }
    /* Sokoban: los sprites de las cajas siguen su posición viva (el arte viaja
     * como prop estático; aquí sólo se traslada, nunca se recrea). */
    syncSkBoxes() {
      if (!state.sk || !this.ruleSprites) return;
      for (var i = 0; i < state.sk.boxes.length; i++) {
        var b = state.sk.boxes[i];
        var sprite = this.ruleSprites[b.id];
        if (!sprite || !sprite.setPosition) continue;
        sprite.setPosition(b.x + b.w / 2, b.y + b.h / 2);
        if (sprite.__tkSkLabel && sprite.__tkSkLabel.setPosition) {
          sprite.__tkSkLabel.setPosition(b.x + 4, b.y + 4);
        }
      }
    }
    /* Un paso cenital: mismo paso fijo, aceleración/fricción y barrido por eje
     * que engine2d/topdown.ts; Phaser sólo pinta el sprite resultante. */
    tdStep(dt) {
      if (!this.td) return;
      var td = this.td;
      /* Carrera terminada: el jugador se congela igual que en Probar; el
       * cronómetro ya está parado en tdRaceStep. */
      if (state.race && state.race.finished) {
        td.vx = 0;
        td.vy = 0;
        td.acc = 0;
        this.player.setVelocity(0, 0);
        state.vx = 0;
        state.vy = 0;
        state.grounded = true;
        return;
      }
      var solids = this.tdSolids();
      /* Barrido cenital con la caja efectiva (inset de alfa); td.x/td.y
       * vuelven a la esquina de la celda completa para el dibujo. */
      var phb = spec.player.hitbox || null;
      var pox = phb ? phb.x * spec.player.w : 0, poy = phb ? phb.y * spec.player.h : 0;
      var body = {
        x: td.x + pox, y: td.y + poy,
        w: phb ? phb.w * spec.player.w : spec.player.w,
        h: phb ? phb.h * spec.player.h : spec.player.h,
        vx: td.vx, vy: td.vy
      };
      td.acc = Math.min(td.acc + dt, TD_MAX_DT);
      var guard = 0;
      while (td.acc >= TD_FIXED - 1e-12 && guard < 15) {
        var ax = (this.keyDown("right") ? 1 : 0) - (this.keyDown("left") ? 1 : 0);
        var ay = (this.keyDown("down") ? 1 : 0) - (this.keyDown("up") ? 1 : 0);
        if (TD.move.directions === 4 && ax !== 0 && ay !== 0) ay = 0;
        if (ax !== 0 && ay !== 0) {
          ax *= Math.SQRT1_2;
          ay *= Math.SQRT1_2;
        }
        var tvx = ax * TD.move.moveSpeed;
        var tvy = ay * TD.move.moveSpeed;
        if (TD.move.mode === "constant") {
          body.vx = tvx;
          body.vy = tvy;
        } else {
          var accel = TD.move.acceleration * TD_FIXED;
          var brake = TD.move.friction * TD_FIXED;
          body.vx = tdApproach(body.vx, tvx, tvx !== 0 ? accel : brake);
          body.vy = tdApproach(body.vy, tvy, tvy !== 0 ? accel : brake);
        }
        tdSweepX(body, solids, body.vx * TD_FIXED);
        tdSweepY(body, solids, body.vy * TD_FIXED);
        if (state.race) tdRaceStep(state.race, body, TD_FIXED);
        td.acc -= TD_FIXED;
        guard += 1;
      }
      if (guard >= 15) td.acc = 0;
      td.x = body.x - pox;
      td.y = body.y - poy;
      td.vx = body.vx;
      td.vy = body.vy;
      this.player.setVelocity(0, 0);
      this.player.setPosition(td.x + spec.player.w / 2, td.y + spec.player.h / 2);
      if (this.player.body && this.player.body.updateFromGameObject) this.player.body.updateFromGameObject();
      state.x = Math.round(td.x);
      state.y = Math.round(td.y);
      state.vx = Math.round(td.vx);
      state.vy = Math.round(td.vy);
      state.grounded = true;
      /* Sokoban: el núcleo cenital ya dejó al jugador pegado a la caja; el
       * empuje por frame (espejo skStepFrame) decide si acompaña. Un paso por
       * update con dt recortado a 1/30, igual que Probar y la previa. */
      if (state.sk && spec.sokoban) {
        var skPlayer = { x: td.x, y: td.y, w: spec.player.w, h: spec.player.h };
        var skRes = skStepFrame(
          state.sk.game, state.sk.boxes, skPlayer,
          { up: !!this.keyDown("up"), down: !!this.keyDown("down"), left: !!this.keyDown("left"), right: !!this.keyDown("right") },
          { w: spec.width, h: spec.height, walls: this.tdBaseSolids(), plates: state.sk.plates, threshold: state.sk.threshold, moveSpeed: TD.move.moveSpeed },
          Math.min(dt, 1 / 30)
        );
        td.x = skPlayer.x; td.y = skPlayer.y;
        this.player.setPosition(td.x + spec.player.w / 2, td.y + spec.player.h / 2);
        if (this.player.body && this.player.body.updateFromGameObject) this.player.body.updateFromGameObject();
        state.x = Math.round(td.x);
        state.y = Math.round(td.y);
        state.sk.covered = skRes.covered;
        state.sk.won = skRes.won;
        this.syncSkBoxes();
      }
    }
    videoStep() {
      var self = this;
      var freeze = state.paused || state.won || state.over;
      var probe = state.videos || (state.videos = []);
      probe.length = 0;
      var items = this.videoItems || [];
      for (var i = 0; i < items.length; i++) {
        var item = items[i];
        var obj = item && item.obj;
        var v = item && item.spec;
        if (!obj || !v) continue;
        var ended = !!(obj.video && obj.video.ended);
        if (!v.loop && v.trimEnd > 0 && obj.getCurrentTime() >= v.trimEnd - 0.005) {
          ended = true;
        }
        /* La textura del video nace después de add.video: con el tamaño real
         * del fotograma, cover/contain quedan fieles (antes el lienzo
         * provisional 256x256 dejaba el video estirado). */
        if (obj.video && obj.video.videoWidth > 0 && obj.video.videoHeight > 0) {
          var realW = obj.video.videoWidth;
          var realH = obj.video.videoHeight;
          var fitScale = v.fit === "cover"
            ? Math.max(v.w / realW, v.h / realH)
            : Math.min(v.w / realW, v.h / realH);
          if (Math.abs((obj.scaleX || 1) - fitScale) > 0.005) {
            try { obj.setScale(Math.max(0.001, fitScale)); } catch (e) {}
          }
        }
        if (!v.loop && ended && obj.__tkEnded !== true) {
          obj.__tkEnded = true;
          /* Mismo final que Probar: se detiene y vuelve al inicio del
           * recorte, sin dejar el último fotograma congelado. */
          try {
            obj.setPaused(true);
            obj.setCurrentTime(Math.max(0, v.trimStart || 0));
          } catch (e) {}
        }
        /* Bucle y arranque dentro del recorte: el callback de fotograma del
         * navegador no llega en todos los motores (el bucle nativo reinicia
         * en 0 y se salía de 0.2–1.4). El paso de la partida lo garantiza,
         * también en los videos sin bucle: si el autoplay llegó antes del
         * gesto, el reloj debe saltar al inicio del recorte. */
        if (!freeze && obj.__tkEnded !== true && obj.isPlaying && obj.isPlaying()) {
          var now = obj.getCurrentTime();
          if (v.loop && v.trimEnd > 0 && now >= v.trimEnd - 0.005) {
            try { obj.setCurrentTime(v.trimStart); } catch (e) {}
          } else if (v.trimStart > 0.01 && now > 0 && now < v.trimStart - 0.12) {
            try { obj.setCurrentTime(v.trimStart); } catch (e) {}
          }
        }
        if (freeze) {
          if (obj.isPlaying && obj.isPlaying()) {
            try { obj.setPaused(true); } catch (e) {}
          }
        } else if (obj.__tkEnded !== true && obj.isPlaying && !obj.isPlaying()) {
          try { obj.setPaused(false); } catch (e) {}
        }
        /* Evidencia acumulativa: un recorte sin bucle se rebobina al terminar,
         * así que el instante del muestreo no prueba por sí solo que reprodujo. */
        var avanzado = 0;
        try { avanzado = obj.getCurrentTime() || 0; } catch (e) {}
        if (avanzado > (obj.__tkMax || 0)) obj.__tkMax = avanzado;
        probe.push({
          id: v.id,
          media: v.media,
          layer: v.layer,
          fit: v.fit,
          loop: v.loop,
          muted: obj.isMuted ? obj.isMuted() : true,
          playing: obj.isPlaying ? obj.isPlaying() : false,
          frozen: freeze,
          ended: obj.__tkEnded === true || ended,
          time: Math.round(obj.getCurrentTime() * 100) / 100,
          maxTime: Math.round((obj.__tkMax || 0) * 100) / 100,
          displayW: Math.round((obj.displayWidth || 0) * 100) / 100,
          displayH: Math.round((obj.displayHeight || 0) * 100) / 100,
          trimStart: v.trimStart,
          trimEnd: v.trimEnd
        });
      }
      state.videoSoundArmed = videoSoundArmed === true;
      /* La línea de tiempo se aplica al final del fotograma: física y rutas ya
       * movieron los sprites y el render aún no ocurrió. */
      if (spec.timeline) {
        this.events.on("postupdate", function () { self.timelineStep(); });
      }
    }
    /* Línea de tiempo visual: transforma sprites sin tocar cuerpos ni estado.
     * Se aplica en «postupdate», después de física/rutas y antes del render. */
    timelineSpriteFor(id) {
      if (this.ruleSprites && this.ruleSprites[id]) return this.ruleSprites[id];
      if (spec.player && spec.player.elementId === id && this.player) return this.player;
      var lists = [this.coinItems, this.enemyItems, this.allyItems, this.hazardItems];
      for (var li = 0; li < lists.length; li++) {
        var list = lists[li] || [];
        for (var i = 0; i < list.length; i++) {
          var item = list[i];
          if (!item) continue;
          var itemId = item.id || (item.rect && item.rect.id);
          if (itemId === id) return item.sprite || null;
        }
      }
      return null;
    }
    timelineStep() {
      if (!spec.timeline) return;
      var prepared = state.tlPrepared;
      if (!prepared) return;
      var self = this;
      var ms = state.t * 1000;
      var seen = {};
      function apply(id, sprite) {
        if (!id || !sprite || seen[id]) return;
        seen[id] = 1;
        tkTimelineApplySprite(self, id, sprite, tkTimelineTargetFrame(prepared, id, ms));
      }
      if (this.ruleSprites) {
        for (var rid in this.ruleSprites) {
          if (Object.prototype.hasOwnProperty.call(this.ruleSprites, rid)) apply(rid, this.ruleSprites[rid]);
        }
      }
      if (this.timelineSolids) {
        for (var si = 0; si < this.timelineSolids.length; si++) {
          var solidSprite = this.timelineSolids[si];
          if (solidSprite) apply(solidSprite.__tkId, solidSprite);
        }
      }
      if (spec.player && spec.player.elementId) apply(spec.player.elementId, this.player);
      var lists = [this.coinItems, this.enemyItems, this.allyItems, this.hazardItems];
      for (var li = 0; li < lists.length; li++) {
        var list = lists[li] || [];
        for (var i = 0; i < list.length; i++) {
          var item = list[i];
          if (!item || !item.sprite) continue;
          if (item.taken || item.gone) continue;
          apply(item.id || (item.rect && item.rect.id), item.sprite);
        }
      }
      applyHudTimeline();
    }
    /* Hielo: ¿el jugador está apoyado en una plataforma resbaladiza? */
    slipperyUnder(body) {
      var feet = body.y + spec.player.h;
      for (var i = 0; i < this.solidBodies.length; i++) {
        var sprite = this.solidBodies[i];
        var flags = sprite.__tkSolid;
        if (!flags || flags.slippery !== true || platformBroken(sprite)) continue;
        var sb = sprite.body;
        if (!sb || sb.enable === false) continue;
        if (Math.abs(feet - sb.y) > PHYS.landTolerance + 1) continue;
        if (body.x + spec.player.w <= sb.x + 0.5 || body.x >= sb.x + sb.width - 0.5) continue;
        return true;
      }
      return false;
    }
    /* Rompibles: cuenta con el jugador encima y alterna cuerpo/visibilidad.
     * El estado vive en el sprite; al reaparecer vuelve a ser sólida. */
    breakableStep(dt) {
      if (!this.player || !this.player.body) return;
      var body = this.player.body;
      var feet = body.y + spec.player.h;
      for (var i = 0; i < this.solidBodies.length; i++) {
        var sprite = this.solidBodies[i];
        var flags = sprite.__tkSolid;
        if (!flags || flags.breakable !== true) continue;
        var sb = sprite.body;
        var standing = !!state.grounded && !!sb &&
          Math.abs(feet - sb.y) <= PHYS.landTolerance + 2 &&
          body.x + spec.player.w > sb.x + 0.5 &&
          body.x < sb.x + sb.width - 0.5;
        var broken = stepPlatformBreak(sprite, standing, dt);
        if (broken !== (sprite.__tkBroken === true)) {
          sprite.__tkBroken = broken;
          if (sb) sb.enable = !broken;
          sprite.setVisible(!broken && sprite.__tkBaseVisible !== false);
        }
      }
    }
    update(time, delta) {
      if (fpsOn && fpsEl && time - fpsShownAt >= 250) {
        fpsShownAt = time;
        fpsEl.textContent = Math.round(this.game.loop.actualFps) + " FPS";
      }
      if (!this.player) return;
      /* Presupuesto de sucesos por fotograma: la cola de reglas arranca cada
       * cuadro en cero; un tope por partida dejaría el juego mudo a los 64. */
      ruleBeginFrame();
      if (this.videoStep) this.videoStep();
      /* Efectos antes de cualquier congelación: sacudida, destello y fundido
       * son render y siguen aunque la simulación esté parada. */
      tkFeelStep();
      if (!state.paused && !state.over && !state.won) {
        tkFxFrame(this, Math.min(0.05, (delta || 0) / 1000));
        /* Cuerdas animadas: mismo reloj de simulación que Probar, de modo
         * que pausa y reinicio las congelan igual. */
        if (this.ropeItems) {
          for (var rq = 0; rq < this.ropeItems.length; rq += 1) {
            var ropeItem = this.ropeItems[rq];
            /* Una cuerda cortada la pinta ropeStep con sus mitades: volver a
             * trazar aquí la curva viva la «repararía» en pantalla. */
            var ropeCutNow = this.ropeCutStates[ropeItem.id];
            if (ropeCutNow && ropeCutNow.cut) continue;
            if (ropeItem.spec && (ropeItem.spec.swayHz || 0) > 0 && (ropeItem.spec.speed || 0) > 0) {
              tkRopeDraw(ropeItem, state.t);
            }
          }
        }
      }
      if (state.paused) { flyStop(); return; }
      /* Hit-stop: se congela la simulación (física incluida) unos ms; el
       * render, las animaciones y los efectos siguen vivos. */
      if (tkNow() < feel.hitStopUntil) {
        if (this.physics && this.physics.world && !this.physics.world.isPaused) {
          this.physics.world.pause();
        }
        return;
      }
      if (this.physics && this.physics.world && this.physics.world.isPaused) {
        this.physics.world.resume();
      }
      this.ysortStep();
      /* Cuadro de diálogo abierto: modal — el mundo se congela (sin movimiento,
       * sin reglas ni recogidos); sólo el cuadro y el minimapa siguen vivos. */
      if (tkDlgIsOpen(state.dialog)) {
        this.player.setVelocity(0, 0);
        state.vx = 0;
        state.vy = 0;
        flyStop();
        renderMinimapLive();
        return;
      }
      var self = this;
      var dt = Math.min(0.05, delta / 1000);
      state.t += dt;
      /* Ventana del clip de ataque del jugador: 0,28 s desde el disparo. */
      if (this.playerAttackTimer > 0) this.playerAttackTimer = Math.max(0, this.playerAttackTimer - dt);
      /* La herida visible dura 0,35 s y no la invuln larga: así el clip de
       * daño/muerte no se queda pegado al reaparecer. */
      var hurtActive = !!(this.hurtUntil && time < this.hurtUntil);
      state.hurtTimer = hurtActive ? Math.max(0, (this.hurtUntil - time) / 1000) : 0;
      ruleTimerStep(this);
      if (state.paused || state.navBusy) { flyStop(); return; }
      if (hookMessageEl && !hookMessageEl.hidden && state.t > hookMessageUntil) {
        hookMessageEl.hidden = true;
      }
      /* Minimapa vivo: jugador, metas, recogidos y enemigos del mundo real. */
      renderMinimapLive();
      this.waveStep();
      this.emitterStep();
      ruleLifecycleStep(this);
      this.visualStep();
      this.movePlatforms(dt);
      /* Peligro de celda pisado en ESTE paso (daño una vez por entrada). */
      var isoHazardStep = false;
      if (ISO) {
        /* Modo táctico isométrico: una celda por intervalo, sin gravedad ni
         * salto. solid bloquea, hazard daña al entrar y fuera del mapa no
         * se sale. Misma regla literal que Probar (tkIsoStep). */
        state.running = true;
        if (state.won) { this.player.setVelocityX(0); flyStop(); return; }
        if (state.over) { this.player.setVelocity(0, 0); flyStop(); return; }
        if (!this.isoCell) this.isoCell = { x: ISO.spawn.x, y: ISO.spawn.y };
        var isoMove = tkIsoStep(ISO, this.isoCell, {
          up: this.keyDown("up"),
          down: this.keyDown("down"),
          left: this.keyDown("left"),
          right: this.keyDown("right")
        }, this.isoTimer || 0, dt);
        this.isoCell = { x: isoMove.x, y: isoMove.y };
        this.isoTimer = isoMove.timer;
        this.isoLastBlocked = isoMove.blocked === true;
        this.isoLastHazard = isoMove.hazard === true;
        isoHazardStep = isoMove.hazard === true;
        var isoCenter = tkIsoCenter(ISO, isoMove.x, isoMove.y);
        this.player.setPosition(isoCenter.x, isoCenter.y - spec.player.h / 2);
        this.player.setVelocity(0, 0);
        state.x = Math.round(isoCenter.x - spec.player.w / 2);
        state.y = Math.round(isoCenter.y - spec.player.h);
        /* Velocidad visual de la diagonal de la celda: elige clip de marcha y
         * espejo sin mover la posición (imantada a la celda). */
        var isoVx = (isoMove.dx - isoMove.dy) * spec.player.speed;
        var isoVy = (isoMove.dx + isoMove.dy) * spec.player.speed;
        state.vx = Math.round(isoVx);
        state.vy = Math.round(isoVy);
        state.grounded = true;
        state.climbLock = 0;
        if (isoVx > 1) this.playerFace = 1;
        else if (isoVx < -1) this.playerFace = -1;
        if (Math.abs(isoVy) > 1) this.playerFaceY = isoVy < 0 ? -1 : 1;
        else if (Math.abs(isoVx) > 1) this.playerFaceY = 0;
        if (this.playerAnims) {
          var isoMoving = Math.abs(state.vx) > 1 || Math.abs(state.vy) > 1;
          var isoClip = null;
          var isoFlip = this.playerFace < 0;
          if (hurtActive) {
            isoClip = gameClipFor(this.playerAnims, this.playerRefs, "hurt") || this.playerDefaultClip;
          } else if (this.playerAttackTimer > 0 && playerAttackKindNow) {
            isoClip = gameAttackClipForKind(
              this.playerAnims,
              this.playerRefs,
              playerAttackKindNow,
              spec.player.attackClips && spec.player.attackClips[playerAttackKindNow]
            ) || this.playerDefaultClip;
          } else if (isoMoving) {
            var isoBase = this.playerAnims.run ? "run" : this.playerAnims.walk ? "walk" : this.playerDefaultClip;
            var isoRes = resolveDirectionalClipJS(this.playerAnims, isoBase, this.playerDefaultClip, state.vx, state.vy);
            isoClip = isoRes.clip;
            isoFlip = isoRes.flipX;
          } else {
            var isoIdle = resolveDirectionalClipJS(
              this.playerAnims, "idle", this.playerDefaultClip, this.playerFace || 0, this.playerFaceY || 0
            );
            isoClip = isoIdle.clip;
            isoFlip = isoIdle.flipX;
          }
          var isoKey = this.playerAnims[isoClip] || this.playerAnims[this.playerDefaultClip];
          state.anim = this.playerAnims[isoClip] ? isoClip : this.playerDefaultClip;
          if (isoKey && (!this.player.anims.currentAnim || this.player.anims.currentAnim.key !== isoKey)) {
            this.player.anims.play(isoKey, true);
          }
          this.player.setFlipX(isoFlip !== this.playerBaseFlip);
        } else if (Math.abs(state.vx) > 1) {
          this.player.setFlipX((this.playerFace < 0) !== this.playerBaseFlip);
        }
      } else if (TD) {
        state.running = true;
        /* Meta de carrera o derrota: congelado como Probar/preview. */
        if (state.won) { this.player.setVelocityX(0); flyStop(); return; }
        if (state.over) { this.player.setVelocity(0, 0); flyStop(); return; }
        this.tdStep(dt);
        if (state.race) renderRace();
        if (state.race && !state.race.finished &&
            (this.lastRaceNext !== state.race.next || this.lastRaceLaps !== state.race.laps)) {
          this.lastRaceNext = state.race.next;
          this.lastRaceLaps = state.race.laps;
          setStatus(raceNextLabel(state.race), "ok");
        }
        if (state.race && state.race.finished && !state.won) {
          state.won = true;
          if (winEl) winEl.className = "on";
          if (winText) winText.textContent = ui.win + " \u00b7 " + state.race.time.toFixed(2) + "s";
          setStatus(ui.raceFinish, "win");
          ruleEnd(this);
        }
        if (this.playerAnims) {
          var movingTd = Math.abs(state.vx) + Math.abs(state.vy) > 1;
          if (Math.abs(state.vx) > 1) this.playerFace = state.vx < 0 ? -1 : 1;
          /* Sentido del último movimiento para el reposo direccional: el eje
           * horizontal manda sobre playerFace y el vertical sólo se trackea
           * cuando hay movimiento (idle-up/idle-down del cenital). */
          if (movingTd) {
            this.playerFaceY = Math.abs(state.vy) > 1
              ? (state.vy < 0 ? -1 : 1)
              : (Math.abs(state.vx) > 1 ? 0 : this.playerFaceY);
          }
          if (hurtActive) {
            gamePlayPlayerClip(this, "hurt", true);
            this.player.setFlipX((this.playerFace < 0) !== this.playerBaseFlip);
          } else if (this.playerAttackTimer > 0 && playerAttackKindNow) {
            /* Después de herida (como Probar): el clip del disparo/golpe manda
             * sobre reposo y movimiento mientras dure la ventana de 0,28 s. */
            var atkClipTd = gameAttackClipForKind(
              this.playerAnims,
              this.playerRefs,
              playerAttackKindNow,
              spec.player.attackClips && spec.player.attackClips[playerAttackKindNow]
            );
            if (atkClipTd) {
              state.anim = atkClipTd;
              var atkKeyTd = this.playerAnims[atkClipTd] || this.playerAnims[this.playerDefaultClip];
              if (atkKeyTd && (!this.player.anims.currentAnim || this.player.anims.currentAnim.key !== atkKeyTd)) {
                this.player.anims.play(atkKeyTd, true);
              }
            }
            this.player.setFlipX((this.playerFace < 0) !== this.playerBaseFlip);
          } else if (movingTd) {
            var baseTd = this.playerAnims.run ? "run" : this.playerAnims.walk ? "walk" : this.playerDefaultClip;
            var resTd = resolveDirectionalClipJS(this.playerAnims, baseTd, this.playerDefaultClip, state.vx, state.vy);
            state.anim = resTd.clip;
            var animTd = this.playerAnims[resTd.clip] || this.playerAnims[this.playerDefaultClip];
            if (animTd && (!this.player.anims.currentAnim || this.player.anims.currentAnim.key !== animTd)) {
              this.player.anims.play(animTd, true);
            }
            this.player.setFlipX(resTd.flipX !== this.playerBaseFlip);
          } else {
            /* Reposo direccional (idle-left, idle-up…): el último sentido
             * registrado manda, igual que Probar y preview. */
            var resIdleTd = resolveDirectionalClipJS(this.playerAnims, "idle", this.playerDefaultClip, this.playerFace || 0, this.playerFaceY || 0);
            var idleTd = resIdleTd.clip;
            state.anim = idleTd;
            var idleKey = this.playerAnims[idleTd] || this.playerAnims[this.playerDefaultClip];
            if (idleKey && (!this.player.anims.currentAnim || this.player.anims.currentAnim.key !== idleKey)) {
              this.player.anims.play(idleKey, true);
            }
            this.player.setFlipX(resIdleTd.flipX !== this.playerBaseFlip);
          }
        } else if (Math.abs(state.vx) > 1) {
          this.playerFace = state.vx < 0 ? -1 : 1;
          this.player.setFlipX((this.playerFace < 0) !== this.playerBaseFlip);
        }
      } else {
        state.x = Math.round(this.player.x);
        state.y = Math.round(this.player.y);
        state.vy = Math.round(this.player.body.velocity.y);
        var veniaEnSuelo = state.grounded;
        state.grounded = !!(this.player.body.blocked.down || this.player.body.touching.down);
        /* Puente: se resuelve antes del aterrizaje para que el sonido y el
         * clip de suelo también cuenten el apoyo sobre la cuerda. */
        this.ropeStep(dt);
        /* Aterrizaje real: un clip por transición aire→suelo, igual que Probar. */
        if (state.grounded && !veniaEnSuelo) {
          playSound(spec.player.sounds && spec.player.sounds.land, "land");
        }
        state.running = true;
        if (state.won) { this.player.setVelocityX(0); return; }
        if (state.over) { this.player.setVelocity(0, 0); return; }
        var left = this.keyDown("left");
        var right = this.keyDown("right");
        var isTank = !!spec.player.tank;
        /* Escalera: el cuerpo pierde la gravedad mientras su centro está en
         * una zona trepable; sube/baja con ↑/↓ y sale saltando o moviéndose. */
        state.climbLock = Math.max(0, (state.climbLock || 0) - dt);
        var upHeld = this.keyDown("up");
        var downHeld = this.keyDown("down");
        /* Tanque lateral (#43): arriba/abajo apuntan el cañón, no trepan ni
         * saltan. La elevación conserva sus topes y el ataque la consulta. */
        if (isTank) {
          this.tankAim = tkAimStep(this.tankAim, upHeld, downHeld, spec.player.tank, dt);
        }
        var pbody = this.player.body;
        var pRect = {
          x: pbody.x, y: pbody.y,
          w: spec.player.w, h: spec.player.h
        };
        var ladder = isTank ? null : ladderAt(this.ladders, pRect);
        if (!isTank && !ladder && this.playerClimbLadder && state.climbLock <= 0) {
          ladder = ladderHeld(this.ladders, pRect);
        }
        var climbing = !!ladder && state.climbLock <= 0;
        var climbDir = climbing ? (downHeld ? 1 : 0) - (upHeld ? 1 : 0) : 0;
        /* Salida superior estable: si los pies alcanzan la cara de la
         * plataforma perforada, el jugador queda de pie sobre ella. */
        if (climbing && ladder.snapTop) {
          var exitTop = ladderExitTop(ladder, this.movingSolids.concat(this.staticSolids || []));
          if (exitTop !== null && pbody.y + spec.player.h <= exitTop + 0.5 && climbDir <= 0) {
            this.player.setY(exitTop - spec.player.h / 2);
            this.player.setVelocityY(0);
            state.grounded = true;
            climbing = false;
          }
        }
        if (climbing) {
          /* El tope del trepado es la cara de la plataforma perforada cuando
           * queda por encima de la boca: si no, el jugador no llega a salir. */
          var tope = ladder.snapTop
            ? ladderExitTop(ladder, this.movingSolids.concat(this.staticSolids || []))
            : null;
          var boca = (tope !== null && tope < ladder.y) ? tope : ladder.y;
          var ladderTopY = boca - spec.player.h;
          var ladderBottomY = ladder.y + ladder.h - spec.player.h;
          if (pbody.y < ladderTopY) this.player.setY(ladderTopY + spec.player.h / 2);
          else if (pbody.y > ladderBottomY) this.player.setY(ladderBottomY + spec.player.h / 2);
        }
        var crouch = !climbing && downHeld &&
          !!(spec.player.input && spec.player.input.crouch) &&
          (this.player.body.blocked.down || this.player.body.touching.down);
        var running = !crouch && this.keyDown("run") &&
          !!(spec.player.input && spec.player.input.run);
        var speed = spec.player.speed * (crouch ? 0.35 : running ? (spec.player.runMultiplier || 1.65) : 1);
        /* El collider consulta esta escalera para dejar pasar el tramo de
         * plataforma que ocupa; se limpia al salir o al llegar arriba. */
        this.playerClimbLadder = climbing ? ladder : null;
        if (climbing) {
          this.player.body.setAllowGravity(false);
          var climbSpeed = ladder.speed > 0 ? ladder.speed : PHYS.playerClimbSpeed;
          this.player.setVelocityY(climbDir * climbSpeed);
          state.grounded = false;
        } else {
          this.player.body.setAllowGravity(true);
        }
        /* Rampa: apoyo pegado a la cara y resbalón fuera de maxSlope. El
         * cuerpo de Phaser no tiene collider para el polígono; se corrige la
         * posición vertical antes del paso de física. */
        var rampHit = null;
        var rampSteep = false;
        var rampSlippery = false;
        if (spec.ramps && spec.ramps.length && !climbing && pbody.velocity.y >= -1) {
          var rampCx = pbody.x + spec.player.w / 2;
          var rampFeet = pbody.y + spec.player.h;
          var rampOldFeet = typeof this.lastRampFeet === "number" ? this.lastRampFeet : rampFeet;
          rampHit = tkrSupport(spec.ramps, rampCx, rampFeet, 2, 2) ||
            tkrLanding(spec.ramps, rampCx, rampOldFeet, rampFeet, 2);
          if (rampHit) {
            rampSteep = tkrSteep(rampHit.spec);
            rampSlippery = rampHit.spec.slippery === true;
            pbody.setAllowGravity(false);
            this.player.setVelocityY(0);
            this.player.setY(rampHit.y - spec.player.h / 2);
            if (pbody.updateFromGameObject) pbody.updateFromGameObject();
            state.grounded = true;
            this.lastGrounded = time;
            this.rampSlide = rampSteep
              ? tkrSlideVx(rampHit.spec, this.rampSlide || 0, spec.gravity, dt)
              : (rampSlippery
                ? tkrSlipperyVx(rampHit.spec, this.rampSlide || 0, spec.gravity, dt)
                : 0);
          } else {
            this.rampSlide = 0;
            /* Cara vertical/lateral del polígono: frena sin caja. Apoyado en
             * un sólido, la punta de la rampa no empuja: se deja avanzar hasta
             * que el centro pise la cara (paso limpio, igual que Probar). */
            var rampGrounded = state.grounded;
            for (var ri = 0; ri < spec.ramps.length; ri++) {
              var rc = tkrCollide(
                { x: pbody.x, y: pbody.y, w: spec.player.w, h: spec.player.h },
                spec.ramps[ri]
              );
              if (!rc) continue;
              /* Entrada a la cara desde el suelo: el apoyo se mide con el
               * centro SIN corregir; si la cara está bajo los pies se sube a
               * ella (paso) en vez de empujar al jugador fuera de la rampa. */
              if (rc.side === "top" && pbody.velocity.y >= 0) {
                var enterTop = tkrSupport(
                  spec.ramps,
                  pbody.x + spec.player.w / 2,
                  pbody.y + spec.player.h,
                  40,
                  40
                );
                if (enterTop) {
                  this.player.setY(enterTop.y - spec.player.h / 2);
                  this.player.setVelocityY(0);
                  if (pbody.updateFromGameObject) pbody.updateFromGameObject();
                  state.grounded = true;
                  this.lastGrounded = time;
                  continue;
                }
              }
              if (rc.side === "top" && rampGrounded &&
                  tkrAhead(spec.ramps, pbody.x, pbody.x + spec.player.w, pbody.y + spec.player.h, 40)) {
                continue;
              }
              this.player.x += rc.cx;
              this.player.y += rc.cy;
              if (pbody.updateFromGameObject) pbody.updateFromGameObject();
              if (rc.side === "left" || rc.side === "right") {
                this.player.setVelocityX(0);
              } else if (rc.side === "bottom" && pbody.velocity.y < 0) {
                this.player.setVelocityY(0);
              }
            }
          }
        } else {
          this.rampSlide = 0;
        }
        var moveDir = (right ? 1 : 0) - (left ? 1 : 0);
        if (moveDir < 0) this.playerFace = -1;
        else if (moveDir > 0) this.playerFace = 1;
        /* Hielo: apoyado en una plataforma resbaladiza se conserva el impulso
         * horizontal y frena muy lento; fuera de ella manda el input. */
        this.slideVx = slipperyVx(
          this.slideVx || 0, moveDir, speed, dt,
          state.grounded && !climbing && !(rampHit && rampSteep) && this.slipperyUnder(pbody)
        );
        this.player.setVelocityX(this.slideVx);
        /* En una pendiente fuera de límite el input no puede subir: manda el
         * resbalón acumulado. En resbaladiza dentro del límite el input manda;
         * al soltarlo, la gravedad/fricción siguen empujando. */
        if (rampHit && rampSlippery && (left || right)) this.rampSlide = 0;
        if (rampHit && (rampSteep || (rampSlippery && !left && !right))) {
          this.player.setVelocityX(this.rampSlide || 0);
        }
        this.player.setFlipX((this.playerFace < 0) !== this.playerBaseFlip);
        if (this.playerAnims) {
          var moving = Math.abs(this.player.body.velocity.x) > 1;
          var clipName;
          var animFlip = this.playerFace < 0;
          if (hurtActive) {
            clipName = gameClipFor(this.playerAnims, this.playerRefs, "hurt")
              || this.playerDefaultClip;
          } else if (this.playerAttackTimer > 0 && playerAttackKindNow) {
            /* Después de herida (como Probar): ventana del clip de disparo/golpe
             * por encima de salto, agachado, marcha y reposo (0,28 s). */
            clipName = gameAttackClipForKind(
              this.playerAnims,
              this.playerRefs,
              playerAttackKindNow,
              spec.player.attackClips && spec.player.attackClips[playerAttackKindNow]
            ) || this.playerDefaultClip;
          } else if (climbing) {
            var climbClip = climbDir > 0 ? "climbDown" : "climbUp";
            clipName = gameClipFor(this.playerAnims, this.playerRefs, climbClip)
              || gameClipFor(this.playerAnims, this.playerRefs, "climb")
              || (this.playerAnims.walk ? "walk" : this.playerDefaultClip);
          } else if (!state.grounded) {
            clipName = this.playerAnims.jump ? "jump" : this.playerDefaultClip;
          } else if (crouch) {
            clipName = moving
              ? (this.playerAnims.crouchWalk ? "crouchWalk" : this.playerAnims.walk ? "walk" : this.playerDefaultClip)
              : (this.playerAnims.crouchIdle ? "crouchIdle" : this.playerAnims.idle ? "idle" : this.playerDefaultClip);
          } else if (moving) {
            var basePl = running
              ? (this.playerAnims.run ? "run" : this.playerAnims.walk ? "walk" : this.playerDefaultClip)
              : (this.playerAnims.walk ? "walk" : this.playerDefaultClip);
            var resPl = resolveDirectionalClipJS(
              this.playerAnims, basePl, this.playerDefaultClip, this.player.body.velocity.x, 0
            );
            clipName = resPl.clip;
            animFlip = resPl.flipX;
          } else {
            /* Reposo direccional: en plataformas sólo distingue
             * izquierda/derecha (idleY 0), igual que Probar y preview. */
            var resIdlePl = resolveDirectionalClipJS(this.playerAnims, "idle", this.playerDefaultClip, this.playerFace || 0, 0);
            clipName = resIdlePl.clip;
            animFlip = resIdlePl.flipX;
          }
          var animKey = this.playerAnims[clipName] || this.playerAnims[this.playerDefaultClip];
          state.anim = this.playerAnims[clipName] ? clipName : this.playerDefaultClip;
          if (animKey && (!this.player.anims.currentAnim || this.player.anims.currentAnim.key !== animKey)) {
            this.player.anims.play(animKey, true);
          }
          this.player.setFlipX(animFlip !== this.playerBaseFlip);
        }
        if (state.grounded) this.lastGrounded = time;
        /* Aterrizar o agarrar la escalera apaga el vuelo y restaurar la
         * gravedad/tope normales del cuerpo. */
        if ((state.grounded || climbing) && this.flightActive) this.flightMode(false);
        var jumpHeld = this.keyDown("jump") &&
          !!(spec.player.input && spec.player.input.jump);
        var jumpPressed = jumpHeld && !this.lastJumpHeld;
        this.lastJumpHeld = jumpHeld;
        var jumpNow = climbing
          ? (jumpHeld && !upHeld)
          : (jumpHeld && time - this.lastGrounded < 130 && time - this.lastJump > 220);
        if (jumpNow && !crouch && !isTank) {
          this.player.body.setAllowGravity(true);
          this.player.setVelocityY(-spec.player.jump);
          if (this.flightActive) this.flightMode(false);
          if (climbing) state.climbLock = PHYS.climbLock;
          playSound(spec.player.sounds && spec.player.sounds.jump, "jump");
          this.lastJump = time;
          this.lastGrounded = -10000;
        } else if (jumpPressed && !crouch && !climbing && !state.grounded && spec.player.flap) {
          /* Cada pulsación nueva en el aire enciende el vuelo con el impulso
           * del aleteo; mantener la tecla no repite el impulso. */
          this.player.body.setAllowGravity(true);
          this.player.setVelocityY(-spec.player.flap.rise);
          this.flightMode(true);
        }
        /* Plataformas rompibles: cuenta con el apoyo real del paso y oculta la
         * pieza mientras falta, como Probar y Vista previa. */
        this.breakableStep(dt);
        flyTone(this.flightActive === true, jumpHeld, jumpPressed, dt);
        /* La barra del cañón sigue al cuerpo: pivote real y ángulo absoluto
         * del disparo (el frente izquierdo lo refleja el propio ángulo). */
        if (this.tankBar && spec.player.tank) {
          var tankAngle = tkAimAngle(this.tankAim, this.playerFace < 0 ? -1 : 1);
          this.tankBar.setPosition(
            this.player.x + (spec.player.tank.pivotX - 0.5) * spec.player.w,
            this.player.y + (spec.player.tank.pivotY - 0.5) * spec.player.h
          );
          this.tankBar.setRotation(tankAngle * Math.PI / 180);
          this.tankBar.setVisible(true);
        }
      }
      var body = this.player.body;
      /* Pie del paso: la física de Phaser mueve el cuerpo después de este
       * update; al siguiente se compara este valor con la posición nueva. */
      this.lastRampFeet = body ? body.y + spec.player.h : null;
      /* Zonas enter/inside/exit: mismo helper y misma cadencia que Probar.
       * Una regla que pausa o navega detiene el resto del paso, igual que
       * los temporizadores de arriba. */
      if (!state.over && !state.won) ruleZoneStep(this);
      if (state.paused || state.navBusy) { flyStop(); return; }

      /* La ventana sigue al jugador; el HUD HTML queda fuera del canvas. */
      this.cameraStep(dt);
      this.parallaxStep();
      layoutYoutubes(this.cameras.main);

      state.enemies = [];
      var eSolids = this.movingSolids.concat(this.staticSolids || []);
      this.enemyItems.forEach(function (enemy, idx) {
        if (enemy.gone) return;
        if (enemy.attackTimer > 0) enemy.attackTimer = Math.max(0, enemy.attackTimer - dt);
        /* Activación por proximidad primero: el dormido no patrulla, no
         * persigue, no daña y sólo se oculta si activation.visible es false. */
        activationStep(enemy, self.player.x, self.player.y, spec.player.w, spec.player.h, dt);
        enemy.sprite.setVisible(
          enemy.active || !enemy.activationCfg || enemy.activationCfg.visible !== false
        );
        if (!enemy.active) {
          self.destroyEnemyBar(enemy);
          enemy.insideWorld();
          state.enemies.push({
            id: enemy.id,
            x: Math.round(enemy.x),
            y: Math.round(enemy.y),
            speed: 0,
            flying: enemy.flying,
            active: false,
            hp: enemy.hp,
            maxHp: enemy.maxHp,
            boss: enemy.boss === true,
            wave: enemy.wave || 0,
            blueprintId: enemy.blueprintId || "",
            points: enemy.points || 0,
            attack: enemy.attack || null,
            attackCooldown: enemy.attackCooldown || 0,
            attackTimer: enemy.attackTimer || 0,
            showHealthBar: enemy.showHealthBar !== false,
            clip: enemy.clip || null
          });
          return;
        }
        var ex0 = enemy.sprite.x, ey0 = enemy.sprite.y;
        if (enemy.homing) {
          if (!homingStep(enemy, self.player.x, self.player.y, dt)) {
            enemy.gone = true;
            enemy.sprite.destroy();
            self.destroyEnemyBar(enemy);
            return;
          }
          enemy.sprite.x = enemy.x + enemy.w / 2;
          enemy.sprite.y = enemy.y + enemy.h / 2;
        } else if (enemy.chase) {
          if (enemy.useGravity && !enemy.flying) {
            /* Gravedad + escaleras: el eje Y lo manda la física o la escalera
             * alineada; el jugador de arriba/abajo se alcanza trepando. */
            var rampEnemyC = (spec.ramps && spec.ramps.length)
              ? tkrSupport(spec.ramps, enemy.x + enemy.w / 2, enemy.y + enemy.h, 2, 2)
              : null;
            var steepEnemyC = rampEnemyC && tkrSteep(rampEnemyC.spec);
            if (steepEnemyC && rampEnemyC) {
              var downhillEC = rampEnemyC.spec.facing === "right" ? -1 : 1;
              enemy.rampSlide = tkrSlideVx(rampEnemyC.spec, enemy.rampSlide || 0, spec.gravity, dt);
              enemy.x = Math.max(0, Math.min(enemy.x + enemy.rampSlide * dt, spec.width - enemy.w));
              enemy.y = rampEnemyC.y - enemy.h;
              enemy.vy = 0;
              enemy.onGround = true;
              enemy.climbing = false;
              enemy.dir = downhillEC;
            } else {
            var eLadder = enemy.useLadders ? ladderAt(self.ladders, enemy) : null;
            var eGoal = null;
            if (eLadder) {
              var eTargetY = self.player.y;
              var eOwnY = enemy.y + enemy.h / 2;
              if (Math.abs(eTargetY - eOwnY) >= PHYS.climbThreshold) {
                eGoal = Math.max(eLadder.y - enemy.h,
                  Math.min(eLadder.y + eLadder.h - enemy.h, eTargetY - enemy.h / 2));
              }
            }
            if (eGoal !== null) {
              var cOut = {};
              var cFrom = enemy.y;
              climbBodyY(enemy, eGoal, enemy.speed > 0 ? enemy.speed : PHYS.enemyClimbSpeed, dt, eSolids, cOut);
              enemy.y = cOut.y;
              enemy.vy = 0;
              enemy.climbing = !cOut.done && !cOut.onGround && Math.abs(enemy.y - cFrom) > 1e-6;
              enemy.onGround = cOut.onGround === true;
            } else {
              enemy.climbing = false;
              var prevXE = enemy.x, prevYE = enemy.y;
              chaseStep(enemy, enemy.chaseCfg, self.player.x, self.player.y,
                        spec.player.w, spec.player.h, eSolids, dt);
              enemy.y = prevYE;
              var eFeet = enemy.y + enemy.h;
              if (enemy.onGround && !supportAhead(eSolids, enemy.x, enemy.w, eFeet, enemy.dir) &&
                  !tkrAhead(spec.ramps, enemy.x, enemy.x + enemy.w, eFeet) &&
                  supportAhead(eSolids, prevXE, enemy.w, eFeet, enemy.dir)) enemy.x = prevXE;
              if (rampEnemyC) {
                var afterEC = tkrSupport(spec.ramps, enemy.x + enemy.w / 2, enemy.y + enemy.h, 40, 40);
                if (afterEC) {
                  enemy.y = afterEC.y - enemy.h;
                  enemy.vy = 0;
                  enemy.onGround = true;
                } else {
                  var eFall = stepBodyY(enemy, enemy.vy, spec.gravity, dt, eSolids);
                  enemy.y = eFall.y; enemy.vy = eFall.vy; enemy.onGround = eFall.onGround;
                }
              } else {
                var oldFeetEC = enemy.y + enemy.h;
                var vyEC = enemy.vy;
                var eFall = stepBodyY(enemy, enemy.vy, spec.gravity, dt, eSolids);
                enemy.y = eFall.y; enemy.vy = eFall.vy; enemy.onGround = eFall.onGround;
                if (!enemy.onGround && vyEC >= 0 && spec.ramps && spec.ramps.length) {
                  var landEC = tkrLanding(spec.ramps, enemy.x + enemy.w / 2, oldFeetEC, enemy.y + enemy.h);
                  if (landEC) { enemy.y = landEC.y - enemy.h; enemy.vy = 0; enemy.onGround = true; }
                }
              }
            }
            }
          } else {
            chaseStep(enemy, enemy.chaseCfg, self.player.x, self.player.y,
                      spec.player.w, spec.player.h, eSolids, dt);
          }
          enemy.sprite.x = enemy.x + enemy.w / 2;
          enemy.sprite.y = enemy.y + enemy.h / 2;
        } else if (enemy.path) {
          var epos = evalPath(enemy.path, state.t);
          if (epos) {
            enemy.x = epos.x - enemy.w / 2;
            enemy.y = epos.y - enemy.h / 2;
            enemy.sprite.x = epos.x;
            enemy.sprite.y = epos.y;
            enemy.routeFlipX = epos.flipX === true;
            enemy.routeFlipY = epos.flipY === true;
            enemy.routeAngle = enemy.path.autoOrient === true ? (epos.angle || 0) : 0;
            if (enemy.sprite.setRotation) {
              enemy.sprite.setRotation(((enemy.rotation || 0) + (enemy.routeAngle || 0)) * Math.PI / 180);
            }
          }
        } else if (enemy.orbit) {
          var opos = evalOrbit(enemy.orbit, state.t);
          enemy.x = opos.x - enemy.w / 2;
          enemy.y = opos.y - enemy.h / 2;
          enemy.sprite.x = opos.x;
          enemy.sprite.y = opos.y;
        } else {
          var span = enemy.max - enemy.min;
          if (enemy.useGravity && !enemy.flying) {
            /* Patrulla con gravedad: cae, aterriza y gira en el borde; con
             * useLadders baja al siguiente nivel por una escalera alineada. */
            if (enemy.climbing && enemy.climbGoalY !== null) {
              var dOut = {};
              var dFrom = enemy.y;
              climbBodyY(enemy, enemy.climbGoalY, enemy.speed > 0 ? enemy.speed : PHYS.enemyClimbSpeed, dt, eSolids, dOut);
              enemy.y = dOut.y;
              enemy.vy = 0;
              enemy.climbing = !dOut.done && !dOut.onGround && Math.abs(enemy.y - dFrom) > 1e-6;
              if (dOut.done || dOut.onGround) { enemy.climbGoalY = null; enemy.onGround = true; }
            } else if (enemy.axis === "y") {
              if (enemy.speed > 0 && span >= 1) {
                enemy.y += enemy.dir * enemy.speed * dt;
                if (enemy.y <= enemy.min) { enemy.y = enemy.min; enemy.dir = 1; }
                else if (enemy.y >= enemy.max) { enemy.y = enemy.max; enemy.dir = -1; }
              }
            } else {
              var rampEnemyP = (spec.ramps && spec.ramps.length)
                ? tkrSupport(spec.ramps, enemy.x + enemy.w / 2, enemy.y + enemy.h, 2, 2)
                : null;
              var steepEnemyP = rampEnemyP && tkrSteep(rampEnemyP.spec);
              var ePos = enemy.x + enemy.dir * enemy.speed * dt;
              var eDir = enemy.dir;
              if (enemy.speed > 0 && span >= 1) {
                if (ePos <= enemy.min) { ePos = enemy.min; eDir = 1; }
                else if (ePos >= enemy.max) { ePos = enemy.max; eDir = -1; }
              } else {
                ePos = enemy.x;
              }
              var eFeetP = enemy.y + enemy.h;
              var eDescend = false;
              if (steepEnemyP && rampEnemyP) {
                /* Pendiente fuera de límite: patrulla resbalando cuesta abajo. */
                var downhillEP = rampEnemyP.spec.facing === "right" ? -1 : 1;
                enemy.rampSlide = tkrSlideVx(rampEnemyP.spec, enemy.rampSlide || 0, spec.gravity, dt);
                enemy.x = Math.max(0, Math.min(enemy.x + enemy.rampSlide * dt, spec.width - enemy.w));
                enemy.y = rampEnemyP.y - enemy.h;
                enemy.vy = 0;
                enemy.onGround = true;
                enemy.dir = downhillEP;
                eDescend = true;
              }
              /* eDir ya refleja el rebote de max: en el fin del nivel sondear
               * con enemy.dir volvía a girarlo y lo dejaba pegado al borde. */
              if (!eDescend && enemy.speed > 0 && enemy.onGround &&
                  !supportAhead(eSolids, ePos, enemy.w, eFeetP, eDir) &&
                  !tkrAhead(spec.ramps, ePos, ePos + enemy.w, eFeetP)) {
                var eLad = enemy.useLadders ? ladderAt(self.ladders, enemy) : null;
                if (eLad) {
                  var eBelow = supportTopBelow(eSolids, enemy.x + enemy.w / 2, eFeetP, eLad.y + eLad.h + 2);
                  if (eBelow !== null && eBelow - enemy.h > enemy.y + 1) {
                    enemy.dir = eDir;
                    enemy.climbGoalY = eBelow - enemy.h;
                    enemy.climbing = true;
                    var pOut = {};
                    var pFrom = enemy.y;
                    climbBodyY(enemy, enemy.climbGoalY, enemy.speed > 0 ? enemy.speed : PHYS.enemyClimbSpeed, dt, eSolids, pOut);
                    enemy.y = pOut.y;
                    enemy.vy = 0;
                    if (pOut.done || pOut.onGround) { enemy.climbing = false; enemy.climbGoalY = null; enemy.onGround = true; }
                    else if (Math.abs(enemy.y - pFrom) <= 1e-6) { enemy.climbing = false; enemy.climbGoalY = null; }
                    eDescend = true;
                  }
                }
                if (!eDescend) { ePos = enemy.x; eDir = eDir > 0 ? -1 : 1; }
              }
              if (!eDescend) {
                enemy.x = Math.max(0, Math.min(ePos, spec.width - enemy.w));
                enemy.dir = eDir;
              }
              if (!eDescend || !enemy.climbing) {
                if (!eDescend && rampEnemyP) {
                  var afterEP = tkrSupport(spec.ramps, enemy.x + enemy.w / 2, enemy.y + enemy.h, 40, 40);
                  if (afterEP) {
                    enemy.y = afterEP.y - enemy.h;
                    enemy.vy = 0;
                    enemy.onGround = true;
                  } else {
                    var eFallP = stepBodyY(enemy, enemy.vy, spec.gravity, dt, eSolids);
                    enemy.y = eFallP.y; enemy.vy = eFallP.vy; enemy.onGround = eFallP.onGround;
                  }
                } else if (!eDescend) {
                  var oldFeetEP = enemy.y + enemy.h;
                  var vyEP = enemy.vy;
                  var eFallP = stepBodyY(enemy, enemy.vy, spec.gravity, dt, eSolids);
                  enemy.y = eFallP.y; enemy.vy = eFallP.vy; enemy.onGround = eFallP.onGround;
                  if (!enemy.onGround && vyEP >= 0 && spec.ramps && spec.ramps.length) {
                    var landEP = tkrLanding(spec.ramps, enemy.x + enemy.w / 2, oldFeetEP, enemy.y + enemy.h);
                    if (landEP) { enemy.y = landEP.y - enemy.h; enemy.vy = 0; enemy.onGround = true; }
                  }
                }
              }
            }
            enemy.sprite.x = enemy.x + enemy.w / 2;
            enemy.sprite.y = enemy.y + enemy.h / 2;
          } else {
          if (enemy.speed > 0 && span >= 1) {
            if (enemy.axis === "y") {
              enemy.y += enemy.dir * enemy.speed * dt;
              if (enemy.y <= enemy.min) { enemy.y = enemy.min; enemy.dir = 1; }
              else if (enemy.y >= enemy.max) { enemy.y = enemy.max; enemy.dir = -1; }
              enemy.sprite.y = enemy.y + enemy.h / 2;
            } else {
              enemy.x += enemy.dir * enemy.speed * dt;
              if (enemy.x <= enemy.min) { enemy.x = enemy.min; enemy.dir = 1; }
              else if (enemy.x >= enemy.max) { enemy.x = enemy.max; enemy.dir = -1; }
              enemy.sprite.x = enemy.x + enemy.w / 2;
            }
          }
          if (enemy.flying && enemy.axis !== "y") {
            enemy.sprite.y = enemy.y + enemy.h / 2 +
              Math.sin(time / 1000 * FLY_RATE + enemy.phase) * FLY_AMP;
          }
          }
        }
        /* Acotar después de moverse cubre ruta, órbita, persecución, patrulla
         * y también el vaivén de los voladores; el sprite nunca sale del marco. */
        enemy.insideWorld();
        /* Clip direccional del enemigo: misma convención que Probar/preview.
         * Sin hoja animada sólo se aplica el espejo del sentido de marcha.
         * En una ruta, el flip resuelto por el punto (manual o automático)
         * manda y el flip manual del elemento se compone por XOR. */
        var edx = enemy.sprite.x - ex0, edy = enemy.sprite.y - ey0;
        var emoving = Math.abs(edx) > 0.01 || Math.abs(edy) > 0.01;
        var edesired = enemy.animFlip === true;
        if (emoving) {
          if (enemy.anims) {
            var ebase = enemy.anims.walk ? "walk" : enemy.defaultClip;
            var efit = resolveDirectionalClipJS(enemy.anims, ebase, enemy.defaultClip, edx, edy);
            var ekey = enemy.anims[efit.clip] || enemy.anims[enemy.defaultClip];
            if (ekey && (!enemy.sprite.anims.currentAnim || enemy.sprite.anims.currentAnim.key !== ekey)) {
              enemy.sprite.anims.play(ekey, true);
            }
            edesired = efit.flipX;
            enemy.clip = efit.clip;
          } else {
            var einfo = resolveDirectionalClipJS(null, "walk", "walk", edx, edy);
            edesired = einfo.flipX;
          }
        } else if (enemy.anims) {
          var erest = enemy.anims[enemy.defaultClip];
          if (erest && (!enemy.sprite.anims.currentAnim || enemy.sprite.anims.currentAnim.key !== erest)) {
            enemy.sprite.anims.play(erest, true);
          }
          enemy.clip = enemy.defaultClip;
        }
        /* Ventana de ataque del enemigo: «attack» manda sobre marcha/reposo;
         * sin clip attack se conserva walk (en marcha) o idle (parado). */
        if (enemy.anims && enemy.attackTimer > 0) {
          var eatkName = gameClipFor(enemy.anims, enemy.refs, "attack")
            || (emoving ? (enemy.anims.walk ? "walk" : enemy.defaultClip) : enemy.defaultClip);
          var eatkKey = enemy.anims[eatkName] || enemy.anims[enemy.defaultClip];
          if (eatkKey && (!enemy.sprite.anims.currentAnim || enemy.sprite.anims.currentAnim.key !== eatkKey)) {
            enemy.sprite.anims.play(eatkKey, true);
          }
          enemy.clip = eatkName;
        }
        /* Barra de vida continua sobre el sprite (sólo con daño). */
        self.syncEnemyBar(enemy);
        if (enemy.path && typeof enemy.routeFlipX === "boolean") edesired = enemy.routeFlipX;
        enemy.sprite.setFlipX((enemy.flipX === true) !== (edesired === true));
        enemy.sprite.setFlipY((enemy.flipY === true) !== (enemy.routeFlipY === true));
        enemy.animFlip = edesired;
        state.enemies.push({
          id: enemy.id,
          x: Math.round(enemy.x),
          y: Math.round(enemy.sprite.y - enemy.h / 2),
          speed: enemy.speed,
          flying: enemy.flying,
          active: true,
          flipX: (enemy.flipX === true) !== (enemy.routeFlipX === true),
          flipY: (enemy.flipY === true) !== (enemy.routeFlipY === true),
          rotation: Math.round(((enemy.rotation || 0) + (enemy.routeAngle || 0)) * 10) / 10,
          hp: enemy.hp,
          maxHp: enemy.maxHp,
          boss: enemy.boss === true,
          wave: enemy.wave || 0,
          blueprintId: enemy.blueprintId || "",
          points: enemy.points || 0,
          attack: enemy.attack || null,
          attackCooldown: enemy.attackCooldown || 0,
          attackTimer: enemy.attackTimer || 0,
          showHealthBar: enemy.showHealthBar !== false,
          clip: enemy.clip || null
        });
      });

      this.attackStep(time, dt);
      this.ropeCutStep(dt);
      this.allyStep(dt);

      for (var i = 0; i < this.coinItems.length; i++) {
        var coin = this.coinItems[i];
        if (coin.taken) continue;
        if (intersects(coin.rect, body)) {
          coin.taken = true;
          if (coin.sprite && coin.sprite.destroy) coin.sprite.destroy();
          if (!state.collected[state.sceneId]) state.collected[state.sceneId] = [];
          state.collected[state.sceneId].push(coin.rect.id);
          state.score += coin.rect.points || 0;
          state.taken += 1;
          if (coin.rect.keep) {
            /* keep:true entra al inventario con su src para que el HUD lo
             * dibuje; marcarlo recogido no basta (bug de Fer). */
            state.inventory = tkInvAdd(state.inventory, {
              id: coin.rect.id || "",
              ref: coin.rect.ref || coin.rect.id || "",
              name: coin.rect.name || "",
              src: hudTextureSrc(coin.rect.image),
              points: coin.rect.points || 0
            });
            renderInventoryLive();
          }
          tkTimelineTrigger("pickup");
          playSound(coin.rect.sounds && coin.rect.sounds.pickup, "pickup");
          ruleRunEvent({ kind: "pickup", elementId: coin.rect.id || null }, this);
          renderScore();
          idleStatus();
        }
      }

      if (time > this.vulnerableUntil) {
        var touched = false;
        var touchedSounds = null;
        var touchedDamage = 1;
        var touchedId = null;
        var cause = null;
        var contacts = {};
        for (var k = 0; k < this.enemyItems.length; k++) {
          var foe = this.enemyItems[k];
          if (foe.gone || !foe.active) continue;
          // Colisión por el rect de diseño (w×h), no por los bounds del sprite:
          // una imagen con otra proporción no encoge el peligro ni el enemigo.
          var foeY = foe.flying && foe.axis !== "y" ? foe.sprite.y - foe.h / 2 : foe.y;
          var fr = tkHitboxRect({ x: foe.x, y: foeY, w: foe.w, h: foe.h, hitbox: foe.hitbox });
          if (!overlapBox({ x: fr.x, y: fr.y, width: fr.w, height: fr.h }, body)) continue;
          contacts[foe.id] = true;
          if (!state.ruleContacts || !state.ruleContacts[foe.id]) {
            ruleRunEvent({ kind: "enemy", elementId: foe.id }, this);
          }
          /* Pisotón opcional (paso «Pisotear enemigos» del jugador): caer con
           * los pies sobre la cabeza derriba al enemigo al instante y rebota
           * sin daño. Misma regla que Probar (lib/stompRule.ts): de lado o
           * subiendo no dispara y el contacto sigue dañando como siempre. */
          if (
            foe.hp > 0 && spec.player.stomp === true &&
            tkStompContact(
              body.x, body.y, body.width, body.height,
              fr.x, fr.y, fr.w, fr.h,
              body.velocity.y, true, true
            )
          ) {
            /* Mismo camino que un derribo por ataque: puntos, hooks, sonido,
             * efecto y baja en el HUD; no se inventan efectos nuevos. */
            foe.gone = true;
            if (foe.sprite) foe.sprite.destroy();
            this.destroyEnemyBar(foe);
            state.kills += 1;
            tkFeelTrigger("explosion", [foe.id, foe.blueprintId]);
            applyRoleHooks(foe.hooks, "die", this);
            playSound(foe.sounds && foe.sounds.die, "die");
            state.score += foe.points || 0;
            if (foe.boss) {
              if (state.waves && state.waves.boss) {
                state.waves.boss.hp = 0;
                state.waves.boss.active = false;
                state.waves.boss.down = true;
              }
              renderWaves();
            }
            renderScore();
            idleStatus();
            state.enemies = state.enemies.filter(function (entry) { return entry.id !== foe.id; });
            /* Rebote automático; si mantiene salto al tocar, más alto. */
            this.player.setVelocityY(-tkStompBounce(spec.player.jump, this.keyDown("jump")));
            continue;
          }
          // Misil: daña UNA vez con su damage, se destruye y no suma puntos.
          if (foe.homing) {
            foe.gone = true;
            foe.sprite.destroy();
            this.destroyEnemyBar(foe);
            playSound(foe.sounds && foe.sounds.die, "die");
            var homingDamage = foe.homing.damage || 0;
            if (homingDamage > 0) {
              touched = true;
              touchedSounds = foe.sounds;
              touchedDamage = homingDamage;
              touchedId = foe.id;
              cause = "enemy";
              break;
            }
            continue;
          }
          // El contacto sólo daña al jugador: la vida del enemigo baja con los
          // ataques del jugador (proyectiles o cuerpo a cuerpo), nunca al chocar.
          touched = true;
          /* El golpe de contacto también reproduce la ventana de ataque. */
          foe.attackTimer = ATTACK_ANIM_SECONDS;
          touchedSounds = foe.sounds;
          touchedDamage = foe.damage || 1;
          touchedId = foe.id;
          cause = "enemy";
          break;
        }
        for (var m = 0; m < this.hazardItems.length && !touched; m++) {
          if (intersects(this.hazardItems[m].rect, body)) {
            touched = true;
            touchedSounds = this.hazardItems[m].sounds || null;
            touchedId = this.hazardItems[m].rect.id || null;
            cause = "hazard";
          }
        }
        /* Peligro de la rejilla iso: ya se entró en la celda en este paso. */
        if (!touched && isoHazardStep) {
          touched = true;
          touchedSounds = null;
          touchedId = "tilemap-hazard";
          cause = "hazard";
        }
        state.ruleContacts = contacts;
        if (touched) { this.hurt(time, touchedSounds, cause, touchedDamage, touchedId); return; }
      }

      var inGoal = false;
      var goalSounds = null;
      var goalBlocker = null;
      for (var j = 0; j < this.goalItems.length; j++) {
        if (!intersects(this.goalItems[j], body)) continue;
        /* Meta con requiresItem: bloqueada y avisada hasta tener el ítem. */
        var goalNeed = this.goalItems[j].requiresItem;
        if (goalNeed && !tkInvHas(state.inventory, goalNeed)) { goalBlocker = this.goalItems[j]; continue; }
        inGoal = true; goalSounds = this.goalItems[j].sounds; break;
      }
      var goalOpen = goalOpenNow();
      if (inGoal) {
        if (goalOpen) {
          playSound(goalSounds && goalSounds.goal, "goal");
          doWin(this);
        } else if (!this.inGoal) idleStatus();
      } else if (this.inGoal) {
        idleStatus();
      }
      this.inGoal = inGoal;

      /* Navegación entre escenas: la conexión sólo está activa mientras se
       * pisa. AUTO exige salir de la zona una vez tras aterrizar para que un
       * Spawn dentro de la puerta no encadene escenas en bucle. */
      var navHit = null;
      if (!state.over && !state.won && this.navItems) {
        for (var nv = 0; nv < this.navItems.length; nv++) {
          if (intersects(this.navItems[nv], body)) { navHit = this.navItems[nv]; break; }
        }
      }
      /* Puerta con requiresItem: bloqueada y avisada hasta tener el ítem. */
      var navBlocker = null;
      if (navHit && navHit.requiresItem && !tkInvHas(state.inventory, navHit.requiresItem)) {
        navBlocker = navHit;
        navHit = null;
        hideNavButton();
      }
      if (!state.over && !state.won && navHit) {
        if (!navHit.targetSceneId) {
          hideNavButton();
          setStatus(ui.navMissing, "warn");
        } else if (navHit.trigger === "auto") {
          hideNavButton();
          if (this.navArmed) navigateToScene(navHit);
        } else if (navHit.trigger === "prompt") {
          showNavButton(ui.goTo.replace("{name}", navHit.targetName), navHit);
        } else {
          showNavButton(
            ui.navKeyHint
              .replace("{key}", navKeyLabel(navHit.key))
              .replace("{name}", navHit.targetName),
            navHit,
          );
        }
      } else if (!navBlocker) {
        this.navArmed = true;
        hideNavButton();
      }
      /* Aviso de bloqueo por inventario (una vez por flanco). */
      noticeBlocked(navBlocker || goalBlocker);

      /* NPC hablador en rango: se ofrece su tecla mientras el cuadro esté
       * cerrado; el clic o la tecla abren el guión (mismo contrato que Probar). */
      var talkerHit = null;
      if (!state.over && !state.won && !tkDlgIsOpen(state.dialog) && this.talkerItems) {
        for (var tk = 0; tk < this.talkerItems.length; tk++) {
          var talker = this.talkerItems[tk];
          if (talker.w > 0 && talker.h > 0 && intersects(talker, body)) { talkerHit = talker; break; }
        }
      }
      if (talkerHit && !navHit && !navBlocker) {
        showTalkButton(
          ui.talkHint.replace("{key}", navKeyLabel(talkerHit.key || "e")) +
            " \u00b7 " + (talkerHit.speaker || ""),
          talkerHit
        );
      } else if (state.activeTalker && !talkerHit) {
        hideNavButton();
      }

      /* Sokoban: botón deshacer/reiniciar en rango (mismo patrón que el NPC y
       * la previa): prompt propio o «Pulsa U/R para deshacer/reiniciar». */
      var skHit = null;
      if (!state.over && !state.won && state.sk && state.sk.actions) {
        for (var si = 0; si < state.sk.actions.length; si++) {
          var skAction = state.sk.actions[si];
          if (skAction.w > 0 && skAction.h > 0 && intersects(skAction, body)) { skHit = skAction; break; }
        }
      }
      if (skHit && !navHit && !navBlocker && !talkerHit) {
        state.sk.actionId = skHit.id;
        var skVerb = spec.es !== false
          ? (skHit.action === "undo" ? " para deshacer" : " para reiniciar")
          : (skHit.action === "undo" ? " to undo" : " to reset");
        showSkButton(
          skHit.prompt || ((spec.es !== false ? "Pulsa " : "Press ") + navKeyLabel(skHit.key) + skVerb),
          skHit
        );
      } else if (state.activeSkAction && !skHit) {
        if (state.sk) state.sk.actionId = null;
        hideNavButton();
      }

      /* Los pies tocan el borde inferior: el jugador se acota al marco y la
       * caída resta vida en el acto, sin vérsele fuera de la escena. */
      var playerFeet = this.player.y + spec.player.h / 2;
      if (playerFeet > spec.height + 0.5) {
        var clampedCenterY = Math.max(spec.player.h / 2, spec.height - spec.player.h / 2);
        this.player.setY(clampedCenterY);
        this.player.setVelocityY(0);
        if (this.player.body && this.player.body.updateFromGameObject) {
          this.player.body.updateFromGameObject();
        }
        state.y = Math.round(clampedCenterY - spec.player.h / 2);
        if (!state.over) {
          // Caer al vacío resta vida, igual que un peligro o un enemigo.
          this.hurt(time, null, "fall");
          if (!state.over) setStatus(ui.respawn, "");
        }
      } else if (this.respawnAt && time > this.respawnAt) {
        this.respawnAt = 0;
        if (state.race) setStatus(raceNextLabel(state.race), "");
        else idleStatus();
      }
    }
  }

  /* La ventana es el tamaño del canvas; el mundo sigue siendo
   * spec.width × spec.height y la cámara lo recorre. */
  var viewW = spec.camera ? spec.camera.w : spec.width;
  var viewH = spec.camera ? spec.camera.h : spec.height;
  /* Los archivos media/ abiertos como file:// (ZIP y carpeta) no pueden
   * subirse a una textura WebGL: el navegador lanza SecurityError por
   * origen opaco y el video nunca se ve. Ahí se usa el renderer Canvas;
   * el HTML único con data: conserva WebGL. */
  var externalVideo = false;
  for (var mediaKey in media) {
    if (!Object.prototype.hasOwnProperty.call(media, mediaKey)) continue;
    var mediaEntry = media[mediaKey];
    if (mediaEntry && String(mediaEntry.src || "").slice(0, 6) === "media/") externalVideo = true;
  }
  var engineType = externalVideo && location.protocol === "file:" ? Phaser.CANVAS : Phaser.AUTO;
  var hasBgYoutube = (spec.youtubes || []).some(function (y) { return y.layer === "background"; });
  /* Fondo vivo: canvas propio debajo del lienzo de Phaser. Si CUALQUIER escena
   * lo declara, el juego arranca transparente; cada escena decide su cámara. */
  var hasBackdrop =
    !!(window.__TROPIKAL_GAME && window.__TROPIKAL_GAME.backdrop) || !!backdropSpecOf(spec);
  /* El fondo plano de la escena vive en #tk-bg-solid: el lienzo de Phaser es
   * transparente para que el clima trasero (#tk-fx-behind) se vea entre ambos. */
  /* Calidad resuelta ANTES de crear el juego: el fragmento de quality.ts se
   * mezcla en GameConfig (claves planas) y en render.maxLights. Phaser 4 no
   * admite «resolution» en GameConfig; no se inventa. */
  var qStart = tkQualityStart();
  var qConfig = {
    type: engineType,
    parent: "tk-stage",
    width: viewW,
    height: viewH,
    backgroundColor: "rgba(0,0,0,0)",
    transparent: true,
    banner: false,
    audio: { noAudio: true },
    physics: { default: "arcade", arcade: { gravity: { x: 0, y: TD ? 0 : spec.gravity }, debug: false } },
    scale: { mode: Phaser.Scale.RESIZE, autoCenter: Phaser.Scale.CENTER_BOTH },
    scene: PlayScene
  };
  Object.assign(qConfig, tkQualityPhaserConfig(qStart.caps));
  qConfig.render = qConfig.render || {};
  Object.assign(qConfig.render, { maxLights: qStart.caps.lightCap });
  /* El splash promocional no retrasa el motor: Phaser nace en cuanto el
   * runtime arranca y la capa de bienvenida sólo bloquea la entrada. */
  var phaserGame = new Phaser.Game(qConfig);
  tkQualityBindGame(phaserGame);
  /* Sonda de verificación (sólo con ?probe=1): estado observable de jugador,
   * enemigos (vida, barra, clip) y proyectiles (arte y giro). Sin el parámetro
   * no existe ni cuesta nada. */
  if (/[?&]probe=1(?:&|$)/.test(location.search)) {
    window.__exportQuality = function () {
      var panel = document.getElementById("tk-quality");
      return {
        level: qChoice,
        resolved: qResolved,
        caps: qCaps,
        storage: qStorage ? qStorage.kind : "memory",
        antialias: qApplied.antialias,
        fpsLimit: qApplied.fpsLimit,
        hints: qHints,
        applied: {
          antialias: qApplied.antialias,
          pixelArt: qApplied.pixelArt,
          roundPixels: qApplied.roundPixels,
          fpsTarget: qApplied.fpsTarget,
          fpsLimit: qApplied.fpsLimit,
          maxLights: qApplied.maxLights,
          loopFpsLimit: phaserGame && phaserGame.loop ? phaserGame.loop.fpsLimit : null,
          loopTargetFps: phaserGame && phaserGame.loop ? phaserGame.loop.targetFps : null
        },
        restartRequired: qRestartRequired,
        paused: state.paused === true,
        panelVisible: !!(panel && !panel.hidden)
      };
    };
    window.__exportSetPaused = function (value) {
      tkQualitySetPaused(value === true);
      return state.paused === true;
    };
    window.__exportProbe = function () {
      var scene = phaserGame && phaserGame.scene && phaserGame.scene.getScenes(true)[0];
      if (!scene || !scene.player) return null;
      var enemies = [];
      for (var i = 0; i < scene.enemyItems.length; i++) {
        var e = scene.enemyItems[i];
        if (e.gone) continue;
        enemies.push({
          id: e.id,
          hp: e.hp,
          maxHp: e.maxHp,
          showHealthBar: e.showHealthBar !== false,
          attackTimer: e.attackTimer || 0,
          clip: e.clip || null,
          depth: e.sprite ? e.sprite.depth : null,
          ysort: e.ysort === true,
          barVisible: !!(e.hpBar && e.hpBar.bg && e.hpBar.bg.active && e.hpBar.bg.visible),
          emitterId: e.emitterId || ""
        });
      }
      var emitters = [];
      if (scene.emitterItems) {
        for (var emi = 0; emi < scene.emitterItems.length; emi++) {
          var emitterState = scene.emitterItems[emi];
          emitters.push({
            id: emitterState.spec.id,
            kind: emitterState.spec.kind,
            spawned: emitterState.spawned,
            nextAt: emitterState.nextAt,
            maxAlive: emitterState.spec.maxAlive
          });
        }
      }
      var projectiles = [];
      for (var j = 0; j < atkState.projectiles.length; j++) {
        var shot = atkState.projectiles[j];
        var sprite = scene.bulletSprites[shot.id];
        projectiles.push({
          x: shot.x,
          y: shot.y,
          vx: shot.vx || 0,
          vy: shot.vy || 0,
          art: sprite && sprite.__tkArt ? sprite.__tkArt : null,
          rotation: sprite && sprite.__tkArt ? sprite.rotation : 0
        });
      }
      /* Cuerdas (bajo ?probe=1): golpes pedidos, golpes restantes y si ya
       * está cortada, para verificar el corte sin adivinar por el dibujo. */
      var ropes = [];
      for (var rp = 0; rp < (scene.ropeItems || []).length; rp += 1) {
        var ropeProbe = scene.ropeItems[rp];
        var ropeCut = scene.ropeCutStates ? scene.ropeCutStates[ropeProbe.id] : null;
        ropes.push({
          id: ropeProbe.id,
          cuts: ropeProbe.spec ? ropeProbe.spec.cuts : 1,
          cut: !!(ropeCut && ropeCut.cut),
          canCut: !!(ropeProbe.spec && ropeProbe.spec.cut),
          left: ropeCut ? ropeCut.left : null,
          u: ropeCut && ropeCut.cut ? ropeCut.u : null
        });
      }
      return {
        player: {
          x: scene.player.x,
          y: scene.player.y,
          vy: scene.player.body ? scene.player.body.velocity.y : 0,
          clip: state.anim,
          attackTimer: scene.playerAttackTimer || 0,
          jumpSpeed: spec.player.jumpSpeed || 1,
          bindings: spec.player.input && spec.player.input.bindings ? spec.player.input.bindings : null,
          depth: scene.player.depth,
          ysort: spec.ysort === true
        },
        enemies: enemies,
        emitters: emitters,
        projectiles: projectiles,
        ropes: ropes,
        /* Modelo de eventos: registro acotado de sucesos y banderas vivas
         * para que la sonda vea la cascada sin adivinar por el DOM. */
        events: state.ruleEvents ? state.ruleEvents.slice() : [],
        flags: state.flags ? Object.assign({}, state.flags) : {},
        /* Modo isométrico: celda viva, último bloqueo/peligro y geometría de la
         * rejilla, para verificar celdas, sólidos y hazard sin adivinar. */
        iso: ISO
          ? {
              cell: scene.isoCell ? { x: scene.isoCell.x, y: scene.isoCell.y } : null,
              timer: scene.isoTimer || 0,
              step: ISO.step,
              spawn: ISO.spawn,
              blocked: scene.isoLastBlocked === true,
              hazard: scene.isoLastHazard === true,
              solid: scene.isoCell ? tkIsoSolid(ISO, scene.isoCell.x, scene.isoCell.y) : false,
              size: { width: ISO.width, height: ISO.height },
              state: {
                x: Math.round(scene.player.x - spec.player.w / 2),
                y: Math.round(scene.player.y - spec.player.h / 2)
              }
            }
          : null
      };
    };
  }
})();
// 402 班匿名靜默分流與 Click-to-Play 自然語音播報協定 (v1)
window.UnexpectedSupport = (function () {
  const DEFAULT_SUPPORT_TOKENS = ["29ed3f137502a0b9"];
  const SUPPORT_STORAGE_KEY = "chaohe_support_tokens_v1";
  const SUPPORT_MEMO_KEY = "chaohe_support_roster_memo_v1";

  let remoteSupportTokens = null;
  let supportRosterLoaded = false;
  let isSupportMode = false;
  let activeBtn = null;
  let audioEl = null;
  let playSeq = 0;

  function canonicalSupportClass(cls) {
    const cleaned = String(cls || "").trim().replace(/[^0-9a-zA-Z]/g, "");
    return cleaned === "42" ? "402" : cleaned;
  }

  function supportSeatToken(cls, seat) {
    const c = canonicalSupportClass(cls);
    const s = Number(seat);
    if (!c || !Number.isFinite(s) || s <= 0) return "";
    const str = `chaohe-support-v1:${c}:${s}`;
    let h1 = 0x811c9dc5;
    let h2 = 0x050c5d1f;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 0x01000193);
      h2 = Math.imul(h2 ^ ch, 0x85ebca6b);
    }
    return ((h1 >>> 0).toString(16).padStart(8, "0")) + ((h2 >>> 0).toString(16).padStart(8, "0"));
  }

  function getUrlSupportParam() {
    try {
      const p = new URLSearchParams(window.location.search).get("s");
      return p ? p.trim().toLowerCase() : "";
    } catch {
      return "";
    }
  }

  function loadLocalSupportTokens() {
    try {
      const raw = localStorage.getItem(SUPPORT_STORAGE_KEY);
      if (raw === null) return null;
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr.map((t) => String(t || "").trim().toLowerCase()).filter(Boolean) : [];
    } catch {
      return null;
    }
  }

  async function loadSupportRoster(force = false) {
    if (supportRosterLoaded && !force) return remoteSupportTokens;
    supportRosterLoaded = true;
    const cfg = window.UNEXPECTED_CONFIG || {};
    const apiKey = cfg.SUPABASE_ANON_KEY || cfg.SUPABASE_PUBLISHABLE_KEY;
    if (!cfg.SUPABASE_URL || !apiKey) {
      remoteSupportTokens = null;
      return null;
    }
    try {
      const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), 3200) : null;
      const res = await fetch(`${cfg.SUPABASE_URL}/rest/v1/support_roster?select=token`, {
        method: "GET",
        headers: {
          apikey: apiKey,
          Authorization: `Bearer ${apiKey}`
        },
        ...(controller ? { signal: controller.signal } : {})
      });
      if (timer) clearTimeout(timer);
      if (res.ok) {
        const rows = await res.json();
        if (Array.isArray(rows)) {
          remoteSupportTokens = rows.map((r) => String((r && r.token) || "").trim().toLowerCase()).filter(Boolean);
          return remoteSupportTokens;
        }
      }
    } catch {
      // 尚未建立雲端表或離線時靜默降級
    }
    remoteSupportTokens = null;
    return null;
  }

  function getEffectiveSupportTokenSet() {
    const merged = new Set(DEFAULT_SUPPORT_TOKENS.map((t) => String(t).trim().toLowerCase()).filter(Boolean));
    if (Array.isArray(remoteSupportTokens)) {
      remoteSupportTokens.forEach((t) => merged.add(t));
    }
    const localTokens = loadLocalSupportTokens();
    if (Array.isArray(localTokens)) {
      localTokens.forEach((t) => merged.add(t));
    }
    return merged;
  }

  function checkIsSupportStudent(cls, seat) {
    const urlParam = getUrlSupportParam();
    if (urlParam === "preview") return true;
    const token = supportSeatToken(cls, seat);
    if (!token) return false;
    if (urlParam && urlParam === token) return true;
    return getEffectiveSupportTokenSet().has(token);
  }

  function setSupportMode(active) {
    isSupportMode = Boolean(active);
    if (typeof document !== "undefined" && document.body) {
      document.body.classList.toggle("sup-active", isSupportMode);
    }
    return isSupportMode;
  }

  function getMode() {
    return isSupportMode;
  }

  function clearBtnState() {
    if (activeBtn) {
      activeBtn.classList.remove("speaking");
      activeBtn = null;
    }
  }

  function stopAudio() {
    playSeq++;
    clearBtnState();
    if (audioEl) {
      try {
        audioEl.onended = null;
        audioEl.onerror = null;
        audioEl.pause();
        audioEl.currentTime = 0;
      } catch {}
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
  }

  function cleanTextForFallbackSpeech(text) {
    return String(text || "")
      .replace(/\*\*/g, "")
      .replace(/<[^>]+>/g, " ")
      .replace(/（　）/g, "空格")
      .replace(/＿＿+/g, "空格")
      .replace(/[【】「」『』]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function speakFallback(text, btnEl, seq) {
    if (seq !== playSeq) return;
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      clearBtnState();
      return;
    }
    const cleaned = cleanTextForFallbackSpeech(text);
    if (!cleaned) {
      clearBtnState();
      return;
    }
    try {
      const utter = new SpeechSynthesisUtterance(cleaned);
      utter.lang = "zh-TW";
      utter.rate = 0.92;
      const voices = window.speechSynthesis.getVoices() || [];
      const zh =
        voices.find((v) => /^zh[-_]TW$/i.test(v.lang) && /hsiaochen|meijia|yating|google|台灣|國語/i.test(v.name)) ||
        voices.find((v) => /^zh[-_]TW$/i.test(v.lang)) ||
        voices.find((v) => /^zh/i.test(v.lang));
      if (zh) utter.voice = zh;
      utter.onend = () => {
        if (seq === playSeq) clearBtnState();
      };
      utter.onerror = () => {
        if (seq === playSeq) clearBtnState();
      };
      if (btnEl) {
        activeBtn = btnEl;
        btnEl.classList.add("speaking");
      }
      window.speechSynthesis.speak(utter);
    } catch {
      clearBtnState();
    }
  }

  // Click-to-Play：點同鈕停止，點他鈕切換；靜態 MP3 優先，缺漏才靜默退回 speechSynthesis
  function playAudio(audioId, fallbackText, btnEl) {
    const wasSameActive = btnEl && activeBtn === btnEl && btnEl.classList.contains("speaking");
    stopAudio();
    if (wasSameActive) return;

    const seq = playSeq;
    const cfg = window.UNEXPECTED_CONFIG || {};
    const baseDir = cfg.AUDIO_DIR || "assets/audio/";
    if (!audioEl && typeof Audio !== "undefined") {
      audioEl = new Audio();
      audioEl.preload = "none";
    }

    if (btnEl) {
      activeBtn = btnEl;
      btnEl.classList.add("speaking");
    }

    if (audioEl && audioId) {
      audioEl.src = `${baseDir}${audioId}.mp3`;
      audioEl.onended = () => {
        if (seq === playSeq) clearBtnState();
      };
      audioEl.onerror = () => {
        if (seq === playSeq) speakFallback(fallbackText, btnEl, seq);
      };
      const p = audioEl.play();
      if (p && typeof p.catch === "function") {
        p.catch(() => {
          if (seq === playSeq) speakFallback(fallbackText, btnEl, seq);
        });
      }
      return;
    }

    speakFallback(fallbackText, btnEl, seq);
  }

  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("beforeunload", stopAudio);
  }

  return {
    DEFAULT_SUPPORT_TOKENS,
    SUPPORT_STORAGE_KEY,
    SUPPORT_MEMO_KEY,
    canonicalSupportClass,
    supportSeatToken,
    getUrlSupportParam,
    loadSupportRoster,
    checkIsSupportStudent,
    setSupportMode,
    getMode,
    playAudio,
    stopAudio
  };
})();

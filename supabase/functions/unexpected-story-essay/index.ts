import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface CheckItem {
  id: string;
  label: string;
  passed: boolean;
  tip: string;
}

interface RuleReport {
  score: number;
  total: number;
  charCount: number;
  twistCharCount: number;
  summary: string;
  checks: CheckItem[];
  punctIssues: string[];
  copyWarnings?: string[];
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}

function getSecretKey(): string {
  const secretJson = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (secretJson) {
    try {
      const parsed = JSON.parse(secretJson);
      if (parsed?.default) return String(parsed.default);
    } catch {}
  }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
}

function getAllowedClientKeys(): string[] {
  const keys: string[] = [];
  const pubJson = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
  if (pubJson) {
    try {
      const parsed = JSON.parse(pubJson);
      Object.values(parsed).forEach((v) => {
        if (typeof v === "string" && v) keys.push(v);
      });
    } catch {}
  }
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  if (anon) keys.push(anon);
  keys.push("sb_publishable_4_8Lj3idSkZ0z74V4AIpRA_qqyEicMd");
  return keys;
}

function isAuthorizedClient(req: Request): boolean {
  const allowed = getAllowedClientKeys();
  const apiKey = req.headers.get("apikey") ?? "";
  const authHeader = req.headers.get("authorization") ?? "";
  const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  return allowed.includes(apiKey) || (bearer !== "" && allowed.includes(bearer));
}

function getGeminiKeys(): string[] {
  const raw = Deno.env.get("GEMINI_API_KEY") ?? Deno.env.get("GEMINI_API_KEYS") ?? "";
  return raw.split(",").map((s) => s.trim()).filter(Boolean);
}

const FAKE_TWIST_WORDS = ["蛋糕", "糖果", "餅乾", "巧克力", "請吃", "請客", "買禮物", "送禮物", "禮物", "紅包", "給錢", "買東西"];
const ALL_PHYSICAL_KEYWORDS = [
  "高大", "龐大", "體型", "大隻", "大個頭", "巨大", "身軀", "寬大", "體重", "好重", "很重", "超重", "沉重", "重重",
  "力氣", "大力", "用力", "使勁", "長鼻", "鼻子", "吸", "噴", "灑", "水柱", "澆", "甩", "揮", "怒吼", "吼",
  "踩穩", "穩穩", "推", "頂", "搬", "抬", "扛", "擋住", "擋在", "保護", "遮", "撐", "橋", "背上", "載", "拉", "勾", "捲", "撞", "厚實", "穩重"
];
const POWERS_META: Record<string, { shortName: string; label: string; actionHint: string; keywords: string[] }> = {
  size: {
    shortName: "龐大體型",
    label: "體型龐大（原本被兔子嫌太大）",
    actionHint: "寫出小象怎麼張開高大身軀擋住危險、用力跺腳、大聲怒吼或走進水裡當大橋樑！",
    keywords: ["高大", "龐大", "體型", "身軀", "大隻", "巨大", "寬大", "擋住", "擋在", "保護", "遮", "撐", "橋", "背上", "載", "跺腳", "怒吼", "吼", "趕"],
  },
  weight: {
    shortName: "體重與大力氣",
    label: "體重很重、力氣超大（原本被青蛙嫌太重）",
    actionHint: "寫出小象怎麼穩穩踩住地面、用厚實身體和超大力量頂開或推開障礙物！",
    keywords: ["體重", "好重", "很重", "超重", "沉重", "重重", "厚實", "穩重", "力氣", "大力", "用力", "使勁", "推", "頂", "搬", "抬", "撞", "扛", "踩穩", "穩穩"],
  },
  trunk: {
    shortName: "長長的鼻子",
    label: "長長的鼻子（原本覺得不夠靈巧）",
    actionHint: "寫出小象怎麼用長鼻子吸滿水噴滅大火、甩動長鼻趕跑壞蛋，或把大家拉過來、勾下高處東西！",
    keywords: ["長鼻", "鼻子", "吸", "噴", "灑", "水柱", "澆", "甩", "捲", "拉", "撈", "勾", "揮"],
  },
};

function hasDuplicateOrWeirdPunct(s: string): boolean {
  const str = String(s || "");
  if (/[°]/.test(str)) return true;
  const normalized = str
    .replace(/——/g, "X")
    .replace(/……/g, "X")
    .replace(/(^|[^，,。.？?！!：:；;、])：[「『]/g, "$1X")
    .replace(/(^|[^，,。.？?！!：:；;、])[。？！，][」』]/g, "$1X")
    .replace(/[。？！][」』][，。]/g, "X")
    .replace(/[！？]X/g, "X");
  return /[，,。.？?！!：:；;、]{2,}/.test(normalized);
}

function evaluateDraftServer(draft: Record<string, any>, assembled: string, isSupport: boolean): RuleReport {
  const titleClean = String(draft?.title || "").replace(/[《》\s　]/g, "");
  const p1 = String(draft?.p1 || "").trim();
  const p2_rabbit = String(draft?.p2_rabbit || "").trim();
  const p2_monkey = String(draft?.p2_monkey || "").trim();
  const p2_frog = String(draft?.p2_frog || "").trim();
  const p2_orig = String(draft?.p2_orig || "").trim();
  const p2 = String(draft?.p2 || [p2_rabbit, p2_monkey, p2_frog, p2_orig].filter(Boolean).join("\n")).trim();
  const p3 = String(draft?.p3 || "").trim();
  const p4 = String(draft?.p4 || "").trim();
  const bodyAll = [p1, p2, p3, p4].filter(Boolean).join("\n") || String(assembled || "").replace(/^[^\n]+\n\n/, "");
  const bodyChars = bodyAll.replace(/\s+/g, "").length;
  const punctIssues: string[] = [];

  const titlePassed = titleClean.length >= 2;
  const p1Passed = p1.replace(/\s+/g, "").length >= (isSupport ? 10 : 20);
  const p2Len = p2.replace(/\s+/g, "").length;
  const minEachBox = isSupport ? 5 : 8;
  const missingBoxes = [];
  if (p2_rabbit || p2_monkey || p2_frog) {
    if (p2_rabbit.replace(/\s+/g, "").length < minEachBox) missingBoxes.push("兔子");
    if (p2_monkey.replace(/\s+/g, "").length < minEachBox) missingBoxes.push("猴子");
    if (p2_frog.replace(/\s+/g, "").length < minEachBox) missingBoxes.push("青蛙");
  } else if (["兔", "猴", "蛙"].filter((a) => p2.includes(a)).length < 2) {
    missingBoxes.push("動物經過");
  }
  const p2Passed = missingBoxes.length === 0 && p2Len >= (isSupport ? 25 : 50);

  const dialogZone = [p2, p3, p4].filter(Boolean).join("\n") || bodyAll;
  const quoteCount = (dialogZone.match(/「[^」]{2,}」/g) || []).length;
  const plainSay = (dialogZone.match(/(?:對牠說|對小象說|對大家說|[，。]說：)/g) || []).length;
  const hasVivid = /(喊|叫|嚷|笑著|微笑|開心的|得意|嘟|搖頭|搖搖頭|撇|嘀咕|問道|笑著問|大聲問|發抖地問|嘆|拍手|歡呼|怒吼|大叫|哀求|保證|抓著|縮回|跳上|倒掛|揮手|擺手)/.test(dialogZone);
  const dialogPassed = quoteCount >= (isSupport ? 1 : 2) && (isSupport || plainSay < 3 || hasVivid);

  const p3Len = p3.replace(/\s+/g, "").length;
  const powerId = String(draft?.powerId || "");
  const powerMeta = POWERS_META[powerId];
  const powerKeywords = powerMeta ? powerMeta.keywords : ALL_PHYSICAL_KEYWORDS;
  const hasSelectedPower = p3Len > 0 && powerKeywords.some((kw) => p3.includes(kw));
  const hasFake = FAKE_TWIST_WORDS.some((fw) => p3.includes(fw));
  const powerPassed = Boolean(powerId) && hasSelectedPower && !(hasFake && !hasSelectedPower);
  const twistPassed = p3Len >= (isSupport ? 22 : 55);

  const p4Core = p4.replace(/^經過這件事[，,]?/, "").trim();
  const completePassed = p4Core.replace(/\s+/g, "").length >= (isSupport ? 8 : 18) && bodyChars >= (isSupport ? 80 : 180);

  const hasHalf = /[,:?!.]/.test(bodyAll.replace(/https?:\/\/\S+/g, "").replace(/\d+\.\d+/g, ""));
  const hasDup = hasDuplicateOrWeirdPunct(bodyAll);
  const openCount = (bodyAll.match(/「/g) || []).length;
  const closeCount = (bodyAll.match(/」/g) || []).length;
  const seqHits = ["首先", "先", "接著", "最後", "後來", "於是"].filter((w) => bodyAll.includes(w)).length;
  const hasBudan = bodyAll.includes("不但") && bodyAll.includes("反而");
  const punctPatternPassed = !hasHalf && !hasDup && openCount === closeCount && seqHits >= 2 && (isSupport || hasBudan);
  if (hasHalf || hasDup || openCount !== closeCount) punctIssues.push("請檢查全形標點、重複符號與成對引號「」");

  const checks: CheckItem[] = [
    { id: "title", label: "1. 故事題目", passed: titlePassed, tip: titlePassed ? "題目清楚" : "請補上故事題目" },
    { id: "p1", label: "2. 第 1 段｜背景與起因", passed: p1Passed, tip: p1Passed ? "背景與起因完整" : "寫出小象平常的生活與想交朋友的原因" },
    { id: "p2_reject", label: "3. 第 2 段｜經過（三次被拒）", passed: p2Passed, tip: p2Passed ? "三次被拒皆完整" : "寫出兔、猴、蛙為什麼拒絕小象與原本結果" },
    { id: "dialogue_vivid", label: "4. 對話表情與動作", passed: dialogPassed, tip: dialogPassed ? "對話生動" : "加上表情動作並換成喊、嚷等動詞" },
    {
      id: "power_match",
      label: "5. 轉折核心｜緊扣所選優點",
      passed: powerPassed,
      tip: powerPassed
        ? "緊扣所選身體優點"
        : powerMeta
          ? `還沒寫到選的「${powerMeta.shortName}」：${powerMeta.actionHint}`
          : "先選出小象的身體優點並寫進第 3 段轉折",
    },
    { id: "twist_rich", label: "6. 第 3 段｜轉折過程充實", passed: twistPassed, tip: twistPassed ? "轉折情節充實" : "補齊危機出現、出手與解除過程" },
    { id: "p4_complete", label: "7. 第 4 段｜轉折的結果與篇幅", passed: completePassed, tip: completePassed ? "故事首尾完整" : "補齊改觀結局、感謝對話與總篇幅" },
    { id: "punct_pattern", label: "8. 標點、連接詞與第 12 課句型", passed: punctPatternPassed, tip: punctPatternPassed ? "標點與句型完整" : "檢查全形標點、引號、順序詞與「不但…反而…」" },
  ];
  const score = checks.filter((c) => c.passed).length;
  return {
    score,
    total: 8,
    charCount: bodyChars,
    twistCharCount: p3Len,
    summary: `目前通過 ${score}/8 項檢核（正文 ${bodyChars} 字）`,
    checks,
    punctIssues,
  };
}

function buildRuleFallbackFeedback(draft: Record<string, any>, report: RuleReport, reason: "no_key" | "rate_limited" | "error"): string {
  const passed = report.checks.filter((c) => c.passed);
  const missed = report.checks.filter((c) => !c.passed);
  const lines: string[] = [];
  lines.push(`**🌟 做得很棒的地方**：${passed.length > 0 ? `你的《${String(draft?.title || "意想不到的故事")}》已通過 ${report.score}/8 項寫作檢查（正文 ${report.charCount} 字）！` : "你已經踏出寫故事的第一步囉！"}`);
  lines.push("");
  lines.push("**🔍 錯別字與標點小偵探**：");
  if (missed.length === 0) {
    lines.push("- 8 項結構與標點檢查全部過關囉！再唸一遍檢查「牠／他」「的／得／地」「再／在」就能完成。");
  } else {
    missed.slice(0, 5).forEach((m) => lines.push(`- **${m.label}**：${m.tip}`));
  }
  lines.push("");
  lines.push("**🧭 秉辰師的引導提問**：");
  lines.push("- 小象在轉折出手救大家時，做了哪兩個具體動作？當時大喊了哪一句話？");
  lines.push("- 最後大家感謝小象時，有沒有呼應一開始被嫌棄的那個身體特點？");
  lines.push("");
  if (reason === "rate_limited") {
    lines.push("⏳ *目前全班同時批改人數較多，AI 引導細批與升級範例排隊中；先修修看上面的建議，等 5～10 秒再按一次即可！*");
  } else if (reason === "no_key") {
    lines.push("💡 *（目前為規則即時檢核；設定 `GEMINI_API_KEY` 後即自動開啟 AI 錯字細批與專屬升級示範文章。）*");
  } else {
    lines.push("💡 *（暫時改採規則即時檢核，稍後再試一次即可重新產生 AI 專屬示範文章。）*");
  }
  return lines.join("\n");
}

async function callGeminiFeedback(
  seat: number,
  draft: Record<string, any>,
  assembledText: string,
  report: RuleReport,
  isSupport: boolean
): Promise<{ text: string | null; status: "ok" | "no_key" | "rate_limited" | "error"; modelUsed?: string }> {
  const keys = getGeminiKeys();
  if (!keys.length) return { text: null, status: "no_key" };

  const powerId = String(draft?.powerId || "");
  const powerMeta = POWERS_META[powerId];
  const powerInfo = powerMeta ? `${powerMeta.label}（${powerMeta.actionHint}）` : "尚未選擇身體特色";

  const prompt = `你是國小四年級「秉辰師分身」，請以溫暖鼓勵、具體且小四生看得懂的語氣（繁體中文台灣用語），批改學生寫的國語四上第十二課《說一則意想不到的故事》故事作文。
${isSupport ? "※ 注意：這位學生適合句型簡短、口吻更溫柔具體、拆步清楚的指引，示範文章也控制在 150～200 字以內。" : "※ 請完整給出具體指導與約 260～360 字的完整四段升級示範。"}

【學生設定的條件】
- 轉折版本：${String(draft?.twistVersion || "A")}
- 學生選擇「要把哪個缺點變成優點」：${powerInfo}

【系統 8 項規則檢核結果（${report.score}/8）】
${report.checks.map((c) => `- ${c.label}：${c.passed ? "過關" : `待補強（${c.tip}）`}`).join("\n")}

【學生目前撰寫的故事全文】
${assembledText}

【批改必查重點】
1. 故事結構：有無交代「背景起因 ➜ 兔、猴、蛙三次被拒與原本結果 ➜ 轉折（危機出現→用所選優點出手→解除） ➜ 轉折後改觀與感謝」。
2. 扣緊優點：是否真的用到了學生選的「${powerMeta ? powerMeta.shortName : "身體優點"}」，沒有變成請吃蛋糕等無關轉折。
3. 對話與標點：是否活用表情動作與「」對話，而非一直重複「對牠說」。
4. 國小四年級高頻錯別字檢查：特別留意 **牠／他／她**（動物用牠）、**的／得／地**（嚇得、急得用得；無聊的走用「的」或「地」）、**再／在**、**像／象**、**巨／具**，以及全形標點與「」引號成對。

【請嚴格依照下列格式輸出，且第 3 與第 4 段之間必須獨立放一行 ===UPGRADE_EXAMPLE=== 】
**🌟 做得很棒的地方**：（1～2 句具體讚美學生真正寫出的詞句、創意或對話）

**🔍 錯別字與標點小偵探**：
- （1～3 點：明確指出錯別字、標點錯誤、或是上面還沒過關項目怎麼補寫）

**🧭 秉辰師的引導提問**：
- （第 1 題：針對學生情節問 1 個能幫他擴寫畫面／動作／台詞的具體問題）
- （第 2 題：針對「把選的優點寫進轉折／呼應結局」給 1 個引導思考問題）

===UPGRADE_EXAMPLE===
**✨ 順著你的故事發想・升級示範文章**：
（絕對要沿用這位學生自己寫的角色名稱、他選的身體優點「${powerMeta ? powerMeta.shortName : "身體特色"}」以及他想寫的事件／結局方向去延伸，不可憑空換掉他的核心創意！寫成一篇完整 4 段、每段開頭空兩格全形空白「　　」、包含生動對話與第 12 課句型「不但……反而……」的順暢範例故事，${isSupport ? "約 150～200 字" : "約 260～360 字"}。）
💡 這是老師順著你的點子延伸的示範，挑 1～2 句喜歡的學起來，用自己的話改寫進故事裡吧！`;

  const configuredModel = (Deno.env.get("GEMINI_MODEL") || "").trim();
  const basePool = ["gemini-3.1-flash-lite", "gemini-2.5-flash", "gemini-3.6-flash"];
  const models = configuredModel ? [configuredModel, ...basePool.filter((m) => m !== configuredModel)] : basePool;
  const startKeyIdx = seat % keys.length;
  const startTimeMs = Date.now();
  const DEADLINE_MS = 22000;
  const skipModels = new Set<string>();
  let sawRateLimit = false;

  const tryCall = async (key: string, model: string): Promise<{ status: "ok" | "429" | "err"; text?: string }> => {
    if (skipModels.has(model) || Date.now() - startTimeMs >= DEADLINE_MS) return { status: "err" };
    try {
      const generationConfig: Record<string, unknown> = { temperature: 0.55, maxOutputTokens: 2048 };
      if (model.includes("2.5")) {
        generationConfig.maxOutputTokens = 1800;
        generationConfig.thinkingConfig = { thinkingBudget: 0 };
      } else if (model.includes("gemini-4") || model.includes("gemini-3")) {
        generationConfig.thinkingConfig = {
          thinkingLevel: model.includes("flash-lite") ? "minimal" : "low",
        };
      }
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-goog-api-key": key },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig }),
        signal: AbortSignal.timeout(12000),
      });
      if (res.status === 429) {
        sawRateLimit = true;
        return { status: "429" };
      }
      if (!res.ok) {
        if (res.status === 400 || res.status === 403 || res.status === 404) skipModels.add(model);
        return { status: "err" };
      }
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      return text ? { status: "ok", text } : { status: "err" };
    } catch {
      return { status: "err" };
    }
  };

  for (let offset = 0; offset < keys.length; offset++) {
    const key = keys[(startKeyIdx + offset) % keys.length];
    for (const model of models) {
      const res = await tryCall(key, model);
      if (res.status === "ok" && res.text) return { text: res.text, status: "ok", modelUsed: model };
    }
  }

  if (sawRateLimit && Date.now() - startTimeMs < DEADLINE_MS - 2000) {
    await new Promise((r) => setTimeout(r, 1200 + Math.floor(Math.random() * 800)));
    const retryKey = keys[(startKeyIdx + 1) % keys.length];
    for (const model of models) {
      const res = await tryCall(retryKey, model);
      if (res.status === "ok" && res.text) return { text: res.text, status: "ok", modelUsed: model };
    }
  }

  return { text: null, status: sawRateLimit ? "rate_limited" : "error" };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);
  if (!isAuthorizedClient(req)) return jsonResponse({ error: "Invalid API key" }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const secretKey = getSecretKey();
  if (!supabaseUrl || !secretKey) return jsonResponse({ error: "Server configuration missing" }, 500);

  const supabaseAdmin = createClient(supabaseUrl, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const body = await req.json();
    const action = String(body?.action ?? "");

    if (action === "load") {
      const seat = Number(body?.seat);
      if (!Number.isInteger(seat) || seat < 1 || seat > 29) return jsonResponse({ error: "Invalid seat" }, 400);
      const { data, error } = await supabaseAdmin
        .from("unexpected_stories")
        .select("*")
        .eq("seat", seat)
        .maybeSingle();
      if (error) return jsonResponse({ error: error.message }, 500);
      return jsonResponse(data ?? { seat, draft: {} });
    }

    if (action === "save" || action === "grade") {
      const seat = Number(body?.seat);
      if (!Number.isInteger(seat) || seat < 1 || seat > 29) return jsonResponse({ error: "Invalid seat" }, 400);
      const draft = body?.draft ?? {};
      const isSupport = Boolean(body?.is_support);
      const assembled = String(body?.assembled_text ?? "");
      const report = evaluateDraftServer(draft, assembled, isSupport);

      let feedbackText = "";
      let aiStatus = "skipped";
      let modelUsed = "";
      if (action === "grade") {
        const aiRes = await callGeminiFeedback(seat, draft, assembled, report, isSupport);
        aiStatus = aiRes.status;
        modelUsed = aiRes.modelUsed || "";
        feedbackText = aiRes.text ?? buildRuleFallbackFeedback(draft, report, aiRes.status === "ok" ? "error" : aiRes.status);
      }

      const upsertPayload: Record<string, unknown> = {
        seat,
        twist_version: String(draft?.twistVersion || "A"),
        title: String(draft?.title || ""),
        is_support: isSupport,
        draft,
        assembled_text: assembled,
        rule_report: report,
      };
      if (feedbackText) upsertPayload.feedback_text = feedbackText;

      const { data: saved, error } = await supabaseAdmin
        .from("unexpected_stories")
        .upsert(upsertPayload, { onConflict: "seat" })
        .select("updated_at, feedback_text")
        .single();
      if (error) {
        if (action === "grade") {
          console.warn("DB upsert skipped/failed during grade:", error.message);
          return jsonResponse({
            status: "ok",
            db_saved: false,
            db_error: error.message,
            ai_status: aiStatus,
            model_used: modelUsed,
            rule_report: report,
            feedback_text: feedbackText,
            updated_at: null,
          });
        }
        return jsonResponse({ error: error.message }, 500);
      }
      return jsonResponse({
        status: "ok",
        db_saved: true,
        ai_status: aiStatus,
        model_used: modelUsed,
        rule_report: report,
        feedback_text: saved.feedback_text || feedbackText,
        updated_at: saved.updated_at,
      });
    }

    if (action === "teacher_list" || action === "teacher_clear") {
      const pw = String(body?.pw ?? "");
      if (!pw) return jsonResponse({ error: "unauthorized" }, 401);
      const { data: pwRow } = await supabaseAdmin.from("teacher_config").select("pw").eq("pw", pw).maybeSingle();
      if (!pwRow) return jsonResponse({ error: "unauthorized" }, 401);

      if (action === "teacher_clear") {
        const seat = Number(body?.seat);
        if (!Number.isInteger(seat) || seat < 1 || seat > 29) return jsonResponse({ error: "Invalid seat" }, 400);
        const { error } = await supabaseAdmin.from("unexpected_stories").delete().eq("seat", seat);
        if (error) return jsonResponse({ error: error.message }, 500);
        return jsonResponse({ status: "cleared", seat });
      }

      const { data: rows, error } = await supabaseAdmin.from("unexpected_stories").select("*").order("seat", { ascending: true });
      if (error) return jsonResponse({ error: error.message }, 500);
      const bySeat = new Map((rows ?? []).map((r) => [r.seat, r]));
      const students = Array.from({ length: 29 }, (_, idx) => {
        const seat = idx + 1;
        return bySeat.get(seat) ?? {
          seat,
          twist_version: "A",
          title: "",
          is_support: false,
          draft: {},
          assembled_text: "",
          feedback_text: "",
          rule_report: null,
          updated_at: null,
        };
      });
      return jsonResponse({ students, ai_configured: getGeminiKeys().length > 0 });
    }

    return jsonResponse({ error: "Unknown action" }, 400);
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : "Bad request" }, 400);
  }
});

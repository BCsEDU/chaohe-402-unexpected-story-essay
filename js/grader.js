// 《說一則意想不到的故事》學生自由段落寫作批改與成篇組裝引擎
window.UnexpectedStoryGrader = (function () {
  const FAKE_TWIST_WORDS = ["蛋糕", "糖果", "餅乾", "巧克力", "請吃", "請客", "買禮物", "送禮物", "禮物", "紅包", "給錢", "買東西"];
  const ALL_PHYSICAL_KEYWORDS = [
    "高大", "龐大", "體型", "大隻", "大個頭", "巨大", "身軀", "寬大", "體重", "好重", "很重", "超重", "沉重", "重重",
    "力氣", "大力", "用力", "使勁", "長鼻", "鼻子", "吸", "噴", "灑", "水柱", "澆", "甩", "揮", "怒吼", "吼",
    "踩", "踏", "跺腳", "推", "頂", "搬", "抬", "扛", "擋", "保護", "遮", "撐", "橋", "背上", "載", "拉", "勾", "捲", "撞"
  ];
  const VIVID_DIALOGUE_VERBS = /(喊|叫|嚷|笑著|微笑|開心的|得意|嘟|搖頭|搖搖頭|撇|嘀咕|問道|笑著問|大聲問|發抖的問|發抖地問|嘆|拍手|歡呼|怒吼|大叫|哀求|保證|抓著|縮回|跳上|倒掛|揮手|擺手)/;

  function cleanStr(s) {
    return String(s || "").trim();
  }

  function stripWhitespace(s) {
    return String(s || "").replace(/\s+/g, "");
  }

  function stripForCompare(s) {
    return String(s || "").replace(/[\s，,。.？?！!：:；;、「」『』（）()—…]/g, "");
  }

  function isNearCopy(studentText, refText) {
    const a = stripForCompare(studentText);
    const b = stripForCompare(refText);
    if (a.length < 18 || b.length < 18) return false;
    if (a === b || a.includes(b)) return true;
    const bigrams = (str) => {
      const map = new Map();
      for (let i = 0; i < str.length - 1; i++) {
        const g = str.slice(i, i + 2);
        map.set(g, (map.get(g) || 0) + 1);
      }
      return map;
    };
    const ma = bigrams(a);
    const mb = bigrams(b);
    let hit = 0;
    for (const [g, ca] of ma.entries()) {
      const cb = mb.get(g) || 0;
      hit += Math.min(ca, cb);
    }
    const denom = (a.length - 1) + (b.length - 1);
    return denom > 0 && (2 * hit) / denom >= 0.85;
  }

  function hasHalfWidthPunct(str) {
    const cleaned = String(str || "")
      .replace(/https?:\/\/\S+/g, "")
      .replace(/\d+\.\d+/g, "");
    return /[,:?!.]/.test(cleaned);
  }

  function hasDuplicateOrWeirdPunct(str) {
    const s = String(str || "");
    if (/[°]/.test(s)) return true;
    const normalized = s
      .replace(/——/g, "X")
      .replace(/……/g, "X")
      .replace(/(^|[^，,。.？?！!：:；;、])：[「『]/g, "$1X")
      .replace(/(^|[^，,。.？?！!：:；;、])[。？！，][」』]/g, "$1X")
      .replace(/[。？！][」』][，。]/g, "X")
      .replace(/[！？]X/g, "X");
    return /[，,。.？?！!：:；;、]{2,}/.test(normalized);
  }

  function countQuotePairs(str) {
    let open = 0;
    let close = 0;
    let balanced = true;
    for (const ch of String(str || "")) {
      if (ch === "「") {
        open++;
      } else if (ch === "」") {
        close++;
        if (close > open) balanced = false;
      }
    }
    return { open, close, balanced: balanced && open === close };
  }

  // 相容舊版與分格段落結構
  function normalizeDraft(rawDraft) {
    const d = rawDraft && typeof rawDraft === "object" ? rawDraft : {};
    let p1 = cleanStr(d.p1);
    let p2_rabbit = cleanStr(d.p2_rabbit);
    let p2_monkey = cleanStr(d.p2_monkey);
    let p2_frog = cleanStr(d.p2_frog);
    let p2_orig = cleanStr(d.p2_orig);
    let p2 = cleanStr(d.p2);
    let p3 = cleanStr(d.p3);
    let p4 = cleanStr(d.p4);

    if (!p1 && (d.bg || d.cause)) {
      p1 = [cleanStr(d.bg), cleanStr(d.cause)].filter(Boolean).join("");
    }
    if (!p2_rabbit && !p2_monkey && !p2_frog && !p2_orig) {
      if (d.rejections) {
        const rejs = (window.UNEXPECTED_CONFIG && window.UNEXPECTED_CONFIG.P2_HELP && window.UNEXPECTED_CONFIG.P2_HELP.animals) || [];
        const keys = ["rabbit", "monkey", "frog"];
        const built = keys.map((key, idx) => {
          const a = rejs[idx];
          const r = d.rejections[key];
          if (!a || !r || !cleanStr(r.unable)) return "";
          const verb = cleanStr(r.verb) || "說";
          const act = cleanStr(r.action);
          const spk = act ? `${a.name}${act}${verb}` : `${a.name}對牠${verb}`;
          return `${a.connector}小象遇到了${a.name}。${spk}：「你的${a.reason}，無法${cleanStr(r.unable)}。${cleanStr(r.tail)}」`;
        });
        p2_rabbit = built[0] || "";
        p2_monkey = built[1] || "";
        p2_frog = built[2] || "";
        p2_orig = cleanStr(d.origOutcome);
      } else if (p2) {
        const lines = p2.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        lines.forEach((line) => {
          if (!p2_rabbit && line.includes("兔")) p2_rabbit = line;
          else if (!p2_monkey && line.includes("猴")) p2_monkey = line;
          else if (!p2_frog && line.includes("蛙")) p2_frog = line;
          else if (!p2_orig) p2_orig = line;
          else p2_orig += line;
        });
      }
    }

    const joinedP2 = [p2_rabbit, p2_monkey, p2_frog, p2_orig].filter(Boolean).join("\n");
    if (joinedP2) p2 = joinedP2;

    if (!p3 && (d.twistStep1 || d.twistStep2 || d.twistStep3)) {
      p3 = [cleanStr(d.twistStep1), cleanStr(d.l12Bridge), cleanStr(d.twistStep2), cleanStr(d.twistStep3)].filter(Boolean).join("");
    }
    if (!p4 && d.ending) {
      p4 = cleanStr(d.ending);
    }

    return {
      title: cleanStr(d.title),
      twistVersion: ["A", "B", "C", "D", "E"].includes(d.twistVersion) ? d.twistVersion : "A",
      powerId: ["size", "weight", "trunk"].includes(d.powerId) ? d.powerId : "",
      p1,
      p2_rabbit,
      p2_monkey,
      p2_frog,
      p2_orig,
      p2,
      p3,
      p4
    };
  }

  function indentLines(text) {
    const lines = String(text || "")
      .split(/\r?\n/)
      .map((l) => l.trim().replace(/^　+/, ""))
      .filter(Boolean);
    return lines.map((l) => `　　${l}`).join("\n");
  }

  function assembleParagraphs(rawDraft) {
    const d = normalizeDraft(rawDraft);
    return {
      title: d.title || "（尚未填寫故事題目）",
      paragraphs: [
        { key: "p1", label: "第 1 段｜背景與起因", text: d.p1 },
        { key: "p2", label: "第 2 段｜經過與原本結果", text: d.p2 },
        { key: "p3", label: "第 3 段｜轉折", text: d.p3 },
        { key: "p4", label: "第 4 段｜轉折的結果", text: d.p4 }
      ]
    };
  }

  function assembleFullStory(rawDraft, withTitle = true) {
    const res = assembleParagraphs(rawDraft);
    const body = res.paragraphs
      .map((p) => indentLines(p.text))
      .filter(Boolean)
      .join("\n");
    if (!withTitle) return body;
    return `${res.title}\n\n${body}`;
  }

  function hasSelectedPowerApplied(p3Text, powerId) {
    const text = cleanStr(p3Text);
    if (!text) return false;
    const powers = (window.UNEXPECTED_CONFIG && window.UNEXPECTED_CONFIG.POWERS) || [];
    const selectedPower = powers.find((p) => p.id === powerId);
    const kws = selectedPower && Array.isArray(selectedPower.semanticKeywords)
      ? selectedPower.semanticKeywords
      : ALL_PHYSICAL_KEYWORDS;
    return kws.some((kw) => text.includes(kw));
  }

  function grade(rawDraft, opts = {}) {
    const isSupport = Boolean(opts.isSupport);
    const d = normalizeDraft(rawDraft);
    const powers = (window.UNEXPECTED_CONFIG && window.UNEXPECTED_CONFIG.POWERS) || [];
    const bodyAll = [d.p1, d.p2, d.p3, d.p4].filter(Boolean).join("\n");
    const bodyChars = stripWhitespace(bodyAll).length;
    const punctIssues = [];

    // 1. 故事題目
    const titleClean = d.title.replace(/[《》\s　]/g, "");
    const titlePassed = titleClean.length >= 2;
    const titleTip = titlePassed
      ? `題目《${titleClean}》清楚吸睛！`
      : "第 2 頁還沒幫故事取題目喔！想一個題目能讓讀者更期待你的故事。";

    // 2. 第 1 段：背景與起因
    const p1Len = stripWhitespace(d.p1).length;
    const minP1 = isSupport ? 10 : 20;
    const p1Passed = p1Len >= minP1;
    const p1Tip = p1Passed
      ? "清楚交代了背景與小象想交朋友的原因。"
      : `第 1 段目前 ${p1Len} 字，記得寫出小象平常在哪裡做什麼，以及為什麼想找朋友（目標 ${minP1} 字以上）。`;

    // 3. 第 2 段：三隻動物分格被拒與原本結果
    const p2Len = stripWhitespace(d.p2).length;
    const minEachBox = isSupport ? 5 : 8;
    const missingBoxes = [];
    if (stripWhitespace(d.p2_rabbit).length < minEachBox) missingBoxes.push("兔子");
    if (stripWhitespace(d.p2_monkey).length < minEachBox) missingBoxes.push("猴子");
    if (stripWhitespace(d.p2_frog).length < minEachBox) missingBoxes.push("青蛙");
    const minP2 = isSupport ? 25 : 50;
    let p2Passed = false;
    let p2Tip = "";
    if (missingBoxes.length > 0) {
      p2Tip = `第 4 頁還有「${missingBoxes.join("、")}」這幾格還沒寫完整喔！每隻動物各寫 1～2 句對話。`;
    } else if (p2Len < minP2) {
      p2Tip = `第 2 段目前 ${p2Len} 字，再稍微補充三隻動物拒絕的理由或「原本結果」（目標 ${minP2} 字以上）。`;
    } else {
      p2Passed = true;
      p2Tip = "兔子、猴子、青蛙三格與原本結果都有寫清楚，鋪陳很完整！";
    }

    // 4. 對話表情與動作：善用動作表情取代單調「說」
    const dialogZone = [d.p2, d.p3, d.p4].filter(Boolean).join("\n");
    const quoteMatches = dialogZone.match(/「[^」]{2,}」/g) || [];
    const plainSayCount = (dialogZone.match(/(?:對牠說|對小象說|對大家說|[，。]說：)/g) || []).length;
    const hasVividVerb = VIVID_DIALOGUE_VERBS.test(dialogZone);
    const minQuotes = isSupport ? 1 : 2;
    let dialogPassed = false;
    let dialogTip = "";
    if (quoteMatches.length < minQuotes) {
      dialogTip = `建議在經過或轉折裡至少加入 ${minQuotes} 句角色對話「……」，故事會像看電影一樣生動！`;
    } else if (!isSupport && plainSayCount >= 3 && !hasVividVerb) {
      dialogTip = "好多地方都寫「說」喔！試著加上表情動作，或換成「喊、嚷、笑著說、搖頭叫」會更有趣。";
    } else {
      dialogPassed = true;
      dialogTip = hasVividVerb
        ? "對話搭配了生動的表情動作與語氣詞，角色活靈活現！"
        : "有適時使用角色對話，讓故事更有畫面感！";
    }

    // 5. 轉折核心：緊扣學生選擇的那一項身體優點（避免假轉折與圖文不符）
    const p3Len = stripWhitespace(d.p3).length;
    const selectedPower = powers.find((p) => p.id === d.powerId);
    const hasPowerApplied = hasSelectedPowerApplied(d.p3, d.powerId);
    const hasFakeTwist = FAKE_TWIST_WORDS.some((fw) => d.p3.includes(fw));
    let powerPassed = false;
    let powerTip = "";
    if (!d.powerId) {
      powerTip = "第 5 頁寫轉折前，請先點選一項小象原本被嫌棄的身體特色，想好怎麼把它變成優點！";
    } else if (p3Len === 0) {
      powerTip = "第 3 段轉折還沒動筆喔！";
    } else if (hasFakeTwist && !hasPowerApplied) {
      powerTip = "送禮物或請吃東西跟小象的身體特色比較沒關係喔！試著改寫牠如何用前面選的能力救大家。";
    } else if (!hasPowerApplied) {
      const pName = selectedPower ? (selectedPower.shortName || selectedPower.label.split("（")[0]) : "身體特色";
      const pHint = selectedPower && selectedPower.actionHint ? selectedPower.actionHint : "加上具體動作（例：怒吼、噴水、猛推、背上過河）吧！";
      powerTip = `你前面選了「${pName}」，但第 3 段還沒看出怎麼用到它喔！${pHint}`;
    } else {
      powerPassed = true;
      const pName = selectedPower ? (selectedPower.shortName || selectedPower.label.split("（")[0]) : "身體優點";
      powerTip = `成功把前面選的「${pName}」寫進轉折，缺點變成最棒的救命優點！`;
    }

    // 6. 第 3 段：轉折過程充實度（避免一句話草草帶過）
    const minP3 = isSupport ? 22 : 55;
    const twistPassed = p3Len >= minP3;
    const twistTip = twistPassed
      ? `轉折情節充實緊張（${p3Len} 字），有寫出轉彎的畫面！`
      : `轉折目前只有 ${p3Len} 字，有點太快結束了！照「危機出現 → 小象怎麼救（加句話）→ 危機解除」三步寫到 ${minP3} 字以上會更精彩。`;

    // 7. 第 4 段：轉折的結果與篇幅
    const p4Core = d.p4.replace(/^經過這件事[，,]?/, "").trim();
    const minP4Core = isSupport ? 8 : 18;
    const minTotal = isSupport ? 80 : 180;
    let completePassed = false;
    let completeTip = "";
    if (stripWhitespace(p4Core).length < minP4Core) {
      completeTip = "第 4 段「轉折的結果」還不夠完整，補上大家對小象改觀與感謝的話吧！";
    } else if (bodyChars < minTotal) {
      completeTip = `目前全篇共 ${bodyChars} 字，再多補一點細節或對話（目標 ${minTotal} 字以上）就會很完整囉！`;
    } else {
      completePassed = true;
      completeTip = `四段完整收尾，全篇共 ${bodyChars} 字，可以預覽整篇作品囉！`;
    }

    // 8. 標點、連接詞與第 12 課句型
    const quotes = countQuotePairs(bodyAll);
    const seqHits = ["首先", "先", "接著", "最後", "後來", "於是"].filter((w) => bodyAll.includes(w)).length;
    const hasBudan = bodyAll.includes("不但") && bodyAll.includes("反而");
    let punctPatternPassed = false;
    let punctPatternTip = "";
    if (hasHalfWidthPunct(bodyAll)) {
      punctPatternTip = "發現半形標點符號（如 , : ! ? .）！請改成全形「，：！？。」。";
      punctIssues.push(punctPatternTip);
    } else if (hasDuplicateOrWeirdPunct(bodyAll)) {
      punctPatternTip = "有連續重複或誤用的標點符號（例：冒號後接逗號），請檢查順一下。";
      punctIssues.push(punctPatternTip);
    } else if (!quotes.balanced) {
      punctPatternTip = "上下引號「」沒有成雙成對喔，檢查哪裡忘了關引號！";
      punctIssues.push(punctPatternTip);
    } else if (seqHits < 2) {
      punctPatternTip = "多運用「首先……接著……最後……」或「後來」串起故事順序，讀起來更通順！";
    } else if (!isSupport && !hasBudan) {
      punctPatternTip = "標點很正確！如果能在轉折或第 4 段加上第 12 課句型「不但……反而……」，文章會更有亮點！";
    } else {
      punctPatternPassed = true;
      punctPatternTip = hasBudan
        ? "全形標點與引號正確，還巧妙運用了「不但……反而……」和順序連接詞！"
        : "全形標點、引號與故事順序連接詞都正確無誤！";
    }

    const checks = [
      { id: "title", label: "1. 故事題目", passed: titlePassed, tip: titleTip },
      { id: "p1", label: "2. 第 1 段｜背景與起因", passed: p1Passed, tip: p1Tip },
      { id: "p2_reject", label: "3. 第 2 段｜經過（三次被拒）", passed: p2Passed, tip: p2Tip },
      { id: "dialogue_vivid", label: "4. 對話表情與動作", passed: dialogPassed, tip: dialogTip },
      { id: "power_match", label: "5. 轉折核心｜緊扣所選優點", passed: powerPassed, tip: powerTip },
      { id: "twist_rich", label: "6. 第 3 段｜轉折過程充實", passed: twistPassed, tip: twistTip },
      { id: "p4_complete", label: "7. 第 4 段｜轉折的結果與篇幅", passed: completePassed, tip: completeTip },
      { id: "punct_pattern", label: "8. 標點、連接詞與第 12 課句型", passed: punctPatternPassed, tip: punctPatternTip }
    ];

    const score = checks.filter((c) => c.passed).length;
    let summary = "";
    if (score === 8) {
      summary = `🌟 太棒了！8 項寫作檢查全數過關（全篇 ${bodyChars} 字），故事生動又有精彩轉折！`;
    } else if (score >= 5) {
      summary = `👍 很棒喔！目前通過 ${score}/8 項檢查（全篇 ${bodyChars} 字），參考下面建議再補齊幾句就更完美！`;
    } else {
      summary = `✏️ 目前通過 ${score}/8 項（全篇 ${bodyChars} 字），把還沒完成的地方補寫上去吧！`;
    }

    const copyWarnings = [];
    const cfg = window.UNEXPECTED_CONFIG;
    if (!isSupport && cfg) {
      const pairs = [
        { text: d.p1, label: "第 1 段（背景與起因）", refs: [cfg.P1_HELP && cfg.P1_HELP.starter] },
        ...((cfg.P2_HELP && cfg.P2_HELP.animals) || []).map((a) => ({
          text: d[a.key],
          label: `第 2 段（遇到${a.name}）`,
          refs: [a.starter]
        })),
        { text: d.p2_orig, label: "第 2 段（原本結果）", refs: [cfg.P2_HELP && cfg.P2_HELP.origStarter] },
        { text: d.p3, label: "第 3 段（轉折）", refs: (cfg.TWIST_VERSIONS || []).map((v) => v.sampleParagraph) },
        { text: d.p4, label: "第 4 段（轉折的結果）", refs: [cfg.P4_HELP && cfg.P4_HELP.starter] }
      ];
      pairs.forEach((p) => {
        if ((p.refs || []).some((r) => r && isNearCopy(p.text, r))) {
          copyWarnings.push(p.label);
        }
      });
    }

    return {
      score,
      total: 8,
      charCount: bodyChars,
      twistCharCount: p3Len,
      summary,
      checks,
      punctIssues,
      copyWarnings
    };
  }

  function buildOfflineFeedbackMarkdown(draft, report, noteMsg) {
    const passed = report.checks.filter((c) => c.passed);
    const missed = report.checks.filter((c) => !c.passed);
    const lines = [];
    lines.push(
      `**🌟 做得很棒的地方**：${
        passed.length > 0
          ? `你的《${cleanStr(draft.title) || "意想不到的故事"}》已通過 ${report.score}/8 項檢核（全篇 ${report.charCount} 字）！`
          : "你已經開始寫屬於自己的故事囉！"
      }`
    );
    lines.push("");
    lines.push("**🔍 錯別字與標點小偵探**：");
    if (missed.length === 0) {
      lines.push("- 八項寫作結構與標點符號全都過關囉！點開「預覽整篇故事」大聲唸一遍，檢查有沒有「牠／他」「的／得」（副詞用「的」）「再／在」錯別字。");
    } else {
      missed.slice(0, 5).forEach((m) => {
        lines.push(`- **${m.label}**：${m.tip}`);
      });
    }
    if (report.copyWarnings && report.copyWarnings.length > 0) {
      lines.push(
        `- **✍️ 創作原創小提醒**：${report.copyWarnings.join("、")} 和參考寫法幾乎一模一樣喔！試著換幾個動作、形容詞或角色台詞，讓故事更有你的個人特色。`
      );
    }
    lines.push("");
    lines.push("**🧭 秉辰師的引導提問**：");
    lines.push("- 小象在轉折出手幫忙時，當時牠先做了哪兩個連續動作？大喊了哪一句話？");
    lines.push("- 讀一讀大家最後對小象說的話，有沒有把一開始被嫌棄的特點轉成稱讚的優點？");
    if (noteMsg) {
      lines.push("");
      lines.push(`*${noteMsg}*`);
    }
    return lines.join("\n");
  }

  function inspectPunct(text, punctIssues) {
    const str = String(text || "");
    if (!stripWhitespace(str)) {
      return { ok: false, empty: true, tip: "還沒動筆喔，寫完會幫你檢查全形標點與「」引號！" };
    }
    if (hasHalfWidthPunct(str)) {
      const tip = "發現半形標點符號（如 , : ! ? .）！請改成全形「，：！？。」。";
      punctIssues.push(tip);
      return { ok: false, empty: false, tip };
    }
    if (hasDuplicateOrWeirdPunct(str)) {
      const tip = "有連續重複或誤用的標點符號（例：冒號後接逗號），請檢查順一下。";
      punctIssues.push(tip);
      return { ok: false, empty: false, tip };
    }
    const quotes = countQuotePairs(str);
    if (!quotes.balanced) {
      const tip = "上下引號「」沒有成雙成對喔，檢查哪裡忘了關引號！";
      punctIssues.push(tip);
      return { ok: false, empty: false, tip };
    }
    return { ok: true, empty: false, tip: "全形標點符號與引號都正確無誤！" };
  }

  function gradeSection(rawDraft, sectionKey, opts = {}) {
    const isSupport = Boolean(opts.isSupport);
    const d = normalizeDraft(rawDraft);
    const cfg = window.UNEXPECTED_CONFIG;
    const powers = (cfg && cfg.POWERS) || [];
    const key = ["p1", "p2", "p3", "p4"].includes(sectionKey) ? sectionKey : "p1";
    const punctIssues = [];
    const copyWarnings = [];
    const checks = [];
    let title = "";
    let charCount = 0;

    if (key === "p1") {
      title = "第 1 段｜背景與起因";
      charCount = stripWhitespace(d.p1).length;
      const minP1 = isSupport ? 10 : 20;
      const lenPassed = charCount >= minP1;
      checks.push({
        id: "p1_len",
        label: "1. 段落字數與畫面",
        passed: lenPassed,
        tip: lenPassed
          ? `寫出具體開頭畫面（共 ${charCount} 字）！`
          : `目前 ${charCount} 字，目標 ${minP1} 字以上，可以再多描述時間、地點或小象的樣子喔！`
      });

      const hasBg = /(森林|湖邊|河邊|草地|早晨|早上|一天|平常|孤單|寂寞|小象|耳朵|鼻子|身體)/.test(d.p1);
      const hasCause = /(朋友|交友|一起玩|鼓起勇氣|想找|詢問|問大家|找大家)/.test(d.p1);
      const elemPassed = hasBg && hasCause;
      let elemTip = "背景（地點／樣子／平常做什麼）與起因（想交朋友）都有交代清楚！";
      if (!hasBg && !hasCause) elemTip = "記得寫出小象「在哪裡、長怎樣／心情」，以及牠「好想交朋友」的起因喔！";
      else if (!hasBg) elemTip = "已有想交朋友的起因！建議再補一點「時間、地點、小象的長相或孤單心情」。";
      else if (!hasCause) elemTip = "背景畫面很清楚！別忘了寫出「為什麼走進森林」（例如好想交朋友、鼓起勇氣找大家玩）。";
      checks.push({
        id: "p1_elements",
        label: "2. 背景與起因要素",
        passed: elemPassed,
        tip: elemTip
      });

      const pCheck = inspectPunct(d.p1, punctIssues);
      checks.push({
        id: "p1_punct",
        label: "3. 全形標點與語句",
        passed: pCheck.ok,
        tip: pCheck.tip
      });

      if (!isSupport && cfg && cfg.P1_HELP && isNearCopy(d.p1, cfg.P1_HELP.starter)) {
        copyWarnings.push("第 1 段（背景與起因）");
      }
    } else if (key === "p2") {
      title = "第 2 段｜經過（三次被拒）與原本結果";
      charCount = stripWhitespace(d.p2).length;
      const minEachBox = isSupport ? 5 : 8;
      const missingBoxes = [];
      if (stripWhitespace(d.p2_rabbit).length < minEachBox) missingBoxes.push("兔子");
      if (stripWhitespace(d.p2_monkey).length < minEachBox) missingBoxes.push("猴子");
      if (stripWhitespace(d.p2_frog).length < minEachBox) missingBoxes.push("青蛙");
      const animalsPassed = missingBoxes.length === 0;
      checks.push({
        id: "p2_animals",
        label: "1. 三隻動物分格被拒",
        passed: animalsPassed,
        tip: animalsPassed
          ? "兔子、猴子、青蛙拒絕小象的經過都寫得很清楚！"
          : `還有「${missingBoxes.join("、")}」這幾格還沒寫完整喔！每隻動物建議寫 1～2 句動作與拒絕對話。`
      });

      const origLen = stripWhitespace(d.p2_orig).length;
      const minOrig = isSupport ? 5 : 10;
      const origPassed = origLen >= minOrig;
      checks.push({
        id: "p2_orig",
        label: "2. 原本結果與心情",
        passed: origPassed,
        tip: origPassed
          ? "有接在青蛙後面寫出小象失落難過的樣子！"
          : `「原本結果」格子目前 ${origLen} 字，補寫小象接連被拒絕後難過孤單的心情（目標 ${minOrig} 字以上）！`
      });

      const quoteMatches = d.p2.match(/「[^」]{2,}」/g) || [];
      const plainSayCount = (d.p2.match(/(?:對牠說|對小象說|對大家說|[，。]說：)/g) || []).length;
      const hasVividVerb = VIVID_DIALOGUE_VERBS.test(d.p2);
      const minQuotes = isSupport ? 1 : 2;
      let diagPassed = false;
      let diagTip = "";
      if (quoteMatches.length < minQuotes) {
        diagTip = `第 2 段至少要加入 ${minQuotes} 句動物說話的「……」，故事會更有臨場感！`;
      } else if (!isSupport && plainSayCount >= 3 && !hasVividVerb) {
        diagTip = "好多地方都只寫「說」喔！試著加上縮回、倒掛、瞪大眼睛，或換成「喊、嚷、叫」！";
      } else {
        diagPassed = true;
        diagTip = hasVividVerb
          ? "對話加上了表情與動作，三隻動物的語氣好傳神！"
          : "已經有用「」寫出動物們的對話囉！";
      }
      checks.push({
        id: "p2_dialogue",
        label: "3. 對話與表情動作",
        passed: diagPassed,
        tip: diagTip
      });

      const pCheck = inspectPunct(d.p2, punctIssues);
      const seqHits = ["首先", "先", "接著", "然後", "最後", "於是"].filter((w) => d.p2.includes(w)).length;
      let seqPassed = false;
      let seqTip = "";
      if (!pCheck.ok) {
        seqTip = pCheck.tip;
      } else if (seqHits < 2) {
        seqTip = "建議運用「首先……接著……最後……」串起三隻動物出現的順序，讀起來更順暢！";
      } else {
        seqPassed = true;
        seqTip = "全形標點、引號與順序連接詞都很正確！";
      }
      checks.push({
        id: "p2_punct_seq",
        label: "4. 標點與順序連接詞",
        passed: seqPassed,
        tip: seqTip
      });

      if (!isSupport && cfg && cfg.P2_HELP) {
        (cfg.P2_HELP.animals || []).forEach((a) => {
          if (isNearCopy(d[a.key], a.starter)) copyWarnings.push(`第 2 段（遇到${a.name}）`);
        });
        if (isNearCopy(d.p2_orig, cfg.P2_HELP.origStarter)) copyWarnings.push("第 2 段（原本結果）");
      }
    } else if (key === "p3") {
      title = "第 3 段｜意想不到的轉折";
      charCount = stripWhitespace(d.p3).length;
      const selectedPower = powers.find((p) => p.id === d.powerId);
      const hasPowerApplied = hasSelectedPowerApplied(d.p3, d.powerId);
      const hasFakeTwist = FAKE_TWIST_WORDS.some((fw) => d.p3.includes(fw));
      let powerPassed = false;
      let powerTip = "";
      if (!d.powerId) {
        powerTip = "請先在左邊選擇一項小象「原本被嫌的缺點」，想好怎麼在危急時派上用場！";
      } else if (charCount === 0) {
        powerTip = "第 3 段還沒動筆喔！";
      } else if (hasFakeTwist && !hasPowerApplied) {
        powerTip = "送禮物或請吃東西沒有用到小象的身體優點喔！試著改寫牠怎麼用選好的優點救大家。";
      } else if (!hasPowerApplied) {
        const pName = selectedPower ? (selectedPower.shortName || selectedPower.label.split("（")[0]) : "身體優點";
        const pHint = selectedPower && selectedPower.actionHint ? selectedPower.actionHint : "加上具體動作吧！";
        powerTip = `你前面選了「${pName}」，這段還沒寫出怎麼用到它喔！${pHint}`;
      } else {
        powerPassed = true;
        const pName = selectedPower ? (selectedPower.shortName || selectedPower.label.split("（")[0]) : "身體優點";
        powerTip = `太棒了！成功把「${pName}」寫進救援轉折裡！`;
      }
      checks.push({
        id: "p3_power",
        label: "1. 緊扣所選身體優點",
        passed: powerPassed,
        tip: powerTip
      });

      const minP3 = isSupport ? 22 : 55;
      const richPassed = charCount >= minP3;
      checks.push({
        id: "p3_rich",
        label: "2. 轉折過程充實度",
        passed: richPassed,
        tip: richPassed
          ? `轉折情節緊張有畫面（共 ${charCount} 字）！`
          : `目前 ${charCount} 字，照「危機出現 → 用優點出手＋喊話 → 危機解除」三步驟寫到 ${minP3} 字以上會更精彩！`
      });

      const quoteMatches = d.p3.match(/「[^」]{2,}」/g) || [];
      const hasVividVerb = VIVID_DIALOGUE_VERBS.test(d.p3);
      const vividPassed = charCount > 0 && (quoteMatches.length >= 1 || hasVividVerb);
      checks.push({
        id: "p3_vivid",
        label: "3. 救援動作與喊話",
        passed: vividPassed,
        tip: vividPassed
          ? "寫出了緊張的動作或小象勇敢喊話的對話！"
          : "試著補上小象出手時的動作，以及一句勇敢大喊的話「……！」吧！"
      });

      const pCheck = inspectPunct(d.p3, punctIssues);
      const hasBudan = d.p3.includes("不但") && d.p3.includes("反而");
      let punctPassed = false;
      let punctTip = "";
      if (!pCheck.ok) {
        punctTip = pCheck.tip;
      } else if (!isSupport && !hasBudan) {
        punctTip = "標點正確！可以加上第 12 課句型「不但沒有……，反而……」，轉折會更有力！";
      } else {
        punctPassed = true;
        punctTip = hasBudan
          ? "全形標點與引號正確，還運用了「不但……反而……」大轉折句型！"
          : "全形標點與引號都正確無誤！";
      }
      checks.push({
        id: "p3_punct_budan",
        label: "4. 標點與第 12 課句型",
        passed: punctPassed,
        tip: punctTip
      });

      if (!isSupport && cfg && (cfg.TWIST_VERSIONS || []).some((v) => isNearCopy(d.p3, v.sampleParagraph))) {
        copyWarnings.push("第 3 段（轉折）");
      }
    } else {
      title = "第 4 段｜轉折的結果";
      charCount = stripWhitespace(d.p4).length;
      const p4Core = d.p4.replace(/^經過這件事[，,]?/, "").trim();
      const minP4Core = isSupport ? 8 : 18;
      const lenPassed = stripWhitespace(p4Core).length >= minP4Core;
      checks.push({
        id: "p4_len",
        label: "1. 結局內容篇幅",
        passed: lenPassed,
        tip: lenPassed
          ? `寫出了轉折後的改觀結局（共 ${charCount} 字）！`
          : `去掉開頭後目前還差一點點，補寫大家怎麼向小象道歉、感謝與和好的畫面吧（核心 ${minP4Core} 字以上）！`
      });

      const quoteMatches = d.p4.match(/「[^」]{2,}」/g) || [];
      const diagPassed = quoteMatches.length >= 1;
      checks.push({
        id: "p4_dialogue",
        label: "2. 稱讚或感謝對話",
        passed: diagPassed,
        tip: diagPassed
          ? "有寫進大家向小象道歉、稱讚或感謝的對話！"
          : "記得用「……」寫一句動物們對小象說的感謝或稱讚的話喔！"
      });

      const echoPassed = /(改觀|謝謝|感謝|對不起|英雄|朋友|優點|法寶|不但|反而|從此|快樂|開心)/.test(d.p4);
      checks.push({
        id: "p4_echo",
        label: "3. 回扣主題與心情",
        passed: echoPassed,
        tip: echoPassed
          ? "成功呼應前面小象的心願與優點大翻轉，收尾好溫暖！"
          : "建議加上「改觀、不但……反而……、謝謝、從此快樂玩在一起」等收尾回扣喔！"
      });

      const pCheck = inspectPunct(d.p4, punctIssues);
      checks.push({
        id: "p4_punct",
        label: "4. 全形標點與引號",
        passed: pCheck.ok,
        tip: pCheck.tip
      });

      if (!isSupport && cfg && cfg.P4_HELP && isNearCopy(d.p4, cfg.P4_HELP.starter)) {
        copyWarnings.push("第 4 段（轉折的結果）");
      }
    }

    const score = checks.filter((c) => c.passed).length;
    const total = checks.length;
    const summary = score === total
      ? `🌟 太棒了！${title} ${total}/${total} 項檢查全數過關（本段 ${charCount} 字）！`
      : score >= Math.ceil(total / 2)
        ? `👍 ${title}目前已通過 ${score}/${total} 項（本段 ${charCount} 字），看底下建議再潤飾就更棒！`
        : `✏️ ${title}目前通過 ${score}/${total} 項（本段 ${charCount} 字），照下面建議補幾句試試看！`;

    return {
      section: key,
      title,
      score,
      total,
      charCount,
      summary,
      checks,
      punctIssues,
      copyWarnings
    };
  }

  function buildOfflineSectionFeedbackMarkdown(rawDraft, sectionKey, secReport, noteMsg) {
    const passed = secReport.checks.filter((c) => c.passed);
    const missed = secReport.checks.filter((c) => !c.passed);
    const guideMap = {
      p1: [
        "- 可以幫森林加點時間或風景描寫嗎？（例如：陽光暖洋洋的早晨、微風吹過的河邊）",
        "- 小象看到別的動物玩在一起時，牠的身體姿態或心裡感覺是什麼？（羨慕、孤單還是失落？）"
      ],
      p2: [
        "- 試著幫兔子、猴子、青蛙換成不同的對話位置（先寫誰說、中間寫誰說、最後寫誰說）與表情動作！",
        "- 每次被拒絕後，小象的眼睛、鼻子或大耳朵有什麼難過的反應？「原本結果」裡可多寫一點心情。"
      ],
      p3: [
        "- 小象發現危機後，當時牠心裡有多緊張？先做了哪兩個連續動作才化險為夷？",
        "- 加上一句小象大喊的話「……！」，再寫出動物們脫險後鬆一口氣或驚呼的表情！"
      ],
      p4: [
        "- 大家向小象道歉與稱讚時，表情是紅著臉、笑著還是拍手歡呼？記得用「……」寫出來！",
        "- 小象聽到大家終於願意跟牠當朋友，心裡有多感動或開心？"
      ]
    };
    const qs = guideMap[sectionKey] || guideMap.p1;
    const lines = [];
    lines.push(
      `**🌟 這一段寫得很棒的地方**：${
        passed.length > 0
          ? `你的「${secReport.title}」已通過 ${secReport.score}/${secReport.total} 項檢核（本段 ${secReport.charCount} 字）！`
          : `你已經開始寫「${secReport.title}」囉！`
      }`
    );
    lines.push("");
    lines.push("**🔍 錯別字、標點與內容小偵探**：");
    if (missed.length === 0) {
      lines.push("- 這一段結構與全形標點都過關囉！檢查一下有沒有「牠／他」「的／得」（副詞用「的」）「再／在」錯別字就更完美！");
    } else {
      missed.forEach((m) => lines.push(`- **${m.label}**：${m.tip}`));
    }
    if (secReport.copyWarnings && secReport.copyWarnings.length > 0) {
      lines.push("- **✍️ 創作原創小提醒**：這段和參考寫法幾乎一模一樣喔！換幾個形容詞、動作或對話，會更像你的專屬故事。");
    }
    lines.push("");
    lines.push("**🧭 秉辰師的引導提問**：");
    qs.forEach((q) => lines.push(q));
    if (noteMsg) {
      lines.push("");
      lines.push(`*${noteMsg}*`);
    }
    return lines.join("\n");
  }

  function escapeHtmlBasic(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function escapeRegExp(str) {
    return String(str || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  const PROPER_NAME_STOPLIST = new Set([
    "小象", "大象", "象寶寶", "兔子", "小兔", "小兔子", "猴子", "小猴", "小猴子",
    "青蛙", "小蛙", "小青蛙", "老虎", "大老虎", "動物", "小動物",
    "先生", "小姐", "太太", "媽媽", "爸爸", "哥哥", "姊姊", "弟弟", "妹妹",
    "阿姨", "阿公", "阿嬤", "阿伯", "寶寶", "朋友", "好朋友", "新朋友",
    "小朋友", "夥伴", "小夥伴", "小伙伴", "小傢伙", "大家", "自己", "別人",
    "大英雄", "英雄", "救星", "大靠山", "消防員", "守護者", "壞蛋", "神救援", "神救火",
    "小船", "黑象", "兔子洞", "洞口", "洞裡", "洞前", "樹上", "樹枝", "荷葉",
    "池塘", "河邊", "小河", "小溪", "小路", "小山", "小樹", "小花", "小草",
    "森林", "深山", "草原", "草地", "身體", "身軀", "鼻子", "耳朵", "尾巴", "肚子",
    "力氣", "體型", "體重", "心情", "心裡", "小心", "小聲", "小時", "小時候",
    "聲音", "名字", "故事", "危機", "危險", "優點", "缺點", "辦法",
    "剛剛", "平常", "每天", "總是", "今天", "這天", "終於", "突然", "原來", "原本",
    "後來", "結果", "見狀", "聽了", "聽完", "看來", "說道", "道歉", "點頭", "搖頭",
    "擺手", "揮手", "微笑", "大笑", "難過", "傷心", "開心", "高興", "孤單", "孤獨",
    "害怕", "驚慌", "緊張", "生氣", "委屈", "失落", "羨慕", "勇敢", "靈活", "笨重",
    "龐大", "高大", "拒絕", "離開", "回家", "逃跑", "嚇跑", "嚇走", "改觀", "鼓起",
    "連連", "安撫"
  ]);
  const BAD_NAME_CHARS = /[的得地了著過不沒是在有們說問喊叫嚷跟和把被讓給去來到進出上下裡外前後很好太都也又再還只就才卻但而與之為從向對或且極超真更最聽看走跑跳笑哭怕急驚嚇躲縮爬游踩壓斷沉破救幫推拉搬抬扛擋遮撐甩揮拍抓搖擺點垂低睜瞪皺張開關坐站躺睡醒吃喝玩買送請逃藏追打咬吼衝做牠他她它我你這那哪誰怎什]/;
  const NON_NAME_REDUPE_CHARS = /^[搖擺點看聽想走跑跳笑哭拍抓甩慢輕重快大小高長圓胖紅白綠藍急慌匆偷靜默呆傻孤單緊穩狠生連哈嘻嗚哇呼撲通咚碰吱呱唧啦呀喔啊嗎呢吧紛漸常往剛稍愈越]$/;

  function isValidProperName(cand) {
    if (!/^[\u4e00-\u9fff]{2,3}$/.test(cand)) return false;
    if (PROPER_NAME_STOPLIST.has(cand)) return false;
    if (BAD_NAME_CHARS.test(cand)) return false;
    if (cand.length === 2 && cand[0] === cand[1] && NON_NAME_REDUPE_CHARS.test(cand[0])) return false;
    return true;
  }

  function extractProperNames(rawDraft) {
    const d = normalizeDraft(rawDraft);
    const searchText = [d.title, d.p1, d.p2, d.p3, d.p4].filter(Boolean).join("\n");
    if (!searchText) return [];

    const found = [];
    const seen = new Set();
    const addName = (raw) => {
      const cand = cleanStr(raw);
      if (!isValidProperName(cand) || seen.has(cand)) return;
      seen.add(cand);
      found.push(cand);
    };

    const countOccurrences = (needle) => {
      if (!needle) return 0;
      let count = 0;
      let pos = 0;
      while ((pos = searchText.indexOf(needle, pos)) !== -1) {
        count++;
        pos += needle.length;
      }
      return count;
    };

    // 規則 A1：明確命名動詞
    const reA1 = /(?:名字叫(?:做)?|名叫|叫做)([\u4e00-\u9fff]{2,3})(?=[的，。！？、\s「」]|$)/g;
    for (const m of searchText.matchAll(reA1)) addName(m[1]);

    // 規則 A2：語境「叫」（避免誤抓尖叫、大叫、吼叫及已被 A1 處理的「叫做」）
    const reA2 = /(?:隻|牠|他|她|它|大家|都|就|便|也)叫(?!做)([\u4e00-\u9fff]{2,3})(?=[的，。！？、\s「」]|$)/g;
    for (const m of searchText.matchAll(reA2)) addName(m[1]);

    // 規則 B1：動物名 + 「小／阿」兩字暱稱
    const reB1 = /(?:小象|大象|小兔子|兔子|小兔|小猴子|猴子|小猴|小青蛙|青蛙|小蛙|大老虎|老虎)((?:小|阿)[\u4e00-\u9fff])(?=[，。！？、\s「」牠他她它是有在也又就都說問喊叫嚷笑聽看走跑的]|$)/g;
    for (const m of searchText.matchAll(reB1)) addName(m[1]);

    // 規則 B2：動物名 + 疊字名 AA
    const reB2 = /(?:小象|大象|小兔子|兔子|小兔|小猴子|猴子|小猴|小青蛙|青蛙|小蛙|大老虎|老虎)(([\u4e00-\u9fff])\2)(?![頭手眼步聲跳笑走跑看])/g;
    for (const m of searchText.matchAll(reB2)) addName(m[1]);

    // 規則 B3：動物名 + 一般 2～3 字同位語專名（需前面有引入動詞或全篇出現 ≥ 2 次）
    const reB3 = /(?:(遇到了|遇見了|去找|找到|遇見|遇到|住著一隻|有一隻))?(?:小象|大象|小兔子|兔子|小兔|小猴子|猴子|小猴|小青蛙|青蛙|小蛙|大老虎|老虎)([\u4e00-\u9fff]{2,3})(?=[，。！？、\s「」]|$)/g;
    for (const m of searchText.matchAll(reB3)) {
      const hasIntro = Boolean(m[1]);
      const cand = m[2];
      if (!isValidProperName(cand)) continue;
      if (hasIntro || countOccurrences(cand) >= 2) addName(cand);
    }

    // 規則 C：標題前綴延伸（例如標題《小利亞》、正文「利亞」）
    const titleStr = cleanStr(d.title);
    if (titleStr) {
      const snapshot = found.slice();
      for (const name of snapshot) {
        if (name.length === 2 && name[0] !== "小" && name[0] !== "阿") {
          for (const prefix of ["小", "阿"]) {
            const extended = prefix + name;
            if (titleStr.includes(extended)) addName(extended);
          }
        }
      }
    }

    // 依長度降冪排序，確保長詞優先配對且不嵌套；同長度依文中首次出現順序
    return found
      .map((name, idx) => ({ name, idx, pos: searchText.indexOf(name) }))
      .sort((a, b) => b.name.length - a.name.length || a.pos - b.pos || a.idx - b.idx)
      .map((item) => item.name);
  }

  function formatStoryHtmlWithProperNames(fullText, rawDraft) {
    const escaped = escapeHtmlBasic(fullText);
    const sourceDraft = rawDraft && typeof rawDraft === "object"
      ? rawDraft
      : { title: "", p1: String(fullText || "") };
    const names = extractProperNames(sourceDraft);
    if (names.length === 0) return escaped;
    const re = new RegExp(names.map(escapeRegExp).join("|"), "g");
    return escaped.replace(re, '<span class="proper-name">$&</span>');
  }

  return {
    normalizeDraft,
    assembleParagraphs,
    assembleFullStory,
    extractProperNames,
    formatStoryHtmlWithProperNames,
    hasSelectedPowerApplied,
    grade,
    buildOfflineFeedbackMarkdown,
    gradeSection,
    buildOfflineSectionFeedbackMarkdown
  };
})();

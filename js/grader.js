// 《說一則意想不到的故事》學生自由段落寫作批改與成篇組裝引擎
window.UnexpectedStoryGrader = (function () {
  const FAKE_TWIST_WORDS = ["蛋糕", "糖果", "餅乾", "巧克力", "請吃", "請客", "買禮物", "送禮物", "禮物", "紅包", "給錢", "買東西"];
  const ALL_PHYSICAL_KEYWORDS = [
    "高大", "龐大", "體型", "大隻", "大個頭", "巨大", "身軀", "寬大", "體重", "好重", "很重", "超重", "沉重", "重重",
    "力氣", "大力", "用力", "使勁", "長鼻", "鼻子", "吸", "噴", "灑", "水柱", "澆", "甩", "揮", "怒吼", "吼",
    "踩", "踏", "跺腳", "推", "頂", "搬", "抬", "扛", "擋", "保護", "遮", "撐", "橋", "背上", "載", "拉", "勾", "捲", "撞"
  ];
  const VIVID_DIALOGUE_VERBS = /(喊|叫|嚷|笑著|微笑|開心的|得意|嘟|搖頭|搖搖頭|撇|嘀咕|問道|笑著問|大聲問|發抖地問|嘆|拍手|歡呼|怒吼|大叫|哀求|保證|抓著|縮回|跳上|倒掛|揮手|擺手)/;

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
      lines.push("- 八項寫作結構與標點符號全都過關囉！點開「預覽整篇故事」大聲唸一遍，檢查有沒有「牠／他」「的／得／地」「再／在」錯別字。");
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

  return {
    normalizeDraft,
    assembleParagraphs,
    assembleFullStory,
    hasSelectedPowerApplied,
    grade,
    buildOfflineFeedbackMarkdown
  };
})();

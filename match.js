/* =========================================================
   教科書 音読チェック - match.js
   正解の文と、音声認識で聞き取った文を単語ごとに照らし合わせる。
   次の違いは同じとみなす:
     - 大文字・小文字、記号（. , ! ? など）、アクセント記号（café → cafe）
     - 短縮形（he's = he is、doesn't = does not など）
     - 数字（24 = twenty-four）、ハイフン（twenty-four = twenty four）、時刻（6:00 = 6 o'clock）
     - 略語の点（U.K. = UK）
     - 2語に分かれた聞き取り（web site = website）
     - sentences.json の "names" に書いた人名などの聞き取り違い
   ========================================================= */
(function (root) {
  "use strict";

  const CONTRACTIONS = {
    "i'm": "i am", "you're": "you are", "we're": "we are", "they're": "they are",
    "he's": "he is", "she's": "she is", "it's": "it is", "that's": "that is",
    "what's": "what is", "there's": "there is", "here's": "here is",
    "who's": "who is", "where's": "where is", "how's": "how is", "let's": "let us",
    "isn't": "is not", "aren't": "are not", "wasn't": "was not", "weren't": "were not",
    "don't": "do not", "doesn't": "does not", "didn't": "did not",
    "can't": "can not", "cannot": "can not", "couldn't": "could not",
    "won't": "will not", "wouldn't": "would not", "shouldn't": "should not",
    "haven't": "have not", "hasn't": "has not",
    "i'll": "i will", "you'll": "you will", "he'll": "he will", "she'll": "she will",
    "we'll": "we will", "they'll": "they will", "it'll": "it will",
    "i've": "i have", "you've": "you have", "we've": "we have", "they've": "they have",
    "i'd": "i would", "you'd": "you would", "he'd": "he would", "she'd": "she would",
  };

  // 意味も発音も同じで、書き方だけが違うもの（イギリス式のつづりなど）
  const SAME = {
    ok: "okay", mr: "mister", ms: "miss", mrs: "missus",
    favourite: "favorite", colour: "color", centre: "center", theatre: "theater",
    neighbour: "neighbor", practise: "practice", grey: "gray",
  };

  const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
    "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen",
    "eighteen", "nineteen"];
  const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

  function numberToWords(n) {
    if (n < 20) return ONES[n];
    if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? " " + ONES[n % 10] : "");
    if (n < 1000) {
      return ONES[Math.floor(n / 100)] + " hundred" + (n % 100 ? " " + numberToWords(n % 100) : "");
    }
    if (n < 10000) {
      return ONES[Math.floor(n / 1000)] + " thousand" + (n % 1000 ? " " + numberToWords(n % 1000) : "");
    }
    return String(n);
  }

  // 1語をそろえる（小文字化・記号の除去など）
  function normalizeWord(word) {
    return word
      .normalize("NFD").replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[‘’ʼ`´]/g, "'")
      .replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, "")
      .replace(/^'+|'+$/g, "")
      .replace(/^([a-z](?:\.[a-z])+)$/, (m) => m.replace(/\./g, "")); // u.k → uk
  }

  // 1語を、比べるための小さな単位（トークン）に分ける
  function expandWord(word, aliases) {
    const w = normalizeWord(word);
    if (!w) return [];
    let parts;
    if (/^\d+$/.test(w)) {
      parts = numberToWords(Number(w)).split(" ");
    } else if (/^\d{1,2}:00$/.test(w)) {
      parts = numberToWords(Number(w.split(":")[0])).split(" ").concat(["o'clock"]); // 6:00 → six o'clock
    } else if (w === "oclock") {
      parts = ["o'clock"];
    } else if (CONTRACTIONS[w]) {
      parts = CONTRACTIONS[w].split(" ");
    } else {
      // 2-2 → two two のように、ハイフンでつながった数字も読み方にする
      parts = [].concat(...w.split(/-+/).filter(Boolean).map((p) =>
        /^\d+$/.test(p) ? numberToWords(Number(p)).split(" ") : [p]));
    }
    return parts.map((p) => {
      const q = SAME[p] || p;
      return (aliases && aliases[q]) || q;
    });
  }

  // "names" の { 正式: [聞き取られ方, ...] } を { 聞き取られ方: 正式 } に変換
  function buildAliasMap(names) {
    const map = {};
    Object.keys(names || {}).forEach((canon) => {
      const key = normalizeWord(canon);
      map[key] = key;
      (names[canon] || []).forEach((alt) => {
        map[normalizeWord(alt)] = key;
      });
    });
    return map;
  }

  // 正解の文を、表示用の単語と比較用トークンに分ける
  function tokenizeTarget(text, aliases) {
    const display = text.split(/\s+/).filter(Boolean);
    const flat = [];
    const owners = [];
    display.forEach((word, i) => {
      expandWord(word, aliases).forEach((t) => {
        flat.push(t);
        owners.push(i);
      });
    });
    return { display, flat, owners };
  }

  function tokenizeHeard(text, aliases, targetSet) {
    const tokens = [];
    text.replace(/-/g, " - ").split(/\s+/).forEach((w) => {
      expandWord(w, aliases).forEach((t) => tokens.push(t));
    });
    // "web site" → "website" のように、2語をつなげると正解の単語になる場合はつなげる
    const merged = [];
    for (let i = 0; i < tokens.length; i++) {
      const joined = i + 1 < tokens.length ? tokens[i] + tokens[i + 1] : null;
      if (joined && targetSet.has(joined) && !targetSet.has(tokens[i])) {
        merged.push(joined);
        i++;
      } else {
        merged.push(tokens[i]);
      }
    }
    return merged;
  }

  // 最長共通部分列で、正解のどのトークンが聞き取れたかを求める
  function lcsMatched(target, heard) {
    const n = target.length;
    const m = heard.length;
    const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i][j] = target[i] === heard[j]
          ? dp[i + 1][j + 1] + 1
          : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    const matched = new Array(n).fill(false);
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (target[i] === heard[j]) {
        matched[i] = true;
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        i++;
      } else {
        j++;
      }
    }
    return matched;
  }

  // 判定しない単語（日本語の名前など）かどうか。"Riko's" も "riko" として調べる
  function isSkipWord(word, skip) {
    if (!skip || !skip.size) return false;
    const w = normalizeWord(word).replace(/'s$/, "");
    return skip.has(w);
  }

  // 1つの聞き取り結果を評価する
  // skip: 判定しない単語の Set（normalizeWord した形）。その単語は常に ok、skip: true
  // 戻り値: { words: [{text, ok, skip}], okCount, total, allOk }
  function evaluate(targetText, heardText, aliases, skip) {
    const displayAll = targetText.split(/\s+/).filter(Boolean);
    const skipped = displayAll.map((w) => isSkipWord(w, skip));
    // 判定する単語だけで照らし合わせる（判定しない単語は空白に置きかえて位置をそろえる）
    const judged = displayAll.map((w, i) => (skipped[i] ? "\u0000" : w)).join(" ");
    const t = tokenizeTarget(judged, aliases);
    const heard = tokenizeHeard(heardText || "", aliases, new Set(t.flat));
    const matchedFlat = lcsMatched(t.flat, heard);

    const ok = t.display.map(() => true);
    const hasToken = t.display.map(() => false);
    t.owners.forEach((owner, k) => {
      hasToken[owner] = true;
      if (!matchedFlat[k]) ok[owner] = false;
    });

    const words = displayAll.map((text, i) => ({
      text,
      ok: skipped[i] ? true : (hasToken[i] ? ok[i] : true),
      skip: skipped[i],
    }));
    const okCount = words.filter((w) => w.ok).length;
    return { words, okCount, total: words.length, allOk: okCount === words.length };
  }

  // 聞き取りの候補がいくつかあるときは、いちばん多く合っているものを選ぶ
  function evaluateBest(targetText, candidates, aliases, skip) {
    let best = null;
    (candidates || []).forEach((heard) => {
      if (!heard || !heard.trim()) return;
      const r = evaluate(targetText, heard, aliases, skip);
      r.heard = heard.trim();
      if (!best || r.okCount > best.okCount) best = r;
    });
    return best;
  }

  const api = { evaluate, evaluateBest, buildAliasMap, normalizeWord, numberToWords, isSkipWord };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.OndokuMatch = api;
})(typeof window !== "undefined" ? window : this);

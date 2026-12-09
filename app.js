/* =========================================================
   教科書 音読チェック - app.js
   本文は sentences.json、単語の照らし合わせは match.js。
   ========================================================= */
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const el = {
    screenStart: $("screen-start"),
    screenQuiz: $("screen-quiz"),
    screenResult: $("screen-result"),

    dataStatus: $("data-status"),
    unitOptions: $("unit-options"),
    partOptions: $("part-options"),
    startBtn: $("start-btn"),
    startHint: $("start-hint"),
    supportNote: $("support-note"),

    progressText: $("progress-text"),
    partText: $("part-text"),
    progressFill: $("progress-fill"),
    speaker: $("speaker"),
    sentence: $("sentence"),
    modelBtn: $("model-btn"),
    slowCheck: $("slow-check"),
    micBtn: $("mic-btn"),
    micLabel: $("mic-label"),
    heard: $("heard"),
    feedback: $("feedback"),
    prevBtn: $("prev-btn"),
    nextBtn: $("next-btn"),

    resultLead: $("result-lead"),
    wrongSection: $("wrong-section"),
    wrongList: $("wrong-list"),
    reviewBtn: $("review-btn"),
    retryBtn: $("retry-btn"),
    homeBtn: $("home-btn"),
  };

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const TTS = "speechSynthesis" in window;

  const SILENCE_MS = 2200;   // 話し終わってからこの時間で自動的に止める
  const MAX_LISTEN_MS = 20000;

  const state = {
    units: [],
    aliases: {},
    unitIdx: 0,
    partSel: "0",          // パート番号の文字列、または "all"
    session: [],           // [{text, speaker, partName}]
    results: [],           // session と同じ並び。{words, heard, allOk} または null
    idx: 0,
    listening: false,
  };

  /* ---------- データ読み込み ---------- */
  async function loadData() {
    try {
      const res = await fetch("sentences.json");
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      state.units = (data.units || []).filter((u) => u && Array.isArray(u.parts) && u.parts.length);
      state.aliases = OndokuMatch.buildAliasMap(data.names);
      if (!state.units.length) {
        showDataError("本文データがありません。sentences.json を確認してください。");
        return;
      }
      renderUnitOptions();
      renderPartOptions();
      el.startHint.textContent = "";
      el.startBtn.disabled = false;
    } catch (err) {
      console.error(err);
      showDataError("sentences.json を読み込めませんでした。Vercel など、ネット上のURLで開いてください。");
    }
    if (!SR) el.supportNote.classList.remove("hidden");
  }

  function showDataError(message) {
    el.dataStatus.textContent = message;
    el.startHint.textContent = "";
    el.startBtn.disabled = true;
  }

  /* ---------- スタート画面 ---------- */
  function renderUnitOptions() {
    el.unitOptions.innerHTML = "";
    state.units.forEach((u, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "choice-btn" + (i === state.unitIdx ? " is-selected" : "");
      b.dataset.idx = String(i);
      b.innerHTML = `<span class="choice-main"></span><span class="choice-sub"></span>`;
      b.querySelector(".choice-main").textContent = `${u.label}  ${u.title}`;
      b.querySelector(".choice-sub").textContent = u.pages || "";
      el.unitOptions.appendChild(b);
    });
  }

  function renderPartOptions() {
    const unit = state.units[state.unitIdx];
    el.partOptions.innerHTML = "";
    const opts = unit.parts.map((p, i) => ({ value: String(i), label: p.name }));
    opts.push({ value: "all", label: "全部" });
    if (!opts.some((o) => o.value === state.partSel)) state.partSel = "0";
    opts.forEach((o) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "count-btn" + (o.value === state.partSel ? " is-selected" : "");
      b.dataset.value = o.value;
      b.textContent = o.label;
      el.partOptions.appendChild(b);
    });
  }

  function buildSession() {
    const unit = state.units[state.unitIdx];
    const parts = state.partSel === "all" ? unit.parts : [unit.parts[Number(state.partSel)]];
    const list = [];
    parts.forEach((p) => {
      p.sentences.forEach((s) => list.push({ text: s.text, speaker: s.speaker || "", partName: p.name }));
    });
    return list;
  }

  function startSession(list) {
    stopListening(true);
    state.session = list;
    state.results = list.map(() => null);
    state.idx = 0;
    showScreen("quiz");
    renderSentence();
  }

  /* ---------- 画面 ---------- */
  function showScreen(name) {
    el.screenStart.classList.toggle("hidden", name !== "start");
    el.screenQuiz.classList.toggle("hidden", name !== "quiz");
    el.screenResult.classList.toggle("hidden", name !== "result");
    window.scrollTo(0, 0);
  }

  function renderWords(words, live) {
    el.sentence.innerHTML = "";
    words.forEach((w, i) => {
      if (i > 0) el.sentence.appendChild(document.createTextNode(" "));
      const span = document.createElement("span");
      span.className = "word";
      if (w.ok === true) span.classList.add("is-ok");
      if (w.ok === false && !live) span.classList.add("is-ng");
      span.textContent = w.text;
      span.dataset.say = w.text;
      el.sentence.appendChild(span);
    });
  }

  function renderSentence() {
    const item = state.session[state.idx];
    const total = state.session.length;
    el.progressText.textContent = `${state.idx + 1} / ${total} 文`;
    el.partText.textContent = item.partName;
    el.progressFill.style.width = `${((state.idx + 1) / total) * 100}%`;

    el.speaker.textContent = item.speaker;
    el.speaker.classList.toggle("hidden", !item.speaker);

    const result = state.results[state.idx];
    if (result) {
      renderWords(result.words, false);
      showFeedback(result);
    } else {
      renderWords(item.text.split(/\s+/).map((t) => ({ text: t, ok: null })), false);
      el.heard.classList.add("hidden");
      el.feedback.className = "feedback hidden";
    }

    el.prevBtn.disabled = state.idx === 0;
    el.nextBtn.textContent = state.idx === total - 1 ? "おわる" : "次の文 →";
    setMicIdle();
  }

  function showFeedback(result) {
    el.heard.textContent = `聞き取った文：${result.heard}`;
    el.heard.classList.remove("hidden");
    if (result.allOk) {
      el.feedback.className = "feedback is-correct";
      el.feedback.textContent = "⭕ ばっちり！全部の単語が伝わりました";
    } else {
      const left = result.total - result.okCount;
      el.feedback.className = "feedback is-wrong";
      el.feedback.innerHTML = `赤い単語があと ${left} 語<span class="feedback-sub">赤い単語をタップして発音を確かめてから、もう一度言ってみよう</span>`;
    }
  }

  function showMessage(text) {
    el.heard.classList.add("hidden");
    el.feedback.className = "feedback is-info";
    el.feedback.textContent = text;
  }

  /* ---------- お手本の音声 ---------- */
  let voice = null;
  function pickVoice() {
    if (!TTS) return;
    const voices = window.speechSynthesis.getVoices().filter((v) => /^en[-_]US/i.test(v.lang));
    const preferred = ["Samantha", "Google US English", "Microsoft Aria", "Microsoft Jenny", "Microsoft Zira"];
    voice = voices.find((v) => preferred.some((p) => v.name.includes(p))) || voices[0] || null;
  }

  function speak(text) {
    if (!TTS) return;
    stopListening(true);
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "en-US";
      if (voice) u.voice = voice;
      u.rate = el.slowCheck.checked ? 0.6 : 0.9;
      window.speechSynthesis.speak(u);
    } catch (err) {
      console.warn("音声再生に失敗しました:", err);
    }
  }

  /* ---------- 音声認識 ---------- */
  let rec = null;
  let finalsByIndex = []; // 確定した区切りごとの候補（認識結果の番号ごと）
  let finals = [];        // 上を詰めたもの [[alt, alt, ...], ...]
  let interim = "";
  let silenceTimer = null;
  let maxTimer = null;
  let gotError = "";

  function setMicIdle() {
    state.listening = false;
    el.micBtn.classList.remove("is-listening");
    el.micLabel.textContent = state.results[state.idx] ? "もう一度言ってみる" : "言ってみる";
    el.micBtn.disabled = !SR;
  }

  function candidates() {
    const segs = finals.slice();
    if (interim.trim()) segs.push([interim]);
    if (!segs.length) return [];
    const base = segs.map((s) => s[0]);
    const list = [base.join(" ")];
    // 区切りごとに別の候補へ差し替えたものも試す
    segs.forEach((alts, k) => {
      alts.slice(1).forEach((alt) => {
        const copy = base.slice();
        copy[k] = alt;
        list.push(copy.join(" "));
      });
    });
    return list;
  }

  function resetSilenceTimer() {
    clearTimeout(silenceTimer);
    silenceTimer = setTimeout(() => stopListening(false), SILENCE_MS);
  }

  function startListening() {
    if (!SR || state.listening) return;
    if (TTS) window.speechSynthesis.cancel();

    finalsByIndex = [];
    finals = [];
    interim = "";
    gotError = "";
    const item = state.session[state.idx];

    const thisRec = new SR();
    rec = thisRec;
    rec.lang = "en-US";
    rec.interimResults = true;
    rec.continuous = true;
    rec.maxAlternatives = 5;

    rec.onresult = (e) => {
      if (rec !== thisRec) return;
      interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) {
          const alts = [];
          for (let a = 0; a < r.length; a++) alts.push(r[a].transcript);
          finalsByIndex[i] = alts;
        } else {
          interim += r[0].transcript + " ";
        }
      }
      finals = finalsByIndex.filter(Boolean);
      const best = OndokuMatch.evaluateBest(item.text, candidates(), state.aliases);
      if (best) {
        renderWords(best.words, true);
        if (best.allOk) {
          stopListening(false);
          return;
        }
      }
      resetSilenceTimer();
    };

    rec.onerror = (e) => {
      if (rec !== thisRec) return;
      gotError = e.error || "error";
    };

    rec.onend = () => {
      if (rec !== thisRec) return;
      clearTimeout(silenceTimer);
      clearTimeout(maxTimer);
      if (!state.listening) return;
      finishListening();
    };

    try {
      rec.start();
    } catch (err) {
      console.warn(err);
      return;
    }
    state.listening = true;
    el.micBtn.classList.add("is-listening");
    el.micLabel.textContent = "聞いています…（タップで終わる）";
    el.heard.classList.add("hidden");
    el.feedback.className = "feedback hidden";
    renderWords(item.text.split(/\s+/).map((t) => ({ text: t, ok: null })), true);
    resetSilenceTimer();
    maxTimer = setTimeout(() => stopListening(false), MAX_LISTEN_MS);
  }

  // discard = true のときは結果を捨てて止める（画面を移るときなど）
  function stopListening(discard) {
    clearTimeout(silenceTimer);
    clearTimeout(maxTimer);
    if (!rec) return;
    const r = rec;
    if (discard) {
      state.listening = false;
      rec = null;
      try { r.abort(); } catch (_) { /* 何もしない */ }
      return;
    }
    try { r.stop(); } catch (_) { /* 何もしない */ }
  }

  function finishListening() {
    const item = state.session[state.idx];
    const best = OndokuMatch.evaluateBest(item.text, candidates(), state.aliases);
    rec = null;
    setMicIdle();

    if (best) {
      state.results[state.idx] = best;
      renderWords(best.words, false);
      showFeedback(best);
      el.micLabel.textContent = "もう一度言ってみる";
      return;
    }

    const prev = state.results[state.idx];
    if (prev) renderWords(prev.words, false);
    else renderWords(item.text.split(/\s+/).map((t) => ({ text: t, ok: null })), false);

    if (gotError === "not-allowed" || gotError === "service-not-allowed") {
      showMessage("マイクが使えません。ブラウザのアドレスバーの近くにあるマイクの設定で「許可」にしてください。");
    } else if (gotError === "network") {
      showMessage("音声認識にはインターネット接続が必要です。接続を確認して、もう一度試してください。");
    } else if (gotError === "audio-capture") {
      showMessage("マイクが見つかりません。マイクがつながっているか確認してください。");
    } else {
      showMessage("聞き取れませんでした。マイクに少し近づいて、はっきり言ってみよう。");
    }
  }

  /* ---------- 終了画面 ---------- */
  function showResult() {
    stopListening(true);
    if (TTS) window.speechSynthesis.cancel();
    const left = [];
    state.session.forEach((item, i) => {
      const r = state.results[i];
      if (!r || !r.allOk) left.push({ item, result: r });
    });

    el.wrongList.innerHTML = "";
    if (left.length) {
      el.resultLead.textContent = "赤い単語が残った文を、もう一度練習してみよう。";
      left.forEach(({ item, result }) => {
        const li = document.createElement("li");
        const p = document.createElement("div");
        p.className = "w-sentence";
        const words = result ? result.words : item.text.split(/\s+/).map((t) => ({ text: t, ok: null }));
        words.forEach((w, k) => {
          if (k > 0) p.appendChild(document.createTextNode(" "));
          const s = document.createElement("span");
          s.textContent = w.text;
          if (w.ok === false) s.className = "w-ng";
          p.appendChild(s);
        });
        li.appendChild(p);
        if (!result) {
          const note = document.createElement("div");
          note.className = "w-note";
          note.textContent = "まだ言っていない文";
          li.appendChild(note);
        }
        el.wrongList.appendChild(li);
      });
      el.wrongSection.classList.remove("hidden");
      el.reviewBtn.classList.remove("hidden");
      el.reviewBtn.textContent = `この ${left.length} 文だけもう一度`;
      state.leftover = left.map(({ item }) => item);
    } else {
      el.resultLead.textContent = "全部の文で、すべての単語が伝わりました！";
      el.wrongSection.classList.add("hidden");
      el.reviewBtn.classList.add("hidden");
      state.leftover = [];
    }
    showScreen("result");
  }

  /* ---------- イベント ---------- */
  el.unitOptions.addEventListener("click", (e) => {
    const b = e.target.closest(".choice-btn");
    if (!b) return;
    state.unitIdx = Number(b.dataset.idx);
    renderUnitOptions();
    renderPartOptions();
  });

  el.partOptions.addEventListener("click", (e) => {
    const b = e.target.closest(".count-btn");
    if (!b) return;
    state.partSel = b.dataset.value;
    renderPartOptions();
  });

  el.startBtn.addEventListener("click", () => startSession(buildSession()));

  el.sentence.addEventListener("click", (e) => {
    const w = e.target.closest(".word");
    if (!w || state.listening) return;
    speak(w.dataset.say);
  });

  el.modelBtn.addEventListener("click", () => speak(state.session[state.idx].text));

  el.micBtn.addEventListener("click", () => {
    if (state.listening) stopListening(false);
    else startListening();
  });

  el.prevBtn.addEventListener("click", () => {
    if (state.idx === 0) return;
    stopListening(true);
    state.idx--;
    renderSentence();
  });

  el.nextBtn.addEventListener("click", () => {
    stopListening(true);
    if (state.idx === state.session.length - 1) {
      showResult();
      return;
    }
    state.idx++;
    renderSentence();
  });

  el.reviewBtn.addEventListener("click", () => {
    if (state.leftover && state.leftover.length) startSession(state.leftover.slice());
  });
  el.retryBtn.addEventListener("click", () => startSession(buildSession()));
  el.homeBtn.addEventListener("click", () => showScreen("start"));

  /* ---------- 初期化 ---------- */
  if (TTS) {
    pickVoice();
    window.speechSynthesis.onvoiceschanged = pickVoice;
  }
  loadData();
})();

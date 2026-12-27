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
    micTestBtn: $("mic-test-btn"),
    micMeter: $("mic-meter"),
    micMeterFill: $("mic-meter-fill"),
    micTestStatus: $("mic-test-status"),
    micStartNote: $("mic-start-note"),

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

  const WAIT_START_MS = 10000; // 押してから話し始めるまで待つ時間
  const SILENCE_MS = 3500;     // 話したあと、黙ってからこの時間で自動的に止める
  const MAX_LISTEN_MS = 45000; // 1回に聞く最長の時間

  const state = {
    units: [],
    aliases: {},
    skip: new Set(),       // 判定しない単語（日本語の名前など）
    ttsSpell: [],          // [正規表現, お手本で読ませるつづり]
    unitSel: [0],          // 選んだ Unit の番号（いつも1つ以上）
    partSel: null,         // 選んだパートの名前の一覧（空 = 全部）。最初は先頭のパート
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
      // 日本語の名前・言葉：判定しない単語と、お手本で読ませるつづり
      const jp = data.japanese || {};
      state.skip = new Set();
      state.ttsSpell = [];
      Object.keys(jp).forEach((word) => {
        if (word.startsWith("_")) return;
        state.skip.add(OndokuMatch.normalizeWord(word));
        if (jp[word]) state.ttsSpell.push([new RegExp(`\\b${word}\\b`, "gi"), jp[word]]);
      });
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
  // 複数選択：押すたびに入れたり外したりする
  function toggle(list, value) {
    return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
  }

  // 選んだ Unit（教科書の順）
  function selectedUnits() {
    return state.units.filter((u, i) => state.unitSel.includes(i));
  }

  function renderUnitOptions() {
    el.unitOptions.innerHTML = "";
    state.units.forEach((u, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "choice-btn" + (state.unitSel.includes(i) ? " is-selected" : "");
      b.setAttribute("aria-pressed", String(state.unitSel.includes(i)));
      b.dataset.idx = String(i);
      b.innerHTML = `<span class="choice-main"></span><span class="choice-sub"></span>`;
      b.querySelector(".choice-main").textContent = `${u.label}  ${u.title}`;
      b.querySelector(".choice-sub").textContent = u.pages || "";
      el.unitOptions.appendChild(b);
    });
  }

  function renderPartOptions() {
    el.partOptions.innerHTML = "";
    const names = [...new Set(selectedUnits().flatMap((u) => u.parts.map((p) => p.name)))];
    if (state.partSel === null) state.partSel = names.slice(0, 1);
    state.partSel = state.partSel.filter((n) => names.includes(n));
    const opts = names.map((n) => ({ value: n, label: n }));
    opts.push({ value: "", label: "全部" });
    opts.forEach((o) => {
      const b = document.createElement("button");
      b.type = "button";
      const isSelected = o.value === "" ? state.partSel.length === 0 : state.partSel.includes(o.value);
      b.className = "count-btn" + (isSelected ? " is-selected" : "");
      b.setAttribute("aria-pressed", String(isSelected));
      b.dataset.value = o.value;
      b.textContent = o.label;
      el.partOptions.appendChild(b);
    });
  }

  function buildSession() {
    const units = selectedUnits();
    const list = [];
    units.forEach((u) => {
      u.parts.filter((p) => state.partSel.length === 0 || state.partSel.includes(p.name)).forEach((p) => {
        // Unit を2つ以上選んだときは、どの Unit の文かも出す
        const partName = units.length > 1 ? `${u.label} ${p.name}` : p.name;
        p.sentences.forEach((s) => list.push({ text: s.text, speaker: s.speaker || "", partName }));
      });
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

  // まだ言っていない文の単語（判定しない単語には印をつける）
  function plainWords(text) {
    return text.split(/\s+/).filter(Boolean).map((t) => ({
      text: t,
      ok: null,
      skip: OndokuMatch.isSkipWord(t, state.skip),
    }));
  }

  function renderWords(words, live) {
    el.sentence.innerHTML = "";
    words.forEach((w, i) => {
      if (i > 0) el.sentence.appendChild(document.createTextNode(" "));
      const span = document.createElement("span");
      span.className = "word";
      if (w.skip) {
        span.classList.add("is-jp");
        span.title = "日本語の名前・言葉は判定しません";
      } else {
        if (w.ok === true) span.classList.add("is-ok");
        if (w.ok === false && !live) span.classList.add("is-ng");
      }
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
      renderWords(plainWords(item.text), false);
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
      let spoken = text;
      state.ttsSpell.forEach(([re, spell]) => { spoken = spoken.replace(re, spell); });
      const u = new SpeechSynthesisUtterance(spoken);
      u.lang = "en-US";
      if (voice) u.voice = voice;
      u.rate = el.slowCheck.checked ? 0.6 : 0.9;
      window.speechSynthesis.speak(u);
    } catch (err) {
      console.warn("音声再生に失敗しました:", err);
    }
  }

  /* ---------- 音声認識 ----------
     ・押してから話し始めるまでは WAIT_START_MS 待つ
     ・話し始めたら、黙ってから SILENCE_MS たったら止める
     ・ブラウザが途中で勝手に聞き取りを終えたら、つなげて聞き直す
     ・全部で MAX_LISTEN_MS まで。ボタンをもう一度押せばいつでも止まる */
  let rec = null;
  let session = null;      // 1回の「言ってみる」の状態
  let silenceTimer = null;
  let maxTimer = null;

  function setMicIdle() {
    state.listening = false;
    el.micBtn.classList.remove("is-listening");
    el.micLabel.textContent = state.results[state.idx] ? "もう一度言ってみる" : "言ってみる";
    el.micBtn.disabled = !SR;
  }

  function allSegments() {
    if (!session) return [];
    const segs = session.done.concat(session.finalsByIndex.filter(Boolean));
    if (session.interim.trim()) segs.push([session.interim.trim()]);
    return segs;
  }

  function candidates() {
    const segs = allSegments();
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

  function setListenStatus(text) {
    el.heard.textContent = text;
    el.heard.classList.remove("hidden");
  }

  function armSilenceTimer() {
    clearTimeout(silenceTimer);
    const wait = session && session.heardSomething ? SILENCE_MS : WAIT_START_MS;
    silenceTimer = setTimeout(() => stopListening(false), wait);
  }

  function openRecognizer() {
    const item = state.session[state.idx];
    const thisRec = new SR();
    rec = thisRec;
    rec.lang = "en-US";
    rec.interimResults = true;
    rec.continuous = true;
    rec.maxAlternatives = 5;

    const markHeard = () => {
      if (!session.heardSomething) {
        session.heardSomething = true;
        setListenStatus("聞こえています…");
      }
    };

    rec.onspeechstart = () => {
      if (rec !== thisRec) return;
      markHeard();
      armSilenceTimer();
    };

    rec.onresult = (e) => {
      if (rec !== thisRec) return;
      session.interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) {
          const alts = [];
          for (let a = 0; a < r.length; a++) alts.push(r[a].transcript);
          session.finalsByIndex[i] = alts;
        } else {
          session.interim += r[0].transcript + " ";
        }
      }
      markHeard();
      const segs = allSegments();
      if (segs.length) setListenStatus("聞こえています：" + segs.map((x) => x[0]).join(" "));
      const best = OndokuMatch.evaluateBest(item.text, candidates(), state.aliases, state.skip);
      if (best) {
        renderWords(best.words, true);
        if (best.allOk) {
          stopListening(false);
          return;
        }
      }
      armSilenceTimer();
    };

    rec.onerror = (e) => {
      if (rec !== thisRec) return;
      const err = e.error || "error";
      // 黙っていた・中断されただけなら、聞き直しを続ける
      if (err === "no-speech" || err === "aborted") return;
      session.error = err;
      session.stopping = true;
    };

    rec.onend = () => {
      if (rec !== thisRec) return;
      // この回で確定した分を取っておく
      session.done = session.done.concat(session.finalsByIndex.filter(Boolean));
      if (session.interim.trim()) session.done.push([session.interim.trim()]);
      session.finalsByIndex = [];
      session.interim = "";

      const micError = ["not-allowed", "service-not-allowed", "audio-capture"].includes(session.error);
      if (micError && !session.micRetried && state.listening) {
        // マイクが使えなくなっていたら、一度だけ開き直して聞き直す
        session.micRetried = true;
        session.error = "";
        session.stopping = false;
        releaseMic();
        ensureMic().then((ok) => {
          if (!ok || !state.listening || !session) {
            if (state.listening) finishListening();
            return;
          }
          try { openRecognizer(); } catch (err) { console.warn(err); finishListening(); }
        });
        return;
      }

      const timeLeft = Date.now() < session.deadline;
      session.restarts++;
      if (!session.stopping && timeLeft && state.listening && session.restarts <= 10) {
        // ブラウザが勝手に終えたので、もう一度聞き始める
        try {
          openRecognizer();
          return;
        } catch (err) {
          console.warn(err);
        }
      }
      clearTimeout(silenceTimer);
      clearTimeout(maxTimer);
      if (!state.listening) return;
      finishListening();
    };

    rec.start();
  }

  async function startListening() {
    if (!SR || state.listening) return;
    if (TTS) window.speechSynthesis.cancel();
    if (!micIsLive()) {
      const ok = await ensureMic();
      if (!ok) return;
    }

    const item = state.session[state.idx];
    session = {
      done: [],
      finalsByIndex: [],
      interim: "",
      heardSomething: false,
      stopping: false,
      error: "",
      restarts: 0,
      micRetried: false,
      deadline: Date.now() + MAX_LISTEN_MS,
    };

    try {
      openRecognizer();
    } catch (err) {
      console.warn(err);
      showMessage("音声認識を始められませんでした。ページを読み込み直して、もう一度試してください。");
      return;
    }
    state.listening = true;
    el.micBtn.classList.add("is-listening");
    el.micLabel.textContent = "聞いています…（読み終わったらタップ）";
    el.feedback.className = "feedback hidden";
    setListenStatus("どうぞ、読んでください");
    renderWords(plainWords(item.text), true);
    armSilenceTimer();
    maxTimer = setTimeout(() => stopListening(false), MAX_LISTEN_MS);
  }

  // discard = true のときは結果を捨てて止める（画面を移るときなど）
  function stopListening(discard) {
    clearTimeout(silenceTimer);
    clearTimeout(maxTimer);
    if (!rec) return;
    const r = rec;
    if (session) session.stopping = true;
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
    const best = OndokuMatch.evaluateBest(item.text, candidates(), state.aliases, state.skip);
    const gotError = session ? session.error : "";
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
    else renderWords(plainWords(item.text), false);

    if (gotError === "not-allowed" || gotError === "service-not-allowed") {
      showMessage("マイクが使えません。ブラウザのアドレスバーの近くにあるマイクの設定で「許可」にしてください。Safariの場合は、Macの「システム設定」で音声入力（Siri）がオンになっているかも確認してください。");
    } else if (gotError === "network") {
      showMessage("音声認識にはインターネット接続が必要です。接続を確認して、もう一度試してください。");
    } else if (gotError === "audio-capture") {
      showMessage("マイクが見つかりません。マイクがつながっているか確認してください。（Mac mini には本体にマイクがありません）");
    } else if (gotError) {
      showMessage(`音声認識でエラーが出ました（${gotError}）。もう一度試してください。`);
    } else {
      showMessage("声が聞こえませんでした。はじめの画面の「マイクのテスト」で、声に合わせてバーが動くか確かめてみてください。");
    }
  }

  /* ---------- マイクの許可 ----------
     スタートを押したときにマイクを開いて許可を取り、練習している間は開いたままにする。
     閉じてしまうと、ブラウザ（特に Safari）によっては次の文でマイクが使えなくなるため。
     終了画面・はじめの画面に戻ったら閉じる。 */
  let micStream = null;

  function micIsLive() {
    return !!micStream && micStream.getAudioTracks().some((t) => t.readyState === "live");
  }

  async function ensureMic() {
    if (!SR) return true;
    if (micIsLive()) return true;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return true;
    el.micStartNote.classList.add("hidden");
    try {
      releaseMic();
      micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      return true;
    } catch (err) {
      const name = err && err.name;
      const msg = (name === "NotFoundError" || name === "OverconstrainedError")
        ? "マイクが見つかりません。マイクをつないでから、もう一度試してください（Mac mini には本体にマイクがありません）。"
        : "マイクの使用が許可されませんでした。ブラウザでこのページのマイクを「許可」にしてから、もう一度試してください。";
      el.micStartNote.textContent = msg;
      el.micStartNote.classList.remove("hidden");
      if (!el.screenQuiz.classList.contains("hidden")) showMessage(msg);
      return false;
    }
  }

  function releaseMic() {
    if (micStream) micStream.getTracks().forEach((t) => t.stop());
    micStream = null;
  }

  /* ---------- マイクのテスト ---------- */
  let micTest = null;
  async function runMicTest() {
    if (micTest) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      el.micTestStatus.textContent = "このブラウザではマイクのテストができません。";
      return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      el.micTestStatus.textContent = err && err.name === "NotFoundError"
        ? "マイクが見つかりません。マイクをつないでください（Mac mini には本体にマイクがありません）。"
        : "マイクの使用が許可されていません。ブラウザの設定でマイクを「許可」にしてください。";
      return;
    }
    const track = stream.getAudioTracks()[0];
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const src = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    src.connect(analyser);
    const buf = new Uint8Array(analyser.fftSize);
    let peak = 0;
    micTest = { stream, ctx };
    el.micTestBtn.disabled = true;
    el.micMeter.classList.remove("hidden");
    el.micTestStatus.textContent = `使っているマイク：${(track && track.label) || "（名前不明）"}　何か話してみてください…`;

    const endAt = Date.now() + 6000;
    const tick = () => {
      analyser.getByteTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) {
        const v = (buf[i] - 128) / 128;
        sum += v * v;
      }
      const level = Math.min(1, Math.sqrt(sum / buf.length) * 6);
      peak = Math.max(peak, level);
      el.micMeterFill.style.width = `${Math.round(level * 100)}%`;
      if (Date.now() < endAt) {
        requestAnimationFrame(tick);
        return;
      }
      stream.getTracks().forEach((t) => t.stop());
      ctx.close();
      micTest = null;
      el.micTestBtn.disabled = false;
      el.micMeterFill.style.width = "0%";
      el.micTestStatus.textContent = peak > 0.15
        ? "✅ マイクに声が届いています。"
        : "⚠️ 声がほとんど届いていません。マイクの接続や、Macの「システム設定」→「サウンド」→「入力」でマイクが選ばれているか確認してください。";
    };
    tick();
  }

  /* ---------- 終了画面 ---------- */
  function showResult() {
    releaseMic();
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
        const words = result ? result.words : plainWords(item.text);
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
    const sel = toggle(state.unitSel, Number(b.dataset.idx));
    if (sel.length === 0) return; // Unit は1つ以上選んでおく
    state.unitSel = sel;
    renderUnitOptions();
    renderPartOptions();
  });

  el.partOptions.addEventListener("click", (e) => {
    const b = e.target.closest(".count-btn");
    if (!b) return;
    state.partSel = b.dataset.value === "" ? [] : toggle(state.partSel, b.dataset.value);
    renderPartOptions();
  });

  el.startBtn.addEventListener("click", async () => {
    if (el.startBtn.disabled) return;
    el.startBtn.disabled = true;
    el.startBtn.textContent = "マイクを準備しています…";
    const ok = await ensureMic();
    el.startBtn.disabled = false;
    el.startBtn.textContent = "スタート";
    if (ok) startSession(buildSession());
  });
  el.micTestBtn.addEventListener("click", runMicTest);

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
  el.homeBtn.addEventListener("click", () => {
    releaseMic();
    showScreen("start");
  });

  /* ---------- 初期化 ---------- */
  if (TTS) {
    pickVoice();
    window.speechSynthesis.onvoiceschanged = pickVoice;
  }
  loadData();
})();

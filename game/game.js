/* Lockstep Ladder — original word-ladder game with a lock twist.
   No network, no libraries, no randomness in gameplay except a seeded
   PRNG (mulberry32) used only for the once-per-level Shuffle Lock. */
(function () {
  "use strict";

  var WORD_SET = new Set(WORDS);
  var TIME_LIMIT = 100;

  var params = new URLSearchParams(location.search);
  var seed = parseInt(params.get("seed") || "1", 10);
  if (!seed) seed = 1;
  var shot = params.get("shot") || "";

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  var rng = mulberry32(seed);

  var state = {
    screen: "title", // title | play | win | fail | done
    levelIndex: 0,
    history: [],
    current: [],
    selected: 0,
    lockPos: 0,
    shuffleUsed: false,
    timeLeft: TIME_LIMIT,
    score: 0,
    streak: 0,
    timerId: null,
    message: "",
    lastGain: null // {base, time, streak, total}
  };

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function level() { return LEVELS[state.levelIndex]; }

  function firstUnlocked() {
    for (var i = 0; i < 4; i++) if (i !== state.lockPos) return i;
    return 0;
  }

  function loadLevel(idx) {
    var lv = LEVELS[idx];
    state.levelIndex = idx;
    state.history = [lv.start];
    state.current = lv.start.split("");
    state.lockPos = lv.lock;
    state.shuffleUsed = false;
    state.timeLeft = TIME_LIMIT;
    state.selected = firstUnlocked();
    state.message = "";
    state.screen = "play";
    stopTimer();
    renderAll();
  }

  function startTimer() {
    stopTimer();
    if (shot) return; // frozen clock in screenshot mode
    state.timerId = setInterval(function () {
      state.timeLeft -= 1;
      renderTimer();
      if (state.timeLeft <= 0) {
        stopTimer();
        failLevel();
      }
    }, 1000);
  }
  function stopTimer() {
    if (state.timerId !== null) { clearInterval(state.timerId); state.timerId = null; }
  }

  function setMessage(msg) {
    state.message = msg;
    $("message").textContent = msg;
  }

  /* ---------- rendering ---------- */

  function renderTimer() {
    var bar = $("timer-fill");
    var pct = Math.max(0, state.timeLeft) / TIME_LIMIT * 100;
    bar.style.width = pct + "%";
    bar.className = "timer-fill" + (state.timeLeft <= 15 ? " danger" : state.timeLeft <= 30 ? " warn" : "");
    var m = Math.floor(Math.max(0, state.timeLeft) / 60);
    var s = Math.max(0, state.timeLeft) % 60;
    $("timer-text").textContent = m + ":" + (s < 10 ? "0" : "") + s;
  }

  function tile(letter, opts) {
    var t = el("div", "tile");
    if (opts.locked) t.classList.add("locked");
    if (opts.selected) t.classList.add("selected");
    if (opts.changed) t.classList.add("changed");
    if (opts.target) t.classList.add("target-tile");
    var s = el("span", "tile-letter", letter);
    t.appendChild(s);
    if (opts.locked) {
      var b = el("span", "lock-badge", "\uD83D\uDD12");
      t.appendChild(b);
    }
    return t;
  }

  function renderBoard() {
    var lv = level();
    var board = $("board");
    board.innerHTML = "";
    // history rows
    for (var r = 0; r < state.history.length; r++) {
      var row = el("div", "row history-row");
      var w = state.history[r];
      var prev = r > 0 ? state.history[r - 1] : null;
      for (var i = 0; i < 4; i++) {
        var changed = !!prev && prev[i] !== w[i];
        row.appendChild(tile(w[i], { locked: i === state.lockPos, changed: changed }));
      }
      if (r === 0) row.appendChild(el("span", "row-tag", "START"));
      if (w === lv.target) row.appendChild(el("span", "row-tag good", "TARGET \u2713"));
      board.appendChild(row);
    }
    // current row (editable)
    var cur = el("div", "row current-row");
    for (var j = 0; j < 4; j++) {
      var t = tile(state.current[j], {
        locked: j === state.lockPos,
        selected: j === state.selected && state.screen === "play"
      });
      if (j !== state.lockPos) {
        t.id = "tile-" + j;
        (function (pos) {
          t.addEventListener("click", function () { selectTile(pos); });
        })(j);
      } else {
        t.title = "Locked this level";
      }
      cur.appendChild(t);
    }
    cur.appendChild(el("span", "row-tag", "YOUR MOVE"));
    board.appendChild(cur);
  }

  function renderHeader() {
    var lv = level();
    $("level-label").textContent = "LEVEL " + (state.levelIndex + 1) + " / " + LEVELS.length;
    $("score-value").textContent = state.score;
    $("streak-value").textContent = "x" + state.streak;
    $("start-word").textContent = lv.start;
    $("target-word").textContent = lv.target;
    $("lock-note").textContent = "Position " + (state.lockPos + 1) + " is locked this level";
    var sh = $("shuffle-btn");
    sh.disabled = state.shuffleUsed || state.screen !== "play";
    sh.textContent = state.shuffleUsed ? "Shuffle used" : "\uD83D\uDD00 Shuffle Lock (1x)";
    renderTimer();
    // level progress dots
    var dots = $("level-dots");
    dots.innerHTML = "";
    for (var i = 0; i < LEVELS.length; i++) {
      var d = el("span", "dot" + (i < state.levelIndex ? " done" : i === state.levelIndex ? " current" : ""));
      dots.appendChild(d);
    }
  }

  function renderAll() {
    renderHeader();
    renderBoard();
    setMessage(state.message || "");
  }

  function showOverlay(id) {
    ["title-overlay", "win-overlay", "fail-overlay", "done-overlay"].forEach(function (o) {
      $(o).classList.add("hidden");
    });
    if (id) $(id).classList.remove("hidden");
  }

  /* ---------- gameplay ---------- */

  function selectTile(pos) {
    if (state.screen !== "play") return;
    if (pos === state.lockPos) { setMessage("That letter is locked this level."); return; }
    state.selected = pos;
    renderBoard();
  }

  function typeLetter(ch) {
    if (state.screen !== "play") return;
    if (state.selected === state.lockPos) { setMessage("That letter is locked this level."); return; }
    state.current[state.selected] = ch;
    // advance to next unlocked tile
    for (var k = 1; k <= 4; k++) {
      var nxt = (state.selected + k) % 4;
      if (nxt !== state.lockPos) { state.selected = nxt; break; }
    }
    setMessage("");
    renderBoard();
  }

  function backspace() {
    if (state.screen !== "play") return;
    var prev = state.history[state.history.length - 1];
    if (state.selected === state.lockPos) return;
    state.current[state.selected] = prev[state.selected];
    renderBoard();
  }

  function diffCount(a, b) {
    var d = 0;
    for (var i = 0; i < 4; i++) if (a[i] !== b[i]) d++;
    return d;
  }

  function submitWord() {
    if (state.screen !== "play") return;
    var lv = level();
    var prev = state.history[state.history.length - 1];
    var word = state.current.join("");
    if (word === prev) { setMessage("Change a letter first!"); return; }
    if (diffCount(word, prev) !== 1) { setMessage("Change exactly ONE letter per step."); return; }
    if (!WORD_SET.has(word.toLowerCase())) { setMessage(word + " is not in the word list."); return; }
    state.history.push(word);
    state.current = word.split("");
    state.selected = firstUnlocked();
    if (word === lv.target) {
      winLevel();
    } else {
      setMessage("");
      renderAll();
    }
  }

  function winLevel() {
    stopTimer();
    var base = 100;
    var timeBonus = state.timeLeft;
    var streakBonus = state.streak * 25;
    var total = base + timeBonus + streakBonus;
    state.score += total;
    state.streak += 1;
    state.lastGain = { base: base, time: timeBonus, streak: streakBonus, total: total };
    state.screen = "win";
    $("win-title").textContent = "LEVEL " + (state.levelIndex + 1) + " CLEAR!";
    $("win-sub").textContent = level().start + " \u2192 " + level().target +
      " in " + (state.history.length - 1) + " steps";
    $("gain-base").textContent = "+" + base;
    $("gain-time").textContent = "+" + timeBonus + "  (" + state.timeLeft + "s left)";
    $("gain-streak").textContent = "+" + streakBonus + "  (streak x" + state.streak + ")";
    $("gain-total").textContent = "+" + total;
    $("win-score").textContent = "SCORE " + state.score;
    $("next-btn").textContent = state.levelIndex + 1 >= LEVELS.length ? "SEE FINAL RESULTS" : "NEXT LEVEL \u25B6";
    renderAll();
    showOverlay("win-overlay");
  }

  function failLevel() {
    stopTimer();
    state.streak = 0;
    state.screen = "fail";
    $("fail-sub").textContent = "Level " + (state.levelIndex + 1) + ": " +
      level().start + " \u2192 " + level().target + " — time ran out.";
    renderAll();
    showOverlay("fail-overlay");
  }

  function shuffleLock() {
    if (state.screen !== "play") return;
    if (state.shuffleUsed) { setMessage("Shuffle already used this level."); return; }
    var lv = level();
    var cur = state.current.join("");
    var candidates = [];
    for (var p = 0; p < 4; p++) {
      if (p !== state.lockPos && cur[p] === lv.target[p]) candidates.push(p);
    }
    if (candidates.length === 0) {
      setMessage("No safe lock to swap to right now.");
      return;
    }
    var pick = candidates[Math.floor(rng() * candidates.length)];
    state.lockPos = pick;
    state.shuffleUsed = true;
    if (state.selected === pick) state.selected = firstUnlocked();
    setMessage("Lock moved to position " + (pick + 1) + "! The old spot is free now.");
    renderAll();
  }

  function nextLevel() {
    if (state.levelIndex + 1 >= LEVELS.length) {
      state.screen = "done";
      $("done-score").textContent = "FINAL SCORE " + state.score;
      $("done-sub").textContent = "You climbed all 12 ladders. Streak x" + state.streak + ".";
      renderAll();
      showOverlay("done-overlay");
      return;
    }
    loadLevel(state.levelIndex + 1);
    showOverlay(null);
    startTimer();
  }

  function retryLevel() {
    loadLevel(state.levelIndex);
    showOverlay(null);
    startTimer();
  }

  function startGame() {
    state.score = 0;
    state.streak = 0;
    loadLevel(0);
    showOverlay(null);
    startTimer();
  }

  /* ---------- keyboard ---------- */

  var KEY_ROWS = ["QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"];
  function buildKeyboard() {
    var kb = $("keyboard");
    KEY_ROWS.forEach(function (row) {
      var r = el("div", "kb-row");
      row.split("").forEach(function (ch) {
        var k = el("button", "key", ch);
        k.setAttribute("data-key", ch);
        k.addEventListener("click", function () { typeLetter(ch); });
        r.appendChild(k);
      });
      kb.appendChild(r);
    });
    var r2 = el("div", "kb-row");
    var enter = el("button", "key wide", "ENTER \u23CE");
    enter.id = "enter-key";
    enter.addEventListener("click", submitWord);
    var bs = el("button", "key wide", "\u232B");
    bs.id = "back-key";
    bs.addEventListener("click", backspace);
    r2.appendChild(enter);
    r2.appendChild(bs);
    kb.appendChild(r2);
  }

  document.addEventListener("keydown", function (e) {
    if (state.screen !== "play") {
      if (e.key === "Enter" && (state.screen === "title" || state.screen === "win" || state.screen === "fail" || state.screen === "done")) {
        if (state.screen === "title") startGame();
        else if (state.screen === "win") nextLevel();
        else if (state.screen === "fail") retryLevel();
        else startGame();
      }
      return;
    }
    if (/^[a-zA-Z]$/.test(e.key)) {
      typeLetter(e.key.toUpperCase());
    } else if (e.key === "Enter") {
      submitWord();
    } else if (e.key === "Backspace") {
      backspace();
      e.preventDefault();
    } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      var dir = e.key === "ArrowLeft" ? -1 : 1;
      for (var k = 1; k <= 4; k++) {
        var nxt = (state.selected + dir * k + 8) % 4;
        if (nxt !== state.lockPos) { state.selected = nxt; break; }
      }
      renderBoard();
    }
  });

  /* ---------- wiring & screenshot mode ---------- */

  function init() {
    buildKeyboard();
    $("start-btn").addEventListener("click", startGame);
    $("how-btn").addEventListener("click", function () {
      $("how-panel").classList.toggle("hidden");
    });
    $("shuffle-btn").addEventListener("click", shuffleLock);
    $("restart-btn").addEventListener("click", retryLevel);
    $("next-btn").addEventListener("click", nextLevel);
    $("retry-btn").addEventListener("click", retryLevel);
    $("again-btn").addEventListener("click", startGame);
    $("title-again-btn").addEventListener("click", startGame);

    if (shot === "start") {
      state.screen = "title";
      loadLevel(0);
      state.screen = "title";
      showOverlay("title-overlay");
      $("how-panel").classList.remove("hidden");
      renderAll();
    } else if (shot === "play") {
      loadLevel(0);
      state.history = ["COLD", "CORD"];
      state.current = "CARD".split("");
      state.selected = 1;
      state.timeLeft = 62;
      state.message = "";
      showOverlay(null);
      renderAll();
    } else if (shot === "end") {
      loadLevel(0);
      state.history = ["COLD", "CORD", "CARD", "CARE"];
      state.current = "CARE".split("");
      state.timeLeft = 62;
      state.score = 187;
      state.streak = 1;
      state.lastGain = { base: 100, time: 62, streak: 25, total: 187 };
      state.screen = "win";
      $("win-title").textContent = "LEVEL 1 CLEAR!";
      $("win-sub").textContent = "COLD \u2192 CARE in 3 steps";
      $("gain-base").textContent = "+100";
      $("gain-time").textContent = "+62  (62s left)";
      $("gain-streak").textContent = "+25  (streak x1)";
      $("gain-total").textContent = "+187";
      $("win-score").textContent = "SCORE 187";
      $("next-btn").textContent = "NEXT LEVEL \u25B6";
      renderAll();
      showOverlay("win-overlay");
    } else {
      loadLevel(0);
      state.screen = "title";
      showOverlay("title-overlay");
      renderAll();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();

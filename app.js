{
const $ = id => document.getElementById(id);
const L = window.LANGS;
const esc = s => String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
window.addEventListener("error", e => { try { dlog("頁面錯誤", e.message, "@" + e.lineno); } catch (x) {} const b = $("err"); b.style.display = "block"; b.textContent = "頁面錯誤（請截圖給 Claude）：" + (e.message || e) + " @" + (e.lineno || ""); });

/* ---------- 儲存 ---------- */
const KEY = "langspeak.v1";
const RATES = { slow: 0.5, mid: 0.7, norm: 0.95 };
const INTERVALS = [1, 3, 7];
const GOALS = [10, 20, 30];
let S;
const isObj = o => !!o && typeof o === "object" && !Array.isArray(o);
// 讀進來的資料（localStorage 或使用者貼上的備份）一律驗證，避免壞資料讓畫面掛掉或塞入 HTML
function sanitize(d) {
  d = isObj(d) ? d : {};
  const out = { lang: "id", lv: 1, speed: "mid", goal: 20, days: {}, passed: {}, review: {}, bk: "" };
  if (typeof d.lang === "string" && Object.prototype.hasOwnProperty.call(L, d.lang)) out.lang = d.lang;
  if (typeof d.speed === "string" && Object.prototype.hasOwnProperty.call(RATES, d.speed)) out.speed = d.speed;
  if (GOALS.includes(Number(d.goal))) out.goal = Number(d.goal);
  if ([1, 2, 3].includes(Number(d.lv))) out.lv = Number(d.lv);
  const dateRe = /^\d{4}-\d{2}-\d{2}$/;
  if (typeof d.bk === "string" && dateRe.test(d.bk)) out.bk = d.bk;
  if (isObj(d.days)) for (const k of Object.keys(d.days)) { const n = Number(d.days[k]); if (dateRe.test(k) && n >= 0 && n < 1e6) out.days[k] = Math.floor(n); }
  if (isObj(d.passed)) for (const k of Object.keys(d.passed)) if (k.includes("|") && d.passed[k]) out.passed[k] = 1;
  if (isObj(d.review)) for (const k of Object.keys(d.review)) {
    const r = d.review[k];
    if (k.includes("|") && isObj(r) && typeof r.due === "string" && dateRe.test(r.due)) out.review[k] = { due: r.due, step: Math.max(0, Math.min(INTERVALS.length - 1, Math.floor(Number(r.step)) || 0)) };
  }
  return out;
}
function load() {
  let d = {};
  try { d = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { d = {}; }
  S = sanitize(d);
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast("無法儲存進度（瀏覽器限制）"); } }
load();
// 請 Safari 把這個網站的資料標成「保存」，降低一週沒開就被清掉的機會（Safari 不一定同意）
try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (e) {}

const pad = n => String(n).padStart(2, "0");
const dstr = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const today = () => dstr(new Date());

/* ---------- 診斷紀錄：錄音／示範音／辨識／評分的事件，存在手機上，設定裡可複製給 Claude ---------- */
const VER = "11/30e", LOGK = "langspeak.log", LOG_MAX = 600;
let LOG = []; try { LOG = JSON.parse(localStorage.getItem(LOGK) || "[]"); } catch (e) { LOG = []; } if (!Array.isArray(LOG)) LOG = [];
let logT = 0;
function dlog(...a) {
  const d = new Date();
  LOG.push(pad(d.getMonth() + 1) + "/" + pad(d.getDate()) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds()) + "." + String(d.getMilliseconds()).padStart(3, "0") + " " + a.filter(x => x !== "" && x != null).join(" "));
  if (LOG.length > LOG_MAX) LOG.splice(0, LOG.length - LOG_MAX);
  clearTimeout(logT); logT = setTimeout(() => { try { localStorage.setItem(LOGK, JSON.stringify(LOG)); } catch (e) {} }, 300);
}
const clip = (t, n = 40) => { t = String(t || ""); return t.length > n ? t.slice(0, n) + "…" : t; };
dlog("── 開啟頁面", "版本", VER);

const addDays = (s, n) => { const [y, m, d] = s.split("-").map(Number); return dstr(new Date(y, m - 1, d + n, 12)); }; // 用中午，避開夏令時間在午夜跳時

function countToday() { return S.days[today()] || 0; }
function streak() {
  let d = today(), n = 0;
  if ((S.days[d] || 0) < S.goal) d = addDays(d, -1);
  while ((S.days[d] || 0) >= S.goal) { n++; d = addDays(d, -1); }
  return n;
}
function addPass() { const t = today(); S.days[t] = (S.days[t] || 0) + 1; }

/* ---------- 文字處理 ---------- */
// 去掉所有標點（含 iOS 可能吐出的 ; : … “ ” 等），撇號直接刪除，保留字母、聲調符號與數字
const norm = s => String(s).toLowerCase().normalize("NFC").replace(/['’`]/g, "").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
const ID_N = ["nol","satu","dua","tiga","empat","lima","enam","tujuh","delapan","sembilan"];
const VI_N = ["không","một","hai","ba","bốn","năm","sáu","bảy","tám","chín"];
function numWords(lang, n) {
  n = Number(n);
  if (!(Number.isInteger(n) && n >= 0 && n < 1000000)) return String(n);
  if (n >= 1000) {
    const th = Math.floor(n / 1000), r = n % 1000;
    if (lang === "id") return (th === 1 ? "seribu" : numWords(lang, th) + " ribu") + (r ? " " + numWords(lang, r) : "");
    return numWords(lang, th) + " nghìn" + (r ? " " + (r < 100 ? "không trăm " + (r < 10 ? "linh " + VI_N[r] : numWords(lang, r)) : numWords(lang, r)) : "");
  }
  if (lang === "id") {
    if (n < 10) return ID_N[n];
    if (n === 10) return "sepuluh"; if (n === 11) return "sebelas"; if (n < 20) return ID_N[n - 10] + " belas";
    if (n < 100) { const t = Math.floor(n / 10), u = n % 10; return (t === 1 ? "sepuluh" : ID_N[t] + " puluh") + (u ? " " + ID_N[u] : ""); }
    const h = Math.floor(n / 100), r = n % 100; return (h === 1 ? "seratus" : ID_N[h] + " ratus") + (r ? " " + numWords(lang, r) : "");
  }
  if (n < 10) return VI_N[n];
  if (n < 20) { const u = n % 10; return "mười" + (u ? " " + (u === 5 ? "lăm" : VI_N[u]) : ""); }
  if (n < 100) { const t = Math.floor(n / 10), u = n % 10; return VI_N[t] + " mươi" + (u ? " " + (u === 1 ? "mốt" : u === 5 ? "lăm" : VI_N[u]) : ""); }
  const h = Math.floor(n / 100), r = n % 100; return VI_N[h] + " trăm" + (r ? " " + (r < 10 ? "linh " + VI_N[r] : numWords(lang, r)) : "");
}
// digits=true：多位數改成一個一個數字念（抄表度數常這樣念，iOS 會把「satu dua tiga empat」寫成 1234）
function heardWords(lang, s, digits) {
  // 貨幣與時間：Rp50.000 → 50000、100.000đ → 100000 đồng、7h30 → 7 giờ 30
  s = String(s).replace(/\brp\.?\s*/gi, "");
  if (lang === "vi") s = s.replace(/(\d)\s*(?:đ|vnđ|vnd)(?![\p{L}])/giu, "$1 đồng").replace(/(\d+)\s*h\s*(\d*)(?![\p{L}])/giu, (m, a, b) => a + " giờ" + (b ? " " + b : "")).replace(/(\d+):(\d{2})/g, (m, a, b) => a + " giờ" + (b === "00" ? "" : " " + b));
  const ws = norm(s.replace(/(\d)[.,](?=\d{3}(?!\d))/g, "$1")).split(" ").filter(Boolean);
  const al = L[lang].alias || {};
  return ws.flatMap(w => al[w] ? al[w].split(" ") : [w]).flatMap(w => !/^\d+$/.test(w) ? [w] : digits && w.length > 1 ? [...w].map(c => numWords(lang, c)) : numWords(lang, w).split(" "));
}
/* ---------- 日語／韓語：逐字比對 ---------- */
// 片假名轉平假名、全形轉半形、去掉空白與標點，只留字
const kata2hira = s => s.replace(/[\u30a1-\u30f6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
const normC = s => kata2hira(String(s).normalize("NFKC").toLowerCase()).replace(/[^\p{L}\p{N}]+/gu, "");
// 回傳 target 每個字是否在 heard 裡按順序出現（最長共同子序列）
function lcsMark(a, b) {
  const n = a.length, m = b.length, dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const ok = new Array(n).fill(false); let i = 0, j = 0;
  while (i < n && j < m) { if (a[i] === b[j]) { ok[i] = true; i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) i++; else j++; }
  return ok;
}
function tokenizeC(lang, text) {
  const lex = L[lang].lex || {};
  const has = k => Object.prototype.hasOwnProperty.call(lex, k);
  const out = [];
  if (lang === "ko") { // 韓語有空格：一個語節一個字卡
    for (const raw of text.split(/\s+/)) { const w = raw.replace(/[^\p{L}\p{N}]+/gu, ""); if (w) out.push({ w, k: w, m: has(w) ? lex[w][0] : "", h: "" }); }
    return mergeSingles(out, " ");
  }
  // 日語沒有空格：依詞庫從左到右取最長的詞，詞庫沒有的字併成一塊
  // 全是假名的詞只在「詞的開頭」比對（句首、標點後、上一個詞剛結束），避免從「いかが」裡切出「はい」
  // 感嘆詞（はい、いいえ…）只在句首或標點後才算，避免「これはいくら」切出「はい」
  const keys = Object.keys(lex), maxL = keys.reduce((a, k) => Math.max(a, k.length), 1);
  const kanaOnly = k => /^[\u3040-\u309f\u30a0-\u30ffー]+$/.test(k);
  const chars = [...text]; let i = 0, run = "", atStart = true;
  const isW = c => /[\p{L}\p{N}]/u.test(c);
  const flush = () => { if (run) { out.push({ w: run, k: run, m: "", h: "" }); run = ""; } };
  while (i < chars.length) {
    if (!isW(chars[i])) { flush(); i++; atStart = true; continue; }
    let hit = 0;
    for (let n = Math.min(maxL, chars.length - i); n >= 1; n--) {
      const seg = chars.slice(i, i + n); if (!seg.every(isW)) continue;
      const k = seg.join(""); if (!has(k) || (run && kanaOnly(k) && !JA_PART.has(run))) continue;
      if (JA_INTERJ.has(k) && (!atStart || (i + n < chars.length && isW(chars[i + n])))) continue;
      flush(); out.push({ w: k, k, m: lex[k][0], h: "" }); i += n; hit = 1; atStart = false; break;
    }
    if (!hit) { run += chars[i]; i++; atStart = false; }
  }
  flush();
  return mergeSingles(out, "");
}
const JA_PART = new Set(["は", "を", "が", "に", "で", "へ", "と", "も", "の", "や"]); // 前一塊只剩一個助詞時，後面的假名詞照常切
const JA_INTERJ = new Set(["はい", "いいえ", "ええ", "うん", "ああ", "いや"]);
// 一個字的字卡（助詞「は」「を」、韓語「오」「팔」）辨識幾乎不會對：併到前一張（第一張就併到下一張）
function mergeSingles(toks, sep) {
  const out = [];
  for (const t of toks) {
    if ([...t.w].length === 1 && out.length) { const p = out[out.length - 1]; p.w += sep + t.w; p.k += sep + t.k; if (!p.m) p.m = t.m; continue; }
    out.push(Object.assign({}, t));
  }
  if (out.length > 1 && [...out[0].w].length === 1) { const a = out.shift(); out[0].w = a.w + sep + out[0].w; out[0].k = a.k + sep + out[0].k; out[0].m = a.m && out[0].m ? a.m + "＋" + out[0].m : a.m || out[0].m; }
  return out;
}
/* 日韓數字：iOS 會寫成阿拉伯數字（1500円、15,000원），轉成漢字數字／漢字音再比 */
function jaNum(n) {
  if (n === 0) return "〇";
  const D = "〇一二三四五六七八九", U = [[100000000, "億"], [10000, "万"]];
  const small = x => { let s = ""; for (const [v, c] of [[1000, "千"], [100, "百"], [10, "十"]]) { const d = Math.floor(x / v); if (d) s += (d > 1 ? D[d] : "") + c; x %= v; } return s + (x ? D[x] : ""); };
  let s = ""; for (const [v, c] of U) { const d = Math.floor(n / v); if (d) s += small(d) + c; n %= v; } return s + small(n);
}
function koNum(n) {
  if (n === 0) return "영";
  const D = ["", "일", "이", "삼", "사", "오", "육", "칠", "팔", "구"];
  const small = x => { let s = ""; for (const [v, c] of [[1000, "천"], [100, "백"], [10, "십"]]) { const d = Math.floor(x / v); if (d) s += (d > 1 ? D[d] : "") + c; x %= v; } return s + D[x]; };
  let s = ""; for (const [v, c] of [[100000000, "억"], [10000, "만"]]) { const d = Math.floor(n / v); if (d) s += (d > 1 || c === "억" ? small(d) : "") + c; n %= v; } return s + small(n);
}
// 日語：辨識常把假名寫成漢字（或反過來），兩邊都轉成同一種寫法再比；名字也統一
const JA_SAME = [["美味しい","おいしい"],["下さい","ください"],["分かり","わかり"],["分かる","わかる"],["分から","わから"],["分かっ","わかっ"],["分かれ","わかれ"],["掛か","かか"],["初めまして","はじめまして"],["始めまして","はじめまして"],["御飯","ごはん"],["ご飯","ごはん"],
  ["良い","いい"],["宜しく","よろしく"],["有難う","ありがとう"],["御願い","おねがい"],["お願い","おねがい"],["頂き","いただき"],["頂い","いただい"],["致し","いたし"],["出来","でき"],
  ["綺麗","きれい"],["一寸","ちょっと"],["沢山","たくさん"],["本当","ほんとう"],["是非","ぜひ"],["色々","いろいろ"],["皆さん","みなさん"],["御免","ごめん"],["素敵","すてき"],
  ["凄い","すごい"],["大丈夫","だいじょうぶ"],["何時","なんじ"],["何処","どこ"],["其れ","それ"],["此れ","これ"],["有り","あり"],["在り","あり"],["無い","ない"],["居ます","います"],
  ["george","じょーじ"],["ジョージ","じょーじ"],["劉","りゅう"],["龍","りゅう"],["竜","りゅう"],["田中","たなか"]];
const KO_SAME = [["george","조지"],["예요","에요"]];
function sameC(lang, s) {
  s = String(s).normalize("NFKC").replace(/(\d)[,，](?=\d{3})/g, "$1").toLowerCase();
  s = s.replace(/\d+/g, d => { const n = Number(d); return n > 99999999 ? d : lang === "ja" ? jaNum(n) : lang === "ko" ? koNum(n) : d; });
  for (const [a, b] of lang === "ja" ? JA_SAME : lang === "ko" ? KO_SAME : []) s = s.split(a.toLowerCase()).join(b);
  if (lang === "ja") s = kata2hira(s).split("ジョージ").join("じょーじ");
  return normC(s);
}
function scoreC(lang, target, heard) {
  // 目標句逐張字卡轉寫再接起來，字卡邊界才對得上
  const toks = tokenizeC(lang, target), parts = toks.map(t => [...sameC(lang, t.w)]);
  const T = parts.flat(), ok = lcsMark(T, [...sameC(lang, heard)]);
  const pct = T.length ? Math.round(ok.filter(Boolean).length / T.length * 100) : 0;
  // 字卡層級標示：一塊裡一半以上的字有聽到就算綠
  let p = 0; const words = toks.map((t, ti) => { const n = parts[ti].length, got = ok.slice(p, p + n).filter(Boolean).length; p += n; return { w: t.w, ok: n ? got / n >= 0.5 : true }; });
  return { pct, pass: pct >= 75, words };
}
// 依詞庫斷詞（最長 3 音節）
function tokenize(lang, text) {
  if (L[lang].cjk) return tokenizeC(lang, text);
  const lex = L[lang].lex;
  const has = k => Object.prototype.hasOwnProperty.call(lex, k);
  const raw = text.split(/\s+/).map(w => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")).filter(w => norm(w));
  const low = raw.map(w => norm(w));
  const out = []; let i = 0;
  while (i < raw.length) {
    let hit = 0;
    for (let n = 3; n >= 1; n--) {
      if (i + n > raw.length) continue;
      const k = low.slice(i, i + n).join(" ");
      if (has(k)) { out.push({ w: raw.slice(i, i + n).join(" "), k, m: lex[k][0], h: lex[k][1] }); i += n; hit = 1; break; }
    }
    if (!hit) { out.push({ w: raw[i], k: low[i], m: "", h: "" }); i++; }
  }
  return out;
}
// 日韓用每句的 p（拼音）；印尼越南用詞庫的近似音
const hintOf = (lang, text) => { if (L[lang].cjk) { const x = findItem(lang, text); return x && x.p ? x.p : ""; } return tokenize(lang, text).map(t => t.h || t.w).join("・"); };
// 評分：逐字比對，回傳每字對錯
function score(lang, target, heard) {
  const base = score1(lang, target, heard);
  // 句子可以帶 alt（辨識常見的其他寫法，例如名字）：任一個寫法分數較高就用它，字卡標示跟著過關
  const x = findItem(lang, target), alts = (x && x.alt) || [];
  let best = base;
  for (const a of alts) { const r = score1(lang, a, heard); if (r.pct > best.pct) best = { pct: r.pct, pass: r.pass, words: base.words.map(w => ({ w: w.w, ok: r.pass || w.ok })) }; }
  return best;
}
function score1(lang, target, heard) {
  if (L[lang].cjk) return scoreC(lang, target, heard);
  const al = L[lang].alias || {}; // 目標句也套用同義寫法（例如 iya → ya），不然原文自己唸都對不上
  const want = norm(target).split(" ").filter(Boolean).flatMap(w => al[w] ? al[w].split(" ") : [w]);
  const one = digits => {
    const pool = heardWords(lang, heard, digits);
    const words = want.map(w => { const k = pool.indexOf(w); if (k >= 0) { pool.splice(k, 1); return { w, ok: true }; } return { w, ok: false }; });
    const pct = want.length ? Math.round(words.filter(x => x.ok).length / want.length * 100) : 0;
    return { pct, pass: pct >= 80, words };
  };
  const a = one(false); if (a.pass || !/\d\d/.test(heard)) return a;
  const b = one(true); return b.pct > a.pct ? b : a;
}

/* ---------- 語音 ---------- */
const synth = window.speechSynthesis;
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
// iOS：getVoices() 一開始常是空陣列，要等 voiceschanged 才有；先快取，空的時候每次再抓一次
let voices = [];
function refreshVoices() { try { voices = (synth && synth.getVoices()) || []; } catch (e) { voices = []; } }
function voiceFor(code) {
  if (!synth) return null;
  if (!voices.length) refreshVoices();
  const vs = voices.filter(v => v && v.lang && v.lang.replace("_", "-").toLowerCase().startsWith(code.slice(0, 2).toLowerCase()));
  return vs.find(v => v.lang.replace("_", "-") === code) || vs[0] || null;
}
// iOS：speechSynthesis 第一次 speak() 必須在使用者點擊裡。對話裡「你先說」的單元，第一句示範音是在 setTimeout 裡播的，
// 所以第一次點畫面時先播一個無聲的音解鎖。
// 只在 click 解鎖：touchend 若是滑動畫面，iOS 不算使用者手勢，解鎖會失敗卻被當成已解鎖
let ttsUnlocked = false;
function unlockTTS() {
  if (ttsUnlocked || !synth) return; ttsUnlocked = true;
  try { const u = new SpeechSynthesisUtterance(" "); u.volume = 0; synth.speak(u); } catch (e) {}
}
document.addEventListener("click", unlockTTS, true);
let curU = null, warnedVoice = {}, speakGen = 0;
function speak(text, opt = {}) {
  return new Promise(res => {
    if (!synth) { toast("這支手機不能播示範音"); return res(); }
    const wasRec = !!cur;
    stopRec(true); // 錄音中播示範音會被麥克風收進去，先停掉錄音並丟棄結果
    const busy = synth.speaking || synth.pending;
    if (!opt.queue) synth.cancel();
    try { if (synth.paused) synth.resume(); } catch (e) {}
    // iOS：剛關麥克風時音訊還在「錄音模式」，示範音可能沒聲音或變小；剛 cancel 時緊接著 speak 也可能被吞掉
    const wait = Math.max(wasRec || Date.now() - lastRecEnd < 500 ? 500 - (Date.now() - lastRecEnd) : 0, busy && !opt.queue ? 80 : 0, 0);
    const g = ++speakGen;
    dlog("示範音要求", "等" + Math.round(wait) + "ms", wasRec ? "(打斷錄音)" : "", busy ? "(打斷示範音)" : "", "「" + clip(text) + "」");
    const go = () => {
      if (g !== speakGen && !opt.queue) { dlog("示範音取消（換畫面或又按了別的）"); return res(); }
      const u = new SpeechSynthesisUtterance(text);
      const code = L[opt.lang || S.lang].code;
      u.lang = code; u.rate = opt.rate || RATES[S.speed] || RATES.mid;
      const v = voiceFor(code); if (v) u.voice = v;
      else if (voices.length && !warnedVoice[code]) { warnedVoice[code] = 1; toast("找不到" + L[opt.lang || S.lang].name + "語音：到 iPhone 設定 → 輔助使用 → 朗讀內容 → 聲音 下載", 6000); }
      const t1 = Date.now();
      let done = false; const fin = how => { if (!done) { done = true; lastEnd = Date.now(); dlog("示範音結束", how, ((lastEnd - t1) / 1000).toFixed(1) + "s"); if (curU === u) curU = null; res(); } };
      u.onstart = () => dlog("示範音開始播", v ? "語音 " + (v.name || v.lang) : "沒有對應語音");
      u.onend = () => fin("end"); u.onerror = e => fin("error:" + ((e && e.error) || ""));
      curU = u; // 保留參照，避免 utterance 被回收後 onend 不觸發
      setTimeout(() => fin("逾時(沒收到 end)"), 1500 + text.length * 220 / u.rate);
      try { synth.speak(u); } catch (e) { fin("speak 例外 " + e.message); }
    };
    if (wait > 20) setTimeout(go, wait); else go();
  });
}
// 「播放整段」用的代號：換畫面、再按一次、點單句、開始錄音都會讓舊的播放迴圈停下
let playGen = 0;
const stopPlay = () => { playGen++; speakGen++; }; // 也讓「等待中、還沒開始播」的示範音取消

let cur = null, silT = 0, maxT = 0, lastEnd = 0, lastRecEnd = 0; // cur：目前這一次錄音；lastEnd：上次錄音或示範音結束的時間；lastRecEnd：上次錄音結束
// discard=true：丟棄這次結果（換畫面、換目標、播示範音時），並馬上釋放，讓下一次錄音可以開始
function stopRec(discard, auto) {
  clearTimeout(silT); clearTimeout(maxT);
  const c = cur; if (!c) return;
  dlog("停止錄音", discard ? "丟棄結果" : "", auto ? "自動(停頓/時限)" : "使用者/換畫面", c.started ? "" : "(還沒開麥)");
  if (!auto) c.userStop = true; // 使用者按停或換畫面：不自動重試（靜音／時限自動停不算）
  if (discard) { c.discard = true; try { c.r.abort(); } catch (e) {} c.finish(); return; }
  if (!c.started) { c.finish(); return; } // 還在等麥克風釋放就按停：直接結束，不要再開麥克風
  try { c.r.stop(); } catch (e) {}
  // iOS 有時 stop() 之後 onend 不來，1 秒後強制結束，不然 rec 永遠卡住、按鈕再也錄不了
  clearTimeout(c.forceT); c.forceT = setTimeout(() => { try { c.r.abort(); } catch (e) {} c.finish(); }, 1000);
}
// 錄音一次；ui 需要 btn、heard、status 元素；回傳辨識文字（失敗為 ""，被取消為 null）
function listen(ui, retried) {
  return new Promise(res => {
    if (cur) {
      if (cur.ui.btn === ui.btn) { stopRec(false); return res(null); } // 同一顆按鈕：按我停
      stopRec(true); // 別的畫面/卡片殘留的錄音：丟棄
    }
    if (!SR) { ui.status.textContent = "這個瀏覽器不支援語音辨識，請用 iPhone Safari 開"; return res(""); }
    // 示範音還在播：cancel 之後一樣要等麥克風／喇叭釋放（onend 是非同步的，lastEnd 還沒更新）
    let cutTTS = false;
    if (synth) { if (synth.speaking || synth.pending) { lastEnd = Date.now(); cutTTS = true; } speakGen++; synth.cancel(); }
    stopPlay();
    let r;
    try { r = new SR(); } catch (err) { ui.status.textContent = "無法啟動麥克風：" + err.message; return res(""); }
    const c = { r, ui, done: false, discard: false, forceT: 0, t0: Date.now(), heardAny: false, started: false, userStop: false, err: "", ev: [] };
    // 診斷：記錄辨識事件與時間，失敗時顯示在畫面上，方便截圖回報
    const ev = n => { const x = n + " " + ((Date.now() - c.t0) / 1000).toFixed(1) + "s"; c.ev.push(x); dlog("  辨識", x); };
    const diag = diagEl(ui); diag.textContent = "";
    cur = c;
    r.lang = L[S.lang].code; r.interimResults = true; r.continuous = true; r.maxAlternatives = 1; // iOS 單次模式唸到逗號停一下就結束；改成連續，由下面的停頓計時器自己停
    let fin = "", last = "";
    ui.btn.textContent = "■ 唸完按我停"; ui.btn.classList.add("rec-on");
    ui.heard.textContent = ""; ui.status.textContent = "啟動麥克風…";
    c.finish = () => {
      if (c.done) return; c.done = true; lastEnd = Date.now(); if (c.started) lastRecEnd = lastEnd;
      clearTimeout(c.forceT); clearTimeout(c.wdT);
      if (cur === c) { cur = null; clearTimeout(silT); clearTimeout(maxT); }
      ui.btn.textContent = "● 按我開始唸"; ui.btn.classList.remove("rec-on");
      if (c.discard) { ui.status.textContent = ""; return res(null); }
      const got = (fin || last).trim();
      dlog("錄音結束", got ? "聽到「" + clip(got, 60) + "」" : "沒有文字", c.err ? "錯誤 " + c.err : "", c.userStop ? "(使用者停)" : "", "共 " + ((Date.now() - c.t0) / 1000).toFixed(1) + "s");
      const hardErr = c.err && c.err !== "no-speech" && c.err !== "audio-capture";
      // iOS 剛結束上一次錄音／示範音時，新的麥克風會無聲結束（或回 audio-capture 麥克風被占用）：自動重試一次
      // 沒拿到任何文字、也不是使用者按停或硬錯誤：5 秒內結束的都自動重試一次（iOS 第二次錄音常一開就結束）
      const quickFail = Date.now() - c.t0 < 5000;
      if (!got) { ev("end(無結果)"); diag.textContent = "診斷：" + (ui.prevEv ? ui.prevEv + " → 重試：" : "") + c.ev.join("・") + (c.err ? "（" + c.err + "）" : "") + "｜完整紀錄在首頁 設定 → 診斷紀錄"; }
      if (!got && !retried && !c.userStop && !hardErr && (quickFail || c.noAudio || c.err === "audio-capture")) {
        ui.prevEv = c.ev.join("・");
        ui.status.textContent = "重新啟動麥克風…"; dlog("自動重試");
        return setTimeout(() => {
          // 重試空檔裡換了畫面／換了句子／又按了別的錄音：不要在舊按鈕上開麥克風
          if (!ui.btn.isConnected || cur || (synth && (synth.speaking || synth.pending))) { dlog("重試取消（換畫面或正在播音）"); return res(null); }
          listen(ui, true).then(r2 => { ui.prevEv = ""; res(r2); });
        }, 700);
      }
      if (!got && !c.err) ui.status.textContent = c.userStop && !c.started ? "" : "沒聽到聲音，再試一次";
      else if (got) ui.status.textContent = "";
      res(got);
    };
    const pauseMs = ui.pause || 1500;
    r.onstart = () => { ev("start"); if (!c.done) ui.status.textContent = "請唸"; };
    r.onaudiostart = () => {
      ev("audio");
      // iOS 剛播完示範音時，麥克風開了卻收不到聲音：4 秒都沒聽到就重開一次（只在第一次）
      if (!retried) c.wdT = setTimeout(() => { if (!c.done && !c.heardAny && cur === c) { c.noAudio = true; ev("沒收到聲音，重開"); try { r.abort(); } catch (e) {} setTimeout(() => c.finish(), 300); } }, 4000);
    };
    r.onsoundstart = () => ev("sound");
    r.onspeechstart = () => { ev("speech"); c.heardAny = true; if (!c.done) ui.status.textContent = "聽到聲音了"; };
    r.onresult = e => {
      if (c.done) return;
      let t = ""; for (let j = 0; j < e.results.length; j++) { const x = e.results[j]; t += x[0].transcript; if (x.isFinal) fin = t; }
      c.heardAny = true; last = t; ui.heard.textContent = t; ui.status.textContent = "辨識中";
      clearTimeout(silT); silT = setTimeout(() => { if (cur === c) stopRec(false, true); }, pauseMs);
    };
    const ERR = {
      "not-allowed": "麥克風被拒絕：到 iPhone 設定 → Safari → 麥克風 改成允許",
      "service-not-allowed": "語音辨識沒開：到 iPhone 設定 → 一般 → 鍵盤，打開「啟用聽寫」；也確認 設定 → Safari → 麥克風 是允許",
      "network": "語音辨識需要網路，請確認有連線再試",
      "audio-capture": "麥克風被占用（可能還在播音或通話中）",
      "language-not-supported": "這支手機不支援這個語言的辨識",
      "no-speech": "沒聽到聲音"
    };
    r.onerror = e => {
      if (c.done || e.error === "aborted" || c.noAudio) return;
      c.err = e.error || "unknown"; ev("err:" + c.err);
      ui.status.textContent = ERR[c.err] || "辨識錯誤：" + c.err;
    };
    r.onend = () => c.finish();
    // 時限依句子長度：最短 8 秒、最長 20 秒
    maxT = setTimeout(() => { if (cur === c) stopRec(false, true); }, Math.min(20000, Math.max(8000, ui.maxMs || 8000)));
    const begin = () => {
      if (c.done) return;
      if (c.userStop) { c.finish(); return; }
      try { r.start(); c.started = true; dlog("  r.start()"); } catch (err) { dlog("  r.start() 例外", err.message); c.err = "start"; c.discard = false; fin = last = ""; c.finish(); ui.status.textContent = "無法啟動麥克風：" + err.message; }
    };
    // 距離上次錄音／示範音結束不到 0.6 秒就先等一下，iOS 的麥克風還沒釋放
    // 上一個結束的是錄音：iOS 麥克風釋放比較慢，多等到 1 秒
    // 剛打斷示範音或重試：等 1.2 秒，iOS 音訊從播放切回錄音比較慢
    const wait = Math.max(0, (cutTTS || retried ? 1200 : lastRecEnd && lastRecEnd >= lastEnd - 50 ? 1000 : 600) - (Date.now() - lastEnd));
    dlog("錄音要求", L[S.lang].code, retried ? "(重試)" : "", "等" + Math.round(wait) + "ms", cutTTS ? "(打斷示範音)" : "", ui.tgt ? "目標「" + clip(ui.tgt) + "」" : "");
    if (wait > 50) setTimeout(begin, wait); else begin();
  });
}
const recording = () => !!cur;
function diagEl(ui) {
  let d = ui.status.nextElementSibling;
  if (!d || !d.classList.contains("diag")) { d = document.createElement("div"); d.className = "diag"; ui.status.after(d); }
  return d;
}
// 依句子長度決定錄音時限與停頓判定：長句、日韓給多一點時間，初學者唸不完不會被切掉
function recLimits(lang, text) {
  const cjk = !!L[lang].cjk, units = cjk ? [...normC(text)].length / 2.5 : norm(text).split(" ").filter(Boolean).length;
  return { maxMs: 5000 + units * 700, pause: cjk || units > 8 ? 2500 : 1500 };
}

/* ---------- 複習與進度 ---------- */
const keyOf = (lang, t) => lang + "|" + t;
function practiceItems(lang, ui) { const u = L[lang].units[ui]; return [...u.lines.filter(x => x.s === "Y"), ...u.extra]; }
function recordSentence(lang, t, pass, fromReview) {
  const k = keyOf(lang, t);
  if (pass) {
    S.passed[k] = 1; addPass();
    // 只有「已到期」的複習才往下一階；同一天重複唸對不能一路把句子刷掉
    if (fromReview && S.review[k] && S.review[k].due <= today()) {
      const st = S.review[k].step + 1;
      if (st >= INTERVALS.length) delete S.review[k];
      else S.review[k] = { due: addDays(today(), INTERVALS[st]), step: st };
    }
  } else {
    // 唸錯：不在複習裡、或在複習中唸錯、或原本排在明天以後 → 重新排到明天、從第 0 階開始
    const tm = addDays(today(), INTERVALS[0]);
    if (fromReview || !S.review[k] || S.review[k].due > tm) S.review[k] = { due: tm, step: 0 };
  }
  save();
}
function dueList(lang) { const t = today(); return Object.keys(S.review).filter(k => k.startsWith(lang + "|") && S.review[k].due <= t).map(k => k.slice(lang.length + 1)); }
function findItem(lang, t) { for (const u of L[lang].units) for (const x of [...u.lines, ...u.extra]) if (x.t === t) return x; return null; }
function findZh(lang, t) { const x = findItem(lang, t); return x ? x.z : ""; }
const LV = { 1: "初階", 2: "中階", 3: "高階" }, LV_CEFR = { 1: "A1–A2", 2: "B1–B2", 3: "C1–C2" };
const lvOf = u => u.lv || 1;
const LV_DESC = { 1: "能用常用句打招呼、問簡單的事（對方講慢一點）", 2: "能聊經驗、計畫，說出理由和看法", 3: "能流利表達感受與立場、勸說、協調、用俗語" };
const unitNo = (D, ui) => D.units.slice(0, ui + 1).filter(x => lvOf(x) === lvOf(D.units[ui])).length;

/* ---------- 共用：練習卡 ---------- */
// item {t,z}; opts {hide, fromReview, onPass}
function practiceCard(host, lang, item, opts = {}) {
  const toks = tokenize(lang, item.t);
  let target = item.t, cur_i = -1, revealed = !opts.hide;
  host.innerHTML = `
    <div class="phrase" id="pc-t"></div>
    <div class="zh" id="pc-z"></div>
    <div class="hint" id="pc-h"></div>
    ${opts.hide ? '<button class="pill" id="pc-show" style="margin-top:8px">看提示</button>' : ""}
    <div class="chips" id="pc-c"></div>
    <div class="tgt">現在練：<b id="pc-g"></b></div>
    <div class="row"><button class="btn ghost" id="pc-p">▶ 播示範音</button><button class="btn" id="pc-r">● 按我開始唸</button></div>
    <div class="heard" id="pc-heard"></div>
    <div class="mark" id="pc-m"></div>
    <div class="verdict" id="pc-v"></div>
    <div class="status" id="pc-s"></div>`;
  const q = id => host.querySelector("#" + id);
  function paintText() {
    q("pc-t").textContent = revealed ? item.t : "（先試著自己說）";
    q("pc-z").textContent = item.z;
    const h = hintOf(lang, item.t); q("pc-h").textContent = revealed && h ? (L[lang].cjk ? "拼音：" : "近似音：") + h : "";
    q("pc-c").style.display = revealed ? "" : "none";
  }
  const chipList = [...toks, { w: item.t, k: "*", m: "單字都過再練", whole: 1 }];
  q("pc-c").innerHTML = chipList.map((c, i) => `<button class="chip" data-i="${i}"><b>${esc(c.whole ? "整句" : c.w)}</b><span>${esc(c.m || "")}</span></button>`).join("");
  function pick(i) {
    stopRec(true); // 錄音中換目標：丟棄這次錄音，避免用新目標去評舊錄音
    cur_i = i; target = chipList[i].w;
    [...q("pc-c").children].forEach((c, j) => c.classList.toggle("on", j === i));
    q("pc-g").textContent = chipList[i].whole ? "整句" : target;
    q("pc-heard").textContent = ""; q("pc-m").innerHTML = ""; q("pc-v").textContent = "";
  }
  q("pc-c").addEventListener("click", e => { const c = e.target.closest(".chip"); if (!c) return; pick(+c.dataset.i); speak(target, { lang }); });
  if (opts.hide) q("pc-show").addEventListener("click", () => { revealed = true; paintText(); q("pc-show").remove(); });
  q("pc-p").addEventListener("click", () => speak(target, { lang }));
  q("pc-r").addEventListener("click", async () => {
    const ti = cur_i, tgt = target, my = view; // 開始錄音時就固定目標
    const got = await listen(Object.assign({ btn: q("pc-r"), heard: q("pc-heard"), status: q("pc-s"), tgt }, recLimits(lang, tgt)));
    if (!got || view !== my || !host.isConnected || ti !== cur_i) return; // 已離開畫面或換了目標：不評分不記錄
    const r = score(lang, tgt, got);
    dlog("評分", r.pct + "%", r.pass ? "過關" : "沒過", "沒對到：" + (r.words.filter(w => !w.ok).map(w => w.w).join(" ") || "無"));
    q("pc-m").innerHTML = r.words.map(w => `<span class="${w.ok ? "w-ok" : "w-bad"}">${esc(w.w)}</span>`).join(" ");
    q("pc-v").className = "verdict " + (r.pass ? "ok" : "bad");
    q("pc-v").textContent = r.pass ? "過關 " + r.pct + "%" : "再試一次 " + r.pct + "%（紅字是沒聽到的字）";
    const whole = !!chipList[ti].whole;
    if (whole) recordSentence(lang, item.t, r.pass, opts.fromReview);
    else if (r.pass) { addPass(); save(); }
    if (r.pass) {
      q("pc-c").children[ti].classList.add("done");
      if (whole && opts.onPass) opts.onPass();
    }
  });
  paintText();
  pick(toks.length > 1 && !opts.startWhole ? 0 : chipList.length - 1);
}

/* ---------- 畫面 ---------- */
let view = { name: "home" };
// 換畫面：換到不同畫面時記入瀏覽紀錄（iPhone 右滑可回上一頁），同畫面內換句只更新紀錄
function go(v, fromHistory) {
  stopRec(true); stopPlay(); if (synth) synth.cancel(); document.querySelectorAll(".big-show").forEach(o => o.remove());
  if (!fromHistory) {
    const same = v.name === view.name && v.u === view.u;
    try { history[same ? "replaceState" : "pushState"]({ v }, ""); } catch (e) {}
  }
  view = v; dlog("畫面", v.name, v.lang || "", v.u != null ? "單元" + v.u : "", v.step || "", v.i != null ? "第" + (v.i + 1) + "句" : ""); render(); window.scrollTo(0, 0);
}
try { history.replaceState({ v: view }, ""); } catch (e) {}
window.addEventListener("popstate", e => { const v = e.state && e.state.v; go(v && typeof v.name === "string" ? v : { name: "home" }, true); });
// 切到背景／鎖螢幕：停錄音、停播放
function pause() { stopRec(true); stopPlay(); if (synth) synth.cancel(); }
document.addEventListener("visibilitychange", () => { dlog(document.hidden ? "切到背景" : "回到前景"); if (document.hidden) pause(); });
window.addEventListener("pagehide", pause);
function toast(t, ms) { const el = $("toast"); el.textContent = t; el.classList.add("show"); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove("show"), ms || Math.max(1800, String(t).length * 120)); }
function copyFallback(text) {
  // iOS：textarea.select() 選不到字，要 setSelectionRange；字級 16px、固定定位，避免縮放與畫面跳動
  const ta = document.createElement("textarea"); ta.value = text; ta.setAttribute("readonly", "");
  ta.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px";
  document.body.appendChild(ta); ta.focus(); ta.select(); ta.setSelectionRange(0, text.length);
  let ok = false; try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
  ta.remove(); return ok;
}
async function copy(text, okMsg) {
  // 先用 clipboard API；失敗再退回 execCommand，並檢查回傳值（execCommand 失敗通常只回 false、不丟錯）
  if (navigator.clipboard && navigator.clipboard.writeText) {
    try { await navigator.clipboard.writeText(text); toast(okMsg); return true; } catch (e) {}
  }
  const ok = copyFallback(text); toast(ok ? okMsg : "複製失敗，請手動選取"); return ok;
}

function render() {
  const app = $("app");
  const lang = S.lang, D = L[lang];
  if (view.name === "home") {
    const c = countToday(), pct = Math.min(100, Math.round(c / S.goal * 100));
    const due = dueList(lang).length;
    const hasProg = Object.keys(S.passed).length > 0;
    const bkAge = S.bk ? Math.round((new Date(today() + "T12:00") - new Date(S.bk + "T12:00")) / 864e5) : -1;
    const bkWarn = hasProg && (bkAge < 0 || bkAge >= 7);
    app.innerHTML = `
      <h1>口說練習</h1><div class="sub">${esc(D.sub || "")}．聽 → 唸 → 對話</div>
      <div class="seg" id="lang">${Object.keys(L).map(k => `<button data-k="${esc(k)}" class="${k === lang ? "on" : ""}">${esc(L[k].name)}</button>`).join("")}</div>
      <div class="card hero">
        <div class="sub">今天唸對</div>
        <div class="big">${esc(c)} / ${esc(S.goal)}</div>
        <div class="bar"><i style="width:${pct}%"></i></div>
        <div class="sub" style="margin-top:8px">${c >= S.goal ? "今天目標達成 ✓" : "還差 " + esc(S.goal - c) + " 次"}．連續 ${streak()} 天</div>
      </div>
      ${bkWarn ? `<button class="card" id="bk-warn" style="display:block;width:100%;text-align:left;border:1px solid var(--line);font:inherit;color:inherit">⚠ ${bkAge < 0 ? "還沒備份過進度" : "上次備份是 " + bkAge + " 天前"}。Safari 可能清掉一陣子沒開的網站資料，點這裡到下方複製備份。</button>` : ""}
      <div class="row" style="margin-bottom:12px">
        <button class="btn" id="go-review">複習 ${due} 句</button>
        <button class="btn ghost" id="go-quick">現場速查</button>
      </div>
      <div class="seg" id="lv">${[1, 2, 3].map(n => `<button data-k="${n}" class="${S.lv === n ? "on" : ""}">${LV[n]}<small>${LV_CEFR[n]}</small></button>`).join("")}</div>
      <div class="sub" style="margin:-4px 0 10px">${esc(LV_DESC[S.lv])}</div>
      ${D.tones && S.lv === 1 ? '<button class="unit" id="go-tones"><span class="n">♪</span><span class="t">聲調熱身<br><span class="sub">先聽懂 6 個聲調再開始</span></span><span class="p">›</span></button>' : ""}
      ${D.units.map((u, i) => { if (lvOf(u) !== S.lv) return ""; const items = practiceItems(lang, i), p = items.filter(x => S.passed[keyOf(lang, x.t)]).length;
        return `<button class="unit" data-u="${i}"><span class="n">${unitNo(D, i)}</span><span class="t">${esc(u.title)}</span><span class="p ${p === items.length ? "full" : ""}">${p}/${items.length}</span></button>`; }).join("")}
      <div class="sub" style="margin:4px 0 14px">${esc(D.note)}</div>
      <div class="card">
        <h2>設定</h2>
        <div class="sub">示範音語速</div>
        <div class="seg" id="speed">${[["slow","慢"],["mid","中"],["norm","正常"]].map(([k, n]) => `<button data-k="${k}" class="${S.speed === k ? "on" : ""}">${n}</button>`).join("")}</div>
        <div class="sub">每日目標（唸對次數）</div>
        <div class="seg" id="goal">${GOALS.map(n => `<button data-k="${n}" class="${S.goal === n ? "on" : ""}">${n}</button>`).join("")}</div>
        <details id="log-box"><summary>診斷紀錄（${LOG.length} 筆）</summary>
          <div class="sub">記錄錄音、示範音、辨識與評分的過程。遇到問題時按「複製」，貼給 Claude 就能查原因。只存在這支手機。</div>
          <div class="row"><button class="btn ghost" id="log-copy">複製診斷紀錄</button><button class="pill" id="log-clear">清除</button></div>
        </details>
        <details><summary>備份 / 還原進度</summary>
          <div class="sub">進度只存在這支手機的 Safari。清除瀏覽器資料、或很久沒開這個網站，進度都可能不見，建議每週備份一次（貼到備忘錄）。${S.bk ? "上次備份：" + esc(S.bk) : "還沒備份過"}</div>
          <div class="row"><button class="btn ghost" id="bk-copy">複製備份</button></div>
          <textarea id="bk-text" placeholder="要還原時，把備份文字貼在這裡"></textarea>
          <div class="row"><button class="btn ghost" id="bk-load">還原</button></div>
        </details>
      </div>
      <div class="sub">需要 iPhone Safari 開啟。句子由 AI 撰寫，建議請母語同事確認。<a href="test.html">測試頁</a>．版本 11/30e</div>`;
    $("lang").onclick = e => { const b = e.target.closest("button"); if (!b || !L[b.dataset.k]) return; S.lang = b.dataset.k; save(); render(); };
    $("lv").onclick = e => { const b = e.target.closest("button"); if (!b || !LV[b.dataset.k]) return; S.lv = +b.dataset.k; save(); render(); };
    $("speed").onclick = e => { const b = e.target.closest("button"); if (!b) return; S.speed = b.dataset.k; save(); render(); };
    $("goal").onclick = e => { const b = e.target.closest("button"); if (!b) return; S.goal = +b.dataset.k; save(); render(); };
    app.querySelectorAll("[data-u]").forEach(b => b.onclick = () => go({ name: "unit", lang, u: +b.dataset.u, step: "listen" }));
    $("go-review").onclick = () => go({ name: "review", i: 0, list: dueList(lang) });
    $("go-quick").onclick = () => go({ name: "quick" });
    if (D.tones && S.lv === 1) $("go-tones").onclick = () => go({ name: "tones" });
    $("bk-copy").onclick = async () => { const prev = S.bk; S.bk = today(); if (!(await copy(JSON.stringify(S), "已複製備份文字，貼到備忘錄保存"))) { S.bk = prev; return; } save(); render(); const dt = app.querySelector("details"); if (dt) dt.open = true; };
    if (bkWarn) $("bk-warn").onclick = () => { const dt = app.querySelector("details"); dt.open = true; dt.scrollIntoView({ behavior: "smooth", block: "center" }); };
    $("log-copy").onclick = () => copy(["lang-speak 診斷紀錄", "版本 " + VER, "時間 " + new Date().toString(), "裝置 " + navigator.userAgent, "語言 " + S.lang + "．語速 " + S.speed, "------", ...LOG].join("\n"), "已複製 " + LOG.length + " 筆，貼給 Claude");
    $("log-clear").onclick = () => { LOG = []; dlog("清除紀錄"); try { localStorage.setItem(LOGK, "[]"); } catch (e) {} render(); toast("已清除"); };
    $("bk-load").onclick = () => {
      try { const d = JSON.parse($("bk-text").value); if (!isObj(d) || !isObj(d.days)) throw 0; S = sanitize(d); save(); toast("已還原"); render(); }
      catch (e) { toast("備份文字格式不對"); }
    };
    return;
  }
  if (view.name === "unit") {
    const u = D.units[view.u];
    if (!u || (view.lang && view.lang !== lang)) { go({ name: "home" }); return; } // 舊的瀏覽紀錄指到別的語言：回首頁
    const steps = [["listen","① 聽"],["drill","② 跟讀"],["talk","③ 對話"],["solo","④ 挑戰"]];
    app.innerHTML = `
      <div class="top"><button class="back" id="back">‹ 返回</button><span class="sub">${esc(D.name)}．${LV[lvOf(u)]}．單元 ${unitNo(D, view.u)}</span></div>
      <h1>${esc(u.title)}</h1>
      <div class="seg" id="steps">${steps.map(([k, n]) => `<button data-k="${k}" class="${view.step === k ? "on" : ""}">${n}</button>`).join("")}</div>
      <div id="body"></div>
      <div class="card"><h2>跟 Claude 自由對話</h2><div class="sub">複製後貼到 Claude App，開語音模式練這個情境。</div>
        <div class="row"><button class="btn ghost" id="claude">複製給 Claude 的練習指令</button></div></div>`;
    $("back").onclick = () => go({ name: "home" });
    $("steps").onclick = e => { const b = e.target.closest("button"); if (!b) return; go({ name: "unit", lang, u: view.u, step: b.dataset.k }); };
    $("claude").onclick = () => copy(claudePrompt(lang, u), "已複製，貼到 Claude 即可");
    const body = $("body");
    if (view.step === "listen") {
      body.innerHTML = `<div class="card"><div class="sub">點任何一句單獨聽；或播放整段。</div>
        <div class="row"><button class="btn" id="playall">▶ 播放整段對話</button></div>
        <div id="dlg">${u.lines.map((l, i) => `<button class="bub ${l.s === "Y" ? "y" : ""}" data-i="${i}"><div class="who">${l.s === "Y" ? "你" : "對方"}</div><div class="tx">${esc(l.t)}</div><div class="zh">${esc(l.z)}</div></button>`).join("")}</div></div>`;
      const bubs = [...body.querySelectorAll(".bub")];
      const clearNow = () => bubs.forEach(b => b.classList.remove("now"));
      body.querySelector("#dlg").onclick = e => { const b = e.target.closest(".bub"); if (!b) return; stopPlay(); clearNow(); speak(u.lines[+b.dataset.i].t, { lang }); };
      $("playall").onclick = async () => {
        const my = view, g = ++playGen; // 連點時舊的迴圈會停，只留最新這一輪
        for (let i = 0; i < u.lines.length; i++) {
          if (view !== my || g !== playGen) return;
          bubs.forEach((b, j) => b.classList.toggle("now", j === i));
          await speak(u.lines[i].t, { lang });
          if (view !== my || g !== playGen) return;
          await new Promise(r => setTimeout(r, 500));
        }
        if (g === playGen) clearNow();
      };
    } else if (view.step === "drill" || view.step === "solo") {
      const items = practiceItems(lang, view.u); const i = view.i || 0;
      body.innerHTML = `<div class="card"><div class="sub">${view.step === "solo" ? "只看中文，自己說出來。" : "先點單字一個一個練，最後點「整句」。"}</div><div id="pc"></div>
        <div class="nav"><button class="pill" id="prev">‹ 上一句</button><span class="cnt">${i + 1} / ${items.length}</span><button class="pill" id="next">下一句 ›</button></div></div>`;
      // 中、高階句子長，預設直接練整句（字卡還是可以點）；整句過關後「下一句」變成主色
      practiceCard($("pc"), lang, items[i], { hide: view.step === "solo", startWhole: view.step === "solo" || lvOf(u) >= 2,
        onPass: () => { const n = $("next"); if (n && !n.disabled) { n.classList.add("hot"); n.textContent = "下一句 ›（過關了）"; } else toast("這個單元練完了 ✓"); } });
      $("prev").disabled = i === 0; $("next").disabled = i === items.length - 1;
      $("prev").onclick = () => go(Object.assign({}, view, { i: i - 1 }));
      $("next").onclick = () => go(Object.assign({}, view, { i: i + 1 }));
    } else if (view.step === "talk") {
      talk(body, lang, u);
    }
    return;
  }
  if (view.name === "review") {
    const list = view.list, i = view.i;
    app.innerHTML = `<div class="top"><button class="back" id="back">‹ 返回</button><span class="sub">${esc(D.name)}．複習</span></div><h1>複習</h1><div id="body"></div>`;
    $("back").onclick = () => go({ name: "home" });
    if (!list.length) { $("body").innerHTML = `<div class="card">今天沒有要複習的句子。整句唸錯的句子，隔天會出現在這裡。</div>`; return; }
    if (i >= list.length) { $("body").innerHTML = `<div class="card"><h2>複習完了 ✓</h2><div class="sub">共 ${list.length} 句。沒過的明天會再出現。</div></div>`; return; }
    $("body").innerHTML = `<div class="card"><div class="sub">整句唸對才算過；過關會延後到 3 天、7 天後再考。</div><div id="pc"></div>
      <div class="nav"><span class="cnt">${i + 1} / ${list.length}</span><button class="pill" id="next">下一句 ›</button></div></div>`;
    practiceCard($("pc"), lang, { t: list[i], z: findZh(lang, list[i]) }, { fromReview: true, startWhole: true, onPass: () => { $("next").classList.add("hot"); } });
    $("next").onclick = () => go(Object.assign({}, view, { i: i + 1 }));
    return;
  }
  if (view.name === "quick") {
    const qs = []; D.units.forEach(u => lvOf(u) === S.lv && [...u.lines, ...u.extra].forEach(x => { if (x.q) qs.push(x); }));
    app.innerHTML = `<div class="top"><button class="back" id="back">‹ 返回</button><span class="sub">${esc(D.name)}</span></div>
      <h1>現場速查．${LV[S.lv]}</h1><div class="sub" style="margin-bottom:12px">點一下用正常語速播給對方聽；按「大字」可以直接拿手機給對方看。</div>
      ${qs.map((x, i) => `<div class="quick"><div class="tx">${esc(x.t)}</div><div class="zh">${esc(x.z)}</div>
        <div class="row"><button class="pill" data-p="${i}">▶ 播放</button><button class="pill" data-b="${i}">大字</button></div></div>`).join("")}`;
    $("back").onclick = () => go({ name: "home" });
    app.querySelectorAll("[data-p]").forEach(b => b.onclick = () => speak(qs[+b.dataset.p].t, { lang, rate: RATES.norm }));
    app.querySelectorAll("[data-b]").forEach(b => b.onclick = () => {
      const x = qs[+b.dataset.b]; const ov = document.createElement("div"); ov.className = "big-show";
      ov.innerHTML = `<div class="tx"></div><div class="zh" style="font-size:18px;margin-top:12px"></div><div class="sub" style="margin-top:24px">點一下關閉</div>`;
      ov.querySelector(".tx").textContent = x.t; ov.querySelector(".zh").textContent = x.z;
      ov.onclick = () => ov.remove(); document.body.appendChild(ov);
    });
    return;
  }
  if (view.name === "tones") {
    const T = D.tones;
    if (!T) { go({ name: "home" }); return; }
    app.innerHTML = `<div class="top"><button class="back" id="back">‹ 返回</button><span class="sub">越南語</span></div>
      <h1>聲調熱身</h1><div class="sub">同一個音 ma，聲調不同意思就不同。先點每一個聽，再玩下面的聽音測驗。</div>
      <div class="card"><div class="tones" id="learn">${T.map((t, i) => `<button class="tone" data-i="${i}"><b>${esc(t.t)}</b><span>${esc(t.n)}<br>${esc(t.d)}<br>${esc(t.z)}</span></button>`).join("")}</div></div>
      <div class="card"><h2>聽音測驗</h2><div class="sub">按播放，選出你聽到的是哪一個。</div>
        <div class="row"><button class="btn" id="qplay">▶ 播一個</button></div>
        <div class="tones" id="quiz" style="margin-top:12px">${T.map((t, i) => `<button class="tone" data-i="${i}"><b>${esc(t.t)}</b></button>`).join("")}</div>
        <div class="verdict" id="qv" style="margin-top:10px"></div><div class="sub" id="qs"></div></div>`;
    $("back").onclick = () => go({ name: "home" });
    $("learn").onclick = e => { const b = e.target.closest(".tone"); if (!b) return; speak(T[+b.dataset.i].t, { lang }); };
    let ans = -1, right = 0, total = 0;
    $("qplay").onclick = () => {
      if (ans < 0) ans = Math.floor(Math.random() * T.length);
      [...$("quiz").children].forEach(c => c.classList.remove("right", "wrong")); $("qv").textContent = "";
      speak(T[ans].t, { lang });
    };
    $("quiz").onclick = e => {
      const b = e.target.closest(".tone"); if (!b) return;
      if (ans < 0) { toast("先按「播一個」"); return; }
      const i = +b.dataset.i; total++;
      if (i === ans) { right++; b.classList.add("right"); $("qv").className = "verdict ok"; $("qv").textContent = "答對！是 " + T[ans].t + "（" + T[ans].n + "）"; addPass(); save(); }
      else { b.classList.add("wrong"); $("quiz").children[ans].classList.add("right"); $("qv").className = "verdict bad"; $("qv").textContent = "答案是 " + T[ans].t + "（" + T[ans].n + "）"; }
      $("qs").textContent = "答對 " + right + " / " + total; ans = -1;
    };
  }
}

/* ---------- 劇本對話 ---------- */
function talk(body, lang, u) {
  body.innerHTML = `<div class="card"><div class="sub">對方會先講；輪到你時看中文說出來，唸對才往下。</div>
    <div id="log"></div><div id="turn"></div>
    <div class="row"><button class="btn" id="start">開始對話</button></div></div>`;
  const log = body.querySelector("#log"), turn = body.querySelector("#turn"), my = view;
  let i = 0, run = 0; // run：每按一次「開始/再來一次」換一輪，舊一輪的 await 回來就停
  const addBub = l => { const b = document.createElement("button"); b.className = "bub" + (l.s === "Y" ? " y" : "");
    b.innerHTML = `<div class="who">${l.s === "Y" ? "你" : "對方"}</div><div class="tx"></div><div class="zh"></div>`;
    b.querySelector(".tx").textContent = l.t; b.querySelector(".zh").textContent = l.z; b.onclick = () => speak(l.t, { lang }); log.appendChild(b); };
  async function step(g) {
    if (view !== my || g !== run || !body.isConnected) return;
    if (i >= u.lines.length) { turn.innerHTML = `<div class="verdict ok" style="margin-top:10px">對話完成 ✓</div>`; body.querySelector("#start").textContent = "再來一次"; body.querySelector("#start").style.display = ""; return; }
    const l = u.lines[i];
    if (l.s === "O") { addBub(l); turn.innerHTML = ""; await speak(l.t, { lang }); if (view !== my || g !== run) return; i++; step(g); return; }
    turn.innerHTML = `<div class="card" style="margin-top:10px;background:var(--bg)"><div class="sub">輪到你說：</div><div class="phrase" style="font-size:20px"></div>
      <button class="pill" id="tk-h" style="margin-top:8px">看原文提示</button><div class="hint" id="tk-ht"></div>
      <div class="row"><button class="btn" id="tk-r">● 按我開始唸</button><button class="pill" id="tk-s">跳過</button></div>
      <div class="heard" id="tk-heard"></div><div class="mark" id="tk-m"></div><div class="status" id="tk-st"></div></div>`;
    turn.querySelector(".phrase").textContent = l.z;
    turn.querySelector("#tk-h").onclick = () => { const h = hintOf(lang, l.t); turn.querySelector("#tk-ht").textContent = l.t + (h ? "（" + h + "）" : ""); speak(l.t, { lang }); };
    // 這一句只能往下走一次：唸對後 700ms 內再按跳過／再唸一次，不會重複前進
    let moved = false, locked = false;
    const next = () => { if (moved || view !== my || g !== run) return; moved = true; stopRec(true); addBub(l); i++; step(g); };
    turn.querySelector("#tk-s").onclick = () => { if (!locked) next(); };
    turn.querySelector("#tk-r").onclick = async () => {
      if (moved || locked) return;
      const ui = Object.assign({ btn: turn.querySelector("#tk-r"), heard: turn.querySelector("#tk-heard"), status: turn.querySelector("#tk-st") }, { tgt: l.t }, recLimits(lang, l.t));
      const got = await listen(ui); if (!got || moved || locked || view !== my || g !== run) return;
      const r = score(lang, l.t, got);
      dlog("評分(對話)", r.pct + "%", r.pass ? "過關" : "沒過", "沒對到：" + (r.words.filter(w => !w.ok).map(w => w.w).join(" ") || "無"));
      turn.querySelector("#tk-m").innerHTML = r.words.map(w => `<span class="${w.ok ? "w-ok" : "w-bad"}">${esc(w.w)}</span>`).join(" ");
      recordSentence(lang, l.t, r.pass, false);
      if (r.pass) { ui.status.textContent = "過關 " + r.pct + "%"; locked = true; ui.btn.disabled = true; turn.querySelector("#tk-s").disabled = true; setTimeout(next, 700); }
      else ui.status.textContent = "再試一次 " + r.pct + "%（紅字是沒聽到的字）";
    };
  }
  body.querySelector("#start").onclick = () => { stopRec(true); log.innerHTML = ""; i = 0; const g = ++run; body.querySelector("#start").style.display = "none"; step(g); };
}

function claudePrompt(lang, u) {
  const D = L[lang], lv = lvOf(u);
  const lines = u.lines.map(l => (l.s === "Y" ? "我：" : "對方：") + l.t + "（" + l.z + "）").join("\n");
  const lvTxt = { 1: "我是初學者（約 CEFR A1–A2）。你每次只說一句短句，講慢一點，用最常用的字。",
    2: "我是中階程度（約 CEFR B1–B2）。你用自然口語，一次一到兩句，可以問我原因、經驗和想法，讓我多說一點。",
    3: "我是高階程度（約 CEFR C1–C2）。你用母語者正常的說法和語速，可以用俗語、委婉說法，追問細節、提出不同意見，逼我把理由講完整。" }[lv];
  return `請陪我用${D.name}${D.accent ? "（" + D.accent + "）" : ""}練習口說。${D.me}今天練習的情境是「${u.title}」，${LV[lv]}。
規則：
1. 你扮演${u.role || D.who}。${lvTxt}
2. 每句後面用括號附中文意思。
3. 我回答後，指出我用錯或聽起來不對的字，給正確說法，再繼續對話。
4. 我卡住時，給我可以照著說的句子。
參考對話：
${lines}`;
}

const voiceInfo = () => { const n = {}; for (const k of Object.keys(L)) n[k] = voices.filter(v => v && v.lang && v.lang.toLowerCase().startsWith(k)).length; return "語音數 " + voices.length + " " + JSON.stringify(n); };
if (synth) { refreshVoices(); dlog("載入", voiceInfo(), "辨識", SR ? "有" : "沒有"); try { synth.onvoiceschanged = () => { refreshVoices(); dlog("語音更新", voiceInfo()); }; } catch (e) {} }
window.addEventListener("unhandledrejection", e => { try { dlog("Promise 錯誤", (e.reason && e.reason.message) || e.reason); } catch (x) {} const b = $("err"); b.style.display = "block"; b.textContent = "頁面錯誤（請截圖給 Claude）：" + ((e.reason && e.reason.message) || e.reason); });
render();
window.__app = { score, tokenize, numWords, heardWords, streak, recordSentence, dueList, get S() { return S; }, go };
}

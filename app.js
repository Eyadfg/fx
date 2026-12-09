/* ============================================================
   app.js - منطق واجهة التطبيق v6.1
   ============================================================ */
"use strict";

const KEYS = {
  HISTORY: 'analysisHistory_v61',
  MODEL: 'learningModel_v61',
  SETTINGS: 'settings_v61'
};
const CRITICAL_KEYS = [KEYS.HISTORY, KEYS.MODEL, KEYS.SETTINGS];

let appState = {
  selectedAsset: 'XAUUSD',
  selectedTimeframe: '1h',
  history: [],
  model: { patterns:{}, totalRecorded:0, successCount:0, failureCount:0, lastUpdate:null },
  settings: { twelveDataKey:'', finnhubKey:'', fredKey:'', rrRatio:2 }
};

/* ---------- التوست ---------- */
let toastTimer;
function showToast(msg, type){
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'toast '+(type||'')+' show';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(()=>t.classList.remove('show'), 3000);
}

function escapeHtml(s){
  return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

function formatPrice(p){
  if(p==null) return '-';
  const abs = Math.abs(p);
  // تكييف عدد الخانات العشرية حسب حجم السعر
  if(abs >= 1000) return p.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  if(abs >= 1)    return p.toFixed(4);
  if(abs >= 0.01) return p.toFixed(5);
  if(abs >= 0.0001) return p.toFixed(7);
  // أسعار صغيرة جداً مثل العملات مقابل البيتكوين (DOGEBTC, ADABTC...)
  return p.toFixed(8);
}

/* ---------- تحميل وحفظ البيانات (محمي) ---------- */
async function loadAllData(){
  try{
    const history = await Storage.load(KEYS.HISTORY);
    const model = await Storage.load(KEYS.MODEL);
    const settings = await Storage.load(KEYS.SETTINGS);
    if(history) appState.history = history;
    if(model) appState.model = Object.assign(appState.model, model);
    if(settings) appState.settings = Object.assign(appState.settings, settings);
  }catch(e){ console.error('load error',e); }
}

async function saveHistory(){ return Storage.save(KEYS.HISTORY, appState.history); }
async function saveModel(){ return Storage.save(KEYS.MODEL, appState.model); }
async function saveSettings(){ return Storage.save(KEYS.SETTINGS, appState.settings); }

/* ---------- التحقق من البنر التحذيري للنسخ الاحتياطي ---------- */
async function checkBackupReminder(){
  const days = await Storage.daysSinceLastExport();
  const banner = document.getElementById('backupBanner');
  if(days >= 7){
    document.getElementById('daysSince').textContent = days>=999 ? 'أبداً' : days;
    banner.classList.add('show');
  } else {
    banner.classList.remove('show');
  }
}

/* ---------- عرض النتائج ---------- */
function renderResults(result){
  const container = document.getElementById('resultsContainer');
  // حالة السوق المغلق (العطلة) - رسالة قاسية رادعة
  if(!result.success && result.marketClosed){
    container.innerHTML = `
      <div class="card" style="border:2px solid #dc2626">
        <div style="text-align:center;padding:20px">
          <div style="font-size:3em;margin-bottom:10px">🚫</div>
          <div style="font-size:1.3em;font-weight:bold;color:#dc2626;margin-bottom:16px">السوق مغلق</div>
          <div style="font-size:1.1em;line-height:1.8;color:#f87171;margin-bottom:16px;padding:16px;background:rgba(220,38,38,0.1);border-radius:8px">
            ${escapeHtml(result.harshMessage)}
          </div>
          <div style="font-size:.9em;color:#9ca3af">${escapeHtml(result.message)}</div>
        </div>
      </div>`;
    return;
  }
  if(!result.success){
    container.innerHTML = `<div class="card"><div class="alert-box danger">❌ ${escapeHtml(result.error)}</div></div>`;
    return;
  }

  const combined = result.combined;

  /* الصندوق الرئيسي يعرض **الحكم النهائي** لا الاتجاه وحده.
     كان يعرض "شراء" بينما النصيحة تحته تقول "خاسرة رياضياً" —
     تناقض على الشاشة نفسها. الآن إن كان الحكم بالمنع، يظهر ذلك
     في العنوان، والاتجاه يُعرض كمعلومة ثانوية. */
  const eAdv = result.strategyEngine && result.strategyEngine.advice;
  const blocked = eAdv && eAdv.enter === false;

  const rawDirAr = combined.finalDirection==='BUY'?'شراء':combined.finalDirection==='SELL'?'بيع':'انتظار';
  const dir = blocked ? 'hold' : combined.finalDirection.toLowerCase();
  const dirAr = blocked ? (eAdv.headline||'لا تدخل') : rawDirAr;
  const emoji = blocked ? '⛔' : (combined.finalDirection==='BUY'?'🟢':combined.finalDirection==='SELL'?'🔴':'🟡');
  const subLine = blocked && combined.finalDirection!=='HOLD'
    ? `الاتجاه ${rawDirAr} لكن الأرقام لا تدعم الدخول`
    : '';

  // الثقة النهائية مع تعديل التعلم الذاتي
  const finalConf = result.learning.applied ? result.learning.adjustedConfidence : combined.finalConfidence;

  let html = `
    <div class="card">
      <div class="signal-box ${dir}">
        <div class="signal-label">التوصية</div>
        <div class="signal-value">${emoji} ${escapeHtml(dirAr)}</div>
        ${subLine?`<div class="signal-sub">${escapeHtml(subLine)}</div>`:''}
        <div class="signal-price">السعر الحالي: ${formatPrice(result.price)}</div>
      </div>

      <div class="conf-grid">
        <div class="conf-item tech">
          <div class="conf-item-label">الثقة الفنية</div>
          <div class="conf-item-value">${combined.technicalConfidence}%</div>
        </div>
        <div class="conf-item fund">
          <div class="conf-item-label">الثقة الأساسية</div>
          <div class="conf-item-value">${combined.fundamentalConfidence||0}%</div>
        </div>
        <div class="conf-item final">
          <div class="conf-item-label">الثقة الكاملة</div>
          <div class="conf-item-value">${finalConf}%</div>
        </div>
      </div>

      <div class="alert-box info">${escapeHtml(combined.explanation)}</div>
  `;

  // ===== 1) ملخص التصويت — أول ما تراه =====
  const engTop = result.strategyEngine;
  if(engTop && engTop.voteSummary){
    const v = engTop.voteSummary;
    const buyPct = v.buy.pct, sellPct = v.sell.pct;
    html += `
      <div class="section-title">🗳️ التصويت — ${v.total} استراتيجية</div>
      <div class="vote-card">
        <div class="vote-row">
          <div class="vote-side ${v.winner==='BUY'?'win':''}">
            <div class="vote-dir buy">شراء</div>
            <div class="vote-count">${v.buy.count}</div>
            <div class="vote-weight">وزن ${v.buy.weight} • ${buyPct}%</div>
          </div>
          <div class="vote-vs">مقابل</div>
          <div class="vote-side ${v.winner==='SELL'?'win':''}">
            <div class="vote-dir sell">بيع</div>
            <div class="vote-count">${v.sell.count}</div>
            <div class="vote-weight">وزن ${v.sell.weight} • ${sellPct}%</div>
          </div>
        </div>
        <div class="vote-bar">
          <div class="vote-bar-buy" style="width:${buyPct}%"></div>
          <div class="vote-bar-sell" style="width:${sellPct}%"></div>
        </div>
        <div class="vote-foot">
          ${v.neutral.count} محايدة • الفارق ${Math.round(v.margin)} نقطة
          ${v.strongest ? ' • الأقوى: '+escapeHtml(v.strongest.name)+' ('+v.strongest.entryScore+'%)' : ''}
        </div>
      </div>`;
  }

  // ===== 2) نقاط التداول — مباشرة بعد التصويت =====
  if(result.trade && result.trade.stopLoss != null){
    const t = result.trade;
    const basisTxt = t.basedOn==='strategy' ? '🛡️ '+(t.basedOnName||'استراتيجية')
                   : t.basedOn==='support' ? '🛡️ خلف الدعم'
                   : t.basedOn==='resistance' ? '🛡️ خلف المقاومة'
                   : '📏 من ATR';
    html += `
      <div class="section-title">💰 نقاط التداول — ${basisTxt}</div>
      <div class="trade-grid">
        <div class="trade-box"><div class="trade-name">دخول</div><div class="trade-val">${formatPrice(t.entry)}</div></div>
        <div class="trade-box sl"><div class="trade-name">وقف الخسارة</div><div class="trade-val">${formatPrice(t.stopLoss)}</div></div>
        <div class="trade-box tp"><div class="trade-name">هدف 1</div><div class="trade-val">${formatPrice(t.takeProfit1)}</div></div>
        <div class="trade-box tp"><div class="trade-name">هدف 2</div><div class="trade-val">${formatPrice(t.takeProfit2)}</div></div>
      </div>
      <div class="risk-line">
        المخاطرة <strong>${formatPrice(t.riskDistance)}</strong>
        ${t.riskATR?` (${t.riskATR}× ATR)`:''} •
        العائد الفعلي <strong>1 : ${t.realRR ?? t.rrRatio ?? 2}</strong>
      </div>
  `;

    // واقعية الهدف: هل يبلغه السعر أصلاً على هذا الفريم؟
    const L = engTop && engTop.mainLevels;
    if(L){
      if(L.oddsTP1!=null){
        html += `
          <div class="odds-box">
            <div class="odds-title">📏 هل الهدف واقعي؟ — قياس من ${L.horizon} شمعة سابقة</div>
            ${L.optimalRR?`<div class="odds-opt">🎯 العائد الأمثل لهذا السوق: <strong>1 : ${L.optimalRR}</strong>${L.optimalRR!==L.rr?` (طلبت 1:${L.rr})`:''}</div>`:''}
            <div class="odds-grid">
              <div class="odds-item"><span>بلوغ هدف 1</span><strong style="color:${L.oddsTP1>=45?'var(--success)':L.oddsTP1>=25?'var(--warning)':'var(--danger)'}">${L.oddsTP1}%</strong></div>
              <div class="odds-item"><span>بلوغ هدف 2</span><strong>${L.oddsTP2}%</strong></div>
              <div class="odds-item"><span>ضرب الوقف</span><strong style="color:var(--danger)">${L.oddsSL}%</strong></div>
              <div class="odds-item"><span>الحركة المعتادة</span><strong>${formatPrice(L.typicalMove)}</strong></div>
            </div>
          </div>`;
      }
      if(L.capped){
        html += `<div class="alert-box" style="font-size:.82em">✂️ ${escapeHtml(L.note)}</div>`;
      }
      if(L.shrunkStop){
        html += `<div class="alert-box info" style="font-size:.82em">
          ✂️ ضُيّق الوقف تلقائياً — الوقف الأصلي كان أوسع من الحركة التي يقطعها السعر عادةً، فكان الهدف سيصبح أصغر من المخاطرة.
        </div>`;
      }
      if(L.expectancy!=null){
        const evCol = L.expectancy>=0.25?'var(--success)':L.expectancy>=0?'var(--warning)':'var(--danger)';
        const evClass = L.expectancy>=0.25?'success':L.expectancy>=0?'':'danger';
        html += `
          <div class="alert-box ${evClass}" style="font-weight:700;font-size:.85em">
            ${L.expectancy>=0.25?'✅':L.expectancy>=0?'⚠️':'⛔'}
            القيمة المتوقعة <span style="color:${evCol}">${L.expectancy}</span> — ${escapeHtml(L.evVerdict)}
            <div style="font-weight:400;font-size:.9em;opacity:.85;margin-top:4px">
              (${L.oddsTP1}% × ${L.realRR}) − (${L.oddsSL}% × 1) = ${L.expectancy}
              ${L.expectancy<0?'<br>الاتجاه قد يكون صحيحاً، لكن احتمال ضرب الوقف يفوق مكافأة الهدف.':''}
            </div>
          </div>`;
      } else if(L.worthIt===false){
        html += `<div class="alert-box danger" style="font-weight:700;font-size:.85em">
          ⛔ العائد الفعلي 1:${L.realRR} — المكافأة أصغر من المخاطرة.
        </div>`;
      }
      if(L.alternative){
        html += L.alternative.impossible
          ? `<div class="alert-box danger" style="font-size:.82em">${escapeHtml(L.alternative.note)}</div>`
          : `<div class="alert-box success" style="font-size:.82em">
               🔄 <strong>بديل مقترح</strong> — وقف ${formatPrice(L.alternative.stopLoss)}
               (${L.alternative.riskATR}× ATR) وهدف ${formatPrice(L.alternative.takeProfit1)}<br>
               ${escapeHtml(L.alternative.note)}
             </div>`;
      }
      if(!L.capped && L.worthIt!==false && L.expectancy==null){
        html += `<div class="alert-box info" style="font-size:.8em">🛡️ ${escapeHtml(L.note)}</div>`;
      }
    }
  }
  html += `
  `;

  // ⛔ تحذير الحدث الاقتصادي القادم (الأهم - في الأعلى)
  if(result.eventWarning){
    const isCritical = result.eventWarning.includes('⛔');
    html += `<div class="alert-box ${isCritical?'danger':''}" style="font-weight:700">${escapeHtml(result.eventWarning)}</div>`;
  }

  // القاعدة الذهبية: تعارض الفريم الأكبر (أهم تحذير)
  if(result.higherTF){
    const h = result.higherTF;
    const boxClass = h.conflict ? 'danger' : (h.direction === combined.finalDirection ? 'success' : 'info');
    html += `<div class="alert-box ${boxClass}" style="font-weight:${h.conflict?'700':'400'}">${escapeHtml(h.note)}</div>`;
  }

  // نافذة الأخبار الأمريكية (3:30م / 5:30م / 9:30م بتوقيت تركيا)
  if(result.newsWindow && result.newsWindow.inWindow){
    html += `<div class="alert-box danger" style="font-weight:700">${escapeHtml(result.newsWindow.warning)}</div>`;
  }

  // توقيت الشمعة (الدخول عند افتتاح شمعة جديدة)
  if(result.candleTiming){
    const c = result.candleTiming;
    html += `<div class="alert-box ${c.isFresh?'success':'info'}">${escapeHtml(c.note)}</div>`;
  }

  // تعديل التعلم الذاتي
  if(result.learning.applied){
    const adj = result.learning.confidenceAdjustment;
    const type = adj>0?'success':adj<0?'danger':'info';
    html += `<div class="alert-box ${type}">🧠 ${escapeHtml(result.learning.note)}</div>`;
  }

  // ===== محرك الاستراتيجيات: كل استراتيجية على حدة =====
  const eng = result.strategyEngine;
  if(eng){
    const ref = eng.referee;

    // شريط الحَكَم (ADX)
    if(ref && ref.available){
      const refClass = !ref.allowTrading ? 'danger'
                     : ref.multiplier >= 1 ? 'success' : '';
      html += `
        <div class="section-title">⚖️ الحَكَم: ADX (لا يصوّت — يقرّر هل تُقبل الأصوات)</div>
        <div class="alert-box ${refClass}">
          <strong>${escapeHtml(ref.regime)}</strong> — ${escapeHtml(ref.note)}<br>
          <span style="opacity:.85;font-size:.9em">
            ADX ${ref.adx} • +DI ${ref.plusDI} • −DI ${ref.minusDI} • الفجوة ${ref.spread}
            • معامل التعديل ×${ref.multiplier}
          </span>
        </div>`;
    }

    // منطقة الدخول الإجمالية
    const z = eng.zone || {};
    const zColor = eng.avgFreshness>=75 ? 'var(--success)'
                 : eng.avgFreshness>=50 ? '#84cc16'
                 : eng.avgFreshness>=25 ? 'var(--warning)' : 'var(--danger)';
    html += `
      <div class="section-title">🎯 هل السعر في منطقة دخول جيدة؟</div>
      <div class="entry-zone">
        <div class="entry-zone-head">
          <span class="entry-zone-label" style="color:${zColor}">${escapeHtml(z.label||'-')}</span>
          <span class="entry-zone-pct" style="color:${zColor}">${eng.avgFreshness}%</span>
        </div>
        <div class="fresh-bar"><div class="fresh-fill" style="width:${eng.avgFreshness}%;background:${zColor}"></div></div>
        <div class="entry-zone-advice">${escapeHtml(z.advice||'')}</div>
        <div class="entry-zone-stats">
          متوسط درجة الدخول <strong>${eng.avgEntryScore}%</strong> •
          إجماع <strong>${eng.consensus}%</strong> •
          ${eng.agreeCount} من ${eng.totalCount} استراتيجية متفقة
        </div>
      </div>`;

    // النصيحة النهائية
    if(eng.advice){
      const aClass = eng.advice.enter ? 'success' : 'danger';
      html += `<div class="alert-box ${aClass}" style="font-weight:700">
        ${eng.advice.enter?'✅':'⛔'} ${escapeHtml(eng.advice.headline)} — ${escapeHtml(eng.advice.reason)}
      </div>`;
    }

    // جدول الاستراتيجيات
    html += `<div class="section-title">📐 الاستراتيجيات التسع — كل واحدة على حدة</div>`;
    const ordered = eng.strategies.slice().sort((a,b)=>b.entryScore-a.entryScore);
    ordered.forEach(st=>{
      const dirAr = st.direction==='BUY'?'شراء':st.direction==='SELL'?'بيع':'محايد';
      const dirCol = st.direction==='BUY'?'var(--success)':st.direction==='SELL'?'var(--danger)':'var(--hold)';
      const scoreCol = st.entryScore>=65?'var(--success)':st.entryScore>=40?'var(--warning)':'var(--danger)';
      const kindAr = st.kind==='trend'?'اتجاه':'لحظية';
      html += `
        <div class="strat-item" style="border-right:4px solid ${dirCol}">
          <div class="strat-head">
            <div class="strat-name">
              ${st.recommend?'<span class="strat-tick">✔</span>':''}
              ${escapeHtml(st.name)}
              <span class="strat-kind">${kindAr}</span>
            </div>
            <div class="strat-score" style="color:${scoreCol}">${st.entryScore}%</div>
          </div>
          <div class="strat-meters">
            <div class="strat-meter">
              <span>الاتجاه</span><strong style="color:${dirCol}">${dirAr}</strong>
            </div>
            <div class="strat-meter">
              <span>قوة الإشارة</span><strong>${st.strength}%</strong>
            </div>
            <div class="strat-meter">
              <span>النضارة</span><strong>${st.freshness}%</strong>
            </div>
            <div class="strat-meter">
              <span>الحالة</span><strong>${escapeHtml(st.zone.label)}</strong>
            </div>
          </div>
          <div class="fresh-bar sm"><div class="fresh-fill" style="width:${st.freshness}%;background:${scoreCol}"></div></div>
          ${st.hasSignal ? `<div class="strat-detail">
              إشارة منذ <strong>${st.barsAgo}</strong> شمعة عند <strong>${formatPrice(st.entryPrice)}</strong>
              — تحرك السعر <strong>${st.movedATR}</strong> ATR ${st.movedATR>0?'لصالحها':'ضدها'}
            </div>` : `<div class="strat-detail">لا إشارة جديدة</div>`}
          ${st.note?`<div class="strat-note">${escapeHtml(st.note)}</div>`:''}
          ${st.extra && st.extra.state?`<div class="strat-note">${escapeHtml(st.extra.state)}</div>`:''}
          ${st.levels ? `
            <div class="strat-levels">
              <div class="slv"><span>دخول</span><strong>${formatPrice(st.levels.entry)}</strong></div>
              <div class="slv sl"><span>وقف</span><strong>${formatPrice(st.levels.stopLoss)}</strong></div>
              <div class="slv tp"><span>هدف 1</span><strong>${formatPrice(st.levels.takeProfit1)}</strong></div>
              <div class="slv tp"><span>هدف 2</span><strong>${formatPrice(st.levels.takeProfit2)}</strong></div>
            </div>
            <div class="strat-risk">
              مخاطرة ${formatPrice(st.levels.riskDistance)} (${st.levels.riskATR}× ATR)
              • عائد 1:${st.levels.realRR}${st.levels.worthIt===false?' <span style="color:var(--danger)">⛔ غير مجدٍ</span>':''}
              — الوقف من ${escapeHtml(st.levels.basedOn)}
            </div>` : ''}
        </div>`;
    });

    // خطوط الوقف المقترحة من الاستراتيجيات
    if(eng.stopCandidates && eng.stopCandidates.length){
      html += `<div class="section-title">🛡️ خطوط وقف جاهزة من الاستراتيجيات</div><div class="ind-grid">`;
      eng.stopCandidates.forEach(sc=>{
        html += `<div class="ind-item"><div class="ind-name">${escapeHtml(sc.from)}</div><div class="ind-val">${formatPrice(sc.level)}</div></div>`;
      });
      html += `</div>`;
    }
  }

  // المؤشرات المرجعية (بلا وزن في القرار)
  const ind = result.indicators;
  html += `
    <div class="section-title">📊 قراءات مرجعية</div>
    <div class="ind-grid">
      <div class="ind-item"><div class="ind-name">ATR (التقلب)</div><div class="ind-val">${ind.atr??'-'}</div></div>
      <div class="ind-item"><div class="ind-name">ADX</div><div class="ind-val">${ind.adx??'-'}</div></div>
      <div class="ind-item"><div class="ind-name">+DI / −DI</div><div class="ind-val">${ind.plusDI??'-'} / ${ind.minusDI??'-'}</div></div>
      <div class="ind-item"><div class="ind-name">فجوة DI</div><div class="ind-val ${ind.diSpread>=8?'bull':''}">${ind.diSpread??'-'}</div></div>
      <div class="ind-item"><div class="ind-name">MA50 (مرجع بصري)</div><div class="ind-val ${ind.ma50!=null && result.price>ind.ma50?'bull':'bear'}">${formatPrice(ind.ma50)}${ind.ma50Slope?' ('+ind.ma50Slope+')':''}</div></div>
      <div class="ind-item"><div class="ind-name">حالة السوق</div><div class="ind-val">${escapeHtml(ind.regime||'-')}</div></div>
    </div>
  `;

  // الأسباب
  if(result.technical.reasons && result.technical.reasons.length){
    html += `<div class="section-title">📝 أسباب الإشارة</div><div class="reasons">`;
    result.technical.reasons.forEach(r=>{
      html += `<div class="reason">${escapeHtml(r)}</div>`;
    });
    html += `</div>`;
  }

  // الأخبار الحية
  if(result.fundamental.success && result.fundamental.news){
    html += `
      <div class="section-title">📰 الأخبار الحية المؤثرة</div>
      <div class="alert-box info">${escapeHtml(result.fundamental.fundamentalSummary)}</div>
    `;
    result.fundamental.news.slice(0,5).forEach(n=>{
      const ageText = n.ageHours!=null ? (n.ageHours<1?'الآن':n.ageHours+' ساعة') : '';
      html += `
        <div class="news-item">
          <div class="news-title">${escapeHtml(n.title)}</div>
          <div class="news-meta">
            <span>${escapeHtml(n.source)}</span>
            ${ageText?`<span style="color:var(--text-dim)">منذ ${ageText}</span>`:''}
            <span class="tag ${n.impact}">${n.impact==='high'?'تأثير عالٍ':n.impact==='medium'?'متوسط':'منخفض'}</span>
            <span class="tag ${n.sentiment}">${n.sentiment==='bullish'?'صاعد':n.sentiment==='bearish'?'هابط':'محايد'}</span>
          </div>
        </div>
      `;
    });
  } else if(result.fundamental.error){
    html += `<div class="alert-box">📰 التحليل الأساسي: ${escapeHtml(result.fundamental.error)}</div>`;
  }

  // 📅 التقويم الاقتصادي القادم
  if(result.economicCalendar && result.economicCalendar.events && result.economicCalendar.events.length){
    html += `<div class="section-title">📅 أحداث اقتصادية قادمة (24 ساعة)</div>`;
    result.economicCalendar.events.slice(0,6).forEach(e=>{
      const impact = (e.impact||'').toLowerCase();
      const impactClass = (impact==='high'||impact==='3')?'high':(impact==='medium'||impact==='2')?'medium':'low';
      const impactText = impactClass==='high'?'عالٍ':impactClass==='medium'?'متوسط':'منخفض';
      const eventTime = e.time ? new Date(e.time).toLocaleString('en-GB',{hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit'}) : '';
      html += `
        <div class="news-item">
          <div class="news-title">${escapeHtml(e.event || e.eventName || 'حدث اقتصادي')}</div>
          <div class="news-meta">
            <span>${escapeHtml(eventTime)}</span>
            <span class="tag ${impactClass}">تأثير ${impactText}</span>
            ${e.estimate?`<span style="color:var(--text-dim)">متوقع: ${escapeHtml(String(e.estimate))}</span>`:''}
          </div>
        </div>
      `;
    });
  }

  // 🌍 التوترات السياسية (للذهب والفضة)
  if(result.geopolitical){
    if(result.geopolitical.success){
      const g = result.geopolitical;
      const levelText = g.level==='high'?'عالية':g.level==='medium'?'متوسطة':'منخفضة';
      const levelClass = g.level==='high'?'danger':g.level==='medium'?'warning':'success';
      html += `<div class="section-title">🌍 التوترات السياسية العالمية</div>`;
      html += `<div class="alert-box ${levelClass==='success'?'success':levelClass}">مستوى التوتر: ${levelText} — ${escapeHtml(g.note)}</div>`;
      if(g.articles && g.articles.length){
        g.articles.slice(0,3).forEach(a=>{
          html += `
            <div class="news-item">
              <div class="news-title">${escapeHtml(a.title)}</div>
              <div class="news-meta"><span>${escapeHtml(a.source)}</span></div>
            </div>
          `;
        });
      }
    } else {
      html += `<div class="alert-box">🌍 التوترات السياسية: ${escapeHtml(result.geopolitical.error||'غير متاح')}</div>`;
    }
  }

  // 📊 البيانات الاقتصادية الحقيقية (التضخم، الفائدة من FRED)
  if(result.economicData && result.economicData.success){
    const e = result.economicData;
    const d = e.data;
    html += `<div class="section-title">📊 البيانات الاقتصادية الرسمية (FRED)</div>`;
    html += `<div class="trade-grid">`;
    if(d.inflation_cpi){
      html += `<div class="trade-box"><div class="trade-name">التضخم CPI</div><div class="trade-val">${d.inflation_cpi.latest}</div></div>`;
    }
    if(d.fed_rate){
      html += `<div class="trade-box"><div class="trade-name">الفائدة</div><div class="trade-val">${d.fed_rate.latest}%</div></div>`;
    }
    if(d.unemployment){
      html += `<div class="trade-box"><div class="trade-name">البطالة</div><div class="trade-val">${d.unemployment.latest}%</div></div>`;
    }
    html += `</div>`;
    if(e.insights && e.insights.length){
      const biasClass = e.goldBias==='bullish'?'success':e.goldBias==='bearish'?'danger':'';
      html += `<div class="alert-box ${biasClass}">${e.insights.map(escapeHtml).join('<br>')}</div>`;
    }
  }

  // 📅 الأحداث الاقتصادية القادمة (التقويم)
  if(result.upcomingEvents && result.upcomingEvents.success && result.upcomingEvents.events.length){
    html += `<div class="section-title">📅 أحداث اقتصادية قادمة</div>`;
    result.upcomingEvents.events.slice(0,5).forEach(e=>{
      const impactColor = e.impact==='High' ? '#dc2626' : '#f59e0b';
      const impactText = e.impact==='High' ? 'عالي' : 'متوسط';
      const timeText = e.hoursUntil <= 0 ? 'الآن' : e.hoursUntil < 24 ? `بعد ${e.hoursUntil} ساعة` : `بعد ${Math.round(e.hoursUntil/24)} يوم`;
      html += `
        <div class="news-item" style="border-right:3px solid ${impactColor}">
          <div class="news-title">${escapeHtml(e.event)} <span style="color:${impactColor};font-size:.85em">(${impactText})</span></div>
          <div class="news-meta"><span>${escapeHtml(e.country)}</span> • <span>${timeText}</span>${e.forecast?` • متوقع: ${escapeHtml(e.forecast)}`:''}</div>
        </div>
      `;
    });
  }

  // ⛓️ مؤشرات البلوكتشين (للعملات الرقمية)
  if(result.cryptoMetrics && result.cryptoMetrics.success){
    const m = result.cryptoMetrics;
    html += `<div class="section-title">⛓️ مؤشرات السوق (CoinGecko)</div>`;
    html += `<div class="ind-grid">`;
    if(m.marketCapRank) html += `<div class="ind-item"><div class="ind-name">الترتيب السوقي</div><div class="ind-val">#${m.marketCapRank}</div></div>`;
    if(m.priceChange24h!=null) html += `<div class="ind-item"><div class="ind-name">تغير 24س</div><div class="ind-val ${m.priceChange24h>0?'bull':'bear'}">${m.priceChange24h.toFixed(2)}%</div></div>`;
    if(m.priceChange7d!=null) html += `<div class="ind-item"><div class="ind-name">تغير 7 أيام</div><div class="ind-val ${m.priceChange7d>0?'bull':'bear'}">${m.priceChange7d.toFixed(2)}%</div></div>`;
    if(m.sentimentUp!=null) html += `<div class="ind-item"><div class="ind-name">مشاعر إيجابية</div><div class="ind-val ${m.sentimentUp>50?'bull':'bear'}">${m.sentimentUp.toFixed(0)}%</div></div>`;
    if(m.athChangePct!=null) html += `<div class="ind-item"><div class="ind-name">من القمة التاريخية</div><div class="ind-val bear">${m.athChangePct.toFixed(1)}%</div></div>`;
    html += `</div>`;
  }

  // ₿ شبكة البيتكوين (للبيتكوين فقط)
  if(result.bitcoinNetwork && result.bitcoinNetwork.success){
    const n = result.bitcoinNetwork;
    html += `<div class="section-title">₿ شبكة البيتكوين (Blockchain.info)</div>`;
    html += `<div class="ind-grid">`;
    if(n.txCount24h) html += `<div class="ind-item"><div class="ind-name">معاملات 24س</div><div class="ind-val">${n.txCount24h.toLocaleString()}</div></div>`;
    if(n.hashRate) html += `<div class="ind-item"><div class="ind-name">قوة التعدين</div><div class="ind-val">${(n.hashRate/1e9).toFixed(1)} EH/s</div></div>`;
    html += `</div>`;
  }

  html += `</div>`;
  container.innerHTML = html;
  container.scrollIntoView({behavior:'smooth', block:'start'});
}

/* ---------- تنفيذ التحليل ---------- */
async function performAnalysis(){
  const asset = appState.selectedAsset;
  const tf = appState.selectedTimeframe;

  const assetInfo = DataFeed.getAssetInfo(asset) || {};
  if(assetInfo.type==='metal' && !appState.settings.twelveDataKey){
    showToast('أضف مفتاح Twelve Data للمعادن من الإعدادات','error');
    return;
  }

  document.getElementById('loading').style.display='block';
  document.getElementById('resultsContainer').innerHTML='';
  document.getElementById('analyzeBtn').disabled=true;

  try{
    document.getElementById('loadingText').textContent = 'جلب بيانات الأسعار...';

    const result = await Engine.fullAnalysis(asset, tf, {
      twelveDataKey: appState.settings.twelveDataKey,
      finnhubKey: appState.settings.finnhubKey,
      useNews: !!appState.settings.finnhubKey,
      rrRatio: appState.settings.rrRatio,
      learningModel: appState.model
    });

    if(result.success){
      // حفظ في السجل
      const record = {
        id: Date.now(),
        asset, timeframe: tf,
        recommendation: result.combined.finalDirection,
        confidence: result.learning.applied ? result.learning.adjustedConfidence : result.combined.finalConfidence,
        technicalConfidence: result.combined.technicalConfidence,
        fundamentalConfidence: result.combined.fundamentalConfidence,
        price: result.price,
        entry: result.trade.entry,
        sl: result.trade.stopLoss,
        tp1: result.trade.takeProfit1,
        tp2: result.trade.takeProfit2,
        timestamp: new Date().toISOString(),
        result: null
      };
      appState.history.unshift(record);
      if(appState.history.length>1000) appState.history = appState.history.slice(0,1000);
      await saveHistory();
    }

    renderResults(result);
  }catch(err){
    showToast('خطأ: '+err.message,'error');
  }finally{
    document.getElementById('loading').style.display='none';
    document.getElementById('analyzeBtn').disabled=false;
  }
}

/* ---------- السجل والتعلم الذاتي ---------- */
function renderHistory(){
  const c = document.getElementById('historyContainer');
  if(!appState.history.length){
    c.innerHTML = '<div class="empty">لا توجد تحليلات بعد</div>';
    return;
  }
  c.innerHTML = appState.history.slice(0,50).map((it,idx)=>{
    const dir = it.recommendation.toLowerCase();
    const dirAr = it.recommendation==='BUY'?'شراء':it.recommendation==='SELL'?'بيع':'انتظار';
    const date = new Date(it.timestamp);
    return `
      <div class="history-item" style="position:relative">
        <button class="delete-record-btn" data-idx="${idx}" title="حذف">×</button>
        <div class="history-head">
          <div>
            <strong>${escapeHtml(it.asset)}</strong> <span style="color:var(--text-dim);font-size:.8em">${escapeHtml(it.timeframe)}</span>
          </div>
          <span class="tag ${dir==='buy'?'bullish':dir==='sell'?'bearish':'neutral'}">${dirAr} ${it.confidence}%</span>
        </div>
        <div style="font-size:.78em;color:var(--text-dim)">
          ${date.toLocaleString('en-GB')} • السعر: ${formatPrice(it.price)}
          ${it.entry?` • SL: ${formatPrice(it.sl)} • TP1: ${formatPrice(it.tp1)}`:''}
        </div>
        ${it.recommendation!=='HOLD' ? `
          <div class="result-btns">
            <button class="result-btn win ${it.result==='success'?'active':''}" data-idx="${idx}" data-result="success">✅ ربح</button>
            <button class="result-btn loss ${it.result==='failure'?'active':''}" data-idx="${idx}" data-result="failure">❌ خسارة</button>
          </div>
        `:''}
      </div>
    `;
  }).join('');

  c.querySelectorAll('.result-btn').forEach(btn=>{
    btn.addEventListener('click', ()=>markResult(parseInt(btn.dataset.idx), btn.dataset.result));
  });

  c.querySelectorAll('.delete-record-btn').forEach(btn=>{
    btn.addEventListener('click', ()=>deleteRecord(parseInt(btn.dataset.idx)));
  });
}

/* حذف صفقة من السجل (بدون تأثير على إحصائيات النجاح/الفشل المسجّلة مسبقاً) */
async function deleteRecord(idx){
  const item = appState.history[idx];
  if(!item) return;
  // لو كانت الصفقة لها نتيجة مسجّلة (ربح/خسارة)، نعدّل العدّادات قبل الحذف
  if(item.result === 'success') appState.model.successCount--;
  else if(item.result === 'failure') appState.model.failureCount--;
  appState.history.splice(idx, 1);
  await saveHistory();
  await saveModel();
  renderHistory();
  renderStats();
  showToast('تم حذف الصفقة', 'success');
}

async function markResult(idx, result){
  const item = appState.history[idx];
  if(!item) return;
  const old = item.result;

  // تراجع عن النتيجة القديمة
  if(old){
    if(old==='success') appState.model.successCount--;
    else if(old==='failure') appState.model.failureCount--;
    appState.model.totalRecorded--;
    const key = `${item.asset}_${item.timeframe}_${item.recommendation}`;
    if(appState.model.patterns[key] && appState.model.patterns[key][old]>0){
      appState.model.patterns[key][old]--;
    }
  }

  item.result = result;
  appState.model.totalRecorded++;
  if(result==='success') appState.model.successCount++;
  else appState.model.failureCount++;

  const key = `${item.asset}_${item.timeframe}_${item.recommendation}`;
  if(!appState.model.patterns[key]) appState.model.patterns[key] = {success:0, failure:0};
  appState.model.patterns[key][result]++;
  appState.model.lastUpdate = new Date().toISOString();

  await saveHistory();
  await saveModel();
  renderHistory();
  renderStats();

  showToast(result==='success'?'النموذج تعلّم من النجاح 🧠':'النموذج تعلّم من الخسارة','success');
}

/* ---------- الإحصائيات والأنماط ---------- */
function renderStats(){
  document.getElementById('sTotal').textContent = appState.history.length;
  document.getElementById('sRecorded').textContent = appState.model.totalRecorded;
  document.getElementById('sWins').textContent = appState.model.successCount;
  document.getElementById('sLosses').textContent = appState.model.failureCount;
  const rate = appState.model.totalRecorded ?
    Math.round(appState.model.successCount/appState.model.totalRecorded*100)+'%' : '-';
  document.getElementById('sWinRate').textContent = rate;

  const patternsContainer = document.getElementById('patternsContainer');
  const patterns = [];
  Object.entries(appState.model.patterns||{}).forEach(([key,data])=>{
    const total = data.success+data.failure;
    if(total>=3) patterns.push({ key, total, rate: data.success/total, ...data });
  });
  if(!patterns.length){
    patternsContainer.innerHTML = '<div class="empty">سجّل 3+ صفقات لرؤية الأنماط</div>';
    return;
  }
  patterns.sort((a,b)=>b.rate-a.rate);
  patternsContainer.innerHTML = patterns.map(p=>{
    const pct = Math.round(p.rate*100);
    const color = p.rate>=0.6?'var(--success)':p.rate>=0.45?'var(--warning)':'var(--danger)';
    return `
      <div class="history-item" style="border-right:4px solid ${color}">
        <div class="history-head">
          <strong>${escapeHtml(p.key)}</strong>
          <span class="stat-val" style="color:${color}">${pct}%</span>
        </div>
        <div style="font-size:.78em;color:var(--text-dim)">${p.success} نجاح / ${p.failure} خسارة من ${p.total} صفقة</div>
      </div>
    `;
  }).join('');
}

/* ---------- التصدير والاستيراد ---------- */
async function exportData(){
  try{
    const data = await Storage.exportAll(CRITICAL_KEYS);
    const blob = new Blob([JSON.stringify(data,null,2)], {type:'application/json'});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'trading_backup_v61_'+new Date().toISOString().slice(0,10)+'.json';
    a.click();
    URL.revokeObjectURL(a.href);
    await Storage.markExportDate();
    await checkBackupReminder();
    showToast('تم التصدير ✅ احفظ الملف في مكان آمن','success');
  }catch(e){
    showToast('خطأ في التصدير: '+e.message,'error');
  }
}

async function importData(file){
  try{
    const text = await file.text();
    const data = JSON.parse(text);
    if(!data.data) throw new Error('ملف غير صالح');
    if(!confirm('سيُستبدل السجل الحالي ببيانات النسخة الاحتياطية. متابعة؟')) return;
    const count = await Storage.importAll(data);
    await loadAllData();
    renderHistory(); renderStats();
    showToast(`تم استيراد ${count} مفاتيح بيانات ✅`,'success');
  }catch(e){
    showToast('خطأ في الاستيراد: '+e.message,'error');
  }
}

/* ============================================================
   ربط الأحداث - بعد جهوزية DOM
   ============================================================ */
document.addEventListener('DOMContentLoaded', async function(){

  // فحص صحة التخزين أولاً
  const health = await Storage.healthCheck(CRITICAL_KEYS);
  // فحص صحة التخزين (صامت)
  if(!health.lsAvailable && !health.idbAvailable){
    showToast('⚠️ التخزين معطّل - البيانات لن تُحفظ','error');
  }

  // تحميل البيانات
  await loadAllData();

  // التنقل بين التبويبات
  document.querySelectorAll('.nav-item').forEach(item=>{
    item.addEventListener('click',()=>{
      const tab = item.dataset.tab;
      document.querySelectorAll('.tab-content').forEach(t=>t.classList.remove('active'));
      document.querySelectorAll('.nav-item').forEach(n=>n.classList.remove('active'));
      document.getElementById('tab-'+tab).classList.add('active');
      item.classList.add('active');
      if(tab==='history') renderHistory();
      if(tab==='stats') renderStats();
      window.scrollTo(0,0);
    });
  });

  // اختيار الأصل
  // اختيار الأصل (قائمة منسدلة)
  const assetSelectEl = document.getElementById('assetSelect');
  if(assetSelectEl){
    assetSelectEl.value = appState.selectedAsset;
    assetSelectEl.addEventListener('change', ()=>{
      appState.selectedAsset = assetSelectEl.value;
      // مسح النتائج القديمة فوراً لتجنّب الالتباس
      const rc = document.getElementById('resultsContainer');
      if(rc) rc.innerHTML = '';
      const label = assetSelectEl.options[assetSelectEl.selectedIndex].text;
      showToast('تم اختيار '+label+' — اضغط "تحليل شامل"','info');
    });
  }

  // اختيار الفريم
  document.querySelectorAll('.tf-pill').forEach(pill=>{
    pill.addEventListener('click',()=>{
      document.querySelectorAll('.tf-pill').forEach(p=>p.classList.remove('active'));
      pill.classList.add('active');
      appState.selectedTimeframe = pill.dataset.tf;
      // مسح النتائج القديمة عند تغيير الفريم
      const rc = document.getElementById('resultsContainer');
      if(rc) rc.innerHTML = '';
    });
  });

  // زر التحليل
  document.getElementById('analyzeBtn').addEventListener('click', performAnalysis);

  // مسح السجل
  document.getElementById('clearHistoryBtn').addEventListener('click', async ()=>{
    if(confirm('مسح كل السجل؟ (نموذج التعلم سيبقى)')){
      appState.history = [];
      await saveHistory();
      renderHistory();
      showToast('تم المسح','success');
    }
  });

  // حفظ الإعدادات
  document.getElementById('saveSettingsBtn').addEventListener('click', async ()=>{
    appState.settings.twelveDataKey = document.getElementById('twelveDataKey').value.trim();
    appState.settings.finnhubKey = document.getElementById('finnhubKey').value.trim();
    appState.settings.fredKey = document.getElementById('fredKey').value.trim();
    appState.settings.rrRatio = parseFloat(document.getElementById('rrSelect').value);
    await saveSettings();
    showToast('تم الحفظ ✅','success');
  });

  // التصدير
  document.getElementById('exportBtn').addEventListener('click', exportData);

  // الاستيراد
  document.getElementById('importBtn').addEventListener('click', ()=>{
    document.getElementById('importFile').click();
  });
  document.getElementById('importFile').addEventListener('change', e=>{
    if(e.target.files[0]) importData(e.target.files[0]);
  });

  // إعادة التعيين
  document.getElementById('resetBtn').addEventListener('click', async ()=>{
    if(!confirm('سيُحذف كل شيء (السجل، النموذج، الإعدادات). متأكد؟')) return;
    if(!confirm('تأكيد أخير — لا يمكن التراجع!')) return;
    localStorage.clear();
    try{ indexedDB.deleteDatabase('tradingAgent_v61'); }catch(e){}
    location.reload();
  });

  // ملء الحقول المحفوظة
  document.getElementById('twelveDataKey').value = appState.settings.twelveDataKey || '';
  document.getElementById('finnhubKey').value = appState.settings.finnhubKey || '';
  document.getElementById('fredKey').value = appState.settings.fredKey || '';
  document.getElementById('rrSelect').value = appState.settings.rrRatio || 2;

  // فحص النسخة الاحتياطية
  await checkBackupReminder();
  renderStats();

  // تسجيل Service Worker مع إجبار التحديث الفوري
  if('serviceWorker' in navigator){
    navigator.serviceWorker.register('sw.js').then(reg=>{
      reg.update(); // فحص تحديث فوري عند فتح التطبيق
      // فحص دوري إضافي كل دقيقتين (يلتقط أي تحديث جديد بسرعة)
      setInterval(()=>{ reg.update(); }, 120000);
    }).catch(()=>{});
    // عند تفعيل service worker جديد، أعد تحميل الصفحة مرة واحدة لضمان أحدث الملفات
    let refreshed = false;
    navigator.serviceWorker.addEventListener('controllerchange', ()=>{
      if(refreshed) return;
      refreshed = true;
      window.location.reload();
    });
  }

  console.log('✅ تطبيق NT جاهز');
});

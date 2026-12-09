/* ============================================================
   indicators.js v7 — بنية تحتية فقط
   ------------------------------------------------------------
   حُذف من النسخة السابقة (كانت تصوّت على الاتجاه):
     ✗ OsMA          — الزخم مغطّى بـ Squeeze و WaveTrend والانحرافات
     ✗ Stochastic    — موجود داخل محرك الانحرافات
     ✗ Williams %R   — نفس ما يقيسه Stochastic
     ✗ Bears Power   — نفس بُعد الزخم
     ✗ MA50 (تصويت)  — استُبدل بـ EMA34 و HMA 4/108
     ✗ Volume (تصويت)— موجود داخل OBV و CMF و MFI و VWMACD
   السبب: كلها كانت تقيس بُعدين فقط (زخم واتجاه) بأسماء مختلفة،
   فتُنتج إجماعاً وهمياً. القرار الاتجاهي انتقل كاملاً إلى
   strategies.js حيث كل استراتيجية مستقلة وقابلة للقياس وحدها.

   ما بقي هنا ضروري وظيفياً لا تصويتياً:
     ✓ ATR              — لحساب الوقف وقياس التقادم
     ✓ الدعم والمقاومة  — لوضع الوقف خلف هيكل حقيقي
     ✓ MA50 (عرض فقط)   — مرجع بصري، بلا وزن في القرار
   ============================================================ */
"use strict";

const Indicators = (function(){

  const S = (typeof Series!=='undefined') ? Series : require('./series.js');

  /* ---------- ATR ---------- */
  function atr(highs, lows, closes, period=14){
    if(closes.length < period+1) return null;
    const trs = [];
    for(let i=1;i<closes.length;i++){
      trs.push(Math.max(
        highs[i]-lows[i],
        Math.abs(highs[i]-closes[i-1]),
        Math.abs(lows[i]-closes[i-1])
      ));
    }
    let v = trs.slice(0,period).reduce((a,b)=>a+b,0)/period;
    for(let i=period;i<trs.length;i++) v = (v*(period-1)+trs[i])/period;
    return v;
  }

  /* ---------- الدعم والمقاومة من القمم والقيعان الفعلية ---------- */
  function supportResistance(highs, lows, closes){
    const lookback = Math.min(60, closes.length);
    const recentH = highs.slice(-lookback);
    const recentL = lows.slice(-lookback);
    const price = closes[closes.length-1];
    const resistances = [], supports = [];
    for(let i=2;i<lookback-2;i++){
      if(recentH[i]>recentH[i-1] && recentH[i]>recentH[i-2] &&
         recentH[i]>recentH[i+1] && recentH[i]>recentH[i+2]){
        if(recentH[i]>price) resistances.push(recentH[i]);
      }
      if(recentL[i]<recentL[i-1] && recentL[i]<recentL[i-2] &&
         recentL[i]<recentL[i+1] && recentL[i]<recentL[i+2]){
        if(recentL[i]<price) supports.push(recentL[i]);
      }
    }
    return {
      supports:    [...new Set(supports)].sort((a,b)=>b-a).slice(0,3),
      resistances: [...new Set(resistances)].sort((a,b)=>a-b).slice(0,3)
    };
  }

  /* ---------- التحليل الشامل ---------- */
  function analyzeAll(candles){
    if(!candles || candles.length < 130){
      return { error:'بيانات غير كافية (يلزم 130 شمعة على الأقل)' };
    }

    const highs  = candles.map(c=>c.high);
    const lows   = candles.map(c=>c.low);
    const closes = candles.map(c=>c.close);
    const price  = closes[closes.length-1];

    const atrVal = atr(highs, lows, closes, 14);
    const sr = supportResistance(highs, lows, closes);

    // كل القرار الاتجاهي من محرك الاستراتيجيات
    const strat = Strategies.runAll(candles);
    if(strat.error) return { error: strat.error };

    // MA50 للعرض فقط — لا وزن له في التصويت
    const ma50 = S.sma(closes,50)[closes.length-1];
    const ma50Old = S.sma(closes,50)[closes.length-6];

    return {
      price,
      timestamp: new Date().toISOString(),
      candleCount: candles.length,
      sr,
      indicators: {
        atr: round(atrVal,5),
        adx: strat.referee.available ? strat.referee.adx : null,
        plusDI: strat.referee.available ? strat.referee.plusDI : null,
        minusDI: strat.referee.available ? strat.referee.minusDI : null,
        diSpread: strat.referee.available ? strat.referee.spread : null,
        regime: strat.referee.regime || null,
        ma50: round(ma50,5),
        ma50Slope: (ma50!=null && ma50Old!=null) ? (ma50>ma50Old?'صاعد':'هابط') : null
      },
      strategyEngine: strat,
      signal: {
        direction: strat.direction,
        technicalConfidence: strat.confidence,
        consensus: strat.consensus,
        avgEntryScore: strat.avgEntryScore,
        avgFreshness: strat.avgFreshness,
        zone: strat.zone,
        advice: strat.advice,
        agreeCount: strat.agreeCount,
        totalCount: strat.totalCount,
        reasons: buildReasons(strat)
      }
    };
  }

  function buildReasons(strat){
    const out = [];
    if(strat.referee && strat.referee.available) out.push('ADX: '+strat.referee.note);
    strat.strategies
      .filter(s=>s.direction===strat.direction && s.hasSignal)
      .sort((a,b)=>b.entryScore-a.entryScore)
      .slice(0,5)
      .forEach(s=>{
        out.push(`${s.name}: ${s.entryScore}% — ${s.zone.label} (منذ ${s.barsAgo} شمعة)`);
      });
    const against = strat.strategies.filter(s=>
      s.direction!==strat.direction && s.direction!=='NEUTRAL' && s.hasSignal);
    if(against.length){
      out.push(`⚠️ ${against.length} استراتيجية تعارض: ${against.map(s=>s.name).join('، ')}`);
    }
    return out;
  }

  function round(v, digits){
    if(v===null||v===undefined||isNaN(v)) return null;
    const m = Math.pow(10,digits);
    return Math.round(v*m)/m;
  }

  return { analyzeAll, atr, supportResistance };
})();

if(typeof module!=='undefined' && module.exports){ module.exports = Indicators; }

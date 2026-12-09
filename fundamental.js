/* ============================================================
   محرك التحليل الأساسي NT
   - الأخبار اللحظية: Finnhub
   - التقويم الاقتصادي + التحذيرات: Finnhub
   - التوترات السياسية (للذهب): GDELT (مجاني، يعمل من المتصفح)
   - مؤشرات البلوكتشين (للكريبتو): CoinGecko + Blockchain.info (مجاني)
   ============================================================ */
"use strict";

// رابط الخادم الوسيط الافتراضي (يمكن تغييره من localStorage تحت المفتاح nt_proxy_url)
const DEFAULT_PROXY_URL = "https://eyadnt.eyadnt78.workers.dev";
function getProxyUrl(){
  try {
    return (typeof localStorage !== 'undefined' && localStorage.getItem('nt_proxy_url')) || DEFAULT_PROXY_URL;
  } catch(e){
    return DEFAULT_PROXY_URL;
  }
}

const FundamentalAnalysis = (function(){

  const BULLISH = ['rise','rally','surge','gain','jump','soar','climb','boost','strong','bullish','up','higher','record','beat','breakout','approval','optimism','demand',
    'صعود','ارتفاع','مكاسب','قوي','إيجابي'];
  const BEARISH = ['fall','drop','plunge','decline','crash','tumble','slide','weak','bearish','down','lower','miss','cut','sell-off','reject','ban','fear','recession',
    'هبوط','انخفاض','خسائر','ضعيف','سلبي','تراجع'];
  const HIGH_IMPACT = ['fed','federal reserve','rate hike','rate cut','inflation','cpi','ppi','nfp','nonfarm','payroll','unemployment','jobless','recession','fomc','powell','gdp','interest rate'];
  const MEDIUM_IMPACT = ['retail','manufacturing','pmi','consumer','housing','home sales','durable goods','earnings','trade balance'];

  // مصطلحات التوترات السياسية (للذهب) - عربي + إنجليزي
  const GEOPOLITICAL = ['war','conflict','sanction','tension','military','nato','attack','strike','invasion','escalation','crisis','missile','nuclear','troops','ceasefire','geopolitical',
    'حرب','نزاع','عقوبات','توتر','عسكري','أزمة','تصعيد','هجوم','صاروخ','نووي','قوات','غزو','اشتباك'];

  function detectSentiment(text){
    const t = text.toLowerCase();
    let b=0, s=0;
    BULLISH.forEach(w=>{ if(t.includes(w)) b++; });
    BEARISH.forEach(w=>{ if(t.includes(w)) s++; });
    if(b>s+1) return 'bullish';
    if(s>b+1) return 'bearish';
    return 'neutral';
  }
  function detectImpact(text){
    const t = text.toLowerCase();
    if(HIGH_IMPACT.some(w=>t.includes(w))) return 'high';
    if(GEOPOLITICAL.some(w=>t.includes(w))) return 'high';
    if(MEDIUM_IMPACT.some(w=>t.includes(w))) return 'medium';
    return 'low';
  }
  function isGeopolitical(text){
    const t = text.toLowerCase();
    return GEOPOLITICAL.some(w=>t.includes(w));
  }

  /* ---------- الأخبار اللحظية (Finnhub) ---------- */
  async function fetchNews(asset, apiKey){
    if(!apiKey) return { success:false, error:'لا يوجد مفتاح Finnhub' };
    const isCrypto = asset.includes('BTC') || ['ETHUSD','BNBUSD','SOLUSD','XRPUSD','ADAUSD','DOGEUSD','AVAXUSD','DOTUSD','LINKUSD','MATICUSD','LTCUSD','TRXUSD','ATOMUSD'].includes(asset);
    const category = isCrypto ? 'crypto' : 'forex';
    const url = `https://finnhub.io/api/v1/news?category=${category}&token=${encodeURIComponent(apiKey)}`;
    try{
      const resp = await fetch(url);
      if(!resp.ok){
        if(resp.status===429) return { success:false, error:'تجاوزت حد الطلبات' };
        if(resp.status===401) return { success:false, error:'مفتاح Finnhub غير صحيح' };
        return { success:false, error:'Finnhub '+resp.status };
      }
      const data = await resp.json();
      if(!Array.isArray(data) || data.length===0) return { success:false, error:'لا أخبار حالياً' };

      const now = Date.now()/1000;
      const last48h = now - 48*3600;
      let filtered = data.filter(n=>n.datetime && n.datetime>=last48h).sort((a,b)=>b.datetime-a.datetime);

      const news = filtered.slice(0,8).map(n=>{
        const text = (n.headline||'')+' '+(n.summary||'');
        return {
          title: n.headline||'', summary: n.summary||'', source: n.source||'',
          url: n.url||'', datetime: n.datetime, ageHours: Math.round((now-n.datetime)/3600),
          sentiment: detectSentiment(text), impact: detectImpact(text),
          geopolitical: isGeopolitical(text)
        };
      });
      return { success:true, news, ...analyzeSentiment(news) };
    }catch(err){ return { success:false, error:err.message }; }
  }

  /* ---------- التقويم الاقتصادي ---------- */
  async function fetchEconomicCalendar(apiKey){
    if(!apiKey) return { success:false, error:'لا مفتاح', events:[], warnings:[] };
    const url = `https://finnhub.io/api/v1/calendar/economic?token=${encodeURIComponent(apiKey)}`;
    try{
      const resp = await fetch(url);
      if(!resp.ok) return { success:false, error:'التقويم غير متاح (قد يحتاج ترقية)', events:[], warnings:[] };
      const data = await resp.json();
      const events = (data.economicCalendar || data.result || []);
      if(!events.length) return { success:true, events:[], warnings:[] };
      const now = new Date();
      const next24h = new Date(now.getTime()+24*3600*1000);
      const upcoming = events.filter(e=>{
        if(!e.time) return false;
        const t = new Date(e.time);
        return t>=now && t<=next24h;
      }).filter(e=>(e.country==='US'||e.country==='United States')).sort((a,b)=>new Date(a.time)-new Date(b.time));
      const warnings = [];
      upcoming.forEach(e=>{
        const impact=(e.impact||'').toLowerCase();
        if(impact==='high'||impact==='3'){
          const t=new Date(e.time);
          warnings.push({ event:e.event||e.eventName||'حدث', time:t.toLocaleString('en-GB'),
            hoursUntil:Math.round((t-now)/3600000), impact:'high' });
        }
      });
      return { success:true, events:upcoming.slice(0,10), warnings };
    }catch(err){ return { success:false, error:err.message, events:[], warnings:[] }; }
  }

  /* ---------- التوترات السياسية للذهب (GDELT عبر الخادم الوسيط) ---------- */
  async function fetchGeopoliticalTension(){
    const url = `${getProxyUrl()}/political?q=${encodeURIComponent('war OR conflict OR sanctions OR military OR tension OR crisis')}`;
    try{
      const resp = await fetch(url);
      if(!resp.ok) return { success:false, error:'الخادم غير متاح', level:'unknown' };
      const data = await resp.json();
      if(!data.success) return { success:false, error:data.error||'تعذّر جلب الأخبار السياسية', level:'unknown' };
      const articles = data.articles || [];
      if(!articles.length) return { success:true, level:'low', count:0, articles:[], note:'لا توترات بارزة حالياً' };

      const criticalWords = ['war','invasion','nuclear','missile','attack','escalation'];
      let criticalCount = 0;
      articles.forEach(a=>{
        const title = (a.title||'').toLowerCase();
        if(criticalWords.some(w=>title.includes(w))) criticalCount++;
      });

      let level, note, goldBias;
      if(criticalCount >= 5){
        level='high'; note='توترات سياسية عالية — تاريخياً تدعم الذهب كملاذ آمن'; goldBias='bullish';
      } else if(criticalCount >= 2){
        level='medium'; note='توترات متوسطة — قد تدعم الذهب'; goldBias='slightly_bullish';
      } else {
        level='low'; note='توترات منخفضة — تأثير محدود على الذهب'; goldBias='neutral';
      }

      const topArticles = articles.slice(0,5).map(a=>({
        title: a.title||'', source: a.domain||'', url: a.url||'',
        date: a.date||''
      }));

      return { success:true, level, count:articles.length, criticalCount, note, goldBias, articles:topArticles };
    }catch(err){
      return { success:false, error:'تعذّر الوصول للخادم: '+err.message, level:'unknown' };
    }
  }

  /* ---------- البيانات الاقتصادية الحقيقية (FRED عبر الخادم الوسيط) ---------- */
  async function fetchEconomicData(){
    try{
      const resp = await fetch(`${getProxyUrl()}/economic`);
      if(!resp.ok) return { success:false, error:'الخادم غير متاح' };
      const data = await resp.json();
      if(!data.success || !data.data) return { success:false, error:'لا توجد بيانات اقتصادية' };

      const d = data.data;
      const insights = [];
      let bias = 'neutral';

      if(d.inflation_cpi && d.inflation_cpi.previous != null){
        const change = d.inflation_cpi.latest - d.inflation_cpi.previous;
        if(change > 0){
          insights.push(`التضخم يرتفع (${d.inflation_cpi.latest}) — قد يدعم الذهب`);
        } else if(change < 0){
          insights.push(`التضخم ينخفض (${d.inflation_cpi.latest}) — ضغط على الذهب`);
        }
      }

      if(d.fed_rate && d.fed_rate.previous != null){
        const change = d.fed_rate.latest - d.fed_rate.previous;
        if(change > 0){
          insights.push(`سعر الفائدة يرتفع (${d.fed_rate.latest}%) — ضغط هابط على الذهب`);
          bias = 'bearish';
        } else if(change < 0){
          insights.push(`سعر الفائدة ينخفض (${d.fed_rate.latest}%) — يدعم الذهب`);
          bias = 'bullish';
        } else {
          insights.push(`سعر الفائدة ثابت (${d.fed_rate.latest}%)`);
        }
      }

      if(d.unemployment){
        insights.push(`معدل البطالة: ${d.unemployment.latest}%`);
      }

      return {
        success: true,
        data: d,
        insights: insights,
        goldBias: bias,
        note: insights.join(' • ')
      };
    }catch(err){
      return { success:false, error:'تعذّر جلب البيانات الاقتصادية: '+err.message };
    }
  }

  /* ---------- التقويم الاقتصادي: الأحداث القادمة (من الخادم الوسيط) ---------- */
  async function fetchUpcomingEvents(){
    try{
      const resp = await fetch(`${getProxyUrl()}/calendar`);
      if(!resp.ok) return { success:false, error:'الخادم غير متاح', events:[], warnings:[] };
      const data = await resp.json();
      if(!data.success || !data.events) return { success:false, error:'لا توجد أحداث', events:[], warnings:[] };

      const now = Date.now();
      const warnings = [];
      const events = data.events.map(e=>{
        const eventTime = new Date(e.date).getTime();
        const hoursUntil = Math.round((eventTime - now) / (1000*60*60));
        return {
          event: e.title,
          country: e.country,
          impact: e.impact,
          time: new Date(e.date).toLocaleString('ar',{ dateStyle:'short', timeStyle:'short' }),
          hoursUntil: hoursUntil,
          forecast: e.forecast,
          previous: e.previous
        };
      });

      events.forEach(e=>{
        if(e.impact==='High' && e.hoursUntil >= 0 && e.hoursUntil <= 8){
          warnings.push(e);
        }
      });

      return { success:true, events, warnings };
    }catch(err){
      return { success:false, error:'تعذّر جلب التقويم: '+err.message, events:[], warnings:[] };
    }
  }

  /* ---------- مؤشرات البلوكتشين للكريبتو ---------- */
  async function fetchCryptoMetrics(asset){
    const idMap = {
      BTC:'bitcoin', ETH:'ethereum', BNB:'binancecoin', SOL:'solana', XRP:'ripple',
      ADA:'cardano', DOGE:'dogecoin', AVAX:'avalanche-2', DOT:'polkadot',
      LINK:'chainlink', MATIC:'matic-network', LTC:'litecoin', TRX:'tron', ATOM:'cosmos'
    };
    let symbol = asset.replace('USD','').replace('BTC','');
    if(asset==='BTCUSD') symbol='BTC';
    const coinId = idMap[symbol] || 'bitcoin';

    try{
      const url = `https://api.coingecko.com/api/v3/coins/${coinId}?localization=false&tickers=false&community_data=false&developer_data=false`;
      const resp = await fetch(url);
      if(!resp.ok) return { success:false, error:'CoinGecko '+resp.status };
      const data = await resp.json();
      const md = data.market_data || {};
      return {
        success:true,
        coinId,
        marketCapRank: data.market_cap_rank,
        priceChange24h: md.price_change_percentage_24h,
        priceChange7d: md.price_change_percentage_7d,
        volume24h: md.total_volume?.usd,
        sentimentUp: data.sentiment_votes_up_percentage,
        sentimentDown: data.sentiment_votes_down_percentage,
        ath: md.ath?.usd,
        athChangePct: md.ath_change_percentage?.usd
      };
    }catch(err){ return { success:false, error:err.message }; }
  }

  async function fetchBitcoinNetwork(){
    try{
      const resp = await fetch('https://api.blockchain.info/stats?format=json&cors=true');
      if(!resp.ok) return { success:false, error:'Blockchain.info '+resp.status };
      const data = await resp.json();
      return {
        success:true,
        marketPrice: data.market_price_usd,
        txCount24h: data.n_tx,
        hashRate: data.hash_rate,
        difficulty: data.difficulty,
        minersRevenue: data.miners_revenue_usd,
        note: 'بيانات شبكة البيتكوين الحية'
      };
    }catch(err){ return { success:false, error:err.message }; }
  }

  /* ---------- حساب الثقة الأساسية ---------- */
  function analyzeSentiment(news){
    let bull=0, bear=0, highCount=0, geoCount=0;
    let activeNewsCount=0;

    news.forEach(n=>{
      const ageHours = n.ageHours || 0;
      let timeWeight;
      if(ageHours <= 2){
        timeWeight = 1.0;
        activeNewsCount++;
      } else if(ageHours <= 6){
        timeWeight = 0.3;
      } else {
        timeWeight = 0;
      }

      if(timeWeight === 0) return;

      const impactWeight = n.impact==='high'?3 : n.impact==='medium'?2 : 1;
      const w = impactWeight * timeWeight;

      if(n.impact==='high') highCount++;
      if(n.geopolitical) geoCount++;
      if(n.sentiment==='bullish') bull+=w;
      else if(n.sentiment==='bearish') bear+=w;
    });

    const total = bull+bear;
    let direction, confidence, summary;

    if(total===0 || activeNewsCount===0){
      direction='neutral';
      confidence=0;
      summary = activeNewsCount===0 ? 'لا أخبار حديثة (آخر 2 ساعة)' : 'لا إشارات واضحة';
    } else {
      const net=(bull-bear)/total;
      if(net>0.3){
        direction='bullish';
        confidence=Math.min(90,Math.round(Math.abs(net)*70+20));
        summary=`أخبار صاعدة (${Math.round(bull)} مقابل ${Math.round(bear)}) — ${activeNewsCount} خبر نشط`;
      } else if(net<-0.3){
        direction='bearish';
        confidence=Math.min(90,Math.round(Math.abs(net)*70+20));
        summary=`أخبار هابطة (${Math.round(bear)} مقابل ${Math.round(bull)}) — ${activeNewsCount} خبر نشط`;
      } else {
        direction='neutral';
        confidence=40;
        summary=`أخبار متضاربة (${Math.round(bull)}/${Math.round(bear)})`;
      }
    }

    if(highCount>=2){ confidence=Math.min(95,confidence+10); summary+=` — ${highCount} عالية التأثير`; }
    if(geoCount>=1){ summary+=` — ${geoCount} خبر سياسي`; }
    return { fundamentalDirection:direction, fundamentalConfidence:confidence, fundamentalSummary:summary, highImpactCount:highCount, geopoliticalCount:geoCount, activeNewsCount };
  }

  return { fetchNews, fetchEconomicCalendar, fetchGeopoliticalTension, fetchEconomicData, fetchUpcomingEvents, fetchCryptoMetrics, fetchBitcoinNetwork, getProxyUrl };
})();

if(typeof module!=='undefined' && module.exports){ module.exports = FundamentalAnalysis; }

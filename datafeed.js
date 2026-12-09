/* ============================================================
   محرك البيانات NT (الأسعار)
   الذهب + الفضة → Twelve Data
   البيتكوين + كل العملات الرقمية → Binance (مجاني مع خوادم بديلة)
   ============================================================ */
"use strict";

const DataFeed = (function(){

  const TF_BINANCE = {
    '1m':'1m','5m':'5m','15m':'15m','30m':'30m','1h':'1h','4h':'4h','1d':'1d','1w':'1w'
  };
  const TF_TWELVE = {
    '1m':'1min','5m':'5min','15m':'15min','30m':'30min','1h':'1h','4h':'4h','1d':'1day','1w':'1week'
  };

  // خوادم Binance العامة (data-api.binance.vision مخصص للبيانات العامة ويعمل دون قيود جغرافية)
  const BINANCE_ENDPOINTS = [
    'https://data-api.binance.vision/api/v3/klines',
    'https://api.binance.com/api/v3/klines',
    'https://api1.binance.com/api/v3/klines',
    'https://api3.binance.com/api/v3/klines'
  ];

  // خريطة الأصول → رمز Binance أو Twelve Data
  const ASSETS = {
    // المعادن
    XAUUSD: { src:'twelve', sym:'XAU/USD', name:'الذهب', type:'metal' },
    XAGUSD: { src:'twelve', sym:'XAG/USD', name:'الفضة', type:'metal' },

    // البيتكوين
    BTCUSD: { src:'binance', sym:'BTCUSDT', name:'بيتكوين', type:'crypto' },

    // أزواج الفوركس
    EURUSD: { src:'twelve', sym:'EUR/USD', name:'يورو / دولار', type:'forex' },
    GBPUSD: { src:'twelve', sym:'GBP/USD', name:'جنيه / دولار', type:'forex' },
    NZDUSD: { src:'twelve', sym:'NZD/USD', name:'نيوزيلندي / دولار', type:'forex' },
    USDJPY: { src:'twelve', sym:'USD/JPY', name:'دولار / ين', type:'forex' },
    EURJPY: { src:'twelve', sym:'EUR/JPY', name:'يورو / ين', type:'forex' },
    GBPJPY: { src:'twelve', sym:'GBP/JPY', name:'جنيه / ين', type:'forex' },
    EURGBP: { src:'twelve', sym:'EUR/GBP', name:'يورو / جنيه', type:'forex' },
    NZDJPY: { src:'twelve', sym:'NZD/JPY', name:'نيوزيلندي / ين', type:'forex' },
    EURNZD: { src:'twelve', sym:'EUR/NZD', name:'يورو / نيوزيلندي', type:'forex' },
    GBPNZD: { src:'twelve', sym:'GBP/NZD', name:'جنيه / نيوزيلندي', type:'forex' }
  };

  function getAssetInfo(asset){ return ASSETS[asset] || null; }
  function listAssets(){ return Object.keys(ASSETS); }
  function getAssetsByType(type){
    return Object.keys(ASSETS).filter(k => ASSETS[k].type===type);
  }

  async function fetchBinance(sym, timeframe, limit=200){
    const interval = TF_BINANCE[timeframe] || '1h';
    let lastError = null;

    for(const base of BINANCE_ENDPOINTS){
      const url = `${base}?symbol=${sym}&interval=${interval}&limit=${limit}`;
      try{
        const resp = await fetch(url);
        if(!resp.ok){
          lastError = new Error('Binance API: ' + resp.status);
          continue;
        }
        const data = await resp.json();
        if(!Array.isArray(data) || !data.length){
          lastError = new Error('بيانات غير صالحة من Binance');
          continue;
        }
        return data.map(k=>({
          time: new Date(k[0]).toISOString(),
          open: parseFloat(k[1]), high: parseFloat(k[2]),
          low: parseFloat(k[3]), close: parseFloat(k[4]), volume: parseFloat(k[5])
        }));
      }catch(err){
        lastError = err;
      }
    }
    throw lastError || new Error('تعذّر الاتصال بخوادم Binance');
  }

  async function fetchTwelve(sym, timeframe, apiKey, limit=200){
    if(!apiKey) throw new Error('يلزم مفتاح Twelve Data للمعادن');
    const interval = TF_TWELVE[timeframe] || '1h';
    const url = `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(sym)}&interval=${interval}&outputsize=${limit}&apikey=${encodeURIComponent(apiKey)}`;
    const resp = await fetch(url);
    if(!resp.ok) throw new Error('Twelve Data: '+resp.status);
    const data = await resp.json();
    if(data.status==='error') throw new Error('Twelve Data: '+(data.message||'خطأ'));
    if(!data.values || !data.values.length) throw new Error('لا توجد بيانات');
    return data.values.reverse().map(v=>({
      time: v.datetime,
      open: parseFloat(v.open), high: parseFloat(v.high),
      low: parseFloat(v.low), close: parseFloat(v.close), volume: parseFloat(v.volume||0)
    }));
  }

  async function getCandles(asset, timeframe, options={}){
    const info = ASSETS[asset];
    if(!info) return { success:false, asset, error:'الأصل غير مدعوم: '+asset };
    try{
      let candles;
      if(info.src==='binance'){
        candles = await fetchBinance(info.sym, timeframe, options.limit||200);
      } else {
        candles = await fetchTwelve(info.sym, timeframe, options.twelveDataKey, options.limit||200);
      }
      return {
        success:true, asset, timeframe,
        source: info.src==='binance'?'Binance':'Twelve Data',
        name: info.name, type: info.type,
        candles, currentPrice: candles[candles.length-1].close,
        fetchedAt: new Date().toISOString()
      };
    }catch(err){
      return { success:false, asset, error: err.message };
    }
  }

  return { getCandles, getAssetInfo, listAssets, getAssetsByType, ASSETS };
})();

if(typeof module!=='undefined' && module.exports){ module.exports = DataFeed; }

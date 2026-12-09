/* Gregorian calendar, independent of JavaScript Date's 0–99-year convention. */
(() => {
  const C = window.Cal = window.Cal || {};
  C.W = 1125; C.H = 2436;
  C.MONTHS = ['Cover','Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  C.FULL_MONTHS = ['Cover','January','February','March','April','May','June','July','August','September','October','November','December'];
  C.WEEK = ['SUN','MON','TUE','WED','THU','FRI','SAT'];
  C.WEEK_ZH=['日','一','二','三','四','五','六'];
  C.weekdayLabels=(state,layer)=>{
    const mode=layer?.labelMode&&layer.labelMode!=='inherit'?layer.labelMode:state.weekdayMode;
    if(mode==='zh')return C.WEEK_ZH;
    if(mode==='custom')return layer?.labelMode==='custom'?(layer.labels||C.WEEK):(state.weekdayLabels||C.WEEK);
    return C.WEEK;
  };
  C.isLeap = y => y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  C.daysInMonth = (y,m) => [31,C.isLeap(y)?29:28,31,30,31,30,31,31,30,31,30,31][m-1];
  C.weekday = (year,month,day=1) => {
    const offsets=[0,3,2,5,0,3,5,1,4,6,2,4];
    const y=year-(month<3?1:0);
    return ((y+Math.floor(y/4)-Math.floor(y/100)+Math.floor(y/400)+offsets[month-1]+day)%7+7)%7;
  };
  C.calendar = (y,m,start=0) => {
    if (!Number.isInteger(y) || y < 1 || !Number.isInteger(m) || m < 1 || m > 12)
      throw new RangeError('请输入有效年份及月份。');
    const offset=(C.weekday(y,m)-start+7)%7, count=C.daysInMonth(y,m);
    return {count,offset,rows:Math.ceil((count+offset)/7),days:Array.from({length:count},(_,i)=>{
      const n=i+offset, weekday=(n%7+start)%7;
      return {day:i+1,col:n%7,row:Math.floor(n/7),weekday,weekend:weekday===0||weekday===6};
    })};
  };
  C.clone = obj => typeof structuredClone==='function'?structuredClone(obj):JSON.parse(JSON.stringify(obj));
  C.uid = (prefix='layer') => prefix+'-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,9);
  C.clamp = (v,min,max) => Math.min(max,Math.max(min,v));
  C.num = (v,fallback=0) => Number.isFinite(Number(v))?Number(v):fallback;
  C.interpolate = (s,year,month,lang) => String(s??'')
    .replaceAll('{year}',year).replaceAll('{month}',month)
    .replaceAll('{mm}',String(month).padStart(2,'0')).replaceAll('{lang}',lang)
    .replaceAll('{monthName}',C.FULL_MONTHS[month]);
  C.cleanFilename = s => String(s).replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/[. ]+$/,'').slice(0,160)||'calendar';
})();

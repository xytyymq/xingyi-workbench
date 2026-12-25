/* ============================================================
 * 星羿球友服务中心 · 云端共享数据层
 * 数据存 GitHub 仓库 data/guests.json，走平台免令牌代理读写。
 * 球友端只读展示，馆长端检录/核销/兑奖写入；本地 localStorage 做缓存加速。
 * v2：新增扫码抽奖（下单发次数→即开→中奖待核销→馆主兑奖）
 * ============================================================ */
(function(){
  var PROXY='https://xy-gh-proxy-free.app.workbuddy.host';
  var KEY='xy_p_06ce42d085eff1cbcc7cd90118a2ac47fbeb3ee6951b65f4';
  var SHARE='KWDX375UCR';
  var PATH='data/guests.json';
  var CACHE='xy_guests_cache_v1';

  /* 奖池 v3：现金红包 1-15元（金额越小权重越高，15元=免单），取消抵扣券/免单券；
     手胶概率 = 8元现金档权重；训练球全场最低。现金走系统钱包余额，馆主核销付款后自动到账。 */
  var LOTTERY_DEFAULT={
    prizes:[
      {id:'c1',name:'现金红包 1元',prob:30,stock:999,kind:'cash',amount:1},
      {id:'c2',name:'现金红包 2元',prob:22,stock:999,kind:'cash',amount:2},
      {id:'c3',name:'现金红包 3元',prob:16,stock:999,kind:'cash',amount:3},
      {id:'c4',name:'现金红包 4元',prob:12,stock:999,kind:'cash',amount:4},
      {id:'c5',name:'现金红包 5元',prob:9,stock:999,kind:'cash',amount:5},
      {id:'c6',name:'现金红包 6元',prob:7,stock:999,kind:'cash',amount:6},
      {id:'c7',name:'现金红包 7元',prob:5,stock:999,kind:'cash',amount:7},
      {id:'c8',name:'现金红包 8元',prob:4,stock:999,kind:'cash',amount:8},
      {id:'c9',name:'现金红包 9元',prob:3,stock:999,kind:'cash',amount:9},
      {id:'c10',name:'现金红包 10元',prob:2.5,stock:999,kind:'cash',amount:10},
      {id:'c11',name:'现金红包 11元',prob:2,stock:999,kind:'cash',amount:11},
      {id:'c12',name:'现金红包 12元',prob:1.5,stock:999,kind:'cash',amount:12},
      {id:'c13',name:'现金红包 13元',prob:1,stock:999,kind:'cash',amount:13},
      {id:'c14',name:'现金红包 14元',prob:0.8,stock:999,kind:'cash',amount:14},
      {id:'c15',name:'免单券 · 现金15元',prob:0.6,stock:999,kind:'cash',amount:15},
      {id:'g3',name:'羽毛球手胶 1 条',prob:4,stock:30,kind:'goods'},
      {id:'g4',name:'训练球 1 桶',prob:0.3,stock:10,kind:'goods'},
      {id:'g5',name:'球线 1 根（含穿线）',prob:1,stock:10,kind:'goods'},
      {id:'s6',name:'魔女喝喝 · 随机酒水一份',prob:3,stock:20,kind:'sponsor',sponsor:'魔女喝喝'}
    ],
    thanks:70,
    chancesSingle:1,
    chancesCard:12
  };
  var DEFAULT={members:[],orders:[],ledger:[],checkins:[],queues:{},wins:[],settings:{pin:'1234',qr:'',single:15,cardPrice:150,cardBuy:10,cardGift:2,ptVisit:10,ptInvite:20,ptRedeem:100,lottery:LOTTERY_DEFAULT}};
  var SHA='';
  var DB=JSON.parse(JSON.stringify(DEFAULT));

  function clone(o){return o===undefined?undefined:JSON.parse(JSON.stringify(o));}
  function b64enc(s){return btoa(unescape(encodeURIComponent(s)));}
  function b64dec(s){return decodeURIComponent(escape(atob(String(s).replace(/\s/g,''))));}
  function uid(){return Date.now().toString(36)+Math.random().toString(36).slice(2,6);}
  function today(){var d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
  function fmt(ts){var d=new Date(ts);return (d.getMonth()+1)+'/'+d.getDate()+' '+String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');}

  function normalize(d){
    var x=Object.assign(clone(DEFAULT),d||{});
    x.settings=Object.assign(clone(DEFAULT.settings),(d&&d.settings)||{});
    x.settings.lottery=Object.assign(clone(LOTTERY_DEFAULT),(d&&d.settings&&d.settings.lottery)||{});
    if(!Array.isArray(x.settings.lottery.prizes)||!x.settings.lottery.prizes.length) x.settings.lottery.prizes=clone(LOTTERY_DEFAULT.prizes);
    if(!Array.isArray(x.wins)) x.wins=[];
    if(!Array.isArray(x.members)) x.members=[];
    x.members.forEach(function(m){if(typeof m.wallet!=='number')m.wallet=0;});
    if(!Array.isArray(x.orders)) x.orders=[];
    if(!Array.isArray(x.ledger)) x.ledger=[];
    if(!Array.isArray(x.checkins)) x.checkins=[];
    if(!x.queues||typeof x.queues!=='object') x.queues={};
    return x;
  }

  async function cloudRead(){
    var url=PROXY+'/github-read?path='+encodeURIComponent(PATH)+'&key='+encodeURIComponent(KEY)+'&sharecode='+SHARE+'&t='+Date.now();
    var r=await fetch(url,{method:'GET',headers:{'Accept':'application/vnd.github+json'}});
    var j=await r.json().catch(function(){return {};});
    if(r.status===404||j.status===404) return {data:null,sha:''};
    if(!j.content) throw new Error('云端读取失败 '+(j.message||r.status));
    return {data:JSON.parse(b64dec(j.content)),sha:j.sha};
  }

  async function cloudWrite(content,sha){
    var url=PROXY+'/github-save?key='+encodeURIComponent(KEY)+'&sharecode='+SHARE;
    var body={path:PATH,message:'update guests data '+new Date().toISOString().slice(0,16),content:content,sha:sha||'',branch:'main'};
    var r=await fetch(url,{method:'POST',headers:{'Content-Type':'text/plain'},body:JSON.stringify(body)});
    var j=await r.json().catch(function(){return {};});
    if(j.commit) return {ok:true,sha:(j.content&&j.content.sha)||sha};
    throw new Error('云端写入失败 '+(j.error||j.message||r.status));
  }

  /* ---------- 三方合并（解决两端互相覆盖） ----------
     背景：球友端和馆主端各自持有整份 JSON，原实现是「谁后写谁整份覆盖」。
     后果 A：馆主端页面开着不动，客户新注册的会员被馆主端下一次保存整体覆盖掉 → 扫码提示「未建档」。
     后果 B：球友端旧快照回写，把馆主刚核销的订单改回 pending，积分/次卡/抽奖次数丢失。
     解法：保存前读最新云端数据，用 base(上次同步的祖先) → local(本地改动) → cloud(云端最新)
           做字段级三方合并：本地相对 base 有改动 → 用本地；本地没动 → 用云端。 */
  function same(a,b){return JSON.stringify(a)===JSON.stringify(b);}
  /* 单字段合并：本地改过就用本地，没改过就用云端 */
  function mergeField(l,b,c){
    if(c===undefined||c===null)return clone(l);
    if(b===undefined||b===null)return clone(l);
    if(same(l,b))return clone(c);
    return clone(l);
  }
  /* 数组合并（按 keyFn 去重），支持本地删除云端已有记录 */
  function mergeList(cloud,local,base,keyFn){
    var res=[],map={};
    (cloud||[]).forEach(function(x){var c=clone(x);map[keyFn(c)]=c;res.push(c);});
    /* 本地删掉的（base 有、local 无）→ 云端也删 */
    (base||[]).forEach(function(b){
      var k=keyFn(b);
      if(!(local||[]).some(function(l){return keyFn(l)===k;})){
        var i=res.findIndex(function(x){return keyFn(x)===k;});
        if(i>=0)res.splice(i,1);
      }
    });
    (local||[]).forEach(function(l){
      var k=keyFn(l);
      var b=(base||[]).filter(function(x){return keyFn(x)===k;})[0];
      var c=map[k];
      if(!c){var n=clone(l);res.push(n);map[k]=n;return;}   /* 云端没有 → 本地新增 */
      var merged=clone(c);
      Object.keys(l).forEach(function(f){merged[f]=mergeField(l[f],b?b[f]:undefined,c[f]);});
      Object.keys(c).forEach(function(f){if(!(f in merged))merged[f]=clone(c[f]);});
      var i=res.findIndex(function(x){return keyFn(x)===k;});
      if(i>=0)res[i]=merged;else res.push(merged);
      map[k]=merged;
    });
    return res;
  }
  function mergeQueues(cloud,local,base){
    var res={},keys={};
    [cloud,local,base].forEach(function(o){Object.keys(o||{}).forEach(function(k){keys[k]=1;});});
    Object.keys(keys).forEach(function(k){
      var l=(local||{})[k],c=(cloud||{})[k],b=(base||{})[k];
      if(!l){if(c)res[k]=clone(c);return;}          /* 本地删了 → 用云端 */
      if(!c){res[k]=clone(l);return;}               /* 云端没有 → 本地 */
      if(b&&same(l,b)){res[k]=clone(c);return;}     /* 本地没动 → 云端 */
      res[k]=clone(l);
    });
    return res;
  }
  function mergeSettings(cloud,local,base){
    var res={},keys={};
    [cloud,local,base].forEach(function(o){Object.keys(o||{}).forEach(function(k){keys[k]=1;});});
    Object.keys(keys).forEach(function(k){
      var l=(local||{})[k],c=(cloud||{})[k],b=(base||{})[k];
      if(k==='lottery'){
        var merged=mergeField(l,b,c)||clone(l)||{};
        merged.prizes=mergeList((c&&c.prizes)||[],(l&&l.prizes)||[],(b&&b.prizes)||[],function(x){return x.id||x.name;});
        res.lottery=merged;return;
      }
      res[k]=mergeField(l,b,c);
    });
    return res;
  }
  function mergeDB(cloud,local,base){
    var b=base||{};
    return {
      members:mergeList(cloud.members,local.members,b.members,function(x){return x.phone;}),
      orders:mergeList(cloud.orders,local.orders,b.orders,function(x){return x.id;}),
      ledger:mergeList(cloud.ledger,local.ledger,b.ledger,function(x){return x.id;}),
      checkins:mergeList(cloud.checkins,local.checkins,b.checkins,function(x){return x.id;}),
      wins:mergeList(cloud.wins,local.wins,b.wins,function(x){return x.id;}),
      queues:mergeQueues(cloud.queues,local.queues,b.queues),
      settings:mergeSettings(cloud.settings,local.settings,b.settings)
    };
  }

  /* 串行写队列：三方合并后再写云端，冲突自动重试
     关键：local 快照与 base 快照必须在「调用 save() 的那一刻」同步抓取，
     否则轮询 load() 在中途把 DB 换掉，待写入的本地改动会丢。 */
  var writeQueue=Promise.resolve();
  function save(){
    var localSnap=JSON.stringify(DB);       /* 本地此刻的状态（含刚改的内容） */
    var baseSnap=null;
    try{var bc=localStorage.getItem(CACHE);if(bc)baseSnap=JSON.parse(bc);}catch(e){}
    writeQueue=writeQueue.then(async function(){
      for(var i=0;i<4;i++){
        try{
          var cur=await cloudRead();
          var remote=cur.data?normalize(cur.data):normalize({});
          var base=baseSnap||remote;
          var local=normalize(JSON.parse(localSnap));
          var merged=mergeDB(remote,local,base);
          var payload=JSON.stringify(merged);
          var res=await cloudWrite(b64enc(payload),cur.sha);
          SHA=res.sha||SHA;
          DB=normalize(JSON.parse(payload));
          LOADED=true;
          try{localStorage.setItem(CACHE,payload);}catch(e){}
          return true;
        }catch(e){
          if(i===3) throw e;
          await new Promise(function(r){setTimeout(r,400*(i+1));});
        }
      }
    });
    return writeQueue;
  }

  /* 拉云端：不能整份替换 DB（会打断馆主填表单、丢掉未提交的本地改动），
     同样走三方合并：本地相对 base 改过的字段保留，没改过的用云端。
     注意：开头【不能】用缓存重置 DB —— 那会抹掉本地刚改还没提交的内容。 */
  var LOADED=false;
  async function load(){
    var cached=null;
    try{var c=localStorage.getItem(CACHE);if(c)cached=normalize(JSON.parse(c));}catch(e){}
    try{
      var cur=await cloudRead();
      if(cur.data){
        var remote=normalize(cur.data);
        if(!LOADED){
          DB=remote;                       /* 首次加载：直接采用云端，别用空本地去 merge */
          LOADED=true;
        }else{
          var base=cached||remote;
          var local=clone(DB);
          DB=normalize(mergeDB(remote,local,base));
        }
        SHA=cur.sha;
        try{localStorage.setItem(CACHE,JSON.stringify(DB));}catch(e){}
        return true;
      }
      if(cached){DB=cached;LOADED=true;}
      return true;
    }catch(e){
      if(cached){DB=cached;LOADED=true;}     /* 离线兜底：用本地缓存 */
      return false;
    }
  }

  /* ---------- 纯账本逻辑 ---------- */
  function getM(p){return DB.members.find(function(m){return m.phone===p;});}
  function upM(p,name,ref){
    var m=getM(p);
    if(!m){m={phone:p,name:name||'球友',points:0,sessions:0,visits:0,lottery:0,wallet:0,joinDate:today(),referredBy:''};DB.members.push(m);}
    if(typeof m.wallet!=='number')m.wallet=0;
    /* 改名字：只要传了新名字且与当前不同就改（旧版只在 name==='球友' 时能改，已改名后传新名不生效） */
    if(name&&name!==m.name&&name!=='球友')m.name=name;
    if(ref&&/^1\d{10}$/.test(ref)&&ref!==p&&!m.referredBy){m.referredBy=ref;upM(ref);}
    return m;
  }
  function ledger(p,type,delta,note){DB.ledger.unshift({id:uid(),phone:p,type:type,delta:delta,note:note,ts:Date.now()});}
  function giveInvite(m){
    if(!m.referredBy||m._inviteDone)return;
    var r=getM(m.referredBy);
    if(r){r.points+=DB.settings.ptInvite;ledger(r.phone,'invite',DB.settings.ptInvite,'邀请好友 '+m.name);m._inviteDone=true;}
  }
  /* 已收款的订单 → 统一发放权益（核销 / 前台开单 共用这一段，保证口径一致） */
  function applyPaidOrder(o){
    var m=getM(o.phone);if(!m)return false;
    /* 红包抵扣订单：核销时从钱包扣款（下单时只做占用校验，核销才真正扣，防重复核销重复扣） */
    if(o.payMode==='wallet'&&+o.amount>0){
      m.wallet=(m.wallet||0)-(+o.amount); /* 允许负数记账，馆主可见欠款 */
      ledger(o.phone,'wallet_use',-(+o.amount),'红包抵扣场地费 '+o.amount+'元');
    }
    if(o.type==='single'){
      m.visits++;m.points+=DB.settings.ptVisit;ledger(o.phone,'visit',DB.settings.ptVisit,'打球1次');
      DB.checkins.unshift({id:uid(),phone:o.phone,date:today(),mode:'single',ts:Date.now()});giveInvite(m);
    }else if(o.type==='card'){
      m.sessions+=DB.settings.cardBuy+DB.settings.cardGift;ledger(o.phone,'card',DB.settings.cardBuy+DB.settings.cardGift,'购买次卡');giveInvite(m);
      /* 充值送魔女喝喝随机酒水一份：每笔次卡订单核销时赠送一张券，走兑奖页发放；防重复核销已被 status 拦截，这里再按订单号去重 */
      if(!DB.wins.some(function(w){return w.source==='recharge'&&w.rechargeOrder===o.id;})){
        DB.wins.unshift({id:uid(),phone:o.phone,orderId:o.id,rechargeOrder:o.id,prizeId:'mn_recharge',prizeName:'魔女喝喝 · 随机酒水一份',kind:'sponsor',sponsor:'魔女喝喝',source:'recharge',status:'confirmed',ts:Date.now()});
        ledger(o.phone,'gift',0,'充值赠送 · 魔女喝喝随机酒水一份');
      }
    }else if(o.type==='redeem'){
      /* 积分兑换：积分已在 redeem() 时扣除，这里只记一次打球，绝不能再扣次卡（原来双重扣费） */
      DB.checkins.unshift({id:uid(),phone:o.phone,date:today(),mode:'redeem',ts:Date.now()});
      ledger(o.phone,'redeem_ok',0,'积分兑换打球已到账');
    }
    /* 核销（确认收到钱）才发抽奖次数 —— 提交登记时一律不发，防止不付款白嫖 */
    grantLotteryOn(o.id);
    /* 核销订单后：该订单关联的中奖从 pending 转 confirmed 并入账 */
    DB.wins.forEach(function(w){
      if(w.orderId===o.id&&w.status==='pending'){
        w.status='confirmed';
        /* 现金红包：核销即自动入钱包，无需馆主再手动发；实物/赞助仍需馆主确认发奖 */
        if(w.kind==='cash'&&+w.amount>0&&m){
          m.wallet=(m.wallet||0)+(+w.amount);
          w.status='redeemed';w.redeemedAt=Date.now();
          ledger(o.phone,'cash',+w.amount,'现金红包到账 +'+w.amount+'元');
        }
      }
    });
    return true;
  }
  function confirmOrder(id){
    var o=DB.orders.find(function(x){return x.id===id;});if(!o)return false;
    if(o.status!=='pending')return false; /* 防重复核销 */
    o.status='confirmed';o.confirmedAt=Date.now();
    return applyPaidOrder(o);
  }
  /* 【v11】客人点「我付好了，通知馆主」：给订单打上已付款标记。
     注意：静态收款码没有到账回调，这只是客人的声明，
     真正的到账依据仍然是馆主自己的收款流水（官方 L1 档做法）。
     但这一下点击让馆主端【立刻知道"有人付了"，要去流水里核这一笔】，
     把"客人付了没人知道"变成"有人提醒你去核对"。 */
  function markReported(orderId){
    var o=DB.orders.find(function(x){return x.id===orderId;});if(!o)return false;
    if(o.status!=='pending')return false;
    if(o.reported)return false;          /* 幂等：重复点「我付好了」不再重复记流水 */
    o.reported=1;o.reportedAt=Date.now();
    ledger(o.phone,'reported',0,'客人已付款并通知馆主，待核对收款');
    return true;
  }
  /* 待核销且客人已声明付款的订单（馆主端置顶提醒用） */
  function pendingReported(){
    return DB.orders.filter(function(o){return o.status==='pending'&&o.reported;});
  }
  /* ===== v12 · 双收款模式（静态码 / 官方商户 API） =====
     payMode='static'：静态收款码 + 客人点「我付好了，通知馆主」（L1，已上线，零成本）
     payMode='api'   ：收银台向后端下单拿【动态订单码】（金额自动带出、客人不用输金额），
                       客人扫码直接拉起微信支付页；支付成功由服务端回调自动核销（L2，需商户号）。
     未配置后端或下单失败 → 自动降级回 static，绝不阻塞客人付款。 */
  function apiEnabled(){return !!(DB.settings.apiBase&&DB.settings.payMode==='api');}
  /* 向后端下单，拿动态收款码 */
  async function apiCreateOrder(type,amount,phone,orderId){
    var base=String(DB.settings.apiBase||'').replace(/\/$/,'');
    if(!base)throw new Error('未配置支付后端');
    var r=await fetch(base+'/create',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({type:type,amount:amount,phone:phone,orderId:orderId})});
    var j=await r.json().catch(function(){return {};});
    if(!j||!j.codeUrl)throw new Error((j&&j.message)||'下单失败');
    return j;  /* {codeUrl, payOrderId, tradeNo?} */
  }
  /* 轮询查单（回调之外的兜底：回调丢了也能自动核销） */
  async function apiQueryOrder(payOrderId){
    var base=String(DB.settings.apiBase||'').replace(/\/$/,'');
    if(!base||!payOrderId)return null;
    var r=await fetch(base+'/query?payOrderId='+encodeURIComponent(payOrderId));
    var j=await r.json().catch(function(){return {};});
    return j||null;  /* {status:'paid'|'pending'|'failed', tradeNo} */
  }
  /* 快速收钱：客人没注册/不想扫码，馆主当场收现开单。
     输入手机号（可只填后4位，系统自动建档）→ 一键收款 → 立刻发权益。
     业界指标「前台开单 ≤10 秒」的做法。 */
  function quickSale(phone,name,type){
    if(!/^1\d{10}$/.test(phone||''))return {err:'手机号不正确'};
    if(type!=='single'&&type!=='card')return {err:'类型不对'};
    var amt=type==='single'?DB.settings.single:DB.settings.cardPrice;
    upM(phone,name||'球友');
    var o={id:uid(),phone:phone,type:type,amount:amt,payMode:'cash',status:'confirmed',
      src:'counter',paidAt:Date.now(),confirmedAt:Date.now(),ts:Date.now()};
    DB.orders.unshift(o);
    if(!applyPaidOrder(o))return {err:'发放权益失败'};
    ledger(phone,'sale',0,'前台收现开单 ¥'+amt);
    return {order:o};
  }
  /* 【v10】日结对账：今日实收多少笔、多少钱、红包抵扣多少、还有几笔没核销 */
  function dateOf(ts){var d=new Date(ts);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
  function dailyStat(d){
    d=d||today();
    var paid=DB.orders.filter(function(o){return o.status==='confirmed'&&o.confirmedAt&&dateOf(o.confirmedAt)===d;});
    var cash=paid.filter(function(o){return o.payMode!=='wallet';});
    var wal=paid.filter(function(o){return o.payMode==='wallet';});
    var sum=function(a){return a.reduce(function(s,o){return s+(+o.amount||0);},0);};
    var pending=DB.orders.filter(function(o){return o.status==='pending';});
    var ck=DB.checkins.filter(function(x){return x.date===d;});
    return {
      date:d,
      count:paid.length, cashCount:cash.length, walletCount:wal.length,
      cash:sum(cash), wallet:sum(wal), total:sum(paid),
      pending:pending.length, pendingCash:sum(pending.filter(function(o){return o.payMode!=='wallet';})),
      checkins:ck.length,
      avg:paid.length?Math.round(sum(paid)/paid.length):0
    };
  }
  function checkin(p,mode,source){
    var m=getM(p);if(!m)return '找不到该会员，请先建档';
    if(mode==='card'){if(m.sessions<=0)return '次卡次数不足';m.sessions--;ledger(p,'use',-1,'打球扣次');}
    m.visits++;m.points+=DB.settings.ptVisit;ledger(p,'visit',DB.settings.ptVisit,'打球1次');
    /* 馆主手动确认「单次已付现金」= 钱已收到，同样发抽奖机会（次卡扣次不发，次卡付费时已发过） */
    if(mode==='single'){
      var n=grantLottery('single');
      if(n>0){m.lottery=(m.lottery||0)+n;ledger(p,'lottery_gift',0,'确认收款 · 得'+n+'次抽奖');}
    }
    DB.checkins.unshift({id:uid(),phone:p,date:today(),mode:mode,src:source||'manual',ts:Date.now()});
    return '';
  }

  /* ---------- 红包抵扣逻辑 ---------- */
  /* 可用余额 = 钱包余额 - 待核销红包订单占用（防同一笔钱被多单重复抵扣） */
  function availableWallet(phone){
    var m=getM(phone);if(!m)return 0;
    var locked=0;
    DB.orders.forEach(function(o){
      if(o.phone===phone&&o.payMode==='wallet'&&o.status==='pending')locked+=(+o.amount||0);
    });
    return (m.wallet||0)-locked;
  }
  /* 整单门槛：单次需余额≥单价格，次卡需余额≥卡价；不支持部分抵扣 */
  function canWalletOrder(phone,type){
    var need=type==='single'?DB.settings.single:type==='card'?DB.settings.cardPrice:0;
    if(!need)return false;
    return availableWallet(phone)>=need;
  }

  /* ---------- 抽奖逻辑 ---------- */
  /* 抽奖次数来源：只在【馆主核销（确认收到钱）】时发放，不在提交登记时发。
     下单登记 = 客人声明"我要付款"，核销 = 馆主确认"钱到了"。二者必须分开，
     否则客人不付款也能白嫖抽奖次数（历史 bug：连点5次提交登记白嫖50次）。 */
  function grantLottery(type){
    var cfg=DB.settings.lottery;
    var n=type==='single'?(cfg.chancesSingle||0):type==='card'?(cfg.chancesCard||0):0;
    return n;
  }
  /* 核销时发放抽奖次数（幂等：靠订单 lotteryGranted 标记 + status 拦截双保险） */
  function grantLotteryOn(orderId){
    var o=DB.orders.find(function(x){return x.id===orderId;});if(!o)return 0;
    if(o.lotteryGranted)return 0;
    var m=getM(o.phone);if(!m)return 0;
    var n=grantLottery(o.type);
    if(n>0){
      m.lottery=(m.lottery||0)+n;
      o.lotteryGranted=n;
      ledger(o.phone,'lottery_gift',0,'核销收款 · 得'+n+'次抽奖');
    }else{
      o.lotteryGranted=0;
    }
    return n;
  }
  /* 该用户是否已有待核销登记（同类型）——防止连点提交刷单 */
  function hasPending(phone,type){
    return DB.orders.some(function(o){return o.phone===phone&&o.status==='pending'&&(!type||o.type===type);});
  }
  /* 已核销（钱已收到）的订单，抽奖必须绑定其中一笔 */
  function latestPaidOrder(phone){
    var list=DB.orders.filter(function(o){return o.phone===phone&&o.status==='confirmed';});
    return list.length?list[0]:null;
  }
  /* 作废未核销登记（客人没付款/重复提交/误点），不发放任何权益 */
  function voidOrder(id){
    var o=DB.orders.find(function(x){return x.id===id;});if(!o)return false;
    if(o.status!=='pending')return false;
    o.status='void';o.voidedAt=Date.now();
    ledger(o.phone,'void',0,'登记作废（未收到款）');
    return true;
  }
  /* 加权随机：按 prob 权重，库存<=0 的奖品不参与；未中奖则 thanks */
  function pickPrize(){
    var cfg=DB.settings.lottery;
    var pool=(cfg.prizes||[]).filter(function(p){return (p.stock===undefined||p.stock>0)&&(p.prob||0)>0;});
    var total=0,tk=Math.max(0,cfg.thanks||0);
    pool.forEach(function(p){total+=Number(p.prob)||0;});
    total+=tk;
    if(total<=0)return null;
    var r=Math.random()*total,acc=0;
    for(var i=0;i<pool.length;i++){
      acc+=Number(pool[i].prob)||0;
      if(r<acc)return pool[i];
    }
    return null; /* thanks */
  }
  /* 抽奖：消耗1次机会，返回结果。必须绑定一笔【已核销=钱已收到】的订单。
     传入 orderId 优先；无效则自动取最近一笔已核销订单。找不到已核销订单 → 拒绝抽奖。 */
  function draw(phone,orderId){
    var m=getM(phone);if(!m)return {err:'请先建档'};
    if(!(m.lottery>0))return {err:'还没有抽奖机会：付款后由馆主核销收款才会发放'};
    var ord=orderId?DB.orders.find(function(o){return o.id===orderId&&o.status==='confirmed';}):null;
    if(!ord)ord=latestPaidOrder(phone);
    if(!ord)return {err:'还没有已核销的付款记录，请先付款并等馆主确认收款'};
    m.lottery--;
    var prize=pickPrize();
    var paid=true;
    var win={id:uid(),phone:phone,orderId:ord.id,status:paid?'confirmed':'pending',ts:Date.now()};
    if(prize){
      if(prize.stock!==undefined&&prize.stock>0)prize.stock--;
      win.prizeId=prize.id;win.prizeName=prize.name;win.kind=prize.kind;
      win.sponsor=prize.sponsor||'';
      win.amount=+(prize.amount||0);
      ledger(phone,'lottery',0,'抽中 '+prize.name);
      /* 已核销订单抽中现金：立即入钱包 */
      if(paid&&prize.kind==='cash'&&win.amount>0){
        m.wallet=(m.wallet||0)+win.amount;
        win.status='redeemed';win.redeemedAt=Date.now();
        ledger(phone,'cash',win.amount,'现金红包到账 +'+win.amount+'元');
      }
    }else{
      win.prizeId='thanks';win.prizeName='谢谢参与';win.kind='none';win.status='none';
      ledger(phone,'lottery',0,'抽奖未中奖');
    }
    DB.wins.unshift(win);
    return {win:win};
  }
  /* 馆主兑奖：confirmed -> redeemed */
  function redeemWin(winId){
    var w=DB.wins.find(function(x){return x.id===winId;});if(!w)return false;
    if(w.status!=='confirmed')return false;
    w.status='redeemed';w.redeemedAt=Date.now();
    ledger(w.phone,'prize',0,'兑奖 '+w.prizeName);
    return true;
  }
  function myWins(p){return DB.wins.filter(function(w){return w.phone===p;});}
  function pendingWins(){return DB.wins.filter(function(w){return w.status==='confirmed';});}

  /* ---------- 扫码检录（二维码身份核验） ----------
     会员码内容格式：XY|<phone>|<name>|<ts>|<sig>
     用竖线分隔，馆主扫到后直接解析出手机号再找会员。
     【v10 安全升级】加 ts 时效 + sig 签名：
       · ts  = 签发时间戳，超过 CODE_TTL(3分钟) 视为过期 → 防止截图长期复用
       · sig = phone|ts|密钥 的哈希，码被改动立刻能发现
     球友端每 30 秒自动重签发一次，馆主随时扫到的都是新码。
     向后兼容：4 段老码（无 sig）仍可解析，标记 legacy。 */
  var CODE_TTL=180000; /* 码有效期 3 分钟 */
  /* 轻量哈希：只做"码被改动能发现"这一层，前端可见，不当加密用 */
  function sign(str){
    var h=5381,i=str.length;
    while(i--)h=(h*33)^str.charCodeAt(i);
    return (h>>>0).toString(36);
  }
  function codeSig(phone,ts){return sign(phone+'|'+ts+'|'+KEY.slice(0,8));}
  function memberCode(phone,name){
    var m=getM(phone);
    var nm=(name!==undefined&&name!==null)?name:(m?m.name:'球友');
    var ts=Date.now();
    return 'XY|'+phone+'|'+encodeURIComponent(nm||'球友')+'|'+ts+'|'+codeSig(phone,ts);
  }
  /* 码剩余有效秒数（球友端显示倒计时） */
  function codeTtlLeft(text){
    var r=parseScan(text);
    if(!r||r.err||!r.ts)return 0;
    return Math.max(0,Math.round((CODE_TTL-(Date.now()-r.ts))/1000));
  }
  /* 解析扫码内容：容错——纯手机号、带前缀、URL 里带参数、含空格都能认出来 */
  function safeDecode(s){try{return decodeURIComponent(s);}catch(e){return s;}}
  function parseScan(text){
    if(!text)return {err:'扫码内容为空'};
    var s=String(text).trim();
    /* 1) 标准格式 XY|phone|name|ts[|sig] */
    if(s.indexOf('XY|')===0){
      var parts=s.split('|');
      if(parts[1]&&/^1\d{10}$/.test(parts[1])){
        var ts=+parts[3]||0;
        var sig=parts[4]||'';
        var expired=false,invalid=false;
        if(sig){
          /* 签名不符 = 码被改过 */
          if(sig!==codeSig(parts[1],ts))invalid=true;
          /* 签名对但超时 = 旧截图 */
          else if(ts&&(Date.now()-ts>CODE_TTL))expired=true;
        }
        return {phone:parts[1],name:parts[2]?safeDecode(parts[2]):'',ts:ts,expired:expired,invalid:invalid,legacy:!sig};
      }
    }
    /* 2) URL 形式 ?phone=xxx */
    var mm=s.match(/[?&]phone=([^&]+)/);
    if(mm){var p=safeDecode(mm[1]);if(/^1\d{10}$/.test(p))return {phone:p,name:'',ts:0};}
    /* 3) 纯手机号 */
    var d=s.replace(/\D/g,'');
    if(/^1\d{10}$/.test(d))return {phone:d,name:'',ts:0};
    /* 4) 后4位（兼容老习惯） */
    if(/^\d{4}$/.test(d)){
      var hit=DB.members.find(function(m){return m.phone.slice(-4)===d;});
      if(hit)return {phone:hit.phone,name:hit.name,ts:0};
    }
    /* 5) 兜底：从任意文本里抠出 11 位手机号（防止二维码被别的 App 改包装） */
    var any=s.match(/1\d{10}/);
    if(any)return {phone:any[0],name:'',ts:0};
    return {err:'这不是星羿球友码'};
  }
  /* 扫到码之后：返回该会员的检录预览信息（不写数据，馆主确认后再执行）
     若本地缓存里没有这个人（球友刚注册、馆主端还没刷新云端），返回 needReg=true + 解析出的手机号/名字，
     馆主端可以据此「立即建档」或先刷新云端再试。 */
  function scanMember(text){
    var r=parseScan(text);
    if(r.err)return r;
    if(r.invalid)return {err:'这个二维码被改过，请让球友重新打开「我的码」',phone:r.phone,name:r.name||'',needReg:false,invalid:true,issuedAt:r.ts||0};
    var m=getM(r.phone);
    if(!m)return {err:'未找到该球友档案，请让他先建档',phone:r.phone,name:r.name||'',needReg:true,issuedAt:r.ts||0};
    var pend=DB.orders.filter(function(o){return o.phone===m.phone&&o.status==='pending';});
    return {
      phone:m.phone,name:m.name,points:m.points||0,sessions:m.sessions||0,
      wallet:m.wallet||0,visits:m.visits||0,pending:pend,issuedAt:r.ts||0,
      expired:!!r.expired,legacy:!!r.legacy
    };
  }

  /* ---------- 付款凭证（截图）----------
     静态收款码没有到账回调，馆主无法自动知道客人付了钱。
     解法：客人付款后上传一张付款截图，存在仓库 data/proofs/<订单号>.jpg，
     馆主在待核销列表点开就能看到金额/收款方，直接对照核销。
     凭证走独立文件（不塞进 guests.json），避免主数据被几十 KB 的图片撑爆。 */
  var PROOF_DIR='data/proofs/';
  /* dataURL → 裸 base64（二进制内容，直接给代理写文件） */
  function dataUrlToB64(dataUrl){
    var s=String(dataUrl||'');
    var i=s.indexOf(',');
    return i>=0?s.slice(i+1):'';
  }
  /* 压缩上传：最长边 900px，jpeg 0.72 → 通常 60~150KB */
  function uploadProof(orderId,dataUrl){
    if(!dataUrl)return Promise.reject(new Error('没有图片'));
    var b64=dataUrlToB64(dataUrl);
    if(!b64)return Promise.reject(new Error('图片格式不对'));
    var path=PROOF_DIR+orderId+'.jpg';
    return cloudWriteRaw(path,b64);
  }
  /* 读凭证：走代理直读仓库（不等 Pages 重建），返回 dataURL 给 <img> 用 */
  function readProof(orderId){
    var path=PROOF_DIR+orderId+'.jpg';
    return cloudReadRaw(path).then(function(b64){
      if(!b64)return '';
      return 'data:image/jpeg;base64,'+b64;
    });
  }
  /* 代理读二进制（不做 UTF-8 解码，保留原始字节） */
  async function cloudReadRaw(path){
    var url=PROXY+'/github-read?path='+encodeURIComponent(path)+'&key='+encodeURIComponent(KEY)+'&sharecode='+SHARE+'&t='+Date.now();
    var r=await fetch(url,{method:'GET',headers:{'Accept':'application/vnd.github+json'}});
    var j=await r.json().catch(function(){return {};});
    if(r.status===404||j.status===404||!j.content)return '';
    return String(j.content).replace(/\s/g,'');
  }
  /* 代理写二进制文件 */
  async function cloudWriteRaw(path,b64){
    var url=PROXY+'/github-save?key='+encodeURIComponent(KEY)+'&sharecode='+SHARE;
    var body=JSON.stringify({path:path,message:'payment proof '+path,content:b64,sha:'',branch:'main'});
    var r=await fetch(url,{method:'POST',headers:{'Content-Type':'text/plain'},body:body});
    var j=await r.json().catch(function(){return {};});
    if(j.commit)return true;
    throw new Error('凭证上传失败 '+(j.error||j.message||r.status));
  }

  window.XYStore={
    get DB(){return DB;},
    load:load,save:save,clone:clone,uid:uid,today:today,fmt:fmt,normalize:normalize,
    getM:getM,upM:upM,ledger:ledger,giveInvite:giveInvite,confirmOrder:confirmOrder,checkin:checkin,
    availableWallet:availableWallet,canWalletOrder:canWalletOrder,
    grantLottery:grantLottery,grantLotteryOn:grantLotteryOn,hasPending:hasPending,
    latestPaidOrder:latestPaidOrder,voidOrder:voidOrder,
    markReported:markReported,pendingReported:pendingReported,
    apiEnabled:apiEnabled,apiCreateOrder:apiCreateOrder,apiQueryOrder:apiQueryOrder,
    draw:draw,redeemWin:redeemWin,myWins:myWins,pendingWins:pendingWins,
    memberCode:memberCode,parseScan:parseScan,scanMember:scanMember,codeTtlLeft:codeTtlLeft,CODE_TTL:CODE_TTL,codeSig:codeSig,
    quickSale:quickSale,dailyStat:dailyStat,
    uploadProof:uploadProof,readProof:readProof,
    isCloud:function(){return !!SHA;}
  };
})();

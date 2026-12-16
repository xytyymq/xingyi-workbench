/* ============================================================
 * 星羿散客台 · 云端共享数据层
 * 数据存 GitHub 仓库 data/guests.json，走平台免令牌代理读写。
 * 客户端只读展示，馆长端检录/核销写入；本地 localStorage 做缓存加速。
 * ============================================================ */
(function(){
  var PROXY='https://xy-gh-proxy-free.app.workbuddy.host';
  var KEY='xy_p_06ce42d085eff1cbcc7cd90118a2ac47fbeb3ee6951b65f4';
  var SHARE='KWDX375UCR';
  var PATH='data/guests.json';
  var CACHE='xy_guests_cache_v1';

  var DEFAULT={members:[],orders:[],ledger:[],checkins:[],queues:{},settings:{pin:'1234',qr:'',single:15,cardPrice:150,cardBuy:10,cardGift:2,ptVisit:10,ptInvite:20,ptRedeem:100}};
  var SHA='';
  var DB=JSON.parse(JSON.stringify(DEFAULT));

  function clone(o){return JSON.parse(JSON.stringify(o));}
  function b64enc(s){return btoa(unescape(encodeURIComponent(s)));}
  function b64dec(s){return decodeURIComponent(escape(atob(String(s).replace(/\s/g,''))));}
  function uid(){return Date.now().toString(36)+Math.random().toString(36).slice(2,6);}
  function today(){var d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
  function fmt(ts){var d=new Date(ts);return (d.getMonth()+1)+'/'+d.getDate()+' '+String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');}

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

  /* 串行写队列：本地先改内存，写入时读最新 sha 再写，冲突自动重试 */
  var writeQueue=Promise.resolve();
  function save(){
    var snapshot=JSON.stringify(DB);
    writeQueue=writeQueue.then(async function(){
      for(var i=0;i<4;i++){
        try{
          var cur=await cloudRead();
          var res=await cloudWrite(b64enc(snapshot),cur.sha);
          SHA=res.sha||SHA;
          try{localStorage.setItem(CACHE,snapshot);}catch(e){}
          return true;
        }catch(e){
          if(i===3) throw e;
          await new Promise(function(r){setTimeout(r,400*(i+1));});
        }
      }
    });
    return writeQueue;
  }

  async function load(){
    try{var c=localStorage.getItem(CACHE);if(c)DB=Object.assign(clone(DEFAULT),JSON.parse(c));}catch(e){}
    try{
      var cur=await cloudRead();
      if(cur.data){DB=Object.assign(clone(DEFAULT),cur.data);SHA=cur.sha;try{localStorage.setItem(CACHE,JSON.stringify(DB));}catch(e){}}
      return true;
    }catch(e){return false;} /* 离线时用本地缓存 */
  }

  /* ---------- 纯账本逻辑（已通过 15 项自动化测试） ---------- */
  function getM(p){return DB.members.find(function(m){return m.phone===p;});}
  function upM(p,name,ref){
    var m=getM(p);
    if(!m){m={phone:p,name:name||'球友',points:0,sessions:0,visits:0,joinDate:today(),referredBy:ref||'',redeemed:0};DB.members.push(m);}
    else if(name&&m.name==='球友'){m.name=name;}
    if(ref&&/^1\d{10}$/.test(ref)&&ref!==p&&!m.referredBy){m.referredBy=ref;upM(ref);}
    return m;
  }
  function ledger(p,type,delta,note){DB.ledger.unshift({id:uid(),phone:p,type:type,delta:delta,note:note,ts:Date.now()});}
  function giveInvite(m){
    if(!m.referredBy||m._inviteDone)return;
    var r=getM(m.referredBy);
    if(r){r.points+=DB.settings.ptInvite;ledger(r.phone,'invite',DB.settings.ptInvite,'邀请好友 '+m.name);m._inviteDone=true;}
  }
  function confirmOrder(id){
    var o=DB.orders.find(function(x){return x.id===id;});if(!o)return false;
    if(o.status!=='pending')return false; /* 防重复核销：已确认的不再重复加分/加次 */
    var m=getM(o.phone);if(!m)return false;
    o.status='confirmed';o.confirmedAt=Date.now();
    if(o.type==='single'){
      m.visits++;m.points+=DB.settings.ptVisit;ledger(o.phone,'visit',DB.settings.ptVisit,'打球1次');
      DB.checkins.unshift({id:uid(),phone:o.phone,date:today(),mode:'single',ts:Date.now()});giveInvite(m);
    }else if(o.type==='card'){
      m.sessions+=DB.settings.cardBuy+DB.settings.cardGift;ledger(o.phone,'card',DB.settings.cardBuy+DB.settings.cardGift,'购买次卡');giveInvite(m);
    }else if(o.type==='redeem'){
      if(m.sessions>0){m.sessions--;ledger(o.phone,'use',-1,'兑换扣1次');}
      else{DB.checkins.unshift({id:uid(),phone:o.phone,date:today(),mode:'redeem',ts:Date.now()});}
      ledger(o.phone,'redeem_ok',0,'兑换已到账');
    }
    return true;
  }
  function checkin(p,mode){
    var m=getM(p);if(!m)return '找不到该会员，请先建档';
    if(mode==='card'){if(m.sessions<=0)return '次卡次数不足';m.sessions--;ledger(p,'use',-1,'打球扣次');}
    m.visits++;m.points+=DB.settings.ptVisit;ledger(p,'visit',DB.settings.ptVisit,'打球1次');
    DB.checkins.unshift({id:uid(),phone:p,date:today(),mode:mode,ts:Date.now()});
    return '';
  }

  window.XYStore={
    get DB(){return DB;},
    load:load,save:save,clone:clone,uid:uid,today:today,fmt:fmt,
    getM:getM,upM:upM,ledger:ledger,giveInvite:giveInvite,confirmOrder:confirmOrder,checkin:checkin,
    isCloud:function(){return !!SHA;}
  };
})();

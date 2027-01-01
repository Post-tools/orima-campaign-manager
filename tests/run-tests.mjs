// シナリオマネージャーの自動テスト（追加のインストールは不要。Node.js だけで動きます）
// 使い方：リポジトリの一番上のフォルダで  node tests/run-tests.mjs
// 合格：最後に「失敗 0件」と出て、終了コードが 0。
// しくみ：ori_uma_manager.html の中のプログラムを、画面の部品を「何もしない身代わり」に置き換えて動かし、
//         読み取り・確認・登録の関数を直接呼んで確かめます。画面の見た目は確かめられません。
import fs from 'fs';
import vm from 'vm';
import path from 'path';
import {fileURLToPath} from 'url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const html=fs.readFileSync(path.join(root,'ori_uma_manager.html'),'utf8');
const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
const main=scripts[0];

// 画面の部品の身代わり（値は覚えるが、表示はしない）
function fakeElement(){
  const el={value:'',checked:false,disabled:false,textContent:'',innerHTML:'',title:'',className:'',hidden:false,open:false,
    options:[],selectedOptions:[],style:{},dataset:{},files:[],children:[],
    classList:{add(){},remove(){},toggle(){},contains(){return false}},
    addEventListener(t,f){(this._on??={})[t]=f},removeEventListener(){},setAttribute(){},getAttribute(){return null},removeAttribute(){},
    focus(){},select(){},click(){},remove(){},scrollIntoView(){},closest(){return null},
    querySelectorAll(){return []},querySelector(){return null},appendChild(){},append(){},insertAdjacentHTML(){},insertBefore(){},
    parentNode:{insertBefore(){},appendChild(){}},
    getContext(){return new Proxy({},{get:()=>()=>({width:0})})}};
  return el;
}
export function loadApp(storage={}){
  const els=new Map();
  const store=new Map(Object.entries(storage));
  const errors=[];
  const document={
    getElementById(id){if(!els.has(id))els.set(id,fakeElement());return els.get(id)},
    querySelectorAll(){return []},querySelector(){return null},
    documentElement:fakeElement(),body:fakeElement(),createElement:()=>fakeElement(),
    addEventListener(){},removeEventListener(){},execCommand(){},activeElement:null
  };
  const ctx={
    document,console,
    localStorage:{getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)},
    crypto:{randomUUID:()=>Math.random().toString(16).slice(2)},
    navigator:{clipboard:{writeText:async()=>{}}},
    matchMedia:()=>({matches:false,addEventListener(){},addListener(){}}),
    alert:m=>errors.push('alert: '+m),confirm:()=>true,prompt:()=>null,
    scrollTo(){},setTimeout,clearTimeout,TextEncoder,Blob,URL,CSS:{escape:s=>s},
    addEventListener(){},removeEventListener(){},
    MutationObserver:class{observe(){}disconnect(){}},
    HTMLSelectElement:class{static{Object.defineProperty(this.prototype,'value',{get(){return ''},set(){},configurable:true})}},
  };
  ctx.window=ctx;
  vm.createContext(ctx);
  vm.runInContext(main,ctx);
  return {ctx,els,store,errors,run:code=>vm.runInContext(code,ctx)};
}

let pass=0,fail=0;
function check(name,ok,detail){
  if(ok){pass++;return}
  fail++;console.log(`✗ ${name}`+(detail?`\n   ${detail}`:''));
}
const short=x=>JSON.stringify(x).slice(0,400);

// テスト用のデータ：ターン名称「1月前半」から2分割で8ターン、対象レース1つ、キャラクター3人
function sampleDb(){
  return {version:'2.0',campaign:{name:'テスト',perTurn:1,streakLimit:2,startDate:'',preDays:0,turnCount:8,daysPerTurn:1,
    turnNamePattern:'manual',turnNames:['1月前半','1月後半','2月前半','2月後半','3月前半','3月後半','4月前半','4月後半'],
    turnNameManual:[true,true,true,true,true,true,true,true],
    manageOverseasLimit:true,overseasEntryLimit:2,targetRaces:[{name:'しらさぎステークス',turn:5}],noTurnDates:[]},
    characters:[{id:'c1',name:'ソロステージ',url:'',overseas:true},{id:'c2',name:'ミナミカゼ',url:'',overseas:false},{id:'n1',name:'トレーナー',url:'',npc:true}],
    entries:[],bonds:[],logs:[]};
}
function appWith(data){return loadApp({'ori-uma-manager-v2':JSON.stringify(data)})}

// ---- 1. 起動 ----
{
  const app=loadApp();
  check('起動：空のデータで開ける',app.errors.length===0,short(app.errors));
  const app2=appWith(sampleDb());
  check('起動：テスト用データで開ける',app2.errors.length===0&&app2.run('db.characters.length')===3,short(app2.errors));
}

// ---- 2. 出走予定の確認（手入力と読み込みで共通）----
{
  const app=appWith(sampleDb());
  const P=(entries,charId,turn,type,race)=>app.run(`entryRuleProblem(${JSON.stringify(entries)},db.characters.find(c=>c.id==='${charId}'),${turn},'${type}','${race}')`);
  check('確認：問題なしは空',P([],'c1',1,'対象外レース','有マ記念')==='');
  check('確認：NPC',P([],'n1',1,'対象外レース','有マ記念')==='NPC及び関係者には出走予定を登録できません');
  check('確認：同じターン',P([{charId:'c1',turn:1,type:'対象外レース',race:'A'}],'c1',1,'対象外レース','B')==='同じターンに登録済みです');
  check('確認：取消済みは同じターンに数えない',P([{charId:'c1',turn:1,type:'対象外レース',race:'A',cancelled:true}],'c1',1,'対象外レース','B')==='');
  check('確認：レース名が空',P([],'c1',1,'対象外レース','')==='レース名を入力してください');
  check('確認：海外の事前申請なし',P([],'c2',1,'海外レース','サウジカップ')==='海外レース事前申請の確認が必要です');
  check('確認：海外の上限',P([{charId:'c1',turn:1,type:'海外レース',race:'A'},{charId:'c1',turn:4,type:'海外レース',race:'B'}],'c1',7,'海外レース','C')==='海外レースは最大2つです');
  check('確認：連続出走上限',P([{charId:'c1',turn:1,type:'対象外レース',race:'A'},{charId:'c1',turn:2,type:'対象外レース',race:'B'}],'c1',3,'対象外レース','C')==='連続出走上限を超えます');
}

// ---- 3. 出走予定テンプレートの読み取り ----
const SAMPLE=`【出走者】ソロステージ
【時期】2月前半
【出走レース名】サウジカップ
【備考】`;
{
  const app=appWith(sampleDb());
  const P=t=>JSON.parse(JSON.stringify(app.ctx.parseEntryTemplates(t)));
  let r=P(SAMPLE);
  check('読み取り：例の1件',r.errors.length===0&&r.blocks.length===1&&r.blocks[0].name==='ソロステージ'&&r.blocks[0].period==='2月前半'&&r.blocks[0].race==='サウジカップ'&&r.blocks[0].note===''&&r.blocks[0].sourceUrl===''&&r.blocks[0].line===1,short(r));
  r=P(`申請します\n${SAMPLE}\n\n【出走者】ミナミカゼ\n【時期】3月前半\n【レース名】有マ記念\n【備考】絆スキル使用`);
  check('読み取り：2件続き・前置きの文・【レース名】',r.blocks.length===2&&r.blocks[1].name==='ミナミカゼ'&&r.blocks[1].race==='有マ記念'&&r.blocks[1].note==='絆スキル使用'&&r.blocks[1].line===7,short(r));
  r=P(`【出走者】ソロステージ\n【時期】2月前半\n【出走レース名】サウジカップ\n【備考】1行目\n2行目\n【申請元】https://example.com/t/1`);
  check('読み取り：備考は次の【…】行の前まで複数行、【申請元】',r.blocks[0].note==='1行目\n2行目'&&r.blocks[0].sourceUrl==='https://example.com/t/1',short(r));
  r=P(`【出走者】　ソロステージ　\n【時期】 ２月前半\n【出走レース名】サウジカップ\n【参考URL】https://a.example/x`);
  check('読み取り：前後の全角空白を除く、【参考URL】',r.blocks[0].name==='ソロステージ'&&r.blocks[0].period==='２月前半'&&r.blocks[0].sourceUrl==='https://a.example/x',short(r));
  r=P('ジャパンカップに出ます');
  check('読み取り：【出走者】が無い',r.blocks.length===0&&r.errors[0]==='【出走者】または【氏名】の行が見つかりません',short(r));
}

// ---- 4. 出走予定テンプレートの照合 ----
{
  const app=appWith(sampleDb());
  const R=(text,choices={})=>JSON.parse(JSON.stringify(app.ctx.resolveEntryTemplateRows(app.ctx.parseEntryTemplates(text).blocks,{types:{},urls:{},commonUrl:'',...choices})));
  const T=(name,period,race,extra='')=>`【出走者】${name}\n【時期】${period}\n【出走レース名】${race}\n【備考】${extra}`;
  let r=R(SAMPLE);
  check('照合：例の行は区分を選ぶ',r.length===1&&r[0].charId==='c1'&&r[0].turn===3&&r[0].needsType===true&&r[0].type===''&&r[0].problem==='区分を選んでください',short(r));
  r=R(SAMPLE,{types:{1:'海外レース'}});
  check('照合：海外を選ぶと問題なし',r[0].type==='海外レース'&&r[0].problem==='',short(r));
  r=R(T('ミナミカゼ','2月前半','サウジカップ'),{types:{1:'海外レース'}});
  check('照合：事前申請が無い人の海外は手入力と同じ文面',r[0].problem==='海外レース事前申請の確認が必要です',short(r));
  r=R(T('ソロステージ','3月前半','しらさぎステークス'));
  check('照合：対象レースは区分を自動で決める',r[0].type==='対象レース'&&r[0].needsType===false&&r[0].problem==='',short(r));
  r=R(T('ソロステージ','2月前半','しらさぎステークス'));
  check('照合：対象レースの時期違い',r[0].problem==='対象レース「しらさぎステークス」は「3月前半」の開催です',short(r));
  r=R(T('ダレカ','2月前半','有マ記念'),{types:{1:'対象外レース'}});
  check('照合：登録されていない名前',r[0].problem==='登録されていないキャラクターです',short(r));
  r=R(T('ソロ ステージ','２月前半','有マ記念'),{types:{1:'対象外レース'}});
  check('照合：全角数字・空白の違いは同じとみなす',r[0].charId==='c1'&&r[0].turn===3&&r[0].problem==='',short(r));
  r=R(T('ソロステージ','2月上旬','有マ記念'),{types:{1:'対象外レース'}});
  check('照合：ターン名称に無い時期',r[0].problem==='時期を選んでください'&&r[0].turnOptions.length===8&&r[0].periodNotice==='ターン名称に「2月上旬」がありません',short(r));
  r=R(T('ソロステージ','2月前半','')+'\n',{types:{1:'対象外レース'}});
  check('照合：レース名が空',r[0].problem==='【出走レース名】が書かれていません',short(r));
  r=R(T('ソロステージ','2月前半','有マ記念')+'\n'+T('ソロステージ','2月前半','東京大賞典'),{types:{1:'対象外レース',5:'対象外レース'}});
  check('照合：同じ人・同じターンの2件目',r[0].problem===''&&r[1].problem==='同じターンに登録済みです',short(r));
  r=R(T('ソロステージ','1月前半','A')+'\n'+T('ソロステージ','1月後半','B')+'\n'+T('ソロステージ','2月前半','C'),{types:{1:'対象外レース',5:'対象外レース',9:'対象外レース'}});
  check('照合：読み込む行どうしの連続出走上限',r[2].problem==='連続出走上限を超えます',short(r));
  r=R(T('トレーナー','2月前半','有マ記念'),{types:{1:'対象外レース'}});
  check('照合：NPC',r[0].problem==='NPC及び関係者には出走予定を登録できません',short(r));
  r=R(SAMPLE+'\n【申請元】https://example.com/t/1',{types:{1:'海外レース'}});
  check('照合：【申請元】のURLを使う',r[0].sourceUrl==='https://example.com/t/1'&&r[0].problem==='',short(r));
  // 申請は1人1テンプレートなので、何人分かに同じURLをまとめて入れる仕組みは持たない（取り違えを防ぐ）
  r=R(SAMPLE+'\n'+SAMPLE.replace('ソロステージ','ミナミカゼ').replace('2月前半','3月前半'),{types:{1:'海外レース',5:'対象外レース'},commonUrl:'https://example.com/all'});
  check('照合：まとめて入れるURLは使わない',r.every(x=>x.sourceUrl===''),short(r));
  check('照合：「まとめて入れる申請元URL」欄は画面に無い',!html.includes('entryTemplateCommonUrl')&&!html.includes('まとめて入れる申請元URL'));
  r=R(SAMPLE+'\n【申請元】https://example.com/t/1',{types:{1:'海外レース'},urls:{1:'https://example.com/row'}});
  check('照合：行ごとのURLが一番優先',r[0].sourceUrl==='https://example.com/row',short(r));
  r=R(SAMPLE,{types:{1:'海外レース'},urls:{1:'ftp://example.com/x'}});
  check('照合：http(s)でないURL',r[0].problem==='参考URLは http:// または https:// から始まるURLを入力してください',short(r));
  const d=sampleDb();d.campaign.turnNames[2]='1月前半';
  const app2=appWith(d);
  r=JSON.parse(JSON.stringify(app2.ctx.resolveEntryTemplateRows(app2.ctx.parseEntryTemplates(T('ソロステージ','1月前半','有マ記念')).blocks,{types:{1:'対象外レース'},urls:{},commonUrl:''})));
  check('照合：同じ名前のターンが2つ',r[0].problem==='「1月前半」という名前のターンが複数あります',short(r));
}

// ---- 5. 出走予定テンプレートの登録 ----
{
  const app=appWith(sampleDb());
  const text=SAMPLE+'\n【申請元】https://example.com/t/1\n'+`【出走者】ミナミカゼ\n【時期】3月前半\n【出走レース名】しらさぎステークス\n【備考】よろしくお願いします\n`+`【出走者】ダレカ\n【時期】1月前半\n【出走レース名】有マ記念`;
  const rows=app.ctx.resolveEntryTemplateRows(app.ctx.parseEntryTemplates(text).blocks,{types:{1:'海外レース'},urls:{},commonUrl:''});
  const res=JSON.parse(JSON.stringify(app.ctx.registerEntryTemplateRows(rows)));
  const entries=JSON.parse(app.run('JSON.stringify(db.entries)'));
  const logs=JSON.parse(app.run('JSON.stringify(db.logs)'));
  check('登録：問題の無い2件だけ登録',res.added===2&&res.skipped===1&&entries.length===2,short({res,entries}));
  check('登録：手入力と同じ項目で保存',entries[0].charId==='c1'&&entries[0].turn===3&&entries[0].type==='海外レース'&&entries[0].race==='サウジカップ'&&entries[0].note===''&&entries[0].sourceUrl==='https://example.com/t/1'&&entries[0].cancelled===false&&typeof entries[0].id==='string'&&Object.keys(entries[0]).sort().join()==='cancelled,charId,id,note,race,sourceUrl,turn,type',short(entries[0]));
  check('登録：対象レースと備考',entries[1].type==='対象レース'&&entries[1].turn===5&&entries[1].note==='よろしくお願いします',short(entries[1]));
  check('登録：開催ログに出走申請が2件',logs.filter(l=>l.category==='出走申請').length===2&&logs[0].body.includes('対象ウマ娘：ソロステージ')&&logs[0].body.includes('レース名：サウジカップ'),short(logs));
  check('登録：ブラウザに保存される',JSON.parse(app.store.get('ori-uma-manager-v2')).entries.length===2);
  check('登録：元に戻す1回で読み込んだ分がまとめて消える',(app.run('undo()'),app.run('db.entries.length'))===0);
}

// ---- 6. 全体点検で見つかった点 ----
{
  const app=appWith(sampleDb());
  const R=(text,choices={})=>JSON.parse(JSON.stringify(app.ctx.resolveEntryTemplateRows(app.ctx.parseEntryTemplates(text).blocks,{types:{},urls:{},commonUrl:'',...choices})));
  let r=R(SAMPLE+'\n【申請元】https://example.com/t/1',{types:{1:'海外レース'},urls:{1:''}});
  check('点検：行のURL欄を空にしたら、URLは入れない',r[0].sourceUrl===''&&r[0].problem==='',short(r));
  r=R(SAMPLE+'\n【申請元】ttps://example.com/t/1',{types:{1:'海外レース'},urls:{1:''}});
  check('点検：間違ったURLは、行の欄を空にすれば直せる',r[0].problem==='',short(r));
  const t=app.ctx.parseEntryTemplates(`【出走者】ソロステージ\n【時期】2月前半\n【出走レース名】サウジカップ\n【備考】よろしく\n【絆スキル申請】ミナミカゼと\n以上です`);
  check('点検：備考の中の知らない【…】の行も備考に入れる',t.blocks[0].note==='よろしく\n【絆スキル申請】ミナミカゼと\n以上です',short(t));
  const d=sampleDb();d.campaign.targetRaces=[{name:'有マ記念',turn:2},{name:'有マ記念',turn:6}];
  const app2=appWith(d);
  r=JSON.parse(JSON.stringify(app2.ctx.resolveEntryTemplateRows(app2.ctx.parseEntryTemplates('【出走者】ソロステージ\n【時期】3月後半\n【出走レース名】有マ記念').blocks,{types:{},urls:{},commonUrl:''})));
  check('点検：同じ名前の対象レースが2つあるとき、時期の合う方を使う',r[0].type==='対象レース'&&r[0].turn===6&&r[0].problem==='',short(r));
  r=JSON.parse(JSON.stringify(app2.ctx.resolveEntryTemplateRows(app2.ctx.parseEntryTemplates('【出走者】ソロステージ\n【時期】2月前半\n【出走レース名】有マ記念').blocks,{types:{},urls:{},commonUrl:''})));
  check('点検：どちらの時期とも合わなければエラー',r[0].problem==='対象レース「有マ記念」は「1月後半」「3月後半」の開催です',short(r));
  const el=id=>app.ctx.document.getElementById(id);
  el('entryTemplateText').value=SAMPLE;
  el('entryTemplateRead').onclick();
  const before=app.run('entryTemplateState!==null');
  el('entryTemplateText')._on?.input?.();
  check('点検：読み取ったあとに貼り付け欄を変えたら、確認の表を消す',before===true&&app.run('entryTemplateState')===null);
}

// ---- 7. 1つのテンプレートにレースが2つ以上（1レースにつき1テンプレートの決まり）----
{
  const app=appWith(sampleDb());
  const R=(text,choices={})=>JSON.parse(JSON.stringify(app.ctx.resolveEntryTemplateRows(app.ctx.parseEntryTemplates(text).blocks,{types:{},urls:{},...choices})));
  const MSG='1つのテンプレートにレースが2つ以上書かれています。1レースにつき1つのテンプレートに分けてください';
  let r=R('【出走者】ソロステージ\n【時期】2月前半\n【出走レース名】サウジカップ\n【時期】3月後半\n【出走レース名】ドバイシーマクラシック\n【備考】',{types:{1:'海外レース'}});
  check('うっかり防止：【時期】【出走レース名】が2組なら登録しない',r.length===1&&r[0].problem===MSG,short(r));
  r=R('【出走者】ソロステージ\n【時期】2月前半\n【出走レース名】サウジカップ\n【出走レース名】ドバイシーマクラシック',{types:{1:'海外レース'}});
  check('うっかり防止：【出走レース名】だけ2回でも登録しない',r[0].problem===MSG,short(r));
  r=R('【出走者】ソロステージ\n【時期】2月前半\n【出走レース名】サウジカップ\n【備考】\n【出走者】ソロステージ\n【時期】3月後半\n【出走レース名】ドバイシーマクラシック\n【備考】',{types:{1:'海外レース',5:'海外レース'}});
  check('うっかり防止：テンプレートを繰り返す形はこれまで通り2件',r.length===2&&r.every(x=>x.problem===''),short(r));
}

// ---- 8. 実際の申請の例（1人が1レスで2レース、【備考】の行なし、略したレース名）----
{
  const d=sampleDb();
  d.characters.push({id:'c3',name:'ディアーイド',url:'',overseas:false});
  d.campaign.targetRaces=[{name:'ダイヤモンドステークス',turn:4}];
  const app=appWith(d);
  const text=`【出走者】ディアーイド\n【時期】2月後半\n【出走レース名】ダイヤモンドS\n\n【出走者】ディアーイド\n【時期】3月後半\n【出走レース名】大阪杯`;
  const p=JSON.parse(JSON.stringify(app.ctx.parseEntryTemplates(text)));
  check('実例：2レースが2件に分かれ、【備考】が無くても読める',p.blocks.length===2&&p.blocks[0].race==='ダイヤモンドS'&&p.blocks[1].race==='大阪杯'&&p.blocks.every(b=>b.note===''&&b.name==='ディアーイド'),short(p));
  const r=JSON.parse(JSON.stringify(app.ctx.resolveEntryTemplateRows(p.blocks,{types:{},urls:{}})));
  check('実例：略した「ダイヤモンドS」は、対象レース「ダイヤモンドステークス」として読む',r[0].turn===4&&r[0].type==='対象レース'&&r[0].race==='ダイヤモンドステークス'&&r[0].problem===''&&r[1].turn===6&&r[1].needsType===true,short(r));
}

// ---- 9. 対象レースと似た名前の注意 ----
{
  const d=sampleDb();
  d.characters.push({id:'c3',name:'ディアーイド',url:'',overseas:false});
  d.campaign.targetRaces=[{name:'ダイヤモンドステークス',turn:4},{name:'しらさぎステークス',turn:5},{name:'京成杯オータムハンデキャップ',turn:7}];
  const app=appWith(d);
  const R=(text,types={})=>JSON.parse(JSON.stringify(app.ctx.resolveEntryTemplateRows(app.ctx.parseEntryTemplates(text).blocks,{types,urls:{}})));
  const T=(period,race)=>`【出走者】ディアーイド\n【時期】${period}\n【出走レース名】${race}`;
  let r=R(T('2月後半','ダイヤモンド'));
  check('似た名前：「ダイヤモンド」に対象レース「ダイヤモンドステークス」を候補に出す',JSON.stringify(r[0].similarTargets)==='["ダイヤモンドステークス"]',short(r));
  r=R(T('4月前半','京成杯オータム'));
  check('似た名前：「京成杯オータム」→「京成杯オータムハンデキャップ」',JSON.stringify(r[0].similarTargets)==='["京成杯オータムハンデキャップ"]',short(r));
  r=R(T('3月後半','大阪杯'));
  check('似た名前：似ていなければ候補なし',JSON.stringify(r[0].similarTargets)==='[]',short(r));
  r=R(T('2月後半','ダイヤモンド'),{1:'対象レース|ダイヤモンドステークス'});
  check('似た名前：候補を選ぶと対象レースとして正式名で登録できる',r[0].type==='対象レース'&&r[0].race==='ダイヤモンドステークス'&&r[0].problem==='',short(r));
  // 名前が似ていても、開催時期が違えば別のレース（京成杯は1月、京成杯オータムハンデキャップは8～9月など）。注意は時期が同じ対象レースだけに出す
  r=R(T('3月後半','ダイヤモンド'),{1:'対象レース|ダイヤモンドステークス'});
  check('似た名前：時期が違う対象レースは候補に出さず、選べない',JSON.stringify(r[0].similarTargets)==='[]'&&r[0].type===''&&r[0].problem==='区分を選んでください',short(r));
  const d2=sampleDb();
  d2.characters.push({id:'c3',name:'ディアーイド',url:'',overseas:false});
  d2.campaign.turnNames=['1月前半','1月後半','2月前半','2月後半','8月前半','8月後半','9月前半','9月後半'];
  d2.campaign.targetRaces=[{name:'京成杯',turn:1},{name:'京成杯オータムハンデキャップ',turn:7}];
  const app2=appWith(d2);
  const R2=text=>JSON.parse(JSON.stringify(app2.ctx.resolveEntryTemplateRows(app2.ctx.parseEntryTemplates(text).blocks,{types:{},urls:{}})));
  r=R2(T('9月前半','京成杯AH'));
  check('似た名前：9月の「京成杯AH」は1月の「京成杯」を候補にしない',!r[0].similarTargets.includes('京成杯'),short(r));
  r=R2(T('9月前半','京成杯オータム'));
  check('似た名前：9月の「京成杯オータム」は9月の「京成杯オータムハンデキャップ」だけを候補にする',JSON.stringify(r[0].similarTargets)==='["京成杯オータムハンデキャップ"]',short(r));
  r=R2(T('1月前半','京成杯S'));
  check('似た名前：1月の「京成杯S」は1月の「京成杯」だけを候補にする',JSON.stringify(r[0].similarTargets)==='["京成杯"]',short(r));
  r=R(T('2月後半','ダイヤモンド'),{1:'対象レース|しらさぎステークス'});
  check('似た名前：候補に無い対象レースは選べない',r[0].type===''&&r[0].problem==='区分を選んでください',short(r));
  r=R(T('2月後半','ダイヤモンド'),{1:'対象外レース'});
  check('似た名前：対象外を選んでも候補は残る（確認で知らせるため）',r[0].type==='対象外レース'&&r[0].problem===''&&r[0].similarTargets.length===1,short(r));
}

// ---- 10. キャラクターのまとめて登録（名前とURLを1行に1人ずつ）----
{
  const app=appWith(sampleDb());
  const R=text=>JSON.parse(JSON.stringify(app.ctx.resolveCharacterListRows(app.ctx.parseCharacterList(text))));
  let r=R(`ディアーイド https://writening.net/page?aaa\nハルノヒカリ　https://writening.net/page?bbb\n\nサクラノミチ\nhttps://writening.net/page?ccc　ツキノワ`);
  check('名簿：名前とURLを分ける（全角空白・URLが先でも）',r.length===4&&r[0].name==='ディアーイド'&&r[0].url==='https://writening.net/page?aaa'&&r[1].name==='ハルノヒカリ'&&r[2].name==='サクラノミチ'&&r[2].url===''&&r[3].name==='ツキノワ'&&r[3].url==='https://writening.net/page?ccc'&&r.every(x=>x.problem===''),short(r));
  check('名簿：行番号は貼った文の行',r[0].line===1&&r[2].line===4&&r[3].line===5,short(r));
  r=R(`ソロ ステージ https://writening.net/page?x\nミナミカゼ`);
  check('名簿：登録済みの名前は飛ばす（空白の違いは同じとみなす）',r[0].problem==='すでに登録されています'&&r[1].problem==='すでに登録されています',short(r));
  r=R(`ディアーイド\nディアーイド https://writening.net/page?a`);
  check('名簿：貼った中で同じ名前は2つ目を飛ばす',r[0].problem===''&&r[1].problem==='1行目と同じ名前です',short(r));
  r=R(`https://writening.net/page?a`);
  check('名簿：名前が無い行',r[0].problem==='名前がありません',short(r));
  r=R(`ディアーイド https://a.example/1 https://a.example/2`);
  check('名簿：URLが2つある行',r[0].problem==='URLが2つ以上あります',short(r));
  r=R(`ディアーイド｜https://writening.net/page?a\nハルノヒカリ：https://writening.net/page?b`);
  check('名簿：名前とURLの間の「｜」「：」は名前に入れない',r[0].name==='ディアーイド'&&r[1].name==='ハルノヒカリ',short(r));
  const rows=app.ctx.resolveCharacterListRows(app.ctx.parseCharacterList(`ディアーイド https://writening.net/page?aaa\nソロステージ\nハルノヒカリ`));
  const res=JSON.parse(JSON.stringify(app.ctx.registerCharacterRows(rows)));
  const chars=JSON.parse(app.run('JSON.stringify(db.characters)'));
  check('名簿：問題の無い行だけ登録',res.added===2&&res.skipped===1&&chars.length===5,short(res));
  const d=chars.find(c=>c.name==='ディアーイド');
  check('名簿：手入力と同じ項目で保存（海外事前申請なし・NPCではない）',d&&d.url==='https://writening.net/page?aaa'&&d.overseas===false&&!d.npc&&typeof d.id==='string'&&Object.keys(d).sort().join()==='id,name,overseas,url',short(d));
  check('名簿：元に戻す1回でまとめて消える',(app.run('undo()'),app.run('db.characters.length'))===3);
  // 確認の表のチェック欄（関係者・海外レース事前申請）。貼る文に印を書かなくても、登録前に1人ずつ選べる
  const app3=appWith(sampleDb());
  const items=app3.ctx.parseCharacterList(`ディアーイド https://writening.net/page?a\nトレーナーA\nハルノヒカリ`);
  let fr=JSON.parse(JSON.stringify(app3.ctx.resolveCharacterListRows(items,{npc:{2:true,1:false},overseas:{1:true,2:true}})));
  check('名簿：チェック欄の選択が行に入る（関係者は海外申請を付けない）',fr[0].npc===false&&fr[0].overseas===true&&fr[1].npc===true&&fr[1].overseas===false&&fr[2].npc===false&&fr[2].overseas===false,short(fr));
  app3.ctx.registerCharacterRows(app3.ctx.resolveCharacterListRows(items,{npc:{2:true},overseas:{1:true,2:true}}));
  const c3=JSON.parse(app3.run('JSON.stringify(db.characters)'));
  const di=c3.find(c=>c.name==='ディアーイド'),tr=c3.find(c=>c.name==='トレーナーA'),ha=c3.find(c=>c.name==='ハルノヒカリ');
  check('名簿：海外申請にチェックした人は確認済みで登録',di&&di.overseas===true&&!di.npc,short(di));
  check('名簿：関係者にチェックした人は手入力と同じ形（npc:true・海外申請なし）で登録',tr&&tr.npc===true&&tr.overseas===false&&Object.keys(tr).sort().join()==='id,name,npc,overseas,url',short(tr));
  check('名簿：何も選ばなければ今までどおり',ha&&ha.overseas===false&&!('npc' in ha),short(ha));
  check('名簿：チェック欄を渡さなくても動く',JSON.parse(JSON.stringify(app3.ctx.resolveCharacterListRows(app3.ctx.parseCharacterList('ツキノワ'))))[0].npc===false);
  check('名簿：「まとめて登録」の欄が画面にある',html.includes('id="charBulkImport"')&&html.includes('id="charBulkText"'));
}

// ---- 11. 出走予定の確認の表から、登録されていない名前をその場でキャラクター登録 ----
{
  const app=appWith(sampleDb());
  const text='【出走者】ディアーイド\n【時期】3月後半\n【出走レース名】大阪杯';
  let r=JSON.parse(JSON.stringify(app.ctx.resolveEntryTemplateRows(app.ctx.parseEntryTemplates(text).blocks,{types:{1:'対象外レース'},urls:{}})));
  check('その場で登録：はじめは登録されていない',r[0].problem==='登録されていないキャラクターです'&&r[0].canAddCharacter===true,short(r));
  const res=JSON.parse(JSON.stringify(app.ctx.registerCharacterRows([{name:'ディアーイド',url:'',problem:''}])));
  r=JSON.parse(JSON.stringify(app.ctx.resolveEntryTemplateRows(app.ctx.parseEntryTemplates(text).blocks,{types:{1:'対象外レース'},urls:{}})));
  check('その場で登録：登録すると、その行は登録できるようになる',res.added===1&&r[0].problem===''&&!r[0].canAddCharacter,short(r));
  r=JSON.parse(JSON.stringify(app.ctx.resolveEntryTemplateRows(app.ctx.parseEntryTemplates('【出走者】\n【時期】3月後半\n【出走レース名】大阪杯').blocks,{types:{},urls:{}})));
  check('その場で登録：名前が空の行にはボタンを出さない',!r[0].canAddCharacter,short(r));
  // 同じ人が何レース分も申請していても、登録ボタンは最初の行にだけ出す（2つ出ると、2回登録が要るように見えて紛らわしい）
  const app2=appWith(sampleDb());
  const two='【出走者】ディアーイド\n【時期】3月後半\n【出走レース名】大阪杯\n\n【出走者】ディアーイド\n【時期】4月後半\n【出走レース名】天皇賞春\n\n【出走者】ハルノヒカリ\n【時期】4月後半\n【出走レース名】天皇賞春';
  app2.ctx.document.getElementById('entryTemplateText').value=two;
  app2.ctx.document.getElementById('entryTemplateRead').onclick();
  const box=app2.ctx.document.getElementById('entryTemplatePreview').innerHTML;
  const btns=[...box.matchAll(/data-template-addchar="(\d+)"/g)].map(m=>m[1]);
  check('その場で登録：同じ名前の行が2つあってもボタンは最初の行だけ（別の名前には別に出る）',JSON.stringify(btns)==='["1","9"]',JSON.stringify(btns));
  check('その場で登録：ボタンの無い同じ名前の行には、上の行で登録できることを書く',box.includes('1行目のボタンで登録すると、この行も確かめ直します'),'');
}

// ---- 12. URLだけの行を「そのレスのURL」として読む（その下のテンプレートに、次のURLだけの行まで入れる）----
{
  const app=appWith(sampleDb());
  const P=text=>JSON.parse(JSON.stringify(app.ctx.parseEntryTemplates(text).blocks.map(b=>[b.line,b.race,b.sourceUrl,b.note])));
  const T=(race,extra='')=>`【出走者】ソロステージ\n【時期】3月後半\n【出走レース名】${race}${extra}`;
  let b=P(`https://bbs.example/res/120\n${T('大阪杯')}\n\n${T('天皇賞春')}`);
  check('レスのURL：URLだけの行の下にある2件ともに入る',b[0][2]==='https://bbs.example/res/120'&&b[1][2]==='https://bbs.example/res/120',JSON.stringify(b));
  b=P(`https://bbs.example/res/120\n${T('大阪杯')}\n　https://bbs.example/res/135　\n${T('天皇賞春')}`);
  check('レスのURL：次のURLだけの行からは、そのURLに切り替わる（前後の空白は除く）',b[0][2]==='https://bbs.example/res/120'&&b[1][2]==='https://bbs.example/res/135',JSON.stringify(b));
  b=P(`https://bbs.example/res/120\n${T('大阪杯','\n【申請元】https://bbs.example/res/999')}\n${T('天皇賞春')}`);
  check('レスのURL：テンプレートの【申請元】があればそちらを使う',b[0][2]==='https://bbs.example/res/999'&&b[1][2]==='https://bbs.example/res/120',JSON.stringify(b));
  b=P(`${T('大阪杯')}\n【備考】絆スキル申請あり\nhttps://bbs.example/res/135\n${T('天皇賞春')}`);
  check('レスのURL：備考のあとのURLだけの行は備考に入れず、次のレスのURLとして読む',b[0][3]==='絆スキル申請あり'&&b[0][2]===''&&b[1][2]==='https://bbs.example/res/135',JSON.stringify(b));
  b=P(`${T('大阪杯','\n【備考】参考 https://writening.net/page?x')}`);
  check('レスのURL：文の中にURLがある備考の行は、今までどおり備考',b[0][3]==='参考 https://writening.net/page?x'&&b[0][2]==='',JSON.stringify(b));
  b=P(`${T('大阪杯')}`);
  check('レスのURL：URLだけの行が無ければ今までどおり空',b[0][2]==='',JSON.stringify(b));
}

// ---- 掲示板のログを変換したマークダウンの、レスの見出しで区切る ----
{
  const app=appWith(sampleDb());
  const P=text=>JSON.parse(JSON.stringify(app.ctx.parseEntryTemplates(text).blocks));
  const post=(no,body,heart=' ♥0')=>`---\n\n<div id="res${no}"></div>\n\n### ${no}\n**投稿者 ◆abc** \`99/07/07(火) 10:12:30\`${heart}\n\n${body}\n\n`;
  const A='【出走者】ウマ娘A\n【時期】3月後半\n【出走レース名】大阪杯\n【備考】',B=A.replace('ウマ娘A','ウマ娘B')+'よろしくお願いします\n2行目です';
  const C='【氏名】ウマ娘C\n【希望レース】大阪杯\n【希望ダイス】2個\n【アオハル魂】';
  let b=P(post(2,A)+post(3,'>>2\n絆スキルの使い方を教えてください')+post(4,B)+post(5,'（この投稿は削除されました）','')+post(6,C)+post(7,A));
  check('マークダウン：見出し・雑談・削除されたレスが備考に入らない',JSON.stringify(b.map(x=>[x.name,x.period,x.race,x.note]))===JSON.stringify([['ウマ娘A','3月後半','大阪杯',''],['ウマ娘B','3月後半','大阪杯','よろしくお願いします\n2行目です'],['ウマ娘C','','大阪杯','【希望ダイス】2個'],['ウマ娘A','3月後半','大阪杯','']]),short(b));
  check('マークダウン：空欄の【アオハル魂】を使用申請と取り違えない',b.every(x=>app.ctx.bondRequestOf(x.note)===null),short(b));
  b=P(post(2,A)+post(3,'【時期】4月前半\n【出走レース名】皐月賞\n【備考】告知です')+post(4,B));
  check('マークダウン：ほかのレスの【時期】【備考】を、前の人の申請に入れない',b.length===2&&!b[0].multipleRaces&&b[0].race==='大阪杯'&&b[0].note==='',short(b));
  b=P(`${C}\n\n---\n\n${A}\n\n---\n`);
  check('マークダウン：本文と「---」だけをコピーしても備考に入らない',b.length===2&&b[0].note==='【希望ダイス】2個'&&b[1].note==='',short(b));
  b=P(post(2,A+'メモ\n---\n### 2\n続き').replace(/\n/g,'  \r\n'));
  check('マークダウン：備考の中の「---」「### 2」はそのまま残す',b[0].note.replace(/ +$/gm,'')==='メモ\n---\n### 2\n続き',short(b));
  b=P('https://bbs.example/res/2\n'+post(2,A+'\n\n'+B)+post(3,'https://example.com/map')+post(4,A));
  check('マークダウン：見出しの上のURLはそのレスの申請元にし、ほかのレスの本文のURLは使わない',b.map(x=>x.sourceUrl).join()==='https://bbs.example/res/2,https://bbs.example/res/2,',short(b));
}

// ---- 一言メモ ----
{
  const app=appWith(sampleDb());
  const saved=()=>JSON.parse(app.store.get('ori-uma-manager-v2')).characters;
  const list=()=>{app.run('render()');return app.els.get('charList').innerHTML};
  const add=(name,memo)=>{app.els.get('charName').value=name;app.els.get('charUrl').value='';app.els.get('charMemo').value=memo;app.els.get('addChar').onclick()};
  check('一言メモ：メモの無いデータでは表示が増えない',!list().includes('メモ：'));
  ['charName','charUrl','charMemo','addChar','npcChecked'].forEach(id=>app.ctx.document.getElementById(id));
  add('メモあり',' <b>逃げ</b>が得意 ');
  check('一言メモ：登録すると保存され、入力欄が空に戻る',saved().at(-1).memo==='<b>逃げ</b>が得意'&&app.els.get('charMemo').value==='',short(saved().at(-1)));
  check('一言メモ：一覧に記号がそのままの文字で出る',list().includes('メモ：&lt;b&gt;逃げ&lt;/b&gt;が得意'));
  add('メモなし','  ');
  check('一言メモ：書かなければ保存データに項目が増えない',!('memo' in saved().at(-1)),short(saved().at(-1)));
  const edit=async(id,memo)=>{app.ctx.__r=memo;app.run("openFormModal=async o=>({...Object.fromEntries(o.fields.map(f=>[f.key,f.value])),memo:__r})");await app.run(`editChar('${id}')`)};
  await edit('n1','担当トレーナー');
  check('一言メモ：編集で書ける（NPCも）',saved().find(c=>c.id==='n1').memo==='担当トレーナー'&&saved().find(c=>c.id==='n1').npc===true&&list().includes('メモ：担当トレーナー'));
  await edit('n1','');
  check('一言メモ：編集で空にすると消える',!('memo' in saved().find(c=>c.id==='n1')));
  const K='ori-uma-manager-memo-output-v1',text=()=>app.run('characterListText()'),box=id=>app.ctx.document.getElementById(id);
  check('一言メモ：はじめはコピーに入り、画像には入らない',box('memoInCopy').checked===true&&box('memoInImage').checked===false&&text().includes('   メモ：')&&app.run('memoOutput().image')===false);
  const before=app.store.get('ori-uma-manager-v2');
  box('memoInCopy').checked=false;box('memoInImage').checked=true;box('memoInCopy').onchange();
  check('一言メモ：チェックを外すとコピーに入らず、画像は別に選べる',!text().includes('メモ：')&&app.run('memoOutput().image')===true);
  check('一言メモ：出力の選択でキャンペーンのデータは変わらない',app.store.get('ori-uma-manager-v2')===before);
  const again=loadApp({[K]:app.store.get(K)});
  check('一言メモ：選択は開き直しても残る',again.els.get('memoInCopy').checked===false&&again.els.get('memoInImage').checked===true);
  const broken=loadApp({[K]:'こわれた'});
  check('一言メモ：選択の保存が壊れていても開ける',broken.errors.length===0&&broken.els.get('memoInCopy').checked===true);
}

// ---- 13. 区分の自動振り分け（海外レース一覧 → 前回の登録 → 上の行、の順。どれも無ければ手で選ぶ）----
{
  const d=sampleDb();
  d.campaign.overseasRaceNames=['ペガサスワールドカップターフ','サウジカップ'];
  d.entries=[
    {id:'e1',charId:'c2',turn:2,type:'海外レース',race:'ドバイシーマクラシック',note:'',sourceUrl:'',cancelled:false},
    {id:'e2',charId:'c2',turn:3,type:'対象外レース',race:'大阪杯',note:'',sourceUrl:'',cancelled:false},
    {id:'e3',charId:'c2',turn:4,type:'対象外レース',race:'サウジカップ',note:'',sourceUrl:'',cancelled:false},
    {id:'e4',charId:'c2',turn:1,type:'海外レース',race:'香港カップ',note:'',sourceUrl:'',cancelled:true}
  ];
  const app=appWith(d);
  const R=(text,types={})=>JSON.parse(JSON.stringify(app.ctx.resolveEntryTemplateRows(app.ctx.parseEntryTemplates(text).blocks,{types,urls:{}})));
  const T=(period,race)=>`【出走者】ソロステージ\n【時期】${period}\n【出走レース名】${race}\n\n`;
  let r=R(T('1月前半','ペガサスワールドカップターフ'));
  check('自動区分：海外レース一覧にある名前は海外レース',r[0].type==='海外レース'&&r[0].autoTypeSource==='海外レース一覧から'&&r[0].problem==='',short(r));
  r=R(T('1月前半','ペガサス ワールドカップターフ'));
  check('自動区分：一覧の名前は全角・半角と空白の違いを同じとみなす',r[0].type==='海外レース',short(r));
  r=R(T('1月後半','サウジカップ'));
  check('自動区分：一覧と前回の登録が食い違えば一覧を優先',r[0].type==='海外レース'&&r[0].autoTypeSource==='海外レース一覧から',short(r));
  r=R(T('2月前半','ドバイシーマクラシック')+T('3月後半','大阪杯'));
  check('自動区分：一覧に無ければ前回の登録の区分（海外・対象外）',r[0].type==='海外レース'&&r[0].autoTypeSource==='前回の登録から'&&r[1].type==='対象外レース'&&r[1].autoTypeSource==='前回の登録から',short(r));
  r=R(T('1月前半','香港カップ'));
  check('自動区分：取り消した出走予定は数えない',r[0].type===''&&r[0].problem==='区分を選んでください'&&!r[0].autoTypeSource,short(r));
  r=R(T('2月前半','ドバイシーマクラシック'),{1:'対象外レース'});
  check('自動区分：表で選んだ区分が優先',r[0].type==='対象外レース'&&!r[0].autoTypeSource,short(r));
  r=R(T('2月前半','ドバイシーマクラシック'),{1:''});
  check('自動区分：表で「選んでください」に戻したら自動で選び直さない',r[0].type===''&&r[0].problem==='区分を選んでください',short(r));
  r=R(T('1月前半','ブリーダーズカップ')+T('2月後半','ブリーダーズカップ').replace('ソロステージ','ミナミカゼ'),{1:'海外レース'});
  check('自動区分：同じ読み込みの上の行で選んだ区分を、同じレース名の下の行にも使う',r[1].type==='海外レース'&&r[1].autoTypeSource==='上の行と同じ',short(r));
  r=R(T('3月前半','しらさぎステークス'));
  check('自動区分：対象レースは今までどおり対象レース',r[0].type==='対象レース',short(r));
  // 一覧が無い古いデータ（項目なし）でも、今までどおり動く
  const app0=appWith(sampleDb());
  const r0=JSON.parse(JSON.stringify(app0.ctx.resolveEntryTemplateRows(app0.ctx.parseEntryTemplates(T('1月前半','サウジカップ')).blocks,{types:{},urls:{}})));
  check('自動区分：一覧が無い古いデータでも動く（手で選ぶ）',r0[0].type===''&&r0[0].problem==='区分を選んでください',short(r0));
  // 一覧の読み書き：1行に1レース名。空行・前後の空白・重なりは除く
  check('海外一覧：入力の整え方',JSON.stringify(app.ctx.parseOverseasRaceNames(' サウジカップ \n\n香港カップ\nサウジカップ\n'))==='["サウジカップ","香港カップ"]');
  check('海外一覧：保存データが配列でなくても空として扱う',(app0.run("db.campaign.overseasRaceNames='x'"),JSON.stringify(app0.ctx.overseasRaceNames()))==='[]');
  check('海外一覧：画面に欄がある',html.includes('id="overseasRaceNames"'));
  // 確認の表に、自動で選んだことの印が出る
  app.ctx.document.getElementById('entryTemplateText').value=T('1月前半','ペガサスワールドカップターフ')+T('2月前半','ドバイシーマクラシック');
  app.ctx.document.getElementById('entryTemplateRead').onclick();
  const box=app.ctx.document.getElementById('entryTemplatePreview').innerHTML;
  check('自動区分：確認の表に「海外レース一覧から」「前回の登録から」の印',box.includes('海外レース一覧から')&&box.includes('前回の登録から'));
}

// ---- 絆スキル：名称の変更と1人用の登録 ----
{
  const d=sampleDb();
  d.campaign.bondTypeAName='安定型';
  d.bonds=[{id:'b1',a:'c1',b:'c2',relation:'幼なじみ',type:'安定型（1d5+5）',usedA:true,usedB:false,usedWhenA:'1月前半',usedMemoA:''}];
  d.logs=[{date:'2026-12-01',category:'絆スキル使用記録',body:'ソロステージ：幼なじみ（安定型（1d5+5））／使用時期：1月前半／メモ：なし'}];
  const app=appWith(d),$=id=>app.ctx.document.getElementById(id),data=()=>JSON.parse(app.run('JSON.stringify(db)'));
  check('名称：項目の無い古いデータは「絆スキル」',app.ctx.bondName()==='絆スキル'&&app.ctx.bondListText().startsWith('【絆スキル取得状況一覧】'));
  $('bondSkillName')._on.change({target:{value:'  共鳴\n'}});
  check('名称：変えると保存され、コピーの見出しとログの分類の選択肢が変わる',data().campaign.bondSkillName==='共鳴'&&app.ctx.bondListText().startsWith('【共鳴取得状況一覧】')&&$('logCatBondUse').textContent==='共鳴使用記録');
  check('名称：過去のログは変わらない',data().logs[0].category==='絆スキル使用記録');
  check('名称：20文字まで・文字以外は空として扱う',app.ctx.cleanBondName('あ'.repeat(30)).length===20&&app.ctx.cleanBondName(5)==='');
  check('名称：ファイル名に使えない文字を置き換える',(app.run("db.campaign.bondSkillName='A/B:C'"),app.ctx.bondFileName()==='A_B_C'));
  app.run("db.campaign.bondSkillName='共鳴'");
  app.ctx.resetBondUse('b1','A');
  check('名称：変える前に付いた使用記録も、取り消すとログが消える',data().logs.length===0&&data().bonds[0].usedA===false,short(data().logs));
  // 1人用（キャラクターの選択欄は、身代わりの部品では値を持てないので、値を持つ部品に差し替える）
  app.els.set('bondA',fakeElement());app.els.set('bondB',fakeElement());
  $('bondModeSolo')._on.change({target:$('bondModeSolo')});$('bondA').value='c1';$('bondB').value='c2';$('bondType').value='安定型（1d5+5）';$('bondRelation').value='';
  $('addBond').onclick();
  check('1人用：力の名前が空なら登録しない',data().bonds.length===1&&app.errors.some(e=>e.includes('力の名前を入力')),short(app.errors));
  $('bondRelation').value='最後の末脚';$('addBond').onclick();
  let s=data().bonds[1];
  check('1人用：1人だけで登録され、ログにも1人だけ残る',s&&s.a==='c1'&&s.b===''&&data().logs[0].category==='共鳴取得記録'&&data().logs[0].body.startsWith('取得キャラクター：ソロステージ\n力の名前：最後の末脚'),short(data().logs));
  $('addBond').onclick();
  check('1人用：同じキャラクターに同じ名前は登録しない',data().bonds.length===2);
  $('bondRelation').value='二の脚';$('addBond').onclick();
  check('1人用：名前が違えば同じキャラクターに登録できる',data().bonds.length===3);
  $('bondA').value='n1';$('addBond').onclick();
  check('1人用：NPCは登録できない',data().bonds.length===3);
  const text=app.ctx.bondListText();
  check('1人用：コピーと一覧に「不明なキャラクター」が出ない',!text.includes('不明なキャラクター')&&text.includes('力の名前：最後の末脚')&&text.includes('ソロステージ × ミナミカゼ')&&!$('bondList').innerHTML.includes('不明なキャラクター'),text);
  app.run("db.bonds[0].usedA=true;db.bonds[1].usedA=true");
  check('1人用：使用回数は2人の組と合わせて数える',app.ctx.countBondUses('c1')===2);
  $('bondSort').value='usedFirst';
  check('1人用：使用済みの並び替えは1人分だけで判断する',app.ctx.currentBondGroups()[0][0].relation==='最後の末脚');
  $('bondSort').value='';
  app.ctx.delChar('c2');
  check('1人用：ほかのキャラクターを消しても1人用の登録は残る',data().bonds.length===2&&data().bonds.every(b=>b.b===''));
  // 名称の無いテンプレートは「絆スキル」に戻る
  app.ctx.applyTemplate({name:'古い設定',settings:{...sampleDb().campaign}});
  check('名称：名称の無いテンプレートを呼び出すと「絆スキル」になる',app.ctx.bondName()==='絆スキル');
}

// ---- 出走予定の一言メモ ----
{
  const d=sampleDb();
  d.characters[0].memo='逃げが得意';
  d.entries=[{id:'e1',charId:'c1',turn:1,type:'対象外レース',race:'有マ記念',note:'申請の文章',sourceUrl:'',cancelled:false}];
  const app=appWith(d),$=id=>app.ctx.document.getElementById(id),saved=()=>JSON.parse(app.store.get('ori-uma-manager-v2')).entries;
  const compact=()=>app.ctx.entryListCompactText(),detail=()=>app.ctx.entryListText();
  check('出走メモ：メモの無い古いデータでは何も増えない',!$('entryList').innerHTML.includes('メモ：')&&!compact().includes('メモ：')&&!detail().includes('メモ：'));
  app.els.set('entryChar',fakeElement());app.els.set('entryTurn',fakeElement());app.els.set('entryType',fakeElement());
  const add=(turn,memo)=>{$('entryChar').value='c2';$('entryTurn').value=String(turn);$('entryType').value='対象外レース';$('otherRace').value='レース'+turn;$('entryNote').value='申請'+turn;$('entryMemo').value=memo;$('addEntry').onclick()};
  add(1,' <b>確認</b>済み ');
  check('出走メモ：備考と別に保存され、欄が空に戻る',saved().at(-1).memo==='<b>確認</b>済み'&&saved().at(-1).note==='申請1'&&$('entryMemo').value==='',short(saved()));
  check('出走メモ：一覧に記号がそのままの文字で出る',$('entryList').innerHTML.includes('メモ：&lt;b&gt;確認&lt;/b&gt;済み'));
  check('出走メモ：開催ログには載らない',!JSON.parse(app.store.get('ori-uma-manager-v2')).logs.some(l=>l.body.includes('確認')));
  add(3,' ');
  check('出走メモ：書かなければ項目が増えない',saved().length===3&&!('memo' in saved().at(-1)));
  check('出走メモ：はじめは2種類のコピーに入り、画像には入らない',compact().includes('  メモ：')&&detail().includes('   メモ：')&&app.run('memoOutput().entryImage')===false);
  $('entryMemoInCopy').checked=false;$('entryMemoInCopy').onchange();$('entryMemoInImage').checked=true;$('entryMemoInImage').onchange();
  check('出走メモ：チェックを外すとコピーに入らず、備考は残る',!compact().includes('メモ：')&&!detail().includes('メモ：')&&compact().includes('備考：申請1'));
  check('出走メモ：キャラクターの一言メモの選択は変わらない',short(app.run('memoOutput()'))===short({copy:true,image:false,entryCopy:false,entryImage:true})&&app.ctx.characterListText().includes('メモ：逃げが得意'));
  const old=loadApp({'ori-uma-manager-memo-output-v1':'{"copy":false,"image":true}'});
  check('出走メモ：前の版で保存した選択はそのまま使える',short(old.run('memoOutput()'))===short({copy:false,image:true,entryCopy:true,entryImage:false}));
}

// ---- 登録欄の整理（記入例・同じ名前の確認・開け閉め） ----
{
  const app=appWith(sampleDb()),$=id=>app.ctx.document.getElementById(id),count=()=>app.run('db.characters.length');
  const rows=t=>JSON.parse(JSON.stringify(app.ctx.resolveCharacterListRows(app.ctx.parseCharacterList(t))));
  $('charBulkExample').onclick();
  check('記入例：空の欄に例が入る',$('charBulkText').value.split('\n').length===3);
  check('記入例：例のままの行は登録できない',rows($('charBulkText').value).every(r=>r.problem.startsWith('記入例のまま')));
  check('記入例：書き換えた行は登録できる',rows('サンプルA https://writening.net/page?1')[0].problem==='');
  app.ctx.confirm=()=>false;$('charBulkText').value='書きかけ';$('charBulkExample').onclick();
  check('記入例：確認でやめると、書いた内容が残る',$('charBulkText').value==='書きかけ');
  const name=app.run('db.characters[0].name'),n=count();let asked='';
  app.ctx.confirm=m=>{asked=m;return false};$('charName').value=' '+name;$('addChar').onclick();
  check('同じ名前：確認が出て、やめると登録されず入力が残る',asked.includes(name)&&count()===n&&$('charName').value.trim()===name);
  app.ctx.confirm=()=>true;$('addChar').onclick();
  check('同じ名前：確認で進めると登録できる',count()===n+1);
  asked='';app.ctx.confirm=m=>{asked=m;return false};$('charName').value='まだいない人';$('addChar').onclick();
  check('同じ名前：新しい名前では確認を出さない',asked===''&&count()===n+2);
  check('登録欄：4つの欄が画面にある',['charSingle','charBulkImport','entrySingle','entryTemplateImport'].every(id=>html.includes(`id="${id}"`))&&(html.match(/data-reg-mode="single"/g)||[]).length===2&&(html.match(/data-reg-mode="bulk"/g)||[]).length===2);
}

// ---- この力を持つ人数（登録欄を1人用にするか） ----
{
  const app=appWith(sampleDb()),$=id=>app.ctx.document.getElementById(id),camp=()=>JSON.parse(app.run('JSON.stringify(db.campaign)')),pick=id=>$(id)._on.change({target:$(id)});
  const before=app.run('JSON.stringify(db.bonds)');
  check('人数：項目の無い古いデータは2人の組で、項目も増えない',!app.ctx.bondSoloRegister()&&!('bondSoloRegister' in camp())&&$('bondModePair').checked&&$('addBond').textContent==='関係性を登録');
  const listBefore=app.ctx.bondListText();
  pick('bondModeSolo');
  check('人数：1人を選ぶと保存され、登録欄が1人用になる',JSON.parse(app.store.get('ori-uma-manager-v2')).campaign.bondSoloRegister===true&&$('bondModeSolo').checked&&$('bondBField').style.display==='none'&&$('addBond').textContent==='1人の力を登録'&&$('bondModeNow').textContent.startsWith('1人用の登録欄'));
  check('人数：切り替えても、登録済みの力とコピーは変わらない',app.run('JSON.stringify(db.bonds)')===before&&app.ctx.bondListText()===listBefore);
  const again=appWith(JSON.parse(app.store.get('ori-uma-manager-v2')));
  check('人数：開き直しても1人のまま',again.ctx.bondSoloRegister()&&again.els.get('bondModeSolo').checked);
  const saved=JSON.parse(app.run('JSON.stringify(templateSettings())'));
  pick('bondModePair');
  check('人数：2人の組に戻すと項目が消える',!('bondSoloRegister' in camp())&&$('bondBField').style.display==='');
  const plain=JSON.parse(app.run('JSON.stringify(templateSettings())'));
  app.ctx.applyTemplate({name:'T',settings:saved});const on=app.ctx.bondSoloRegister();
  app.ctx.applyTemplate({name:'T',settings:plain});
  check('人数：テンプレートにも入り、項目の無いテンプレートでは2人の組になる',on&&!app.ctx.bondSoloRegister(),short([on,camp().bondSoloRegister]));
}

// ---- 設定の欄を変えたときの保存と注意 ----
{
  const start=d=>{const app=d?appWith(d):loadApp(),$=id=>app.ctx.document.getElementById(id);
    return {app,$,saved:()=>JSON.parse(app.store.get('ori-uma-manager-v2')||'{"campaign":{}}').campaign,
      text:()=>app.els.forEach(e=>{e.value=String(e.value)}), // 本物の入力欄の値はいつも文字
      change(id,v){this.text();const e=$(id);if(typeof v==='boolean')e.checked=v;else e.value=v;e._on.change({target:e})}}};
  const changes=[['bondTypeAName','攻め型'],['bondTypeAFormula','2d6'],['bondTypeBName','守り型'],['bondTypeBFormula','1d20'],['bondUseLimit','3'],['bondRaceLimit','2'],['manageBonds',false],['campaignName','大会'],['perTurn','2'],['streakLimit','3'],['startDate','2027-01-01'],['preDays','2'],['daysPerTurn','3'],['storyDaysPerTurn','7'],['manageOverseasLimit',true],['overseasEntryLimit','4'],['turnNamePattern','division'],['turnNameDivisions','4'],['turnNameBaseMonth','5']];
  for(const [id,v] of changes){
    const x=start();x.change(id,v);
    check(`設定：ターン数が未定でも「${id}」が保存され、注意が出ない`,x.app.errors.length===0&&String(x.saved()[id==='campaignName'?'name':id])===String(v)&&x.saved().turnCount===0,short([x.app.errors,x.saved()]));
  }
  let x=start();changes.forEach(([id,v])=>x.change(id,v));
  check('設定：続けて変えても、前に変えた欄が消えない',x.app.errors.length===0&&changes.every(([id,v])=>String(x.saved()[id==='campaignName'?'name':id])===String(v)),short(x.saved()));
  check('設定：型の折りたたみの見出しに、今の型の名称が出る',x.$('bondOptionsNow').textContent.endsWith('／型：攻め型・守り型）')&&!html.includes('id="customBondTypes"'),x.$('bondOptionsNow').textContent);
  x.change('bondTypeAName','');x.change('bondTypeAFormula','');
  check('設定：型を空欄にすると、はじめの設定に戻る',x.saved().bondTypeAName==='安定型'&&x.saved().bondTypeAFormula==='1d5+5');
  for(const flag of [true,false]){const d=sampleDb();Object.assign(d.campaign,{customBondTypes:flag,bondTypeAName:'攻め型',bondTypeAFormula:'2d6'});x=start(d);x.change('bondTypeBName','守り型');
    check(`設定：チェック欄があったころのデータ（${flag}）は、型も項目もそのまま残る`,x.saved().customBondTypes===flag&&x.saved().bondTypeAName==='攻め型'&&x.app.run("bondTypeLabel('A')")==='攻め型（2d6）')}
  x=start();x.change('bondTypeAName','攻め型');
  check('設定：キャンペーン名が空のまま、勝手に名前を付けない',x.saved().name==='');
  x=start(sampleDb());x.change('perTurn','0');
  check('設定：変えた欄に誤りがあれば、その欄の名前で注意が出て保存されない',x.app.errors.length===1&&x.app.errors[0].includes('1ターンあたりの出走上限')&&!x.app.errors[0].includes('通常ターン数')&&x.saved().perTurn===1,short(x.app.errors));
  x.app.errors.length=0;x.change('bondTypeAName','攻め型');
  check('設定：ほかの欄に誤りがあっても、変えた欄は保存され、誤った値は入らない',x.app.errors.length===0&&x.saved().bondTypeAName==='攻め型'&&x.saved().perTurn===1,short(x.app.errors));
  x=start(sampleDb());x.change('turnCount','0');x.app.errors.length=0;x.change('bondTypeAName','攻め型');
  check('設定：ターン数を誤ったままほかの欄を変えても、ターン数とターン名称が残る',x.saved().turnCount===8&&x.saved().turnNames.length===8&&x.saved().turnNames[0]==='1月前半',short(x.saved()));
  x=start(sampleDb());x.change('bondUseLimit','5');x.change('bondRaceLimit','2');x.change('bondRaceLimit','');
  check('設定：1レースの使用上限を空欄にすると、注意は出ず1回になる',x.app.errors.length===0&&x.saved().bondUseLimit===5&&x.saved().bondRaceLimit===1&&x.app.ctx.bondRaceLimit()===1&&!x.$('bondRaceLimit').disabled,short([x.app.errors,x.saved()]));
  check('設定：使用上限の折りたたみの見出しに、今の回数が出る',x.$('bondOptionsNow').textContent.startsWith('（使用上限：全体5回・1レース1回／')&&/<details class="card" id="bondOptions"[^>]*>/.test(html)&&!/id="bondOptions"[^>]* open/.test(html),x.$('bondOptionsNow').textContent);
  x.change('bondUseLimit','');
  check('設定：全体が1回なら、見出しは「使用上限：1回」',x.$('bondOptionsNow').textContent.startsWith('（使用上限：1回／'));
  check('設定：全体の使用上限を空欄にすると、注意は出ず1回になり、1レースの欄は選べなくなる',x.app.errors.length===0&&x.saved().bondUseLimit===1&&x.app.ctx.bondLimit()===1&&x.$('bondRaceLimit').disabled&&!x.app.ctx.bondListText().includes('1レース'),short([x.app.errors,x.saved()]));
  x.change('bondUseLimit','0');
  check('設定：使用上限の0は、今までどおり注意が出て保存されない',x.app.errors.length===1&&x.saved().bondUseLimit===1);
  x=start(sampleDb());x.text();x.$('bondUseLimit').value='';x.$('bondRaceLimit').value='';await x.$('saveCampaign').onclick();
  check('設定：空欄のまま「日程を点検する」を押しても1回になる',!x.app.errors.some(e=>e.includes('使用上限'))&&x.saved().bondUseLimit===1&&x.saved().bondRaceLimit===1,short(x.app.errors));
  for(const id of ['saveCampaign','templateSaveNew']){
    x=start();x.text();await x.$(id).onclick();
    check(`設定：「${id}」ではターン数が未定なら注意が出て止まる`,x.app.errors.length===1&&x.app.errors[0].includes('通常ターン数')&&!x.app.store.has('ori-uma-manager-v2')&&!x.app.store.has('ori-uma-manager-campaign-templates-v1'),short(x.app.errors));
  }
}

// ---- 【氏名】【希望レース】【希望ダイス】【アオハル魂】の書式 ----
{
  const d=sampleDb();d.campaign.targetRaces=[{name:'大阪杯',turn:6},{name:'有マ記念',turn:2},{name:'有マ記念',turn:5}];
  const app=appWith(d);
  const P=t=>JSON.parse(JSON.stringify(app.ctx.parseEntryTemplates(t).blocks));
  const R=(text,choices={})=>JSON.parse(JSON.stringify(app.ctx.resolveEntryTemplateRows(app.ctx.parseEntryTemplates(text).blocks,choices)));
  const X='（G2以下のレースで振るスパートダイスの最大数）',Y='（オート燃焼が必要な場合のみ）　';
  const N=(name,race,dice='',power='')=>`【氏名】${name}\n【希望レース】${race}\n【希望ダイス】${dice}\n【アオハル魂】${power}`;
  let r=R(N('ソロステージ','大阪杯',X+'3',Y));
  check('氏名の書式：説明書きが残っていても読め、対象レースの時期が自動で入る',r[0].problem===''&&r[0].turn===6&&r[0].autoTurn&&r[0].type==='対象レース'&&r[0].note==='【希望ダイス】3',short(r));
  r=R(N('ソロステージ','大阪杯',X,Y));
  check('氏名の書式：両方空欄なら備考は空',r[0].problem===''&&r[0].note==='',short(r));
  r=R(N('ソロステージ','大阪杯','(Ｇ２以下のレースで振るスパートダイスの最大数)\n3個（様子見）','希望（1回目）'));
  check('氏名の書式：参加者が書いた（…）は残す',r[0].note==='【希望ダイス】3個（様子見）\n【アオハル魂】希望（1回目）',short(r));
  r=R(N('ソロステージ','東京大賞典','2'));
  check('氏名の書式：対象レース以外は時期を選ぶ',r[0].needsTurn&&r[0].turnOptions.length===8&&r[0].problem==='時期を選んでください',short(r));
  r=R(N('ソロステージ','東京大賞典','2'),{turns:{1:'3'},types:{1:'対象外レース'}});
  check('氏名の書式：時期と区分を選ぶと登録できる',r[0].problem===''&&r[0].turn===3&&r[0].period==='2月前半',short(r));
  r=R(N('ソロステージ','有マ記念'));
  check('氏名の書式：同じ名前の対象レースが複数なら、その時期から選ぶ',r[0].turnOptions.join()==='2,5'&&r[0].problem==='時期を選んでください',short(r));
  r=R(N('ソロステージ','有マ記念'),{turns:{1:'5'}});
  check('氏名の書式：選んだ時期の対象レースになる',r[0].type==='対象レース'&&r[0].turn===5&&r[0].problem==='',short(r));
  check('氏名の書式：名前・レース名が空',R(N('','大阪杯'))[0].problem==='【氏名】が書かれていません'&&R(N('ソロステージ',''))[0].problem==='【希望レース】が書かれていません');
  check('氏名の書式：レースが2つなら登録しない',R(N('ソロステージ','大阪杯\n有マ記念'))[0].problem.includes('レースが2つ以上')&&R(N('ソロステージ','大阪杯')+'\n【希望レース】有マ記念')[0].problem.includes('レースが2つ以上'));
  let b=P(`${SAMPLE}\n\n${N('ミナミカゼ','大阪杯','3')}\n${SAMPLE}`);
  check('氏名の書式：今の書式と混ぜても、上の人の備考に入らない',b.length===3&&b[0].note===''&&b[1].name==='ミナミカゼ'&&b[1].note==='【希望ダイス】3'&&b[2].name==='ソロステージ',short(b));
  b=P(`${SAMPLE}\n【希望ダイス】${X}3\n【希望レース】大阪杯`);
  check('今の書式：備考の中の【希望ダイス】などは、書かれたまま備考に残る',b.length===1&&b[0].race==='サウジカップ'&&b[0].note===`【希望ダイス】${X}3\n【希望レース】大阪杯`,short(b));
  r=R('【出走者】ソロステージ\n【出走レース名】大阪杯');
  check('今の書式：時期が無ければ、対象レースの開催ターンで補う',r[0].turn===6&&r[0].autoTurn&&r[0].problem==='',short(r));
}

// ---- 申請の中の絆スキルの使用申請 ----
{
  const bond=(id,a,b,relation)=>({id,a,b,relation,type:'安定型（1d5+5）',sourceUrl:'',reqA:false,reqB:false,usedA:false,usedB:false});
  const make=(bonds,campaign={})=>{const d=sampleDb();Object.assign(d.campaign,{targetRaces:[{name:'大阪杯',turn:6},{name:'桜花賞',turn:2}]},campaign);d.characters.push({id:'x9',name:'ヒガシノ',url:'',overseas:false,npc:false});d.bonds=bonds;return appWith(d)};
  const N=(name,power,race='大阪杯')=>`【氏名】${name}\n【希望レース】${race}\n【希望ダイス】\n【アオハル魂】${power}`;
  const O=(name,note)=>`【出走者】${name}\n【時期】3月後半\n【出走レース名】大阪杯\n【備考】${note}`;
  const rows=(app,text,choices={})=>app.ctx.resolveEntryTemplateRows(app.ctx.parseEntryTemplates(text).blocks,choices);
  const R=(app,text,choices)=>JSON.parse(JSON.stringify(rows(app,text,choices)));
  let app=make([bond('b1','c1','','末脚')]);
  let q=R(app,N('ソロステージ','希望'))[0];
  check('使用申請：登録が1つなら自動で選ぶ',q.problem===''&&q.bond.pick==='b1|A'&&q.bond.auto,short(q));
  check('使用申請：空欄・説明書きだけ・「なし」は申請なし',['','（オート燃焼が必要な場合のみ）　','なし','使用しません'].every(t=>R(app,N('ソロステージ',t))[0].bond===null));
  check('使用申請：今の書式の備考の見出しも読む',R(app,O('ソロステージ','よろしく\n【絆スキル申請】使用します'))[0].bond.pick==='b1|A');
  check('使用申請：今の書式の見出しが空欄なら申請なし',R(app,O('ソロステージ','【絆スキル申請】'))[0].bond===null&&R(app,O('ソロステージ','よろしく'))[0].bond===null);
  check('使用申請：見出しの無い文・断りの言葉は自動で選ばない',['絆スキル使用します','絆スキルは使用しません','【絆スキル】今回は使いませんが次回使います'].every(t=>{const b=R(app,O('ソロステージ',t))[0].bond;return b.pick===''&&b.options.length===1}));
  q=R(app,N('ソロステージ','希望'),{bonds:{1:'none'}})[0];
  check('使用申請：「使用済みにしない」を選べる',q.bond.pick===''&&q.bond.declined,short(q));
  check('使用申請：登録が無い人は知らせて、出走予定は登録できる',(q=R(app,N('ミナミカゼ','ヒガシノと'))[0]).problem===''&&q.bond.message.includes('登録がありません'),short(q));
  const list=rows(app,N('ソロステージ','希望')+'\n【申請元】https://example.com/r/1');
  const res=app.ctx.registerEntryTemplateRows(list),b1=JSON.parse(app.run('JSON.stringify(db.bonds[0])'));
  check('使用申請：登録すると使用済みになり、時期・レース名・URL・ログが入る',res.added===1&&res.bondsUsed===1&&b1.usedA&&b1.usedWhenA.startsWith('3月後半')&&b1.usedMemoA==='大阪杯'&&b1.usedSourceUrlA==='https://example.com/r/1'&&!b1.usedB&&app.run("db.logs.filter(l=>l.category==='絆スキル使用記録').length")===1,short(b1));
  check('使用申請：使用上限に達していれば使用済みにしない',R(app,N('ソロステージ','希望','桜花賞'))[0].bond.message.includes('使用上限'));
  app.run('undo()');
  check('使用申請：元に戻す1回で、出走予定と使用済みの両方が戻る',app.run('db.entries.length')===0&&app.run('db.bonds[0].usedA')===false&&app.run('db.logs.length')===0);
  q=R(app,N('ソロステージ','希望')+'\n'+N('ソロステージ','希望','桜花賞'));
  check('使用申請：同じ読み込みの中でも使用上限を数える',q[0].bond.pick==='b1|A'&&q[1].problem===''&&q[1].bond.pick===''&&q[1].bond.message.includes('使用上限'),short(q));
  app=make([bond('b1','c1','c2','幼なじみ'),bond('b2','x9','c1','好敵手')]);
  check('使用申請：複数あれば選んでもらう',(q=R(app,O('ソロステージ','【絆スキル申請】使用します'))[0]).bond.pick===''&&q.bond.options.length===2,short(q));
  check('使用申請：相手の名前・関係性名で1つに決まれば選ぶ',R(app,N('ソロステージ','ミナミカゼと'))[0].bond.pick==='b1|A'&&R(app,N('ソロステージ','好敵手'))[0].bond.pick==='b2|B');
  app=make([bond('b1','c1','c2','幼なじみ')]);
  check('使用申請：登録と違う相手の名前なら自動で選ばない',R(app,N('ソロステージ','ヒガシノと'))[0].bond.pick==='');
  app=make([bond('b1','c1','c2','友情'),bond('b2','x9','c1','好敵手')]);
  const S=(t,a=app)=>R(a,O('ソロステージ',t))[0].bond;
  check('申請の文：相手・関係性・型が書かれた言い切りの文は自動で選ぶ',['このレースにてミナミカゼとの絆スキル（友情/安定型）を使用いたします','ミナミカゼとの絆スキルを使用します。よろしくお願いします','絆スキル（友情）を使用したいです'].every(t=>S(t).pick==='b1|A')&&S('ヒガシノとの絆スキル(好敵手/安定型)を使用致します').pick==='b2|B');
  check('申請の文：断り・質問・別の機会・済んだ話は自動で選ばない',['ミナミカゼとの絆スキル（友情/安定型）は使用しません','ミナミカゼとの絆スキルは使用せず温存します','ミナミカゼとの絆スキルは次回使用します','ミナミカゼとの絆スキルを使用しますか？','ミナミカゼとの絆スキルは使用済みです','ミナミカゼとの絆スキルを使用します。やはり取り消します','ミナミカゼとの絆スキルが好きです'].every(t=>{const b=S(t);return b.level==='maybe'&&b.pick===''}));
  check('申請の文：型が登録と違えば選ばず、知らせる',S('ミナミカゼとの絆スキル（友情/ギャンブル型）を使用いたします').pick===''&&S('ミナミカゼとの絆スキル（友情/ギャンブル型）を使用いたします').hint.includes('型が違います'));
  check('申請の文：登録に無い相手・相手が2人なら選ばない',S('ダレカとの絆スキル（友情/安定型）を使用いたします').pick===''&&S('ミナミカゼとヒガシノとの絆スキルを使用します').pick==='');
  app=make([bond('b1','c1','c2','友情')]);
  check('申請：見出しがあっても、登録に無い相手なら選ばない',S('【絆スキル申請】ダレカと').pick==='');
  app.run("db.characters.push({id:'x8',name:'ミナミ',url:'',overseas:false,npc:false})");
  check('申請の文：短い名前の子がいても、長い名前のほうで選ぶ',S('ミナミカゼとの絆スキルを使用します').pick==='b1|A');
  // 1人用の力は、取得の申請が無く使用の申請だけが届くので、登録と使用済みを同時に行う
  app=make([]);
  const F=(t,a=app,c)=>R(a,O('ソロステージ',t),c)[0].bond,is=(b,name,type)=>b.pick==='new'&&b.isNew&&b.auto&&b.fresh.name===name&&b.fresh.type===type;
  check('1人用：アオハル魂の欄は、型なしで新しく登録する',is(R(app,N('ソロステージ','希望します'))[0].bond,'アオハル魂','型なし'));
  check('1人用：アオハル魂の文や見出しから、名前と型を読む',is(F('アオハル魂を使用いたします'),'アオハル魂','型なし')&&is(F('アオハル魂（末脚/安定型）を使用します'),'末脚','安定型（1d5+5）')&&is(F('【アオハル魂】最後の末脚（ギャンブル型）'),'最後の末脚','ギャンブル型（1d15）')&&is(F('アオハル魂「末脚」を使用します'),'末脚','型なし'));
  check('2人用：「絆スキル」とだけ書かれ、相手の名前が無ければ、登録せずに知らせる',['絆スキルを使用いたします','絆スキル（友情/安定型）を使用いたします','【絆スキル申請】使用します'].every(t=>{const b=F(t);return b.pick===''&&!b.isNew&&b.hint.includes('相手の名前')}));
  check('1人用：相手が書かれた申請は、1人用として登録しない',['ミナミカゼとの絆スキル（友情/安定型）を使用いたします','ダレカとの絆スキルを使用します','【絆スキル申請】ダレカと\n以上です'].every(t=>{const b=F(t);return b.pick===''&&!b.isNew&&!b.canNew&&b.message.includes('2人用')}));
  check('1人用：断りの文では自動で登録しない（手では選べる）',F('絆スキルは使用しません').pick===''&&F('絆スキルは使用しません',app,{bonds:{1:'new'}}).pick==='new');
  check('1人用：表で直した名前と型を使い、空欄なら使用済みにしない',(q=F('アオハル魂を使用します',app,{bondNew:{1:{name:'末脚',type:'安定型（1d5+5）'}}})).fresh.name==='末脚'&&q.fresh.type==='安定型（1d5+5）'&&F('アオハル魂を使用します',app,{bondNew:{1:{name:' '}}}).pick==='');
  q=app.ctx.registerEntryTemplateRows(rows(app,O('ソロステージ','アオハル魂（末脚/安定型）を使用します')));
  const n1=JSON.parse(app.run('JSON.stringify(db.bonds)')),cats=JSON.parse(app.run('JSON.stringify(db.logs.map(l=>l.category))'));
  check('1人用：登録と使用済みが同時に入り、取得のログは付かない',q.bondsNew===1&&q.bondsUsed===1&&n1.length===1&&n1[0].a==='c1'&&n1[0].b===''&&n1[0].relation==='末脚'&&n1[0].usedA===true&&n1[0].usedMemoA==='大阪杯'&&cats.join()==='出走申請,絆スキル使用記録',short([n1,cats]));
  check('1人用：使用上限は新しい登録も合わせて数える',R(app,N('ソロステージ','希望','桜花賞'))[0].bond.message.includes('使用上限'));
  app.run('undo()');
  check('1人用：元に戻す1回で、出走予定・登録・使用済みがまとめて戻る',app.run('db.bonds.length+db.entries.length+db.logs.length')===0);
  q=R(app,N('ソロステージ','希望')+'\n'+N('ソロステージ','希望','桜花賞'));
  check('1人用：同じ読み込みの2件目も使用上限で止まる',q[0].bond.pick==='new'&&q[1].bond.message.includes('使用上限'));
  app=make([],{bondUseLimit:2});
  q=R(app,N('ソロステージ','希望')+'\n'+N('ソロステージ','希望','桜花賞'));
  check('1人用：上限が2回なら、2回目は別の名前で登録する',q[1].bond.pick==='new'&&q[1].bond.fresh.name==='アオハル魂（2回目）',short(q[1]));
  app=make([bond('b1','c1','c2','幼なじみ')]);
  check('1人用：2人用の登録がある人でも、アオハル魂なら1人用として新しく登録する',is(R(app,N('ソロステージ','希望'))[0].bond,'アオハル魂','型なし'));
  app=make([bond('b1','c1','c2','幼なじみ')],{bondSkillName:'固有の力'});
  check('1人用：呼び名を変えていて、2人用の登録がある人は選んでもらう',(q=F('固有の力を使用します')).pick===''&&q.canNew&&q.hint.includes('2人用の登録があります')&&F('ミナミカゼとの固有の力を使用します').pick==='b1|A');
  app=make([{...bond('b1','c1','','末脚'),type:'型なし'}]);
  check('1人用：登録済みならそれを使い、二重に登録しない',F('絆スキル（末脚/安定型）を使用します').pick==='b1|A');
  // 1つのキャンペーンで使う力は基本1種類。その場合は、表で選ばなくても決まる
  for(const name of ['','アオハル魂'])check(`1種類だけ：アオハル魂のキャンペーン（名称の設定「${name}」）は、選ばずに決まる`,is(R(make([],{bondSkillName:name}),N('ソロステージ','希望'))[0].bond,'アオハル魂','型なし'));
  check('1種類だけ：ほかの名前のキャンペーンも、選ばずに決まる',is(F('固有の力を使用します',make([],{bondSkillName:'固有の力'})),'固有の力','型なし'));
  // 例外で2種類が混ざったときは、片方を黙って落とさず、選んでもらう
  app=make([bond('b1','c1','c2','友情')]);
  check('2種類が混ざった申請：自動で選ばず、知らせる',['【アオハル魂】希望\n【絆スキル申請】ミナミカゼと','ミナミカゼとの絆スキルを使用します\n【アオハル魂】希望','ミナミカゼとの絆スキルとアオハル魂を使用します'].every(t=>{const b=F(t);return b.pick===''&&!b.isNew&&(b.hint+b.message).includes('2種類')}));
  check('2種類が混ざった申請：空欄のアオハル魂は数えない',F('ミナミカゼとの絆スキルを使用します\n【アオハル魂】').pick==='b1|A'&&F('【アオハル魂】\n【絆スキル申請】ミナミカゼと').pick==='b1|A');
  check('2種類が混ざった申請：登録が無くても知らせる',F('ミナミカゼとの絆スキルとアオハル魂を使用します',make([])).message.includes('2種類'));
  // 使用上限は、キャンペーン全体と1レースを別々に設定する。5回・1レース2回の例
  const five={bondUseLimit:5,bondRaceLimit:2},A=(t,a,c)=>R(a,N('ソロステージ',t),c)[0].bond,names=b=>b.plan.map(p=>p.name||p.key).join();
  const reg=(a,text,c={})=>a.ctx.registerEntryTemplateRows(rows(a,text,c));
  check('使用回数：書かれた回数を読む',[['2回使用します',2],['２回',2],['使用（2回）',2],['二回お願いします',2],['アオハル魂×2',2],['1回目と2回目を使用',2],['3回のうち2回使用',2],['2回目を使用します',1],['1回使用',1],['希望',1],['残り3回、使用します',1],['スパートダイスの1つに使用',1]].every(([t,n])=>{const b=A(t,make([],five));return b.pick==='new'&&b.count===n&&b.plan.length===n&&b.fresh.name==='アオハル魂'}),short([['2回'],['使用（2回）'],['アオハル魂×2']].map(([t])=>A(t,make([],five)))));
  check('使用回数：はっきり読めない回数は、自動で選ばずに知らせる',['1回か2回使用','通算3回使用します'].every(t=>{const b=A(t,make([],five));return b.pick===''&&!b.plan.length&&b.hint.includes('はっきり')}));
  check('使用回数：文の申請では、関係のない文の回数を拾わない',F('前走は3回出遅れました。\nアオハル魂を2回使用します',make([],five)).level==='maybe'&&F('先週は3回転びかけた。\nアオハル魂を2回使用します',make([],five)).count===2);
  app=make([],five);
  q=A('3回使用します',app);
  check('1レースの上限：超える回数は勝手に減らさず、知らせる',q.pick===''&&q.hint.includes('3回分')&&q.hint.includes('1レースの使用上限は2回'),short(q));
  check('1レースの上限：手で選べば、使える回数まで選べる',(q=A('3回使用します',app,{bonds:{1:'new'}})).count===2&&q.plan.length===2&&q.hint.includes('3回分'));
  q=A('2回使用します',app,{bondExtra:{1:{count:1}}});
  check('使用回数：表で回数を変えられる',q.count===1&&q.plan.length===1);
  q=reg(app,N('ソロステージ','2回使用します'));
  check('使用回数：2回分が1回ずつ記録され、ログも2件付く',q.bondsUsed===2&&q.bondsNew===1&&app.run("db.bonds.map(b=>b.relation+b.usedA+b.usedMemoA+b.usedTurnA).join()")==='アオハル魂true大阪杯6,アオハル魂（2回目）true大阪杯6'&&app.run("db.logs.filter(l=>l.category==='絆スキル使用記録').length")===2);
  check('1レースの上限：同じ時期だけを数える',app.ctx.countBondRaceUses('c1',6)===2&&app.ctx.countBondRaceUses('c1',2)===0);
  q=R(app,N('ソロステージ','2回使用します','桜花賞'))[0].bond;
  check('続きの使用：前に使った力の続きになり、別の力として登録しない',q.cont==='アオハル魂'&&names(q)==='アオハル魂（3回目）,アオハル魂（4回目）'&&q.auto,short(q));
  reg(app,N('ソロステージ','2回使用します','桜花賞'));
  q=R(app,`【氏名】ソロステージ\n【希望レース】東京新聞杯\n【アオハル魂】2回使用`,{turns:{1:'4'},types:{1:'対象外レース'}})[0].bond;
  check('全体の上限：残りより多い回数は知らせる',q.pick===''&&q.max===1&&q.hint.includes('キャンペーン全体の使用上限は5回'),short(q));
  check('まとめた表示：4回使っても1件で、回数と使った時期がそろう',app.ctx.currentBondGroups().length===1&&app.ctx.bondGroupUses(app.ctx.currentBondGroups()[0]).map(b=>b.usedMemoA).join()==='桜花賞,桜花賞,大阪杯,大阪杯'&&app.ctx.bondListText().includes('使用済み（4/5回）')&&app.ctx.bondListText().includes('    4回目')&&app.ctx.bondListText().includes('1レースの使用上限：2回')&&app.ctx.document.getElementById('bondCount').textContent==='表示：1件／登録：1件',app.ctx.bondListText());
  app.run("resetBondUse(db.bonds[1].id,'A')");
  check('まとめた表示：1回分を取り消すと、その回数とログだけが戻る',app.ctx.countBondUses('c1')===3&&app.ctx.countBondRaceUses('c1',6)===1&&app.ctx.currentBondGroups().length===1&&app.run("db.bonds[1].usedTurnA")===undefined&&app.run("db.logs.filter(l=>l.category==='絆スキル使用記録').length")===3);
  check('まとめた表示：取り消した分は、次の使用で先に使う',names(R(app,`【氏名】ソロステージ\n【希望レース】東京新聞杯\n【アオハル魂】2回使用`,{turns:{1:'4'},types:{1:'対象外レース'}})[0].bond)===app.run("db.bonds[1].id+'|A'")+',アオハル魂（5回目）');
  app.run("deleteBond(db.bonds[2].id)");
  check('まとめた表示：削除すると、まとめて消える',app.run('db.bonds.length')===0);
  // 使用のフォーム（画面の代わりに、選んだ値を返す）
  app=make([bond('b1','c1','','末脚')],five);
  const form=(v,seen=[])=>{app.ctx.__form=o=>{const e=o.validate?o.validate(v):null;seen.push(e);return Promise.resolve(e?null:v)};app.run('openFormModal=o=>__form(o)');return seen};
  form({when:'5',memo:'大阪杯',sourceUrl:''});await app.ctx.useSoloBond('b1');await app.ctx.useSoloBond('b1');
  check('もう1回使う：2回目が足される',app.run("db.bonds.map(b=>b.relation+b.usedA).join()")==='末脚true,末脚（2回目）true');
  let seen=form({when:'5',memo:'',sourceUrl:''});await app.ctx.useSoloBond('b1');
  check('もう1回使う：1レースの上限を超える時期は選べず、登録も増えない',seen[0]&&seen[0].when.includes('もう2回')&&app.run('db.bonds.length')===2);
  form({when:'1',memo:'桜花賞',sourceUrl:''});await app.ctx.useSoloBond('b1');
  seen=form({when:'5',memo:'',sourceUrl:''});await app.ctx.editBondUse(app.run('db.bonds[2].id'),'A');
  check('使用内容の編集：1レースの上限を超える時期には変えられない',seen[0]&&seen[0].when&&app.run('db.bonds[2].usedTurnA')===2);
  seen=form({when:'5',memo:'直した',sourceUrl:''});await app.ctx.editBondUse('b1','A');
  check('使用内容の編集：時期を変えなければ、上限いっぱいでも直せる',seen[0]===null&&app.run('db.bonds[0].usedMemoA')==='直した');
  form({relation:'豪脚',type:'B',sourceUrl:''});await app.ctx.editBond('b1');
  check('登録内容の編集：まとめた分の名前と型が、番号を残してそろって変わる',app.run("db.bonds.map(b=>b.relation+b.type).join()")==='豪脚ギャンブル型（1d15）,豪脚（2回目）ギャンブル型（1d15）,豪脚（3回目）ギャンブル型（1d15）'&&app.ctx.currentBondGroups().length===1);
  // 何も設定しなければ、どちらも1回。前の版の記録は、上限より多くても消さない
  const old=n=>({...bond('o'+n,'c1','',n>1?`アオハル魂（${n}回目）`:'アオハル魂'),type:'型なし',usedA:true,usedWhenA:'3月後半',usedMemoA:'大阪杯'});
  app=make([],{});
  check('上限の初期値：設定しなければ、全体も1レースも1回',app.ctx.bondLimit()===1&&appWith({...sampleDb(),campaign:{...sampleDb().campaign,bondUseLimit:5}}).ctx.bondRaceLimit()===1&&loadApp().run('db.campaign.bondUseLimit+db.campaign.bondRaceLimit')===2);
  check('全体が1回：1レースの上限は働かず、コピーにも出ない',app.ctx.bondRaceLimit()===Infinity&&!make([old(1)],{bondRaceLimit:2}).ctx.bondListText().includes('1レース')&&A('使用します',make([old(1)],{})).message.includes('使用上限（1回）')&&!A('使用します',make([old(1)],{})).message.includes('1レース'));
  app=make([bond('b1','c1','','末脚')]);
  check('未使用の登録があれば、続きを足さずにそれを使う',A('使用します',app).pick==='b1|A'&&F('アオハル魂を使用します',app).pick==='b1|A');
  app=make([old(1),old(2)],{bondUseLimit:5});
  check('古い記録：1レースに2回使った記録は、そのまま残り、時期の文字から数える',app.run('db.bonds.filter(b=>b.usedA).length')===2&&app.ctx.bondRaceLimit()===1&&app.ctx.countBondRaceUses('c1',6)===2&&app.ctx.bondListText().includes('使用済み（2/5回）'));
  check('古い記録：1レースの上限に達した時期は、申請でも止まる',A('使用します',app).message.includes('1レースの使用上限（1回）')&&R(app,N('ソロステージ','使用します','桜花賞'))[0].bond.pick==='new');
  // 2人用：相手が2人書かれた申請
  const two=[bond('b1','c1','c2','友情'),bond('b2','x9','c1','好敵手')],T=(t,a=make(two,five),c)=>R(a,O('ソロステージ',t),c)[0].bond;
  check('2人用：相手が2人並べて書かれていれば、両方を選ぶ',['ミナミカゼとヒガシノとの絆スキルを使用します','ミナミカゼとの絆スキル（友情/安定型）とヒガシノとの絆スキル（好敵手/安定型）を使用いたします','ミナミカゼ、ヒガシノとの絆スキルを2回使用します','【絆スキル申請】ミナミカゼと\nヒガシノと'].every(t=>names(T(t)).split(',').sort().join()==='b1|A,b2|B'),short(T('【絆スキル申請】ミナミカゼと\nヒガシノと')));
  check('2人用：名前が出てくるだけの人は選ばず、知らせる',(q=T('ミナミカゼとの絆スキルを使用します。ヒガシノさんもよろしくお願いします')).pick===''&&q.hint.includes('2人以上'),short(q));
  check('2人用：1レースの上限が1回なら、2人分は選ばない',(q=T('ミナミカゼとヒガシノとの絆スキルを使用します',make(two,{bondUseLimit:5}))).pick===''&&q.hint.includes('1レースの使用上限は1回'));
  check('2人用：相手が1人で2回と書かれていれば、選ばずに知らせる',(q=T('ミナミカゼとの絆スキルを2回使用します')).pick===''&&q.hint.includes('1人1回'));
  check('2人用：2つ目を表で選べる',names(T('ミナミカゼとの絆スキルを使用します',undefined,{bonds:{1:'b1|A'},bondExtra:{1:{more:['b2|B']}}}))==='b1|A,b2|B');
  app=make(two,five);q=reg(app,O('ソロステージ','ミナミカゼとヒガシノとの絆スキルを使用します'));
  check('2人用：両方が使用済みになり、相手の分は変わらない',q.bondsUsed===2&&q.bondsNew===0&&app.run('[db.bonds[0].usedA,db.bonds[0].usedB,db.bonds[1].usedA,db.bonds[1].usedB].join()')==='true,false,false,true');
  app.run('undo()');
  check('2人用：元に戻す1回で両方戻る',app.ctx.countBondUses('c1')===0&&app.run('db.entries.length')===0);
  app=make([bond('b1','c1','','末脚')],{manageBonds:false});
  check('使用申請：絆スキルを管理しない設定なら何も出さない',R(app,N('ソロステージ','希望'))[0].bond===null);
  app=make([bond('b1','c1','','末脚')],{bondSkillName:'固有の力'});
  check('使用申請：変えた名称の見出しも読む',R(app,O('ソロステージ','【固有の力】使用'))[0].bond.pick==='b1|A');
}

// ---- アプリのレース日程から時期を入れる ----
{
  const make=(camp={},targets=[],turnCount=72)=>{const d=sampleDb();d.campaign={...d.campaign,turnNamePattern:'division',turnNameDivisions:2,turnNameBaseMonth:1,turnCount,streakLimit:99,turnNames:[],turnNameManual:[],targetRaces:targets,appRaceSchedule:true,appRaceStartClass:'junior',...camp};
    const a=appWith(d);a.run('refreshAutomaticTurnNames(false)');return a};
  const R=(a,text,choices={})=>JSON.parse(JSON.stringify(a.ctx.resolveEntryTemplateRows(a.ctx.parseEntryTemplates(text).blocks,choices)));
  const N=race=>`【氏名】ソロステージ\n【希望レース】${race}\n【希望ダイス】\n【アオハル魂】`,O=(race,period='')=>`【出走者】ソロステージ\n【時期】${period}\n【出走レース名】${race}\n【備考】`;
  let a=make(),r;
  const total=a.run("Object.values(APP_RACE_TABLE).flatMap(g=>Object.values(g)).flatMap(n=>n.split('、')).length");
  check('アプリの日程：24の時期がそろい、レース名の重なりが無い',a.run('Object.keys(APP_RACE_TABLE).length')===24&&a.run("new Set(Object.values(APP_RACE_TABLE).flatMap(g=>Object.values(g)).flatMap(n=>n.split('、')).map(appRaceKey)).size")===total,String(total));
  check('アプリの日程：別名の行き先がすべて表にある',a.run('Object.values(APP_RACE_ALIASES).every(n=>!!findAppRace(n)&&findAppRace(n).name===n)')&&a.run('[...APP_RACES.values()].every(Boolean)'));
  const same=(x,y)=>a.run(`(findAppRace(${JSON.stringify(x)})||{}).name`)===y;
  check('アプリの日程：略し方・別名を読む',[['日本ダービー','東京優駿'],['天皇賞・秋','天皇賞（秋）'],['天皇賞(春)','天皇賞（春）'],['ホープフルS','ホープフルステークス'],['ＮＨＫマイルＣ','NHKマイルカップ'],['府中牝馬S','府中ウマ娘ステークス'],['函館2歳S','函館ジュニアステークス'],['有馬記念（GⅠ）','有馬記念'],['京成杯AH','京成杯オータムハンデキャップ'],['京成杯','京成杯'],['マイルCS','マイルチャンピオンシップ'],['BCクラシック','BCクラシック'],['阪神C','阪神カップ']].every(([x,y])=>same(x,y)));
  check('アプリの日程：似ているだけの名前は当てない',['天皇賞','サウジカップ','京成','新潟','香港カップ','S',''].every(x=>a.run(`findAppRace(${JSON.stringify(x)})`)===null));
  // 3年間・ジュニア級の1月始まり：クラシック級の4月前半は 24+7=31
  r=R(a,N('皐月賞'));check('階級で絞る：皐月賞はクラシック級の4月前半に自動で入る',r[0].turn===31&&r[0].appTurn===31&&r[0].problem==='区分を選んでください',short(r));
  r=R(a,N('大阪杯'));check('階級で絞る：大阪杯はシニア級の3月後半',r[0].turn===54,short(r));
  r=R(a,N('ホープフルS'));check('階級で絞る：ホープフルSはジュニア級の12月後半',r[0].turn===24,short(r));
  r=R(a,N('宝塚記念'));check('両方の階級で出られるレースは、2つから選ぶ',r[0].problem==='時期を選んでください'&&r[0].turnOptions.join()==='36,60',short(r));
  r=R(a,N('宝塚記念'),{turns:{1:'60'},types:{1:'対象外レース'}});check('両方の階級：選ぶと登録できる',r[0].turn===60&&r[0].problem==='',short(r));
  r=R(a,N('皐月賞'),{turns:{1:'33'},types:{1:'対象外レース'}});check('自動で入った時期を、表で変えられる',r[0].turn===33&&r[0].problem==='',short(r));
  check('同じ名前のターンに階級が付く',a.run('appTurnTag(turns()[35],turns())')==='クラシック級'&&make({appRaceStartClass:''}).run('appTurnTag(turns()[35],turns())')==='2年目'&&make({appRaceStartClass:'senior'}).run('appTurnTag(turns()[35],turns())')==='シニア級・2年目');
  r=R(make({appRaceStartClass:''}),N('皐月賞'));check('階級を決めない：3年なら3つから選ぶ',r[0].turnOptions.join()==='7,31,55',short(r));
  r=R(make({appRaceStartClass:''},[],24),N('皐月賞'));check('階級を決めない：1年なら自動',r[0].turn===7,short(r));
  r=R(make({turnNameBaseMonth:7},[],60),N('皐月賞'));check('7月始まり：1月に階級が進む',r[0].turn===19&&make({turnNameBaseMonth:7},[],60).run('turns()[18].name')==='4月前半',short(r));
  r=R(make({appRaceStartClass:'senior'}),N('皐月賞'));check('合う階級のターンが無ければ、入れずに知らせる',r[0].turn===0&&r[0].turnHint.includes('クラシック級の4月前半')&&r[0].turnOptions.length===72,short(r));
  r=R(a,N('サウジカップ'));check('日程に無いレースは、今まで通り表で選ぶ',r[0].problem==='時期を選んでください'&&r[0].turnOptions.length===72&&r[0].turnHint.includes('無い'),short(r));
  // 優先順位
  r=R(make({},[{name:'皐月賞',turn:40}]),N('皐月賞'));check('優先：対象レースの開催ターンが、アプリの日程より先',r[0].turn===40&&r[0].autoTurn&&r[0].problem==='',short(r));
  r=R(make({},[{name:'東京優駿',turn:40}]),N('日本ダービー'));check('優先：別名の対象レースも、その開催ターンを使い、候補に出す',r[0].turn===40&&r[0].similarTargets.join()==='東京優駿',short(r));
  r=R(make({appRaceStartClass:'classic'},[],24),O('皐月賞','5月前半'),{types:{1:'対象外レース'}});check('優先：申請に書かれた時期が先',r[0].turn===9&&r[0].problem==='',short(r));
  r=R(a,O('皐月賞'));check('今までの書式でも、時期が空欄なら入る',r[0].turn===31,short(r));
  // 【時期】に「4月前半」とだけ書かれた申請（同じ名前のターンが3年分ある）
  const X={types:{1:'対象外レース'}};
  r=R(a,O('皐月賞','4月前半'),X);check('書かれた時期：クラシック級だけのレースは、クラシック級の年に決まる',r[0].turn===31&&r[0].appTurnNote.includes('階級')&&r[0].problem===''&&!r[0].turnWarn,short(r));
  r=R(a,O('大阪杯','3月後半')+'\n'+O('ホープフルS','12月後半'),{types:{1:'対象外レース',5:'対象外レース'}});check('書かれた時期：シニア級だけ・ジュニア級だけのレースも決まる',r[0].turn===54&&r[1].turn===24,short(r));
  r=R(a,O('宝塚記念','6月後半'));check('書かれた時期：2つの階級で出られるレースは表で選ぶ',r[0].problem==='時期を選んでください'&&r[0].turnOptions.join()==='36,60'&&r[0].otherTurns.join()==='12'&&!r[0].turnWarn,short(r));
  r=R(a,O('宝塚記念','6月後半'),{...X,turns:{1:'12'}});check('書かれた時期：出られない階級の年を選ぶと知らせる（登録はできる）',r[0].turn===12&&r[0].problem===''&&r[0].turnWarn.includes('クラシック級・シニア級の6月後半'),short(r));
  r=R(a,O('皐月賞','5月前半'));check('食い違い：時期が違えば直さず、知らせて選んでもらう',r[0].turn===0&&r[0].turnWarn.includes('クラシック級の4月前半')&&r[0].turnOptions.join()==='9,33,57',short(r));
  r=R(make({appRaceStartClass:'classic'},[],24),O('皐月賞','5月前半'),X);check('食い違い：ターンが1つでも、書かれた時期のまま知らせる',r[0].turn===9&&r[0].problem===''&&r[0].turnWarn.includes('4月前半'),short(r));
  r=R(make({appRaceStartClass:'senior'},[],24),O('皐月賞','4月前半'),X);check('食い違い：階級だけが違うときも知らせる',r[0].turn===7&&r[0].turnWarn.includes('クラシック級'),short(r));
  r=R(make({appRaceStartClass:''}),O('皐月賞','4月前半'));check('書かれた時期：階級を決めていなければ、3つの年から選ぶ',r[0].turnOptions.join()==='7,31,55'&&!r[0].turnWarn,short(r));
  r=R(a,O('サウジカップ','2月後半'),{types:{1:'海外レース'},turns:{1:'52'}});check('書かれた時期：日程に無いレースは、同じ名前のターンから選ぶ',r[0].turnOptions.join()==='4,28,52'&&r[0].turn===52&&r[0].problem===''&&!r[0].turnWarn,short(r));
  r=R(make({},[{name:'皐月賞',turn:57}]),O('皐月賞','5月前半'));check('書かれた時期：独自の日程の対象レースは、その年に決まり、知らせない',r[0].turn===57&&r[0].type==='対象レース'&&r[0].problem===''&&!r[0].turnWarn,short(r));
  r=R(make({},[{name:'皐月賞',turn:31}]),O('皐月賞','5月前半'));check('書かれた時期：対象レースと違えば、今と同じく止める',r[0].problem.includes('の開催です')&&r[0].problem.includes('クラシック級'),short(r));
  r=R(make({appRaceSchedule:false}),O('皐月賞','4月前半'));check('書かれた時期：使わない設定なら、今までと同じ知らせ',r[0].problem==='「4月前半」という名前のターンが複数あります',short(r));
  // オフ・ほかの分け方では、今までと同じ
  for(const [name,camp] of [['オフ',{appRaceSchedule:false}],['項目が無い古いデータ',{appRaceSchedule:undefined}],['1/4分割',{turnNameDivisions:4}],['任意入力',{turnNamePattern:'manual'}]]){
    const off=make(camp);r=R(off,N('皐月賞')+'\n'+O('皐月賞'));
    check(`使わないとき（${name}）は、アプリの日程で補わず、時期を選んでもらう`,off.ctx.appScheduleOn()===false&&r[0].problem==='時期を選んでください'&&r[0].turnOptions.length===72&&!r[0].turnHint&&r[1].problem==='時期を選んでください'&&!r[1].turnHint,short(r));
  }
  check('参考元のURLが、使い方の免責事項に1か所だけある',(html.match(/<a href="https:\/\/xn--gck1f423k\.xn--1bvt37a\.tools/g)||[]).length===1&&/責任を負いません。<br>レース日程[^\n]*xn--gck1f423k/.test(html)&&!html.includes('学年'));
  check('保存データ：初めはオフで、使わない人のデータに項目を足さない',!('appRaceSchedule' in loadApp().run('db.campaign')));
  {const t=make();t.run("applyTemplate({name:'前の版',settings:(({appRaceSchedule,appRaceStartClass,...c})=>c)(JSON.parse(JSON.stringify(db.campaign)))})");
    check('テンプレート：設定が無い前の版のテンプレートを呼び出すと、使わないに戻る',t.run('db.campaign.appRaceSchedule')===undefined&&t.ctx.appScheduleOn()===false);
    t.run("applyTemplate({name:'今の版',settings:{...JSON.parse(JSON.stringify(db.campaign)),appRaceSchedule:true,appRaceStartClass:'classic'}})");
    check('テンプレート：設定もいっしょに呼び出される',t.ctx.appScheduleOn()===true&&t.run('db.campaign.appRaceStartClass')==='classic')}
  a.run("db.campaign.turnNames[30]='2年目 4月前半（春）';db.campaign.turnNames[6]='開幕'");
  check('書き足したターン名称でも読む',R(a,N('皐月賞'))[0].turn===31&&a.run("appTurnHalf('11月前半')")==='11月前半');
  // 表を作るところまで動く
  a.els.get('entryTemplateText').value=N('皐月賞')+'\n'+N('宝塚記念');a.els.get('entryTemplateRead').onclick();
  const box=a.els.get('entryTemplatePreview').innerHTML;
  check('確認の表：自動の印と、階級つきの選択肢が出る',box.includes('自動：アプリの日程から')&&box.includes('6月後半（シニア級）')&&box.includes('アプリではクラシック級・シニア級の6月後半です'));
}

// ---- 区分の名称の変更（campaign.raceTypeNames）と、使わない区分 ----
{
  const KEY='ori-uma-manager-v2';
  const make=(names,extra={})=>loadApp({[KEY]:JSON.stringify({campaign:{name:'試験',streakLimit:9,turnCount:8,turnNames:[1,2,3,4].flatMap(m=>[m+'月前半',m+'月後半']),turnNamePattern:'division',turnNameDivisions:2,turnNameBaseMonth:1,manageOverseasLimit:true,overseasEntryLimit:1,targetRaces:[{name:'大阪杯',turn:6}],overseasRaceNames:['サウジカップ'],...(names?{raceTypeNames:names}:{})},characters:[{id:'c1',name:'ウマ娘A',overseas:true},{id:'c2',name:'ウマ娘B',overseas:false}],entries:[{id:'e1',charId:'c1',turn:6,type:'対象レース',race:'大阪杯',note:'',sourceUrl:'',cancelled:false},{id:'e2',charId:'c1',turn:4,type:'海外レース',race:'サウジカップ',note:'',sourceUrl:'',cancelled:false}],bonds:[],logs:[],...extra})});
  const O=(name,period,race)=>`【出走者】${name}\n【時期】${period}\n【出走レース名】${race}\n【備考】`;
  const R=(a,text,types={})=>JSON.parse(JSON.stringify(a.ctx.resolveEntryTemplateRows(a.ctx.parseEntryTemplates(text).blocks,{types,urls:{}})));
  const saved=a=>JSON.parse(a.store.get(KEY));
  let a=make();
  check('区分の名称：何もしなければ元の3つで、コピーに行を足さない',a.ctx.activeRaceTypes().map(a.ctx.raceTypeName).join()==='対象レース,対象外レース,海外レース'&&!a.ctx.entryListCompactText().includes('区分の名称')&&a.ctx.entryListCompactText().includes('ウマ娘A｜海外レース｜サウジカップ'));
  a.run("setRaceTypeName('海外レース','海外レース')");
  check('区分の名称：元と同じ名称なら保存データに項目を足さない',!('raceTypeNames' in a.run('db.campaign')));
  check('区分の名称：変えられる',a.run("setRaceTypeName('海外レース',' 遠征｜長 ')")===true&&a.ctx.raceTypeName('海外レース')==='遠征 長');
  a.run("setRaceTypeName('海外レース','遠征')");
  check('区分の名称：保存データの区分は元のまま',saved(a).entries[1].type==='海外レース'&&saved(a).campaign.raceTypeNames['海外レース']==='遠征');
  for(const f of ['entryListCompactText','entryListText'])check('区分の名称：コピーに出て、元の区分が分かる行が付く '+f,a.ctx[f]().includes('ウマ娘A｜遠征｜サウジカップ')&&a.ctx[f]().includes('\n区分の名称：遠征（海外レース）\n'),a.ctx[f]());
  check('区分の名称：出走者一覧のコピー',a.ctx.characterListText().includes('遠征の申請：確認済み')&&a.ctx.characterListText().includes('遠征出走：1/1回')&&!a.ctx.characterListText().includes('海外'));
  check('区分の名称：確認の文と働き',a.ctx.entryRuleProblem([],a.run('db.characters[1]'),1,'海外レース','X')==='遠征事前申請の確認が必要です'&&a.ctx.entryRuleProblem(a.run('db.entries'),a.run('db.characters[0]'),1,'海外レース','X')==='遠征は最大1つです');
  a.run("pushEntryRecord('c1',1,'海外レース','X','','')");
  check('区分の名称：これから付くログに出る',saved(a)&&a.run('db.logs[0].body').includes('出走区分：遠征'));
  check('区分の名称：同じ名称は付けられない',a.run("setRaceTypeName('対象外レース','遠 征')")===false&&a.ctx.raceTypeName('対象外レース')==='対象外レース');
  let r=R(make({'海外レース':'遠征'}),O('ウマ娘B','2月前半','サウジカップ'));
  check('区分の名称：申請の読み込みでも同じ区分になる',r[0].type==='海外レース'&&r[0].autoTypeSource==='遠征一覧から',short(r));
  // 使わない区分
  a=make({'海外レース':''});
  check('使わない区分：選択肢に出ず、登録済みは元の名称で残る',a.ctx.activeRaceTypes().join()==='対象レース,対象外レース'&&!a.els.get('entryType').innerHTML.includes('海外')&&!a.els.get('charListSort').innerHTML.includes('海外')&&a.ctx.entryListCompactText().includes('｜海外レース｜サウジカップ')&&!a.ctx.characterListText().includes('海外')&&!a.els.get('charList').innerHTML.includes('海外'));
  r=R(a,O('ウマ娘B','2月前半','サウジカップ')+'\n'+O('ウマ娘B','1月前半','有マ記念'));
  check('使わない区分：当たる申請は黙って別の区分に入れず、選んでもらう',r[0].type===''&&r[0].problem.includes('使わない設定の「海外レース」'),short(r));
  check('使わない区分：残りが1つなら自動で選ぶ',r[1].type==='対象外レース'&&r[1].problem==='',short(r));
  r=R(a,O('ウマ娘B','2月前半','サウジカップ'),{1:'海外レース'});check('使わない区分：前に選んだ値でも入らない',r[0].type==='',short(r));
  r=R(a,O('ウマ娘B','2月前半','サウジカップ'),{1:'対象外レース'});check('使わない区分：選べば登録できる',r[0].type==='対象外レース'&&r[0].problem==='',short(r));
  a.run("setRaceTypeName('海外レース','海外レース')");
  check('使わない区分：名称を入れ直すと元に戻る',a.ctx.activeRaceTypes().length===3&&!('raceTypeNames' in a.run('db.campaign'))&&a.run('db.characters[0].overseas')===true&&a.ctx.overseasRaceNames().length===1);
  a=make({'対象レース':''});
  r=R(a,O('ウマ娘B','3月後半','大阪杯'));check('対象レースを使わない：登録してある対象レースに当たる申請は選んでもらう',r[0].type===''&&r[0].problem.includes('使わない設定の「対象レース」'),short(r));
  check('対象レースを使わない：対象レースの登録は残る',a.ctx.getTargets().length===1);
  a.run('db.campaign.targetRaces[0].turn=2');
  check('対象レースを使わない：日程の点検に出さない',a.ctx.checkEntryScheduleIssues().length===0);
  a=make({'対象外レース':'','海外レース':''});
  r=R(a,O('ウマ娘B','3月後半','大阪杯')+'\n'+O('ウマ娘B','1月前半','有マ記念'));
  check('対象レースだけを使う：登録に無いレースは登録しない行になる',r[0].problem===''&&r[0].type==='対象レース'&&r[1].problem==='対象レースに登録されていないレースです'&&r[1].typeOptional,short(r));
  check('3つとも空にはできない',a.run("setRaceTypeName('対象レース','')")===false&&a.ctx.activeRaceTypes().join()==='対象レース');
  check('壊れたデータ（3つとも空・文字でない）は元の3つ',make({'対象レース':'','対象外レース':'','海外レース':''}).ctx.activeRaceTypes().length===3&&make({'対象レース':5}).ctx.raceTypeName('対象レース')==='対象レース'&&make('x').ctx.activeRaceTypes().length===3);
  const opt=n=>make(n).els.get('raceOptionsNow').textContent;
  check('オプション：閉じたままでも、件数と変えた名称が見出しに出る',opt()==='（海外レース名の一覧：1件／回数に数えないレース／区分の名称）'&&opt({'海外レース':'遠征'})==='（遠征のレース名の一覧：1件／回数に数えないレース／区分の名称：対象レース・対象外レース・遠征）'&&opt({'海外レース':''})==='（回数に数えないレース／区分の名称：対象レース・対象外レース）',opt());
  a=make({'海外レース':'遠征'});a.ctx.applyTemplate({name:'古い',settings:{targetRaces:[],noTurnDates:[],turnCount:8,preDays:0}});
  check('テンプレート：名称の無い古いテンプレートは元の3つ',a.ctx.raceTypeName('海外レース')==='海外レース');
  a.ctx.applyTemplate({name:'新しい',settings:{targetRaces:[],noTurnDates:[],turnCount:8,preDays:0,raceTypeNames:{'対象レース':'重賞'}}});
  check('テンプレート：名称もいっしょに呼び出される',a.ctx.raceTypeName('対象レース')==='重賞');
}

// ---- 保存ボタンの整理（点検のボタンは1つだけ。入力は自動保存） ----
{
  check('画面：「日程を点検する」は1つだけで、各設定の下に保存ボタンが無い',(html.match(/>日程を点検する<\/button>/g)||[]).length===1&&!html.includes('sectionSave'));
  check('画面：無くなったボタンや前のタブの名前が残っていない',!/キャンペーン設定を保存」|「設定を保存」|スケジュールを保存|保存・復元|「JSONを書き出す」/.test(html));
  check('画面：書き出しのボタンに「JSONファイルに保存」の言葉がある（何のファイルか見分けるため）',/id="exportJson">プロジェクト全体をJSONファイルに保存</.test(html));
}

// ---- 縦長にしない折りたたみ（年ごと・ターンごと） ----
{
  const make=(n,c={},entries=[])=>{const d=sampleDb();Object.assign(d.campaign,{turnCount:n,turnNamePattern:'division',turnNameDivisions:2,turnNameBaseMonth:1,turnNames:[],turnNameManual:[],targetRaces:[]},c);d.entries=entries;const a=appWith(d);a.run('refreshAutomaticTurnNames(false);render()');return a};
  const ent=n=>Array.from({length:n},(_,i)=>({id:'e'+i,charId:'c1',type:'対象外レース',race:'レース'+(i+1),turn:i+1,note:''}));
  const count=(s,x)=>s.split(x).length-1,sched=a=>a.els.get('schedule').innerHTML,list=a=>a.els.get('entryList').innerHTML,titles=a=>a.run('turnGroups().map(g=>g.title+g.turns.length).join()');
  let a=make(12,{},ent(12));
  check('折りたたみ：12ターンまでは日程も出走予定も折りたたまない',!sched(a).includes('<details')&&!list(a).includes('<details')&&count(sched(a),'id="turnName_')===12);
  a=make(72,{},ent(72));
  check('折りたたみ：72ターンは3年分に分かれ、閉じていても72個の欄がある',titles(a)==='1年目24,2年目24,3年目24'&&count(sched(a),'<details')===3&&count(sched(a),'id="turnName_')===72&&!/<details[^>]* open/.test(sched(a)));
  check('折りたたみ：出走予定は72件とも入り、いちばん後ろのターンと年だけ開く',count(list(a),'class="entry-row"')===72&&(list(a).match(/data-fold="[^"]+" open/g)||[]).join()==='data-fold="y2" open,data-fold="t72" open',(list(a).match(/data-fold="[^"]+" open/g)||[]).join());
  a.run("foldOpen.y0=true;foldOpen.t72=false;render()");
  check('折りたたみ：描き直しても、開け閉めした所がそのまま',/data-fold="y0" open/.test(list(a))&&!/data-fold="t72" open/.test(list(a)));
  check('折りたたみ：テキストコピーには全部入る',count(a.ctx.entryListCompactText(),'レース')>=72);
  a.run('db.campaign.turnCount=36;render()');
  check('折りたたみ：ターン数を減らしたあとの出走予定も隠れない',count(list(a),'class="entry-row"')===72&&/今の日程に無いターン/.test(list(a)));
  check('折りたたみ：10件までなら折りたたまない',!list(make(72,{},ent(10))).includes('<details')&&list(make(72,{},ent(11))).includes('<details'));
  check('折りたたみ：4月始まりは1月で次の年になる',titles(make(48,{turnNameBaseMonth:4}))==='1年目18,2年目24,3年目6');
  check('折りたたみ：ほかの分け方（週・第5週つき）でも年で分かれる',titles(make(98,{turnNameDivisions:4,turnNameFifthWeeks:[3]}))==='1年目49,2年目49'&&titles(make(24,{turnNameDivisions:1}))==='1年目12,2年目12');
  check('折りたたみ：月の無い名称は12ターンごと',titles(make(30,{turnNamePattern:'manual'}))==='第1～12ターン12,第13～24ターン12,第25～30ターン6');
  check('折りたたみ：アプリの日程を使うときは階級も出る',titles(make(48,{appRaceSchedule:true,appRaceStartClass:'junior'}))==='1年目（ジュニア級）24,2年目（クラシック級）24');
  a=make(20,{},ent(20).map(e=>({...e,race:'<b>x</b>'})));
  check('折りたたみ：見出しに記号がそのままの文字で出る',!list(a).includes('<b>x</b>')&&list(a).includes('&lt;b&gt;x'));
}

// ---- 別のタブとの上書き防止 ----
{
  const KEY='ori-uma-manager-v2',a=appWith(sampleDb()),other=(...logs)=>{const d=JSON.parse(a.run('JSON.stringify(db)'));d.logs=logs.map(body=>({date:'2027-01-01',category:'運営メモ',body}));a.store.set(KEY,JSON.stringify(d))};
  const stored=()=>JSON.parse(a.store.get(KEY)).logs.map(l=>l.body).join(),add=t=>a.run(`db.logs.push({date:'2027-01-01',category:'運営メモ',body:'${t}'});save()`);
  let asked=0,answer=false;a.ctx.confirm=()=>{asked++;return answer};
  check('別のタブ：1つのタブで使う間は、聞かずに保存する',add('1')===true&&add('2')===true&&stored()==='1,2'&&asked===0);
  a.store.set(KEY,JSON.stringify(JSON.parse(a.store.get(KEY)),null,1));
  check('別のタブ：書き方が違うだけで中身が同じなら、聞かずに保存する',add('3')===true&&asked===0);
  other('別');
  check('別のタブ：変更されていたら保存を止めて聞く（キャンセルなら読み込まない）',add('4')===false&&stored()==='別'&&asked===1&&a.run('db.logs.length')===4);
  a.run('otherTabAskedAt=0');answer=true;
  check('別のタブ：OKで最新の記録を読み込み、「元に戻す」で古い内容に戻らない',add('5')===false&&a.run('db.logs.map(l=>l.body).join()')==='別'&&a.run('undoStack.length')===0);
  check('別のタブ：読み込んだあとは保存でき、別のタブの記録も残る',add('6')===true&&stored()==='別,6');
  other('別2');a.run('otherTabAskedAt=0;undo()');
  check('別のタブ：「元に戻す」でも上書きしない',stored()==='別2'&&a.run('db.logs[0].body')==='別2');
  a.store.delete(KEY);
  check('別のタブ：保存データが消されていたら、この画面の内容を保存する',add('7')===true&&stored()==='別2,7');
}

// ---- 件数が多い画像を分ける ----
{
  const a=appWith(sampleDb());
  const shape=(hs,max)=>JSON.stringify(a.run(`splitImagePages(${JSON.stringify(hs.map(height=>({height})))},${max}).map(p=>p.map(b=>b.height))`));
  check('画像を分ける：収まれば1枚、超えたら次の画像へ',shape([4,4],8)==='[[4,4]]'&&shape([4,4,1],8)==='[[4,4],[1]]'&&shape([],8)==='[[]]'&&shape([9,1],8)==='[[9],[1]]');
  const draw=n=>{
    const texts=[];let over=0,shown=null;
    const canvas={getContext:()=>({measureText:t=>({width:String(t).length*23}),fillRect(){},fillText(t,x,y){texts.push(t);if(y>canvas.height-20)over++}}),toDataURL:()=>'data:image/png;base64,AA==',width:0,height:0};
    a.ctx.document.createElement=()=>canvas;a.ctx.showStatusImagePreview=images=>{shown=images.length};
    a.run(`db.entries=Array.from({length:${n}},(_,i)=>({id:'e'+i,charId:'c1',turn:i%8+1,type:'対象外レース',race:'仮レース'+i+'番',note:'',sourceUrl:'',cancelled:false}));exportStatusImage('entries')`);
    return {pages:shown,over,all:Array.from({length:n},(_,i)=>texts.filter(t=>t.endsWith(`仮レース${i}番`)).length).every(c=>c===1)};
  };
  const few=draw(50),many=draw(300);
  check('画像を分ける：50件は1枚で、下が切れない',few.pages===1&&few.over===0&&few.all,short(few));
  check('画像を分ける：300件は複数枚になり、全件が1回ずつ入る',many.pages>1&&many.over===0&&many.all,short(many));
}

// ---- 開催済みの出走予定を出力に入れない ----
{
  const KEY='ori-uma-manager-v2',d=sampleDb(),e=(id,turn,x={})=>({id,charId:'c1',turn,type:'対象外レース',race:'レース'+id,note:'',sourceUrl:'',cancelled:false,...x});
  d.entries=[e('A',1),e('B',2,{cancelled:true}),e('C',3),e('D',9)]; // D はターン数を減らして日程の外になった予定
  const a=appWith(d),$=id=>a.ctx.document.getElementById(id),compact=()=>a.ctx.entryListCompactText(),detail=()=>a.ctx.entryListText(),has=(t,ids)=>['A','B','C','D'].filter(x=>t.includes('レース'+x)).join('')===ids;
  const pick=(id,on)=>{$(id).checked=on;$(id).onchange()},choose=v=>$('finishedTurn').onchange({target:{value:v}});
  const image=()=>{const texts=[],canvas={getContext:()=>({measureText:()=>({width:1}),fillRect(){},fillText(t){texts.push(t)}}),toDataURL:()=>'data:image/png;base64,AA=='};a.ctx.document.createElement=()=>canvas;a.ctx.showStatusImagePreview=()=>{};a.ctx.exportStatusImage('entries');return texts.join('\n')};
  const before=[compact(),detail()];
  check('開催済み：はじめはオフで、全部が出力される',has(before[0],'ABCD')&&has(before[1],'ABCD')&&has(image(),'ABCD')&&!before.join().includes('省略')&&$('finishedOutBox').style.display==='none');
  pick('finishedOutCopy',true);
  check('開催済み：日付が無く、ターンも選んでいなければ、何も外さずに知らせる',compact()===before[0]&&detail()===before[1]&&$('finishedOutNote').textContent.includes('自動では決められません')&&$('finishedOutBox').style.display==='');
  choose('2');
  check('開催済み：選んだターンまでを2種類のコピーから外し、省いた件数を書く（取消済み・日程の外も正しく扱う）',[compact(),detail()].every(t=>has(t,'CD')&&t.includes('省略：開催済み（1月後半まで）の2件')),compact());
  check('開催済み：画像のチェックは別で、画面の一覧と保存データは変わらない',has(image(),'ABCD')&&has($('entryList').innerHTML,'ABCD')&&JSON.parse(a.store.get(KEY)).entries.length===4);
  pick('finishedOutImage',true);
  check('開催済み：画像からも外れ、省いた件数が出る',has(image(),'CD')&&image().includes('省略：開催済み（1月後半まで）の2件')&&image().includes('表示件数：2件'),image());
  check('開催済み：手で選んだターンはテンプレートに入らない',a.run('db.campaign.finishedTurn')===2&&!('finishedTurn' in a.run('templateSettings()')));
  choose('');
  check('開催済み：自動に戻すと項目が消える',!('finishedTurn' in JSON.parse(a.store.get(KEY)).campaign)&&compact()===before[0]);
  // 日程から自動：昨日で終わったターンは外し、今日が最終日のターンは残す
  const day=n=>{const x=new Date();x.setDate(x.getDate()+n);return a.run(`(d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'))(new Date(${x.getTime()}))`)};
  a.run(`db.campaign.daysPerTurn=2;db.campaign.startDate='${day(-5)}'`);
  check('開催済み：日程から自動で決まり、今日が最終日のターンは残る',a.run('autoFinishedTurn()')===2&&a.run('turns()[2].endDate===localToday()')&&has(compact(),'CD'),short(a.run('turns()')));
  a.run(`db.campaign.startDate='${day(-4)}'`);
  check('開催済み：まだ途中のターンは残る',a.run('autoFinishedTurn()')===2&&has(compact(),'CD'));
  choose('1');
  check('開催済み：手で選んだターンが、日程より優先される',has(compact(),'BCD'));
  a.run('db.entries=db.entries.slice(0,1)');
  check('開催済み：全部が開催済みなら、空のままにせず知らせる',[compact(),detail(),image()].every(t=>t.includes('これから開催する出走予定はありません。')&&t.includes('の1件')));
  const broken=loadApp({'ori-uma-manager-finished-output-v1':'{'});
  check('開催済み：保存した選択が壊れていても、オフとして動く',short(broken.run('finishedOutput()'))===short({copy:false,image:false}));
}

// ---- 出走回数に数えないレース ----
{
  const E=(id,turn,race,type='対象外レース')=>({id,charId:'c1',turn,type,race,cancelled:false});
  const make=(names,entries,extra={})=>{const d=sampleDb();if(names)d.campaign.uncountedRaceNames=names;Object.assign(d.campaign,extra);d.entries=entries;return appWith(d)};
  const P=(a,turn,race,type='対象外レース',char='c1')=>a.run(`entryRuleProblem(db.entries,db.characters.find(c=>c.id==='${char}'),${turn},'${type}','${race}')`);
  const two=[E('1',1,'A'),E('2',2,'B')];
  let a=make(null,two);
  check('数えない：設定が無ければ今まで通り止まる',P(a,2,'チーム戦')==='同じターンに登録済みです'&&P(a,3,'チーム戦')==='連続出走上限を超えます'&&!('uncountedRaceNames' in a.run('db.campaign')));
  check('数えない：配列でない設定は空として扱う',P(make('x',two),2,'チーム戦')==='同じターンに登録済みです');
  a=make(['チーム戦　第1戦'],two);
  check('数えない：同じターン・連続出走で止まらない（空白と全角半角の違いは同じ）',P(a,2,'チーム戦第１戦')===''&&P(a,3,'チーム戦 第1戦')==='');
  check('数えない：名前が違うレースは数える',P(a,3,'チーム戦 第2戦')==='連続出走上限を超えます');
  a=make(['チーム戦'],[E('1',1,'A'),E('2',2,'チーム戦'),E('3',3,'B')]);
  check('数えない：登録済みのチーム戦と同じターンに個人のレースを足せる・同じレースは二重に登録できない',P(a,2,'チーム戦')==='同じターンに登録済みです'&&P(a,4,'C')==='');
  check('数えない：間のチーム戦は連続出走をつながない（個人のレースで埋めると数える）',P(a,2,'C')==='連続出走上限を超えます');
  check('数えない：一覧の表示',a.run('streakStatus(db.entries[1])')==='出走回数に数えないレース'&&a.run('streakStatus(db.entries[2])')==='連続出走 1回：次ターン出走可能');
  a=make(['チーム戦'],[E('1',1,'A','海外レース'),E('2',3,'チーム戦','海外レース')],{overseasEntryLimit:2});
  check('数えない：海外レースの上限と回数に入らない',P(a,5,'B','海外レース')===''&&a.run("countedOverseas('c1')")===1);
  check('数えない：海外の事前申請の確認は残る',P(a,5,'チーム戦','海外レース','c2')==='海外レース事前申請の確認が必要です');
  // 日程の点検
  a=make(['チーム戦'],[...two,E('3',2,'チーム戦'),E('4',3,'チーム戦')]);
  check('数えない：日程の点検で知らせない',a.run('checkEntryScheduleIssues().length')===0,short(a.run('checkEntryScheduleIssues()')));
  a.run('delete db.campaign.uncountedRaceNames');
  check('数えない：一覧から消すと、点検で知らせる',a.run('checkEntryScheduleIssues().length')===2);
  // 開催ログ
  a=make(['チーム戦'],[E('1',1,'A')]);
  const reached=()=>a.run("db.logs.filter(l=>l.category==='連続出走上限到達').length");
  a.run("pushEntryRecord('c1',2,'対象外レース','チーム戦','','')");
  const n0=reached();a.run("pushEntryRecord('c1',2,'対象外レース','B','','')");
  const n1=reached();a.run("pushEntryRecord('c1',2,'対象外レース','チーム戦2','','')");
  check('数えない：チーム戦では上限到達の記録が付かず、個人のレースで1回だけ付く',n0===0&&n1===1);
  a=make(['チーム戦'],two);a.run("pushEntryRecord('c1',2,'対象外レース','チーム戦','','')");
  check('数えない：上限に届いているターンへチーム戦を足しても、記録は重ならない',reached()===0);
  // 申請の読み込み
  a=make(['チーム戦'],[]);a.ctx.__t=['A','チーム戦','B'].map((r,i)=>`【出走者】ソロステージ\n【時期】${['1月前半','1月前半','1月前半'][i]}\n【出走レース名】${r}\n【備考】`).join('\n');
  const rows=a.run("(()=>{const b=parseEntryTemplates(__t).blocks;return resolveEntryTemplateRows(b,{types:Object.fromEntries(b.map(x=>[x.line,'対象外レース']))}).map(r=>r.problem)})()");
  check('数えない：申請の読み込みでも、チーム戦だけ同じターンに入る',rows[0]===''&&rows[1]===''&&rows[2]==='同じターンに登録済みです',short(rows));
  // 欄の保存
  const box=a.els.get('uncountedRaceNames'),put=v=>{box.value=v;box._on.change({target:box})};
  put(' チーム戦A \n\nチーム戦A\nチーム戦B');
  check('数えない：欄は空行と重なりを除いて保存し、見出しに件数が出る',short(a.run('db.campaign.uncountedRaceNames'))===short(['チーム戦A','チーム戦B'])&&a.els.get('raceOptionsNow').textContent.includes('回数に数えないレース：2件'));
  check('数えない：テンプレートにも入る',a.run('templateSettings().uncountedRaceNames.length')===2);
  put('');
  check('数えない：空にすると項目が消える',!('uncountedRaceNames' in a.run('db.campaign')));
}

// ---- 1ターンあたりの出走上限 ----
{
  const E=(id,turn,race,type='対象外レース')=>({id,charId:'c1',turn,type,race,cancelled:false});
  const make=(perTurn,entries,names)=>{const d=sampleDb();d.campaign.perTurn=perTurn;if(names)d.campaign.uncountedRaceNames=names;d.entries=entries;return appWith(d)};
  const P=(a,turn,race)=>a.run(`entryRuleProblem(db.entries,db.characters.find(c=>c.id==='c1'),${turn},'対象外レース','${race}')`);
  for(const v of [1,0,'x',null])check(`1ターンの上限：${v}は1レースまで（今まで通りの文）`,P(make(v,[E('1',1,'A')]),1,'B')==='同じターンに登録済みです');
  let a=make(2,[E('1',1,'A')]);
  check('1ターンの上限：2なら別のレースをもう1つ・同じレースは不可',P(a,1,'B')===''&&P(a,1,'A')==='同じターンに登録済みです');
  a=make(2,[E('1',1,'A'),E('2',1,'B')],['チーム戦']);
  check('1ターンの上限：3つ目は止まり、数えないレースは足せる',P(a,1,'C')==='1ターンあたりの出走上限（2レース）を超えます'&&P(a,1,'チーム戦')==='');
  check('1ターンの上限：上限内なら点検で知らせない',a.run('checkEntryScheduleIssues().length')===0);
  a.run('db.campaign.perTurn=1');
  check('1ターンの上限：1に戻すと点検で知らせる',a.run('checkEntryScheduleIssues()[0]').endsWith('ターン1に2件（A／B）'));
  // 連続出走はターンで数え、記録は1回だけ
  a=make(2,[E('1',1,'A')]);
  const add=(t,n)=>a.run(`pushEntryRecord('c1',${t},'対象外レース','${n}','','')`),logs=()=>a.run("db.logs.filter(l=>l.category==='連続出走上限到達').map(l=>l.body)");
  add(1,'B');const n0=logs().length;add(2,'C');add(2,'D');
  check('1ターンの上限：連続出走はターンで数え、到達の記録は1回だけで、両方のレース名が載る',n0===0&&logs().length===1&&logs()[0].includes('A・B → ')&&a.run('streakStatus(db.entries[3])').startsWith('連続出走 2回')&&P(a,3,'X')==='連続出走上限を超えます',short(logs()));
  // 申請の読み込み
  a=make(2,[]);a.ctx.__t=['A','B','C'].map(n=>`【出走者】ソロステージ\n【時期】1月前半\n【出走レース名】${n}\n【備考】`).join('\n');
  const rows=a.run("(()=>{const b=parseEntryTemplates(__t).blocks;return resolveEntryTemplateRows(b,{types:Object.fromEntries(b.map(x=>[x.line,'対象外レース']))}).map(r=>r.problem)})()");
  check('1ターンの上限：申請の読み込みも2つまで',rows[0]===''&&rows[1]===''&&rows[2].includes('（2レース）を超えます'),short(rows));
}

// ---- 1レースの使用上限を、レースごとに数える ----
{
  const E=(id,turn,race,type='対象外レース')=>({id,charId:'c1',turn,type,race,cancelled:false});
  const U=(n,turn,memo='',extra={})=>({id:'b'+n,a:'c1',b:'',relation:n===1?'アオハル魂':`アオハル魂（${n}回目）`,type:'型なし',usedA:true,usedTurnA:turn,usedWhenA:'',usedMemoA:memo,...extra});
  const make=(entries,bonds,extra={})=>{const d=sampleDb();Object.assign(d.campaign,{perTurn:2,bondUseLimit:5,bondRaceLimit:2},extra);d.entries=entries;d.bonds=bonds;return appWith(d)};
  const n=(a,race)=>a.run(`countBondRaceUses('c1',1,'${race}')`);
  let a=make([E('1',1,'A')],[U(1,1,'逃げた'),U(2,1,'A')]);
  check('レースごと：1レースだけのターンは今まで通り時期で数え、欄も出ない',n(a,'A')===2&&a.run("bondRaceFields('c1',turns()).length")===0&&a.run("bondUseRaceText(db.bonds[0],'A')")==='');
  a=make([E('1',1,'A'),E('2',1,'B')],[U(1,1,'A'),U(2,1,'',{usedEntryRaceA:'A'}),U(3,1,'メモ')]);
  check('レースごと：記録したレース名とメモで見分け、決められない記録はどちらにも数える',n(a,'A')===3&&n(a,'B')===1,`${n(a,'A')},${n(a,'B')}`);
  check('レースごと：一覧の文字（メモと同じなら出さない・未選択を知らせる）',a.run("bondUseRaceText(db.bonds[0],'A')")===''&&a.run("bondUseRaceText(db.bonds[1],'A')")==='使用したレース：A'&&a.run("bondUseRaceText(db.bonds[2],'A')").includes('未選択'));
  a.run('db.campaign.bondUseLimit=1');
  check('レースごと：全体が1回なら欄も文字も出ない',a.run("bondRaceFields('c1',turns()).length")===0&&a.run("bondUseRaceText(db.bonds[1],'A')")===''&&a.run("bondRaceProblem('c1',turns(),{when:'0'})")===null);
  // 「使用済みにする」画面
  const V=(app,v,rest='')=>app.run(`bondRaceProblem('c1',turns(),${JSON.stringify(v)}${rest})`);
  a=make([E('1',1,'A'),E('2',1,'B')],[U(1,1,'',{usedEntryRaceA:'A'}),U(2,1,'',{usedEntryRaceA:'A'})]);
  const f=a.run("bondRaceFields('c1',turns())");
  check('レースごと：2レース出ている時期だけ欄が出て、必須になる',f.length===1&&f[0].key==='race_0'&&f[0].required&&f[0].show({when:'0'})&&!f[0].show({when:'1'})&&f[0].options.map(o=>o.label).join()==='選択してください,A,B');
  check('レースごと：上限に達したレースだけ止まる',V(a,{when:'0',race_0:'0'}).race_0.includes('「A」では、もう2回')&&V(a,{when:'0',race_0:'1'})===null);
  // どのレースか決まらない古い記録が上限より多くても、編集で1つずつ直せる
  a=make([E('1',1,'A'),E('2',1,'B')],[U(1,1),U(2,1),U(3,1)]);
  check('レースごと：未選択の記録で止まるときは直し方を知らせ、編集では選べる',V(a,{when:'0',race_0:'1'}).race_0.includes('未選択の記録')&&V(a,{when:'0',race_0:'1'},",{b:db.bonds[0],side:'A'},true")===null);
  // 2レース目を足す前に、今のレース名を残す
  a=make([E('1',1,'A')],[U(1,1,'逃げた')]);
  a.run("pushEntryRecord('c1',1,'対象外レース','B','','')");
  check('レースごと：2レース目を登録しても、前の使用は元のレースの分のまま',n(a,'A')===1&&n(a,'B')===0&&a.run('db.bonds[0].usedEntryRaceA')==='A');
  a=make([E('1',1,'A')],[U(1,1)],{bondUseLimit:1});a.run("pushEntryRecord('c1',1,'対象外レース','B','','')");
  check('レースごと：全体が1回のキャンペーンでは、保存データに項目が増えない',!('usedEntryRaceA' in a.run('db.bonds[0]')));
  // 申請の読み込み：同じターンの2レースで、それぞれ2回まで
  a=make([],[]);a.ctx.__t=['A','B'].map(r=>`【氏名】ソロステージ\n【時期】1月前半\n【希望レース】${r}\n【希望ダイス】\n【アオハル魂】2回使用`).join('\n');
  const res=a.run("(()=>{const b=parseEntryTemplates(__t).blocks,rows=resolveEntryTemplateRows(b,{types:Object.fromEntries(b.map(x=>[x.line,'対象外レース']))});return {p:rows.map(r=>[r.problem,r.bond&&r.bond.count,r.bond&&r.bond.message]),r:registerEntryTemplateRows(rows)}})()");
  check('レースごと：申請の読み込みで、レースごとに2回ずつ使える',res.r.bondsUsed===4&&n(a,'A')===2&&n(a,'B')===2&&a.run('db.bonds.map(b=>b.usedEntryRaceA).join()')==='A,A,B,B',short(res));
  // 取り消し・対象レースの改名
  a.run("resetBondUse(db.bonds[3].id,'A')");
  check('レースごと：使用を取り消すと、レース名も消える',!('usedEntryRaceA' in a.run('db.bonds[3]'))&&n(a,'B')===1);
}

// ---- 使い方の「まずはこの3つだけ」 ----
{
  const at=html.indexOf('id="quickStart"'),box=html.slice(at,html.indexOf('</ol>',at));
  check('使い方：「まずはこの3つだけ」に手順が3つある',at>0&&(box.match(/<li>/g)||[]).length===3);
  check('使い方：画像が3枚とも、ファイルの中に埋め込まれている',(box.match(/<img alt="[^"]+" width="\d+" height="\d+" src="data:image\/webp;base64,[A-Za-z0-9+/]+=*">/g)||[]).length===3);
}

// ---- 時期が無い・読めない・レース名と逆の申請 ----
{
  const d=sampleDb();d.campaign.turnNames=['6月第1週','6月第2週','6月第3週','6月第4週','7月第1週','7月第2週','7月第3週','7月第4週'];
  d.campaign.targetRaces=[{name:'しらさぎステークス',turn:3},{name:'函館記念',turn:5}];d.campaign.overseasRaceNames=['海外の試しレース'];
  const app=appWith(d),run=(text,choices={})=>JSON.parse(JSON.stringify(app.ctx.resolveEntryTemplateRows(app.ctx.parseEntryTemplates(text).blocks,{types:{},urls:{},turns:{},...choices})));
  const T=(period,race,name='ソロステージ')=>`【出走者】${name}\n${period===null?'':`【時期】${period}\n`}【出走レース名】${race}\n【備考】`;
  for(const p of ['6月3週','６月３週','6月第3週']){const r=run(T(p,'しらさぎステークス'))[0];check(`時期：「${p}」を6月第3週として読む`,r.turn===3&&r.period==='6月第3週'&&r.problem===''&&!r.periodNotice&&!r.autoTurn,short(r))}
  for(const p of [null,'']){const r=run(T(p,'函館記念'))[0];check(`時期：${p===null?'行が無い':'空欄'}なら対象レースの開催ターンが入る`,r.turn===5&&r.autoTurn&&r.period==='7月第1週'&&r.type==='対象レース'&&r.problem===''&&!r.periodNotice,short(r))}
  let r=run(T('7月初め','函館記念'))[0];check('時期：読めない書き方は、対象レースの開催ターンを入れて知らせる',r.turn===5&&r.problem===''&&r.periodNotice.includes('「7月初め」')&&r.periodNotice.includes('「7月第1週」'),short(r));
  r=run(T('9月第1週','函館記念'))[0];check('時期：月が違えば、補わずに止める',r.problem==='ターン名称に「9月第1週」がありません',short(r));
  r=run(T('6月2週','しらさぎステークス'))[0];check('時期：読めて日程と違えば、今まで通り止める',r.problem.includes('の開催です'),short(r));
  r=run(T(null,'海外の試しレース'))[0];check('時期：対象レースでなければ、表で選んでもらう',r.problem==='時期を選んでください'&&r.turnOptions.length===8,short(r));
  r=run(T(null,'海外の試しレース'),{turns:{1:'8'}})[0];check('時期：選ぶと、区分も自動で入り登録できる',r.turn===8&&r.type==='海外レース'&&r.problem==='',short(r));
  r=run(T(null,'函館記念')+'\n'+T('7月第1週','有マ記念'),{types:{4:'対象外レース'}});check('時期：補った時期でも、同じターンの重なりを止める',r[1].problem==='同じターンに登録済みです',short(r));
  r=run(T('しらさぎステークス','6月3週'))[0];check('逆：黙って直さず、入れ替えを案内する',r.canSwap&&r.problem.includes('逆')&&r.turn===0,short(r));
  r=run(T('','6月第3週'))[0];check('逆：レース名の欄に時期だけがあるときは、入れ替えを出さない',!r.canSwap&&r.problem==='レース名の欄に時期が書かれています',short(r));
  r=run(T('6月第3週','7月第1週'),{types:{1:'対象外レース'}})[0];check('逆：時期が読めるときは、入れ替えを出さない',!r.canSwap&&r.turn===3,short(r));
  // 1人が何レース分も続けて申請する形（名前に空白、備考は空欄、間に空行）
  {
    const d2=sampleDb();d2.campaign.turnNames=['7月第1週','7月第2週','7月第3週','7月第4週','8月第1週','8月第2週','8月第3週','9月第1週'];d2.campaign.targetRaces=[{name:'試しのカップ杯',turn:2},{name:'函館記念',turn:3}];d2.campaign.overseasRaceNames=['海外の試しレース'];d2.characters.push({id:'c9',name:'Uma Musume A',url:'',overseas:true});
    const four=['7月第2週|試しのC','7月第3週|函館記念','8月第2週|海外の試しレース','9月第1週|函館特別'].map(x=>T(...x.split('|'),'Uma Musume A')).join('\n\n'),go=(db0,text,ch={})=>{const a=appWith(db0);return {a,r:JSON.parse(JSON.stringify(a.ctx.resolveEntryTemplateRows(a.ctx.parseEntryTemplates(text).blocks,{types:{},urls:{},turns:{},...ch})))}};
    let x=go(d2,four,{types:{1:'対象レース|試しのカップ杯',16:'対象外レース'}}).r;
    check('続けて申請：1人の4レースが、混ざらずに別々の予定になる',x.length===4&&x.every(q=>q.charId==='c9'&&q.note===''&&q.problem==='')&&x.map(q=>q.turn).join()==='2,3,6,8'&&x[0].race==='試しのカップ杯'&&x[2].type==='海外レース',short(x));
    x=go(d2,four).r;check('続けて申請：はっきり決まらない略し方は、対象レースの候補を出して選んでもらう',x[0].similarTargets.join()==='試しのカップ杯'&&x[0].type==='',short(x[0]));
    x=go(d2,T(null,'試しのC','Uma Musume A')).r;check('続けて申請：時期が無く略した名前なら、勝手に補わず時期を選んでもらう',x[0].problem==='時期を選んでください',short(x[0]));
    const no=structuredClone(d2);no.characters=no.characters.filter(c=>c.id!=='c9');const a=appWith(no),e2=id=>a.ctx.document.getElementById(id);e2('entryTemplateText').value=four;e2('entryTemplateRead').onclick();
    check('続けて申請：未登録の人の登録ボタンは1つだけ',(e2('entryTemplatePreview').innerHTML.match(/data-template-addchar=/g)||[]).length===1);
    e2('entryTemplatePreview')._on.click({target:{id:'',dataset:{templateAddchar:'1'}}});check('続けて申請：登録しても1人だけ増える',a.run("db.characters.filter(c=>c.name==='Uma Musume A').length")===1&&!e2('entryTemplatePreview').innerHTML.includes('data-template-addchar'));
    const st=T('7月第1週','函館特別','Uma Musume A')+'\n\n'+four;x=go(d2,st,{types:{1:'対象外レース',6:'対象レース|試しのカップ杯',21:'対象外レース'}}).r;
    check('続けて申請：連続出走の上限（2）を、続けて貼っても3つ目で止める',x[2].problem==='連続出走上限を超えます'&&x[1].problem==='',short(x.map(q=>q.problem)));
    const ov=structuredClone(d2);ov.campaign.overseasEntryLimit=1;x=go(ov,T('7月第1週','海外の試しレース','Uma Musume A')+'\n\n'+T('8月第2週','海外の試しレース','Uma Musume A')).r;
    check('続けて申請：海外レースの上限も、続けて貼っても止める',x[0].problem===''&&x[1].problem.includes('最大1つ'),short(x.map(q=>q.problem)));
  }
  // 略したレース名を、登録してある名前として読む
  {
    const mk=(camp)=>{const q=structuredClone(d);Object.assign(q.campaign,{targetRaces:[],overseasRaceNames:[]},camp);return appWith(q)},go=(a,text,ch={})=>JSON.parse(JSON.stringify(a.ctx.resolveEntryTemplateRows(a.ctx.parseEntryTemplates(text).blocks,{types:{},urls:{},turns:{},...ch})));
    let a=mk({targetRaces:[{name:'ジュライカップ',turn:6}]});
    for(const n of ['ジュライC','ジュライＣ','ジュライc']){const x=go(a,T('7月第2週',n))[0];check(`略した名前：「${n}」を対象レースの正式な名前で読む`,x.race==='ジュライカップ'&&x.type==='対象レース'&&x.raceWritten===n&&x.problem==='',short(x))}
    let x=go(a,T(null,'ジュライC'))[0];check('略した名前：時期が無くても、対象レースの開催ターンが入る',x.turn===6&&x.problem==='',short(x));
    x=go(a,T('7月第4週','ジュライC'))[0];check('略した名前：書かれた時期が日程と違えば、正式な名前と同じく止める',x.problem.includes('の開催です'),short(x));
    a=mk({overseasRaceNames:['ジュライカップ'],overseasEntryLimit:1});x=go(a,T('7月第2週','ジュライC')+'\n'+T('7月第4週','ジュライカップ'));check('略した名前：海外レース名の一覧でも読み、上限も数える',x[0].type==='海外レース'&&x[0].race==='ジュライカップ'&&x[0].problem===''&&x[1].problem.includes('最大1つ'),short(x));
    a=mk({uncountedRaceNames:['チームカップ']});x=go(a,T('7月第1週','有マ記念')+'\n'+T('7月第1週','チームC'),{types:{1:'対象外レース',5:'対象外レース'}});check('略した名前：出走回数に数えないレースとして扱う',x[1].race==='チームカップ'&&x[1].problem==='',short(x));
    for(const [n,f] of [['試しS','試しステークス'],['試しT','試しトロフィー'],['試しH','試しハンデキャップ'],['試しHC','試しハンデキャップ']])check(`略した名前：「${n}」`,go(mk({targetRaces:[{name:f,turn:6}]}),T('7月第2週',n))[0].race===f);
    a=mk({targetRaces:[{name:'ジュライカップ',turn:6}],overseasRaceNames:['ジュライC']});x=go(a,T('7月第2週','ジュライC'))[0];check('略した名前：書かれた通りの名前が登録されていれば、読み替えない',x.race==='ジュライC'&&x.type==='海外レース'&&!x.raceWritten,short(x));
    a=mk({targetRaces:[{name:'東京スプリント',turn:6}]});x=go(a,T('7月第2週','東京S'))[0];check('略した名前：登録に無い読み方なら、読み替えずに表で選ぶ',x.race==='東京S'&&!x.raceWritten&&x.problem==='区分を選んでください',short(x));
    check('略した名前：1文字だけの名前は読み替えない',go(a,T('7月第2週','C'))[0].raceWritten==='');
    a=mk({overseasRaceNames:['ジュライカップ']});const e3=id=>a.ctx.document.getElementById(id);e3('entryTemplateText').value=T('7月第2週','ジュライC');e3('entryTemplateRead').onclick();
    check('略した名前：確認の表に、申請での書き方が出る',e3('entryTemplatePreview').innerHTML.includes('申請では「ジュライC」'));
    e3('entryTemplatePreview')._on.click({target:{id:'entryTemplateRegister',dataset:{}}});check('略した名前：正式な名前で登録され、コピーにも出る',a.run('db.entries[0].race')==='ジュライカップ',short(a.run('db.entries')));
  }
  // 画面のボタンと登録まで
  const el=id=>app.ctx.document.getElementById(id);el('entryTemplateText').value=T('しらさぎステークス','6月3週');el('entryTemplateRead').onclick();
  check('逆：確認の表にボタンが出る',el('entryTemplatePreview').innerHTML.includes('data-template-swap="1"'));
  el('entryTemplatePreview')._on.click({target:{id:'',dataset:{templateSwap:'1'}}});
  check('逆：押すと入れ替わって登録できる',!el('entryTemplatePreview').innerHTML.includes('data-template-swap')&&el('entryTemplatePreview').innerHTML.includes('登録できます'));
  el('entryTemplatePreview')._on.click({target:{id:'entryTemplateRegister',dataset:{}}});
  check('逆：登録された時期とレース名が正しい',app.run('db.entries.length')===1&&app.run('db.entries[0].turn')===3&&app.run('db.entries[0].race')==='しらさぎステークス',short(app.run('db.entries')));
}

// ---- 【氏名】の書式で、「この力の名称」に付けた名前の見出しと、知らない見出しを読む ----
{
  const mk=(name,camp={})=>{const d=sampleDb();Object.assign(d.campaign,{bondSkillName:name},camp);return appWith(d)};
  const go=(a,rest)=>JSON.parse(JSON.stringify(a.ctx.resolveEntryTemplateRows(a.ctx.parseEntryTemplates('【氏名】ソロステージ\n【希望レース】しらさぎステークス\n'+rest).blocks,{types:{},urls:{},turns:{}})));
  let x=go(mk('覚醒の力'),'【希望ダイス】3\n【覚醒の力】末脚')[0];
  check('力の名称：付けた名前の見出しを使用申請として読む',x.note==='【希望ダイス】3\n【覚醒の力】末脚'&&x.bond?.level==='yes'&&x.bond.plan[0]?.name==='末脚'&&x.problem==='',short(x));
  x=go(mk('覚醒の力'),'【覚醒の力】\n末脚\n【希望ダイス】3')[0];check('力の名称：次の行に書かれた内容・見出しの順が違うときも読む',x.bond?.plan[0]?.name==='末脚'&&x.note.includes('【希望ダイス】3'),short(x));
  for(const v of ['','なし','（オート燃焼が必要な場合のみ）']){x=go(mk('覚醒の力'),'【覚醒の力】'+v)[0];check(`力の名称：「${v}」は使用申請にしない`,x.bond===null,short(x))}
  for(const n of ['覚醒の力','']){x=go(mk(n),'【アオハル魂】末脚')[0];check(`力の名称（${n||'空欄'}）：【アオハル魂】は今まで通り読む`,x.note==='【アオハル魂】末脚'&&x.bond?.plan[0]?.name==='末脚',short(x))}
  x=go(mk(''),'【絆スキル】ミナミカゼとの絆')[0];check('力の名称：「絆スキル」の見出しは2人用のまま（勝手に1人用で登録しない）',x.bond!==null&&x.bond.plan.length===0,short(x));
  x=go(mk('覚醒の力',{manageBonds:false}),'【覚醒の力】末脚')[0];check('力の名称：管理しない設定なら、備考に残すだけ',x.bond===null&&x.note==='【覚醒の力】末脚',short(x));
  x=go(mk(''),'【意気込み】がんばります\n応援よろしく\n【メモ】\n【氏名】ミナミカゼ\n【希望レース】しらさぎステークス');
  check('知らない見出し：捨てずに備考へ残し、空欄は入れず、次の人に混ざらない',x.length===2&&x[0].note==='【意気込み】がんばります\n応援よろしく'&&x[0].bond===null&&x[1].note==='',short(x));
  const go2=(a,rest)=>JSON.parse(JSON.stringify(a.ctx.resolveEntryTemplateRows(a.ctx.parseEntryTemplates('【出走者】ソロステージ\n【時期】3月前半\n【出走レース名】しらさぎステークス\n'+rest).blocks,{types:{},urls:{},turns:{}})));
  x=go2(mk('覚醒の力'),'【覚醒の力】末脚')[0];check('【出走者】の書式：【備考】の行が無くても、力の名称の見出しを読む',x.note==='【覚醒の力】末脚'&&x.bond?.plan[0]?.name==='末脚'&&x.problem==='',short(x));
  x=go2(mk('覚醒の力'),'【意気込み】がんばります\n【備考】よろしく\n【覚醒の力】末脚')[0];check('【出走者】の書式：知らない見出しと備考の両方が残る',x.note==='よろしく\n【覚醒の力】末脚\n【意気込み】がんばります'&&x.bond?.plan.length===1,short(x));
  x=go2(mk(''),'【申請元】https://example.com/1\n【メモ】\n【備考】')[0];check('【出走者】の書式：空欄の見出しは備考に入れない',x.note===''&&x.sourceUrl==='https://example.com/1',short(x));
  check('説明：書式の見出しに、特定のキャンペーンの力の名前を書かない',!html.slice(0,html.indexOf('<script>')).includes('アオハル魂')&&/【希望ダイス】【<span data-bond-name>絆スキル<\/span>】の形/.test(html));
}

// ---- 2027-01-01 月次点検：同じ名前の対象レースが2つあるときの出走予定の編集 ----
{
  const d=sampleDb();d.campaign.targetRaces=[{name:'有マ記念',turn:2},{name:'有マ記念',turn:6}];
  d.entries=[{id:'e1',charId:'c1',turn:6,type:'対象レース',race:'有マ記念',note:''}];
  const app=appWith(d);
  // 編集画面で何も変えずに「保存」したことにする（画面の代わりに、初めに入っている値をそのまま返す）
  app.ctx.openFormModal=async o=>Object.fromEntries(o.fields.map(f=>[f.key,f.value]));
  await app.run("editEntry('e1')");
  check('点検：同じ名前の対象レースが2つあるとき、出走予定を編集しても別のターンに移らない',app.run('db.entries[0].turn')===6&&app.run('db.entries[0].race')==='有マ記念',short(app.run('db.entries')));
}

// ---- 2027-01-01 月次点検：同じ名前の対象レースが2つあるときの「日程を点検する」 ----
{
  const run=targetRaces=>{
    const d=sampleDb();d.campaign.streakLimit=5;d.campaign.targetRaces=targetRaces;
    d.entries=[{id:'e1',charId:'c1',turn:2,type:'対象レース',race:'有マ記念',note:''},{id:'e2',charId:'c2',turn:6,type:'対象レース',race:'有マ記念',note:''},{id:'e3',charId:'c2',turn:4,type:'対象レース',race:'有マ記念',note:''}];
    const app=appWith(d);app.run('render()');
    const issues=JSON.parse(app.run('JSON.stringify(checkEntryScheduleIssues())'));
    for(const [,el] of app.els)if(typeof el.value==='number')el.value=String(el.value); // 本物の欄は文字で値を返す
    app.ctx.document.getElementById('saveCampaign').onclick();
    return {issues,left:app.run('db.entries.map(e=>e.id).join(",")')};
  };
  let r=run([{name:'有マ記念',turn:2},{name:'有マ記念',turn:6}]);
  check('点検：同じ名前の対象レースが2つあるとき、どちらかのターンに合う出走予定は「日程を点検する」で消さない',r.left==='e1,e2',short(r));
  check('点検：同じ名前の対象レースが2つあるとき、合わない出走予定の注意に両方のターンを書く',r.issues.length===1&&r.issues[0].includes('出走予定ターン4／設定ターン2・6'),short(r));
  r=run([{name:'有マ記念',turn:6}]);
  check('点検：対象レースが1つなら、今まで通りターンの合わない出走予定を消す',r.left==='e2'&&r.issues.length===2&&r.issues[0].includes('設定ターン6'),short(r));
  r=run([]);
  check('点検：対象レースに無いレースの出走予定は、今まで通り消す',r.left===''&&r.issues[0].includes('対象レース未登録'),short(r));
}

console.log(`\n合格 ${pass}件／失敗 ${fail}件`);
process.exitCode=fail?1:0;

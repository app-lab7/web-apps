import { stages } from './model.js?v=project-status';

const stageLabels=new Map(stages.map(([key,label])=>[key,label]));
const suggested={inquiry:'quote',assets:'assets',working:'draft',review:'review',revision:'revision',ready:'publish',live:'none',hold:'none'};
export const MAX_SHARED=500;
const entryCount=entries=>Object.keys(entries).length;
const valid=p=>p && typeof p.id==='string' && p.id.length>0 && typeof p.updatedAt==='string' && stageLabels.has(p.stage);
export function candidates(projects,entries) {
  const seen=new Set();
  return projects.filter(p=>{
    if(!valid(p)||seen.has(p.id)||Object.hasOwn(entries,p.id))return false;
    seen.add(p.id);return true;
  });
}
export function prepareBulk(projects,entries,reviewed,generateAlias=()=> '案件-'+crypto.randomUUID().replaceAll('-','').slice(0,12)){
  const available=new Map(projects.filter(valid).map(p=>[p.id,p]));
  const next=Object.assign(Object.create(null),entries);
  const used=new Set(Object.values(entries).map(e=>e?.alias));
  let added=0;
  for(const [id,version] of reviewed){
    if(Object.hasOwn(next,id))continue;
    const p=available.get(id);
    if(!p||p.updatedAt!==version)throw Error('確認後に案件が更新されました。一覧を読み直して選び直してください。');
    if(entryCount(next)>=MAX_SHARED)throw Error('共有できる案件は500件までです。件数を絞ってください。');
    let alias;
    for(let i=0;i<10;i++){const k=generateAlias();if(/^案件-[0-9a-f]{12}$/.test(k)&&!used.has(k)){alias=k;break;}}
    if(!alias)throw Error('呼び名を割り当てられませんでした。再度お試しください。');
    used.add(alias);next[id]={alias,task:suggested[p.stage]||'none'};
    added++;
  }
  return {entries:next,added};
}
export function mountBulk({listProjects,getEntries,apply,ready}) {
  const by=id=>document.getElementById(id);
  const outer=by('sync-dialog'),dialog=by('bulk-dialog'),list=by('bulk-candidates'),status=by('bulk-status'),send=by('bulk-send'),close=by('bulk-close');
  const all=by('bulk-all'),none=by('bulk-none');
  let rendered=[], busy=false;
  const active=()=>rendered.filter(i=>i.checkbox.checked);
  function update() {
    const n=active().length;
    status.textContent=n+'件を選択中';
    send.disabled=busy || n===0;
  }
  function finish(){
    dialog.close();
    if(!outer.open)outer.showModal();
  }
  by('bulk-open').addEventListener('click',async()=>{
    if(busy)return;
    list.replaceChildren();rendered=[];status.textContent='案件を読み込んでいます。';send.disabled=true;
    if(outer.open)outer.close();
    dialog.showModal();
    try {
      const projects=await listProjects();
      for(const p of candidates(projects,getEntries())){
        const label=document.createElement('label'); label.className='prototype-check';
        const checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.addEventListener('change',update);
        const labelText=document.createElement('span');labelText.textContent=(p.title||'無題の案件')+' ／ '+stageLabels.get(p.stage);
        label.append(checkbox,labelText);list.append(label);
        rendered.push({checkbox,id:p.id,version:p.updatedAt});
      }
      if(rendered.length)update();else status.textContent='未共有の案件はありません。';
    } catch {status.textContent='端末の案件を読み込めませんでした。';}
  });
  all.addEventListener('click',()=>{for(const i of rendered)i.checkbox.checked=true;update();});
  none.addEventListener('click',()=>{for(const i of rendered)i.checkbox.checked=false;update();});
  close.addEventListener('click',()=>{if(!busy)finish();});
  dialog.addEventListener('cancel',e=>{e.preventDefault();if(!busy)finish();});
  send.addEventListener('click',async()=>{
    if(busy||!active().length)return;
    if(!ready()){status.textContent='共有先が未接続です。先に接続してからお試しください。'; return;}
    const reviewed=new Map(active().map(v=>[v.id,v.version]));
    busy=true;
    for(const c of [send,close,all,none,...rendered.map(x=>x.checkbox)])c.disabled=true;
    status.textContent='合意した共有項目だけを送信しています。';
    try {
      const added=await apply(reviewed);
      finish();
      by('sync-status').textContent=added?added+'件を一括共有しました。端末の案件は変更していません。':'選択した案件はすでに共有されています。';
    }catch(error){status.textContent=error.message;}
    finally{
      busy=false;
      for(const c of [send,close,all,none,...rendered.map(x=>x.checkbox)])c.disabled=false;
      rendered.forEach(x=>{if(!dialog.open)x.checkbox.checked=false;});
    }
  });
}


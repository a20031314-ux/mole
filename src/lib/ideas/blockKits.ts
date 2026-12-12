/**
 * ✦ 만들기가 키 없이도 내놓는 직접 코드 블록(레시피) — 격리된 프레임에서 mole 다리만 쓴다(lib/ideas/space.ts custom).
 *   칸반: mole.threads()로 에이전트 스레드를 상태별 칸에(읽기만), 누르면 mole.open(id) → 스레드 블록.
 *   입찰 보드: 일감(멤버가 올림)과 지원(누구나 — 공개 블록이면 구경하던 사람도, 지원하면 "참여"로 셈). 저장은 mole.get/set.
 * 화면 글은 이름·상태·버튼만(작업 지침).
 */

export const KANBAN_HTML = `<style>
.k{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;padding:4px}
.c{background:var(--night);border:1px solid var(--line);border-radius:12px;padding:8px;min-height:120px}
.c h4{margin:0 0 6px;font-size:13px;color:var(--muted);font-weight:600}
.t{display:block;width:100%;text-align:left;background:var(--surface);color:var(--ink);border:1px solid var(--line);border-radius:10px;padding:8px;margin-bottom:6px;font:13px/1.35 inherit;cursor:pointer}
.t small{display:block;color:var(--muted);font-size:11px;margin-top:2px}
.on{border-color:var(--marigold)}
</style>
<div class="k" id="k"></div>
<script>
const cols=[["working","작업 중"],["asking","확인 필요"],["review","결과 나옴"],["done","끝남"]];
const roleName={dev:"개발자",designer:"디자이너",reviewer:"리뷰어"};
async function draw(){
  let list=[];try{list=await mole.threads()}catch(e){}
  const k=document.getElementById("k");k.innerHTML="";
  for(const [s,label] of cols){
    const c=document.createElement("div");c.className="c";
    const mine=list.filter(t=>t.status===s);
    c.innerHTML="<h4>"+label+" "+mine.length+"</h4>";
    for(const t of mine){
      const b=document.createElement("button");b.className="t"+(s==="asking"?" on":"");
      b.textContent=t.title;const m=document.createElement("small");m.textContent=(roleName[t.role]||t.role)+(t.outputs?" · 결과물 "+t.outputs:"");b.appendChild(m);
      b.onclick=()=>mole.open(t.id);c.appendChild(b);
    }
    k.appendChild(c);
  }
}
draw();setInterval(draw,4000);
</script>`;

export const BIDDING_HTML = `<style>
.j{border:1px solid var(--line);border-radius:12px;padding:10px;margin:0 0 8px;background:var(--night)}
.j b{font-size:15px}.j .m{color:var(--muted);font-size:13px}
.row{display:flex;gap:6px;margin:8px 0}
input{flex:1;min-width:0;background:var(--surface);color:var(--ink);border:1px solid var(--line);border-radius:10px;padding:8px;font:14px inherit}
button{background:var(--marigold);color:var(--night);border:0;border-radius:10px;padding:8px 12px;font:600 13px inherit;cursor:pointer}
button.q{background:transparent;color:var(--ink);border:1px solid var(--line)}
.who{display:inline-block;border:1px solid var(--line);border-radius:999px;padding:2px 8px;margin:4px 4px 0 0;font-size:12px}
</style>
<div class="row"><input id="title" placeholder="일감"><input id="pay" placeholder="보상" style="max-width:90px"><button id="add">올리기</button></div>
<div id="list"></div>
<script>
const me=mole.me.name||"나";
async function jobs(){return (await mole.get("jobs"))||[]}
async function draw(){
  const list=await jobs();const box=document.getElementById("list");box.innerHTML="";
  for(const j of list){
    const d=document.createElement("div");d.className="j";
    const bids=j.bids||[];const mine=bids.includes(me);
    d.innerHTML="<b></b> <span class=m></span><div class=bids></div><div class=row></div>";
    d.querySelector("b").textContent=j.title;d.querySelector(".m").textContent=(j.pay?j.pay+" · ":"")+"지원 "+bids.length;
    for(const n of bids){const s=document.createElement("span");s.className="who";s.textContent=n;d.querySelector(".bids").appendChild(s)}
    const btn=document.createElement("button");btn.className=mine?"q":"";btn.textContent=mine?"지원 취소":"지원하기";
    btn.onclick=async()=>{const all=await jobs();const x=all.find(y=>y.id===j.id);if(!x)return;x.bids=x.bids||[];x.bids=x.bids.includes(me)?x.bids.filter(n=>n!==me):[...x.bids,me];await mole.set("jobs",all);draw()};
    d.querySelector(".row").appendChild(btn);box.appendChild(d);
  }
}
document.getElementById("add").onclick=async()=>{
  const t=document.getElementById("title").value.trim();if(!t)return;
  const all=await jobs();all.push({id:Date.now().toString(36),title:t,pay:document.getElementById("pay").value.trim(),bids:[]});
  await mole.set("jobs",all);document.getElementById("title").value="";document.getElementById("pay").value="";draw();
};
draw();setInterval(draw,4000);
</script>`;

/**
 * ✦ 만들기가 키 없이도 내놓는 직접 코드 블록(레시피) — 격리된 프레임에서 mole 다리만 쓴다(lib/ideas/space.ts custom).
 *   칸반: mole.threads()로 에이전트 스레드를 상태별 칸에(읽기만), 누르면 mole.open(id) → 스레드 블록.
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

"""
동호회 가게 처음부터 끝까지 확인(로컬 서버, 저장소는 메모리).

  npm run build && OPS_KEY=test-ops AUTH_SECRET=<32자 이상> npx next start -p 3460
  python3 scripts/e2e-tenant.py

가게 만들기(모임만) → 요금 → 가게 안 프로필 → 모임 만들기·신청·수락·단체방 → 신고 → 가게 안 정지 → 사용량·결제 화면 값.
서버를 새로 띄운 뒤 한 번만 돌린다(같은 아이디로 다시 가입하면 실패).
"""
import json, urllib.request, time, base64, struct, zlib
B="http://localhost:3460"
def call(path, body=None, token=None, tenant=None, ops=False, method=None):
    h={"Content-Type":"application/json"}
    if token: h["x-auth-token"]=token
    if tenant: h["x-tenant"]=tenant
    if ops: h["x-ops-key"]="test-ops"
    req=urllib.request.Request(B+path,data=data,headers=h,method=method or ("POST" if data else "GET"))
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b"{}")
def png(color):
    raw=b"".join(b"\x00"+bytes(color)*8 for _ in range(8))
    def chunk(t,d): return struct.pack(">I",len(d))+t+d+struct.pack(">I",zlib.crc32(t+d)&0xffffffff)
    return "data:image/png;base64,"+base64.b64encode(b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",struct.pack(">IIBBBBB",8,8,8,2,0,0,0))+chunk(b"IDAT",zlib.compress(raw))+chunk(b"IEND",b"")).decode()
ok=lambda s,label: print(("✓ " if s else "✗ ")+label)
users={}
for name,nick,g in [("host1","방장",'m'),("mem1","민지",'f'),("mem2","준호",'m')]:
    s,r=call("/api/account/password/signup",{"username":name,"password":"passw0rd-long"})
    users[name]={"token":r["token"],"account":r["account"],"g":g}
    call("/api/account/profile",{"nickname":nick,"bio":""},token=r["token"])
T="seoul-run"
s,r=call("/api/ops",{"action":"create","id":T,"brand":{"name":"서울 러닝 크루","headline":["같이","뛰어요"],"colors":{"marigold":"#3ccf8e","night":"#10181a","surface":"#18242a","line":"#2a3a40"}},"modules":{"dating":False,"meet":True},"owners":["host1"]},ops=True); ok(s==200,"운영자: 가게 만들기 (모임만)")
s,r=call("/api/ops",{"action":"price","id":T,"monthlyPrice":29000},ops=True); ok(s==200 and r["billing"]["monthlyPrice"]==29000,"운영자: 월 요금 29,000원")
for i,(name,u) in enumerate(users.items()):
    s,r=call("/api/dating",{"action":"save","gender":u["g"],"birthYear":1996,"region":"seoul","want":{"genders":["m","f"],"ageMin":20,"ageMax":45,"regions":[]},"visible":True},token=u["token"],tenant=T)
    s2,r2=call("/api/dating",{"action":"photoAdd","image":png([60+i*60,120,200])},token=u["token"],tenant=T)
    ok(s==200 and s2==200,f"{name}: 가게 안에서 프로필·사진")
s,r=call("/api/dating",{"action":"discover"},token=users["mem2"]["token"],tenant=T); ok(s==403 and r.get("error")=="MODULE_OFF","데이팅 꺼진 가게: 추천 막힘")
at=int(time.time()*1000)+3*3600*1000
s,r=call("/api/meet",{"action":"create","region":"seoul","area":"여의도","place":"여의나루역 2번 출구","at":at,"seats":{"kind":"any","total":4},"cost":"each","note":"한강 5km 가볍게"},token=users["host1"]["token"],tenant=T)
ok(s==200,"방장: 모임 만들기"); mid=r["meet"]["id"]
s,r=call("/api/meet",{"action":"list","region":"seoul"},token=users["mem1"]["token"],tenant=T); ok(s==200 and len(r["meets"])==1 and r["meets"][0]["place"] is None,"민지: 모임 목록(장소는 아직 안 보임)")
s,r=call("/api/meet",{"action":"list","region":"seoul"},token=users["mem1"]["token"]); ok(s==409 and r.get("error")=="NO_PROFILE","기본 가게(main)에서는 프로필부터 따로(이 가게 데이터가 안 보임)")
s,r=call("/api/meet",{"action":"apply","id":mid},token=users["mem1"]["token"],tenant=T); ok(s==200,"민지: 참가 신청")
s,r=call("/api/meet",{"action":"apply","id":mid},token=users["mem2"]["token"],tenant=T); ok(s==200,"준호: 참가 신청")
s,r=call("/api/meet",{"action":"approve","id":mid,"target":users["mem1"]["account"]["id"]},token=users["host1"]["token"],tenant=T); ok(s==200,"방장: 민지 수락")
s,r=call("/api/meet",{"action":"get","id":mid},token=users["mem1"]["token"],tenant=T); ok(s==200 and r["meet"]["place"]=="여의나루역 2번 출구","민지: 수락 뒤 정확한 장소가 보임")
s,r=call("/api/meet",{"action":"send","id":mid,"text":"안녕하세요! 7시에 봬요"},token=users["host1"]["token"],tenant=T); ok(s==200,"방장: 단체방 메시지")
s,r=call("/api/meet",{"action":"send","id":mid,"text":"넵 저도 갈게요"},token=users["mem1"]["token"],tenant=T); ok(s==200,"민지: 단체방 메시지")
s,r=call("/api/meet",{"action":"chat","id":mid,"since":0},token=users["mem1"]["token"],tenant=T); ok(s==200 and len(r["messages"])>=2,"민지: 단체방 대화 읽기")
s,r=call("/api/meet",{"action":"chat","id":mid,"since":0},token=users["mem2"]["token"],tenant=T); ok(s!=200,"준호(수락 전): 단체방 못 봄")
s,r=call("/api/social",{"action":"report","target":users["mem2"]["account"]["id"],"reason":"부적절한 메시지","lines":["돈 주면 나갈게요"]},token=users["mem1"]["token"],tenant=T); ok(s==200,"민지: 준호 신고")
s,r=call("/api/admin",{"action":"reports"},token=users["host1"]["token"],tenant=T); ok(s==200 and len(r["reports"])==1,"방장(관리자): 이 가게 신고 1건 보임")
s,r=call("/api/ops",{"action":"reports","tenant":"main"},ops=True); ok(s==200 and len(r["reports"])==0,"기본 가게 신고함에는 안 섞임")
s,r=call("/api/admin",{"action":"suspend","target":"mem2","days":"7","note":"신고"},token=users["host1"]["token"],tenant=T); ok(s==200,"방장: 준호 가게 안 정지 7일")
s,r=call("/api/meet",{"action":"create","region":"seoul","area":"a","place":"b","at":at,"seats":{"kind":"any","total":3},"cost":"each","note":""},token=users["mem2"]["token"],tenant=T); ok(s==403 and r.get("error")=="SUSPENDED","준호: 이 가게에서 모임 만들기 막힘")
s,r=call("/api/admin",{"action":"usage"},token=users["host1"]["token"],tenant=T); u=r["usage"][0]; ok(u["counts"].get("meet")==1 and u["counts"].get("group")==2 and u["counts"].get("apply")==2 and u["counts"].get("report")==1 and u["activeMembers"]==3,f"사용량: {u}")
s,r=call("/api/admin",{"action":"billing"},token=users["host1"]["token"],tenant=T); ok(s==200 and r["ready"] is False and r["billing"]["monthlyPrice"]==29000,"결제: 요금 보임, 포트원 키 없어 등록 꺼짐")
s,r=call("/api/admin",{"action":"card","billingKey":"billing-key-test01"},token=users["host1"]["token"],tenant=T); ok(s==503 and r.get("error")=="BILLING_DISABLED","결제: 키 없이 카드 등록 거절")
s,r=call("/api/admin",{"action":"me"},token=users["mem1"]["token"],tenant=T); ok(s==403,"민지: 관리자 화면 못 들어감")

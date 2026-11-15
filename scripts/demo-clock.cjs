/**
 * 장면 캡처용 로컬 서버 전용 — 서버 시계를 파일에 적힌 만큼 앞뒤로 옮긴다.
 * 가상 데이터의 글·채팅이 모두 "방금"으로 찍히지 않게, 가상 데이터 스크립트가 글마다 시계를 과거로 돌려 놓고 쓴다.
 *
 *   DEMO_CLOCK_FILE=/tmp/demo-clock NODE_OPTIONS="--require ./scripts/demo-clock.cjs" npx next start -p 3470
 *
 * 파일 내용 = 밀리초(음수면 과거). 파일이 없거나 비면 0. 배포 서버에서는 쓰지 않는다.
 */
// node --require로 먼저 읽히는 CommonJS 파일이라 require를 쓴다.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const fs = require("node:fs");

const file = process.env.DEMO_CLOCK_FILE;
if (file) {
  const realNow = Date.now.bind(Date);
  let cached = 0;
  let readAt = 0;
  const offset = () => {
    const now = realNow();
    if (now - readAt > 100) {
      readAt = now;
      try {
        cached = Number(fs.readFileSync(file, "utf8").trim()) || 0;
      } catch {
        cached = 0;
      }
    }
    return cached;
  };
  Date.now = () => realNow() + offset();
}

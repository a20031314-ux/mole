import { App } from "@/components/App";
import { SoloApp } from "@/components/solo/SoloApp";
import { deployedService } from "../services";

/** 가게 서버면 동호회·데이팅 앱, 서비스 하나만 내는 배포(NEXT_PUBLIC_SERVICE)면 그 서비스 화면. */
export default function Page() {
  const service = deployedService();
  return service ? <SoloApp service={service} /> : <App />;
}

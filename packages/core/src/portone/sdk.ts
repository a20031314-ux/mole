/** 포트원 V2 브라우저 SDK를 한 번만 불러온다(본인인증·카드 등록이 같이 씀). */
const SDK_URL = "https://cdn.portone.io/v2/browser-sdk.js";

let loading: Promise<unknown> | null = null;

export function loadPortOne<T>(): Promise<T> {
  const ready = (window as unknown as { PortOne?: T }).PortOne;
  if (ready) return Promise.resolve(ready);
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SDK_URL;
    script.async = true;
    script.onload = () => {
      const sdk = (window as unknown as { PortOne?: T }).PortOne;
      if (sdk) resolve(sdk);
      else reject(new Error("PortOne SDK missing"));
    };
    script.onerror = () => {
      loading = null;
      reject(new Error("PortOne SDK failed"));
    };
    document.head.appendChild(script);
  });
  return loading as Promise<T>;
}

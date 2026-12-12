"use client";

import { useEffect, useRef, useState } from "react";
import { spaceApi, type VoicePeerView } from "@/lib/ideas/spaceClient";
import { offerer, type VoiceSignal } from "@/lib/ideas/space";
import { Button, ErrorLine } from "../../ui";

/**
 * 통화 블록 — 들어간 멤버끼리 서로 다 잇는 음성 통화(WebRTC, 최대 8명).
 * 신호(offer·answer·ice)는 서버(/api/ideas/space voice.*)를 거쳐 1.5초마다 주고받는다. 소리는 서버를 거치지 않는다.
 * 둘 중 계정 id가 작은 쪽이 연결을 청한다(offerer). 나가거나 12초 소식이 없으면 끊는다.
 * 공개 STUN만 쓴다 — 회사·학교 망처럼 막힌 곳에서는 TURN이 있어야 이어질 수 있다.
 */

const ICE: RTCConfiguration = {
  iceServers: [
    { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
  ],
};
const POLL_MS = 1500;

type Link = {
  pc: RTCPeerConnection;
  audio: HTMLAudioElement;
  pending: RTCIceCandidateInit[];
};

export function VoiceBlock({
  cardId,
  blockId,
}: {
  cardId: string;
  blockId: string;
}) {
  const [joined, setJoined] = useState(false);
  const [muted, setMuted] = useState(false);
  const [peers, setPeers] = useState<VoicePeerView[]>([]);
  const [speaking, setSpeaking] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const local = useRef<MediaStream | null>(null);
  const links = useRef(new Map<string, Link>());
  const me = useRef("");
  const mutedRef = useRef(false);

  function send(to: string, type: VoiceSignal["type"], data: unknown) {
    spaceApi.voiceSignal(cardId, blockId, to, type, data).catch(() => {});
  }

  function drop(id: string) {
    const link = links.current.get(id);
    if (!link) return;
    link.pc.close();
    link.audio.srcObject = null;
    link.audio.remove();
    links.current.delete(id);
  }

  function linkFor(id: string): Link {
    const found = links.current.get(id);
    if (found) return found;
    const pc = new RTCPeerConnection(ICE);
    const audio = document.createElement("audio");
    audio.autoplay = true;
    audio.setAttribute("playsinline", "");
    document.body.appendChild(audio);
    local.current?.getTracks().forEach((t) => pc.addTrack(t, local.current!));
    pc.onicecandidate = (e) =>
      e.candidate && send(id, "ice", e.candidate.toJSON());
    pc.ontrack = (e) => {
      audio.srcObject = e.streams[0] ?? new MediaStream([e.track]);
      audio.play().catch(() => {});
      watchLevel(id, audio.srcObject as MediaStream);
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed") drop(id);
    };
    const link = { pc, audio, pending: [] };
    links.current.set(id, link);
    return link;
  }

  // 말하는 사람 표시 — 소리 크기를 0.3초마다.
  const levels = useRef(new Map<string, () => void>());
  function watchLevel(id: string, stream: MediaStream) {
    levels.current.get(id)?.();
    try {
      const ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const buf = new Uint8Array(analyser.frequencyBinCount);
      const timer = setInterval(() => {
        analyser.getByteFrequencyData(buf);
        const avg = buf.reduce((a, b) => a + b, 0) / buf.length;
        setSpeaking((s) => (s[id] === avg > 18 ? s : { ...s, [id]: avg > 18 }));
      }, 300);
      levels.current.set(id, () => {
        clearInterval(timer);
        ctx.close().catch(() => {});
      });
    } catch {
      // 소리 크기를 못 재도 통화는 된다.
    }
  }

  async function handle(signal: VoiceSignal) {
    const from = signal.from;
    if (signal.type === "bye") {
      drop(from);
      return;
    }
    const link = linkFor(from);
    const pc = link.pc;
    if (signal.type === "offer") {
      await pc.setRemoteDescription(signal.data as RTCSessionDescriptionInit);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      send(from, "answer", pc.localDescription?.toJSON());
    } else if (signal.type === "answer") {
      if (pc.signalingState === "have-local-offer")
        await pc.setRemoteDescription(signal.data as RTCSessionDescriptionInit);
    } else if (signal.type === "ice") {
      if (pc.remoteDescription)
        await pc
          .addIceCandidate(signal.data as RTCIceCandidateInit)
          .catch(() => {});
      else link.pending.push(signal.data as RTCIceCandidateInit);
      return;
    }
    for (const c of link.pending.splice(0))
      await pc.addIceCandidate(c).catch(() => {});
  }

  async function call(id: string) {
    const { pc } = linkFor(id);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    send(id, "offer", pc.localDescription?.toJSON());
  }

  useEffect(() => {
    if (!joined) return;
    let alive = true;
    const tick = async () => {
      try {
        const r = await spaceApi.voicePoll(cardId, blockId, mutedRef.current);
        if (!alive) return;
        setPeers(r.peers);
        setError(null);
        me.current = r.peers.find((p) => p.me)?.id ?? me.current;
        for (const s of r.signals)
          await handle(s).catch((e) => console.error("[voice]", e));
        const others = new Set(r.peers.filter((p) => !p.me).map((p) => p.id));
        // 새로 온 사람: 내가 청할 차례면 연결을 청한다.
        for (const id of others)
          if (!links.current.has(id) && offerer(me.current, id) === me.current)
            await call(id).catch((e) => console.error("[voice]", e));
        // 나간 사람: 끊는다.
        for (const id of [...links.current.keys()])
          if (!others.has(id)) drop(id);
      } catch (caught) {
        if (alive) setError(caught);
      }
    };
    tick();
    const timer = setInterval(tick, POLL_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
    // handle·call은 ref만 써서 다시 만들 필요 없다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joined, cardId, blockId]);

  // 블록을 닫거나 방을 나가면 통화도 끝.
  useEffect(() => () => hangUp(true), []); // eslint-disable-line react-hooks/exhaustive-deps

  async function join() {
    setBusy(true);
    try {
      local.current = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      watchLevel("me", local.current);
      mutedRef.current = false;
      setMuted(false);
      setJoined(true);
      setError(null);
    } catch {
      setError(new Error("MIC_DENIED"));
    } finally {
      setBusy(false);
    }
  }

  function hangUp(unmounting = false) {
    [...links.current.keys()].forEach(drop);
    levels.current.forEach((stop) => stop());
    levels.current.clear();
    local.current?.getTracks().forEach((t) => t.stop());
    local.current = null;
    if (me.current) spaceApi.voiceLeave(cardId, blockId).catch(() => {});
    if (!unmounting) {
      setJoined(false);
      setPeers([]);
      setSpeaking({});
    }
  }

  function toggleMute() {
    const next = !muted;
    mutedRef.current = next;
    setMuted(next);
    local.current?.getAudioTracks().forEach((t) => (t.enabled = !next));
  }

  const shown = joined ? peers : [];
  return (
    <div className="flex h-full flex-col gap-3">
      <ul className="flex flex-wrap gap-3">
        {shown.map((p) => {
          const talking = !p.muted && speaking[p.me ? "me" : p.id];
          return (
            <li key={p.id} className="flex w-16 flex-col items-center gap-1">
              <span
                className={`flex h-12 w-12 items-center justify-center rounded-full border-2 bg-night text-[17px] font-semibold ${talking ? "border-marigold" : "border-line"}`}
              >
                {p.name.slice(0, 1) || "?"}
              </span>
              <span className="w-full truncate text-center text-[12px] text-muted">
                {p.muted ? "🔇 " : ""}
                {p.me ? "나" : p.name}
              </span>
            </li>
          );
        })}
        {joined && shown.length === 0 && (
          <li className="text-[14px] text-muted">연결 중…</li>
        )}
      </ul>
      <div className="mt-auto flex gap-2">
        {joined ? (
          <>
            <Button tone="quiet" className="h-11 flex-1" onClick={toggleMute}>
              {muted ? "음소거 풀기" : "음소거"}
            </Button>
            <Button
              tone="danger"
              className="h-11 flex-1"
              onClick={() => hangUp()}
            >
              나가기
            </Button>
          </>
        ) : (
          <Button className="h-11 flex-1" disabled={busy} onClick={join}>
            통화 들어가기
          </Button>
        )}
      </div>
      <ErrorLine error={error} />
    </div>
  );
}

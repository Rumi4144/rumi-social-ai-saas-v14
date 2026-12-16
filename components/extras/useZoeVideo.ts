import { useEffect, useState } from "react";
import { readVideo, type ImportedVideo } from "@/lib/extras/zoe";

export function useZoeVideo(enabled: boolean) {
  const [video,setVideo] = useState<ImportedVideo>();
  useEffect(() => {
    const nonce = new URLSearchParams(location.hash.slice(1)).get("zoe");
    const sender = window.opener;
    if (!enabled || !sender || !nonce || !/^[0-9a-f-]{36}$/.test(nonce)) return;
    const origin = "https://zoesignals.com";
    function receive(event: MessageEvent) {
      const clip = readVideo(event,sender,nonce!);
      if (!clip) return;
      window.removeEventListener("message",receive);
      setVideo(clip);
      sender.postMessage({type:"zoe-received",nonce},origin);
      history.replaceState(history.state,"",location.pathname+location.search);
      requestAnimationFrame(()=>document.getElementById("import-video")?.scrollIntoView({block:"center"}));
    }
    window.addEventListener("message",receive);
    sender.postMessage({type:"zoe-ready",nonce},origin);
    return ()=>window.removeEventListener("message",receive);
  },[enabled]);
  return {video, clear:()=>setVideo(undefined)};
}

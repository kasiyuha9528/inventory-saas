"use client";

import Script from "next/script";
import { useCallback, useEffect, useRef } from "react";

type Turnstile = {
  render: (element: HTMLElement, options: { sitekey: string }) => string;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

/**
 * Cloudflare Turnstile(CAPTCHA)。フォームの中に置くと、確認結果が
 * cf-turnstile-response という項目で一緒に送られる。判定は Supabase が行う。
 * サイトキーが未設定なら何も表示しない(Supabase 側の CAPTCHA がオフの開発中向け)。
 *
 * @param resetKey 値が変わるたびに確認し直す(確認結果は1回しか使えないため)
 */
export default function Captcha({ resetKey }: { resetKey: unknown }) {
  const container = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);

  const render = useCallback(() => {
    if (!SITE_KEY || !window.turnstile || !container.current || widgetId.current) return;
    widgetId.current = window.turnstile.render(container.current, { sitekey: SITE_KEY });
  }, []);

  useEffect(() => {
    render();
    return () => {
      if (widgetId.current) window.turnstile?.remove(widgetId.current);
      widgetId.current = null;
    };
  }, [render]);

  useEffect(() => {
    if (widgetId.current) window.turnstile?.reset(widgetId.current);
  }, [resetKey]);

  if (!SITE_KEY) return null;

  return (
    <>
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        onReady={render}
      />
      <div ref={container} />
    </>
  );
}

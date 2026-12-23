'use client';

import { useEffect, useRef, useState } from 'react';
import { clickParams, type AdEvent } from '@/lib/ads/settings';

type Jar = [string, string][];

/** Storage can be switched off, or blocked inside another site. Then nothing is remembered. */
const box = {
  get(key: string) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string) {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* not remembered */
    }
  },
};

function readJar(raw: unknown): Jar {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((c): c is [string, string] => Array.isArray(c) && typeof c[0] === 'string' && typeof c[1] === 'string' && c[0].length < 100 && c[1].length < 1500)
    .slice(0, 30);
}

export function AdFrame({
  store,
  askConsent,
  event,
  embedded = false,
  goTo,
}: {
  store: string;
  askConsent: boolean;
  event: AdEvent;
  embedded?: boolean;
  /** Where the buyer is headed next. They never wait more than four seconds. */
  goTo?: string;
}) {
  const [choice, setChoice] = useState<'yes' | 'no' | 'ask' | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const jarKey = `mp-ads-jar:${store}`;
  const choiceKey = `mp-ads-choice:${store}`;
  const sentKey = `mp-ads-sent:${event.name}:${event.id}`;
  // A checkout view counts each time. An order or a sale counts once.
  const once = event.name !== 'checkout';

  useEffect(() => {
    // The browser already says no for them.
    if ((navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl) return setChoice('no');
    const saved = box.get(choiceKey);
    setChoice(saved === 'no' ? 'no' : saved === 'yes' || !askConsent ? 'yes' : 'ask');
  }, [askConsent, choiceKey]);

  useEffect(() => {
    if (choice === null) return;
    const track = choice === 'yes' && !(once && box.get(sentKey));
    const go = (ms: number) => (goTo ? setTimeout(() => window.location.replace(goTo), ms) : undefined);
    const timers = [go(track ? 4000 : 0)];
    if (!track) return () => timers.forEach(clearTimeout);

    const onMessage = (e: MessageEvent) => {
      const target = frame.current?.contentWindow;
      if (!target || e.source !== target || !e.data) return;
      if (e.data.type === 'methodepay:ads-ready') {
        target.postMessage({ type: 'methodepay:ads-event', event, jar: readJar(JSON.parse(box.get(jarKey) || '[]')) }, '*');
        if (once) box.set(sentKey, '1');
        // Handed over: time for the networks to send it, but never past the limit above.
        timers.push(go(1800));
      }
      if (e.data.type === 'methodepay:ads-jar') box.set(jarKey, JSON.stringify(readJar(e.data.jar)));
    };
    window.addEventListener('message', onMessage);
    setSrc(`/t/${encodeURIComponent(store)}${clickParams(window.location.search)}`);
    return () => {
      window.removeEventListener('message', onMessage);
      timers.forEach(clearTimeout);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one event per page, whatever re-renders around it
  }, [choice, event.name, event.id]);

  const answer = (value: 'yes' | 'no') => {
    box.set(choiceKey, value);
    if (value === 'no') {
      box.set(jarKey, '[]');
      setSrc(null);
    }
    setChoice(value);
  };

  return (
    <>
      {src ? (
        <iframe ref={frame} src={src} title="" aria-hidden tabIndex={-1} sandbox="allow-scripts" referrerPolicy="no-referrer" style={{ position: 'absolute', width: 1, height: 1, border: 0, opacity: 0, pointerEvents: 'none' }} />
      ) : null}
      {choice === 'ask' && !goTo ? (
        <div role="region" aria-label="Ad tracking choice" className={`mp-consent${embedded ? ' mp-consent--flow' : ''}`}>
          <p>May this store measure whether its ads led you here? Your name, email and payment details are not shared.</p>
          <div>
            <button type="button" onClick={() => answer('no')}>No thanks</button>
            <button type="button" onClick={() => answer('yes')}>Allow</button>
          </div>
        </div>
      ) : null}
      {askConsent && !goTo && !embedded && (choice === 'yes' || choice === 'no') ? (
        <p style={{ margin: 0, padding: '0 16px 20px', textAlign: 'center' }}>
          <button type="button" className="mp-consent-change" onClick={() => setChoice('ask')}>
            Ad tracking choice
          </button>
        </p>
      ) : null}
    </>
  );
}

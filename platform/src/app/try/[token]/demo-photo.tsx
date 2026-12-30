'use client';

import { createContext, useContext } from 'react';

/** The photo picked on the website. Only the visitor's own browser has it. */
export const DemoPhotoContext = createContext('');

export function DemoPhoto({ name }: { name: string }) {
  const src = useContext(DemoPhotoContext);
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element -- held in this browser
    <img src={src} alt={name} />
  ) : (
    <span className="mp-monogram" aria-hidden>
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

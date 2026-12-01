import React from 'react';
import { createRoot } from 'react-dom/client';
import { HexColorInput } from './components/HexColorInput';
import { clamp } from './utils/clamp';

declare global {
  interface Window {
    __ACTLIFT_PROPS__?: React.ComponentProps<typeof HexColorInput>;
    __ACTLIFT_EVENTS__?: { name: string; args: unknown[] }[];
  }
}

const root = document.getElementById('root')!;
const events = window.__ACTLIFT_EVENTS__ ??= [];

createRoot(root).render(
  <>
    <p>Palette preview opacity: {clamp(1.5)}</p>
    <section data-feature>
      <HexColorInput
        {...window.__ACTLIFT_PROPS__}
        onChange={color => events.push({ name: 'onChange', args: [color] })}
      />
    </section>
  </>,
);

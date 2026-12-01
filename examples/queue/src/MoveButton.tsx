import React from 'react';

export default function MoveButton({ title, disabled, onMove }: {title: string; disabled: boolean; onMove: () => void}) {
  return <button className="move" disabled={disabled} aria-label={'Move down: ' + title} onClick={onMove}>↓</button>;
}

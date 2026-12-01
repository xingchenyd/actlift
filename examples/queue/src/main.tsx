import React from 'react';
import { createRoot } from 'react-dom/client';
import QueueBoard from './QueueBoard';
import HostStatus from './HostStatus';

const host = window as any;
const saved = localStorage.getItem('review-order');
const input = { ...host.__ACTLIFT_PROPS__ };
if (saved !== null) input.initialOrder = JSON.parse(saved);
function saveOrder(ids: string[]) {
  localStorage.setItem('review-order', JSON.stringify(ids));
  host.__ACTLIFT_EVENTS__.push({name: 'onOrder', args: [[...ids]]});
}

createRoot(document.getElementById('root')!).render(<main><HostStatus/><QueueBoard {...input} onOrder={saveOrder}/></main>);

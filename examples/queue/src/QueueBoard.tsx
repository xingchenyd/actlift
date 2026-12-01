import React, { useState } from 'react';
import { moveTo } from './order';
import MoveButton from './MoveButton';
import './queue.css';

type Card = { id: string; title: string };
type Props = { cards: Card[]; initialOrder?: string[]; onOrder: (ids: string[]) => void };

export default function QueueBoard({ cards, initialOrder, onOrder }: Props) {
  const [order, setOrder] = useState(() => initialOrder || cards.map(card => card.id));
  const [history, setHistory] = useState<string[][]>([]);
  const byId = new Map(cards.map(card => [card.id, card]));

  function move(from: string, to: string) {
    const next = moveTo(order, from, to);
    if (next === order) return;
    setHistory([...history, order]);
    setOrder(next);
    onOrder(next);
  }
  function undo() {
    const previous = history.at(-1);
    if (!previous) return;
    setOrder(previous);
    setHistory(history.slice(0, -1));
    onOrder(previous);
  }
  return <section data-feature className="queue-board">
    <header><h1>Review queue</h1><button className="undo" onClick={undo} disabled={!history.length}>Undo</button></header>
    <ol>{order.map((id, index) => <li key={id} draggable
      onDragStart={e => e.dataTransfer.setData('text/plain', id)}
      onDragOver={e => e.preventDefault()}
      onDrop={e => { e.preventDefault(); move(e.dataTransfer.getData('text/plain'), id); }}>
      <span className="card-title">{byId.get(id)?.title || id}</span>
      <MoveButton title={byId.get(id)?.title || id} disabled={index === order.length - 1}
        onMove={() => move(id, order[index+1])} />
    </li>)}</ol>
  </section>;
}

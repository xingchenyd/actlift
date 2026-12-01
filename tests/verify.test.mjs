import test from 'node:test';
import assert from 'node:assert/strict';
import { assess } from '../src/verify.mjs';

const idle = {before:{n:0},after:{n:0},beforeEvents:[],events:[],beforeStorage:{},storage:{}};
const variant = {expect:{n:0}};
test('a silent reference and capsule do not certify a feature',()=>{
  assert.ok(assess(variant,idle,idle).differences.some(x=>x.field==='witness'));
});
test('an interaction that returns to its start has a real intermediate witness',()=>{
  const trace = {...idle,steps:[{state:{n:1},events:[],storage:{}},{state:{n:0},events:[],storage:{}}]};
  assert.ok(assess(variant,trace,trace).passed);
  assert.ok(assess(variant,trace,{...trace,steps:trace.steps.slice(1)}).differences.some(x=>x.field==='step.1.state'));
});

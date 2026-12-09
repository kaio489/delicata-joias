import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';
import store from '../api/store.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
const paymentMath = scripts.find(([, attrs]) => attrs.includes('id="delicata-payment-math"'))[2];
const context = vm.createContext({});
vm.runInContext(paymentMath, context);
const pm = context.DelicataPayments;

test('JavaScript do site e referências locais de publicação', () => {
  scripts.forEach(([, , script]) => new vm.Script(script));
  assert.match(html, /['"]\/api\/store['"]/);
  assert.match(html, /essencia-1cd8ff504672\.mp4/);
  const movie = readFileSync(new URL('../essencia-1cd8ff504672.mp4', import.meta.url));
  assert.equal(movie.toString('ascii', 4, 8), 'ftyp');
});

test('parcelamento preserva os centavos e a entrada já recebida', () => {
  const order = { total: 14990 };
  const day = pm.today();
  const draft = pm.distribute(order, pm.fromOrder(order, randomUUID), { entry: 7500, count: 1 }, randomUUID);
  const entryReceipt = { id: randomUUID(), net_amount: 7500, date: day };
  draft.installments[0].receipts.push(entryReceipt);
  const expanded = pm.resizeOpenInstallments(order, draft, 3, day, randomUUID);
  assert.deepEqual(Array.from(expanded.installments, row => row.amount), [7500,2497,2497,2496]);
  const reduced = pm.resizeOpenInstallments(order, expanded, 2, day, randomUUID);
  assert.deepEqual(Array.from(reduced.installments, row => row.amount), [7500,3745,3745]);
  assert.equal(reduced.installments[0].receipts[0].id, entryReceipt.id);
  assert.throws(() => pm.resizeOpenInstallments(order, reduced, 0, day, randomUUID), /saldo em aberto/);
});

test('parcelamento conserva recebimentos parciais e saldo pendente', () => {
  const order = { total: 7490 };
  const day = pm.today();
  const draft = pm.fromOrder(order, randomUUID);
  const payment = { id: randomUUID(), net_amount: 2000, date: day };
  draft.installments[0].receipts.push(payment);
  const plan = pm.resizeOpenInstallments(order, draft, 3, day, randomUUID);
  assert.deepEqual(Array.from(plan.installments, row => row.amount), [2000,2745,2745]);
  assert.equal(plan.installments[0].receipts[0].id, payment.id);
  assert.equal(pm.totals({ ...order, payment_plan: plan }).pending, 5490);
});

async function localRequest(method, body, url = '/api/store') {
  const headers = new Map();
  const response = {
    statusCode: 200,
    setHeader(key, value) { headers.set(key, value); },
    status(code) { this.statusCode = code; return this; },
    end(data) { this.body = data; },
  };
  await store({ method, body, url, headers: { host: 'localhost' } }, response);
  return { status: response.statusCode, headers, body: response.body };
}

test('API usa códigos HTTP esperados antes de acessar o banco', async () => {
  assert.equal((await localRequest('OPTIONS')).status, 204);
  const unsupported = await localRequest('PATCH');
  assert.equal(unsupported.status, 405);
  assert.equal(unsupported.headers.get('Allow'), 'GET, POST, OPTIONS, HEAD');
  const badImage = await localRequest('HEAD');
  assert.equal(badImage.status, 400);
  assert.equal(badImage.body, undefined);
  assert.equal((await localRequest('POST', '{')).status, 400);
  assert.equal((await localRequest('POST', 'x'.repeat(1800001))).status, 413);
  assert.equal((await localRequest('POST', { action: 'snapshot' })).status, 401);
  assert.equal((await localRequest('POST', { action: 'order_update' })).status, 401);
  assert.equal((await localRequest('POST', { action: 'order' })).status, 400);
});

test('botões + e − atualizam o plano enviado pelo editor', () => {
  const day = pm.today();
  const order = { total: 14990 };
  order.payment_plan = pm.distribute(order, pm.fromOrder(order, randomUUID), { entry: 7500, count: 1 }, randomUUID);
  const receipt = { id: randomUUID(), net_amount: 7500, date: day };
  order.payment_plan.installments[0].receipts.push(receipt);
  const editorScript = html.slice(html.indexOf('function mountPaymentEditor('), html.indexOf('function manualReceivableOrder('));
  const mount = vm.runInNewContext(editorScript + ';mountPaymentEditor', {
    PM: pm, uid: randomUUID, nowDate: () => day, e: String, m: String, paymentTag: () => ''
  });
  const makeNode = (value = '') => ({
    value, listeners: {},
    addEventListener(type, handler) { this.listeners[type] = handler; },
    querySelector() { return null; },
  });
  const nodes = new Map();
  const form = {
    elements: {
      payment_count: makeNode('1'), payment_entry: makeNode('75.00'),
      payment_extra: makeNode('0'), payment_extra_label: makeNode(),
      payment_net: makeNode('149.90'),
    },
    querySelector(selector) {
      if (!nodes.has(selector)) nodes.set(selector, makeNode());
      return nodes.get(selector);
    },
  };
  const editor = mount(form, order, { resizeOpen: true });
  const click = action => nodes.get('.pp-editor').listeners.click({
    target: { closest: () => ({ dataset: { ppAction: action } }) },
  });
  assert.equal(form.elements.payment_count.disabled, false);
  click('increase-count');
  assert.deepEqual(Array.from(editor.value().installments, row => row.amount), [7500,3745,3745]);
  click('decrease-count');
  assert.deepEqual(Array.from(editor.value().installments, row => row.amount), [7500,7490]);
  click('decrease-count');
  assert.equal(Number(form.elements.payment_count.value), 1);
  assert.equal(editor.value().installments[0].receipts[0].id, receipt.id);
});

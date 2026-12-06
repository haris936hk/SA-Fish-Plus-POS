const assert = require('node:assert/strict');
const { test } = require('node:test');

test('inventory reports use the stock status returned with each item', async () => {
  const { getStockStatus } = await import('../src/renderer/src/utils/stockStatus.js');

  assert.equal(getStockStatus(10, 'low').key, 'low');
  assert.equal(getStockStatus(12, 'critical').key, 'critical');
  assert.equal(getStockStatus(0, 'out_of_stock').key, 'outOfStock');
});

test('inventory views without a report status use quantity thresholds', async () => {
  const { getStockStatus } = await import('../src/renderer/src/utils/stockStatus.js');

  assert.equal(getStockStatus(0).key, 'outOfStock');
  assert.equal(getStockStatus(9).key, 'low');
  assert.equal(getStockStatus(10).key, 'adequate');
  assert.equal(getStockStatus(50).key, 'good');
});

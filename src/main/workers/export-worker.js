const { parentPort } = require('worker_threads');
const { buildSafeCsv } = require('../../shared/validation/index.mjs');

parentPort.on('message', (job) => {
  try {
    const { data, numericColumns = [] } = job || {};

    if (!Array.isArray(data) || data.length === 0) {
      throw new Error('No data to export');
    }

    const csvContent = buildSafeCsv(data, { numericColumns });
    parentPort.postMessage({ success: true, csvContent });
  } catch (error) {
    parentPort.postMessage({ success: false, error: error.message });
  }
});

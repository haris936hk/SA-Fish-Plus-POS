const { parentPort } = require('worker_threads');

parentPort.on('message', (job) => {
  try {
    const { data } = job;

    if (!data || data.length === 0) {
      throw new Error('No data to export');
    }

    // Generic CSV builder — works for all export types
    const headers = Object.keys(data[0]);
    let csvContent = headers.join(',') + '\n';
    data.forEach((row) => {
      csvContent +=
        headers
          .map((h) => {
            const val = row[h] != null ? String(row[h]) : '';
            // Escape double quotes and wrap in quotes
            return `"${val.replace(/"/g, '""')}"`;
          })
          .join(',') + '\n';
    });

    parentPort.postMessage({ success: true, csvContent });
  } catch (error) {
    parentPort.postMessage({ success: false, error: error.message });
  }
});

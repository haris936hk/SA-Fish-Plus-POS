import { Table } from '@mantine/core';

export default function DataTable({ ref, label, className, children }) {
  return (
    <div ref={ref} className="pos-table-scroll" role="region" aria-label={label} tabIndex={0}>
      <Table className={className} stickyHeader highlightOnHover withRowBorders={false}>
        {children}
      </Table>
    </div>
  );
}
